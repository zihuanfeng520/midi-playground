/**
 * MIDI Playground Web — Engine 1: Mel-Filterbank SuperFlux (Böck 2013) +
 * Ellis (2007) Dynamic Programming Beat Tracker + Beat Grid Quantizer,
 * plus MIDI/OSU Parsers, Built-in Demo Tracks & Phase-Locked Monotonic AudioPlayer.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  // ---------------------------------------------------------------------------
  // 1. Fast Radix-2 Cooley-Tukey FFT
  // ---------------------------------------------------------------------------
  class FastFFT {
    constructor(size) {
      this.size = size;
      this.bits = Math.log2(size) | 0;
      this.cos = new Float32Array(size >> 1);
      this.sin = new Float32Array(size >> 1);
      this.rev = new Uint32Array(size);
      this.hann = new Float32Array(size);

      for (let i = 0; i < size >> 1; i++) {
        const angle = (-2 * Math.PI * i) / size;
        this.cos[i] = Math.cos(angle);
        this.sin[i] = Math.sin(angle);
      }
      for (let i = 0; i < size; i++) {
        let x = i, r = 0;
        for (let b = 0; b < this.bits; b++) {
          r = (r << 1) | (x & 1);
          x >>>= 1;
        }
        this.rev[i] = r;
        this.hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
      }
    }

    transform(re, im) {
      const n = this.size;
      const rev = this.rev;
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) {
          let tr = re[i]; re[i] = re[j]; re[j] = tr;
          let ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
      }
      const cos = this.cos;
      const sin = this.sin;
      for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1;
        const step = n / len;
        for (let i = 0; i < n; i += len) {
          let k = 0;
          for (let j = 0; j < half; j++) {
            const uRe = re[i + j];
            const uIm = im[i + j];
            const vRe = re[i + j + half] * cos[k] - im[i + j + half] * sin[k];
            const vIm = re[i + j + half] * sin[k] + im[i + j + half] * cos[k];
            re[i + j] = uRe + vRe;
            im[i + j] = uIm + vIm;
            re[i + j + half] = uRe - vRe;
            im[i + j + half] = uIm - vIm;
            k += step;
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Mel Filterbank + True Böck (2013) SuperFlux + Ellis DP Beat Tracker
  // ---------------------------------------------------------------------------
  const FFT_SIZE = 2048; // Higher frequency resolution (~21.5Hz/bin) for crisp Mel bands
  const HOP_SIZE = 441;  // Exact ~10ms hop at 44.1kHz (100 fps onset envelope!)
  const NUM_MEL = 64;
  const sharedFFT = new FastFFT(FFT_SIZE);

  function hzToMel(hz) { return 2595 * Math.log10(1 + hz / 700); }
  function melToHz(mel) { return 700 * (Math.pow(10, mel / 2595) - 1); }

  function buildMelFilterbank(sampleRate, fftSize, numBands, fMin = 32, fMax = 10500) {
    const halfBins = fftSize >> 1;
    const nyquist = sampleRate * 0.5;
    const hiHz = Math.min(nyquist - 100, fMax);
    const melMin = hzToMel(fMin);
    const melMax = hzToMel(hiHz);
    const binHz = sampleRate / fftSize;

    const centers = new Float32Array(numBands + 2);
    for (let i = 0; i < numBands + 2; i++) {
      const m = melMin + ((melMax - melMin) * i) / (numBands + 1);
      centers[i] = melToHz(m) / binHz;
    }

    const filters = [];
    for (let b = 0; b < numBands; b++) {
      const left = centers[b];
      const mid = centers[b + 1];
      const right = centers[b + 2];
      const startBin = Math.max(1, Math.floor(left));
      const endBin = Math.min(halfBins - 1, Math.ceil(right));
      const bins = [];
      const weights = [];
      let wSum = 0;
      for (let k = startBin; k <= endBin; k++) {
        let w = 0;
        if (k >= left && k <= mid && mid > left) w = (k - left) / (mid - left);
        else if (k > mid && k <= right && right > mid) w = (right - k) / (right - mid);
        if (w > 0.001) {
          bins.push(k);
          weights.push(w);
          wSum += w;
        }
      }
      if (wSum > 0) {
        for (let i = 0; i < weights.length; i++) weights[i] /= wSum;
      }
      filters.push({ bins, weights, centerHz: mid * binHz });
    }
    return filters;
  }

  function buildWaveformOverview(mono, bars = 320) {
    const waveform = new Float32Array(bars);
    const length = mono.length;
    const spb = Math.max(1, Math.floor(length / bars));
    let maxW = 0.0001;
    for (let b = 0; b < bars; b++) {
      const start = b * spb;
      const end = Math.min(length, start + spb);
      let pk = 0;
      const stride = Math.max(1, Math.floor((end - start) / 128));
      for (let i = start; i < end; i += stride) {
        const v = Math.abs(mono[i]);
        if (v > pk) pk = v;
      }
      waveform[b] = pk;
      if (pk > maxW) maxW = pk;
    }
    for (let b = 0; b < bars; b++) waveform[b] /= maxW;
    return waveform;
  }

  function downmixToMono(audioBuffer) {
    const length = audioBuffer.length;
    const mono = new Float32Array(length);
    if (audioBuffer.numberOfChannels === 1) {
      mono.set(audioBuffer.getChannelData(0));
    } else {
      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.getChannelData(1);
      for (let i = 0; i < length; i++) mono[i] = 0.5 * (ch0[i] + ch1[i]);
    }
    return mono;
  }

  function normalizeCurve(arr) {
    let maxVal = 1e-6;
    for (let i = 0; i < arr.length; i++) if (arr[i] > maxVal) maxVal = arr[i];
    const out = new Float32Array(arr.length);
    for (let i = 0; i < arr.length; i++) out[i] = arr[i] / maxVal;
    return out;
  }

  /**
   * Ellis (2007) Dynamic Programming Beat Tracker:
   * Finds both the most musically coherent global BPM (75..185 BPM with octave preference
   * centered around 125 BPM) AND the globally optimal sequence of beat timestamps `beatGrid`.
   */
  function trackBeatsDP(onsetEnv, frameSec) {
    const n = onsetEnv.length;
    if (n < 80) return { bpm: 120, beats: [] };

    const fps = 1 / frameSec;
    const minLag = Math.max(10, Math.round((60 / 188) * fps));
    const maxLag = Math.min(Math.floor(n / 3), Math.round((60 / 72) * fps));

    // Step 1: Tempo estimation via Gaussian-weighted autocorrelation (prior centered at 128 BPM)
    const sampleN = Math.min(n, Math.round(60 * fps));
    let bestLag = Math.round((60 / 128) * fps);
    let bestScore = -1;

    for (let lag = minLag; lag <= maxLag; lag++) {
      let ac = 0;
      const limit = sampleN - lag;
      for (let i = 0; i < limit; i++) {
        ac += onsetEnv[i] * onsetEnv[i + lag];
      }
      ac /= Math.max(1, limit);

      // Add harmonic comb reinforcement (2x and 0.5x period)
      let comb = ac;
      if (lag * 2 < sampleN) {
        let ac2 = 0;
        const lim2 = sampleN - lag * 2;
        for (let i = 0; i < lim2; i += 2) ac2 += onsetEnv[i] * onsetEnv[i + lag * 2];
        comb += 0.45 * (ac2 / Math.max(1, lim2 * 0.5));
      }

      const bpmCand = (60 * fps) / lag;
      // Log-normal tempo preference centered around 128 BPM (avoids half-time 68 or double-time 250 errors)
      const logDiff = Math.log2(bpmCand / 128);
      const prior = Math.exp(-0.5 * (logDiff / 0.52) * (logDiff / 0.52));
      const score = comb * prior;

      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }

    const bpm = Math.round((60 * fps) / bestLag);
    const period = bestLag;

    // Step 2: Dynamic Programming beat path (penalizes tempo deviation tightly -> rock-solid groove!)
    const dpScore = new Float32Array(n);
    const backPtr = new Int32Array(n);
    backPtr.fill(-1);

    const tightness = 140; // Strong preference for steady musical grid
    const searchLo = Math.max(1, Math.round(period * 0.55));
    const searchHi = Math.round(period * 1.45);

    // Precompute transition penalty table
    const penalty = new Float32Array(searchHi + 1);
    for (let d = searchLo; d <= searchHi; d++) {
      const ratio = Math.log(d / period);
      penalty[d] = -tightness * ratio * ratio;
    }

    for (let t = 0; t < n; t++) {
      let bestPrevScore = 0;
      let bestPrev = -1;
      const start = Math.max(0, t - searchHi);
      const end = t - searchLo;
      for (let prev = start; prev <= end; prev++) {
        const s = dpScore[prev] + penalty[t - prev];
        if (s > bestPrevScore) {
          bestPrevScore = s;
          bestPrev = prev;
        }
      }
      dpScore[t] = onsetEnv[t] + bestPrevScore;
      backPtr[t] = bestPrev;
    }

    // Backtrack from strongest ending beat in last 1.5 beat periods
    let cur = n - 1;
    let bestEnd = -1;
    const tailStart = Math.max(0, n - Math.round(period * 1.6));
    for (let t = tailStart; t < n; t++) {
      if (dpScore[t] > bestEnd) {
        bestEnd = dpScore[t];
        cur = t;
      }
    }

    const beatFrames = [];
    while (cur >= 0) {
      beatFrames.push(cur);
      cur = backPtr[cur];
    }
    beatFrames.reverse();

    const beats = beatFrames.map((f) => Math.round(f * frameSec * 1000) / 1000);
    return { bpm, beats, periodSec: period * frameSec };
  }

  /**
   * Main Engine 1 Analyzer: Mel-SuperFlux + DP Beat Grid
   * Computes groove (drums/rhythm), mainline (melodic vocal/lead), full mix, and DP beat grid.
   */
  async function analyzeAudioBuffer(audioBuffer, onProgress) {
    const sampleRate = audioBuffer.sampleRate;
    const mono = downmixToMono(audioBuffer);
    const length = mono.length;
    const waveform = buildWaveformOverview(mono, 320);

    const melFilters = buildMelFilterbank(sampleRate, FFT_SIZE, NUM_MEL, 36, 10000);
    const numFrames = Math.max(1, Math.floor((length - FFT_SIZE) / HOP_SIZE));
    const frameSec = HOP_SIZE / sampleRate;

    // Store log-compressed Mel spectrogram in compact Float32Array [numFrames * NUM_MEL]
    const melSpec = new Float32Array(numFrames * NUM_MEL);
    const rmsCurve = new Float32Array(numFrames);

    const re = new Float32Array(FFT_SIZE);
    const im = new Float32Array(FFT_SIZE);
    const hann = sharedFFT.hann;
    const logGamma = 18.0; // SuperFlux standard log compression factor

    const chunkFrames = 320;
    for (let f = 0; f < numFrames; f++) {
      const off = f * HOP_SIZE;
      let e = 0;
      for (let i = 0; i < FFT_SIZE; i++) {
        const s = mono[off + i];
        e += s * s;
        re[i] = s * hann[i];
        im[i] = 0;
      }
      rmsCurve[f] = Math.sqrt(e / FFT_SIZE);

      sharedFFT.transform(re, im);

      const base = f * NUM_MEL;
      for (let b = 0; b < NUM_MEL; b++) {
        const flt = melFilters[b];
        let bandMag = 0;
        const bins = flt.bins;
        const w = flt.weights;
        for (let j = 0; j < bins.length; j++) {
          const k = bins[j];
          bandMag += Math.hypot(re[k], im[k]) * w[j];
        }
        melSpec[base + b] = Math.log1p(logGamma * bandMag);
      }

      if (f % chunkFrames === 0 && f > 0) {
        if (onProgress) onProgress(Math.round((f / numFrames) * 78));
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    // Böck (2013) SuperFlux:
    // Subtract frequency-axis Max-Filtered past frame (lag = 2 frames ≈ 20ms, +-1 Mel band)
    // This mathematically eliminates vocal/string vibrato & pitch wobble false peaks!
    const fluxGroove = new Float32Array(numFrames);   // Kick + Snare + Rhythmic Plucks
    const fluxMainline = new Float32Array(numFrames); // Vocal / Piano / Synth Lead Melodic Attacks
    const fluxFull = new Float32Array(numFrames);     // Balanced Full Mix

    const lag = 2;
    for (let f = lag; f < numFrames; f++) {
      const curBase = f * NUM_MEL;
      const prevBase = (f - lag) * NUM_MEL;

      let lowSum = 0, midSum = 0, hiSum = 0;
      let lowCnt = 0, midCnt = 0, hiCnt = 0;

      for (let b = 0; b < NUM_MEL; b++) {
        // Frequency-axis max filter over [b-1, b, b+1] on lagged frame
        let maxPrev = melSpec[prevBase + b];
        if (b > 0 && melSpec[prevBase + b - 1] > maxPrev) maxPrev = melSpec[prevBase + b - 1];
        if (b < NUM_MEL - 1 && melSpec[prevBase + b + 1] > maxPrev) maxPrev = melSpec[prevBase + b + 1];

        const diff = melSpec[curBase + b] - maxPrev;
        const pos = diff > 0 ? diff : 0;

        const hz = melFilters[b].centerHz;
        if (hz < 220) {
          lowSum += pos; lowCnt++;
        } else if (hz < 2600) {
          midSum += pos; midCnt++;
        } else {
          hiSum += pos; hiCnt++;
        }
      }

      const lN = lowSum / Math.max(1, lowCnt);
      const mN = midSum / Math.max(1, midCnt);
      const hN = hiSum / Math.max(1, hiCnt);

      // Groove emphasizes kick (low) + snare/clap punch (mid-high transient) while suppressing sibilance
      fluxGroove[f] = lN * 0.58 + mN * 0.30 + hN * 0.12;
      // Mainline emphasizes melodic body (220Hz..2.6kHz) + harmonic brightness, suppresses kick thump
      fluxMainline[f] = lN * 0.10 + mN * 0.72 + hN * 0.18;
      fluxFull[f] = lN * 0.38 + mN * 0.44 + hN * 0.18;
    }

    if (onProgress) onProgress(88);
    await new Promise((r) => setTimeout(r, 0));

    const normGroove = normalizeCurve(fluxGroove);
    const normMainline = normalizeCurve(fluxMainline);
    const normFull = normalizeCurve(fluxFull);
    const normRms = normalizeCurve(rmsCurve);

    // Run Ellis Dynamic Programming Beat Tracker on Groove SuperFlux
    const beatInfo = trackBeatsDP(normGroove, frameSec);

    if (onProgress) onProgress(100);

    return {
      engine: "superflux-js",
      duration: audioBuffer.duration,
      sampleRate,
      frameSec,
      waveform,
      flux: {
        groove: normGroove,
        mainline: normMainline,
        full: normFull
      },
      rms: normRms,
      bpm: beatInfo.bpm,
      beatGrid: beatInfo.beats,
      periodSec: beatInfo.periodSec
    };
  }

  /**
   * Snap raw onset timestamps cleanly onto the musical Beat Grid (1/8 or 1/16 subdivisions),
   * AND reinforce strong beat-grid anchors in Groove mode so the song never drops an obvious downbeat!
   */
  function applyBeatGridQuantization(rawOnsets, analysis, options) {
    const quantMode = (options && options.beatQuantize) || "8th";
    const bandMode = (options && options.onsetBandMode) || "groove";
    const beats = analysis.beatGrid;
    const minSpacingSec = Math.max(0.03, ((options && options.bounceMinSpacing) || 75) / 1000);

    if (quantMode === "off" || !beats || beats.length < 4) {
      return rawOnsets;
    }

    const subDiv = quantMode === "16th" ? 4 : 2; // 2 = 1/8th notes, 4 = 1/16th notes
    const gridSlots = [];

    for (let i = 0; i < beats.length - 1; i++) {
      const b0 = beats[i];
      const b1 = beats[i + 1];
      const step = (b1 - b0) / subDiv;
      for (let s = 0; s < subDiv; s++) {
        gridSlots.push({
          time: b0 + s * step,
          isMainBeat: s === 0,
          isHalfBeat: s * 2 === subDiv,
          hit: false,
          strength: 0
        });
      }
    }
    gridSlots.push({ time: beats[beats.length - 1], isMainBeat: true, isHalfBeat: false, hit: false, strength: 0 });

    // Assign each detected onset to its nearest grid slot (within 42% of a subdivision)
    const avgSubStep = (analysis.periodSec || 0.45) / subDiv;
    const snapWindow = Math.min(0.065, avgSubStep * 0.46);

    let gPtr = 0;
    for (let i = 0; i < rawOnsets.length; i++) {
      const t = rawOnsets[i].time;
      const str = rawOnsets[i].strength;
      while (gPtr < gridSlots.length - 1 && gridSlots[gPtr + 1].time < t) gPtr++;

      let bestIdx = gPtr;
      let bestDist = Math.abs(gridSlots[gPtr].time - t);
      if (gPtr + 1 < gridSlots.length) {
        const d2 = Math.abs(gridSlots[gPtr + 1].time - t);
        if (d2 < bestDist) {
          bestDist = d2;
          bestIdx = gPtr + 1;
        }
      }

      if (bestDist <= snapWindow) {
        gridSlots[bestIdx].hit = true;
        if (str > gridSlots[bestIdx].strength) gridSlots[bestIdx].strength = str;
      }
    }

    // In Groove mode, also guarantee active loud downbeats (main beats with solid RMS) don't get skipped!
    if (bandMode === "groove" && analysis.rms && analysis.frameSec) {
      const rms = analysis.rms;
      const fSec = analysis.frameSec;
      for (let i = 0; i < gridSlots.length; i++) {
        const slot = gridSlots[i];
        if (!slot.hit && slot.isMainBeat) {
          const idx = Math.min(rms.length - 1, Math.max(0, Math.round(slot.time / fSec)));
          if (rms[idx] > 0.16) {
            slot.hit = true;
            slot.strength = 0.5;
          }
        }
      }
    }

    const out = [];
    let lastT = -10;
    for (let i = 0; i < gridSlots.length; i++) {
      if (!gridSlots[i].hit) continue;
      const t = Math.round(gridSlots[i].time * 1000) / 1000;
      if (t >= 0.04 && t - lastT >= minSpacingSec) {
        out.push(t);
        lastT = t;
      }
    }
    return out;
  }

  /**
   * Instant (< 5ms) adaptive peak picking + Beat Grid snap on cached SuperFlux analysis
   */
  function pickOnsetsFromAnalysis(analysis, options) {
    const bandMode = (options && options.onsetBandMode) || "groove";
    const sensitivity = Math.max(0.05, Math.min(0.98, (options && options.onsetSensitivity) ?? 0.50));
    const minSpacingSec = Math.max(0.03, ((options && options.bounceMinSpacing) || 75) / 1000);
    const maxNotes = (options && options.maxNotes) || 0;

    // Support both SuperFlux & Essentia cached curves seamlessly
    const curve = (analysis.flux && (analysis.flux[bandMode] || analysis.flux.groove || analysis.flux.full)) || null;
    if (!curve) return [];

    const rms = analysis.rms;
    const frameSec = analysis.frameSec;
    const n = curve.length;

    // Light 3-tap smoothing
    const smooth = new Float32Array(n);
    for (let i = 1; i < n - 1; i++) {
      smooth[i] = curve[i - 1] * 0.2 + curve[i] * 0.6 + curve[i + 1] * 0.2;
    }

    // Local moving average (~0.45s window) + global median-like baseline
    const win = Math.max(8, Math.round(0.45 / frameSec));
    const prefix = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + smooth[i];

    // Sensitivity curve tuned so 50% feels musical, 20% chill, 85% dense
    const multiplier = 2.35 - sensitivity * 1.40;
    const absFloor = 0.20 - sensitivity * 0.175;

    const rawPeaks = [];
    let lastTime = -10;

    for (let i = 2; i < n - 2; i++) {
      const val = smooth[i];
      if (val < absFloor) continue;
      if (rms && rms[i] < 0.03) continue;

      if (val >= smooth[i - 1] && val > smooth[i + 1] && val >= smooth[i - 2] && val >= smooth[i + 2]) {
        const lo = Math.max(0, i - win);
        const hi = Math.min(n, i + win + 1);
        const localMean = (prefix[hi] - prefix[lo]) / (hi - lo);
        const threshold = localMean * multiplier + absFloor * 0.5;

        if (val > threshold) {
          // Parabolic interpolation for millisecond precision
          const denom = smooth[i - 1] - 2 * smooth[i] + smooth[i + 1];
          let delta = 0;
          if (Math.abs(denom) > 1e-6) {
            delta = Math.max(-0.5, Math.min(0.5, 0.5 * (smooth[i - 1] - smooth[i + 1]) / denom));
          }
          const time = Math.max(0.04, (i + delta) * frameSec);
          if (time - lastTime >= minSpacingSec * 0.65) {
            rawPeaks.push({ time: Math.round(time * 1000) / 1000, strength: val });
            lastTime = time;
          }
        }
      }
    }

    let finalTimes;
    if (options && options.beatQuantize && options.beatQuantize !== "off" && analysis.beatGrid && analysis.beatGrid.length >= 4) {
      finalTimes = applyBeatGridQuantization(rawPeaks, analysis, options);
    } else {
      finalTimes = [];
      let prev = -10;
      for (const p of rawPeaks) {
        if (p.time - prev >= minSpacingSec) {
          finalTimes.push(p.time);
          prev = p.time;
        }
      }
    }

    if (maxNotes > 0 && finalTimes.length > maxNotes) {
      return finalTimes.slice(0, maxNotes);
    }
    return finalTimes;
  }

  // ---------------------------------------------------------------------------
  // 3. Standard MIDI (.mid) Binary Parser + Offline Web Audio Synth Renderer
  // ---------------------------------------------------------------------------
  function parseMidiArrayBuffer(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    let offset = 0;

    function readStr(len) {
      let s = "";
      for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(offset++));
      return s;
    }
    function readU16() { const v = view.getUint16(offset); offset += 2; return v; }
    function readU32() { const v = view.getUint32(offset); offset += 4; return v; }
    function readVLQ() {
      let val = 0;
      while (offset < view.byteLength) {
        const b = view.getUint8(offset++);
        val = (val << 7) | (b & 0x7F);
        if ((b & 0x80) === 0) break;
      }
      return val;
    }

    if (readStr(4) !== "MThd") throw new Error("無效的 MIDI 檔案格式（缺少 MThd 標頭）");
    const headerLen = readU32();
    const format = readU16();
    const numTracks = readU16();
    const division = readU16();
    offset = 8 + headerLen;

    const ticksPerQuarter = (division & 0x8000) ? 480 : division;
    const rawEvents = [];

    for (let t = 0; t < numTracks && offset < view.byteLength; t++) {
      const chunkId = readStr(4);
      const chunkLen = readU32();
      const trackEnd = offset + chunkLen;
      if (chunkId !== "MTrk") {
        offset = trackEnd;
        continue;
      }
      let tick = 0;
      let runningStatus = 0;

      while (offset < trackEnd) {
        tick += readVLQ();
        let status = view.getUint8(offset);
        if (status < 0x80) {
          status = runningStatus;
        } else {
          offset++;
          if (status < 0xF0) runningStatus = status;
        }

        if (status === 0xFF) {
          const metaType = view.getUint8(offset++);
          const metaLen = readVLQ();
          if (metaType === 0x51 && metaLen === 3) {
            const tempo = (view.getUint8(offset) << 16) | (view.getUint8(offset + 1) << 8) | view.getUint8(offset + 2);
            rawEvents.push({ tick, type: "tempo", tempo });
          }
          offset += metaLen;
        } else if (status === 0xF0 || status === 0xF7) {
          const sysexLen = readVLQ();
          offset += sysexLen;
        } else {
          const cmd = status & 0xF0;
          const ch = status & 0x0F;
          if (cmd === 0xC0 || cmd === 0xD0) {
            offset += 1;
          } else {
            const d1 = view.getUint8(offset++);
            const d2 = view.getUint8(offset++);
            if (cmd === 0x90 && d2 > 0) {
              rawEvents.push({ tick, type: "note_on", note: d1, vel: d2, ch });
            } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
              rawEvents.push({ tick, type: "note_off", note: d1, ch });
            }
          }
        }
      }
      offset = trackEnd;
    }

    rawEvents.sort((a, b) => a.tick - b.tick);

    let currentTempo = 500000;
    let lastTick = 0;
    let currentTime = 0;
    const noteOns = [];
    const activeNotes = new Map();
    const synthNotes = [];

    for (const ev of rawEvents) {
      const dtTicks = ev.tick - lastTick;
      currentTime += (dtTicks * currentTempo) / (ticksPerQuarter * 1e6);
      lastTick = ev.tick;

      if (ev.type === "tempo") {
        currentTempo = ev.tempo;
      } else if (ev.type === "note_on") {
        const rounded = Math.round(currentTime * 1000) / 1000;
        noteOns.push(rounded);
        const key = `${ev.ch}:${ev.note}`;
        const nObj = { time: currentTime, note: ev.note, vel: ev.vel / 127, dur: 0.25, ch: ev.ch };
        activeNotes.set(key, nObj);
        synthNotes.push(nObj);
      } else if (ev.type === "note_off") {
        const key = `${ev.ch}:${ev.note}`;
        const nObj = activeNotes.get(key);
        if (nObj) {
          nObj.dur = Math.max(0.06, Math.min(2.2, currentTime - nObj.time));
          activeNotes.delete(key);
        }
      }
    }

    const duration = Math.max(4, currentTime + 1.5);
    return {
      format,
      notes: noteOns,
      synthNotes,
      duration,
      bpm: Math.round(60000000 / currentTempo)
    };
  }

  function parseOsuText(text) {
    const lines = text.split(/\r?\n/);
    let inHitObjects = false;
    const notes = [];
    for (const line of lines) {
      if (!inHitObjects) {
        if (line.includes("[HitObjects]")) inHitObjects = true;
        continue;
      }
      if (line.trim().length < 3) continue;
      const parts = line.split(",");
      if (parts.length < 4) continue;
      if ((parseInt(parts[3], 10) & 3) === 0) continue;
      const ms = parseInt(parts[2], 10);
      if (!isNaN(ms)) notes.push(Math.round(ms) / 1000);
    }
    return notes;
  }

  /**
   * Ultra-fast direct PCM polyphonic synth renderer (< 250ms for a full 3-min MIDI!).
   * Avoids creating thousands of Web Audio OscillatorNodes inside OfflineAudioContext.
   */
  async function renderSynthNotesToBuffer(synthNotes, duration, style = "synthwave") {
    const sampleRate = 44100;
    const totalSamples = Math.max(sampleRate, Math.ceil(duration * sampleRate));
    const left = new Float32Array(totalSamples);
    const right = new Float32Array(totalSamples);

    const twoPi = Math.PI * 2;
    const limitedNotes = synthNotes.slice(0, 6000);

    for (let idx = 0; idx < limitedNotes.length; idx++) {
      const n = limitedNotes[idx];
      const startSample = Math.max(0, Math.floor(Math.max(0.01, n.time) * sampleRate));
      const vel = Math.min(1, Math.max(0.08, n.vel || 0.7));

      if (n.drum === "kick") {
        const len = Math.min(totalSamples - startSample, Math.floor(0.18 * sampleRate));
        let phase = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sampleRate;
          const freq = 42 + 108 * Math.exp(-t * 22);
          phase += (twoPi * freq) / sampleRate;
          const sample = Math.sin(phase) * Math.exp(-t * 15) * 0.42 * vel;
          left[startSample + i] += sample;
          right[startSample + i] += sample;
        }
        continue;
      }

      if (n.drum === "hat") {
        const len = Math.min(totalSamples - startSample, Math.floor(0.045 * sampleRate));
        let prev = 0;
        for (let i = 0; i < len; i++) {
          const noise = Math.random() * 2 - 1;
          const hp = noise - prev * 0.85;
          prev = noise;
          const env = Math.exp(-i / (len * 0.25)) * 0.12 * vel;
          const s = hp * env;
          left[startSample + i] += s;
          right[startSample + i] += s;
        }
        continue;
      }

      const dur = Math.min(1.8, Math.max(0.06, n.dur || 0.22));
      const rel = 0.08;
      const len = Math.min(totalSamples - startSample, Math.floor((dur + rel) * sampleRate));
      if (len <= 0) continue;

      const freq = 440 * Math.pow(2, (n.note - 69) / 12);
      const inc = (twoPi * freq) / sampleRate;
      const wave = n.wave || (style === "chiptune" ? (n.note < 52 ? "triangle" : "square") : style === "piano" ? "piano" : "synth");
      const amp = (style === "chiptune" ? 0.11 : 0.13) * vel;
      const pan = Math.max(-0.55, Math.min(0.55, ((n.note - 64) / 36) * 0.45));
      const gL = amp * (0.85 - pan * 0.35);
      const gR = amp * (0.85 + pan * 0.35);
      const atkSamples = Math.max(1, Math.floor(0.007 * sampleRate));
      const durSamples = Math.floor(dur * sampleRate);

      let ph = 0;
      for (let i = 0; i < len; i++) {
        let env;
        if (i < atkSamples) {
          env = i / atkSamples;
        } else if (i < durSamples) {
          env = Math.exp(-((i - atkSamples) / sampleRate) * (wave === "piano" ? 3.2 : 2.1));
        } else {
          const rFrac = 1 - (i - durSamples) / Math.max(1, len - durSamples);
          env = Math.exp(-((durSamples - atkSamples) / sampleRate) * (wave === "piano" ? 3.2 : 2.1)) * Math.max(0, rFrac);
        }

        let sig;
        if (wave === "square") {
          sig = (Math.sin(ph) >= 0 ? 0.65 : -0.65) + 0.35 * Math.sin(ph);
        } else if (wave === "sawtooth" || wave === "synth") {
          const saw = ((ph / Math.PI) % 2) - 1;
          sig = saw * 0.45 + Math.sin(ph) * 0.55;
        } else if (wave === "triangle") {
          sig = (2 / Math.PI) * Math.asin(Math.sin(ph));
        } else {
          // Warm electric piano / bell harmonic blend
          const decay2 = Math.exp(-(i / sampleRate) * 6.5);
          sig = Math.sin(ph) * 0.68 + Math.sin(ph * 2) * 0.24 * decay2 + Math.sin(ph * 3) * 0.08 * decay2;
        }

        const out = sig * env;
        left[startSample + i] += out * gL;
        right[startSample + i] += out * gR;
        ph += inc;
      }
    }

    // Soft-clip limiter + subtle stereo echo for studio polish
    const delaySamples = Math.floor(0.18 * sampleRate);
    const delayAmt = style === "chiptune" ? 0.08 : 0.15;
    for (let i = 0; i < totalSamples; i++) {
      let l = left[i];
      let r = right[i];
      if (i >= delaySamples) {
        l += right[i - delaySamples] * delayAmt;
        r += left[i - delaySamples] * delayAmt;
      }
      left[i] = Math.tanh(l * 1.15);
      right[i] = Math.tanh(r * 1.15);
    }

    const OfflineCtx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    const tmpCtx = new OfflineCtx(2, 1, sampleRate);
    const audioBuf = tmpCtx.createBuffer(2, totalSamples, sampleRate);
    audioBuf.copyToChannel(left, 0);
    audioBuf.copyToChannel(right, 1);
    return audioBuf;
  }

  // ---------------------------------------------------------------------------
  // 4. Built-in Zero-Dependency Demo Tracks
  // ---------------------------------------------------------------------------
  const DEMO_TRACKS = [
    {
      id: "demo-neon-cascade",
      name: "Neon Cascade",
      subtitle: "Synthwave 128 BPM · 內建示範曲",
      bpm: 128,
      style: "synthwave",
      build: function () {
        const beat = 60 / 128;
        const synthNotes = [];
        const bounceNotes = [];
        const chords = [
          { bass: 45, arp: [57, 60, 64, 69, 72, 69, 64, 60] },
          { bass: 41, arp: [53, 57, 60, 65, 69, 65, 60, 57] },
          { bass: 48, arp: [60, 64, 67, 72, 76, 72, 67, 64] },
          { bass: 43, arp: [55, 59, 62, 67, 71, 67, 62, 59] }
        ];
        const leadMelody = [
          [0, 76, 0.75], [0.75, 79, 0.75], [1.5, 81, 0.5], [2, 79, 0.5], [2.5, 76, 0.5], [3, 72, 1.0],
          [4, 74, 0.75], [4.75, 76, 0.75], [5.5, 77, 0.5], [6, 76, 0.5], [6.5, 72, 0.5], [7, 69, 1.0],
          [8, 72, 0.5], [8.5, 76, 0.5], [9, 79, 0.5], [9.5, 84, 0.5], [10, 83, 0.5], [10.5, 79, 0.5], [11, 76, 1.0],
          [12, 74, 0.5], [12.5, 79, 0.5], [13, 83, 0.5], [13.5, 81, 0.5], [14, 79, 0.5], [14.5, 74, 0.5], [15, 71, 1.0]
        ];

        let t = 0.25;
        for (let loop = 0; loop < 3; loop++) {
          for (let bar = 0; bar < 4; bar++) {
            const c = chords[bar];
            for (let step = 0; step < 8; step++) {
              const st = t + (bar * 4 + step * 0.5) * beat;
              synthNotes.push({ time: st, note: c.arp[step], dur: beat * 0.42, vel: 0.62 });
              if (step % 2 === 0) {
                synthNotes.push({ time: st, drum: "kick", vel: 0.9 });
                synthNotes.push({ time: st, note: c.bass, dur: beat * 0.85, vel: 0.72, wave: "sawtooth" });
              } else {
                synthNotes.push({ time: st, drum: "hat", vel: 0.6 });
              }
              if (loop === 0 || step % 2 === 0) {
                bounceNotes.push(Math.round(st * 1000) / 1000);
              }
            }
          }
          if (loop >= 1) {
            for (const [bOff, pitch, dBeats] of leadMelody) {
              const mt = t + bOff * beat;
              synthNotes.push({ time: mt, note: pitch + (loop === 2 ? 12 : 0), dur: dBeats * beat * 0.9, vel: 0.92, wave: "square" });
              bounceNotes.push(Math.round(mt * 1000) / 1000);
            }
          }
          t += 16 * beat;
        }
        bounceNotes.sort((a, b) => a - b);
        return { synthNotes, notes: bounceNotes, duration: t + 1.2 };
      }
    },
    {
      id: "demo-tetris-rush",
      name: "Korobeiniki Block",
      subtitle: "Chiptune 148 BPM · 經典方塊節奏",
      bpm: 148,
      style: "chiptune",
      build: function () {
        const beat = 60 / 148;
        const seq = [
          [76, 1], [71, 0.5], [72, 0.5], [74, 1], [72, 0.5], [71, 0.5],
          [69, 1], [69, 0.5], [72, 0.5], [76, 1], [74, 0.5], [72, 0.5],
          [71, 1.5], [72, 0.5], [74, 1], [76, 1],
          [72, 1], [69, 1], [69, 1], [0, 1],
          [0, 0.5], [74, 1], [77, 0.5], [81, 1], [79, 0.5], [77, 0.5],
          [76, 1.5], [72, 0.5], [76, 1], [74, 0.5], [72, 0.5],
          [71, 1], [71, 0.5], [72, 0.5], [74, 1], [76, 1],
          [72, 1], [69, 1], [69, 1.5], [0, 0.5]
        ];
        const bassCycle = [52, 56, 57, 52, 50, 53, 57, 52, 52, 56, 57, 52, 48, 52, 57, 52];
        const synthNotes = [];
        const notes = [];
        let cursor = 0.25;

        for (let rep = 0; rep < 2; rep++) {
          const speedScale = rep === 1 ? 0.88 : 1.0;
          const b = beat * speedScale;
          let repStart = cursor;
          for (const [pitch, len] of seq) {
            if (pitch > 0) {
              synthNotes.push({ time: cursor, note: pitch, dur: len * b * 0.85, vel: 0.88, wave: "square" });
              synthNotes.push({ time: cursor, note: pitch - 12, dur: len * b * 0.5, vel: 0.35, wave: "triangle" });
              notes.push(Math.round(cursor * 1000) / 1000);
            }
            cursor += len * b;
          }
          let bt = repStart;
          let bi = 0;
          while (bt < cursor - 0.05) {
            synthNotes.push({ time: bt, note: bassCycle[bi % bassCycle.length] - 12, dur: b * 0.45, vel: 0.65, wave: "triangle" });
            if (bi % 2 === 0) synthNotes.push({ time: bt, drum: "kick", vel: 0.75 });
            else synthNotes.push({ time: bt, drum: "hat", vel: 0.45 });
            bt += b * 0.5;
            bi++;
          }
        }
        return { synthNotes, notes, duration: cursor + 1.2 };
      }
    },
    {
      id: "demo-hyper-prism",
      name: "Hyper Prism Cascade",
      subtitle: "Accelerando 120→195 BPM · 極速連打",
      bpm: 165,
      style: "piano",
      build: function () {
        const synthNotes = [];
        const notes = [];
        const scale = [64, 65, 68, 69, 71, 72, 76, 77, 80, 81, 83, 84];
        let t = 0.25;
        let idx = 0;
        for (let i = 0; i < 16; i++) {
          const step = 0.28 - i * 0.008;
          const p = scale[i % 6];
          synthNotes.push({ time: t, note: p, dur: step * 0.9, vel: 0.85, wave: "triangle" });
          synthNotes.push({ time: t, note: 45 + (i % 4 === 0 ? 0 : 7), dur: step * 0.8, vel: 0.7, wave: "sawtooth" });
          synthNotes.push({ time: t, drum: "kick", vel: 0.85 });
          notes.push(Math.round(t * 1000) / 1000);
          t += step;
        }
        const totalFast = 115;
        for (let i = 0; i < totalFast; i++) {
          const prog = i / totalFast;
          const step = 0.175 - prog * 0.072;
          const p = scale[idx % scale.length];
          idx += (i % 7 === 0) ? 2 : 1;
          synthNotes.push({ time: t, note: p, dur: step * 1.15, vel: 0.72 + prog * 0.25, wave: "triangle" });
          if (i % 4 === 0) {
            synthNotes.push({ time: t, note: 40 + (Math.floor(i / 8) % 4) * 5, dur: step * 3.2, vel: 0.72, wave: "sawtooth" });
            synthNotes.push({ time: t, drum: "kick", vel: 0.8 });
          } else if (i % 2 === 1) {
            synthNotes.push({ time: t, drum: "hat", vel: 0.45 });
          }
          notes.push(Math.round(t * 1000) / 1000);
          t += step;
        }
        for (const p of [57, 64, 69, 76, 81]) {
          synthNotes.push({ time: t, note: p, dur: 1.8, vel: 0.9, wave: "triangle" });
        }
        notes.push(Math.round(t * 1000) / 1000);
        return { synthNotes, notes, duration: t + 2.2 };
      }
    }
  ];

  async function loadDemoTrack(trackId) {
    const def = DEMO_TRACKS.find((d) => d.id === trackId) || DEMO_TRACKS[0];
    const built = def.build();
    const audioBuffer = await renderSynthNotesToBuffer(built.synthNotes, built.duration, def.style);
    const mono = downmixToMono(audioBuffer);
    return {
      name: def.name,
      subtitle: def.subtitle,
      sourceType: "demo",
      audioBuffer,
      notes: built.notes,
      analysis: {
        duration: audioBuffer.duration,
        waveform: buildWaveformOverview(mono, 320),
        bpm: def.bpm
      }
    };
  }

  // ---------------------------------------------------------------------------
  // 5. Phase-Locked Monotonic Web Audio Player (Zero Jitter!)
  // ---------------------------------------------------------------------------
  class AudioPlayer {
    constructor() {
      this.ctx = null;
      this.gainNode = null;
      this.analyser = null;
      this.mediaDest = null;
      this.source = null;
      this.buffer = null;
      this.isPlaying = false;
      this.startCtxTime = 0;
      this.pauseOffset = 0;
      this.smoothTime = 0;
      this.lastSmoothPerfMs = 0;
      this.freqData = null;
      this.sfxGain = null;
    }

    ensureContext() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        this.ctx = new AC();
        this.gainNode = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.72;
        this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

        this.gainNode.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
        this.sfxGain.connect(this.ctx.destination);

        if (this.ctx.createMediaStreamDestination) {
          this.mediaDest = this.ctx.createMediaStreamDestination();
          this.gainNode.connect(this.mediaDest);
          this.sfxGain.connect(this.mediaDest);
        }
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setVolume(volPercent) {
      this.ensureContext();
      const v = Math.max(0, Math.min(1, volPercent / 100));
      this.gainNode.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
      this.sfxGain.gain.setTargetAtTime(v * 0.55, this.ctx.currentTime, 0.02);
    }

    setBuffer(audioBuffer) {
      this.stop();
      this.buffer = audioBuffer;
      this.pauseOffset = 0;
    }

    async decodeFile(file) {
      this.ensureContext();
      const arr = await file.arrayBuffer();
      return await this.ctx.decodeAudioData(arr);
    }

    async decodeArrayBuffer(arrayBuffer) {
      this.ensureContext();
      // Copy buffer because decodeAudioData detaches the ArrayBuffer
      return await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    }

    playFrom(offsetSec = 0) {
      if (!this.buffer) return;
      this.ensureContext();
      this.stopSourceOnly();
      const clamped = Math.max(0, Math.min(this.buffer.duration - 0.01, offsetSec));
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.connect(this.gainNode);
      src.start(0, clamped);
      this.source = src;
      this.startCtxTime = this.ctx.currentTime - clamped;
      this.pauseOffset = clamped;
      this.smoothTime = clamped;
      this.lastSmoothPerfMs = performance.now();
      this.isPlaying = true;
      src.onended = () => {
        if (this.source === src) this.isPlaying = false;
      };
    }

    pause() {
      if (!this.isPlaying) return;
      this.pauseOffset = this.getRawAudioTime();
      this.smoothTime = this.pauseOffset;
      this.stopSourceOnly();
      this.isPlaying = false;
    }

    stop() {
      this.stopSourceOnly();
      this.isPlaying = false;
      this.pauseOffset = 0;
      this.smoothTime = 0;
      this.lastSmoothPerfMs = performance.now();
    }

    stopSourceOnly() {
      if (this.source) {
        try { this.source.onended = null; this.source.stop(); this.source.disconnect(); } catch (_) {}
        this.source = null;
      }
    }

    getRawAudioTime() {
      if (!this.ctx) return this.pauseOffset;
      if (this.isPlaying) {
        if (typeof this.ctx.getOutputTimestamp === "function") {
          const ts = this.ctx.getOutputTimestamp();
          if (ts && ts.contextTime > 0) {
            return Math.max(0, ts.contextTime - this.startCtxTime);
          }
        }
        return Math.max(0, this.ctx.currentTime - this.startCtxTime);
      }
      return this.pauseOffset;
    }

    getCurrentTime(nowMs) {
      if (!this.ctx || !this.isPlaying) return this.pauseOffset;
      const perf = nowMs !== undefined ? nowMs : performance.now();
      const dt = Math.max(0, Math.min(0.05, (perf - this.lastSmoothPerfMs) / 1000));
      this.lastSmoothPerfMs = perf;

      const rawAudio = this.getRawAudioTime();
      let next = this.smoothTime + dt;
      const drift = rawAudio - next;

      if (Math.abs(drift) > 0.085) {
        next = rawAudio;
      } else {
        const correction = drift * Math.min(1, dt * 4.5);
        next = Math.max(this.smoothTime, next + correction);
      }

      this.smoothTime = Math.max(0, next);
      return this.smoothTime;
    }

    getAudioEnergy() {
      if (!this.analyser || !this.isPlaying) return { total: 0, bass: 0, high: 0 };
      this.analyser.getByteFrequencyData(this.freqData);
      const len = this.freqData.length;
      let bass = 0, high = 0, total = 0;
      for (let i = 0; i < len; i++) {
        const v = this.freqData[i] / 255;
        total += v;
        if (i < 10) bass += v;
        else if (i > 32) high += v;
      }
      return { total: total / len, bass: bass / 10, high: high / Math.max(1, len - 33) };
    }

    playClickSound(pitch = 620, duration = 0.045) {
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(pitch, now);
        osc.frequency.exponentialRampToValueAtTime(pitch * 0.45, now + duration);
        g.gain.setValueAtTime(0.28, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + duration + 0.01);
      } catch (_) {}
    }

    playDeathSound() {
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(36, now + 0.45);
        g.gain.setValueAtTime(0.42, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.5);
      } catch (_) {}
    }
  }

  MP.AudioAnalyzer = {
    analyzeAudioBuffer,
    pickOnsetsFromAnalysis,
    applyBeatGridQuantization,
    buildWaveformOverview,
    downmixToMono,
    parseMidiArrayBuffer,
    parseOsuText,
    renderSynthNotesToBuffer,
    DEMO_TRACKS,
    loadDemoTrack,
    AudioPlayer
  };
})(window);
