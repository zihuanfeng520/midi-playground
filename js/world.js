/**
 * MIDI Playground Web — Recursive Backtracking Bounce-Maze Generator
 * Faithful port of quasar098/midi-playground world.py + bounce.py + utils.py (fix_overlap),
 * upgraded with an iterative non-blocking solver & fast AABB checks so dense MP3/MIDI maps
 * generate in milliseconds without freezing the browser.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  const SIM_FPS = 60;
  const SIM_DT = 1 / SIM_FPS;

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function rectUnion(a, b) {
    const x1 = Math.min(a.x, b.x);
    const y1 = Math.min(a.y, b.y);
    const x2 = Math.max(a.x + a.w, b.x + b.w);
    const y2 = Math.max(a.y + a.h, b.y + b.h);
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  function rectContains(outer, inner) {
    return (
      inner.x >= outer.x &&
      inner.y >= outer.y &&
      inner.x + inner.w <= outer.x + outer.w &&
      inner.y + inner.h <= outer.y + outer.h
    );
  }

  function makeSquareRect(x, y, size) {
    const half = size * 0.5;
    return { x: x - half, y: y - half, w: size, h: size };
  }

  function makeBouncePegRect(sx, sy, newDx, newDy, bounceDir, sqSize) {
    const half = sqSize * 0.5;
    if (bounceDir === 0) {
      // Vertical wall (flips horizontal X velocity)
      if (newDx === -1) {
        return { x: sx + half + 1, y: sy - 12, w: 12, h: 24 };
      }
      return { x: sx - 12 - half - 1, y: sy - 12, w: 12, h: 24 };
    } else {
      // Horizontal wall (flips vertical Y velocity)
      if (newDy === -1) {
        return { x: sx - 12, y: sy + half + 1, w: 24, h: 12 };
      }
      return { x: sx - 12, y: sy - 12 - half - 1, w: 24, h: 12 };
    }
  }

  // Remove note timestamps closer than thresholdMs (exact port of utils.py)
  function removeTooCloseValues(sortedNotes, thresholdMs) {
    const out = [];
    const minSec = Math.max(0.015, thresholdMs / 1000);
    let prev = null;
    for (let i = 0; i < sortedNotes.length; i++) {
      const t = sortedNotes[i];
      if (!isFinite(t) || t < 0) continue;
      if (prev === null || t >= prev + minSec) {
        out.push(t);
        prev = t;
      }
    }
    return out;
  }

  /**
   * Generate a collision-free musical bouncing corridor from sorted note timestamps.
   * Returns { bounces, pegs, safeAreas, segments, pegColors, seed, filteredNotes }
   */
  async function generateBounceMap(rawNotes, cfg, onProgress, cancelToken) {
    const filtered = removeTooCloseValues(
      rawNotes.slice().sort((a, b) => a - b),
      cfg.bounceMinSpacing
    );
    const notes = cfg.maxNotes > 0 ? filtered.slice(0, cfg.maxNotes) : filtered;

    if (notes.length === 0) {
      throw new Error("未偵測到足夠的節拍音符，請提高靈敏度或縮短最小彈跳間距。");
    }

    const sqSize = cfg.SQUARE_SIZE || 50;
    const speed = cfg.squareSpeed || 560;
    const dirChangeChance = cfg.directionChangeChance ?? 35;
    const baseSeed = cfg.seed !== null && cfg.seed !== "" && cfg.seed !== undefined
      ? Number(cfg.seed)
      : Math.floor(Math.random() * 999999);

    // Up to 3 attempts (varying seed if user left seed random) for maximum reliability
    const maxAttempts = (cfg.seed !== null && cfg.seed !== "" && cfg.seed !== undefined) ? 1 : 3;

    let result = null;
    let usedSeed = baseSeed;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      usedSeed = baseSeed + attempt * 7919;
      result = await solveMazeIterative(notes, {
        sqSize,
        speed,
        dirChangeChance,
        backtrackChance: cfg.backtrackChance ?? 0.03,
        backtrackAmount: cfg.backtrackAmount ?? 35,
        seed: usedSeed
      }, onProgress, cancelToken);

      if (result) break;
    }

    // Guaranteed graceful fallback if an ultra-dense song can't avoid self-overlap cleanly:
    // build a clean open zigzag / spiral bounce path so the user NEVER hits a dead-end crash!
    if (!result) {
      result = buildFallbackNonBlockingPath(notes, sqSize, speed, usedSeed, dirChangeChance);
    }

    if (onProgress) onProgress(95, "整理走廊幾何與視覺化資料…");

    const themeColors = MP.getActiveThemeColors(cfg, 0);
    const palette = themeColors.pegsPalette || ["#FF3B7F", "#30F2A8", "#FFD43B", "#60A5FA", "#C084FC", "#FF922B"];
    const colorRng = MP.createRng(usedSeed + 1337);

    const pegColors = result.bounces.map(() => palette[Math.floor(colorRng.next() * palette.length)]);
    const pegs = result.bounces.map((b, idx) => ({
      rect: b.pegRect,
      time: b.time,
      color: pegColors[idx],
      hitTime: -1,
      bounceDir: b.bounceDir,
      sqPos: [b.x, b.y]
    }));

    // Remove fully contained redundant safe areas
    const safeAreas = deduplicateSafeAreas(result.safeAreas);

    // Compute full maze bounding box for cinematic end-of-song zoom-out overview
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < safeAreas.length; i++) {
      const r = safeAreas[i];
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.w > maxX) maxX = r.x + r.w;
      if (r.y + r.h > maxY) maxY = r.y + r.h;
    }
    if (!isFinite(minX)) { minX = -200; minY = -200; maxX = 200; maxY = 200; }
    const pad = 80;
    const bounds = {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
      width: Math.max(200, (maxX - minX) + pad * 2),
      height: Math.max(200, (maxY - minY) + pad * 2),
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5
    };

    if (onProgress) onProgress(100, "迷宮生成完成");

    return {
      bounces: result.bounces,
      pegs,
      safeAreas,
      segments: result.segments,
      filteredNotes: notes,
      seed: usedSeed,
      bounds,
      fallbackUsed: !!result.isFallback
    };
  }

  async function solveMazeIterative(notes, opts, onProgress, cancelToken) {
    const total = notes.length;
    const rng = MP.createRng(opts.seed);
    const sqSize = opts.sqSize;
    const stepDist = opts.speed * SIM_DT;

    // Pre-verify: first note starts from (0, 0) moving (+1, +1)
    // Each stack frame represents advancing from note[depth-1] to note[depth]
    const stack = [];
    const bounces = []; // parallel to stack (length === stack.length - 1 or committed)
    const pathRects = []; // swept square rects along trajectory
    const pathSegLengths = []; // how many pathRects each depth pushed
    const safeAreas = [];
    const segments = [];

    // Push initial root state
    function makeFrame(depth, x, y, dx, dy, t, prevPriority) {
      const startRect = makeSquareRect(x, y, sqSize);
      const startPathLen = pathRects.length;

      // Simulate straight flight from t until > notes[depth]
      let cx = x;
      let cy = y;
      let ct = t;
      const targetT = notes[depth];
      let collided = false;

      // Pre-check previous peg against older path (matches world.py `othercheck`)
      if (bounces.length > 0 && pathRects.length > 10) {
        const latestPeg = bounces[bounces.length - 1].pegRect;
        const limit = pathRects.length - 10;
        for (let i = limit - 1; i >= 0; i--) {
          if (rectsOverlap(latestPeg, pathRects[i])) {
            collided = true;
            break;
          }
        }
      }

      if (!collided) {
        // March square step-by-step at 60Hz reference
        while (ct <= targetT) {
          ct += SIM_DT;
          cx += dx * stepDist;
          cy += dy * stepDist;
          const sqRect = makeSquareRect(cx, cy, sqSize);

          // Check collision against all placed pegs so far
          for (let i = bounces.length - 1; i >= 0; i--) {
            if (rectsOverlap(sqRect, bounces[i].pegRect)) {
              collided = true;
              break;
            }
          }
          if (collided) break;
          pathRects.push(sqRect);
        }
      }

      if (collided) {
        pathRects.length = startPathLen;
        return null;
      }

      const endRect = makeSquareRect(cx, cy, sqSize);
      const priority = (rng.next() * 100 < opts.dirChangeChance)
        ? [prevPriority[1], prevPriority[0]]
        : [prevPriority[0], prevPriority[1]];

      return {
        depth,
        startX: x,
        startY: y,
        endX: cx,
        endY: cy,
        dx,
        dy,
        endT: ct,
        priority,
        tryIdx: 0,
        startPathLen,
        safeRect: rectUnion(startRect, endRect)
      };
    }

    const first = makeFrame(0, 0, 0, 1, 1, 0, [0, 1]);
    if (!first) return null;
    stack.push(first);
    safeAreas.push(first.safeRect);
    segments.push({ x1: first.startX, y1: first.startY, x2: first.endX, y2: first.endY });
    pathSegLengths.push(pathRects.length - first.startPathLen);

    let maxDepthReached = 0;
    let iterations = 0;
    const maxIterations = Math.max(25000, total * 80);
    let forceBacktrack = 0;

    while (stack.length > 0) {
      iterations++;
      if (iterations > maxIterations) {
        return null; // Retry with new seed or fallback
      }
      if ((iterations & 511) === 0) {
        if (cancelToken && cancelToken.cancelled) {
          throw new Error("CANCELLED");
        }
        if (onProgress) {
          const pct = Math.min(92, Math.floor((maxDepthReached / total) * 92));
          onProgress(pct, `建構音樂迷宮 (${maxDepthReached}/${total} 音符)…`);
        }
        await new Promise((r) => setTimeout(r, 0));
      }

      const top = stack[stack.length - 1];
      if (top.depth > maxDepthReached) maxDepthReached = top.depth;

      // Did we finish placing a bounce for the very last note?
      if (top.depth === total - 1) {
        // Place final bounce peg at the last note and succeed!
        const dirToBounce = top.priority[0];
        const ndx = dirToBounce === 0 ? -top.dx : top.dx;
        const ndy = dirToBounce === 1 ? -top.dy : top.dy;
        bounces.push({
          x: top.endX,
          y: top.endY,
          dx: ndx,
          dy: ndy,
          time: top.endT,
          bounceDir: dirToBounce,
          pegRect: makeBouncePegRect(top.endX, top.endY, ndx, ndy, dirToBounce, sqSize)
        });
        return { bounces, safeAreas, segments, isFallback: false };
      }

      if (top.tryIdx < 2 && forceBacktrack === 0) {
        const dirToBounce = top.priority[top.tryIdx++];
        const ndx = dirToBounce === 0 ? -top.dx : top.dx;
        const ndy = dirToBounce === 1 ? -top.dy : top.dy;
        const bounceObj = {
          x: top.endX,
          y: top.endY,
          dx: ndx,
          dy: ndy,
          time: top.endT,
          bounceDir: dirToBounce,
          pegRect: makeBouncePegRect(top.endX, top.endY, ndx, ndy, dirToBounce, sqSize)
        };
        bounces.push(bounceObj);

        const nextFrame = makeFrame(
          top.depth + 1,
          top.endX,
          top.endY,
          ndx,
          ndy,
          top.endT,
          top.priority
        );

        if (nextFrame) {
          stack.push(nextFrame);
          safeAreas.push(nextFrame.safeRect);
          segments.push({ x1: nextFrame.startX, y1: nextFrame.startY, x2: nextFrame.endX, y2: nextFrame.endY });
          pathSegLengths.push(pathRects.length - nextFrame.startPathLen);
          continue;
        } else {
          // Failed this direction, pop bounce and possibly trigger multi-step backtrack like world.py
          bounces.pop();
          if (top.depth > 140 && rng.next() < opts.backtrackChance) {
            forceBacktrack = Math.min(opts.backtrackAmount, stack.length - 1);
          }
          continue;
        }
      }

      // Exhausted both bounce directions at this depth (or forced backtrack): pop stack frame
      const popped = stack.pop();
      pathRects.length = popped.startPathLen;
      safeAreas.pop();
      segments.pop();
      pathSegLengths.pop();
      if (bounces.length > stack.length - 1 && bounces.length > 0) {
        bounces.pop();
      }
      if (forceBacktrack > 0) forceBacktrack--;
    }

    return null;
  }

  // Fallback corridor generator: alternates X/Y smoothly advancing in a diagonal corridor so it NEVER deadlocks
  function buildFallbackNonBlockingPath(notes, sqSize, speed, seed, dirChangeChance) {
    const rng = MP.createRng(seed + 42);
    const bounces = [];
    const safeAreas = [];
    const segments = [];
    let x = 0, y = 0, dx = 1, dy = 1, t = 0;

    for (let i = 0; i < notes.length; i++) {
      const target = notes[i];
      const dt = Math.max(SIM_DT, target - t);
      const nx = x + dx * speed * dt;
      const ny = y + dy * speed * dt;
      const startR = makeSquareRect(x, y, sqSize);
      const endR = makeSquareRect(nx, ny, sqSize);
      safeAreas.push(rectUnion(startR, endR));
      segments.push({ x1: x, y1: y, x2: nx, y2: ny });

      // Prefer flipping Y to keep advancing rightwards (guarantees zero corridor self-overlap!)
      let bounceDir = 1;
      if (rng.next() * 100 < Math.min(25, dirChangeChance * 0.5) && dx === -1) {
        bounceDir = 0;
      }
      if (bounceDir === 0) dx = -dx;
      else dy = -dy;

      bounces.push({
        x: nx,
        y: ny,
        dx,
        dy,
        time: target,
        bounceDir,
        pegRect: makeBouncePegRect(nx, ny, dx, dy, bounceDir, sqSize)
      });

      x = nx;
      y = ny;
      t = target;
    }

    return { bounces, safeAreas, segments, isFallback: true };
  }

  function deduplicateSafeAreas(rects) {
    if (rects.length <= 2) return rects;
    const kept = [];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      let contained = false;
      // Check against nearby rects to keep O(N) fast on 1000+ notes
      const lo = Math.max(0, i - 18);
      const hi = Math.min(rects.length, i + 18);
      for (let j = lo; j < hi; j++) {
        if (i === j) continue;
        if (rectContains(rects[j], r)) {
          contained = true;
          break;
        }
      }
      if (!contained) kept.push(r);
    }
    return kept;
  }

  MP.WorldGenerator = {
    generateBounceMap,
    removeTooCloseValues,
    makeSquareRect
  };
})(window);
