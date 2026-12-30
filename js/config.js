/**
 * MIDI Playground Web — Configuration, Stage Themes & Persistent Settings
 * Faithful port of quasar098/midi-playground config.py with multi-engine beat detection
 * & cinematic visual options.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  const STAGE_THEMES = {
    neon_cyber: {
      label: "霓虹幻境 Neon Cyber",
      hallway: "#141A2B",
      hallwayStroke: "rgba(96, 165, 250, 0.55)",
      background: "#070911",
      grid: "rgba(56, 189, 248, 0.055)",
      square: ["#FF2D6F", "#38F8B3", "#FFD43B", "#38BDF8"],
      glow: true,
      glowColor: "#5CE1FF",
      pegsPalette: ["#FF3B7F", "#30F2A8", "#FFD43B", "#60A5FA", "#C084FC", "#FF922B"],
      hpBg: "#172030",
      hpBorder: "#05070D",
      hpFill: ["#38BDF8", "#30F2A8", "#FFD43B"]
    },
    dark_modern: {
      label: "現代暗黑 Dark Modern",
      hallway: "#282C34",
      hallwayStroke: "rgba(255, 255, 255, 0.22)",
      background: "#181A1E",
      grid: "rgba(255, 255, 255, 0.03)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: true,
      glowColor: "#FFFFFF",
      pegsPalette: ["#E03232", "#50D264", "#E6DC32", "#AEAAD2", "#F54DF7", "#FF9900"],
      hpBg: "#22333B",
      hpBorder: "#0A0908",
      hpFill: ["#9CC69B", "#BDE4A8", "#D7F2BA"]
    },
    dark: {
      label: "經典深色 Classic Dark",
      hallway: "#D6D1CD",
      hallwayStroke: "rgba(0, 0, 0, 0.24)",
      background: "#3C3F41",
      grid: "rgba(255, 255, 255, 0.03)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: false,
      glowColor: "#FFFFFF",
      pegsPalette: ["#E03232", "#50D264", "#E6DC32", "#AEAAD2", "#F54DF7", "#FF9900"],
      hpBg: "#22333B",
      hpBorder: "#0A0908",
      hpFill: ["#9CC69B", "#BDE4A8", "#D7F2BA"]
    },
    light: {
      label: "經典亮色 Classic Light",
      hallway: "#3C3F41",
      hallwayStroke: "rgba(255, 255, 255, 0.20)",
      background: "#D6D1CD",
      grid: "rgba(0, 0, 0, 0.04)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: false,
      glowColor: "#FFFFFF",
      pegsPalette: ["#E03232", "#50D264", "#E6DC32", "#AEAAD2", "#F54DF7", "#FF9900"],
      hpBg: "#22333B",
      hpBorder: "#0A0908",
      hpFill: ["#9CC69B", "#BDE4A8", "#D7F2BA"]
    },
    rainbow: {
      label: "彩虹循環 Rainbow",
      hallway: "#D6D1CD",
      hallwayStroke: "rgba(255, 255, 255, 0.35)",
      background: "#3C3F41",
      grid: "rgba(255, 255, 255, 0.04)",
      square: ["#FF2D6F"],
      glow: true,
      glowColor: "#FFFFFF",
      dynamicRainbow: true,
      pegsPalette: ["#FF3B7F", "#30F2A8", "#FFD43B", "#60A5FA", "#C084FC", "#FF922B"],
      hpBg: "#22333B",
      hpBorder: "#0A0908",
      hpFill: ["#9CC69B", "#BDE4A8", "#D7F2BA"]
    },
    autumn: {
      label: "秋日暖陽 Autumn",
      hallway: "#FCBF49",
      hallwayStroke: "rgba(120, 50, 0, 0.35)",
      background: "#F77F00",
      grid: "rgba(255, 255, 255, 0.06)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: false,
      glowColor: "#FFF3D1",
      pegsPalette: ["#D62828", "#003049", "#EAE2B7", "#9B2226", "#2A9D8F", "#6A040F"],
      hpBg: "#3D1E00",
      hpBorder: "#1A0B00",
      hpFill: ["#FCBF49", "#EAE2B7", "#FFFFFF"]
    },
    winter: {
      label: "冰晶冬韻 Winter",
      hallway: "#CAF0F8",
      hallwayStroke: "rgba(0, 119, 182, 0.35)",
      background: "#00B4D8",
      grid: "rgba(255, 255, 255, 0.08)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: true,
      glowColor: "#E0FBFC",
      pegsPalette: ["#03045E", "#0077B6", "#FF3B7F", "#7209B7", "#48CAE4", "#FF9F1C"],
      hpBg: "#023E8A",
      hpBorder: "#03045E",
      hpFill: ["#90E0EF", "#CAF0F8", "#FFFFFF"]
    },
    spring: {
      label: "青翠春日 Spring",
      hallway: "#9EF01A",
      hallwayStroke: "rgba(0, 100, 0, 0.32)",
      background: "#70E000",
      grid: "rgba(255, 255, 255, 0.08)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: false,
      glowColor: "#FFFFFF",
      pegsPalette: ["#E01A4F", "#007200", "#FF9F1C", "#3A86FF", "#8338EC", "#FF006E"],
      hpBg: "#004B23",
      hpBorder: "#002B13",
      hpFill: ["#9EF01A", "#CCFF33", "#FFFFFF"]
    },
    magenta: {
      label: "洋紅魅影 Magenta",
      hallway: "#EF767A",
      hallwayStroke: "rgba(255, 255, 255, 0.32)",
      background: "#DA344D",
      grid: "rgba(255, 255, 255, 0.06)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: true,
      glowColor: "#FFD6E0",
      pegsPalette: ["#FFE66D", "#4ECDC4", "#1A535C", "#F7FFF7", "#FF9F1C", "#9B5DE5"],
      hpBg: "#4A0E1B",
      hpBorder: "#24040A",
      hpFill: ["#FF99AC", "#FFCCD5", "#FFFFFF"]
    },
    monochromatic: {
      label: "極簡黑白 Monochromatic",
      hallway: "#FFFFFF",
      hallwayStroke: "rgba(180, 180, 180, 0.45)",
      background: "#000000",
      grid: "rgba(255, 255, 255, 0.05)",
      square: ["#505050", "#969696", "#646464", "#C8C8C8"],
      glow: true,
      glowColor: "#FFFFFF",
      pegsPalette: ["#303030", "#555555", "#777777", "#999999", "#BBBBBB", "#1A1A1A"],
      hpBg: "#222222",
      hpBorder: "#000000",
      hpFill: ["#888888", "#CCCCCC", "#FFFFFF"]
    },
    "green-screen-hallway": {
      label: "綠幕走廊 Green Hallway",
      hallway: "#00FF00",
      hallwayStroke: "rgba(0, 0, 0, 0.0)",
      background: "#3C3F41",
      grid: "rgba(0, 0, 0, 0.0)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: false,
      glowColor: "#FFFFFF",
      pegsPalette: ["#E03232", "#50D264", "#E6DC32", "#AEAAD2", "#F54DF7", "#FF9900"],
      hpBg: "#22333B",
      hpBorder: "#0A0908",
      hpFill: ["#9CC69B", "#BDE4A8", "#D7F2BA"]
    },
    "green-screen-background": {
      label: "綠幕背景 Green Background",
      hallway: "#3C3F41",
      hallwayStroke: "rgba(0, 0, 0, 0.0)",
      background: "#00FF00",
      grid: "rgba(0, 0, 0, 0.0)",
      square: ["#E01A4F", "#ADF7B6", "#F9C22E", "#53B3CB"],
      glow: false,
      glowColor: "#FFFFFF",
      pegsPalette: ["#E03232", "#50D264", "#E6DC32", "#AEAAD2", "#F54DF7", "#FF9900"],
      hpBg: "#22333B",
      hpBorder: "#0A0908",
      hpFill: ["#9CC69B", "#BDE4A8", "#D7F2BA"]
    }
  };

  const SHADER_LIST = [
    { id: "bloom", label: "霓虹輝光 Bloom" },
    { id: "none", label: "原生銳利 None" },
    { id: "chromatic-aberration", label: "光譜色散 Chromatic" },
    { id: "rgbsplit", label: "動態色偏 RGB Split" },
    { id: "vignette", label: "電影暗角 Vignette" },
    { id: "barrel-blur", label: "徑向動感 Barrel Blur" },
    { id: "pixelate", label: "像素復古 Pixelate" },
    { id: "art", label: "底片調色 Art Film" },
    { id: "ascii", label: "字元矩陣 ASCII" }
  ];

  const CAMERA_MODES = [
    { id: 0, label: "置中鎖定 Center" },
    { id: 1, label: "慵懶跟隨 Lazy" },
    { id: 2, label: "絲滑緩動 Smoothed" },
    { id: 3, label: "前瞻預判 Predictive" }
  ];

  const DETECTION_ENGINES = [
    { id: "superflux-js", label: "SuperFlux + 節拍網格（預設 · 極速零依賴）" },
    { id: "essentia-wasm", label: "Essentia.js WASM（C++ 工業級 MIR）" },
    { id: "basic-pitch-ai", label: "Spotify Basic Pitch AI（神經網路轉 MIDI）" }
  ];

  const DEFAULT_CONFIG = {
    // Core midi-playground parameters
    SQUARE_SIZE: 50,
    CAMERA_SPEED: 620,
    PARTICLE_SPEED: 10,
    theme: "neon_cyber",
    seed: "", // "" = random per generation; numeric string = deterministic maze
    cameraMode: 2, // Smoothed
    startPlayingDelay: 2200, // ms countdown before beat 0 (1000..5000)
    maxNotes: 0, // 0 = unlimited (faithful to original midi-playground!)
    bounceMinSpacing: 75, // ms minimum gap between bounces (30..260)
    squareSpeed: 560, // px/sec
    volume: 80,
    musicOffset: 0, // ms audio sync offset (-300..300)
    directionChangeChance: 35,
    hpDrainRate: 8,
    theatreMode: true,
    particleTrail: true,
    doColorBouncePegs: true,
    doParticlesOnBounce: true,
    shader: "bloom",

    // Enhanced Visuals & Original TODO Wishlist Features
    squareGlow: true,
    squareGlowDuration: 0.75,
    glowIntensity: 26,
    squareMinGlow: 10,
    shockwaveRings: true,
    motionRibbon: true,
    cameraPunch: false,
    reactiveShaderPulse: true,
    showGrid: true,
    seamlessCorridor: true, // Offscreen silhouette unified neon tunnel
    showPathPreview: true,  // Next-bounce dotted trajectory + ghost square
    endZoomOut: true,       // Cinematic whole-maze zoom-out at song end
    showLyrics: true,       // Single-line upward-flipping LRC ticker above dock
    lyricsOffsetMs: 0,      // User LRC sync offset (-2000..2000 ms)

    // Multi-Engine Beat / Onset / Audio-to-MIDI Settings
    detectionEngine: "superflux-js", // "superflux-js" | "essentia-wasm" | "basic-pitch-ai"
    onsetBandMode: "groove",         // "groove" | "mainline" | "full"
    beatQuantize: "8th",             // "8th" | "16th" | "off"
    onsetSensitivity: 0.50,          // 0.15..0.90
    aiMainlineOnly: true,            // Basic Pitch Skyline top-voice melody filter

    // Internal solver parameters
    backtrackChance: 0.03,
    backtrackAmount: 35,
    rainbowSpeed: 32,
    squareSwipeAnimSpeed: 4,
    particleAmount: 14
  };

  const STORAGE_KEY = "midi_playground_web_cfg_v2";

  function loadConfig() {
    const cfg = Object.assign({}, DEFAULT_CONFIG);
    try {
      const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        for (const k of Object.keys(DEFAULT_CONFIG)) {
          if (parsed[k] !== undefined) cfg[k] = parsed[k];
        }
      }
    } catch (_) {}
    return cfg;
  }

  function saveConfig(cfg) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
      }
    } catch (_) {}
  }

  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s /= 100;
    l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const toHex = (x) => Math.round(255 * x).toString(16).padStart(2, "0");
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
  }

  function getActiveThemeColors(cfg, nowSec) {
    const base = STAGE_THEMES[cfg.theme] || STAGE_THEMES.neon_cyber;
    if (!base.dynamicRainbow) return base;
    const hue1 = (nowSec * cfg.rainbowSpeed) % 360;
    const hue2 = (hue1 + 180) % 360;
    const bg = hslToHex(hue1, 80, 38);
    const hall = hslToHex(hue2, 78, 42);
    return Object.assign({}, base, {
      background: bg,
      hallway: hall,
      square: [bg, hslToHex(hue1 + 90, 85, 60), hslToHex(hue1 + 180, 85, 60), hslToHex(hue1 + 270, 85, 60)],
      glowColor: hslToHex(hue2, 95, 72)
    });
  }

  function createRng(seed) {
    let a = (seed === null || seed === undefined || seed === "")
      ? Math.floor(Math.random() * 2147483647)
      : Number(seed) >>> 0;
    return {
      seed: a,
      next: function () {
        let t = (a += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      }
    };
  }

  MP.STAGE_THEMES = STAGE_THEMES;
  MP.SHADER_LIST = SHADER_LIST;
  MP.CAMERA_MODES = CAMERA_MODES;
  MP.DETECTION_ENGINES = DETECTION_ENGINES;
  MP.DEFAULT_CONFIG = DEFAULT_CONFIG;
  MP.Config = loadConfig();
  MP.saveConfig = () => saveConfig(MP.Config);
  MP.resetConfig = () => {
    Object.assign(MP.Config, DEFAULT_CONFIG);
    saveConfig(MP.Config);
  };
  MP.getActiveThemeColors = getActiveThemeColors;
  MP.createRng = createRng;
})(window);
