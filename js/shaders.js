/**
 * MIDI Playground Web — WebGL Post-Processing Shader Pipeline
 * Ports all 9 GLSL shaders from quasar098/midi-playground/assets/shaders/
 * with optional beat-reactive pulse uniforms.
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  const VERT_SRC = `
    attribute vec2 aPos;
    attribute vec2 aUv;
    varying vec2 vUv;
    void main() {
      vUv = aUv;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FRAG_SHADERS = {
    none: `
      precision mediump float;
      uniform sampler2D uTex;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(uTex, vUv);
      }
    `,

    bloom: `
      precision mediump float;
      uniform sampler2D uTex;
      uniform vec2 uRes;
      uniform float uPulse;
      varying vec2 vUv;
      vec3 sampleBright(vec2 uv) {
        vec3 s = texture2D(uTex, uv).rgb;
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        return s * smoothstep(0.20, 0.88, lum);
      }
      void main() {
        vec4 base = texture2D(uTex, vUv);
        vec2 px = (2.4 + uPulse * 1.4) / max(uRes, vec2(1.0));
        // Fast 13-tap dual-ring bloom (~4x faster than 49-tap nested loop, cleaner glow)
        vec3 glow = sampleBright(vUv) * 0.22;
        glow += sampleBright(vUv + vec2( px.x,  0.0)) * 0.11;
        glow += sampleBright(vUv + vec2(-px.x,  0.0)) * 0.11;
        glow += sampleBright(vUv + vec2( 0.0,  px.y)) * 0.11;
        glow += sampleBright(vUv + vec2( 0.0, -px.y)) * 0.11;
        glow += sampleBright(vUv + vec2( px.x,  px.y) * 1.45) * 0.085;
        glow += sampleBright(vUv + vec2(-px.x,  px.y) * 1.45) * 0.085;
        glow += sampleBright(vUv + vec2( px.x, -px.y) * 1.45) * 0.085;
        glow += sampleBright(vUv + vec2(-px.x, -px.y) * 1.45) * 0.085;
        glow += sampleBright(vUv + vec2( px.x * 2.6,  0.0)) * 0.055;
        glow += sampleBright(vUv + vec2(-px.x * 2.6,  0.0)) * 0.055;
        glow += sampleBright(vUv + vec2( 0.0,  px.y * 2.6)) * 0.055;
        glow += sampleBright(vUv + vec2( 0.0, -px.y * 2.6)) * 0.055;
        float boost = 0.62 + uPulse * 0.42;
        vec3 col = base.rgb + glow * boost + glow * glow * 0.35;
        gl_FragColor = vec4(col, 1.0);
      }
    `,

    "chromatic-aberration": `
      precision mediump float;
      uniform sampler2D uTex;
      uniform float uPulse;
      varying vec2 vUv;
      vec2 barrelDistortion(vec2 coord, float amt) {
        vec2 cc = coord - 0.5;
        float dist = dot(cc, cc);
        return coord - cc * dist * amt;
      }
      float sat(float t) { return clamp(t, 0.0, 1.0); }
      float linterp(float t) { return sat(1.0 - abs(2.0 * t - 1.0)); }
      float remap(float t, float a, float b) { return sat((t - a) / (b - a)); }
      vec4 spectrumOffset(float t) {
        float lo = step(t, 0.5);
        float hi = 1.0 - lo;
        float w = linterp(remap(t, 1.0/6.0, 5.0/6.0));
        vec4 ret = vec4(lo, 1.0, hi, 1.0) * vec4(1.0 - w, w, 1.0 - w, 1.0);
        return pow(ret, vec4(1.0 / 2.2));
      }
      void main() {
        float maxDistort = 0.14 + uPulse * 0.14;
        vec4 sumCol = vec4(0.0);
        vec4 sumW = vec4(0.0);
        for (int i = 0; i < 16; i++) {
          float t = float(i) / 16.0;
          vec4 w = spectrumOffset(t);
          sumW += w;
          sumCol += w * texture2D(uTex, barrelDistortion(vUv, 0.7 * maxDistort * t));
        }
        gl_FragColor = vec4((sumCol / sumW).rgb, 1.0);
      }
    `,

    rgbsplit: `
      precision mediump float;
      uniform sampler2D uTex;
      uniform float uPulse;
      varying vec2 vUv;
      void main() {
        vec2 dir = vUv - vec2(0.5);
        float d = (0.55 + uPulse * 0.85) * length(dir);
        vec2 val = d * dir * vec2(0.045, 0.045);
        vec4 c1 = texture2D(uTex, vUv - val * 2.0);
        vec4 c2 = texture2D(uTex, vUv - val);
        vec4 c3 = texture2D(uTex, vUv);
        gl_FragColor = vec4(c1.r, c2.g, c3.b, 1.0);
      }
    `,

    vignette: `
      precision mediump float;
      uniform sampler2D uTex;
      uniform float uPulse;
      varying vec2 vUv;
      void main() {
        float dist = distance(vUv, vec2(0.5));
        float vig = smoothstep(0.86 + uPulse * 0.06, 0.22, dist * 0.85);
        vec3 col = texture2D(uTex, vUv).rgb * vig;
        gl_FragColor = vec4(col, 1.0);
      }
    `,

    "barrel-blur": `
      precision mediump float;
      uniform sampler2D uTex;
      uniform float uPulse;
      varying vec2 vUv;
      vec2 barrelDistortion(vec2 coord, float amt) {
        vec2 cc = coord - 0.5;
        float dist = dot(cc, cc);
        return coord - cc * dist * amt * (0.036 + uPulse * 0.032);
      }
      void main() {
        vec4 tx = vec4(0.0);
        for (int i = 0; i < 12; i++) {
          tx += texture2D(uTex, barrelDistortion(vUv, float(i) * 0.2));
        }
        gl_FragColor = vec4((tx / 12.0).rgb, 1.0);
      }
    `,

    pixelate: `
      precision mediump float;
      uniform sampler2D uTex;
      uniform vec2 uRes;
      varying vec2 vUv;
      void main() {
        float cells = 180.0;
        float aspect = uRes.x / max(uRes.y, 1.0);
        vec2 grid = vec2(cells, cells / aspect);
        vec2 uv = floor(vUv * grid) / grid;
        gl_FragColor = texture2D(uTex, uv);
      }
    `,

    art: `
      precision mediump float;
      uniform sampler2D uTex;
      varying vec2 vUv;
      float levelFn(float val, float lo, float hi) {
        return lo / 255.0 + (hi - lo) * val / 255.0;
      }
      void main() {
        vec4 c = texture2D(uTex, vUv);
        float r = pow(clamp(levelFn(c.r, 0.0, 255.0), 0.0, 1.0), 1.0 / 1.10);
        float g = pow(clamp(levelFn(c.g, 0.0, 184.0), 0.0, 1.0), 1.0 / 0.95);
        float b = pow(clamp(levelFn(c.b, 0.0, 113.0), 0.0, 1.0), 1.0 / 1.04);
        r = pow(clamp(levelFn(r, 10.0, 240.0), 0.0, 1.0), 1.0 / 0.87);
        g = pow(clamp(levelFn(g, 10.0, 240.0), 0.0, 1.0), 1.0 / 0.87);
        b = pow(clamp(levelFn(b, 10.0, 240.0), 0.0, 1.0), 1.0 / 0.87);
        float yL = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        gl_FragColor = vec4(r + yL * 0.65, g + yL * 0.65, b + yL * 0.65, 1.0);
      }
    `,

    ascii: `
      precision mediump float;
      uniform sampler2D uTex;
      uniform vec2 uRes;
      varying vec2 vUv;
      // Procedural crisp dot/glyph matrix approximating ascii.glsl without external atlas
      float glyphMask(vec2 cellUv, float lum) {
        vec2 p = abs(cellUv - 0.5) * 2.0;
        if (lum < 0.14) return 0.08;
        if (lum < 0.28) return step(length(p), 0.35);
        if (lum < 0.45) return max(step(p.x, 0.18) * step(p.y, 0.65), step(p.y, 0.18) * step(p.x, 0.65));
        if (lum < 0.65) {
          float box = step(max(p.x, p.y), 0.72) * (1.0 - step(max(p.x, p.y), 0.35));
          return box;
        }
        if (lum < 0.82) return step(max(p.x, p.y), 0.76);
        return step(max(p.x, p.y), 0.88);
      }
      void main() {
        vec2 cellSize = vec2(9.0, 14.0);
        vec2 cellCount = max(vec2(1.0), floor(uRes / cellSize));
        vec2 sampleUv = (floor(vUv * cellCount) + 0.5) / cellCount;
        vec2 localUv = fract(vUv * cellCount);
        vec3 col = texture2D(uTex, sampleUv).rgb;
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        float m = glyphMask(localUv, lum);
        vec3 quantized = floor(col * 8.0 + 0.5) / 8.0;
        gl_FragColor = vec4(quantized * (0.18 + m * 1.15), 1.0);
      }
    `
  };

  class ShaderCompositor {
    constructor(displayCanvas) {
      this.canvas = displayCanvas;
      this.gl = null;
      this.programs = {};
      this.activeShader = "bloom";
      this.texture = null;
      this.fallback2d = null;
      this.ready = false;

      this.initGL();
    }

    initGL() {
      const gl =
        this.canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "high-performance" }) ||
        this.canvas.getContext("experimental-webgl", { alpha: false, antialias: false, powerPreference: "high-performance" });

      if (!gl) {
        this.fallback2d = this.canvas.getContext("2d");
        this.ready = false;
        return;
      }

      this.gl = gl;

      // Fullscreen quad (flipped V so HTML Canvas top-left maps cleanly)
      const quad = new Float32Array([
        -1,  1,  0, 0,
         1,  1,  1, 0,
        -1, -1,  0, 1,
         1, -1,  1, 1
      ]);
      this.vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

      this.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      for (const key of Object.keys(FRAG_SHADERS)) {
        const prog = this.compileProgram(VERT_SRC, FRAG_SHADERS[key]);
        if (prog) this.programs[key] = prog;
      }

      this.ready = !!this.programs.none;
    }

    compileShader(type, src) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.warn("Shader compile error:", gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    compileProgram(vsSrc, fsSrc) {
      const gl = this.gl;
      const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc);
      const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return null;
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.warn("Program link error:", gl.getProgramInfoLog(prog));
        gl.deleteProgram(prog);
        return null;
      }
      return {
        program: prog,
        aPos: gl.getAttribLocation(prog, "aPos"),
        aUv: gl.getAttribLocation(prog, "aUv"),
        uTex: gl.getUniformLocation(prog, "uTex"),
        uRes: gl.getUniformLocation(prog, "uRes"),
        uPulse: gl.getUniformLocation(prog, "uPulse")
      };
    }

    setShader(shaderName) {
      this.activeShader = FRAG_SHADERS[shaderName] ? shaderName : "none";
    }

    render(sourceCanvas, pulseValue) {
      if (!this.ready || !this.gl) {
        if (this.fallback2d) {
          this.fallback2d.drawImage(sourceCanvas, 0, 0, this.canvas.width, this.canvas.height);
        }
        return;
      }

      const gl = this.gl;
      const info = this.programs[this.activeShader] || this.programs.none;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(info.program);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.enableVertexAttribArray(info.aPos);
      gl.vertexAttribPointer(info.aPos, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(info.aUv);
      gl.vertexAttribPointer(info.aUv, 2, gl.FLOAT, false, 16, 8);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

      if (info.uTex) gl.uniform1i(info.uTex, 0);
      if (info.uRes) gl.uniform2f(info.uRes, this.canvas.width, this.canvas.height);
      if (info.uPulse) gl.uniform1f(info.uPulse, pulseValue || 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  MP.ShaderCompositor = ShaderCompositor;
})(window);
