// The picture: every piece is a real solid, traced per pixel inside its own box. World units are em, y points
// down, z towards you. No textures are loaded; the room that the metal mirrors is described in `room()`.

const common = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec3 uEye, uRight, uUp, uAhead;
uniform vec2 uView;
uniform float uTan, uDark, uTime;
const vec3 KEY = normalize(vec3(-0.50, -0.62, 0.90));
const vec3 LAMP = normalize(vec3(0.80, -0.22, 0.85));
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
               mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
      mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec2 p) {
  float s = 0., a = .5;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1;
    a *= .5;
  }
  return s;
}
vec3 film(vec3 c) {
  c = max(c, 0.);
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  return pow(clamp(c, 0., 1.), vec3(1. / 2.2));
}
vec3 wallColor() { return mix(vec3(.205, .255, .235), vec3(.040, .056, .054), uDark); }
`;

// The room behind you and the wall in front: windows high on the left, a lamp on the right, a dark floor.
const room = `
float pane(vec2 p, vec2 c, vec2 h, float soft) {
  vec2 q = abs(p - c) - h;
  return smoothstep(soft, -soft, max(q.x, q.y));
}
vec3 room(vec3 d) {
  float up = -d.y;
  vec3 day = mix(vec3(.075, .060, .048), vec3(.50, .47, .43), smoothstep(-.42, .34, up));
  day = mix(day, vec3(.86, .84, .80), smoothstep(.35, .95, up));
  vec3 night = mix(vec3(.022, .017, .014), vec3(.155, .142, .125), smoothstep(-.40, .36, up));
  night = mix(night, vec3(.10, .095, .10), smoothstep(.45, .95, up));
  vec3 c = mix(day, night, uDark);
  vec3 wall = wallColor() * mix(.95, 1.1, uDark) * (.75 + .45 * up);
  c = mix(c, wall, smoothstep(.12, -.22, d.z));
  if (d.z > .02) {
    vec2 p = d.xy / d.z;
    // it is darkest straight behind you, where you stand in your own light
    c *= mix(.34, 1.1, smoothstep(.05, 1.0, length((p - vec2(.34, .20)) * vec2(.75, 1.1))));
    vec3 sky = mix(vec3(6.4, 6.5, 6.3), vec3(3.3, 2.75, 2.1), uDark);
    for (int i = 0; i < 3; i++) {
      vec2 c0 = vec2(-1.62 + .86 * float(i), -.70), h = vec2(.33, .44), q = p - c0;
      float w = pane(p, c0, h, .02);
      w *= smoothstep(.012, .028, abs(q.x)) * smoothstep(.012, .028, abs(q.y + .14));
      c += sky * w * (i == 1 ? 1. : i == 0 ? .8 : .62) * (1. - .45 * smoothstep(-.4, .5, q.y));
    }
    float r = length((p - vec2(1.15, -.22)) * vec2(1., .8));
    c += mix(vec3(3.2, 2.0, 1.05), vec3(10., 5.6, 2.5), uDark) * smoothstep(.27, .17, r);
    c += mix(vec3(.75, .60, .44), vec3(.42, .25, .12), uDark) * pane(p, vec2(.1, .86), vec2(1.7, .12), .08);
  }
  return c;
}
`;

export const fullVert = `#version 300 es
in vec2 a; out vec2 v; void main() { v = a; gl_Position = vec4(a, 0., 1.); }`;

// Blur the room for every roughness, once: GGX importance sampling into the levels of a cube map.
export const bakeFrag =
  common +
  room +
  `
in vec2 v;
out vec4 o;
uniform int uFace;
uniform float uRough;
void main() {
  vec3 n = uFace == 0 ? vec3(1, -v.y, -v.x)
    : uFace == 1      ? vec3(-1, -v.y, v.x)
    : uFace == 2      ? vec3(v.x, 1, v.y)
    : uFace == 3      ? vec3(v.x, -1, -v.y)
    : uFace == 4      ? vec3(v.x, -v.y, 1)
                      : vec3(-v.x, -v.y, -1);
  n = normalize(n);
  if (uRough < .03) {
    o = vec4(room(n), 1.);
    return;
  }
  vec3 t = normalize(abs(n.y) < .9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0))), b = cross(n, t),
       sum = vec3(0);
  float total = 0., a = uRough * uRough;
  const int N = 160;
  for (int i = 0; i < N; i++) {
    float e = (float(i) + .5) / float(N), f = 2.39996323 * float(i) + 6.283 * hash(gl_FragCoord.xy);
    float cs = sqrt((1. - e) / (1. + (a * a - 1.) * e)), sn = sqrt(1. - cs * cs);
    vec3 h = t * sn * cos(f) + b * sn * sin(f) + n * cs, l = 2. * dot(n, h) * h - n;
    float nl = dot(n, l);
    if (nl > 0.) {
      sum += min(room(l), vec3(9.)) * nl;
      total += nl;
    }
  }
  o = vec4(sum / total, 1.);
}`;

const lighting =
  common +
  `
