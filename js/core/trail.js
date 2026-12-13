// 刀光拖尾：每帧采样剑根 → 剑尖，按"年龄"淡出；Catmull-Rom 细分让快速挥砍也是圆弧
// 用法（与旧版兼容）：trail = new SwordTrail(color); scene.add(trail.mesh); 每帧 trail.update(dt, basePos, tipPos)；trail.active 控制是否采样
import * as THREE from 'three';
import { tex, registerWarm } from './fx.js';

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FS = `
  uniform vec3 color; uniform float alpha, time, blood; uniform sampler2D noise;
  varying vec2 vUv;
  void main() {
    float age = clamp(vUv.x, 0.0, 1.0), fresh = 1.0 - age, v = vUv.y;
    float n1 = texture2D(noise, vec2(vUv.x * 1.4 - time * 1.8, v * 0.6)).r;
    float n2 = texture2D(noise, vec2(vUv.x * 4.0 - time * 4.5, v * 1.8)).g;
    float er = smoothstep(age * 0.95 - 0.18, age * 0.95 + 0.06, n1 * 0.6 + n2 * 0.4 + 0.12);
    float tip = v + (n2-.5)*age*.105;
    float body = smoothstep(.06,.86,tip)*(1.-smoothstep(.954,1.,v));
    float w = .015+.028*fresh + min(.052,fwidth(v)*.45);
    float blade = 1.-smoothstep(.003,w,abs(tip-.935));
    float wire = 1.-smoothstep(.002,w*.6,abs(tip-.74-(n1-.5)*.17));
    float a = (body+wire*.28)*fresh*er*alpha;
    vec3 ice = color*(.26+.98*fresh*v+.6*wire) + (vec3(1.7)+color*.64)*blade;
    vec3 red = mix(vec3(.047,.0,.006),vec3(.74,.002,.015),v*n1*1.4);
    red += vec3(1.52,.115,.045)*(blade+.22*wire);
    gl_FragColor = vec4(mix(ice,red,blood), a);
  }`;

export class SwordTrail {
  constructor(color = 0xb070ff, { maxAge = 0.15, cap = 28, subdiv = 4, inner = 0.12, outer = 1.12 } = {}) {
    this.active = false;
    this.maxAge = maxAge; this.cap = cap; this.subdiv = subdiv; this.inner = inner; this.outer = outer;
    this.b = new Float32Array(cap * 3); this.t = new Float32Array(cap * 3); this.age = new Float32Array(cap); this.n = 0;
    const cols = (cap - 1) * subdiv + 1;
    this.cols = cols;
    this.pos = new THREE.BufferAttribute(new Float32Array(cols * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.uv = new THREE.BufferAttribute(new Float32Array(cols * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage);
    const idx = [];
    for (let i = 0; i < cols - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.pos); geo.setAttribute('uv', this.uv); geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { blood: { value: 0 }, color: { value: new THREE.Color(color) }, alpha: { value: 1 }, time: { value: 0 }, noise: { value: tex.noise } },
      vertexShader: VS, fragmentShader: FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mat.forceSinglePass = true;
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 18; this.mesh.visible = false;
    registerWarm(this.mesh);
  }
  reset() { this.active = false; this.n = 0; this.mesh.visible = false; }
  setColor(c, blood=false) {
    this.mat.uniforms.color.value.set(c);
    this.mat.uniforms.blood.value = blood ? 1 : 0;
    this.mat.blending = blood ? THREE.NormalBlending : THREE.AdditiveBlending;
  }
  update(dt, base, tip) {
    const { b, t, age } = this;
    this.mat.uniforms.time.value += dt;
    for (let i = 0; i < this.n; i++) age[i] += dt;
    // 丢掉过老的采样（最老的在前面）
    let drop = 0;
    while (drop < this.n && age[drop] > this.maxAge) drop++;
    if (drop) { b.copyWithin(0, drop * 3, this.n * 3); t.copyWithin(0, drop * 3, this.n * 3); age.copyWithin(0, drop, this.n); this.n -= drop; }
    if (this.active) {
      if (this.n >= this.cap) { b.copyWithin(0, 3); t.copyWithin(0, 3); age.copyWithin(0, 1); this.n--; }
      const i3 = this.n * 3, dx = tip.x - base.x, dy = tip.y - base.y, dz = tip.z - base.z;
      b[i3] = base.x + dx * this.inner; b[i3 + 1] = base.y + dy * this.inner; b[i3 + 2] = base.z + dz * this.inner;
      t[i3] = base.x + dx * this.outer; t[i3 + 1] = base.y + dy * this.outer; t[i3 + 2] = base.z + dz * this.outer;
      age[this.n] = 0; this.n++;
    }
    const n = this.n;
    if (n < 2) { this.mesh.visible = false; return; }
    // 从最新到最老写入（u = 年龄 / maxAge）
    const P = this.pos.array, U = this.uv.array, S = this.subdiv, inv = 1 / this.maxAge;
    let c = 0;
    for (let i = n - 1; i >= 1; i--) {
      const i0 = Math.min(n - 1, i + 1), i1 = i, i2 = i - 1, i3 = Math.max(0, i - 2);
      for (let s = 0; s < S; s++) {
        const f = s / S;
        writeCR(P, c * 6, b, i0, i1, i2, i3, f);
        writeCR(P, c * 6 + 3, t, i0, i1, i2, i3, f);
        const a = (age[i1] + (age[i2] - age[i1]) * f) * inv;
        U[c * 4] = a; U[c * 4 + 1] = 0; U[c * 4 + 2] = a; U[c * 4 + 3] = 1;
        c++;
      }
    }
    // 最老的点
    P[c * 6] = b[0]; P[c * 6 + 1] = b[1]; P[c * 6 + 2] = b[2]; P[c * 6 + 3] = t[0]; P[c * 6 + 4] = t[1]; P[c * 6 + 5] = t[2];
    U[c * 4] = U[c * 4 + 2] = age[0] * inv; U[c * 4 + 1] = 0; U[c * 4 + 3] = 1;
    c++;
    this.pos.needsUpdate = this.uv.needsUpdate = true;
    this.pos.clearUpdateRanges(); this.pos.addUpdateRange(0, c * 6);
    this.uv.clearUpdateRanges(); this.uv.addUpdateRange(0, c * 4);
    this.mesh.geometry.setDrawRange(0, (c - 1) * 6);
    this.mesh.visible = true;
  }
}

// Catmull-Rom：在 p1 → p2 之间插值（p0、p3 为相邻控制点）
function writeCR(out, o, arr, k0, k1, k2, k3, f) {
  const f2 = f * f, f3 = f2 * f;
  for (let j = 0; j < 3; j++) {
    const p0 = arr[k0 * 3 + j], p1 = arr[k1 * 3 + j], p2 = arr[k2 * 3 + j], p3 = arr[k3 * 3 + j];
    out[o + j] = 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
  }
}
