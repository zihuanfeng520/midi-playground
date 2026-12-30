/**
 * MIDI Playground Web — Advanced Client-Side Beat & Audio-to-MIDI Engines
 *   - Engine 2: Essentia.js WASM (C++ SuperFluxExtractor + RhythmExtractor2013)
 *   - Engine 3: Spotify Basic Pitch AI (TensorFlow.js GraphModel + Skyline Mainline Extractor)
 * All assets are self-hosted under assets/vendor/ and assets/models/ (100% GitHub Pages ready),
 * lazy-loaded ONLY when selected so startup stays instantaneous.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  const loadedScripts = new Map();
  let essentiaInstance = null;
  let basicPitchModel = null;

  function loadScriptOnce(src) {
    if (loadedScripts.has(src)) return loadedScripts.get(src);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`無法載入元件：${src}`));
      document.head.appendChild(s);
    });
    loadedScripts.set(src, p);
    return p;
  }

  function assertHttpForFetch(engineLabel) {
    if (global.location && global.location.protocol === "file:") {
      throw new Error(
        `${engineLabel} 需要透過 HTTP/HTTPS 載入本機 WASM/模型檔（瀏覽器禁止 file:// 讀取）。請部署於 GitHub Pages 或使用本機伺服器（如 http://localhost:8765），或切換回「SuperFlux + 節拍網格 (JS)」引擎。`
      );
    }
  }

  async function resampleMono(audioBuffer, targetRate) {
    const duration = audioBuffer.duration;
    const targetLen = Math.max(1, Math.ceil(duration * targetRate));
    if (audioBuffer.sampleRate === targetRate) {
      return MP.AudioAnalyzer.downmixToMono(audioBuffer);
    }
    const OfflineCtx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    const offline = new OfflineCtx(1, targetLen, targetRate);
    const src = offline.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  }

  // ===========================================================================
  // ENGINE 2: ESSENTIA.JS WASM (C++ SuperFluxExtractor + RhythmExtractor2013)
  // ===========================================================================
  async function ensureEssentia(onProgress) {
    if (essentiaInstance) return essentiaInstance;
    assertHttpForFetch("Essentia.js WASM");
    if (onProgress) onProgress(8, "正在載入 Essentia.js C++ WASM 引擎…");
    await loadScriptOnce("assets/vendor/essentia/essentia-wasm.web.js");
    await loadScriptOnce("assets/vendor/essentia/essentia.js-core.min.js");
    if (typeof global.EssentiaWASM !== "function" || typeof global.Essentia !== "function") {
      throw new Error("Essentia.js WASM 初始化失敗");
    }
    const wasmModule = await global.EssentiaWASM({
      locateFile: (file) => `assets/vendor/essentia/${file}`
    });
    essentiaInstance = new global.Essentia(wasmModule);
    return essentiaInstance;
  }

  async function runEssentiaAnalysis(audioBuffer, onProgress) {
    const essentia = await ensureEssentia(onProgress);
    if (onProgress) onProgress(22, "重採樣音訊至 44.1kHz…");
    const mono44k = await resampleMono(audioBuffer, 44100);
    const waveform = MP.AudioAnalyzer.buildWaveformOverview(mono44k, 320);

    // Build compact RMS envelope (~100fps) for Groove silence gating
    const hopRms = 441;
    const rmsFrames = Math.max(1, Math.floor(mono44k.length / hopRms));
    const rms = new Float32Array(rmsFrames);
    let maxRms = 1e-6;
    for (let f = 0; f < rmsFrames; f++) {
      let s = 0;
      const off = f * hopRms;
      for (let i = 0; i < hopRms; i += 4) {
        const v = mono44k[off + i] || 0;
        s += v * v;
      }
      const val = Math.sqrt(s / (hopRms / 4));
      rms[f] = val;
      if (val > maxRms) maxRms = val;
    }
    for (let f = 0; f < rmsFrames; f++) rms[f] /= maxRms;

    if (onProgress) onProgress(42, "執行 Essentia C++ RhythmExtractor2013 節拍追蹤…");
    await new Promise((r) => setTimeout(r, 10));

    const sigVec = essentia.arrayToVector(mono44k);
    let bpm = 120;
    let beatGrid = [];
    let sfTimesHigh = [];
    let sfTimesMed = [];
    let sfTimesLow = [];

    try {
      // 1. RhythmExtractor2013 (multifeature beat tracker)
      const rhythm = essentia.RhythmExtractor2013(sigVec, 208, "multifeature", 40);
      bpm = Math.round(rhythm.bpm || 120);
      beatGrid = Array.from(essentia.vectorToArray(rhythm.ticks)).map((t) => Math.round(t * 1000) / 1000);
      if (rhythm.ticks && rhythm.ticks.delete) rhythm.ticks.delete();
      if (rhythm.estimates && rhythm.estimates.delete) rhythm.estimates.delete();
      if (rhythm.bpmIntervals && rhythm.bpmIntervals.delete) rhythm.bpmIntervals.delete();

      if (onProgress) onProgress(70, "執行 Essentia C++ SuperFluxExtractor 瞬態偵測…");
      await new Promise((r) => setTimeout(r, 10));

      // 2. SuperFluxExtractor at 3 sensitivity tiers so live slider works instantaneously!
      const runSF = (thresh) => {
        const res = essentia.SuperFluxExtractor(sigVec, 30, 2048, 256, 16, 44100, thresh);
        const arr = Array.from(essentia.vectorToArray(res.onsets)).map((t) => Math.round(t * 1000) / 1000);
        if (res.onsets && res.onsets.delete) res.onsets.delete();
        return arr;
      };

      sfTimesHigh = runSF(0.025); // dense (sensitivity ~80-90%)
      sfTimesMed = runSF(0.055);  // balanced (sensitivity ~45-70%)
      sfTimesLow = runSF(0.105);  // chill / strong accents (sensitivity ~15-40%)
    } finally {
      if (sigVec && sigVec.delete) sigVec.delete();
    }

    if (onProgress) onProgress(100, "Essentia.js WASM 分析完成");

    return {
      engine: "essentia-wasm",
      duration: audioBuffer.duration,
      sampleRate: 44100,
      frameSec: 0.01,
      waveform,
      rms,
      bpm,
      beatGrid,
      periodSec: 60 / Math.max(60, bpm),
      essentiaTiers: { high: sfTimesHigh, med: sfTimesMed, low: sfTimesLow }
    };
  }

  function pickNotesFromEssentia(analysis, options) {
    const sens = (options && options.onsetSensitivity) ?? 0.50;
    const minSpacingSec = Math.max(0.03, ((options && options.bounceMinSpacing) || 75) / 1000);
    const maxNotes = (options && options.maxNotes) || 0;
    const tiers = analysis.essentiaTiers;
    if (!tiers) return analysis.beatGrid || [];

    const baseList = sens >= 0.68 ? tiers.high : sens >= 0.36 ? tiers.med : tiers.low;
    const rawOnsets = baseList.map((t) => ({ time: t, strength: 0.8 }));

    let times;
    if (options && options.beatQuantize && options.beatQuantize !== "off" && analysis.beatGrid && analysis.beatGrid.length >= 4) {
      times = MP.AudioAnalyzer.applyBeatGridQuantization(rawOnsets, analysis, options);
    } else {
      times = [];
      let prev = -10;
      for (const t of baseList) {
        if (t >= 0.04 && t - prev >= minSpacingSec) {
          times.push(t);
          prev = t;
        }
      }
    }
    return maxNotes > 0 && times.length > maxNotes ? times.slice(0, maxNotes) : times;
  }

  // ===========================================================================
  // ENGINE 3: SPOTIFY BASIC PITCH AI (TensorFlow.js GraphModel -> Real MIDI!)
  // ===========================================================================
  const BP_SR = 22050;
  const BP_HOP = 256;
  const BP_ANNOT_FPS = Math.floor(BP_SR / BP_HOP); // 86
  const BP_WIN_SEC = 2;
  const BP_ANNOT_N_FRAMES = BP_ANNOT_FPS * BP_WIN_SEC; // 172
  const BP_AUDIO_N_SAMPLES = BP_SR * BP_WIN_SEC - BP_HOP; // 43844
  const BP_OVERLAP_FRAMES = 30;
  const BP_OVERLAP_HALF = 15;
  const BP_OVERLAP_SAMPLES = BP_OVERLAP_FRAMES * BP_HOP; // 7680
  const BP_HOP_SAMPLES = BP_AUDIO_N_SAMPLES - BP_OVERLAP_SAMPLES; // 36164
  const BP_WINDOW_OFFSET = (BP_HOP / BP_SR) * (BP_ANNOT_N_FRAMES - BP_AUDIO_N_SAMPLES / BP_HOP) + 0.0018;
  const BP_MIDI_OFFSET = 21;

  function bpFrameToTime(frame) {
    return (frame * BP_HOP) / BP_SR - BP_WINDOW_OFFSET * Math.floor(frame / BP_ANNOT_N_FRAMES);
  }

  async function ensureBasicPitch(onProgress) {
    if (basicPitchModel) return basicPitchModel;
    assertHttpForFetch("Spotify Basic Pitch AI");
    if (onProgress) onProgress(5, "正在載入 TensorFlow.js 推理引擎…");
    await loadScriptOnce("assets/vendor/tfjs/tf.min.js");
    if (!global.tf) throw new Error("TensorFlow.js 載入失敗");
    if (onProgress) onProgress(14, "正在載入 Spotify Basic Pitch 神經網路模型 (916 KB)…");
    basicPitchModel = await global.tf.loadGraphModel("assets/models/basic-pitch/model.json");
    return basicPitchModel;
  }

  async function runBasicPitchAnalysis(audioBuffer, onProgress) {
    const model = await ensureBasicPitch(onProgress);
    const tf = global.tf;

    if (onProgress) onProgress(20, "重採樣音訊至 22.05kHz（Basic Pitch 標準輸入）…");
    const mono22k = await resampleMono(audioBuffer, BP_SR);
    const waveform = MP.AudioAnalyzer.buildWaveformOverview(mono22k, 320);

    // Prepare overlapping 2-second frames matching Spotify @spotify/basic-pitch inference.js
    const padHalf = Math.floor(BP_OVERLAP_SAMPLES / 2);
    const padded = new Float32Array(padHalf + mono22k.length);
    padded.set(mono22k, padHalf);

    const nOutputFramesOriginal = Math.floor(mono22k.length * (BP_ANNOT_FPS / BP_SR));
    const numBatches = Math.max(1, Math.ceil((padded.length - BP_AUDIO_N_SAMPLES) / BP_HOP_SAMPLES) + 1);

    const allFrames = [];
    const allOnsets = [];
    let calculatedFrames = 0;

    for (let i = 0; i < numBatches; i++) {
      const start = i * BP_HOP_SAMPLES;
      const chunk = new Float32Array(BP_AUDIO_N_SAMPLES);
      const copyLen = Math.min(BP_AUDIO_N_SAMPLES, Math.max(0, padded.length - start));
      if (copyLen > 0) chunk.set(padded.subarray(start, start + copyLen), 0);

      // Run graph model inside tidy/dispose so GPU WebGL memory never leaks!
      const inputTensor = tf.tensor3d(chunk, [1, BP_AUDIO_N_SAMPLES, 1], "float32");
      let results;
      try {
        results = model.execute(inputTensor, ["Identity_1", "Identity_2", "Identity"]);
      } finally {
        inputTensor.dispose();
      }

      const [tFrames, tOnsets, tContours] = results;
      tContours.dispose();

      // Unwrap overlapping border frames (N_OVERLAP_OVER_2 = 15 on each side)
      const innerLen = tFrames.shape[1] - 2 * BP_OVERLAP_HALF;
      const sliceF = tFrames.slice([0, BP_OVERLAP_HALF, 0], [1, innerLen, -1]).squeeze([0]);
      const sliceO = tOnsets.slice([0, BP_OVERLAP_HALF, 0], [1, innerLen, -1]).squeeze([0]);
      tFrames.dispose();
      tOnsets.dispose();

      const framesData = await sliceF.array();
      const onsetsData = await sliceO.array();
      sliceF.dispose();
      sliceO.dispose();

      const remaining = nOutputFramesOriginal - calculatedFrames;
      if (remaining > 0) {
        const take = Math.min(framesData.length, remaining);
        for (let r = 0; r < take; r++) {
          allFrames.push(framesData[r]);
          allOnsets.push(onsetsData[r]);
        }
        calculatedFrames += take;
      }

      const pct = 22 + Math.round(((i + 1) / numBatches) * 70);
      if (onProgress) onProgress(pct, `Basic Pitch AI 神經網路轉譜中 (${i + 1}/${numBatches})…`);
      await new Promise((r) => setTimeout(r, 0));
    }

    if (onProgress) onProgress(95, "從神經網路機率矩陣解碼 MIDI 音符…");
    await new Promise((r) => setTimeout(r, 0));

    // Estimate rough BPM from onset activation curve sum
    const onsetSum = new Float32Array(allOnsets.length);
    for (let r = 0; r < allOnsets.length; r++) {
      let s = 0;
      const row = allOnsets[r];
      for (let c = 0; c < row.length; c++) s += row[c];
      onsetSum[r] = s;
    }
    const bpm = estimateQuickBpm(onsetSum, BP_HOP / BP_SR);

    if (onProgress) onProgress(100, "Basic Pitch AI 轉譜完成");

    return {
      engine: "basic-pitch-ai",
      duration: audioBuffer.duration,
      sampleRate: BP_SR,
      waveform,
      bpm,
      bpFrames: allFrames,
      bpOnsets: allOnsets
    };
  }

  function estimateQuickBpm(curve, frameSec) {
    const n = curve.length;
    if (n < 80) return 120;
    const fps = 1 / frameSec;
    const minLag = Math.max(8, Math.round((60 / 185) * fps));
    const maxLag = Math.min(Math.floor(n / 3), Math.round((60 / 72) * fps));
    const sampleN = Math.min(n, Math.round(45 * fps));
    let bestLag = Math.round((60 / 128) * fps);
    let bestScore = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let s = 0;
      for (let i = 0; i < sampleN - lag; i += 2) s += curve[i] * curve[i + lag];
      const bpmCand = (60 * fps) / lag;
      const logD = Math.log2(bpmCand / 128);
      const score = s * Math.exp(-0.5 * (logD / 0.55) * (logD / 0.55));
      if (score > bestScore) { bestScore = score; bestLag = lag; }
    }
    return Math.round((60 * fps) / bestLag);
  }

  /**
   * Faithful port of Spotify's outputToNotesPoly() + Skyline Mainline Extractor!
   * Runs fast (< 80ms) on cached Basic Pitch tensors so adjusting Sensitivity / Mainline Only
   * updates the maze immediately WITHOUT re-running the neural network!
   */
  function decodeBasicPitchNotes(analysis, options) {
    const frames = analysis.bpFrames;
    const onsets = analysis.bpOnsets;
    if (!frames || !onsets || frames.length === 0) return { times: [], midiNotes: [] };

    const sens = Math.max(0.10, Math.min(0.95, (options && options.onsetSensitivity) ?? 0.50));
    const minSpacingSec = Math.max(0.03, ((options && options.bounceMinSpacing) || 75) / 1000);
    const maxNotes = (options && options.maxNotes) || 0;
    const mainlineOnly = options ? options.aiMainlineOnly !== false : true;

    // Higher sensitivity -> lower onset & frame thresholds
    const onsetThresh = 0.72 - sens * 0.48; // ~0.48 at 50%, ~0.28 at 90%, ~0.64 at 15%
    const frameThresh = 0.46 - sens * 0.28; // ~0.32 at 50%
    const minNoteLen = 4; // ~46ms minimum note length
    const energyTolerance = 10;

    const nFrames = frames.length;
    const nFreq = frames[0].length; // 88 piano keys (A0..C8)

    // Compute inferred onsets (frame activation rise) just like official Spotify toMidi.js
    let maxOnset = 1e-6;
    let maxDiff = 1e-6;
    const diffMat = new Array(nFrames);
    for (let r = 0; r < nFrames; r++) {
      const row = new Float32Array(nFreq);
      const oRow = onsets[r];
      for (let c = 0; c < nFreq; c++) {
        if (oRow[c] > maxOnset) maxOnset = oRow[c];
        if (r >= 2) {
          const d1 = frames[r][c] - frames[r - 1][c];
          const d2 = frames[r][c] - frames[r - 2][c];
          const d = Math.max(0, Math.min(d1, d2));
          row[c] = d;
          if (d > maxDiff) maxDiff = d;
        }
      }
      diffMat[r] = row;
    }

    const scale = maxOnset / maxDiff;
    const inferred = new Array(nFrames);
    for (let r = 0; r < nFrames; r++) {
      const row = new Float32Array(nFreq);
      for (let c = 0; c < nFreq; c++) {
        row[c] = Math.max(onsets[r][c], diffMat[r][c] * scale);
      }
      inferred[r] = row;
    }

    // Find local maxima along time axis above onsetThresh
    const candidates = [];
    for (let c = 0; c < nFreq; c++) {
      for (let r = 1; r < nFrames - 1; r++) {
        const v = inferred[r][c];
        if (v > onsetThresh && v > inferred[r - 1][c] && v >= inferred[r + 1][c]) {
          candidates.push([r, c, v]);
        }
      }
    }

    // Reverse time order for clean energy subtraction (official Basic Pitch logic)
    candidates.sort((a, b) => b[0] - a[0]);
    const remEnergy = frames.map((row) => Float32Array.from(row));
    const rawMidiNotes = [];

    for (let idx = 0; idx < candidates.length; idx++) {
      const [startF, freqIdx, onsetConf] = candidates[idx];
      let i = startF + 1;
      let k = 0;
      while (i < nFrames - 1 && k < energyTolerance) {
        if (remEnergy[i][freqIdx] < frameThresh) k++;
        else k = 0;
        i++;
      }
      i -= k;
      if (i - startF < minNoteLen) continue;

      let ampSum = 0;
      for (let j = startF; j < i; j++) {
        ampSum += frames[j][freqIdx];
        remEnergy[j][freqIdx] = 0;
        if (freqIdx > 0) remEnergy[j][freqIdx - 1] = 0;
        if (freqIdx < nFreq - 1) remEnergy[j][freqIdx + 1] = 0;
      }

      const startSec = Math.max(0.02, bpFrameToTime(startF));
      const endSec = bpFrameToTime(i);
      const pitch = freqIdx + BP_MIDI_OFFSET;
      const vel = Math.min(1, Math.max(0.15, ampSum / (i - startF)));

      rawMidiNotes.push({
        time: Math.round(startSec * 1000) / 1000,
        dur: Math.max(0.05, endSec - startSec),
        pitch,
        vel,
        conf: onsetConf
      });
    }

    rawMidiNotes.sort((a, b) => a.time - b.time);

    // Optional Skyline / Mainline Melody Extractor (recreates *-mainlines.mid from full mix!)
    let selectedNotes = rawMidiNotes;
    if (mainlineOnly && rawMidiNotes.length > 0) {
      selectedNotes = extractMainlineMelody(rawMidiNotes);
    }

    // Build deduplicated bounce timestamps honoring minSpacingSec
    const times = [];
    let lastT = -10;
    for (const n of selectedNotes) {
      if (n.time >= 0.04 && n.time - lastT >= minSpacingSec) {
        times.push(n.time);
        lastT = n.time;
      }
    }

    const cappedTimes = maxNotes > 0 && times.length > maxNotes ? times.slice(0, maxNotes) : times;
    return {
      times: cappedTimes,
      midiNotes: selectedNotes
    };
  }

  /**
   * Skyline Mainline Extractor:
   * Clusters notes starting within 65ms into simultaneous chords and selects the single
   * strongest lead/vocal melody note (favoring vocal/lead register MIDI 52..92 & confidence).
   */
  function extractMainlineMelody(sortedNotes) {
    const clusters = [];
    let cur = [sortedNotes[0]];
    for (let i = 1; i < sortedNotes.length; i++) {
      if (sortedNotes[i].time - cur[0].time <= 0.065) {
        cur.push(sortedNotes[i]);
      } else {
        clusters.push(cur);
        cur = [sortedNotes[i]];
      }
    }
    clusters.push(cur);

    const mainline = [];
    for (const cl of clusters) {
      let best = cl[0];
      let bestScore = -1;
      for (const n of cl) {
        // Favor typical vocal / lead melody register (E3=52 .. G#6=92) over muddy sub-bass chords
        const registerWeight = (n.pitch >= 52 && n.pitch <= 92) ? 1.35 : (n.pitch < 48 ? 0.62 : 0.95);
        const pitchHeightBonus = 0.85 + Math.min(1, Math.max(0, (n.pitch - 40) / 50)) * 0.35;
        const score = (n.conf * 0.6 + n.vel * 0.4) * registerWeight * pitchHeightBonus;
        if (score > bestScore) {
          bestScore = score;
          best = n;
        }
      }
      mainline.push(best);
    }
    return mainline;
  }

  MP.AdvancedEngines = {
    runEssentiaAnalysis,
    pickNotesFromEssentia,
    runBasicPitchAnalysis,
    decodeBasicPitchNotes
  };
})(window);
