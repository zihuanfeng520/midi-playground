/**
 * MIDI Playground Web — Main Application Controller
 * Coordinates 3 Audio Detection Engines (Mel-SuperFlux JS, Essentia WASM, Spotify Basic Pitch AI),
 * OSZ/ZIP/MIDI/Audio Importers, WorldGenerator, GameEngine, StageRenderer & VideoRecorder.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  function $(id) {
    return document.getElementById(id);
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  const ENGINE_HINTS = {
    "superflux-js": "梅爾頻帶抗顫音 SuperFlux ＋ 動態節拍網格（極速零等待，最適合流行／電音）。",
    "essentia-wasm": "MTG-UPF C++ WASM 工業級 RhythmExtractor2013 ＋ SuperFluxExtractor。",
    "basic-pitch-ai": "Spotify 神經網路直接將音訊轉為真實多音軌 MIDI（支援主旋律提純與下載 .mid）。"
  };

  document.addEventListener("DOMContentLoaded", () => {
    const cfg = MP.Config;
    const stageCanvas = $("stageCanvas");
    const waveformCanvas = $("waveformCanvas");

    const audioPlayer = new MP.AudioAnalyzer.AudioPlayer();
    const engine = new MP.GameEngine(audioPlayer);
    const renderer = new MP.StageRenderer(stageCanvas);
    const recorder = new MP.VideoRecorder(stageCanvas, audioPlayer);
    const lyricTicker = new MP.Lyrics.LyricTicker($("lyricTicker"), $("lyricStage"));

    // Track object: { name, subtitle, sourceType, audioBuffer, notes, analysis, engineCache, midiNotes, oszData }
    let currentTrack = null;
    let activeDemoId = null;
    let cancelToken = { cancelled: false };
    let isMuted = false;
    let lastVolume = cfg.volume;
    let regenerateTimer = null;

    // -------------------------------------------------------------------------
    // Toast / Loading Indicator
    // -------------------------------------------------------------------------
    let toastHideTimer = null;
    function showToast(msg, pct = 0, autoHideMs = 0) {
      if (toastHideTimer) { clearTimeout(toastHideTimer); toastHideTimer = null; }
      $("toastMsg").textContent = msg;
      $("toastPct").textContent = pct >= 0 ? `${Math.round(pct)}%` : "";
      $("toastFill").style.width = `${Math.max(0, Math.min(100, pct))}%`;
      $("statusToast").classList.add("visible");
      if (autoHideMs > 0) {
        toastHideTimer = setTimeout(() => hideToast(), autoHideMs);
      }
    }

    function hideToast() {
      $("statusToast").classList.remove("visible");
    }

    // -------------------------------------------------------------------------
    // Populate Dynamic UI Controls
    // -------------------------------------------------------------------------
    function populateControls() {
      const demoList = $("demoTrackList");
      demoList.innerHTML = "";
      for (const track of MP.AudioAnalyzer.DEMO_TRACKS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "track-btn";
        btn.dataset.demoId = track.id;
        btn.innerHTML = `
          <div class="track-meta">
            <span class="track-name">${track.name}</span>
            <span class="track-sub">${track.subtitle}</span>
          </div>
          <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6"/>
          </svg>
        `;
        btn.addEventListener("click", () => selectDemoTrack(track.id, true));
        demoList.appendChild(btn);
      }

      const selEngine = $("selEngine");
      selEngine.innerHTML = "";
      for (const eng of MP.DETECTION_ENGINES) {
        const opt = document.createElement("option");
        opt.value = eng.id;
        opt.textContent = eng.label;
        selEngine.appendChild(opt);
      }

      const selShader = $("selShader");
      selShader.innerHTML = "";
      for (const sh of MP.SHADER_LIST) {
        const opt = document.createElement("option");
        opt.value = sh.id;
        opt.textContent = sh.label;
        selShader.appendChild(opt);
      }

      const selCam = $("selCameraMode");
      selCam.innerHTML = "";
      for (const cm of MP.CAMERA_MODES) {
        const opt = document.createElement("option");
        opt.value = String(cm.id);
        opt.textContent = cm.label;
        selCam.appendChild(opt);
      }

      const themeGrid = $("themeGrid");
      themeGrid.innerHTML = "";
      for (const [id, theme] of Object.entries(MP.STAGE_THEMES)) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "theme-chip";
        chip.dataset.themeId = id;
        const swatchBg = theme.dynamicRainbow
          ? "conic-gradient(#ff2d55, #ffd60a, #30d158, #0a84ff, #bf5af2, #ff2d55)"
          : theme.background;
        const innerBg = theme.dynamicRainbow ? "#ffffff" : theme.hallway;
        chip.innerHTML = `
          <span class="theme-swatch" style="background:${swatchBg}">
            <span class="theme-swatch-inner" style="background:${innerBg}"></span>
          </span>
          <span>${theme.label.split(" ")[0]}</span>
        `;
        chip.addEventListener("click", () => {
          cfg.theme = id;
          MP.saveConfig();
          syncUIFromConfig();
        });
        themeGrid.appendChild(chip);
      }

      syncUIFromConfig();
    }

    function syncUIFromConfig() {
      $("modeTheatre").setAttribute("aria-selected", String(cfg.theatreMode));
      $("modeGame").setAttribute("aria-selected", String(!cfg.theatreMode));
      $("keystrokesHud").classList.toggle("visible", !cfg.theatreMode && engine.mode === "playing");

      $("selEngine").value = cfg.detectionEngine || "superflux-js";
      $("engineDescHint").textContent = ENGINE_HINTS[cfg.detectionEngine] || ENGINE_HINTS["superflux-js"];

      const isAI = cfg.detectionEngine === "basic-pitch-ai";
      $("dspOptionsWrap").classList.toggle("hidden-block", isAI);
      $("aiOptionsWrap").classList.toggle("hidden-block", !isAI);

      $("selOnsetBand").value = cfg.onsetBandMode || "groove";
      $("selBeatQuantize").value = cfg.beatQuantize || "8th";

      $("rngSensitivity").value = String(Math.round(cfg.onsetSensitivity * 100));
      $("valSensitivity").textContent = `${Math.round(cfg.onsetSensitivity * 100)}%`;

      $("rngMinSpacing").value = String(cfg.bounceMinSpacing);
      $("valMinSpacing").textContent = `${cfg.bounceMinSpacing} ms`;

      $("selShader").value = cfg.shader;
      $("selCameraMode").value = String(cfg.cameraMode);

      $("rngMusicOffset").value = String(cfg.musicOffset);
      $("valMusicOffset").textContent = `${cfg.musicOffset > 0 ? "+" : ""}${cfg.musicOffset} ms`;

      $("rngStartDelay").value = String(cfg.startPlayingDelay);
      $("valStartDelay").textContent = `${cfg.startPlayingDelay} ms`;

      $("inpSeed").value = cfg.seed === null || cfg.seed === undefined ? "" : String(cfg.seed);

      $("rngSquareSpeed").value = String(cfg.squareSpeed);
      $("valSquareSpeed").textContent = `${cfg.squareSpeed} px/s`;

      $("rngDirChance").value = String(cfg.directionChangeChance);
      $("valDirChance").textContent = `${cfg.directionChangeChance}%`;

      $("rngMaxNotes").value = String(cfg.maxNotes);
      $("valMaxNotes").textContent = cfg.maxNotes === 0 ? "無上限" : `${cfg.maxNotes}`;

      $("rngVolume").value = String(cfg.volume);

      setSwitch("swAiMainline", cfg.aiMainlineOnly);
      setSwitch("swReactivePulse", cfg.reactiveShaderPulse);
      setSwitch("swSeamlessCorridor", cfg.seamlessCorridor);
      setSwitch("swPathPreview", cfg.showPathPreview);
      setSwitch("swEndZoomOut", cfg.endZoomOut);
      setSwitch("swSquareGlow", cfg.squareGlow);
      setSwitch("swColorPegs", cfg.doColorBouncePegs);
      setSwitch("swShockwave", cfg.shockwaveRings);
      setSwitch("swMotionRibbon", cfg.motionRibbon);
      setSwitch("swBounceParticles", cfg.doParticlesOnBounce);
      setSwitch("swParticleTrail", cfg.particleTrail);
      setSwitch("swCameraPunch", cfg.cameraPunch);
      setSwitch("swShowGrid", cfg.showGrid);
      setSwitch("swShowLyrics", cfg.showLyrics);

      $("rngLyricsOffset").value = String(cfg.lyricsOffsetMs || 0);
      $("valLyricsOffset").textContent = `${cfg.lyricsOffsetMs > 0 ? "+" : ""}${cfg.lyricsOffsetMs || 0} ms`;
      lyricTicker.setEnabled(cfg.showLyrics);
      lyricTicker.setOffsetMs(cfg.lyricsOffsetMs || 0);

      document.querySelectorAll(".theme-chip").forEach((el) => {
        el.classList.toggle("active", el.dataset.themeId === cfg.theme);
      });

      const hasAiMidi = !!(currentTrack && currentTrack.midiNotes && currentTrack.midiNotes.length > 0);
      $("btnExportMidi").disabled = !hasAiMidi;
    }

    function setSwitch(id, checked) {
      $(id).setAttribute("aria-checked", String(!!checked));
    }

    function updatePlayButtonUI() {
      const playing = engine.mode === "playing";
      $("iconPlay").style.display = playing ? "none" : "block";
      $("iconPause").style.display = playing ? "block" : "none";
      $("keystrokesHud").classList.toggle("visible", !cfg.theatreMode && playing);
    }

    engine.onStateChange = () => updatePlayButtonUI();

    // -------------------------------------------------------------------------
    // Run Selected Detection Engine on Audio Track (with per-engine caching!)
    // -------------------------------------------------------------------------
    async function ensureAudioAnalysisForEngine(track, engineId) {
      track.engineCache = track.engineCache || {};
      if (track.engineCache[engineId]) {
        track.analysis = track.engineCache[engineId];
        return track.analysis;
      }

      let analysis;
      if (engineId === "essentia-wasm") {
        analysis = await MP.AdvancedEngines.runEssentiaAnalysis(track.audioBuffer, (pct, msg) => {
          showToast(msg || "Essentia.js WASM 分析中…", pct);
        });
      } else if (engineId === "basic-pitch-ai") {
        analysis = await MP.AdvancedEngines.runBasicPitchAnalysis(track.audioBuffer, (pct, msg) => {
          showToast(msg || "Spotify Basic Pitch AI 轉譜中…", pct);
        });
      } else {
        analysis = await MP.AudioAnalyzer.analyzeAudioBuffer(track.audioBuffer, (pct) => {
          showToast(`Mel-SuperFlux ＋ 節拍追蹤 (${pct}%)…`, 15 + pct * 0.65);
        });
      }

      track.engineCache[engineId] = analysis;
      track.analysis = analysis;
      return analysis;
    }

    // -------------------------------------------------------------------------
    // Build & Load Bounce Maze
    // -------------------------------------------------------------------------
    async function buildAndLoadMaze(autoPlay = true, forceRandomSeed = false) {
      if (!currentTrack) return;
      cancelToken.cancelled = true;
      cancelToken = { cancelled: false };
      const myToken = cancelToken;

      try {
        let notes = currentTrack.notes;

        if (currentTrack.sourceType === "audio") {
          const engId = cfg.detectionEngine || "superflux-js";
          const analysis = await ensureAudioAnalysisForEngine(currentTrack, engId);
          if (myToken.cancelled) return;

          if (engId === "basic-pitch-ai") {
            const decoded = MP.AdvancedEngines.decodeBasicPitchNotes(analysis, {
              onsetSensitivity: cfg.onsetSensitivity,
              bounceMinSpacing: cfg.bounceMinSpacing,
              maxNotes: cfg.maxNotes,
              aiMainlineOnly: cfg.aiMainlineOnly
            });
            notes = decoded.times;
            currentTrack.midiNotes = decoded.midiNotes;
          } else if (engId === "essentia-wasm") {
            notes = MP.AdvancedEngines.pickNotesFromEssentia(analysis, {
              onsetSensitivity: cfg.onsetSensitivity,
              bounceMinSpacing: cfg.bounceMinSpacing,
              maxNotes: cfg.maxNotes,
              beatQuantize: cfg.beatQuantize,
              onsetBandMode: cfg.onsetBandMode
            });
          } else {
            notes = MP.AudioAnalyzer.pickOnsetsFromAnalysis(analysis, {
              onsetBandMode: cfg.onsetBandMode,
              onsetSensitivity: cfg.onsetSensitivity,
              bounceMinSpacing: cfg.bounceMinSpacing,
              maxNotes: cfg.maxNotes,
              beatQuantize: cfg.beatQuantize
            });
          }
          currentTrack.notes = notes;
        }

        const genCfg = Object.assign({}, cfg);
        if (forceRandomSeed) genCfg.seed = "";

        showToast("正在生成方塊彈跳迷宮…", 10);
        const mapData = await MP.WorldGenerator.generateBounceMap(
          notes,
          genCfg,
          (pct, msg) => {
            if (!myToken.cancelled) showToast(msg || "建構迷宮中…", pct);
          },
          myToken
        );

        if (myToken.cancelled) return;

        audioPlayer.setBuffer(currentTrack.audioBuffer);
        audioPlayer.setVolume(isMuted ? 0 : cfg.volume);
        engine.loadMap(mapData, cfg, renderer.viewW, renderer.viewH);

        $("dockTrackTitle").textContent = currentTrack.name;
        $("dockNotesCount").textContent = `${mapData.bounces.length} 彈跳`;
        $("dockBpm").textContent = `${(currentTrack.analysis && currentTrack.analysis.bpm) || 120} BPM`;
        $("valActiveSeed").textContent = `#${mapData.seed}`;

        if (autoPlay) {
          audioPlayer.ensureContext();
          engine.resetRun(cfg, renderer.viewW, renderer.viewH, true);
        } else {
          engine.resetRun(cfg, renderer.viewW, renderer.viewH, false);
        }

        syncUIFromConfig();
        updatePlayButtonUI();
        const badge = mapData.fallbackUsed ? "（自動平滑走廊）" : "";
        showToast(`已就緒：${currentTrack.name} · ${mapData.bounces.length} 個節拍點 ${badge}`, 100, 1800);
      } catch (err) {
        if (err && err.message === "CANCELLED") return;
        console.error(err);
        showToast(`處理失敗：${err.message || err}`, 0, 5200);
      }
    }

    async function selectDemoTrack(trackId, autoPlay) {
      activeDemoId = trackId;
      $("oszDifficultyGroup").classList.add("hidden-block");
      document.querySelectorAll(".track-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.demoId === trackId);
      });
      showToast("正在合成示範音軌…", 25);
      try {
        currentTrack = await MP.AudioAnalyzer.loadDemoTrack(trackId);
        await buildAndLoadMaze(autoPlay, false);
      } catch (err) {
        showToast(`無法載入示範曲：${err.message}`, 0, 3000);
      }
    }

    // -------------------------------------------------------------------------
    // LRC Lyrics Importer (non-disruptive — never interrupts active music!)
    // -------------------------------------------------------------------------
    async function handleImportedLrc(file) {
      if (!file) return;
      try {
        const parsed = await MP.Lyrics.parseLrcFile(file);
        if (!parsed.lines || parsed.lines.length === 0) {
          showToast("LRC 檔案中未偵測到有效時間軸歌詞（需含 [mm:ss.xx] 標籤）", 0, 3200);
          return;
        }
        lyricTicker.setLyrics(parsed);
        $("lrcStatusText").textContent = `${file.name} · ${parsed.lines.length} 句`;
        $("btnClearLrc").classList.remove("hidden-block");
        showToast(`已載入歌詞：${file.name}（${parsed.lines.length} 句）`, 100, 2000);
      } catch (err) {
        console.error(err);
        showToast(`歌詞讀取失敗：${err.message || err}`, 0, 3200);
      }
    }

    async function handleImportedFiles(fileList) {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      let mediaFile = null;
      let lrcFile = null;
      for (const f of files) {
        if (f.name.toLowerCase().endsWith(".lrc")) lrcFile = f;
        else if (!mediaFile) mediaFile = f;
      }
      if (lrcFile) await handleImportedLrc(lrcFile);
      if (mediaFile) await handleImportedFile(mediaFile);
    }

    // -------------------------------------------------------------------------
    // Universal Importer: MP3/WAV/OGG/M4A/FLAC + MIDI + OSU + OSZ + Original ZIP
    // -------------------------------------------------------------------------
    async function handleImportedFile(file) {
      if (!file) return;
      if (file.name.toLowerCase().endsWith(".lrc")) {
        await handleImportedLrc(file);
        return;
      }
      activeDemoId = null;
      $("oszDifficultyGroup").classList.add("hidden-block");
      document.querySelectorAll(".track-btn").forEach((b) => b.classList.remove("active"));

      const lower = file.name.toLowerCase();
      const baseName = file.name.replace(/\.[^.]+$/, "");

      try {
        if (lower.endsWith(".osz")) {
          showToast(`解壓縮 osu! 譜面包：${file.name}`, 18);
          const arrBuf = await file.arrayBuffer();
          const osz = await MP.ZipMidi.unpackOszArchive(arrBuf);
          await loadUnpackedOsz(osz, baseName);
        } else if (lower.endsWith(".zip") || lower.endsWith(".midiplayground")) {
          showToast(`解壓縮歌曲包：${file.name}`, 18);
          const arrBuf = await file.arrayBuffer();
          const unpacked = await MP.ZipMidi.unpackMidiPlaygroundZip(arrBuf);
          if (unpacked.type === "osz") {
            await loadUnpackedOsz(unpacked, baseName);
          } else {
            await loadUnpackedMidiPlaygroundZip(unpacked);
          }
        } else if (lower.endsWith(".mid") || lower.endsWith(".midi")) {
          showToast(`解析 MIDI：${file.name}`, 20);
          const arrBuf = await file.arrayBuffer();
          const parsed = MP.AudioAnalyzer.parseMidiArrayBuffer(arrBuf);
          showToast(`合成 MIDI 音源（${parsed.notes.length} 音符）…`, 55);
          const audioBuffer = await MP.AudioAnalyzer.renderSynthNotesToBuffer(parsed.synthNotes, parsed.duration, "piano");
          currentTrack = {
            name: baseName,
            subtitle: `MIDI · ${parsed.bpm} BPM`,
            sourceType: "midi",
            audioBuffer,
            notes: parsed.notes,
            analysis: {
              duration: audioBuffer.duration,
              waveform: MP.AudioAnalyzer.buildWaveformOverview(MP.AudioAnalyzer.downmixToMono(audioBuffer), 320),
              bpm: parsed.bpm
            }
          };
          await buildAndLoadMaze(true, false);
        } else if (lower.endsWith(".osu")) {
          showToast(`解析 OSU 譜面：${file.name}`, 30);
          const text = await file.text();
          const parsed = MP.ZipMidi.parseOsuMetadataAndNotes(text);
          const synthNotes = parsed.notes.map((t, i) => ({ time: t, note: 60 + (i % 12), dur: 0.14, vel: 0.75, wave: "triangle" }));
          const dur = (parsed.notes[parsed.notes.length - 1] || 10) + 2;
          const audioBuffer = await MP.AudioAnalyzer.renderSynthNotesToBuffer(synthNotes, dur, "synthwave");
          currentTrack = {
            name: parsed.meta.title || baseName,
            subtitle: "OSU Beatmap",
            sourceType: "osu",
            audioBuffer,
            notes: parsed.notes,
            analysis: {
              duration: audioBuffer.duration,
              waveform: MP.AudioAnalyzer.buildWaveformOverview(MP.AudioAnalyzer.downmixToMono(audioBuffer), 320),
              bpm: parsed.meta.bpm || 120
            }
          };
          await buildAndLoadMaze(true, false);
        } else {
          // MP3 / WAV / OGG / M4A / FLAC / AAC / WEBM
          showToast(`解碼音訊：${file.name}`, 10);
          const audioBuffer = await audioPlayer.decodeFile(file);
          currentTrack = {
            name: baseName,
            subtitle: "音訊自動卡點",
            sourceType: "audio",
            audioBuffer,
            notes: [],
            analysis: null,
            engineCache: {},
            midiNotes: null
          };
          await buildAndLoadMaze(true, false);
        }
      } catch (err) {
        console.error(err);
        showToast(`無法讀取檔案：${err.message || "不支援的格式"}`, 0, 4800);
      }
    }

    async function loadUnpackedOsz(osz, fallbackName) {
      showToast("解碼 .osz 內建原曲音檔…", 45);
      let audioBuffer;
      const defaultDiff = osz.difficulties[Math.floor(osz.difficulties.length / 2)] || osz.difficulties[0];

      if (osz.audioBytes) {
        audioBuffer = await audioPlayer.decodeArrayBuffer(osz.audioBytes.buffer.slice(osz.audioBytes.byteOffset, osz.audioBytes.byteOffset + osz.audioBytes.byteLength));
      } else {
        const synthNotes = defaultDiff.notes.map((t, i) => ({ time: t, note: 60 + (i % 12), dur: 0.14, vel: 0.75, wave: "triangle" }));
        const dur = (defaultDiff.notes[defaultDiff.notes.length - 1] || 10) + 2;
        audioBuffer = await MP.AudioAnalyzer.renderSynthNotesToBuffer(synthNotes, dur, "synthwave");
      }

      const waveform = MP.AudioAnalyzer.buildWaveformOverview(MP.AudioAnalyzer.downmixToMono(audioBuffer), 320);

      // Populate OSZ difficulty dropdown
      const selDiff = $("selOszDiff");
      selDiff.innerHTML = "";
      osz.difficulties.forEach((d, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx);
        opt.textContent = `${d.version}（${d.notes.length} 音符 · by ${d.creator}）`;
        selDiff.appendChild(opt);
      });
      const defaultIdx = Math.floor(osz.difficulties.length / 2);
      selDiff.value = String(defaultIdx);
      $("oszDifficultyGroup").classList.remove("hidden-block");

      currentTrack = {
        name: `${defaultDiff.title || fallbackName} [${defaultDiff.version}]`,
        subtitle: `osu! 精校譜面 · ${defaultDiff.bpm} BPM`,
        sourceType: "osz",
        audioBuffer,
        notes: defaultDiff.notes,
        oszData: osz,
        analysis: { duration: audioBuffer.duration, waveform, bpm: defaultDiff.bpm }
      };

      await buildAndLoadMaze(true, false);
    }

    async function loadUnpackedMidiPlaygroundZip(unpacked) {
      showToast(`解析原版歌曲包：${unpacked.name}`, 40);
      const songBuf = unpacked.songBytes.buffer.slice(unpacked.songBytes.byteOffset, unpacked.songBytes.byteOffset + unpacked.songBytes.byteLength);
      const audioBuf = unpacked.audioBytes.buffer.slice(unpacked.audioBytes.byteOffset, unpacked.audioBytes.byteOffset + unpacked.audioBytes.byteLength);

      let notes = [];
      let bpm = 120;
      let fallbackSynth = null;

      if (unpacked.songFileName.toLowerCase().endsWith(".osu")) {
        const text = new TextDecoder("utf-8").decode(unpacked.songBytes);
        const parsed = MP.ZipMidi.parseOsuMetadataAndNotes(text);
        notes = parsed.notes;
        bpm = parsed.meta.bpm || 120;
      } else {
        const parsed = MP.AudioAnalyzer.parseMidiArrayBuffer(songBuf);
        notes = parsed.notes;
        bpm = parsed.bpm || 120;
        fallbackSynth = parsed;
      }

      let audioBuffer;
      const audioLower = unpacked.audioFileName.toLowerCase();
      if (audioLower.endsWith(".mid") || audioLower.endsWith(".midi")) {
        const parsedAudio = MP.AudioAnalyzer.parseMidiArrayBuffer(audioBuf);
        showToast(`合成 ZIP 內建 MIDI 音軌…`, 65);
        audioBuffer = await MP.AudioAnalyzer.renderSynthNotesToBuffer(parsedAudio.synthNotes, parsedAudio.duration, "piano");
      } else {
        showToast(`解碼 ZIP 內建音檔 (${unpacked.audioFileName})…`, 65);
        try {
          audioBuffer = await audioPlayer.decodeArrayBuffer(audioBuf);
        } catch (_) {
          if (fallbackSynth) {
            audioBuffer = await MP.AudioAnalyzer.renderSynthNotesToBuffer(fallbackSynth.synthNotes, fallbackSynth.duration, "piano");
          } else {
            throw new Error("無法解碼 ZIP 內的音訊檔");
          }
        }
      }

      if (unpacked.musicOffset) {
        cfg.musicOffset = unpacked.musicOffset;
        MP.saveConfig();
      }

      currentTrack = {
        name: unpacked.name,
        subtitle: `${unpacked.artist} · 原版 ZIP 譜包`,
        sourceType: "zip",
        audioBuffer,
        notes,
        analysis: {
          duration: audioBuffer.duration,
          waveform: MP.AudioAnalyzer.buildWaveformOverview(MP.AudioAnalyzer.downmixToMono(audioBuffer), 320),
          bpm
        }
      };

      await buildAndLoadMaze(true, false);
    }

    function scheduleRegenerate(keepPlaying = true) {
      if (regenerateTimer) clearTimeout(regenerateTimer);
      regenerateTimer = setTimeout(() => {
        buildAndLoadMaze(keepPlaying && engine.mode === "playing", false);
      }, 170);
    }

    // -------------------------------------------------------------------------
    // Bind UI Events
    // -------------------------------------------------------------------------
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b === btn)));
        document.querySelectorAll(".sidebar-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
      });
    });

    $("btnToggleSidebar").addEventListener("click", () => {
      const sb = $("sidebar");
      const collapsed = sb.classList.toggle("collapsed");
      $("btnToggleSidebar").setAttribute("aria-expanded", String(!collapsed));
    });

    $("modeTheatre").addEventListener("click", () => {
      cfg.theatreMode = true;
      MP.saveConfig();
      syncUIFromConfig();
    });
    $("modeGame").addEventListener("click", () => {
      cfg.theatreMode = false;
      MP.saveConfig();
      syncUIFromConfig();
      if (engine.map) engine.resetRun(cfg, renderer.viewW, renderer.viewH, true);
    });

    $("btnUploadTop").addEventListener("click", () => $("fileInput").click());
    $("dropZoneBtn").addEventListener("click", () => $("fileInput").click());
    $("fileInput").addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleImportedFiles(e.target.files);
        e.target.value = "";
      }
    });

    // Dedicated LRC controls
    $("btnUploadLrc").addEventListener("click", () => $("lrcInput").click());
    $("lrcInput").addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) {
        handleImportedLrc(e.target.files[0]);
        e.target.value = "";
      }
    });
    $("btnClearLrc").addEventListener("click", () => {
      lyricTicker.clear();
      $("lrcStatusText").textContent = "可隨時拖入 .lrc，不中斷播放";
      $("btnClearLrc").classList.add("hidden-block");
    });
    $("rngLyricsOffset").addEventListener("input", (e) => {
      cfg.lyricsOffsetMs = Number(e.target.value);
      $("valLyricsOffset").textContent = `${cfg.lyricsOffsetMs > 0 ? "+" : ""}${cfg.lyricsOffsetMs} ms`;
      lyricTicker.setOffsetMs(cfg.lyricsOffsetMs);
      MP.saveConfig();
    });

    // OSZ Difficulty switcher
    $("selOszDiff").addEventListener("change", (e) => {
      if (!currentTrack || !currentTrack.oszData) return;
      const idx = Number(e.target.value);
      const diff = currentTrack.oszData.difficulties[idx];
      if (!diff) return;
      currentTrack.name = `${diff.title} [${diff.version}]`;
      currentTrack.notes = diff.notes;
      currentTrack.analysis.bpm = diff.bpm || 120;
      buildAndLoadMaze(true, false);
    });

    // Detection Engine switcher (re-runs on active audio track immediately!)
    $("selEngine").addEventListener("change", (e) => {
      cfg.detectionEngine = e.target.value;
      MP.saveConfig();
      syncUIFromConfig();
      if (currentTrack && currentTrack.sourceType === "audio") {
        buildAndLoadMaze(engine.mode === "playing", false);
      }
    });

    $("selOnsetBand").addEventListener("change", (e) => {
      cfg.onsetBandMode = e.target.value;
      MP.saveConfig();
      scheduleRegenerate(true);
    });

    $("selBeatQuantize").addEventListener("change", (e) => {
      cfg.beatQuantize = e.target.value;
      MP.saveConfig();
      scheduleRegenerate(true);
    });

    $("swAiMainline").addEventListener("click", () => {
      cfg.aiMainlineOnly = !cfg.aiMainlineOnly;
      setSwitch("swAiMainline", cfg.aiMainlineOnly);
      MP.saveConfig();
      if (currentTrack && currentTrack.sourceType === "audio" && cfg.detectionEngine === "basic-pitch-ai") {
        scheduleRegenerate(true);
      }
    });

    // Export Basic Pitch AI MIDI file!
    $("btnExportMidi").addEventListener("click", () => {
      if (!currentTrack || !currentTrack.midiNotes || currentTrack.midiNotes.length === 0) return;
      const bpm = (currentTrack.analysis && currentTrack.analysis.bpm) || 120;
      const blob = MP.ZipMidi.exportNotesToMidiBlob(currentTrack.midiNotes, bpm);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${currentTrack.name}-basic-pitch.mid`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`已匯出 MIDI：${currentTrack.midiNotes.length} 個音符`, 100, 2200);
    });

    // Full-window drag & drop
    let dragCounter = 0;
    window.addEventListener("dragenter", (e) => {
      e.preventDefault();
      dragCounter++;
      $("dropOverlay").classList.add("visible");
    });
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("dragleave", () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) $("dropOverlay").classList.remove("visible");
    });
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      dragCounter = 0;
      $("dropOverlay").classList.remove("visible");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleImportedFiles(e.dataTransfer.files);
      }
    });

    // Playback controls
    $("btnPlayPause").addEventListener("click", () => {
      audioPlayer.ensureContext();
      engine.togglePlay(cfg, renderer.viewW, renderer.viewH);
    });

    $("btnRestart").addEventListener("click", () => {
      audioPlayer.ensureContext();
      engine.resetRun(cfg, renderer.viewW, renderer.viewH, true);
    });

    $("waveformWrap").addEventListener("click", (e) => {
      if (!currentTrack || !audioPlayer.buffer) return;
      const rect = $("waveformWrap").getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      audioPlayer.ensureContext();
      engine.seekTo(frac * audioPlayer.buffer.duration, cfg, renderer.viewW, renderer.viewH);
    });

    $("rngVolume").addEventListener("input", (e) => {
      cfg.volume = Number(e.target.value);
      isMuted = cfg.volume === 0;
      updateVolumeIcons();
      audioPlayer.setVolume(cfg.volume);
      MP.saveConfig();
    });

    $("btnMute").addEventListener("click", () => {
      if (!isMuted) {
        lastVolume = cfg.volume || 80;
        isMuted = true;
        audioPlayer.setVolume(0);
      } else {
        isMuted = false;
        cfg.volume = lastVolume || 80;
        $("rngVolume").value = String(cfg.volume);
        audioPlayer.setVolume(cfg.volume);
      }
      updateVolumeIcons();
    });

    function updateVolumeIcons() {
      $("iconVolOn").style.display = isMuted ? "none" : "block";
      $("iconVolOff").style.display = isMuted ? "block" : "none";
    }

    function toggleZen() {
      document.body.classList.toggle("zen-mode");
    }
    $("btnZen").addEventListener("click", toggleZen);
    $("btnExitZen").addEventListener("click", toggleZen);

    $("btnRecord").addEventListener("click", () => {
      if (!recorder.isSupported()) {
        showToast("此瀏覽器不支援內建影片錄製，建議使用 Chrome 或 Edge", 0, 3000);
        return;
      }
      if (!recorder.isRecording) {
        audioPlayer.ensureContext();
        const started = recorder.start((blob) => {
          $("btnRecord").classList.remove("btn-recording");
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `${(currentTrack && currentTrack.name) || "midi-playground"}-bounce.webm`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          showToast("錄製完成！已下載 WebM 影片檔案", 100, 2600);
        });
        if (started) {
          $("btnRecord").classList.add("btn-recording");
          engine.resetRun(cfg, renderer.viewW, renderer.viewH, true);
          showToast("錄製中… 再次點擊錄影按鈕即可停止並匯出影片", 100, 2500);
        }
      } else {
        recorder.stop();
      }
    });

    $("rngSensitivity").addEventListener("input", (e) => {
      const val = Number(e.target.value);
      cfg.onsetSensitivity = val / 100;
      $("valSensitivity").textContent = `${val}%`;
      MP.saveConfig();
      scheduleRegenerate(true);
    });
    $("rngMinSpacing").addEventListener("input", (e) => {
      cfg.bounceMinSpacing = Number(e.target.value);
      $("valMinSpacing").textContent = `${cfg.bounceMinSpacing} ms`;
      MP.saveConfig();
      scheduleRegenerate(true);
    });
    $("btnRegenerate").addEventListener("click", () => {
      buildAndLoadMaze(true, true);
    });

    $("selShader").addEventListener("change", (e) => {
      cfg.shader = e.target.value;
      MP.saveConfig();
    });
    $("selCameraMode").addEventListener("change", (e) => {
      cfg.cameraMode = Number(e.target.value);
      MP.saveConfig();
    });

    function bindSwitch(id, key) {
      $(id).addEventListener("click", () => {
        cfg[key] = !cfg[key];
        setSwitch(id, cfg[key]);
        MP.saveConfig();
      });
    }
    bindSwitch("swReactivePulse", "reactiveShaderPulse");
    bindSwitch("swSeamlessCorridor", "seamlessCorridor");
    bindSwitch("swPathPreview", "showPathPreview");
    bindSwitch("swEndZoomOut", "endZoomOut");
    bindSwitch("swSquareGlow", "squareGlow");
    bindSwitch("swColorPegs", "doColorBouncePegs");
    bindSwitch("swShockwave", "shockwaveRings");
    bindSwitch("swMotionRibbon", "motionRibbon");
    bindSwitch("swBounceParticles", "doParticlesOnBounce");
    bindSwitch("swParticleTrail", "particleTrail");
    bindSwitch("swCameraPunch", "cameraPunch");
    bindSwitch("swShowGrid", "showGrid");
    $("swShowLyrics").addEventListener("click", () => {
      cfg.showLyrics = !cfg.showLyrics;
      setSwitch("swShowLyrics", cfg.showLyrics);
      lyricTicker.setEnabled(cfg.showLyrics);
      MP.saveConfig();
    });

    // Physics, Delay & Seed controls
    $("rngMusicOffset").addEventListener("input", (e) => {
      cfg.musicOffset = Number(e.target.value);
      $("valMusicOffset").textContent = `${cfg.musicOffset > 0 ? "+" : ""}${cfg.musicOffset} ms`;
      MP.saveConfig();
    });
    $("rngStartDelay").addEventListener("input", (e) => {
      cfg.startPlayingDelay = Number(e.target.value);
      $("valStartDelay").textContent = `${cfg.startPlayingDelay} ms`;
      MP.saveConfig();
    });
    $("inpSeed").addEventListener("change", (e) => {
      const cleaned = e.target.value.replace(/[^\d]/g, "");
      e.target.value = cleaned;
      cfg.seed = cleaned;
      MP.saveConfig();
      scheduleRegenerate(true);
    });
    $("rngSquareSpeed").addEventListener("input", (e) => {
      cfg.squareSpeed = Number(e.target.value);
      $("valSquareSpeed").textContent = `${cfg.squareSpeed} px/s`;
      MP.saveConfig();
      scheduleRegenerate(true);
    });
    $("rngDirChance").addEventListener("input", (e) => {
      cfg.directionChangeChance = Number(e.target.value);
      $("valDirChance").textContent = `${cfg.directionChangeChance}%`;
      MP.saveConfig();
      scheduleRegenerate(true);
    });
    $("rngMaxNotes").addEventListener("input", (e) => {
      cfg.maxNotes = Number(e.target.value);
      $("valMaxNotes").textContent = cfg.maxNotes === 0 ? "無上限" : `${cfg.maxNotes}`;
      MP.saveConfig();
      scheduleRegenerate(true);
    });

    $("btnResetConfig").addEventListener("click", () => {
      MP.resetConfig();
      syncUIFromConfig();
      audioPlayer.setVolume(cfg.volume);
      scheduleRegenerate(true);
      showToast("已恢復預設參數", 100, 1500);
    });

    // -------------------------------------------------------------------------
    // Stage Mouse / Touch & Keyboard Controls
    // -------------------------------------------------------------------------
    stageCanvas.addEventListener("pointerdown", () => {
      audioPlayer.ensureContext();
      if (!cfg.theatreMode && engine.mode === "playing") {
        engine.handleGameplayInput("CLICK", cfg);
        flashKeyCap("keyClick");
      } else if (engine.mode === "paused" && engine.map) {
        engine.togglePlay(cfg, renderer.viewW, renderer.viewH);
      }
    });

    stageCanvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      engine.camera.targetZoom = Math.max(0.15, Math.min(2.2, engine.camera.targetZoom + delta));
    }, { passive: false });

    function flashKeyCap(id) {
      const el = $(id);
      if (!el) return;
      el.classList.add("pressed");
      setTimeout(() => el.classList.remove("pressed"), 110);
    }

    window.addEventListener("keydown", (e) => {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
      engine.keysDown.add(e.code);

      if (e.code === "Tab") {
        e.preventDefault();
        engine.camera.lockedOnSquare = !engine.camera.lockedOnSquare;
        $("freecamBadge").classList.toggle("visible", !engine.camera.lockedOnSquare);
        return;
      }
      if (e.code === "KeyH" && cfg.theatreMode) {
        toggleZen();
        return;
      }
      if (e.code === "KeyR" && (cfg.theatreMode || engine.square.died)) {
        audioPlayer.ensureContext();
        engine.resetRun(cfg, renderer.viewW, renderer.viewH, true);
        return;
      }

      if (cfg.theatreMode) {
        if (e.code === "Space") {
          e.preventDefault();
          audioPlayer.ensureContext();
          engine.togglePlay(cfg, renderer.viewW, renderer.viewH);
        }
      } else if (engine.mode === "playing") {
        const isHitKey =
          e.code === "Space" ||
          e.code.startsWith("Key") ||
          e.code.startsWith("Arrow");
        if (isHitKey && !e.repeat) {
          e.preventDefault();
          engine.handleGameplayInput(e.key.toUpperCase(), cfg);
          if (e.code === "KeyZ") flashKeyCap("keyZ");
          else if (e.code === "KeyX") flashKeyCap("keyX");
          else if (e.code === "Space") flashKeyCap("keySpace");
        }
      }
    });

    window.addEventListener("keyup", (e) => {
      engine.keysDown.delete(e.code);
    });

    window.addEventListener("resize", () => renderer.resize());

    // -------------------------------------------------------------------------
    // Main 60/120fps Animation Loop (zero per-frame DOM reflow)
    // -------------------------------------------------------------------------
    let lastWaveDraw = 0;
    function tick(nowMs) {
      const frameInfo = engine.update(nowMs, renderer.viewW, renderer.viewH, cfg);
      renderer.renderFrame(engine, frameInfo, cfg);

      if (engine.mode === "playing" || engine.mode === "paused") {
        lyricTicker.update(engine.timelineSec + (cfg.musicOffset || 0) / 1000);
      }

      if (nowMs - lastWaveDraw > 48) {
        lastWaveDraw = nowMs;
        const dur = (audioPlayer.buffer && audioPlayer.buffer.duration) || 0;
        const cur = Math.max(0, engine.timelineSec);
        $("dockTime").textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
        if (currentTrack && currentTrack.analysis) {
          MP.drawWaveformTimeline(waveformCanvas, currentTrack.analysis, currentTrack.notes, cur, dur);
        }
      }

      requestAnimationFrame(tick);
    }

    populateControls();
    if (window.innerWidth < 760) {
      $("sidebar").classList.add("collapsed");
      $("btnToggleSidebar").setAttribute("aria-expanded", "false");
    }
    requestAnimationFrame(tick);
    selectDemoTrack("demo-neon-cascade", false);
  });
})(window);
