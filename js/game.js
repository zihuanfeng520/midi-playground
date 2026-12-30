/**
 * MIDI Playground Web — Square Physics, Particles, Shockwaves, Camera (4 Modes) & Rhythm Scorekeeper
 * Faithful port of square.py, particle.py, camera.py, scorekeeper.py, hiticon.py, game.py
 * with upgraded neon glow, shockwave rings, motion ribbon & impact camera punch.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  // ---------------------------------------------------------------------------
  // 1. Particle & Shockwave Effects
  // ---------------------------------------------------------------------------
  class Particle {
    constructor(x, y, vx, vy, color, sizeMin = 6, sizeMax = 14) {
      this.x = x;
      this.y = y;
      this.vx = vx + (Math.random() * 2 - 1) * 0.55;
      this.vy = vy + (Math.random() * 2 - 1) * 0.55;
      this.size = sizeMin + Math.random() * (sizeMax - sizeMin);
      this.maxSize = this.size;
      this.color = color;
      this.rot = Math.random() * Math.PI * 2;
      this.vrot = (Math.random() - 0.5) * 8;
    }

    update(dt, particleSpeed) {
      const safeDt = Math.min(0.05, Math.max(0.001, dt));
      this.size -= 20 * safeDt;
      this.x += this.vx * particleSpeed * safeDt * 60;
      this.y += this.vy * particleSpeed * safeDt * 60;
      const drag = Math.pow(0.88, safeDt * 60);
      this.vx *= drag;
      this.vy *= drag;
      this.rot += this.vrot * safeDt;
      return this.size <= 0.4;
    }
  }

  class ShockwaveRing {
    constructor(x, y, color, maxRadius = 110) {
      this.x = x;
      this.y = y;
      this.color = color;
      this.radius = 12;
      this.maxRadius = maxRadius;
      this.age = 0;
      this.duration = 0.42;
    }

    update(dt) {
      this.age += dt;
      const t = Math.min(1, this.age / this.duration);
      const easeOut = 1 - Math.pow(1 - t, 3);
      this.radius = 14 + (this.maxRadius - 14) * easeOut;
      return this.age >= this.duration;
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Bouncing Square Entity
  // ---------------------------------------------------------------------------
  class Square {
    constructor(x = 0, y = 0, dx = 1, dy = 1) {
      this.x = x;
      this.y = y;
      this.dx = dx;
      this.dy = dy;
      this.lastBounceTime = -100;
      this.latestBounceDir = 0; // 0 = vertical wall (horiz flip), 1 = horizontal wall (vert flip)
      this.pastColors = [];
      this.trailPoints = [];
      this.died = false;
      this.glowStartMs = -10000;
      this.bouncePulse = 0; // 0..1 decaying pulse for shader/visual reactivity
    }

    reset(x = 0, y = 0, dx = 1, dy = 1) {
      this.x = x;
      this.y = y;
      this.dx = dx;
      this.dy = dy;
      this.lastBounceTime = -100;
      this.latestBounceDir = 0;
      this.pastColors = [];
      this.trailPoints = [];
      this.died = false;
      this.glowStartMs = -10000;
      this.bouncePulse = 0;
    }

    getColorIndex() {
      return Math.abs(Math.round((this.dx + 1) / 2 + this.dy + 1));
    }

    registerPastColor(hexColor, cfg) {
      const innerSize = Math.floor((cfg.SQUARE_SIZE || 50) * 0.8);
      const speed = Math.max(1, cfg.squareSwipeAnimSpeed || 4);
      for (let i = 0; i < speed; i++) {
        this.pastColors.unshift(hexColor);
      }
      if (this.pastColors.length > innerSize) {
        this.pastColors.length = innerSize;
      }
    }

    obeyBounce(bounce, nowMs) {
      this.glowStartMs = nowMs;
      this.bouncePulse = 1.0;
      this.x = bounce.x;
      this.y = bounce.y;
      this.dx = bounce.dx;
      this.dy = bounce.dy;
      this.latestBounceDir = bounce.bounceDir;
      this.lastBounceTime = bounce.time;
    }

    move(dt, speed) {
      if (this.died) return;
      this.x += this.dx * speed * dt;
      this.y += this.dy * speed * dt;
      this.bouncePulse = Math.max(0, this.bouncePulse - dt * 3.2);
      this.trailPoints.push({ x: this.x, y: this.y, t: 1.0 });
      if (this.trailPoints.length > 26) {
        this.trailPoints.shift();
      }
    }

    // Idle screensaver physics (from menu.py)
    updateScreensaver(dt, bounds, speed, sqSize, nowSec, nowMs) {
      this.move(dt, speed * 0.72);
      const half = sqSize * 0.5;
      let bounced = false;
      if (this.x + half > bounds.x + bounds.w) {
        this.x = bounds.x + bounds.w - half;
        this.dx = -1;
        this.latestBounceDir = 0;
        bounced = true;
      } else if (this.x - half < bounds.x) {
        this.x = bounds.x + half;
        this.dx = 1;
        this.latestBounceDir = 0;
        bounced = true;
      }
      if (this.y + half > bounds.y + bounds.h) {
        this.y = bounds.y + bounds.h - half;
        this.dy = -1;
        this.latestBounceDir = 1;
        bounced = true;
      } else if (this.y - half < bounds.y) {
        this.y = bounds.y + half;
        this.dy = 1;
        this.latestBounceDir = 1;
        bounced = true;
      }
      if (bounced) {
        this.glowStartMs = nowMs;
        this.lastBounceTime = nowSec;
        this.bouncePulse = 1.0;
      }
      return bounced;
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Camera with all 4 midi-playground follow modes + Free Cam + Punch Shake
  // ---------------------------------------------------------------------------
  class Camera {
    constructor() {
      this.x = 0;
      this.y = 0;
      this.ax = 0;
      this.ay = 0;
      this.bx = 0;
      this.by = 0;
      this.zoom = 1.0;
      this.targetZoom = 1.0;
      this.lockedOnSquare = true;
      this.lockType = 2; // 0=Center, 1=Lazy, 2=Smoothed, 3=Predictive
      this.shakeX = 0;
      this.shakeY = 0;
      this.shakeMag = 0;
    }

    snapTo(square, viewW, viewH) {
      this.x = square.x - viewW * 0.5;
      this.y = square.y - viewH * 0.5;
      this.ax = this.x;
      this.ay = this.y;
      this.bx = this.x;
      this.by = this.y;
    }

    punch(dirX, dirY, strength = 7) {
      this.shakeMag = Math.min(16, this.shakeMag + strength);
      this.shakeX += dirX * strength * 0.55;
      this.shakeY += dirY * strength * 0.55;
    }

    update(dt, square, viewW, viewH, keysDown, cfg) {
      const safeDt = Math.min(0.05, Math.max(0.001, dt));
      this.zoom += (this.targetZoom - this.zoom) * Math.min(1, safeDt * 10);

      if (!this.lockedOnSquare) {
        const shift = keysDown.has("ShiftLeft") || keysDown.has("ShiftRight") ? 2 : 1;
        const moveAmt = (cfg.CAMERA_SPEED || 620) * shift * safeDt / this.zoom;
        if (keysDown.has("KeyD")) this.x += moveAmt;
        if (keysDown.has("KeyA")) this.x -= moveAmt;
        if (keysDown.has("KeyS")) this.y += moveAmt;
        if (keysDown.has("KeyW")) this.y -= moveAmt;
      } else {
        const halfW = viewW * 0.5;
        const halfH = viewH * 0.5;
        const targetX = square.x - halfW;
        const targetY = square.y - halfH;

        if (this.lockType === 0) {
          // Center
          this.x = targetX;
          this.y = targetY;
        } else if (this.lockType === 1) {
          // Lazy
          const margin = Math.min(250, Math.min(viewW, viewH) * 0.28);
          if (square.x - viewW + margin > this.x) this.x = square.x - viewW + margin;
          if (square.y - viewH + margin > this.y) this.y = square.y - viewH + margin;
          if (square.x - margin < this.x) this.x = square.x - margin;
          if (square.y - margin < this.y) this.y = square.y - margin;
        } else if (this.lockType === 2) {
          // Smoothed (framerate-independent exponential smoothing)
          const k = 1 - Math.exp(-4.2 * safeDt);
          this.x += (targetX - this.x) * k;
          this.y += (targetY - this.y) * k;
        } else {
          // Predictive (leads ahead of square velocity)
          const k = 1 - Math.exp(-3.5 * safeDt);
          this.ax += (targetX - this.ax) * k;
          this.ay += (targetY - this.ay) * k;
          const leadX = square.x + square.dx * 110 - halfW;
          const leadY = square.y + square.dy * 110 - halfH;
          this.bx = targetX * 0.35 + leadX * 0.65;
          this.by = targetY * 0.35 + leadY * 0.65;
          this.x += (this.bx - this.x) * k;
          this.y += (this.by - this.y) * k;
        }
      }

      // Decay camera punch
      if (this.shakeMag > 0.1) {
        this.shakeMag *= Math.pow(0.76, safeDt * 60);
        this.shakeX *= Math.pow(0.78, safeDt * 60);
        this.shakeY *= Math.pow(0.78, safeDt * 60);
      } else {
        this.shakeMag = 0;
        this.shakeX = 0;
        this.shakeY = 0;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Rhythm Game Scorekeeper (Play Mode)
  // ---------------------------------------------------------------------------
  const HIT_STYLES = {
    perfect: { label: "PERFECT", color: "#30F2A8", hp: +3, isMiss: false },
    good:    { label: "GOOD",    color: "#38BDF8", hp: -1, isMiss: false },
    early:   { label: "EARLY",   color: "#FFD43B", hp: -2, isMiss: true },
    late:    { label: "LATE",    color: "#FF9F0A", hp: -1, isMiss: true },
    miss:    { label: "MISS",    color: "#FF453A", hp: -6, isMiss: true }
  };

  class Scorekeeper {
    constructor() {
      this.reset([]);
    }

    reset(noteTimes) {
      this.unhitNotes = noteTimes.slice();
      this.hitPopups = [];
      this.hp = 100;
      this.shownHp = 100;
      this.misses = 0;
      this.hits = 0;
      this.perfects = 0;
      this.combo = 0;
      this.maxCombo = 0;
      this.totalNotes = noteTimes.length;
      this.recentKeys = []; // for visual keystrokes HUD
    }

    update(dt, songTime, square, cfg) {
      this.hp = Math.max(0, Math.min(100, this.hp));
      if (songTime > 0 && !square.died && this.unhitNotes.length > 0) {
        this.hp = Math.max(0, this.hp - (cfg.hpDrainRate || 8) * dt);
      }
      const damp = 1 - Math.exp(-10 * dt);
      this.shownHp += (this.hp - this.shownHp) * damp;

      // Mark late missed notes (> 120ms past note time)
      while (this.unhitNotes.length > 0 && this.unhitNotes[0] + 0.12 < songTime && !square.died) {
        this.unhitNotes.shift();
        this.hp = Math.max(0, this.hp - 6);
        this.misses++;
        this.combo = 0;
        this.spawnPopup("miss", square.x, square.y - 24);
      }

      // Age floating hit popups
      for (let i = this.hitPopups.length - 1; i >= 0; i--) {
        const p = this.hitPopups[i];
        p.age += dt;
        p.y -= 48 * dt;
        if (p.age >= p.duration) this.hitPopups.splice(i, 1);
      }
    }

    spawnPopup(kind, x, y) {
      const st = HIT_STYLES[kind];
      this.hitPopups.push({
        kind,
        label: st.label,
        color: st.color,
        x,
        y,
        age: 0,
        duration: 0.65
      });
    }

    registerKeypress(songTime, square, keyLabel) {
      this.recentKeys.push({ label: keyLabel, time: performance.now() });
      if (this.recentKeys.length > 6) this.recentKeys.shift();

      if (square.died || this.unhitNotes.length === 0) return null;

      for (let i = 0; i < this.unhitNotes.length; i++) {
        const ts = this.unhitNotes[i];
        const offset = songTime - ts; // negative = early, positive = late
        if (offset < -0.12) {
          // Too early for the next note
          return null;
        }
        let kind = null;
        if (offset > 0.06) kind = "late";
        else if (offset >= -0.06) kind = "perfect";
        else if (offset >= -0.09) kind = "good";
        else if (offset >= -0.12) kind = "early";

        if (kind) {
          this.unhitNotes.splice(i, 1);
          const st = HIT_STYLES[kind];
          this.hp = Math.max(0, Math.min(100, this.hp + st.hp));
          if (st.isMiss) {
            this.misses++;
            this.combo = 0;
          } else {
            this.hits++;
            if (kind === "perfect") this.perfects++;
            this.combo++;
            if (this.combo > this.maxCombo) this.maxCombo = this.combo;
          }
          this.spawnPopup(kind, square.x, square.y - 26);
          return kind;
        }
      }
      return null;
    }

    getStats(pastBouncesCount) {
      const denom = Math.max(1, pastBouncesCount);
      const totalDenom = Math.max(1, this.totalNotes);
      const acc = Math.max(0, Math.min(100, ((denom - this.misses) / denom) * 100));
      const totalAcc = Math.max(0, Math.min(100, ((totalDenom - this.misses) / totalDenom) * 100));
      return {
        acc: acc.toFixed(1),
        totalAcc: totalAcc.toFixed(1),
        combo: this.combo,
        maxCombo: this.maxCombo,
        misses: this.misses,
        perfects: this.perfects,
        hp: this.hp
      };
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Game State Engine (coordinates World, Square, Camera, Audio, Play Mode)
  // ---------------------------------------------------------------------------
  class GameEngine {
    constructor(audioPlayer) {
      this.audio = audioPlayer;
      this.square = new Square(0, 0, 1, 1);
      this.camera = new Camera();
      this.scorekeeper = new Scorekeeper();
      this.particles = [];
      this.shockwaves = [];
      this.keysDown = new Set();

      this.mode = "idle"; // "idle" | "playing" | "paused" | "finished"
      this.map = null;
      this.bounceCursor = 0;

      // Timing (in seconds relative to startPlayingDelay countdown)
      // timelineSec starts at -delaySec, audio plays when timelineSec >= 0
      this.timelineSec = 0;
      this.audioTriggered = false;
      this.lastFrameMs = performance.now();
      this.frameCount = 0;
      this.audioEnergy = { total: 0, bass: 0, high: 0 };
      this.onBounceCallback = null;
      this.onStateChange = null;
    }

    loadMap(mapData, cfg, viewW, viewH) {
      this.map = mapData;
      this.resetRun(cfg, viewW, viewH, false);
    }

    resetRun(cfg, viewW, viewH, autoStart = true) {
      this.particles = [];
      this.shockwaves = [];
      this.bounceCursor = 0;
      this.audioTriggered = false;
      this.audio.stop();

      if (!this.map || this.map.bounces.length === 0) {
        this.mode = "idle";
        return;
      }

      for (const peg of this.map.pegs) peg.hitTime = -1;

      const delaySec = (cfg.startPlayingDelay ?? 2200) / 1000;
      this.timelineSec = -delaySec;

      // Position square cleanly before the first note so it glides right into bounce[0]!
      const firstBounce = this.map.bounces[0];
      const speed = cfg.squareSpeed || 560;
      // Back-project from origin (0,0) along (-1, -1) during countdown so at t=0 it is at (0,0)
      const startX = -1 * speed * delaySec;
      const startY = -1 * speed * delaySec;
      this.square.reset(startX, startY, 1, 1);

      this.camera.lockType = cfg.cameraMode ?? 2;
      this.camera.lockedOnSquare = true;
      this.camera.zoom = 1.0;
      this.camera.targetZoom = 1.0;
      this.camera.snapTo(this.square, viewW, viewH);
      this.isOverviewZooming = false;

      this.scorekeeper.reset(this.map.filteredNotes);
      this.mode = autoStart ? "playing" : "paused";
      if (this.onStateChange) this.onStateChange(this.mode);
    }

    togglePlay(cfg, viewW, viewH) {
      if (!this.map) return;
      if (this.mode === "playing") {
        this.mode = "paused";
        if (this.audioTriggered) this.audio.pause();
      } else if (this.mode === "paused") {
        this.mode = "playing";
        if (this.audioTriggered) {
          this.audio.playFrom(Math.max(0, this.timelineSec));
        }
      } else {
        this.resetRun(cfg, viewW, viewH, true);
      }
      if (this.onStateChange) this.onStateChange(this.mode);
    }

    seekTo(targetSec, cfg, viewW, viewH) {
      if (!this.map || !this.audio.buffer) return;
      const clamped = Math.max(0, Math.min(this.audio.buffer.duration - 0.05, targetSec));
      this.timelineSec = clamped;
      this.particles = [];
      this.shockwaves = [];
      this.square.died = false;
      this.square.trailPoints = [];

      // Find the bounce index right after clamped
      const bounces = this.map.bounces;
      let idx = 0;
      while (idx < bounces.length && bounces[idx].time <= clamped) {
        this.map.pegs[idx].hitTime = bounces[idx].time;
        idx++;
      }
      for (let j = idx; j < this.map.pegs.length; j++) {
        this.map.pegs[j].hitTime = -1;
      }
      this.bounceCursor = idx;

      const speed = cfg.squareSpeed || 560;
      if (idx === 0) {
        this.square.x = speed * clamped;
        this.square.y = speed * clamped;
        this.square.dx = 1;
        this.square.dy = 1;
      } else if (idx >= bounces.length) {
        const last = bounces[bounces.length - 1];
        this.square.x = last.x;
        this.square.y = last.y;
        this.square.dx = 0;
        this.square.dy = 0;
      } else {
        const prev = bounces[idx - 1];
        const dt = clamped - prev.time;
        this.square.x = prev.x + prev.dx * speed * dt;
        this.square.y = prev.y + prev.dy * speed * dt;
        this.square.dx = prev.dx;
        this.square.dy = prev.dy;
      }

      this.camera.snapTo(this.square, viewW, viewH);
      this.scorekeeper.reset(this.map.filteredNotes.filter((n) => n >= clamped));

      this.audioTriggered = true;
      if (this.mode === "playing") {
        this.audio.playFrom(clamped);
      } else {
        this.audio.pauseOffset = clamped;
      }
    }

    handleGameplayInput(keyLabel, cfg) {
      if (this.mode !== "playing" || cfg.theatreMode || !this.camera.lockedOnSquare) return;
      const songTime = this.timelineSec + (cfg.musicOffset || 0) / 1000;
      if (songTime < -0.18) return;
      const result = this.scorekeeper.registerKeypress(songTime, this.square, keyLabel);
      if (result === "perfect") this.audio.playClickSound(880, 0.04);
      else if (result === "good") this.audio.playClickSound(640, 0.04);
      else if (result) this.audio.playClickSound(320, 0.05);
    }

    spawnBounceBurst(x, y, dirX, dirY, color, cfg) {
      const amount = cfg.particleAmount || 14;
      for (let i = 0; i < amount; i++) {
        this.particles.push(
          new Particle(
            x + (Math.random() - 0.5) * 20,
            y + (Math.random() - 0.5) * 20,
            dirX * (0.45 + Math.random() * 0.9),
            dirY * (0.45 + Math.random() * 0.9),
            color,
            6,
            13
          )
        );
      }
    }

    update(nowMs, viewW, viewH, cfg) {
      const rawDt = (nowMs - this.lastFrameMs) / 1000;
      this.lastFrameMs = nowMs;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.frameCount++;

      const nowSec = nowMs / 1000;
      const theme = MP.getActiveThemeColors(cfg, nowSec);
      this.camera.lockType = cfg.cameraMode ?? 2;

      // Update live audio energy
      this.audioEnergy = this.audio.getAudioEnergy();

      // IDLE SCREENSAVER MODE (live bouncing square behind welcome / no track)
      if (this.mode === "idle" || !this.map) {
        const margin = Math.min(viewW, viewH) * 0.14;
        const box = {
          x: margin,
          y: margin,
          w: Math.max(240, viewW - margin * 2),
          h: Math.max(200, viewH - margin * 2)
        };
        if (this.square.x < box.x || this.square.x > box.x + box.w || this.square.y < box.y || this.square.y > box.y + box.h) {
          this.square.x = box.x + box.w * 0.35;
          this.square.y = box.y + box.h * 0.45;
        }
        const bounced = this.square.updateScreensaver(dt, box, cfg.squareSpeed || 560, cfg.SQUARE_SIZE, nowSec, nowMs);
        const sqCol = theme.square[this.square.getColorIndex() % theme.square.length];
        this.square.registerPastColor(sqCol, cfg);

        if (bounced) {
          const burstColor = cfg.doColorBouncePegs ? sqCol : theme.hallway;
          if (cfg.doParticlesOnBounce) {
            const dx = this.square.latestBounceDir === 0 ? this.square.dx : 0;
            const dy = this.square.latestBounceDir === 1 ? this.square.dy : 0;
            this.spawnBounceBurst(this.square.x, this.square.y, dx, dy, burstColor, cfg);
          }
          if (cfg.shockwaveRings) {
            this.shockwaves.push(new ShockwaveRing(this.square.x, this.square.y, sqCol, 95));
          }
        }
        if (cfg.particleTrail && this.frameCount % 2 === 0) {
          this.particles.push(new Particle(this.square.x, this.square.y, 0, 0, theme.background, 5, 9));
        }
        this.updateEffects(dt, cfg);
        return { dt, nowSec, theme, screensaverBox: box };
      }

      // PAUSED OR FINISHED MODE: allow free-cam, particles decay, and cinematic end-of-song zoom-out!
      if (this.mode === "paused" || this.mode === "finished") {
        if (this.mode === "finished" && cfg.endZoomOut && this.camera.lockedOnSquare && this.map && this.map.bounds) {
          this.applyEndZoomOut(dt, viewW, viewH);
        } else {
          this.camera.update(dt, this.square, viewW, viewH, this.keysDown, cfg);
        }
        this.updateEffects(dt, cfg);
        return { dt, nowSec, theme, screensaverBox: null };
      }

      // PLAYING MODE
      if (!this.audioTriggered) {
        this.timelineSec += dt;
        if (this.timelineSec >= 0) {
          this.audioTriggered = true;
          this.audio.playFrom(0);
          // Snap exact origin at t=0
          this.square.x = 0;
          this.square.y = 0;
          this.square.dx = 1;
          this.square.dy = 1;
        }
      } else if (this.audio.isPlaying) {
        // Smooth PLL clock locked to Web Audio hardware without WASAPI buffer-step jitter
        this.timelineSec = this.audio.getCurrentTime(nowMs);
      } else {
        this.timelineSec += dt;
        if (this.audio.buffer && this.timelineSec >= this.audio.buffer.duration + 0.4) {
          this.mode = "finished";
          if (this.onStateChange) this.onStateChange(this.mode);
        }
      }

      const syncTime = this.timelineSec + (cfg.musicOffset || 0) / 1000;
      const bounces = this.map.bounces;
      const speed = cfg.squareSpeed || 560;

      // Trigger all bounces whose timestamps have been reached
      while (!this.square.died && this.bounceCursor < bounces.length && syncTime >= bounces[this.bounceCursor].time) {
        const b = bounces[this.bounceCursor];
        const peg = this.map.pegs[this.bounceCursor];
        const prevDx = this.square.dx;
        const prevDy = this.square.dy;

        this.square.obeyBounce(b, nowMs);
        peg.hitTime = syncTime;

        const changedX = prevDx !== b.dx ? -b.dx : 0;
        const changedY = prevDy !== b.dy ? -b.dy : 0;

        const impactColor = cfg.doColorBouncePegs ? peg.color : theme.hallway;
        if (cfg.doParticlesOnBounce) {
          this.spawnBounceBurst(b.x, b.y, -changedX, -changedY, impactColor, cfg);
        }
        if (cfg.shockwaveRings) {
          this.shockwaves.push(new ShockwaveRing(b.x, b.y, peg.color, 125));
        }
        if (cfg.cameraPunch) {
          this.camera.punch(changedX, changedY, 6.5);
        }

        this.bounceCursor++;
        if (this.onBounceCallback) this.onBounceCallback(b, this.bounceCursor);

        // Stop square cleanly at final bounce (exact midi-playground behavior)
        if (this.bounceCursor >= bounces.length) {
          this.square.dx = 0;
          this.square.dy = 0;
          this.square.x = b.x;
          this.square.y = b.y;
        }
      }

      // Compute exact analytical position between bounces when audio is playing (eliminates any frame drift!)
      if (!this.square.died && this.bounceCursor < bounces.length) {
        if (this.timelineSec < 0) {
          this.square.move(dt, speed);
        } else if (this.bounceCursor === 0) {
          this.square.x = speed * Math.max(0, syncTime);
          this.square.y = speed * Math.max(0, syncTime);
          this.square.trailPoints.push({ x: this.square.x, y: this.square.y, t: 1.0 });
          if (this.square.trailPoints.length > 28) this.square.trailPoints.shift();
          this.square.bouncePulse = Math.max(0, this.square.bouncePulse - dt * 3.4);
        } else {
          const prev = bounces[this.bounceCursor - 1];
          const segDt = Math.max(0, syncTime - prev.time);
          this.square.x = prev.x + prev.dx * speed * segDt;
          this.square.y = prev.y + prev.dy * speed * segDt;
          this.square.trailPoints.push({ x: this.square.x, y: this.square.y, t: 1.0 });
          if (this.square.trailPoints.length > 28) this.square.trailPoints.shift();
          this.square.bouncePulse = Math.max(0, this.square.bouncePulse - dt * 3.4);
        }
      } else {
        this.square.bouncePulse = Math.max(0, this.square.bouncePulse - dt * 3.4);
      }

      // Register directional swipe color band
      const sqCol = theme.square[this.square.getColorIndex() % theme.square.length];
      this.square.registerPastColor(sqCol, cfg);

      // Continuous particle trail
      if (cfg.particleTrail && !this.square.died && (this.square.dx !== 0 || this.square.dy !== 0) && this.frameCount % 2 === 0) {
        this.particles.push(new Particle(this.square.x, this.square.y, 0, 0, theme.background, 5, 10));
      }

      // Play Mode HP & scoring
      if (!cfg.theatreMode) {
        this.scorekeeper.update(dt, syncTime, this.square, cfg);
        if (this.scorekeeper.hp <= 0 && !this.square.died) {
          this.square.died = true;
          this.square.dx = 0;
          this.square.dy = 0;
          this.audio.stop();
          this.audio.playDeathSound();
          for (let i = 0; i < 110; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.5 + Math.random() * 2.8;
            this.particles.push(
              new Particle(
                this.square.x,
                this.square.y,
                Math.cos(ang) * spd,
                Math.sin(ang) * spd,
                i % 2 === 0 ? sqCol : theme.hallway,
                6,
                16
              )
            );
          }
          if (cfg.shockwaveRings) {
            this.shockwaves.push(new ShockwaveRing(this.square.x, this.square.y, "#FF453A", 220));
          }
          if (this.onStateChange) this.onStateChange("failed");
        }
      }

      // Smooth end-of-song whole-maze overview zoom-out once final bounce is reached
      const reachedEnd = this.bounceCursor >= bounces.length && bounces.length > 1;
      if (reachedEnd && cfg.endZoomOut && this.camera.lockedOnSquare && this.map.bounds && !this.square.died) {
        this.applyEndZoomOut(dt, viewW, viewH);
      } else {
        this.camera.update(dt, this.square, viewW, viewH, this.keysDown, cfg);
      }
      this.updateEffects(dt, cfg);

      return { dt, nowSec, theme, screensaverBox: null };
    }

    applyEndZoomOut(dt, viewW, viewH) {
      const b = this.map.bounds;
      const fitZoom = Math.max(0.05, Math.min(0.95, Math.min((viewW * 0.78) / b.width, (viewH * 0.72) / b.height)));
      const targetX = b.cx - viewW * 0.5;
      const targetY = b.cy - viewH * 0.5;
      const k = 1 - Math.exp(-1.85 * Math.min(0.05, dt));
      this.camera.x += (targetX - this.camera.x) * k;
      this.camera.y += (targetY - this.camera.y) * k;
      this.camera.zoom += (fitZoom - this.camera.zoom) * k;
      this.camera.targetZoom = this.camera.zoom;
      this.isOverviewZooming = true;
    }

    getUpcomingBounce() {
      if (!this.map || this.bounceCursor >= this.map.bounces.length) return null;
      return this.map.bounces[this.bounceCursor];
    }

    updateEffects(dt, cfg) {
      const pSpeed = cfg.PARTICLE_SPEED || 10;
      for (let i = this.particles.length - 1; i >= 0; i--) {
        if (this.particles[i].update(dt, pSpeed)) {
          this.particles.splice(i, 1);
        }
      }
      if (this.particles.length > 420) {
        this.particles.splice(0, this.particles.length - 420);
      }
      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        if (this.shockwaves[i].update(dt)) {
          this.shockwaves.splice(i, 1);
        }
      }
    }
  }

  MP.GameEngine = GameEngine;
})(window);