uniform samplerCube uRoom;
const float LEVELS = 5.;
vec3 mirror(vec3 d, float rough) { return textureLod(uRoom, d, clamp(rough, 0., 1.) * LEVELS).rgb; }
vec3 fresnel(vec3 f0, float c, float rough) {
  return f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - c, 5.);
}
vec2 brdf(float rough, float nv) {
  vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a + r.zw;
}
float ggx(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(v + l);
  float a = rough * rough, d = dot(n, h);
  d = d * d * (a * a - 1.) + 1.;
  return a * a / (3.1416 * d * d) * max(dot(n, l), 0.) * .25 / max(.1, dot(h, l) * dot(h, l));
}
`;

// Limewashed wall, lit through the window; the letters' shadows come from the shadow map. Glass looks at it too.
const plaster = `
uniform sampler2D uShadow;
uniform float uWall, uLay;
uniform vec2 uCenter;
uniform mat4 uViewProj;
vec3 plaster(vec2 p, vec3 s) {
  // limewash brushed on in wide strokes; its scale follows the picture, not the letters
  float span = uTan * length(uEye - vec3(uCenter, 0.));
  vec2 q = p / span * 1.15 + 3.;
  vec2 bend = vec2(fbm(q * .9), fbm(q * .9 + 11.)) * .5;
  float trowel = fbm(q * vec2(.8, 1.25) + bend), fine = fbm(q * vec2(7., 11.) + bend * 6.),
        grit = noise(q * 130.);
  float bump = (fbm(q * vec2(.8, 1.25) + bend + vec2(.03, .036)) - trowel) * 2.1 +
    (fbm(q * vec2(7., 11.) + bend * 6. + vec2(.22, .26)) - fine) * .26 + (noise(q * 130. + .6) - grit) * .045;
  vec3 base = wallColor() * (.84 + .28 * trowel + .10 * fine);
  base = mix(base, base * vec3(1.10, 1.0, .86), smoothstep(.42, .72, fbm(q * .5 + 4.)));
  // window light falls across in two slanted patches, the rest is bounce
  vec2 w = p - uCenter;
  w += vec2(w.y * .32, 0.);
  float beam = smoothstep(1.5, .15, length((w / span - vec2(-.30, -.12)) * vec2(.62, .8)));
  float lampSpot = exp(
    -dot((p - uCenter) / span - vec2(.95, -.25), (p - uCenter) / span - vec2(.95, -.25)) * 1.1);
  vec3 key = mix(vec3(1.62, 1.50, 1.30), vec3(1.35, 1.02, .70) * 1.35, uDark) * (.16 + .98 * beam);
  vec3 lamp = mix(vec3(.34, .25, .16), vec3(2.3, 1.35, .66), uDark) * (.22 + lampSpot);
  vec3 sky = mix(vec3(.27, .315, .335), vec3(.27, .32, .38), uDark);
  vec3 ember = vec3(3.6, .95, .16) * mix(1., 3.2, uDark) * (1. - s.b) *
    (1. + .8 * bump); // freshly poured metal lights the plaster behind it
  return base *
    (ember + key * max(.0, 1. + bump) * s.r + lamp * (1. - .7 * bump) * s.g +
      sky * (.55 + .45 * min(s.r + .35, 1.)));
}
// what a ray from here sees on the wall
vec3 wallFrom(vec3 at, vec3 d) {
  vec2 p = at.xy + d.xy * (uWall + at.z) / max(-d.z, .12);
  vec4 c = uViewProj * vec4(p, -uWall, 1.);
  return plaster(p, texture(uShadow, c.xy / c.w * .5 + .5).rgb);
}
`;
export const wallFrag =
  common +
  plaster +
  `
