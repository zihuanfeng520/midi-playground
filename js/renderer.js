/**
 * MIDI Playground Web — Stage Renderer (Canvas2D + Neon Bloom + WebGL Output + Waveform Timeline)
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  class StageRenderer {
    constructor(displayCanvas) {
      this.displayCanvas = displayCanvas;
      this.offscreen = document.createElement("canvas");
      this.ctx = this.offscreen.getContext("2d", { alpha: false });
      this.corridorMask = document.createElement("canvas");
      this.corridorCtx = this.corridorMask.getContext("2d");
      this.compositor = new MP.ShaderCompositor(displayCanvas);
      this.viewW = 1280;
      this.viewH = 720;
      this.dpr = 1;
      this.resize();
    }

    resize() {
      const rect = this.displayCanvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(320, Math.floor(rect.width || window.innerWidth));
      const h = Math.max(240, Math.floor(rect.height || window.innerHeight));
      this.viewW = w;
      this.viewH = h;
      this.dpr = dpr;

      const pw = Math.floor(w * dpr);
      const ph = Math.floor(h * dpr);
      if (this.displayCanvas.width !== pw || this.displayCanvas.height !== ph) {
        this.displayCanvas.width = pw;
        this.displayCanvas.height = ph;
        this.offscreen.width = pw;
        this.offscreen.height = ph;
        this.corridorMask.width = pw;
        this.corridorMask.height = ph;
      }
    }

    renderFrame(engine, frameInfo, cfg) {
      const ctx = this.ctx;
      const w = this.viewW;
      const h = this.viewH;
      const theme = frameInfo.theme;
      const nowMs = performance.now();
      const sqSize = cfg.SQUARE_SIZE || 50;
      const energy = engine.audioEnergy || { total: 0, bass: 0, high: 0 };

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // 1. Background fill
      ctx.fillStyle = theme.background;
      ctx.fillRect(0, 0, w, h);

      // 2. Subtle parallax grid & audio-reactive ambient spotlight
      const cam = engine.camera;
      const zoom = frameInfo.screensaverBox ? 1.0 : cam.zoom;
      const camX = frameInfo.screensaverBox ? 0 : (cam.x + cam.shakeX);
      const camY = frameInfo.screensaverBox ? 0 : (cam.y + cam.shakeY);

      if (cfg.showGrid && theme.grid && theme.grid !== "rgba(0, 0, 0, 0.0)") {
        this.drawParallaxGrid(ctx, w, h, camX, camY, zoom, theme.grid);
      }

      // World transform
      ctx.save();
      if (!frameInfo.screensaverBox) {
        ctx.translate(w * 0.5, h * 0.5);
        ctx.scale(zoom, zoom);
        ctx.translate(-w * 0.5 - camX, -h * 0.5 - camY);
      }

      const sq = engine.square;
      const sqColor = theme.square[sq.getColorIndex() % theme.square.length];

      // Ambient beat-reactive radial halo behind square (for neon/dark themes)
      if (theme.glow && !sq.died) {
        const haloR = 220 + sq.bouncePulse * 95 + energy.bass * 120;
        const grad = ctx.createRadialGradient(sq.x, sq.y, 10, sq.x, sq.y, haloR);
        grad.addColorStop(0, hexToRgba(sqColor, 0.16 + sq.bouncePulse * 0.14));
        grad.addColorStop(0.5, hexToRgba(theme.glowColor || sqColor, 0.05));
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sq.x, sq.y, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Draw Safe Areas / Corridor Hallway (or Idle Screensaver Box)
      if (frameInfo.screensaverBox) {
        const b = frameInfo.screensaverBox;
        ctx.fillStyle = theme.hallway;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        if (theme.hallwayStroke) {
          ctx.strokeStyle = theme.hallwayStroke;
          ctx.lineWidth = 2;
          ctx.strokeRect(b.x, b.y, b.w, b.h);
        }
      } else if (engine.map) {
        const viewPad = 180 / zoom;
        const visLeft = camX - (w * (1 / zoom - 1)) * 0.5 - viewPad;
        const visTop = camY - (h * (1 / zoom - 1)) * 0.5 - viewPad;
        const visRight = visLeft + w / zoom + viewPad * 2;
        const visBottom = visTop + h / zoom + viewPad * 2;

        // Pass A: Seamless Unified Neon Corridor Outline (zero internal rectangle crossing seams!)
        if (theme.hallwayStroke && theme.hallwayStroke !== "rgba(0, 0, 0, 0.0)") {
          if (cfg.seamlessCorridor) {
            const cctx = this.corridorCtx;
            cctx.setTransform(1, 0, 0, 1, 0, 0);
            cctx.clearRect(0, 0, this.corridorMask.width, this.corridorMask.height);
            cctx.save();
            cctx.scale(this.dpr, this.dpr);
            cctx.translate(w * 0.5, h * 0.5);
            cctx.scale(zoom, zoom);
            cctx.translate(-w * 0.5 - camX, -h * 0.5 - camY);
            // Draw opaque silhouette expanded by border thickness (no double-alpha seams!)
            const padStroke = Math.max(2.5, 2.5 / Math.max(0.25, zoom));
            cctx.fillStyle = toOpaqueRgb(theme.hallwayStroke);
            for (let i = 0; i < engine.map.safeAreas.length; i++) {
              const r = engine.map.safeAreas[i];
              if (r.x + r.w < visLeft || r.x > visRight || r.y + r.h < visTop || r.y > visBottom) continue;
              cctx.fillRect(r.x - padStroke, r.y - padStroke, r.w + padStroke * 2, r.h + padStroke * 2);
            }
            cctx.restore();

            // Composite unified outer neon silhouette in screen space
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalAlpha = extractAlpha(theme.hallwayStroke);
            ctx.drawImage(this.corridorMask, 0, 0);
            ctx.restore();
          } else {
            ctx.fillStyle = theme.hallwayStroke;
            for (let i = 0; i < engine.map.safeAreas.length; i++) {
              const r = engine.map.safeAreas[i];
              if (r.x + r.w < visLeft || r.x > visRight || r.y + r.h < visTop || r.y > visBottom) continue;
              ctx.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
            }
          }
        }

        // Pass B: Solid seamless hallway fill
        ctx.fillStyle = theme.hallway;
        for (let i = 0; i < engine.map.safeAreas.length; i++) {
          const r = engine.map.safeAreas[i];
          if (r.x + r.w < visLeft || r.x > visRight || r.y + r.h < visTop || r.y > visBottom) continue;
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }

        // Pass C: Next-Bounce Path Prediction Line & Ghost Square (from original TODO wishlist!)
        if (cfg.showPathPreview && !sq.died && engine.mode === "playing") {
          const upcoming = engine.getUpcomingBounce();
          if (upcoming) {
            const dist = Math.hypot(upcoming.x - sq.x, upcoming.y - sq.y);
            const proximity = Math.max(0, Math.min(1, 1 - dist / 480));
            ctx.save();
            ctx.strokeStyle = hexToRgba(sqColor, 0.24 + proximity * 0.28);
            ctx.lineWidth = 2;
            ctx.setLineDash([7, 7]);
            ctx.beginPath();
            ctx.moveTo(sq.x, sq.y);
            ctx.lineTo(upcoming.x, upcoming.y);
            ctx.stroke();
            ctx.setLineDash([]);

            // Ghost square at exact upcoming impact spot
            const gSize = sqSize * (1.0 + (1 - proximity) * 0.16);
            ctx.strokeStyle = hexToRgba(sqColor, 0.22 + proximity * 0.50);
            ctx.lineWidth = 2;
            roundRectPath(ctx, upcoming.x - gSize * 0.5, upcoming.y - gSize * 0.5, gSize, gSize, 6);
            ctx.stroke();
            ctx.restore();
          }
        }

        // 4. Draw Bounce Pegs (authentic midi-playground pegs + neon impact flash & recoil!)
        const syncTime = engine.timelineSec + (cfg.musicOffset || 0) / 1000;
        const pegs = engine.map.pegs;
        for (let i = 0; i < pegs.length; i++) {
          const peg = pegs[i];
          const r = peg.rect;
          if (r.x + r.w < visLeft || r.x > visRight || r.y + r.h < visTop || r.y > visBottom) continue;

          const isHit = peg.hitTime >= 0 && syncTime >= peg.time - 0.02;
          const timeSinceHit = isHit ? Math.max(0, syncTime - peg.hitTime) : 99;
          const flash = isHit && timeSinceHit < 0.35 ? 1 - timeSinceHit / 0.35 : 0;

          let drawX = r.x;
          let drawY = r.y;
          let drawW = r.w;
          let drawH = r.h;

          if (flash > 0) {
            const expand = flash * 5;
            drawX -= expand * 0.5;
            drawY -= expand * 0.5;
            drawW += expand;
            drawH += expand;
          }

          if (cfg.doColorBouncePegs && isHit) {
            if (theme.glow && flash > 0.05) {
              // Fast multi-layer additive halo (avoids slow Canvas2D shadowBlur stalls)
              ctx.fillStyle = hexToRgba(peg.color, flash * 0.28);
              roundRectPath(ctx, drawX - 6, drawY - 6, drawW + 12, drawH + 12, 6);
              ctx.fill();
            }
            ctx.fillStyle = peg.color;
            roundRectPath(ctx, drawX, drawY, drawW, drawH, 3);
            ctx.fill();
          } else {
            ctx.fillStyle = theme.background;
            roundRectPath(ctx, drawX, drawY, drawW, drawH, 2);
            ctx.fill();
            if (theme.hallwayStroke && theme.hallwayStroke !== "rgba(0, 0, 0, 0.0)") {
              ctx.strokeStyle = theme.hallwayStroke;
              ctx.lineWidth = 1.2;
              ctx.stroke();
            }
          }
        }
      }

      // 5. Shockwave Rings
      for (let i = 0; i < engine.shockwaves.length; i++) {
        const sw = engine.shockwaves[i];
        const alpha = Math.max(0, 1 - sw.age / sw.duration);
        ctx.save();
        ctx.strokeStyle = hexToRgba(sw.color, alpha * 0.78);
        ctx.lineWidth = 1.5 + alpha * 3.5;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 6. Motion Ribbon behind Square
      if (cfg.motionRibbon && !sq.died && sq.trailPoints.length > 2) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let i = 1; i < sq.trailPoints.length; i++) {
          const p0 = sq.trailPoints[i - 1];
          const p1 = sq.trailPoints[i];
          const frac = i / sq.trailPoints.length;
          ctx.strokeStyle = hexToRgba(sqColor, frac * 0.28);
          ctx.lineWidth = sqSize * 0.68 * frac;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7. Particles
      for (let i = 0; i < engine.particles.length; i++) {
        const p = engine.particles[i];
        const half = p.size * 0.5;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0.15, Math.min(1, p.size / p.maxSize));
        ctx.fillRect(-half, -half, p.size, p.size);
        ctx.restore();
      }

      // 8. Bouncing Square with Squash & Stretch + Directional Swipe Bands + Neon Glow
      if (!sq.died) {
        this.drawSquare(ctx, sq, engine, frameInfo, theme, cfg, nowMs, sqColor, sqSize);
      }

      // 9. Floating Play Mode Hit Popups (world space)
      if (!cfg.theatreMode && !frameInfo.screensaverBox) {
        const popups = engine.scorekeeper.hitPopups;
        for (let i = 0; i < popups.length; i++) {
          const pop = popups[i];
          const alpha = Math.max(0, 1 - pop.age / pop.duration);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
          ctx.textAlign = "center";
          ctx.fillStyle = "#000000";
          ctx.fillText(pop.label, pop.x + 1, pop.y + 1);
          ctx.fillStyle = pop.color;
          ctx.fillText(pop.label, pop.x, pop.y);
          ctx.restore();
        }
      }

      ctx.restore(); // end world transform

      // 10. Screen-Space Overlays (Countdown & Play Mode Canvas HUD)
      if (!frameInfo.screensaverBox && engine.mode === "playing") {
        const syncTime = engine.timelineSec + (cfg.musicOffset || 0) / 1000;
        if (syncTime < 0) {
          const val = Math.abs(syncTime).toFixed(1) + "s";
          this.drawCountdown(ctx, w, h, val, 1.0);
        } else if (syncTime < 0.45) {
          const alpha = Math.max(0, 1 - syncTime / 0.45);
          this.drawCountdown(ctx, w, h, "GO", alpha);
        }
      }

      if (!frameInfo.screensaverBox && !cfg.theatreMode && engine.map) {
        this.drawPlayModeHUD(ctx, w, h, engine, theme);
      }

      ctx.restore();

      // 11. Run WebGL Post-Processing Shader Pass onto visible display canvas
      const pulse = cfg.reactiveShaderPulse
        ? Math.min(1.0, sq.bouncePulse * 0.72 + energy.bass * 0.55)
        : 0.0;
      this.compositor.setShader(cfg.shader || "bloom");
      this.compositor.render(this.offscreen, pulse);
    }

    drawParallaxGrid(ctx, w, h, camX, camY, zoom, gridColor) {
      const step = 64 * zoom;
      if (step < 16) return;
      const offX = ((-camX * zoom) % step + step) % step;
      const offY = ((-camY * zoom) % step + step) % step;

      ctx.save();
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = offX; x < w; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = offY; y < h; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    drawSquare(ctx, sq, engine, frameInfo, theme, cfg, nowMs, sqColor, sqSize) {
      // Exact squash & stretch bounce formula from game.py
      let drawW = sqSize;
      let drawH = sqSize;
      const refTime = frameInfo.screensaverBox
        ? frameInfo.nowSec
        : (engine.timelineSec + (cfg.musicOffset || 0) / 1000);

      const elapsedBounce = refTime - sq.lastBounceTime;
      if (elapsedBounce >= 0 && elapsedBounce < 0.22 && sq.lastBounceTime > -50) {
        const t = 1 - elapsedBounce / 0.22;
        const lerp = t * t * 1.15;
        if (sq.latestBounceDir === 1) {
          drawW += lerp * 6;
          drawH -= lerp * 10;
        } else {
          drawW -= lerp * 10;
          drawH += lerp * 6;
        }
      }
      drawW = Math.max(20, drawW);
      drawH = Math.max(20, drawH);

      const left = sq.x - drawW * 0.5;
      const top = sq.y - drawH * 0.5;

      // Fast layered neon aura (zero Canvas2D shadowBlur stalls, WebGL bloom amplifies it!)
      if (cfg.squareGlow && theme.glow) {
        const elapsed = (nowMs - sq.glowStartMs) / 1000;
        const dur = cfg.squareGlowDuration || 0.75;
        const progress = elapsed < dur ? Math.max(0, 1 - elapsed / dur) : 0;
        const auraColor = cfg.theme === "neon_cyber" ? sqColor : (theme.glowColor || "#FFFFFF");

        ctx.save();
        // Outer soft neon layers
        const pad2 = 10 + progress * 10;
        ctx.fillStyle = hexToRgba(auraColor, 0.14 + progress * 0.16);
        roundRectPath(ctx, left - pad2, top - pad2, drawW + pad2 * 2, drawH + pad2 * 2, 12);
        ctx.fill();

        const pad1 = 4 + progress * 4;
        ctx.fillStyle = hexToRgba(auraColor, 0.26 + progress * 0.22);
        roundRectPath(ctx, left - pad1, top - pad1, drawW + pad1 * 2, drawH + pad1 * 2, 8);
        ctx.fill();

        // Crisp glowing white rim
        ctx.strokeStyle = cfg.theme === "neon_cyber" ? "#FFFFFF" : (theme.glowColor || "#FFFFFF");
        ctx.lineWidth = 3.0;
        roundRectPath(ctx, left, top, drawW, drawH, 6);
        ctx.stroke();

        // Fill square core with swipe color bands
        this.drawSquareSwipeFill(ctx, left + 3, top + 3, drawW - 6, drawH - 6, sq, sqColor, true);
        ctx.restore();
      } else {
        // Classic midi-playground black border + directional swipe fill
        ctx.fillStyle = "#080A0F";
        roundRectPath(ctx, left, top, drawW, drawH, 4);
        ctx.fill();
        const pad = Math.max(3, Math.round(sqSize * 0.1));
        this.drawSquareSwipeFill(ctx, left + pad, top + pad, drawW - pad * 2, drawH - pad * 2, sq, sqColor, false);
      }
    }

    drawSquareSwipeFill(ctx, x, y, w, h, sq, fallbackColor, glossy) {
      const bands = sq.pastColors;
      if (!bands || bands.length === 0) {
        ctx.fillStyle = fallbackColor;
        ctx.fillRect(x, y, w, h);
        return;
      }
      const n = bands.length;
      const stripH = h / n;
      for (let i = 0; i < n; i++) {
        const idx = sq.dy !== 1 ? i : (n - 1 - i);
        ctx.fillStyle = bands[i];
        ctx.fillRect(x, y + idx * stripH, w, Math.ceil(stripH + 0.6));
      }
      if (glossy) {
        const shine = ctx.createLinearGradient(x, y, x, y + h);
        shine.addColorStop(0, "rgba(255,255,255,0.28)");
        shine.addColorStop(0.45, "rgba(255,255,255,0.03)");
        shine.addColorStop(1, "rgba(0,0,0,0.12)");
        ctx.fillStyle = shine;
        ctx.fillRect(x, y, w, h);
      }
    }

    drawCountdown(ctx, w, h, text, alpha) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 44px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillText(text, w * 0.5 + 2, h * 0.24 + 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(text, w * 0.5, h * 0.24);
      ctx.restore();
    }

    drawPlayModeHUD(ctx, w, h, engine, theme) {
      const sk = engine.scorekeeper;
      const stats = sk.getStats(engine.bounceCursor);

      // Sleek top-center HP bar (positioned cleanly below the floating toolbar)
      const barW = Math.min(360, w * 0.46);
      const barH = 14;
      const bx = (w - barW) * 0.5;
      const by = 92;

      ctx.save();
      ctx.fillStyle = "rgba(12, 14, 22, 0.72)";
      roundRectPath(ctx, bx - 4, by - 4, barW + 8, barH + 8, 10);
      ctx.fill();

      ctx.fillStyle = theme.hpBg || "#1E293B";
      roundRectPath(ctx, bx, by, barW, barH, 7);
      ctx.fill();

      const fillW = Math.max(0, (sk.shownHp / 100) * barW);
      if (fillW > 2) {
        const grad = ctx.createLinearGradient(bx, by, bx + barW, by);
        const fills = theme.hpFill || ["#38BDF8", "#30F2A8", "#FFD43B"];
        grad.addColorStop(0, fills[0]);
        grad.addColorStop(0.5, fills[1] || fills[0]);
        grad.addColorStop(1, fills[2] || fills[0]);
        ctx.fillStyle = grad;
        roundRectPath(ctx, bx, by, fillW, barH, 7);
        ctx.fill();
      }

      // Stats line under HP bar
      ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillText(
        `準確率 ${stats.acc}%   ·   總準確率 ${stats.totalAcc}%   ·   連擊 ${stats.combo}x`,
        w * 0.5,
        by + barH + 22
      );

      // Failure banner if HP depleted
      if (engine.square.died) {
        ctx.fillStyle = "rgba(10, 12, 18, 0.72)";
        roundRectPath(ctx, w * 0.5 - 190, h * 0.34, 380, 136, 20);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 69, 58, 0.55)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = "#FF453A";
        ctx.font = '700 26px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
        ctx.fillText("挑戰失敗", w * 0.5, h * 0.34 + 42);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = '500 15px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
        ctx.fillText(`準確率 ${stats.acc}%  ·  最高連擊 ${stats.maxCombo}x`, w * 0.5, h * 0.34 + 78);
        ctx.fillStyle = "rgba(235, 235, 245, 0.72)";
        ctx.font = '500 13px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
        ctx.fillText("按下 R 或點擊重播即可再次挑戰", w * 0.5, h * 0.34 + 108);
      }

      ctx.restore();
    }
  }

  // Interactive Waveform + Detected Onset Markers Canvas Renderer
  function drawWaveformTimeline(canvas, analysis, notes, currentSec, durationSec) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(28, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const dur = Math.max(0.1, durationSec || (analysis && analysis.duration) || 1);
    const progressFrac = Math.max(0, Math.min(1, currentSec / dur));
    const midY = h * 0.5;

    // Draw waveform bars
    const waveform = analysis && analysis.waveform;
    if (waveform && waveform.length > 0) {
      const barCount = Math.min(waveform.length, Math.floor(w / 3));
      const step = waveform.length / barCount;
      const barW = Math.max(1.5, w / barCount - 1.2);

      for (let i = 0; i < barCount; i++) {
        const val = waveform[Math.floor(i * step)] || 0;
        const x = (i / barCount) * w;
        const barH = Math.max(3, val * (h - 8));
        const frac = i / barCount;
        ctx.fillStyle = frac <= progressFrac
          ? "rgba(56, 189, 248, 0.92)"
          : "rgba(235, 235, 245, 0.28)";
        ctx.fillRect(x, midY - barH * 0.5, barW, barH);
      }
    }

    // Draw subtle tick markers for detected bounce notes
    if (notes && notes.length > 0) {
      ctx.fillStyle = "rgba(255, 212, 59, 0.72)";
      const maxTicks = 400;
      const stride = Math.max(1, Math.floor(notes.length / maxTicks));
      for (let i = 0; i < notes.length; i += stride) {
        const x = (notes[i] / dur) * w;
        if (x < 0 || x > w) continue;
        ctx.fillRect(x, h - 4, 1.5, 4);
      }
    }

    // Playhead indicator
    const px = progressFrac * w;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(px - 1, 0, 2, h);

    ctx.restore();
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function hexToRgba(hex, alpha) {
    if (!hex || hex[0] !== "#") return `rgba(255,255,255,${alpha})`;
    let c = hex.slice(1);
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    const num = parseInt(c, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function toOpaqueRgb(cssColor) {
    const m = String(cssColor).match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) return `rgb(${m[1]},${m[2]},${m[3]})`;
    return cssColor;
  }

  function extractAlpha(cssColor) {
    const m = String(cssColor).match(/rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/i);
    return m ? Math.max(0, Math.min(1, parseFloat(m[1]))) : 0.7;
  }

  MP.StageRenderer = StageRenderer;
  MP.drawWaveformTimeline = drawWaveformTimeline;
})(window);
