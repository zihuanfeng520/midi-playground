/**
 * MIDI Playground Web — Built-in WebM Video Recorder (Canvas 60fps + Web Audio)
 * Lets creators export their bouncing square music video right from GitHub Pages.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  class VideoRecorder {
    constructor(canvas, audioPlayer) {
      this.canvas = canvas;
      this.audioPlayer = audioPlayer;
      this.recorder = null;
      this.chunks = [];
      this.isRecording = false;
    }

    isSupported() {
      return typeof global.MediaRecorder !== "undefined" && typeof this.canvas.captureStream === "function";
    }

    start(onStop) {
      if (!this.isSupported() || this.isRecording) return false;
      this.audioPlayer.ensureContext();

      const videoStream = this.canvas.captureStream(60);
      const tracks = [...videoStream.getVideoTracks()];
      if (this.audioPlayer.mediaDest && this.audioPlayer.mediaDest.stream) {
        tracks.push(...this.audioPlayer.mediaDest.stream.getAudioTracks());
      }
      const combined = new MediaStream(tracks);

      const mimeCandidates = [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm"
      ];
      let mimeType = "";
      for (const m of mimeCandidates) {
        if (global.MediaRecorder.isTypeSupported(m)) {
          mimeType = m;
          break;
        }
      }

      this.chunks = [];
      this.recorder = new global.MediaRecorder(combined, mimeType ? { mimeType, videoBitsPerSecond: 6_500_000 } : undefined);
      this.recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };
      this.recorder.onstop = () => {
        this.isRecording = false;
        const blob = new Blob(this.chunks, { type: mimeType || "video/webm" });
        if (onStop) onStop(blob);
      };

      this.recorder.start(250);
      this.isRecording = true;
      return true;
    }

    stop() {
      if (this.recorder && this.isRecording) {
        this.recorder.stop();
      }
    }
  }

  MP.VideoRecorder = VideoRecorder;
})(window);