in vec2 v;
out vec4 o;
void main() {
  vec3 d = uAhead + uTan * (v.x * uView.x / uView.y * uRight + v.y * uUp);
  float t = (-uWall - uEye.z) / d.z;
  vec3 c = plaster(uEye.xy + d.xy * t, texture(uShadow, v * .5 + .5).rgb);
  vec2 e = v * vec2(.62, .66);
  c *= 1. - .42 * dot(e, e);
  o = vec4(film(c) + (hash(gl_FragCoord.xy) - .5) / 160., 1.);
}`;

export const shadowVert = `#version 300 es
in vec2 a;
uniform vec4 uBox;
uniform mat4 uWorld, uViewProj;
uniform float uWall;
uniform vec3 uFrom;
out vec2 p;
void main() {
  // the piece's rectangle, thrown on the wall along the light
  vec3 c =
    (uWorld * vec4(mix(uBox.x, uBox.z, a.x * .5 + .5), mix(uBox.y, uBox.w, a.y * .5 + .5), 0., 1.)).xyz;
  p = c.xy - uFrom.xy / uFrom.z * (c.z + uWall);
  gl_Position = uViewProj * vec4(p, -uWall, 1.);
}`;
export const shadowFrag = `#version 300 es
precision highp float;
in vec2 p;
out vec4 o;
uniform sampler2D uShape;
uniform mat4 uLocal;
uniform vec4 uMap;
uniform vec3 uFrom;
uniform float uWall, uSoft, uWhich, uFade, uClear;
void main() {
  float s = 0.;
  vec3 start = vec3(p, -uWall), dir = uFrom / uFrom.z;
  for (int i = 0; i < 11; i++) {
    float z = (float(i) - 5.) * .0145;
    vec3 q = (uLocal * vec4(start + dir * (uWall + z), 1.)).xyz, r = (uLocal * vec4(dir, 0.)).xyz;
    q -= r * (q.z - z) / r.z;
    s += exp(-texture(uShape, (q.xy - uMap.xy) * uMap.zw).r * 90.);
  }
  s = -log(s / 3.) / 90.;
  float lit = mix(1., smoothstep(-uSoft * .72, uSoft, s + uSoft * .06), uFade);
  // glass lets most of the light through, brightest along the middle of its strokes
  if (uClear > 0.) lit = mix(lit, 1., uClear * (.55 + .75 * smoothstep(.0, -.09, s)));
  o = uWhich < .5 ? vec4(lit, 1., 1., 1.) : vec4(1., lit, 1., 1.);
}`;

// How much a glowing piece lights the wall, kept in the third channel of the shadows.
export const emberFrag = `#version 300 es
precision highp float;
in vec2 p;
out vec4 o;
uniform sampler2D uShape;
uniform mat4 uLocal;
uniform vec4 uMap;
uniform float uHeat;
void main() {
  vec2 q = (uLocal * vec4(p, 0., 1.)).xy, uv = (q - uMap.xy) * uMap.zw,
       inside = clamp(uv, vec2(.02), vec2(.98));
  float d = max(texture(uShape, inside).r, 0.) + length((uv - inside) / uMap.zw);
  o = vec4(1., 1., 1. - uHeat * uHeat * exp(-d * 4.2 - d * d * 3.), 1.);
}`;

export const pieceVert = `#version 300 es
in vec3 a; uniform vec3 uMin, uMax; uniform mat4 uWorld, uViewProj; out vec3 q;
void main() { q = mix(uMin, uMax, a); gl_Position = uViewProj * uWorld * vec4(q, 1.); }`;

export const pieceFrag =
  lighting +
  plaster +
  `
