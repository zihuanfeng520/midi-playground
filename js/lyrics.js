/**
 * MIDI Playground Web — LRC Lyrics Parser & Upward-Rolling Single-Line Lyric Ticker
 * Supports UTF-8 / GB18030 / Big5 Chinese LRC files, multi-timestamp lines,
 * [offset:ms] tags, dual-language synced lines, and smooth upward flip transitions.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  function decodeLrcBuffer(arrayBuffer) {
    // 1. Try strict UTF-8 first
    try {
      const dec = new TextDecoder("utf-8", { fatal: true });
      return dec.decode(arrayBuffer).replace(/^\uFEFF/, "");
    } catch (_) {}

    // 2. Fallback to GB18030 (common for Simplified Chinese LRC from NetEase / QQ Music)
    try {
      return new TextDecoder("gb18030", { fatal: false }).decode(arrayBuffer);
    } catch (_) {}

    // 3. Fallback to Big5 or loose UTF-8
    try {
      return new TextDecoder("big5", { fatal: false }).decode(arrayBuffer);
    } catch (_) {
      return new TextDecoder("utf-8", { fatal: false }).decode(arrayBuffer);
    }
  }

  /**
   * Parses LRC text -> { lines: [{ time, text, sub }], fileOffsetMs, meta }
   */
  function parseLrcText(rawText) {
    const rawLines = String(rawText || "").split(/\r?\n/);
    const meta = {};
    let fileOffsetMs = 0;
    const entries = [];

    const timeTagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    const metaTagRe = /^\[(ti|ar|al|by|offset)\s*:\s*([^\]]*)\]$/i;

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line) continue;

      const metaMatch = line.match(metaTagRe);
      if (metaMatch) {
        const key = metaMatch[1].toLowerCase();
        const val = metaMatch[2].trim();
        if (key === "offset") {
          const parsed = parseInt(val, 10);
          if (!isNaN(parsed)) fileOffsetMs = parsed;
        } else {
          meta[key] = val;
        }
        continue;
      }

      const times = [];
      let match;
      timeTagRe.lastIndex = 0;
      while ((match = timeTagRe.exec(line)) !== null) {
        const mins = parseInt(match[1], 10);
        const secs = parseInt(match[2], 10);
        let frac = 0;
        if (match[3]) {
          const fracStr = match[3];
          frac = fracStr.length === 1
            ? parseInt(fracStr, 10) / 10
            : fracStr.length === 2
              ? parseInt(fracStr, 10) / 100
              : parseInt(fracStr, 10) / 1000;
        }
        times.push(mins * 60 + secs + frac);
      }

      if (times.length === 0) continue;

      // Strip all [mm:ss.xx] tags and inline karaoke <mm:ss.xx> tags
      const text = line
        .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, "")
        .replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, "")
        .trim();

      for (const t of times) {
        entries.push({ time: Math.max(0, t), text });
      }
    }

    entries.sort((a, b) => a.time - b.time);

    // Merge dual-language lines sharing the same timestamp (within 25ms)
    const merged = [];
    for (const e of entries) {
      if (
        merged.length > 0 &&
        Math.abs(merged[merged.length - 1].time - e.time) <= 0.025
      ) {
        const prev = merged[merged.length - 1];
        if (!prev.text && e.text) {
          prev.text = e.text;
        } else if (e.text && !prev.sub && e.text !== prev.text) {
          prev.sub = e.text;
        }
      } else {
        merged.push({ time: e.time, text: e.text, sub: "" });
      }
    }

    return {
      lines: merged,
      fileOffsetMs,
      meta
    };
  }

  async function parseLrcFile(file) {
    const buf = await file.arrayBuffer();
    const text = decodeLrcBuffer(buf);
    const parsed = parseLrcText(text);
    return Object.assign(parsed, { fileName: file.name });
  }

  /**
   * Single-Line Upward-Flipping Lyric Ticker (positioned subtly above the playback dock)
   */
  class LyricTicker {
    constructor(containerEl, stageEl) {
      this.container = containerEl;
      this.stage = stageEl;
      this.data = null; // { lines, fileOffsetMs, fileName }
      this.currentIndex = -1;
      this.currentNode = null;
      this.enabled = true;
      this.userOffsetMs = 0;
    }

    setLyrics(parsedData) {
      this.data = parsedData && parsedData.lines && parsedData.lines.length > 0 ? parsedData : null;
      this.resetDisplay();
    }

    clear() {
      this.data = null;
      this.resetDisplay();
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      if (!this.enabled) {
        this.container.classList.remove("visible");
      } else {
        this.currentIndex = -2; // Force refresh next tick
      }
    }

    setOffsetMs(ms) {
      this.userOffsetMs = Number(ms) || 0;
    }

    resetDisplay() {
      this.currentIndex = -1;
      this.stage.innerHTML = "";
      this.currentNode = null;
      this.container.classList.remove("visible");
    }

    findLineIndex(timeSec) {
      const lines = this.data.lines;
      let lo = 0;
      let hi = lines.length - 1;
      let ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].time <= timeSec) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return ans;
    }

    update(songTimeSec) {
      if (!this.data || !this.enabled) {
        if (this.container.classList.contains("visible")) {
          this.container.classList.remove("visible");
        }
        return;
      }

      // LRC offset convention: positive [offset:+500] shifts lyrics earlier by 500ms
      const totalOffsetSec = ((this.data.fileOffsetMs || 0) + this.userOffsetMs) / 1000;
      const adjustedTime = songTimeSec + totalOffsetSec;

      const idx = adjustedTime < 0 ? -1 : this.findLineIndex(adjustedTime);
      if (idx === this.currentIndex) return;

      const prevIdx = this.currentIndex;
      const goingBackward = prevIdx >= 0 && idx >= 0 && idx < prevIdx;
      this.currentIndex = idx;

      const lineObj = idx >= 0 ? this.data.lines[idx] : null;
      const hasText = !!(lineObj && lineObj.text);

      if (!hasText) {
        this.container.classList.remove("visible");
        if (this.currentNode) {
          const old = this.currentNode;
          this.currentNode = null;
          old.classList.remove("is-active");
          old.classList.add(goingBackward ? "is-exit-down" : "is-exit-up");
          setTimeout(() => old.remove(), 380);
        }
        return;
      }

      this.container.classList.add("visible");

      // Animate outgoing line upward (or downward if scrubbing back)
      if (this.currentNode) {
        const old = this.currentNode;
        old.classList.remove("is-active");
        old.classList.add(goingBackward ? "is-exit-down" : "is-exit-up");
        setTimeout(() => old.remove(), 380);
      }

      // Create incoming single-line lyric element
      const nextNode = document.createElement("div");
      nextNode.className = "lyric-line " + (goingBackward ? "is-enter-top" : "is-enter-bottom");

      const mainSpan = document.createElement("span");
      mainSpan.className = "lyric-main";
      mainSpan.textContent = lineObj.text;
      nextNode.appendChild(mainSpan);

      if (lineObj.sub) {
        const subSpan = document.createElement("span");
        subSpan.className = "lyric-sub";
        subSpan.textContent = lineObj.sub;
        nextNode.appendChild(subSpan);
      }

      this.stage.appendChild(nextNode);
      this.currentNode = nextNode;

      // Trigger smooth upward flip transition on next animation frame
      requestAnimationFrame(() => {
        nextNode.classList.remove("is-enter-bottom", "is-enter-top");
        nextNode.classList.add("is-active");
      });
    }
  }

  MP.Lyrics = {
    parseLrcText,
    parseLrcFile,
    LyricTicker
  };
})(window);
