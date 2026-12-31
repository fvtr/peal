// The camera: a long lens that orbits the middle of the picture a little.
export const TAN = 0.2; // half the height of the picture at distance 1

export class Camera {
  // Camera: `tall` em from top to bottom of the picture, looking at the middle, orbited by yaw and pitch.
  look({ tall, x = 0, y = 0, yaw = 0, pitch = 0 }) {
    const D = tall / 2 / TAN,
      aspect = this.canvas.width / this.canvas.height,
      cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const back = [sy * cp, sp, cy * cp],
      right = [cy, 0, -sy],
      up = [sy * sp, -cp, cy * sp],
      ahead = back.map(v => -v),
      eye = back.map((v, i) => v * D + [x, y, 0][i]);
    const n = D * 0.2,
      f = D * 4 + 20,
      dot = a => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]),
      A = 1 / (TAN * aspect),
      B = 1 / TAN,
      C = (f + n) / (f - n),
      E = (-2 * f * n) / (f - n);
    const vp = new Float32Array([
      right[0] * A,
      up[0] * B,
      ahead[0] * C,
      ahead[0],
      right[1] * A,
      up[1] * B,
      ahead[1] * C,
      ahead[1],
      right[2] * A,
      up[2] * B,
      ahead[2] * C,
      ahead[2],
      dot(right) * A,
      dot(up) * B,
      dot(ahead) * C + E,
      dot(ahead),
    ]);
    this.view = { eye, right, up, ahead, vp, tall, aspect };
  }
  ray(u, v) {
    const { right, up, ahead, aspect, eye } = this.view,
      d = ahead.map((a, i) => a + TAN * (u * aspect * right[i] + v * up[i])),
      l = Math.hypot(...d);
    return { eye, dir: d.map(c => c / l) };
  }
  project(p) {
    const m = this.view.vp,
      w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [
      (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w,
      (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w,
    ];
  }
}