in vec3 q;
out vec4 o;
uniform sampler2D uShape, uMove;
uniform mat4 uWorld, uLocal;
uniform vec4 uMap, uMoveMap;
uniform vec3 uMin, uMax, uColor, uEyeLocal;
uniform float uTilt, uRound, uThick, uRough, uGrain, uPatina, uHeat, uSeed, uPixel, uAlpha, uMoving, uPick;
uniform int uBody;
vec4 cubic(float x) {
  vec4 n = vec4(1., 2., 3., 4.) - x, s = n * n * n;
  float a = s.x, b = s.y - 4. * s.x, c = s.z - 4. * s.y + 6. * s.x;
  return vec4(a, b, c, 6. - a - b - c) / 6.;
}
// B-spline reading, so that normals stay smooth however far you zoom in
vec4 smoothly(sampler2D t, vec2 uv) {
  vec2 size = vec2(textureSize(t, 0));
  uv = uv * size - .5;
  vec2 f = fract(uv);
  uv -= f;
  vec4 x = cubic(f.x), y = cubic(f.y), c = uv.xxyy + vec2(-.5, 1.5).xyxy, s = vec4(x.xz + x.yw, y.xz + y.yw),
       p = (c + vec4(x.yw, y.yw) / s) / size.xxyy;
  float a = s.x / (s.x + s.y), b = s.z / (s.z + s.w);
  return mix(mix(texture(t, p.yw), texture(t, p.xw), a), mix(texture(t, p.yz), texture(t, p.xz), a), b);
}
vec2 shapeUV(vec2 p) { return (p - uMap.xy) * uMap.zw; }
vec3 shift(vec2 p) { return uMoving > 0. ? texture(uMove, (p - uMoveMap.xy) * uMoveMap.zw).xyz : vec3(0.); }
float soft(float x) {
  const float k = .034;
  return x <= -k ? 0. : x >= k ? x : (x + k) * (x + k) / (4. * k);
}
float solid(vec3 p) {
  vec3 m = shift(p.xy);
  p.xy -= m.yz;
  p.z -= m.x;
  vec2 s = texture(uShape, shapeUV(p.xy)).rg, e = vec2(s.x + uRound, abs(p.z) - (uThick * .5 + s.y - uRound));
  return min(max(e.x, e.y), 0.) + length(vec2(soft(e.x), max(e.y, 0.))) - uRound;
}
vec3 normalAt(vec3 p, out float rim, out float depth) {
  vec3 m = shift(p.xy);
  vec3 r = p;
  r.xy -= m.yz;
  r.z -= m.x;
  vec2 uv = shapeUV(r.xy), h = vec2(1. / 160., 0.);
  vec2 k = h.xx * uMap.zw;
  vec4 a = smoothly(uShape, uv + vec2(k.x, 0.)), b = smoothly(uShape, uv - vec2(k.x, 0.)),
       c = smoothly(uShape, uv + vec2(0., k.y)), d = smoothly(uShape, uv - vec2(0., k.y)),
       s = smoothly(uShape, uv);
  vec2 g = vec2(a.r - b.r, c.r - d.r) / (2. * h.x), gd = vec2(a.g - b.g, c.g - d.g) / (2. * h.x);
  vec2 e = vec2(soft(s.x + uRound), max(abs(r.z) - (uThick * .5 + s.y - uRound), 0.));
  e /= max(length(e), 1e-5);
  e.x *= clamp((s.x + uRound + .034) / .068, 0., 1.);
  e = normalize(e + vec2(0., 1e-5));
  vec3 n = vec3(g * e.x - gd * e.y, sign(r.z) * e.y);
  if (uMoving > 0.) {
    vec2 w = (p.xy - uMoveMap.xy) * uMoveMap.zw, j = vec2(.028, 0.);
    n.xy -= n.z *
      vec2(smoothly(uMove, w + j.xy * uMoveMap.zw).x - smoothly(uMove, w - j.xy * uMoveMap.zw).x,
        smoothly(uMove, w + j.yx * uMoveMap.zw).x - smoothly(uMove, w - j.yx * uMoveMap.zw).x) /
      (2. * j.x);
  }
  rim = e.x;
  depth = -s.x;
  return normalize(n);
}
// what the sand and the still lines need lives in the other passes; here only the body
vec3 glow(float t) {
  return t <= 0. ? vec3(0.) : vec3(3.4, .62, .055) * pow(t, 2.2) + vec3(1.5, 1.15, .22) * pow(t, 6.);
}
void main() {
  vec3 dir = normalize(q - uEyeLocal), inv = 1. / dir, t0 = (uMin - uEyeLocal) * inv,
       t1 = (uMax - uEyeLocal) * inv, lo = min(t0, t1), hi = max(t0, t1);
  float t = max(max(lo.x, lo.y), max(lo.z, 0.)), end = min(hi.x, min(hi.y, hi.z)), best = 1e9, at = t, d = 0.;
  bool hit = false;
  for (int i = 0; i < 64; i++) {
    d = solid(uEyeLocal + dir * t);
    float c = d / (t * uPixel);
    if (c < best) {
      best = c;
      at = t;
    }
    if (d < t * uPixel * .12) {
      hit = true;
      at = t;
      break;
    }
    t += max(d * (uMoving > 0. ? .8 : .92), .0006);
    if (t > end) break;
  }
  float cover = hit ? 1. : clamp(1. - best, 0., 1.);
  if (cover <= .004) discard;
  vec3 p = uEyeLocal + dir * at;
  float rim, depth;
  vec3 n = normalAt(p, rim, depth);
  // the skin of a sand casting: faint lumps from the hand that finished it, fine pits from the sand
  vec3 g = p * 1. + uSeed * 3.7;
  float e = .004, pit = noise3(g * 150.);
  vec3 lump = vec3(noise3(g * 6.5 + 9.), noise3(g * 6.5 + 31.), 0.) - vec3(.5, .5, 0.);
  vec3 pits = vec3(noise3((g + vec3(e, 0, 0)) * 150.) - pit, noise3((g + vec3(0, e, 0)) * 150.) - pit,
    noise3((g + vec3(0, 0, e)) * 150.) - pit);
  float far = clamp(1.6 - uPixel * at * 420., 0., 1.);
  n = normalize(n + uGrain * (lump * .060 - pits * .020 * far));
  if (dot(n, -dir) < 0.02) n = normalize(n - dir * (.02 + dot(n, dir)));
  vec3 N = normalize(mat3(uWorld) * n), V = normalize(-(mat3(uWorld) * dir)), R = reflect(-V, N);
  {
    float ct = cos(uTilt), st = sin(uTilt);
    R.yz = vec2(R.y * ct + R.z * st, R.z * ct - R.y * st);
  }
  float nv = max(dot(N, V), .02);
  // does the reflection run into the same letter? then it sees metal, not the room
  vec3 rl = reflect(dir, n);
  float shade = 1., tr = .02;
  for (int i = 0; i < 7; i++) {
    float h = solid(p + rl * tr + n * .006);
    shade = min(shade, .12 + 7. * max(h, 0.) / tr);
    tr += clamp(h, .014, .09);
    if (tr > .5) break;
  }
  shade = clamp(shade, 0., 1.);
  float cavity = smoothstep(.0, .055, depth), worn = rim * rim;
  vec3 c;
  vec3 kl = normalize(mat3(uLocal) * KEY);
  float sun = 1., ts = .03;
  for (int i = 0; i < 9; i++) {
    float h = solid(p + n * .008 + kl * ts);
    sun = min(sun, 9. * h / ts);
    ts += clamp(h, .02, .1);
    if (ts > .6) break;
  }
  sun = clamp(sun, 0., 1.);
  vec3 keyC = mix(vec3(4.2, 3.9, 3.4), vec3(4.1, 3.35, 2.5), uDark),
       lampC = mix(vec3(.8, .55, .32), vec3(5., 2.9, 1.4), uDark);
  if (uBody == 0) {
    float age = fbm(g.xy * 5. + g.z * 3.),
          old = uPatina * smoothstep(.30, .72, age + .22 * (1. - worn) - .06);
    vec3 f0 = mix(uColor, uColor * vec3(.46, .36, .30), (.30 + .55 * old) * (1. - .85 * worn));
    float rough = uRough * mix(.94, 1.12, pit) * mix(1., .82, worn) + .09 * old * (1. - worn);
    vec2 ab = brdf(rough,
      nv); // cast metal is never a perfect mirror at its rim: it keeps its colour there, and the wall it mirrors lies in its own shade
    vec3 F = f0 * ab.x +
      ab.y * mix(1., .35, rough) * mix(vec3(1.), uColor / max(uColor.r, max(uColor.g, uColor.b)), .72);
    vec3 seen = mirror(R, rough) * mix(1., .50, smoothstep(.05, -.45, R.z));
    seen = mix(uColor * uColor * .28 * mirror(N, .9), seen, shade);
    c = seen * F * (1. + f0 * (1. / (ab.x + ab.y) - 1.));
    c += f0 *
      (ggx(N, V, KEY, max(rough, .16)) * keyC * sun * .55 + ggx(N, V, LAMP, max(rough, .16)) * lampC * .4);
    // verdigris: copper salts settle where rain runs and nobody rubs, thinly
    float green = uPatina *
      smoothstep(.50, .80, fbm(g.xy * vec2(9., 5.) + 20.) + .16 * smoothstep(-.1, -.9, n.y)) *
      smoothstep(.030, .0, depth) * (1. - .85 * smoothstep(.55, .95, rim)) * .62;
    c = mix(c, vec3(.13, .30, .25) * (mirror(N, 1.) * .75 + keyC * .16 * max(dot(N, KEY), 0.) * sun), green);
  } else if (uBody == 1 || uBody == 2) {
    // light goes in, crosses the body, bends again on the way out and lands on the wall behind
    float F = .04 + .96 * pow(1. - nv, 5.), clear = uBody == 1 ? 1. : .0;
    vec3 T = refract(dir, n, 1. / 1.5), far3 = p, back;
    float run = .012;
    for (int i = 0; i < 22; i++) {
      float h = -solid(p + T * run);
      if (h < .0012 && i > 1) break;
      run += max(h * .95, .003);
    }
    far3 = p + T * run;
    float r2, d2;
    vec3 m = normalAt(far3, r2, d2);
    back = refract(T, -m, 1.5);
    bool inside = dot(back, back) < .01;
    if (inside) back = reflect(T, -m);
    vec3 W = normalize(mat3(uWorld) * back), from = (uWorld * vec4(far3, 1.)).xyz;
    float forward = smoothstep(.0, .35, -W.z);
    vec3 through = mix(mirror(W, .12) * .8, W.z < -.02 ? wallFrom(from, W) : vec3(0.), forward);
    vec3 tint = uBody == 1 ? exp(-run * vec3(2.3, .55, 1.15)) : exp(-run * vec3(1.9, .75, .5));
    vec3 body = uBody == 1 ? vec3(.10, .30, .22) : vec3(.34, .46, .52);
    through = through * tint + body * (1. - tint.r) * .16 * (mirror(N, 1.) + keyC * .12);
    // light gathered by the round edges glows on the side away from the window
    through += body * keyC * .20 * rim * pow(max(dot(N, normalize(vec3(-KEY.xy, .5))), 0.), 3.);
    float cloud = uBody == 2
      ? (.10 + .75 * smoothstep(.36, .74, fbm(g.xy * 3.5) + .10 * noise3(g * 30.)) * cavity)
      : 0.;
    vec3 milk = vec3(.62, .72, .78) * (mirror(N, 1.) * .8 + keyC * .11 * (max(dot(N, KEY), 0.) * .6 + .4));
    c = mix(through, milk, cloud) * (1. - F) + mirror(R, uRough) * F * mix(.6, 1., shade);
    c += (ggx(N, V, KEY, max(uRough, .10)) * keyC * sun + ggx(N, V, LAMP, .14) * lampC) * .06;
  } else {
    vec3 base;
    if (uBody == 3) {
      float ring = fbm(vec2(g.x * 1.6 + .7 * noise(g.xy * vec2(1.2, .45)), g.y * .22) * 5.),
            line = noise(vec2(g.x * 95. + 9. * ring, g.y * 3.2));
      base = mix(vec3(.50, .295, .150), vec3(.33, .175, .080), smoothstep(.35, .7, ring)) *
        (.86 + .22 * line);
    } else
      base = vec3(.060, .021, .0105) * (.92 + .16 * noise3(g * 22.));
    float F = (.04 + .96 * pow(1. - nv, 5.) * (1. - uRough)), wrap = .25;
    vec3 light = mirror(N, 1.) * .85 * mix(.55, 1., shade) +
      keyC * .30 * max((dot(N, KEY) + wrap) / (1. + wrap), 0.) * mix(.35, 1., sun) +
      lampC * .12 * max(dot(N, LAMP), 0.);
    c = base * light * (1. - F) + mirror(R, uRough) * F * shade + ggx(N, V, KEY, uRough) * keyC * .05 * sun;
  }
  float hot = clamp(uHeat * 1.18 - (1. - uHeat) * (.55 * (1. - cavity) + .35 * fbm(g.xy * 4.)), 0., 1.);
  c = c * (1. - .7 * smoothstep(0., .6, hot)) +
    glow(hot * (.80 + .20 * nv * nv - .10 * smoothstep(.45, .75, fbm(g.xy * 7.)))) * (.45 + .65 * nv);
  o = vec4(film(c), 1.) * cover * uAlpha;
}`;

// Wires and the rail: long thin rods, shaded as cylinders.
export const rodVert = `#version 300 es
in vec2 a;
uniform vec3 uA, uB;
uniform float uRadius, uPixelMin;
uniform mat4 uViewProj;
uniform vec3 uEye;
out float side;
out float fat;
out vec3 pos;
out vec3 across;
out vec3 toward;
void main() {
  vec3 c = mix(uA, uB, a.y * .5 + .5), d = normalize(uB - uA), v = normalize(uEye - c),
       s = normalize(cross(d, v));
  float one = uPixelMin * length(uEye - c), w = max(uRadius, one);
  fat = min(1., uRadius / max(one * .55, 1e-6));
  side = a.x;
  across = s;
  toward = normalize(cross(s, d));
  if (dot(toward, v) < 0.) toward = -toward;
  pos = c + s * w * a.x;
  gl_Position = uViewProj * vec4(pos, 1.);
}`;
export const rodFrag =
  lighting +
  `
