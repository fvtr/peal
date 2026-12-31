// WebGL2 housekeeping and the order in which things are drawn.
import * as S from './shaders.js';
import { THICK } from './shape.js';
import { Camera, TAN } from './camera.js';

const KEY = [-0.5, -0.62, 0.9],
  LAMP = [0.8, -0.22, 0.85];
const BODY = { glass: 1, ice: 2, wood: 3, chocolate: 4 };

export class Scene extends Camera {
  constructor(canvas) {
    super();
    const gl = (this.gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    }));
    if (!gl) throw new Error('no WebGL2');
    // Chrome and Firefox can imitate a graphics card on the processor. The pictures are right, at about one a second.
    const card = gl.getExtension('WEBGL_debug_renderer_info');
    if (
      /swiftshader|llvmpipe|softpipe|software|basic render/i.test(
        gl.getParameter(gl.RENDERER) + ' ' + (card ? gl.getParameter(card.UNMASKED_RENDERER_WEBGL) : ''),
      )
    )
      throw Object.assign(new Error('no graphics card'), { gentle: true });
    this.canvas = canvas;
    this.pieces = new Map();
    this.dark = 0;
    this.view = { eye: [0, 0, 5] };
    this.setup();
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.setup();
      this.onrestore?.();
    });
  }

  // Also runs again when the browser took the graphics card away and gave it back.
  setup() {
    const gl = this.gl;
    this.pieces.clear();
    this.room = null;
    this.life = (this.life || 0) + 1;
    this.hdr = !!(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    );
    const make = (vert, frag, attribute = 'a') => {
      const p = gl.createProgram();
      for (const [kind, text] of [
        [gl.VERTEX_SHADER, vert],
        [gl.FRAGMENT_SHADER, frag],
      ]) {
        const s = gl.createShader(kind);
        gl.shaderSource(s, text.trim());
        gl.compileShader(s);
        gl.attachShader(p, s);
        p['s' + kind] = s;
      }
      gl.bindAttribLocation(p, 0, attribute);
      gl.linkProgram(p);
      return p;
    };
    this.programs = {
      bake: make(S.fullVert, S.bakeFrag),
      wall: make(S.fullVert, S.wallFrag),
      shadow: make(S.shadowVert, S.shadowFrag),
      ember: make(S.shadowVert, S.emberFrag),
      piece: make(S.pieceVert, S.pieceFrag),
      rod: make(S.rodVert, S.rodFrag),
      rodShadow: make(S.rodShadowVert, S.rodShadowFrag),
      sand: make(S.sandVert, S.sandFrag),
    };
    this.at = {};
    this.quad = this.buffer([-1, -1, 1, -1, -1, 1, 1, 1], 2);
    const box = [];
    for (const [n, u, v] of [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
    ])
      for (const s of [0, 1])
        for (const [a, b] of s
          ? [
              [0, 0],
              [1, 0],
              [0, 1],
              [0, 1],
              [1, 0],
              [1, 1],
            ]
          : [
              [0, 0],
              [0, 1],
              [1, 0],
              [0, 1],
              [1, 1],
              [1, 0],
            ]) {
          const p = [0, 0, 0];
          p[n] = s;
          p[u] = a;
          p[v] = b;
          box.push(...p);
        }
    this.box = this.buffer(box, 3);
    this.still = this.texture(gl.RGBA16F, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));
    this.shadow = null;
    this.baked = -1;
  }

  use(name) {
    const gl = this.gl,
      p = this.programs[name];
    if (!this.at[name]) {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw new Error(
          name +
            ': ' +
            (gl.getProgramInfoLog(p) || '') +
            (gl.getShaderInfoLog(p['s' + gl.VERTEX_SHADER]) || '') +
            (gl.getShaderInfoLog(p['s' + gl.FRAGMENT_SHADER]) || ''),
        );
      const u = (this.at[name] = {});
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const a = gl.getActiveUniform(p, i);
        u[a.name] = [gl.getUniformLocation(p, a.name), a.type];
      }
    }
    gl.useProgram(p);
    this.name = name;
  }
  set(values) {
    const gl = this.gl,
      u = this.at[this.name];
    for (const k in values) {
      if (!u[k]) continue;
      const [l, type] = u[k],
        v = values[k];
      if (type === gl.FLOAT) gl.uniform1f(l, v);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(l, v);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(l, v);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(l, v);
      else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(l, false, v);
      else gl.uniform1i(l, v);
    }
  }
  buffer(data, size) {
    const gl = this.gl,
      vao = gl.createVertexArray(),
      b = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
    return { vao, b, n: data.length / size, size };
  }
  texture(inner, w, h, format, type, data, filter = this.gl.LINEAR) {
    const gl = this.gl,
      t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, data);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, filter],
      [gl.TEXTURE_MAG_FILTER, filter],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  // the light changed: photograph the room again, once per roughness
  bake() {
    const gl = this.gl,
      size = 128;
    if (!this.room) {
      this.room = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.room);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 6, this.hdr ? gl.RGBA16F : gl.RGBA8, size, size);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, v);
      this.bakeTo = gl.createFramebuffer();
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bakeTo);
    this.use('bake');
    gl.bindVertexArray(this.quad.vao);
    for (let level = 0; level < 6; level++)
      for (let face = 0; face < 6; face++) {
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
          this.room,
          level,
        );
        gl.viewport(0, 0, size >> level, size >> level);
        this.set({ uFace: face, uRough: level / 5, uDark: this.dark });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    this.baked = this.dark;
  }

  // Textures of a piece, made when it first appears.
  piece(p) {
    let t = this.pieces.get(p.uid);
    if (t) {
      t.used = this.frame;
      return t;
    }
    const gl = this.gl,
      rg = new Float32Array(p.w * p.h * 2);
    for (let i = 0; i < p.w * p.h; i++) {
      rg[2 * i] = p.sdf[i];
      rg[2 * i + 1] = p.dome[i];
    }
    t = {
      shape: this.texture(gl.RG16F, p.w, p.h, gl.RG, gl.FLOAT, rg),
      map: [p.x0, p.y0, p.px / p.w, p.px / p.h],
      used: this.frame,
    };
    this.pieces.set(p.uid, t);
    return t;
  }
  motion(t, m, data) {
    if (this.lost) return;
    const gl = this.gl;
    if (!t.move) {
      t.move = this.texture(gl.RGBA16F, m.NX, m.NY, gl.RGBA, gl.FLOAT, null);
      t.moveMap = [m.ox - m.h / 2, m.oy - m.h / 2, 1 / (m.NX * m.h), 1 / (m.NY * m.h)];
    }
    gl.bindTexture(gl.TEXTURE_2D, t.move);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.NX, m.NY, gl.RGBA, gl.FLOAT, data);
  }
  sweep() {
    for (const [k, t] of this.pieces)
      if (this.frame - t.used > 240) {
        this.gl.deleteTexture(t.shape);
        if (t.move) this.gl.deleteTexture(t.move);
        this.pieces.delete(k);
      }
  }

  draw({ bodies, railY, metal, wall, lay, center, sand }) {
    if (this.lost) return;
    const gl = this.gl,
      W = this.canvas.width,
      H = this.canvas.height,
      { eye, right, up, ahead, vp } = this.view;
    this.frame = (this.frame || 0) + 1;
    if (this.baked !== this.dark) this.bake();
    const camera = {
      uEye: eye,
      uRight: right,
      uUp: up,
      uAhead: ahead,
      uView: [W, H],
      uTan: TAN,
      uDark: this.dark,
      uViewProj: vp,
      uWall: wall,
      uPixel: (2 * TAN) / H,
    };
    // 1. shadows, each light in its own channel, darkest wins
    const sw = W >> 1,
      sh = H >> 1;
    if (!this.shadow || this.shadow.w !== sw || this.shadow.h !== sh) {
      if (this.shadow) {
        gl.deleteTexture(this.shadow.t);
        gl.deleteFramebuffer(this.shadow.f);
      }
      const t = this.texture(gl.RGBA8, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, null),
        f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      this.shadow = { t, f, w: sw, h: sh };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.f);
    gl.viewport(0, 0, sw, sh);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MIN);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.quad.vao);
    gl.activeTexture(gl.TEXTURE0);
    this.use('shadow');
    this.set(camera);
    this.set({ uShape: 0 });
    for (const [which, from, soft] of [
      [0, KEY, 0.05],
      [1, LAMP, 0.1],
    ])
      for (const b of bodies) {
        const t = this.piece(b.p);
        gl.bindTexture(gl.TEXTURE_2D, t.shape);
        const m = 0.14;
        this.set({
          uBox: [b.p.left - m, b.p.top - m, b.p.right + m, b.p.bottom + m],
          uWorld: b.world,
          uLocal: b.local,
          uMap: t.map,
          uFrom: from,
          uSoft: 0.015 + soft * wall * 2,
          uWhich: which,
          uFade: b.show,
          uClear: metal.body === 'glass' ? 0.8 : metal.body === 'ice' ? 0.55 : 0,
        });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    const heat = b => (metal.body && metal.body !== 'glass' ? 0 : b.heat),
      hot = bodies.filter(b => heat(b) > 0.01); // nobody pours wood
    if (hot.length) {
      this.use('ember');
      this.set(camera);
      this.set({ uShape: 0, uFrom: [0, 0, 1] });
    }
    for (const b of hot) {
      const t = this.piece(b.p),
        m = 0.9;
      gl.bindTexture(gl.TEXTURE_2D, t.shape);
      this.set({
        uBox: [b.p.left - m, b.p.top - m, b.p.right + m, b.p.bottom + m],
        uWorld: b.world,
        uLocal: b.local,
        uMap: t.map,
        uHeat: heat(b) * b.show,
      });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    const wires = lay < 0.98 ? bodies.flatMap(b => b.wires.map(w => ({ ...w, show: b.show }))) : [],
      rail = [
        [-60, railY, 0],
        [60, railY, 0],
      ];
    this.use('rodShadow');
    this.set(camera);
    if (lay < 0.98)
      for (const [which, from, soft] of [
        [0, KEY, 0.05],
        [1, LAMP, 0.1],
      ]) {
        for (const w of wires) {
          this.set({
            uA: w.a,
            uB: w.b,
            uFrom: from,
            uRadius: 0.004,
            uSoft: soft * wall,
            uDeep: 0.42 * (1 - lay) * w.show,
            uWhich: which,
          });
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        this.set({
          uA: rail[0],
          uB: rail[1],
          uFrom: from,
          uRadius: (0.03 * this.view.tall) / 3,
          uSoft: soft * wall,
          uDeep: 0.9 * (1 - lay),
          uWhich: which,
        });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    // 2. the wall
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow.t);
    this.use('wall');
    this.set(camera);
    this.set({ uShadow: 0, uLay: lay, uCenter: center });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // 3. wires, rail
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.room);
    gl.activeTexture(gl.TEXTURE0);
    if (lay < 0.98) {
      this.use('rod');
      this.set(camera);
      this.set({ uRoom: 2, uPixelMin: (2 * TAN) / H });
      for (const w of wires) {
        this.set({
          uA: w.a,
          uB: w.b,
          uRadius: 0.0035,
          uTint: [0.62, 0.6, 0.56],
          uGloss: 0.3,
          uAlpha: (1 - lay) * w.show,
        });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    // 4. the letters, far ones first
    this.use('piece');
    this.set(camera);
    this.set({
      uShape: 0,
      uMove: 1,
      uRoom: 2,
      uThick: THICK,
      uColor: metal.color,
      uRough: metal.rough,
      uGrain: metal.grain,
      uPatina: metal.patina,
      uBody: BODY[metal.body] || 0,
      uTilt: 0.72 * lay,
      uShadow: 3,
      uLay: lay,
      uCenter: center,
    });
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow.t);
    gl.bindVertexArray(this.box.vao);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    for (const b of [...bodies].sort((p, q) => Math.abs(q.world[12]) - Math.abs(p.world[12]))) {
      const t = this.piece(b.p),
        swell = 0.012 + (b.moving ? 0.165 : 0);
      if (b.show <= 0) continue;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, b.moving && t.move ? t.move : this.still);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t.shape);
      const l = b.local,
        e = [0, 1, 2].map(r => l[r] * eye[0] + l[4 + r] * eye[1] + l[8 + r] * eye[2] + l[12 + r]),
        m = b.moving ? 0.09 : 0.006;
      this.set({
        uMin: [b.p.left - m, b.p.top - m, -THICK / 2 - swell],
        uMax: [b.p.right + m, b.p.bottom + m, THICK / 2 + swell],
        uWorld: b.world,
        uLocal: b.local,
        uMap: t.map,
        uMoveMap: t.moveMap || [0, 0, 1, 1],
        uMoving: b.moving && t.move ? 1 : 0,
        uRound: b.p.round,
        uEyeLocal: e,
        uHeat: heat(b),
        uSeed: b.seed,
        uAlpha: b.show,
      });
      gl.drawArrays(gl.TRIANGLES, 0, this.box.n);
    }
    gl.disable(gl.CULL_FACE);
    if (sand) this.sand(sand, camera, H);
    if (lay < 0.98) {
      gl.bindVertexArray(this.quad.vao);
      this.use('rod');
      this.set(camera);
      this.set({
        uRoom: 2,
        uPixelMin: 0,
        uA: rail[0],
        uB: rail[1],
        uRadius: (0.03 * this.view.tall) / 3,
        uTint: [0.1, 0.095, 0.09],
        uGloss: 0.42,
        uAlpha: 1 - lay,
      });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (this.frame % 120 === 0) this.sweep();
  }

  sand({ groups, alpha }, camera, H) {
    const gl = this.gl;
    this.use('sand');
    this.set(camera);
    this.set({ uAlpha: alpha, uPoint: H / TAN / 2 });
    for (const { body, grains, count, size } of groups) {
      if (body.sandLife !== this.life) {
        body.sandLife = this.life;
        body.sandBuffer = this.buffer(grains, 4);
      } else {
        gl.bindVertexArray(body.sandBuffer.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, body.sandBuffer.b);
        gl.bufferData(gl.ARRAY_BUFFER, grains, gl.DYNAMIC_DRAW);
      }
      for (const under of [1, 0]) {
        this.set({ uWorld: body.world, uGrainSize: size * (1 + 0.5 * under), uUnder: under });
        gl.drawArrays(gl.POINTS, 0, count);
      }
    }
  }
}