in float side, fat;
in vec3 pos, across, toward;
out vec4 o;
uniform vec3 uTint;
uniform float uGloss, uAlpha, uRadius;
void main() {
  float s = clamp(side, -1., 1.);
  vec3 n = normalize(across * s + toward * sqrt(max(0., 1. - s * s))), v = normalize(uEye - pos),
       r = reflect(-v, n);
  float grime = uRadius > .02 ? .75 + .4 * fbm(pos.xy * vec2(6., 40.)) : 1.;
  vec3 c = uTint * grime * mirror(r, uGloss) + uTint * .35 * ggx(n, v, KEY, uGloss) * vec3(4., 3.6, 3.);
  float a = clamp(
    (1. - abs(side)) / fwidth(side), 0., 1.); // two pixels share a thin wire, so it never breaks up
  o = vec4(film(c), 1.) * a * mix(.25, 1., sqrt(fat)) * uAlpha;
}`;
export const rodShadowVert = `#version 300 es
in vec2 a;
uniform vec3 uA, uB, uFrom;
uniform float uRadius, uWall, uSoft;
uniform mat4 uViewProj;
out float side;
void main() {
  vec3 c = mix(uA, uB, a.y * .5 + .5);
  vec2 p = c.xy - uFrom.xy / uFrom.z * (c.z + uWall), q = uB.xy - uA.xy;
  vec2 s = normalize(vec2(-q.y, q.x) + 1e-6);
  side = a.x;
  gl_Position = uViewProj * vec4(p + s * a.x * (uRadius + uSoft), -uWall, 1.);
}`;
export const rodShadowFrag = `#version 300 es
precision highp float;
in float side;
out vec4 o;
uniform float uDeep, uWhich;
void main() {
  float l = 1. - uDeep * smoothstep(1., 0., abs(side));
  o = uWhich < .5 ? vec4(l, 1., 1., 1.) : vec4(1., l, 1., 1.);
}`;

// Grains of sand: tiny lit balls lying on the metal.
export const sandVert = `#version 300 es
in vec4 a;
uniform mat4 uWorld, uViewProj;
uniform float uGrainSize, uPoint, uUnder;
out float tone;
out float lit;
void main() {
  gl_Position = uViewProj * uWorld * vec4(a.xyz + uUnder * vec3(.0034, .0042, -.001), 1.);
  tone = fract(a.w);
  lit = floor(a.w);
  gl_PointSize = max(1.2, uPoint * uGrainSize * (.75 + .5 * tone) / gl_Position.w);
}`;
export const sandFrag = `#version 300 es
precision highp float;
in float tone, lit;
out vec4 o;
uniform float uDark, uAlpha, uUnder;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.;
  float r = dot(p, p);
  if (r > 1.) discard;
  if (uUnder > .5) {
    o = vec4(0., 0., 0., .42 * (1. - r) * uAlpha);
    return;
  }
  float l = .52 + .55 * max(0., dot(normalize(vec3(p, sqrt(1. - r) + .2)), normalize(vec3(-.6, -.7, .6))));
  vec3 c = mix(vec3(.93, .86, .72), vec3(.80, .66, .47), tone * tone) * l * mix(1.12, 1., uDark);
  o = vec4(c, 1.) * smoothstep(1., .55, r) * uAlpha;
}`;
