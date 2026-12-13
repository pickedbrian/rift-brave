// 特效系统：粒子、斩击弧光、冲击波、地面预警、闪电、光柱、闪光灯
// v2：全部常用特效走对象池 / 实例化（每类 1 个 draw call），斩击 / 光柱 / 法阵为自定义 shader
//   flares   —— 公告板贴片（图集：星芒、光环、火舌、光痕……），可旋转、缩放、火焰色带
//   streaks  —— 沿速度方向拉伸的火花
//   decals   —— 贴地贴片（冲击环、裂纹、焦痕），加色 + 暗色两套
//   bolts    —— 面向镜头的线段带（闪电、电弧、直线剑气）
//   rocks / spikes / swords —— InstancedMesh 碎石、地刺、炎剑
import * as THREE from 'three';
import * as T from './textures.js';
import * as Blood from './blood.js';

const A = T.ATLAS;
export const ATLAS = A;

let scene, camera, renderer;
const effects = [];
export const tex = {};
let particles, smoke, lightPool = [];
let flares, streaks, decalsAdd, decalsDark, bolts, rocks, spikes, swords, tint;
const uTime = { value: 0 };
const warmList = [];
let frameNo = 0, warmed = false;

export function initFX(_scene, _camera, _renderer) {
  scene = _scene; camera = _camera; renderer = _renderer;
  tex.glow = T.glowTexture();
  tex.smoke = T.smokeTexture2();
  tex.slash = T.slashTexture();
  tex.ring = T.ringTexture();
  tex.rune = T.circleRuneTexture();
  tex.beam = T.beamTexture();
  tex.shadow = T.shadowBlobTexture();
  tex.warn = T.warnTexture();
  tex.soft = T.softGlowTexture();
  tex.atlas = T.fxAtlasTexture();
  tex.noise = T.noiseTexture();
  tex.magic = T.magicCircleTexture();
  particles = new ParticleSystem(5000, tex.soft, THREE.AdditiveBlending);
  smoke = new ParticleSystem(1500, tex.smoke, THREE.NormalBlending, true);
  smoke.points.renderOrder = 5;
  particles.points.renderOrder = 10;
  decalsDark = new DecalSystem(160, THREE.NormalBlending, 1);
  decalsAdd = new DecalSystem(320, THREE.AdditiveBlending, 3);
  flares = new FlareSystem(2000);
  streaks = new StreakSystem(3000);
  bolts = new BoltSystem(3000);
  initMeshPools();
  tint = makeTint();
  Blood.initBlood(scene);
  for (let i = 0; i < 6; i++) {
    const l = new THREE.PointLight(0xffffff, 0, 12, 1.6);
    l.userData.t = 0; l.userData.dur = 1; l.userData.peak = 0;
    scene.add(l); lightPool.push(l);
  }
}

/** 预编译：池化网格第一次出现时不卡顿。obj 可以是 Object3D 或返回 Object3D 的函数（延迟创建）
 *  场景灯光配置变化（房间流式显隐等）会让所有程序重编译，所以检测到程序数变化时再预热一次 */
export function registerWarm(obj) { warmList.push(obj); }
let lastProgs = -1;
function warm() {
  warmed = true;
  const extra = [];
  for (const P of [slashPool, pillarPool, runePool]) {
    const o = P.items[0] || P.make();
    extra.push([o, o.root.visible]);
    o.root.visible = true; if (!o.root.parent) scene.add(o.root);
  }
  const objs = warmList.map((o) => (typeof o === 'function' ? o() : o)).filter(Boolean);
  const vis = objs.map((o) => o.visible), added = [];
  objs.forEach((o) => { o.visible = true; if (!o.parent) { scene.add(o); added.push(o); } });
  try { renderer.compile(scene, camera); } catch (e) { /* 忽略 */ }
  objs.forEach((o, i) => (o.visible = vis[i]));
  added.forEach((o) => scene.remove(o));
  for (const [o, v] of extra) o.root.visible = v;
  lastProgs = renderer.info.programs ? renderer.info.programs.length : 0;
}

let hitsThisFrame = 0;   // 同一帧内的命中数（hitSpark 降级用）
export function updateFX(dt,realDt=dt) {
  uTime.value += dt;
  hitsThisFrame = 0;
  ++frameNo;
  if (!warmed ? frameNo > 20 : frameNo % 30 === 0 && renderer.info.programs && renderer.info.programs.length !== lastProgs) warm();
  Blood.updateBlood(dt);
  particles.update(dt);
  smoke.update(dt);
  // 飘散的火星可以越过短暂顿帧。招式、弹道和延迟结算仍按战斗时间推进。
  const sparkDt = dt*.28 + realDt*.72;
  flares.update(sparkDt);
  streaks.update(sparkDt);
  decalsAdd.update(dt);
  decalsDark.update(dt);
  bolts.update(dt);
  rocks.update(dt); spikes.update(dt); swords.update(dt);
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    if (e.update(dt) === false) { e.dispose && e.dispose(); effects.splice(i, 1); }
  }
  for (const l of lightPool) {
    if (l.intensity <= 0) continue;
    l.userData.t += sparkDt;
    const k = 1 - l.userData.t / l.userData.dur;
    l.intensity = k > 0 ? l.userData.peak * k * k : 0;
  }
}

export function clearFX() {
  for (const e of effects) e.dispose && e.dispose();
  effects.length = 0;
  particles.clear(); smoke.clear(); flares.clear(); streaks.clear(); decalsAdd.clear(); decalsDark.clear(); bolts.clear();
  Blood.clearBlood();
  rocks.clear(); spikes.clear(); swords.clear();
  tint.visible = false;
  for (const l of lightPool) l.intensity = 0;
}

export function addEffect(e) { effects.push(e); return e; }

// 多段招式延迟随战斗时钟走，暂停冻结，重新开始时由 clearFX 一并回收。
export function after(seconds, fire) {
  return addEffect({ update(dt) {
    seconds -= dt;
    if (seconds > 0) return true;
    fire();
    return false;
  } });
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const _col = new THREE.Color();
/** 颜色 → 线性 rgb 数组（hex 或数组），乘以 k（>1 进入泛光） */
export function rgb(c, k = 1) {
  if (Array.isArray(c)) return [c[0] * k, c[1] * k, c[2] * k];
  _col.set(c);
  return [_col.r * k, _col.g * k, _col.b * k];
}
const mixW = (c, w, k = 1) => [(c[0] + (1 - c[0]) * w) * k, (c[1] + (1 - c[1]) * w) * k, (c[2] + (1 - c[2]) * w) * k];

// =====================================================================
// 粒子（点精灵）：兼容旧接口 emit / emitSmoke
// =====================================================================
class ParticleSystem {
  constructor(max, map, blending, isSmoke = false) {
    this.max = max; this.count = 0;
    this.d = {
      p: new Float32Array(max * 3), v: new Float32Array(max * 3), c: new Float32Array(max * 3),
      life: new Float32Array(max), max: new Float32Array(max), s0: new Float32Array(max), s1: new Float32Array(max),
      a0: new Float32Array(max), g: new Float32Array(max), drag: new Float32Array(max), rot: new Float32Array(max),
    };
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.rotA = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos); geo.setAttribute('color', this.col);
    geo.setAttribute('size', this.size); geo.setAttribute('alpha', this.alpha); geo.setAttribute('rot', this.rotA);
    geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, scale: { value: 600 } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color; attribute float rot;
        varying vec3 vColor; varying float vAlpha; varying vec2 vRot; uniform float scale;
        void main() {
          vColor = color; vAlpha = alpha; vRot = vec2(cos(rot), sin(rot));
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map; varying vec3 vColor; varying float vAlpha; varying vec2 vRot;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          p = vec2(vRot.x * p.x - vRot.y * p.y, vRot.y * p.x + vRot.x * p.y) + 0.5;
          vec4 t = texture2D(map, p);
          ${isSmoke ? 'vec3 c = vColor * t.rgb * vec3(0.78, 0.82, 0.95);' : 'vec3 c = vColor * t.rgb;'}
          gl_FragColor = vec4(c, t.a * vAlpha);
        }`,
      transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points); registerWarm(this.points);
  }
  clear() { this.count = 0; this.points.geometry.setDrawRange(0, 0); this.points.visible = false; }
  emit(o) {
    if (this.count >= this.max) return;
    const i = this.count++, d = this.d, i3 = i * 3;
    d.p[i3] = o.x; d.p[i3 + 1] = o.y; d.p[i3 + 2] = o.z;
    d.v[i3] = o.vx || 0; d.v[i3 + 1] = o.vy || 0; d.v[i3 + 2] = o.vz || 0;
    const c = o.color || [1, 1, 1];
    d.c[i3] = c[0]; d.c[i3 + 1] = c[1]; d.c[i3 + 2] = c[2];
    d.life[i] = 0; d.max[i] = o.life || 0.5;
    d.s0[i] = o.size ?? 0.3; d.s1[i] = o.size1 ?? 0;
    d.a0[i] = o.alpha ?? 1; d.g[i] = o.gravity || 0; d.drag[i] = o.drag || 0;
    d.rot[i] = Math.random() * 6.28;
  }
  update(dt) {
    const d = this.d;
    let n = 0;
    const P = this.pos.array, C = this.col.array, S = this.size.array, A = this.alpha.array, R = this.rotA.array;
    for (let i = 0; i < this.count; i++) {
      d.life[i] += dt;
      if (d.life[i] >= d.max[i]) continue;
      const i3 = i * 3;
      const k = Math.max(0, 1 - d.drag[i] * dt);
      d.v[i3] *= k; d.v[i3 + 1] = d.v[i3 + 1] * k - d.g[i] * dt; d.v[i3 + 2] *= k;
      d.p[i3] += d.v[i3] * dt; d.p[i3 + 1] += d.v[i3 + 1] * dt; d.p[i3 + 2] += d.v[i3 + 2] * dt;
      if (d.p[i3 + 1] < 0.02 && d.g[i] > 0) { d.p[i3 + 1] = 0.02; d.v[i3 + 1] *= -0.35; d.v[i3] *= 0.6; d.v[i3 + 2] *= 0.6; }
      if (n !== i) {
        const n3 = n * 3;
        d.p[n3] = d.p[i3]; d.p[n3 + 1] = d.p[i3 + 1]; d.p[n3 + 2] = d.p[i3 + 2];
        d.v[n3] = d.v[i3]; d.v[n3 + 1] = d.v[i3 + 1]; d.v[n3 + 2] = d.v[i3 + 2];
        d.c[n3] = d.c[i3]; d.c[n3 + 1] = d.c[i3 + 1]; d.c[n3 + 2] = d.c[i3 + 2];
        d.life[n] = d.life[i]; d.max[n] = d.max[i]; d.s0[n] = d.s0[i]; d.s1[n] = d.s1[i];
        d.a0[n] = d.a0[i]; d.g[n] = d.g[i]; d.drag[n] = d.drag[i]; d.rot[n] = d.rot[i];
      }
      const t = d.life[n] / d.max[n], n3 = n * 3;
      P[n3] = d.p[n3]; P[n3 + 1] = d.p[n3 + 1]; P[n3 + 2] = d.p[n3 + 2];
      C[n3] = d.c[n3]; C[n3 + 1] = d.c[n3 + 1]; C[n3 + 2] = d.c[n3 + 2];
      S[n] = d.s0[n] + (d.s1[n] - d.s0[n]) * t;
      A[n] = d.a0[n] * (t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9);
      R[n] = d.rot[n] + t * 0.8;
      n++;
    }
    this.count = n;
    this.points.visible = n > 0;
    if (!n) return;
    this.pos.needsUpdate = this.col.needsUpdate = this.size.needsUpdate = this.alpha.needsUpdate = this.rotA.needsUpdate = true;
    this.pos.clearUpdateRanges(); this.pos.addUpdateRange(0, n * 3);
    this.col.clearUpdateRanges(); this.col.addUpdateRange(0, n * 3);
    for (const a of [this.size, this.alpha, this.rotA]) { a.clearUpdateRanges(); a.addUpdateRange(0, n); }
    this.points.geometry.setDrawRange(0, n);
    const h = renderer.domElement.height;
    this.mat.uniforms.scale.value = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }
}

export function emit(o) { particles.emit(o); }
export function emitSmoke(o) { smoke.emit(o); }

// =====================================================================
// 实例化贴片系统的公共部分
// =====================================================================
function quadGeometry() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = 0;
  return g;
}
function instAttr(g, name, n, size) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute(name, a);
  return a;
}
function commit(attrs, n) {
  for (const a of attrs) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); }
}
const atlasUV = `
  float col = mod(iFrame, 4.0), row = floor(iFrame / 4.0 + 0.01);
  vec2 uv0 = position.xy * 0.5 + 0.5;
  vUv = vec2((col + uv0.x) * 0.25, 1.0 - (row + 1.0 - uv0.y) * 0.25);`;
const fireRampGLSL = `
  vec3 fireRamp(float t) {
    vec3 c = mix(vec3(1.7, 1.45, 1.05), vec3(1.5, 0.7, 0.16), smoothstep(0.0, 0.2, t));
    c = mix(c, vec3(0.85, 0.18, 0.03), smoothstep(0.2, 0.6, t));
    return mix(c, vec3(0.12, 0.03, 0.02), smoothstep(0.6, 1.0, t));
  }`;

// ---------------- 公告板贴片 ----------------
class FlareSystem {
  constructor(max) {
    this.max = max; this.count = 0;
    const F = (k) => new Float32Array(max * k);
    this.d = { p: F(3), v: F(3), c: F(3), life: F(1), max: F(1), s0: F(1), s1: F(1), rot: F(1), rv: F(1), a0: F(1), fr: F(1), sx: F(1), sy: F(1), ramp: F(1), drag: F(1), g: F(1), fin: F(1), ease: F(1), fp: F(1) };
    const g = this.geo = quadGeometry();
    this.aPos = instAttr(g, 'iPos', max, 3); this.aCol = instAttr(g, 'iCol', max, 3);
    this.aSize = instAttr(g, 'iSize', max, 1); this.aRot = instAttr(g, 'iRot', max, 1);
    this.aAlpha = instAttr(g, 'iAlpha', max, 1); this.aFrame = instAttr(g, 'iFrame', max, 1);
    this.aScale = instAttr(g, 'iScale', max, 2); this.aAge = instAttr(g, 'iAge', max, 1);
    this.attrs = [this.aPos, this.aCol, this.aSize, this.aRot, this.aAlpha, this.aFrame, this.aScale, this.aAge];
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex.atlas } },
      vertexShader: `
        attribute vec3 iPos; attribute vec3 iCol; attribute float iSize; attribute float iRot; attribute float iAlpha; attribute float iFrame; attribute vec2 iScale; attribute float iAge;
        varying vec2 vUv; varying vec3 vCol; varying float vAlpha; varying float vAge;
        void main() {
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          vec2 q = position.xy * 0.5 * iScale * iSize;
          float c = cos(iRot), s = sin(iRot);
          mv.xy += vec2(c * q.x - s * q.y, s * q.x + c * q.y);
          gl_Position = projectionMatrix * mv;
          ${atlasUV}
          vCol = iCol; vAlpha = iAlpha * smoothstep(1.0, 4.0, -mv.z); vAge = iAge;
        }`,
      fragmentShader: `
        uniform sampler2D map; varying vec2 vUv; varying vec3 vCol; varying float vAlpha; varying float vAge;
        ${fireRampGLSL}
        void main() {
          float t = texture2D(map, vUv).a;
          float a = t * vAlpha;
          if (a < 0.002) discard;
          vec3 c = vCol;
          if (vAge >= 0.0) c *= fireRamp(clamp(vAge + (1.0 - t) * 0.45, 0.0, 1.0));
          gl_FragColor = vec4(c, a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 12; this.mesh.visible = false;
    scene.add(this.mesh); registerWarm(this.mesh);
  }
  clear() { this.count = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
  emit(o) {
    if (this.count >= this.max) return;
    const i = this.count++, d = this.d, i3 = i * 3;
    d.p[i3] = o.x; d.p[i3 + 1] = o.y; d.p[i3 + 2] = o.z;
    d.v[i3] = o.vx || 0; d.v[i3 + 1] = o.vy || 0; d.v[i3 + 2] = o.vz || 0;
    const c = o.color || [1, 1, 1];
    d.c[i3] = c[0]; d.c[i3 + 1] = c[1]; d.c[i3 + 2] = c[2];
    d.life[i] = 0; d.max[i] = o.life || 0.3;
    d.s0[i] = o.size ?? 1; d.s1[i] = o.size1 ?? d.s0[i];
    d.rot[i] = o.rot ?? Math.random() * 6.283; d.rv[i] = o.spin || 0;
    d.a0[i] = o.alpha ?? 1; d.fr[i] = o.frame ?? A.GLOW;
    d.sx[i] = o.sx ?? 1; d.sy[i] = o.sy ?? 1; d.ramp[i] = o.ramp ? 1 : 0;
    d.drag[i] = o.drag || 0; d.g[i] = o.gravity || 0; d.fin[i] = o.fin ?? 0.08; d.ease[i] = o.ease ?? 1; d.fp[i] = o.fp ?? 1;
  }
  update(dt) {
    const d = this.d;
    const P = this.aPos.array, C = this.aCol.array, S = this.aSize.array, R = this.aRot.array, AL = this.aAlpha.array, FR = this.aFrame.array, SC = this.aScale.array, AG = this.aAge.array;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      d.life[i] += dt;
      if (d.life[i] >= d.max[i]) continue;
      const i3 = i * 3;
      const k = Math.max(0, 1 - d.drag[i] * dt);
      d.v[i3] *= k; d.v[i3 + 1] = d.v[i3 + 1] * k - d.g[i] * dt; d.v[i3 + 2] *= k;
      d.p[i3] += d.v[i3] * dt; d.p[i3 + 1] += d.v[i3 + 1] * dt; d.p[i3 + 2] += d.v[i3 + 2] * dt;
      d.rot[i] += d.rv[i] * dt;
      if (n !== i) {
        const n3 = n * 3;
        for (let j = 0; j < 3; j++) { d.p[n3 + j] = d.p[i3 + j]; d.v[n3 + j] = d.v[i3 + j]; d.c[n3 + j] = d.c[i3 + j]; }
        d.life[n] = d.life[i]; d.max[n] = d.max[i]; d.s0[n] = d.s0[i]; d.s1[n] = d.s1[i]; d.rot[n] = d.rot[i]; d.rv[n] = d.rv[i];
        d.a0[n] = d.a0[i]; d.fr[n] = d.fr[i]; d.sx[n] = d.sx[i]; d.sy[n] = d.sy[i]; d.ramp[n] = d.ramp[i];
        d.drag[n] = d.drag[i]; d.g[n] = d.g[i]; d.fin[n] = d.fin[i]; d.ease[n] = d.ease[i]; d.fp[n] = d.fp[i];
      }
      const t = d.life[n] / d.max[n], n3 = n * 3;
      const e = d.ease[n] === 1 ? t : 1 - Math.pow(1 - t, d.ease[n]);
      const fi = d.fin[n];
      const al = t < fi ? t / fi : Math.pow(1 - (t - fi) / (1 - fi), d.fp[n]);
      P[n3] = d.p[n3]; P[n3 + 1] = d.p[n3 + 1]; P[n3 + 2] = d.p[n3 + 2];
      C[n3] = d.c[n3]; C[n3 + 1] = d.c[n3 + 1]; C[n3 + 2] = d.c[n3 + 2];
      S[n] = d.s0[n] + (d.s1[n] - d.s0[n]) * e; R[n] = d.rot[n]; AL[n] = d.a0[n] * al; FR[n] = d.fr[n];
      SC[n * 2] = d.sx[n]; SC[n * 2 + 1] = d.sy[n]; AG[n] = d.ramp[n] ? t : -1;
      n++;
    }
    this.count = n; this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (n) commit(this.attrs, n);
  }
}

// ---------------- 拉伸火花 ----------------
class StreakSystem {
  constructor(max) {
    this.max = max; this.count = 0;
    const F = (k) => new Float32Array(max * k);
    this.d = { p: F(3), v: F(3), c: F(3), life: F(1), max: F(1), w: F(1), len: F(1), a0: F(1), g: F(1), drag: F(1) };
    const g = this.geo = quadGeometry();
    this.aPos = instAttr(g, 'iPos', max, 3); this.aVel = instAttr(g, 'iVel', max, 3); this.aCol = instAttr(g, 'iCol', max, 3);
    this.aW = instAttr(g, 'iW', max, 1); this.aLen = instAttr(g, 'iLen', max, 1); this.aAlpha = instAttr(g, 'iAlpha', max, 1);
    this.attrs = [this.aPos, this.aVel, this.aCol, this.aW, this.aLen, this.aAlpha];
    const mat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute vec3 iPos; attribute vec3 iVel; attribute vec3 iCol; attribute float iW; attribute float iLen; attribute float iAlpha;
        varying vec2 vQ; varying vec3 vCol; varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
          float L = length(vv.xy);
          vec2 dir = L > 1e-4 ? vv.xy / L : vec2(1.0, 0.0);
          vec2 nrm = vec2(-dir.y, dir.x);
          float len = max(iW * 2.0, L * iLen);
          mv.xy += dir * ((position.x * 0.5 - 0.5) * len + position.x * iW * 0.5) + nrm * position.y * iW;
          gl_Position = projectionMatrix * mv;
          vQ = position.xy; vCol = iCol; vAlpha = iAlpha * smoothstep(0.8, 3.0, -mv.z);
        }`,
      fragmentShader: `
        varying vec2 vQ; varying vec3 vCol; varying float vAlpha;
        void main() {
          float along = vQ.x * 0.5 + 0.5;
          float head = 1.0 - smoothstep(0.85, 1.0, along);
          float a = exp(-vQ.y * vQ.y * 3.0) * pow(along, 1.2) * head * vAlpha;
          if (a < 0.003) discard;
          float core = exp(-vQ.y * vQ.y * 14.0) * along;
          gl_FragColor = vec4(vCol * (0.7 + core * 0.9) + vec3(core * 0.9), a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 13; this.mesh.visible = false;
    scene.add(this.mesh); registerWarm(this.mesh);
  }
  clear() { this.count = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
  emit(x, y, z, vx, vy, vz, life, w, color, o) {
    if (this.count >= this.max) return;
    const i = this.count++, d = this.d, i3 = i * 3;
    d.p[i3] = x; d.p[i3 + 1] = y; d.p[i3 + 2] = z;
    d.v[i3] = vx; d.v[i3 + 1] = vy; d.v[i3 + 2] = vz;
    d.c[i3] = color[0]; d.c[i3 + 1] = color[1]; d.c[i3 + 2] = color[2];
    d.life[i] = 0; d.max[i] = life; d.w[i] = w;
    d.len[i] = o?.len ?? 0.04; d.a0[i] = o?.alpha ?? 1; d.g[i] = o?.gravity ?? 14; d.drag[i] = o?.drag ?? 2;
  }
  update(dt) {
    const d = this.d;
    const P = this.aPos.array, V = this.aVel.array, C = this.aCol.array, W = this.aW.array, L = this.aLen.array, AL = this.aAlpha.array;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      d.life[i] += dt;
      if (d.life[i] >= d.max[i]) continue;
      const i3 = i * 3;
      const k = Math.max(0, 1 - d.drag[i] * dt);
      d.v[i3] *= k; d.v[i3 + 1] = d.v[i3 + 1] * k - d.g[i] * dt; d.v[i3 + 2] *= k;
      d.p[i3] += d.v[i3] * dt; d.p[i3 + 1] += d.v[i3 + 1] * dt; d.p[i3 + 2] += d.v[i3 + 2] * dt;
      if (d.p[i3 + 1] < 0.03 && d.g[i] > 0) { d.p[i3 + 1] = 0.03; d.v[i3 + 1] *= -0.4; d.v[i3] *= 0.55; d.v[i3 + 2] *= 0.55; }
      if (n !== i) {
        const n3 = n * 3;
        for (let j = 0; j < 3; j++) { d.p[n3 + j] = d.p[i3 + j]; d.v[n3 + j] = d.v[i3 + j]; d.c[n3 + j] = d.c[i3 + j]; }
        d.life[n] = d.life[i]; d.max[n] = d.max[i]; d.w[n] = d.w[i]; d.len[n] = d.len[i]; d.a0[n] = d.a0[i]; d.g[n] = d.g[i]; d.drag[n] = d.drag[i];
      }
      const t = d.life[n] / d.max[n], n3 = n * 3;
      for (let j = 0; j < 3; j++) { P[n3 + j] = d.p[n3 + j]; V[n3 + j] = d.v[n3 + j]; C[n3 + j] = d.c[n3 + j]; }
      W[n] = d.w[n] * (1 - t * 0.5); L[n] = d.len[n]; AL[n] = d.a0[n] * (1 - t * t);
      n++;
    }
    this.count = n; this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (n) commit(this.attrs, n);
  }
}

// ---------------- 贴地贴片 ----------------
class DecalSystem {
  constructor(max, blending, order) {
    this.max = max; this.count = 0; this.dark = blending === THREE.NormalBlending;
    const F = (k) => new Float32Array(max * k);
    this.d = { p: F(3), c: F(3), life: F(1), max: F(1), s0: F(1), s1: F(1), sq: F(1), rot: F(1), rv: F(1), a0: F(1), fr: F(1), ease: F(1), fin: F(1), hold: F(1) };
    const g = this.geo = quadGeometry();
    this.aPos = instAttr(g, 'iPos', max, 3); this.aSize = instAttr(g, 'iSize', max, 2); this.aRot = instAttr(g, 'iRot', max, 1);
    this.aCol = instAttr(g, 'iCol', max, 3); this.aAlpha = instAttr(g, 'iAlpha', max, 1); this.aFrame = instAttr(g, 'iFrame', max, 1);
    this.attrs = [this.aPos, this.aSize, this.aRot, this.aCol, this.aAlpha, this.aFrame];
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex.atlas } },
      vertexShader: `
        attribute vec3 iPos; attribute vec2 iSize; attribute float iRot; attribute vec3 iCol; attribute float iAlpha; attribute float iFrame;
        varying vec2 vUv; varying vec3 vCol; varying float vAlpha;
        void main() {
          vec2 q = position.xy * 0.5 * iSize;
          float c = cos(iRot), s = sin(iRot);
          q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(iPos + vec3(q.x, 0.0, -q.y), 1.0);
          ${atlasUV}
          vCol = iCol; vAlpha = iAlpha;
        }`,
      fragmentShader: `
        uniform sampler2D map; varying vec2 vUv; varying vec3 vCol; varying float vAlpha;
        void main() {
          float a = texture2D(map, vUv).a * vAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vCol, a);
        }`,
      transparent: true, depthWrite: false, blending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.visible = false;
    scene.add(this.mesh); registerWarm(this.mesh);
  }
  clear() { this.count = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
  emit(o) {
    if (this.count >= this.max) {   // 满了就顶掉最老的
      const d = this.d; let oldest = 0, best = -1;
      for (let i = 0; i < this.count; i++) { const r = d.life[i] / d.max[i]; if (r > best) { best = r; oldest = i; } }
      d.life[oldest] = d.max[oldest];
      this.update(0);
      if (this.count >= this.max) return;
    }
    const i = this.count++, d = this.d, i3 = i * 3;
    d.p[i3] = o.x; d.p[i3 + 1] = o.y ?? (this.dark ? 0.035 : 0.05); d.p[i3 + 2] = o.z;
    const c = o.color || [1, 1, 1];
    d.c[i3] = c[0]; d.c[i3 + 1] = c[1]; d.c[i3 + 2] = c[2];
    d.life[i] = 0; d.max[i] = o.life || 0.5;
    d.s0[i] = o.size ?? 2; d.s1[i] = o.size1 ?? d.s0[i]; d.sq[i] = o.squash ?? 1;
    d.rot[i] = o.rot ?? Math.random() * 6.283; d.rv[i] = o.spin || 0;
    d.a0[i] = o.alpha ?? 1; d.fr[i] = o.frame ?? A.SHOCK; d.ease[i] = o.ease ?? 3; d.fin[i] = o.fin ?? 0; d.hold[i] = o.hold ?? 0;
  }
  update(dt) {
    const d = this.d;
    const P = this.aPos.array, S = this.aSize.array, R = this.aRot.array, C = this.aCol.array, AL = this.aAlpha.array, FR = this.aFrame.array;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      d.life[i] += dt;
      if (d.life[i] >= d.max[i]) continue;
      d.rot[i] += d.rv[i] * dt;
      if (n !== i) {
        const i3 = i * 3, n3 = n * 3;
        for (let j = 0; j < 3; j++) { d.p[n3 + j] = d.p[i3 + j]; d.c[n3 + j] = d.c[i3 + j]; }
        d.life[n] = d.life[i]; d.max[n] = d.max[i]; d.s0[n] = d.s0[i]; d.s1[n] = d.s1[i]; d.sq[n] = d.sq[i]; d.rot[n] = d.rot[i]; d.rv[n] = d.rv[i];
        d.a0[n] = d.a0[i]; d.fr[n] = d.fr[i]; d.ease[n] = d.ease[i]; d.fin[n] = d.fin[i]; d.hold[n] = d.hold[i];
      }
      const t = d.life[n] / d.max[n], n3 = n * 3;
      const e = 1 - Math.pow(1 - t, d.ease[n]);
      const s = d.s0[n] + (d.s1[n] - d.s0[n]) * e;
      const fi = d.fin[n], ho = Math.max(fi, d.hold[n]);
      const al = t < fi ? t / fi : t < ho ? 1 : 1 - (t - ho) / (1 - ho);
      P[n3] = d.p[n3]; P[n3 + 1] = d.p[n3 + 1]; P[n3 + 2] = d.p[n3 + 2];
      C[n3] = d.c[n3]; C[n3 + 1] = d.c[n3 + 1]; C[n3 + 2] = d.c[n3 + 2];
      S[n * 2] = s; S[n * 2 + 1] = s * d.sq[n]; R[n] = d.rot[n]; AL[n] = d.a0[n] * al; FR[n] = d.fr[n];
      n++;
    }
    this.count = n; this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (n) commit(this.attrs, n);
  }
}

// ---------------- 面向镜头的线段带（闪电 / 电弧 / 光束） ----------------
class BoltSystem {
  constructor(max) {
    this.max = max; this.count = 0;
    const F = (k) => new Float32Array(max * k);
    this.d = { a: F(3), b: F(3), c: F(3), w: F(1), life: F(1), max: F(1), a0: F(1), seed: F(1), flick: F(1), shrink: F(1) };
    const g = this.geo = quadGeometry();
    this.aA = instAttr(g, 'iA', max, 3); this.aB = instAttr(g, 'iB', max, 3); this.aCol = instAttr(g, 'iCol', max, 3);
    this.aW = instAttr(g, 'iW', max, 1); this.aAlpha = instAttr(g, 'iAlpha', max, 1);
    this.attrs = [this.aA, this.aB, this.aCol, this.aW, this.aAlpha];
    const mat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute vec3 iA; attribute vec3 iB; attribute vec3 iCol; attribute float iW; attribute float iAlpha;
        varying vec2 vQ; varying vec3 vCol; varying float vAlpha;
        void main() {
          vec4 a = modelViewMatrix * vec4(iA, 1.0), b = modelViewMatrix * vec4(iB, 1.0);
          vec2 d = b.xy - a.xy; float L = length(d);
          vec2 dir = L > 1e-5 ? d / L : vec2(0.0, 1.0);
          vec2 nrm = vec2(-dir.y, dir.x);
          vec4 p = mix(a, b, position.x * 0.5 + 0.5);
          p.xy += dir * position.x * iW * 0.3 + nrm * position.y * iW;
          gl_Position = projectionMatrix * p;
          vQ = position.xy; vCol = iCol; vAlpha = iAlpha * smoothstep(2.5, 7.0, -p.z);   // 贴近镜头时淡出
        }`,
      fragmentShader: `
        varying vec2 vQ; varying vec3 vCol; varying float vAlpha;
        void main() {
          float v = vQ.y;
          float glow = exp(-v * v * 4.5);
          float core = exp(-v * v * 70.0);
          vec3 c = vCol * glow * 0.6 + vec3(1.0) * core * 1.6 + vCol * core * 0.6;
          gl_FragColor = vec4(c, vAlpha);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 22; this.mesh.visible = false;
    scene.add(this.mesh); registerWarm(this.mesh);
  }
  clear() { this.count = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
  seg(ax, ay, az, bx, by, bz, w, color, life, alpha, seed, flick, shrink) {
    if (this.count >= this.max) return;
    const i = this.count++, d = this.d, i3 = i * 3;
    d.a[i3] = ax; d.a[i3 + 1] = ay; d.a[i3 + 2] = az; d.b[i3] = bx; d.b[i3 + 1] = by; d.b[i3 + 2] = bz;
    d.c[i3] = color[0]; d.c[i3 + 1] = color[1]; d.c[i3 + 2] = color[2];
    d.w[i] = w; d.life[i] = 0; d.max[i] = life; d.a0[i] = alpha; d.seed[i] = seed; d.flick[i] = flick; d.shrink[i] = shrink;
  }
  update(dt) {
    const d = this.d;
    const PA = this.aA.array, PB = this.aB.array, C = this.aCol.array, W = this.aW.array, AL = this.aAlpha.array;
    const fr = Math.floor(uTime.value * 30);
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      d.life[i] += dt;
      if (d.life[i] >= d.max[i]) continue;
      if (n !== i) {
        const i3 = i * 3, n3 = n * 3;
        for (let j = 0; j < 3; j++) { d.a[n3 + j] = d.a[i3 + j]; d.b[n3 + j] = d.b[i3 + j]; d.c[n3 + j] = d.c[i3 + j]; }
        d.w[n] = d.w[i]; d.life[n] = d.life[i]; d.max[n] = d.max[i]; d.a0[n] = d.a0[i]; d.seed[n] = d.seed[i]; d.flick[n] = d.flick[i]; d.shrink[n] = d.shrink[i];
      }
      const t = d.life[n] / d.max[n], n3 = n * 3;
      let f = 1;
      if (d.flick[n] > 0) { const h = Math.sin(d.seed[n] * 12.9898 + fr * 78.233) * 43758.5453; f = h - Math.floor(h) > 0.3 ? 1 : 1 - d.flick[n]; }
      for (let j = 0; j < 3; j++) { PA[n3 + j] = d.a[n3 + j]; PB[n3 + j] = d.b[n3 + j]; C[n3 + j] = d.c[n3 + j]; }
      W[n] = d.w[n] * (1 - t * d.shrink[n]);
      AL[n] = d.a0[n] * f * (t < 0.15 ? 1 : 1 - (t - 0.15) / 0.85);
      n++;
    }
    this.count = n; this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (n) commit(this.attrs, n);
  }
}

// =====================================================================
// InstancedMesh 池：碎石 / 地刺 / 炎剑
// =====================================================================
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v3 = new THREE.Vector3(), _s3 = new THREE.Vector3();
class MeshPool {
  constructor(geo, mat, max, kind, shadow = false) {
    this.max = max; this.count = 0; this.kind = kind;
    const F = (k) => new Float32Array(max * k);
    this.d = { p: F(3), v: F(3), r: F(3), rv: F(3), s: F(3), life: F(1), max: F(1), y0: F(1), st: F(1) };
    this.cb = new Array(max).fill(null);
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = shadow; this.mesh.visible = false;
    scene.add(this.mesh); registerWarm(this.mesh);
  }
  clear() { this.count = 0; this.mesh.count = 0; this.mesh.visible = false; this.cb.fill(null); }
  add(o) {
    if (this.count >= this.max) return -1;
    const i = this.count++, d = this.d, i3 = i * 3;
    d.p[i3] = o.x; d.p[i3 + 1] = o.y; d.p[i3 + 2] = o.z;
    d.v[i3] = o.vx || 0; d.v[i3 + 1] = o.vy || 0; d.v[i3 + 2] = o.vz || 0;
    d.r[i3] = o.rx || 0; d.r[i3 + 1] = o.ry || 0; d.r[i3 + 2] = o.rz || 0;
    d.rv[i3] = o.rvx || 0; d.rv[i3 + 1] = o.rvy || 0; d.rv[i3 + 2] = o.rvz || 0;
    d.s[i3] = o.sx; d.s[i3 + 1] = o.sy ?? o.sx; d.s[i3 + 2] = o.sz ?? o.sx;
    d.life[i] = 0; d.max[i] = o.life; d.y0[i] = o.y; d.st[i] = 0;
    this.cb[i] = o.cb || null;
    return i;
  }
  update(dt) {
    if (!this.count) return;
    const d = this.d;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      d.life[i] += dt;
      if (d.life[i] >= d.max[i]) { this.cb[i] = null; continue; }
      const i3 = i * 3;
      if (n !== i) {
        const n3 = n * 3;
        for (let j = 0; j < 3; j++) { d.p[n3 + j] = d.p[i3 + j]; d.v[n3 + j] = d.v[i3 + j]; d.r[n3 + j] = d.r[i3 + j]; d.rv[n3 + j] = d.rv[i3 + j]; d.s[n3 + j] = d.s[i3 + j]; }
        d.life[n] = d.life[i]; d.max[n] = d.max[i]; d.y0[n] = d.y0[i]; d.st[n] = d.st[i];
        this.cb[n] = this.cb[i]; this.cb[i] = null;
      }
      const n3 = n * 3, t = d.life[n] / d.max[n];
      let sk = 1, y = d.p[n3 + 1];
      if (this.kind === 'rock') {
        d.v[n3 + 1] -= 30 * dt;
        d.p[n3] += d.v[n3] * dt; d.p[n3 + 1] += d.v[n3 + 1] * dt; d.p[n3 + 2] += d.v[n3 + 2] * dt;
        if (d.p[n3 + 1] < d.s[n3 + 1] * 0.6) { d.p[n3 + 1] = d.s[n3 + 1] * 0.6; d.v[n3 + 1] *= -0.3; d.v[n3] *= 0.6; d.v[n3 + 2] *= 0.6; d.rv[n3] *= 0.7; d.rv[n3 + 2] *= 0.7; }
        for (let j = 0; j < 3; j++) d.r[n3 + j] += d.rv[n3 + j] * dt;
        y = d.p[n3 + 1];
        sk = Math.min(1, (d.max[n] - d.life[n]) / 0.3);
      } else if (this.kind === 'spike') {
        const h = d.s[n3 + 1];
        const rise = t < 0.12 ? t / 0.12 : t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
        y = d.y0[n] - h + h * (rise < 1 ? 1 - Math.pow(1 - rise, 3) : 1);
      } else if (this.kind === 'sword') {
        if (!d.st[n]) {
          d.p[n3 + 1] -= dt * 40;
          if (d.p[n3 + 1] <= -0.45) { d.p[n3 + 1] = -0.45; d.st[n] = 1; const cb = this.cb[n]; if (cb) { this.cb[n] = null; cb(d.p[n3], d.p[n3 + 2]); } }
        } else if (t > 0.8) d.p[n3 + 1] -= dt * 4;
        y = d.p[n3 + 1];
      }
      _v3.set(d.p[n3], y, d.p[n3 + 2]);
      _q.setFromEuler(_e.set(d.r[n3], d.r[n3 + 1], d.r[n3 + 2]));
      _s3.set(d.s[n3] * sk, d.s[n3 + 1] * sk, d.s[n3 + 2] * sk);
      this.mesh.setMatrixAt(n, _m4.compose(_v3, _q, _s3));
      n++;
    }
    this.count = n; this.mesh.count = n; this.mesh.visible = n > 0;
    if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, n * 16); }
  }
}

function initMeshPools() {
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  rocks = new MeshPool(rockGeo, new THREE.MeshStandardMaterial({ color: 0x4a4440, roughness: 0.9, flatShading: true }), 220, 'rock', true);
  const spikeGeo = new THREE.ConeGeometry(1, 1, 5); spikeGeo.translate(0, 0.5, 0);
  spikes = new MeshPool(spikeGeo, new THREE.MeshStandardMaterial({ color: 0x2a1a48, emissive: 0x8a48ff, emissiveIntensity: 1.7, roughness: 0.3, metalness: 0.2, flatShading: true }), 80, 'spike');
  // 炎剑：剑尖朝下（y=0 为剑尖），剑身 + 护手合并成一个几何体
  const blade = new THREE.BoxGeometry(0.18, 2.2, 0.05); blade.translate(0, 1.45, 0);
  const tip = new THREE.ConeGeometry(0.127, 0.35, 4); tip.rotateZ(Math.PI); tip.rotateY(Math.PI / 4); tip.translate(0, 0.175, 0);
  const guard = new THREE.BoxGeometry(0.62, 0.1, 0.12); guard.translate(0, 2.6, 0);
  const grip = new THREE.BoxGeometry(0.08, 0.5, 0.08); grip.translate(0, 2.9, 0);
  const merged = mergeSimple([blade, tip, guard, grip]);
  swords = new MeshPool(merged, new THREE.MeshStandardMaterial({ color: 0x2a0806, emissive: 0xff4a12, emissiveIntensity: 2.4, roughness: 0.35, metalness: 0.4 }), 24, 'sword');
}
// 简单合并（只保留 position / normal，全部转成非索引）
function mergeSimple(geos) {
  const pos = [], nor = [];
  for (let g of geos) {
    g = g.index ? g.toNonIndexed() : g;
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return m;
}

// =====================================================================
// 基础发射接口
// =====================================================================
/** 公告板贴片（见 ATLAS 帧号） */
export function flare(o) { flares.emit(o); }
/** 贴地贴片（加色：发光；dark：暗色焦痕 / 裂纹） */
export function decal(o, dark = false) { (dark ? decalsDark : decalsAdd).emit(o); }
/** 单条拉伸火花 */
export function streak(x, y, z, vx, vy, vz, life, w, color, o) { streaks.emit(x, y, z, vx, vy, vz, life, w, color, o); }

// 爆散火花（拉伸的光痕）
export function sparks(x, y, z, n = 12, color = [1, 0.7, 0.3], speed = 8, opts = {}) {
  const dir = opts.dirX || opts.dirZ;
  const c = [color[0] * 1.5, color[1] * 1.5, color[2] * 1.5];
  const g = opts.gravity ?? 14, sz = opts.size || 1, lf = opts.life || 1;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, b = rand(-1, 1);
    const s = speed * rand(0.35, 1.1);
    streaks.emit(x, y, z,
      Math.cos(a) * s * (dir ? 0.4 : 1) + (opts.dirX || 0) * s, b * s * 0.8 + (opts.up || 2), Math.sin(a) * s * (dir ? 0.4 : 0.8) + (opts.dirZ || 0) * s,
      rand(0.2, 0.55) * lf, rand(0.025, 0.055) * sz, c, { gravity: g, drag: 2, len: 0.045 });
  }
}
export function glowBurst(x, y, z, size = 2, color = [1, 0.8, 0.5], life = 0.25, alpha = 1) {
  flares.emit({ x, y, z, life, size: size * 0.7, size1: size * 1.05, color, alpha: alpha * 0.6, frame: A.GLOW, fin: 0.05, ease: 2 });
  if (size >= 2) flares.emit({ x, y, z, life: life * 0.6, size: size * 0.7, size1: size * 0.9, color: [color[0] * 1.2, color[1] * 1.2, color[2] * 1.2], alpha: alpha * 0.5, frame: A.STAR, fin: 0 });
}
export function smokePuff(x, y, z, n = 6, opts = {}) {
  for (let i = 0; i < n; i++) {
    const sh = (opts.shade ?? rand(0.25, 0.45)) * 0.8;
    smoke.emit({
      x: x + rand(-0.4, 0.4) * (opts.spread || 1), y: y + rand(0, 0.4), z: z + rand(-0.3, 0.3) * (opts.spread || 1),
      vx: rand(-1, 1) * (opts.speed || 1.5) + (opts.vx || 0), vy: rand(0.5, 2) * (opts.rise || 1), vz: rand(-0.6, 0.6) * (opts.speed || 1.5) * 0.6,
      life: rand(0.8, 1.6) * (opts.life || 1), size: rand(0.8, 1.4) * (opts.size || 1), size1: rand(2.2, 3.2) * (opts.size || 1),
      color: opts.color || [sh, sh * 0.95, sh * 0.92], alpha: (opts.alpha ?? 0.7) * 0.85, drag: 1.2,
    });
  }
}

// 闪光点光源（固定 6 盏，从不增删，避免着色器重编译）
export function flashLight(x, y, z, color = 0xffaa55, intensity = 30, dur = 0.25, dist = 12) {
  let l = lightPool.find((l) => l.intensity <= 0) || lightPool.reduce((a, b) => (a.userData.t > b.userData.t ? a : b));
  l.position.set(x, y, z); l.color.set(color); l.distance = dist;
  l.userData.t = 0; l.userData.dur = dur; l.userData.peak = intensity; l.intensity = intensity;
}

// =====================================================================
// 斩击弧光（自定义 shader：新月形、噪声侵蚀、白热芯线）
// =====================================================================
const slashVS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const arcVS = `
  uniform float r0, r1, a0, a1; varying vec2 vUv;
  void main() {
    vUv = uv;
    float a = mix(a0, a1, uv.x), r = mix(r0, r1, uv.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(cos(a) * r, sin(a) * r, 0.0, 1.0);
  }`;
const arcFS = `
  uniform float head, tail, fade, time, seed, sym, width, core, dissolve, glow, blood;
  uniform vec3 color; uniform sampler2D noise;
  varying vec2 vUv;
  void main() {
    float aaWidth = fwidth(vUv.y);
    float k;
    if (sym > 0.5) k = abs(vUv.x - 0.5) * 2.0;
    else { float d = head - vUv.x; if (d < 0.0 || d > tail) discard; k = d / tail; }
    float v = vUv.y, fresh = 1.0 - k;
    // 新月厚度：刀头尖、紧随其后最厚、向尾部收细
    float th = sym > 0.5 ? width * (1.0 - k * k) : width * (smoothstep(0.0, 0.1, k) * (1.0 - k) * 1.3 + 0.05);
    // 以弧宽为单位排布刃口、反光细丝和内缘碎片。窄弧也保留亚像素边缘。
    float span = clamp(th, .025, 1.);
    float r = (1. - v) / span;
    float aa = min(.13, aaWidth / span);
    float n = texture2D(noise, vec2(vUv.x*2.4 + seed - time*.59, v*.51 + seed*.37)).r;
    float grit = texture2D(noise, vec2(vUv.x*6.0 - time*1.6 + seed, v*1.3)).g;
    float silk = texture2D(noise, vec2(vUv.x*.83 + seed, v*3.1 - time*.18)).b;
    float edge = smoothstep(0.,.042+aa,r);
    float wear = k*.58 + dissolve;
    float du = (grit-.5)*.27 + (n-.5)*.36;
    float blade = 1. - smoothstep(.003,.032+aa,abs(r-.078-du*.04));
    float bevel = exp(-abs(r-.105)*10.);
    float endFade = fade*smoothstep(0.,.12,fresh);
    if (blood > .5) {
      float river = r + du*(.18+r) + .04*sin(vUv.x*57.+seed+r*14.-time*9.);
      float split = smoothstep(.34,.66,river);
      float mask = smoothstep(wear-.25,wear+.035,.33*n+.67*grit+.24-split*.19);
      float wet = edge * (1.-smoothstep(.56,.94,river)) * mask;
      float bead = smoothstep(.42,.8,river)*(1.-smoothstep(.85,1.14,river))*smoothstep(.56,.68,grit+.13*silk);
      float glint = (1.-smoothstep(.0,.021+aa,abs(river-.29)))*smoothstep(.19,.79,n+silk*.36);
      vec3 ink = mix(vec3(.071,.0005,.004),vec3(.98,.003,.019),clamp(.84-river+.22*silk,0.,1.));
      ink += vec3(1.32,.21,.084)*(blade*.73 + glint*.86 + bevel*.26);
      gl_FragColor = vec4(ink, max(wet,bead)*endFade);
    } else {
      float body = edge * (1.-smoothstep(.04,.81,r+du*r));
      float erosion = smoothstep(wear-.16,wear+.055,n*.52+grit*.48+.21);
      float line1 = 1.-smoothstep(.003,.015+aa*.7,abs(r-.23-du*.2));
      float line2 = 1.-smoothstep(.001,.012+aa*.7,abs(r-.48-du*.49));
      float threads = (line1*.74+line2*.54)*smoothstep(.24,.66,grit+silk*.24);
      vec3 c = color*glow*(body*(.33 + .49*silk) + bevel*.86 + threads);
      c += (vec3(1.68)+color*.77)*core*(blade+.31*bevel+.23*threads);
      gl_FragColor = vec4(c, endFade*erosion*(.22+.78*fresh));
    }
  }`;

function makePool(max, create) {
  const items = [];
  return {
    items,
    make() { const o = create(); items.push(o); return o; },
    get() {
      let o = items.find((it) => !it.busy);
      if (!o) {
        if (items.length < max) o = this.make();
        else { o = items.reduce((a, b) => (a.t0 < b.t0 ? a : b)); o.kill && o.kill(); }
      }
      o.busy = true; o.t0 = uTime.value; o.kill = null; o.gen = (o.gen || 0) + 1;
      return o;
    },
  };
}
let slashGeo = null;
const slashBase = { mat: null };
const slashPool = makePool(48, () => {
  if (!slashGeo) {
    const seg = 96, pos = [], uv = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      pos.push(t, 0, 0, t, 1, 0); uv.push(t, 0, t, 1);
      if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    slashGeo = new THREE.BufferGeometry();
    slashGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    slashGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    slashGeo.setIndex(idx);
    slashBase.mat = new THREE.ShaderMaterial({
      uniforms: {
        r0: { value: 0.8 }, r1: { value: 2.2 }, a0: { value: 1.6 }, a1: { value: -1.2 },
        head: { value: 0 }, tail: { value: 0.75 }, fade: { value: 1 }, time: uTime, seed: { value: 0 }, sym: { value: 0 }, blood: { value: 0 },
        width: { value: 1 }, core: { value: 1 }, dissolve: { value: 0 }, glow: { value: 1 },
        color: { value: new THREE.Color() }, noise: { value: null },
      },
      vertexShader: arcVS, fragmentShader: arcFS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
  }
  const mat = slashBase.mat.clone();
  mat.uniforms.time = uTime; mat.uniforms.noise.value = tex.noise;
  mat.forceSinglePass = true;
  const mesh = new THREE.Mesh(slashGeo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 20;
  const root = new THREE.Group(); root.add(mesh); root.visible = false;
  return { root, mesh, mat, busy: false, t0: 0 };
});

/**
 * 斩击弧
 * o: { x,y,z, yaw (3D 朝向；旧版用 facing), r0, r1, a0, a1 (弧度，0=前方，正值向上), rotX, rotY, rotZ, color, dur, sweep, tail, follow, ox, oy, oz, scale,
 *      width 厚度(0..1+), core 白芯亮度, glow 边缘亮度, crescent (对称新月，常驻显示), sparks (沿弧线甩出火花数) }
 */
export function slash(o) {
  const it = slashPool.get();
  const { root, mesh, mat } = it;
  const U = mat.uniforms;
  U.blood.value = o.blood ? 1 : 0;
  mat.blending = o.blood ? THREE.NormalBlending : THREE.AdditiveBlending;
  mesh.renderOrder = o.blood ? 19 : 20;
  U.r0.value = o.r0 ?? 0.8; U.r1.value = o.r1 ?? 2.2; U.a0.value = o.a0 ?? 1.6; U.a1.value = o.a1 ?? -1.2;
  U.color.value.set(o.color ?? 0xb070ff);
  U.tail.value = o.crescent ? 1 : o.tail ?? 0.75; U.sym.value = o.crescent ? 1 : 0;
  U.width.value = o.width ?? 0.8; U.core.value = o.core ?? 1; U.glow.value = o.glow ?? 1;
  U.seed.value = Math.random() * 10; U.dissolve.value = 0; U.fade.value = 1; U.head.value = o.crescent ? 1 : 0;
  mesh.rotation.set(o.rotX || 0, o.rotY || 0, o.rotZ || 0, 'YXZ');
  root.position.set(o.x, o.y, o.z);
  root.rotation.set(0, 0, 0); root.scale.set(1, 1, 1);
  if (o.yaw !== undefined) root.rotation.y = o.yaw; else root.scale.set(o.facing || 1, 1, 1);
  if (o.scale) root.scale.multiplyScalar(o.scale);
  root.visible = true;
  if (!root.parent) scene.add(root);
  const dur = o.dur ?? 0.28, sweep = o.sweep ?? 0.12, tail = U.tail.value;
  let t = 0, alive = true, sparked = 0;
  const nSp = o.sparks ?? 0;
  const spC = nSp ? rgb(o.color ?? 0xb070ff, 1.4) : null;
  const place = () => {
    if (!o.follow) return;
    if (o.yaw !== undefined) {
      const fx = Math.cos(o.yaw), fz = -Math.sin(o.yaw), ox = o.ox || 0, oz = o.oz || 0;
      root.position.set(o.follow.x + fx * ox - fz * oz, o.follow.y + (o.oy || 0), o.follow.z + fz * ox + fx * oz);
    } else root.position.set(o.follow.x + (o.ox || 0) * (o.facing || 1), o.follow.y + (o.oy || 0), o.follow.z + (o.oz || 0));
  };
  place();
  const gen = it.gen;
  it.kill = () => { alive = false; };
  return addEffect({
    update(dt) {
      t += dt;
      place();
      if (o.crescent) {
        const k = t / dur;
        U.fade.value = k < 0.75 ? 1 : Math.max(0, 1 - (k - 0.75) / 0.25);
        U.dissolve.value = k < 0.6 ? 0 : (k - 0.6) * 1.2;
      } else {
        U.head.value = t < sweep ? t / sweep : 1 + ((t - sweep) / Math.max(0.01, dur - sweep)) * tail;
        const f = t < sweep ? 1 : Math.max(0, 1 - (t - sweep) / (dur - sweep));
        U.fade.value = f; U.dissolve.value = (1 - f) * 0.55;
        // 沿刀头甩出的火花
        if (nSp && sparked < nSp) {
          const want = Math.ceil(nSp * Math.min(1, t / sweep));
          root.updateMatrixWorld(true);
          for (; sparked < want; sparked++) {
            const u = (sparked + rand(.12,.88)) / nSp, ang = U.a0.value + (U.a1.value - U.a0.value) * u, r = U.r1.value * rand(0.8, 1.0);
            _v3.set(Math.cos(ang) * r, Math.sin(ang) * r, 0).applyMatrix4(mesh.matrixWorld);
            // 弧线切到钢板时，把越过表面的火星压回地面。
            if (_v3.y < .04) {
              if (_v3.y < -.42) continue;
              _v3.y = .055;
            }
            const tang = Math.sign(U.a1.value - U.a0.value);
            _s3.set(-Math.sin(ang) * tang, Math.cos(ang) * tang, 0).transformDirection(mesh.matrixWorld);
            const sp = rand(4, 9);
            if (o.blood) {
              Blood.drop(_v3.x,_v3.y,_v3.z,_s3.x*sp*.58,_s3.y*sp*.6+rand(.3,2),_s3.z*sp*.58,rand(.025,.06),sparked%5===0);
              continue;
            }
            streaks.emit(_v3.x, _v3.y, _v3.z, _s3.x * sp + rand(-1, 1), _s3.y * sp + rand(0, 2), _s3.z * sp + rand(-1, 1), rand(0.15, 0.35), rand(0.02, 0.04), spC, { gravity: 10, len: 0.035 });
          }
        }
      }
      return alive && t < dur;
    },
    dispose() { if (it.gen === gen) { root.visible = false; it.busy = false; } },
  });
}

// =====================================================================
// 地面冲击波 / 爆光环 / 裂纹 / 焦痕
// =====================================================================
export function shockwave(x, z, { r0 = 0.5, r1 = 6, dur = 0.5, color = 0xffaa55, y = 0.05, alpha = 1, squash = 1 } = {}) {
  const c = rgb(color, 0.9);
  decalsAdd.emit({ x, z, y: Math.max(0.04, y), frame: A.SHOCK, size: (2 * r0) / 0.9, size1: (2 * r1) / 0.9, life: dur, color: c, alpha, ease: 3, squash });
  decalsAdd.emit({ x, z, y: Math.max(0.045, y + 0.005), frame: A.RING, size: (2 * r0) / 0.84, size1: (2 * r1 * 0.92) / 0.84, life: dur * 0.75, color: mixW(c, 0.3, 1.0), alpha: alpha * 0.55, ease: 2.5, squash });
  return null;
}

// 竖直的爆光环（面向相机）
export function burstRing(x, y, z, { r0 = 0.3, r1 = 3, dur = 0.3, color = 0xffffff } = {}) {
  const c = rgb(color, 1.2);
  flares.emit({ x, y, z, frame: A.RING, size: (2 * r0) / 0.84, size1: (2 * r1) / 0.84, life: dur, color: c, fin: 0, ease: 2.5 });
  flares.emit({ x, y, z, frame: A.GLOW, size: r1 * 0.6, size1: r1 * 0.9, life: dur * 0.6, color: rgb(color, 0.35), fin: 0, ease: 2 });
  return null;
}

/** 地裂：暗色裂纹 + 焦痕 + 冷却中的发光裂纹 */
export function groundCrack(x, z, { r = 2.5, color = 0xa060ff, dur = 1.6, glow = 1, rot } = {}) {
  const rr = rot ?? Math.random() * 6.283;
  decalsDark.emit({ x, z, frame: A.SCORCH, size: r * 2.3, life: dur * 1.3, color: [0.015, 0.012, 0.018], alpha: 0.55, ease: 1, fin: 0.03, hold: 0.55, rot: rr });
  decalsDark.emit({ x, z, y: 0.04, frame: A.CRACK, size: r * 2, life: dur * 1.3, color: [0.01, 0.008, 0.012], alpha: 0.9, ease: 1, fin: 0.02, hold: 0.6, rot: rr });
  decalsAdd.emit({ x, z, y: 0.055, frame: A.CRACK, size: r * 2, life: dur * 0.75, color: rgb(color, 1.6 * glow), alpha: 1, ease: 1, fin: 0, hold: 0.12, rot: rr });
}
/** 焦痕（暗色） */
export function scorch(x, z, r = 1.5, dur = 2.5, alpha = 0.6) {
  decalsDark.emit({ x, z, frame: A.SCORCH, size: r * 2, life: dur, color: [0.02, 0.014, 0.012], alpha, ease: 1, fin: 0.04, hold: 0.5 });
}

// 火星分为沿刀面飞出的两束和向外反弹的金属碎屑。群攻共用帧预算。
export function hitSpark(x,y,z,kx,kz,{crit,power,color,enemy,metal,blood,angle}) {
  const rank = ++hitsThisFrame;
  const hard = power > .69, quick = power < .33;
  const size = (.47 + power*.89) * (enemy ? .81 : 1);
  const edge = blood ? [1.65,.085,.026] : mixW(color,.09,1.6);
  const hot = crit ? [2.5,1.68,.53] : blood ? [2.35,.45,.21] : mixW(color,.56,1.95);
  const steel = [2.15,.86,.23];
  const n = rank > 9 ? 2 : Math.ceil((5+11*power)*(rank>3 ? .5 : 1));
  // 将切线投影到视平面，让侧拍时的闪光仍贴合刀锋方向。
  const co = Math.cos(angle), si = Math.sin(angle);
  const e = camera.matrixWorldInverse.elements;
  const rot = Math.atan2((kx*e[9]-kz*e[1])*co + si*e[5],(kx*e[8]-kz*e[0])*co + si*e[4]);
  for (let i=0; i<n; ++i) {
    const chip = metal && i%3===0;
    const a = angle + rand(-.44,.44) + (i%3===1 ? Math.PI : 0);
    const speed = rand(5,13) * (.79+.54*power);
    const across = Math.cos(a)*speed, back = speed*rand(-.61,.15);
    const vx = kx*back-kz*across, vz = kz*back+kx*across;
    const vy = chip ? rand(2.1,6.7) : Math.sin(a)*speed+1.25;
    streaks.emit(x,y,z,vx,vy,vz,chip ? rand(.29,.51) : rand(.125,.29),
      rand(.016,.034)*(.89+power*.56),chip ? steel : i%4===1 ? hot : edge,
      {drag:chip ? 1.9 : 3.4,gravity:chip ? 34 : 11,len:chip ? .024 : .054});
  }
  if (rank>9) return;
  const point = {x,y,z,fin:0,rot,ease:2};
  flares.emit({...point,frame:A.STAR,size:size*1.15,size1:size*1.82,life:.105,color:hot});
  if (rank>3) return;
  flares.emit({...point,frame:A.STREAK,size:1.96*size,size1:3.6*size,sy:.42,life:.135,color:hot});
  flares.emit({...point,frame:A.STREAK,size:1.22*size,size1:2.28*size,rot:rot+.077,
    sy:.34,life:.19,color:edge,vy:.62});
  if (quick) return;
  flares.emit({...point,frame:A.SHOCK,size:.31,size1:2.15*size,sy:.59,life:.175,color:edge,alpha:.57});
  if (hard || crit) {
    flares.emit({...point,frame:A.DIAMOND,size:.72*size,size1:.17,life:.163,color:hot});
    flares.emit({...point,frame:A.STREAK,rot:rot+1.35,size:1.57*size,size1:2.45*size,sy:.41,life:.107,color:hot});
    flares.emit({...point,frame:A.RAYS,size:1.1*size,size1:2.49*size,life:.146,color:edge,alpha:.68});
  }
  if (rank===1) {
    flashLight(x-kx*.29,y+.28,z-kz*.29,new THREE.Color(...color),power*9,.14,4.7);
    if (hard && y<2.45) {
      smokePuff(x,.11,z,5,{size:.65,rise:.76,shade:.4,life:.38});
      shockwave(x,z,{r0:.28,r1:1.94*size,color:new THREE.Color(...color),dur:.27,alpha:.57});
    }
  }
}

// =====================================================================
// 地面法阵（双层反向旋转 shader）
// =====================================================================
const runeFS = `
  uniform sampler2D map; uniform vec3 color; uniform float rotA, rotB, fade, flash, time;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0; float r = length(p);
    if (r > 1.0) discard;
    float ang = r > 0.62 ? rotA : rotB;
    float c = cos(ang), s = sin(ang);
    vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    float t = texture2D(map, q * 0.5 + 0.5).a;
    float pulse = 0.85 + 0.15 * sin(time * 5.0 - r * 10.0);
    vec3 col = color * (0.75 + flash * 0.8) * t * pulse + vec3(1.0) * pow(t, 3.0) * (0.15 + flash * 0.6);
    col += color * 0.05 * (1.0 - r) * (1.0 + flash);
    gl_FragColor = vec4(col, fade);
  }`;
let planeGeo = null;
const runeBase = { mat: null };
const runePool = makePool(14, () => {
  if (!planeGeo) { planeGeo = new THREE.PlaneGeometry(1, 1); planeGeo.rotateX(-Math.PI / 2); }
  if (!runeBase.mat) runeBase.mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex.magic }, color: { value: new THREE.Color() }, rotA: { value: 0 }, rotB: { value: 0 }, fade: { value: 0 }, flash: { value: 0 }, time: uTime },
    vertexShader: slashVS, fragmentShader: runeFS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const mat = runeBase.mat.clone(); mat.uniforms.time = uTime; mat.uniforms.map.value = tex.magic;
  const mesh = new THREE.Mesh(planeGeo, mat);
  mesh.renderOrder = 3; mesh.frustumCulled = false; mesh.visible = false;
  return { root: mesh, mesh, mat, busy: false, t0: 0 };
});

export function runeCircle(x, z, { r = 3, dur = 1, color = 0xa060ff, spin = 1.5, y = 0.06, follow = null, intensity = 1 } = {}) {
  const it = runePool.get();
  const { mesh, mat } = it, U = mat.uniforms;
  U.color.value.set(color).multiplyScalar(intensity);
  U.rotA.value = Math.random() * 6.28; U.rotB.value = Math.random() * 6.28;
  mesh.position.set(x, y, z); mesh.visible = true;
  if (!mesh.parent) scene.add(mesh);
  let t = 0, alive = true;
  const gen = it.gen;
  it.kill = () => { alive = false; };
  // 出现时：外圈一道冲击环
  decalsAdd.emit({ x, z, y: y + 0.01, frame: A.RING, size: r * 0.6, size1: r * 2.5, life: 0.35, color: rgb(color, 1.1), alpha: 0.8, ease: 3 });
  return addEffect({
    update(dt) {
      t += dt;
      U.rotA.value += spin * dt; U.rotB.value -= spin * 1.6 * dt;
      if (follow) mesh.position.set(follow.x, y, follow.z);
      const k = t / dur;
      U.fade.value = k < 0.12 ? k / 0.12 : k > 0.75 ? (1 - k) / 0.25 : 1;
      U.flash.value = Math.max(0, 1 - t / 0.3);
      const e = k < 0.15 ? k / 0.15 : 1;
      const s = 2 * r * (0.55 + 0.45 * (1 - Math.pow(1 - e, 3)) + (e < 1 ? Math.sin(e * Math.PI) * 0.06 : 0));
      mesh.scale.set(s, 1, s);
      return alive && t < dur;
    },
    dispose() { if (it.gen === gen) { mesh.visible = false; it.busy = false; } },
  });
}

// =====================================================================
// 领主和机兵共用预警。细线和刻度用屏幕导数抗锯齿，实线始终是判定边界。
const warningInk = `
  uniform float progress; uniform vec3 color; uniform float alpha; uniform float time;
  varying vec2 vUv;
  float stripe(float d,float w){
    float aa = max(.0001, fwidth(d)*.7);
    return 1.-smoothstep(w-aa,w+aa,abs(d));
  }
  vec4 warning(float fill,float border,float ticks,float scan){
    float k = .115 + .13*fill + .13*progress*progress + .08*smoothstep(.83,1.,progress);
    vec3 ink = color*(k + ticks*.53 + border*.97 + scan*.81)
             + vec3(.22,.16,.10)*(border*.62 + scan*smoothstep(.45,1.,progress));
    return vec4(ink, alpha);
  }
  vec4 radial(vec2 p,float d,float start,float sides){
    float angle = atan(p.y,p.x)/6.2831853;
    float teeth = stripe(fract(angle*32.+.5)-.5,.065)*smoothstep(.85,.92,d);
    float marks = stripe(fract(angle*8.+.5)-.5,.045)*smoothstep(.73,.78,d);
    float edge = max(sides, stripe(1.-d,.027));
    float inner = stripe(d-.836,.009)*step(.22,fract(angle*8.-time*.42));
    float cursor = (1.-progress)*(1.-start) + start;
    float sweep = stripe(d-cursor,.016) + .38*exp(-14.*abs(d-cursor));
    return warning(step(cursor,d), edge, max(teeth,marks)+inner, sweep);
  }`;
const warnFS = warningInk + `
  uniform float shape; uniform float aspect;
  void main(){
    vec2 p = vUv * 2.0 - 1.0;
    if(shape < .5){
      float d = length(p);
      if(d>1.) discard;
      gl_FragColor = radial(p,d,0.,0.);
    } else {
      float lane = abs(p.y), x = vUv.x*aspect;
      float edge = min(1.-lane, (1.-abs(p.x))*aspect);
      float sides = stripe(edge,.044);
      float teeth = stripe(fract(x*5.)-.5,.085)*smoothstep(.73,.87,lane);
      float chevron = stripe(fract(x*1.2+.37*lane-time*.65)-.5,.043)*(1.-smoothstep(.42,.52,lane));
      float cursor = (vUv.x-progress)*aspect;
      float scan = stripe(cursor,.018) + .28*exp(-10.*abs(cursor));
      gl_FragColor = warning(step(cursor,0.),sides,teeth+chevron,scan);
    }
  }`;

export function telegraph({ x, z, shape = 'circle', r = 3, w = 6, d = 2, rot = 0, dur = 1, color = 0xff2a1a, hold = 0.15 }) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { progress: { value: 0 }, shape: { value: shape === 'circle' ? 0 : 1 }, aspect: { value: w/d }, color: { value: new THREE.Color(color) }, alpha: { value: 1 }, time: { value: 0 } },
    vertexShader: slashVS, fragmentShader: warnFS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const geo = shape === 'circle' ? new THREE.PlaneGeometry(2 * r, 2 * r) : new THREE.PlaneGeometry(w, d);
  if (shape !== 'circle') geo.translate(w / 2, 0, 0);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2; m.rotation.z = rot;
  m.position.set(x, 0.04, z); m.renderOrder = 2;
  scene.add(m);
  let t = 0, alive = true;
  const e = addEffect({
    mesh: m,
    update(dt) {
      t += dt; mat.uniforms.time.value = t;
      mat.uniforms.progress.value = Math.min(1, t / dur);
      if (t > dur) mat.uniforms.alpha.value = Math.max(0, 1 - (t - dur) / hold);
      return alive && t < dur + hold;
    },
    cancel() { alive = false; m.visible = false; },
    dispose() { scene.remove(m); geo.dispose(); mat.dispose(); },
  });
  return e;
}

// =====================================================================
// 闪电（中点位移 + 分叉）/ 电弧 / 直线光束
// =====================================================================
let boltSeed = 1;
function boltPath(ax, ay, az, bx, by, bz, depth, disp) {
  let pts = [ax, ay, az, bx, by, bz];
  for (let l = 0; l < depth; l++) {
    const np = [];
    for (let i = 0; i < pts.length - 3; i += 3) {
      const x0 = pts[i], y0 = pts[i + 1], z0 = pts[i + 2], x1 = pts[i + 3], y1 = pts[i + 4], z1 = pts[i + 5];
      np.push(x0, y0, z0, (x0 + x1) / 2 + rand(-disp, disp), (y0 + y1) / 2 + rand(-disp, disp) * 0.5, (z0 + z1) / 2 + rand(-disp, disp));
    }
    np.push(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]);
    pts = np; disp *= 0.55;
  }
  return pts;
}
function emitPath(pts, w, color, life, alpha, flick, taper = 0, shrink = 0.5) {
  const seed = boltSeed++, n = pts.length / 3 - 1;
  for (let i = 0; i < n; i++) {
    const j = i * 3;
    bolts.seg(pts[j], pts[j + 1], pts[j + 2], pts[j + 3], pts[j + 4], pts[j + 5], w * (1 - taper * (i / n)), color, life, alpha, seed, flick, shrink);
  }
}
/** 通用闪电：a → b，含分叉 */
export function bolt(ax, ay, az, bx, by, bz, { width = 0.5, color = 0xb8a0ff, dur = 0.35, depth = 5, disp, branches = 3, flick = 0.65 } = {}) {
  const c = rgb(color, 1.3);
  const len = Math.hypot(bx - ax, by - ay, bz - az);
  const main = boltPath(ax, ay, az, bx, by, bz, depth, disp ?? len * 0.11);
  emitPath(main, width, c, dur, 1, flick, 0.2, 0.4);
  const n = main.length / 3;
  for (let b = 0; b < branches; b++) {
    const i = Math.floor(rand(0.15, 0.7) * n) * 3;
    const px = main[i], py = main[i + 1], pz = main[i + 2];
    const bl = len * rand(0.15, 0.32);
    const dx = (bx - ax) / len + rand(-1, 1), dy = (by - ay) / len + rand(-0.3, 0.3), dz = (bz - az) / len + rand(-1, 1);
    const dl = Math.hypot(dx, dy, dz) || 1;
    const br = boltPath(px, py, pz, px + (dx / dl) * bl, py + (dy / dl) * bl, pz + (dz / dl) * bl, 3, bl * 0.18);
    emitPath(br, width * 0.5, c, dur * rand(0.6, 0.95), 0.75, flick, 0.8, 0.4);
  }
}

export function lightning(x, z, { top = 14, width = 0.5, color = 0xb8a0ff, dur = 0.35, segs = 14, x0, branches = 3, impact = true } = {}) {
  const sx = x0 ?? x + rand(-2, 2), sz = z + rand(-1.5, 1.5);
  bolt(sx, top, sz, x, 0.05, z, { width: width * 1.3, color, dur, branches, depth: 5 });
  if (impact) {
    const c = rgb(color, 1);
    flares.emit({ x, y: 0.3, z, frame: A.STAR, size: 2 * width + 1, size1: 3 * width + 1.6, life: 0.14, color: mixW(c, 0.4, 1.5), fin: 0, ease: 2 });
    flares.emit({ x, y: 0.4, z, frame: A.GLOW, size: 2, size1: 3, life: 0.25, color: [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8], alpha: 0.5, fin: 0 });
    flares.emit({ x: sx, y: top, z: sz, frame: A.GLOW, size: 4, size1: 6, life: 0.25, color: [c[0] * 0.4, c[1] * 0.4, c[2] * 0.4], fin: 0 });
    decalsAdd.emit({ x, z, frame: A.CRACK, size: 2.6, life: 0.8, color: rgb(color, 1.5), ease: 1, fin: 0, hold: 0.1 });
    scorch(x, z, 1.3, 2.2, 0.6);
    // 贴地乱窜的小电弧
    for (let i = 0; i < 3; i++) {
      const a = rand(0, 6.283), r = rand(0.8, 1.8);
      const p = boltPath(x, 0.1, z, x + Math.cos(a) * r, 0.05, z + Math.sin(a) * r, 3, 0.25);
      emitPath(p, width * 0.35, rgb(color, 1.3), dur * 0.7, 0.8, 0.6, 0.6);
    }
  }
  return null;
}

// 两点之间的电弧（任意方向）：齿轮小机兵放电、Boss 排气管电火花
export function arc(x0, y0, z0, x1, y1, z1, { color = 0x80c8ff, width = 0.06, dur = 0.15, segs = 8, jitter = 0.25 } = {}) {
  const depth = segs >= 12 ? 4 : 3;
  const p = boltPath(x0, y0, z0, x1, y1, z1, depth, jitter * 1.3);
  emitPath(p, width * 4, rgb(color, 1.3), dur, 1, 0.6, 0.3, 0.3);
  return null;
}

/** 直线光束（剑气、刺击）：camera-facing，宽度随时间收细 */
export function beam(ax, ay, az, bx, by, bz, { width = 0.6, color = 0xc090ff, dur = 0.3, alpha = 1 } = {}) {
  bolts.seg(ax, ay, az, bx, by, bz, width, rgb(color, 1.2), dur, alpha, boltSeed++, 0, 0.9);
}

// =====================================================================
// 光柱（流动噪声 + 菲涅尔边缘 + 白热内芯）
// =====================================================================
const pillarVS = `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv; vN = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const pillarFS = `
  uniform vec3 color; uniform float fade, time, core, seed; uniform sampler2D noise;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    float n1 = texture2D(noise, vec2(vUv.x * 3.0 + seed, vUv.y * 1.2 - time * 2.2)).r;
    float n2 = texture2D(noise, vec2(vUv.x * 7.0 - seed, vUv.y * 2.5 - time * 4.0)).g;
    float vert = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
    float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
    float streak = smoothstep(0.42, 0.8, n1 * 0.55 + n2 * 0.45);
    float a = vert * fade * (core > 0.5 ? (0.4 + 0.4 * streak) : (0.06 + fres * fres * 0.45 + streak * 0.35));
    vec3 c = core > 0.5 ? (vec3(1.0) + color * 0.8) : color * (0.6 + streak + fres * 0.6);
    gl_FragColor = vec4(c, a);
  }`;
let cylGeo = null;
const pillarBase = { mat: null };
const pillarPool = makePool(10, () => {
  if (!cylGeo) { cylGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true); cylGeo.translate(0, 0.5, 0); }
  if (!pillarBase.mat) pillarBase.mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color() }, fade: { value: 0 }, time: uTime, core: { value: 0 }, seed: { value: 0 }, noise: { value: null } },
    vertexShader: pillarVS, fragmentShader: pillarFS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mk = (core) => { const m = pillarBase.mat.clone(); m.uniforms.time = uTime; m.uniforms.noise.value = tex.noise; m.uniforms.core.value = core; return m; };
  const outer = new THREE.Mesh(cylGeo, mk(0)), inner = new THREE.Mesh(cylGeo, mk(1));
  outer.renderOrder = 19; inner.renderOrder = 19; outer.frustumCulled = inner.frustumCulled = false;
  const root = new THREE.Group(); root.add(outer, inner); root.visible = false;
  return { root, outer, inner, busy: false, t0: 0 };
});

export function pillar(x, z, { r = 1.2, h = 12, color = 0xb070ff, dur = 0.6, y = 0, base = true } = {}) {
  const it = pillarPool.get();
  const { root, outer, inner } = it;
  const Uo = outer.material.uniforms, Ui = inner.material.uniforms;
  Uo.color.value.set(color); Ui.color.value.set(color);
  Uo.seed.value = Math.random() * 5; Ui.seed.value = Math.random() * 5;
  root.position.set(x, y, z); root.visible = true;
  if (!root.parent) scene.add(root);
  if (base) {
    const c = rgb(color, 1);
    flares.emit({ x, y: y + 0.4, z, frame: A.STAR, size: r * 2, size1: r * 3, life: 0.2, color: mixW(c, 0.4, 1.4), alpha: 0.8, fin: 0, ease: 2 });
    decalsAdd.emit({ x, z, frame: A.SHOCK, size: r * 1.5, size1: r * 5, life: 0.45, color: rgb(color, 1.1), ease: 3 });
    decalsAdd.emit({ x, z, frame: A.GLOW, size: r * 3, life: dur, color: rgb(color, 0.5), alpha: 0.35, ease: 1, fin: 0.1, hold: 0.4 });
    for (let i = 0; i < 16; i++) {
      const a = rand(0, 6.283), rr = rand(0, r);
      streaks.emit(x + Math.cos(a) * rr, y + rand(0, 1), z + Math.sin(a) * rr, 0, rand(8, 18), 0, rand(0.3, 0.6), rand(0.03, 0.06), mixW(c, 0.3, 2), { gravity: 0, drag: 1.5, len: 0.05 });
    }
  }
  let t = 0, alive = true;
  const gen = it.gen;
  it.kill = () => { alive = false; };
  return addEffect({
    update(dt) {
      t += dt; const k = t / dur;
      const ex = k < 0.12 ? 0.4 + 0.6 * (k / 0.12) : 1 - (k - 0.12) * 0.6;
      outer.scale.set(r * ex, h, r * ex);
      inner.scale.set(r * 0.32 * ex, h * 0.95, r * 0.32 * ex);
      root.rotation.y += dt * 3;
      const f = k < 0.08 ? k / 0.08 : 1 - (k - 0.08) / 0.92;
      Uo.fade.value = f; Ui.fade.value = f * f;
      return alive && t < dur;
    },
    dispose() { if (it.gen === gen) { root.visible = false; it.busy = false; } },
  });
}

// 通用：临时网格，按自定义函数更新
export function temp(mesh, dur, fn) {
  scene.add(mesh);
  let t = 0;
  return addEffect({
    update(dt) { t += dt; fn && fn(t / dur, dt, t); return t < dur; },
    dispose() {
      scene.remove(mesh);
      mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    },
  });
}

// =====================================================================
// 碎石 / 地刺 / 炎剑 / 火焰
// =====================================================================
export function debris(x, z, n = 8, { spread = 1, up = 1, size = 1, y = 0.2, speed = 1 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.283), sp = rand(1, 5) * speed, s = rand(0.07, 0.2) * size;
    rocks.add({ x: x + rand(-1, 1) * spread, y, z: z + rand(-1, 1) * spread, vx: Math.cos(a) * sp, vy: rand(5, 11) * up, vz: Math.sin(a) * sp,
      rx: rand(0, 6), ry: rand(0, 6), rz: rand(0, 6), rvx: rand(-10, 10), rvy: rand(-8, 8), rvz: rand(-10, 10), sx: s, sy: s * rand(0.6, 1.1), sz: s * rand(0.7, 1.2), life: rand(1.0, 1.5) });
  }
}
/** 晶刺：在 (x,z) 半径 r 内随机长出 n 根 */
export function crystalSpikes(x, z, n = 6, { r = 0.9, h = 1.8, dur = 0.65 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.283), rr = rand(0, r), hh = h * rand(0.6, 1.3), w = rand(0.14, 0.28) * (hh / h);
    spikes.add({ x: x + Math.cos(a) * rr, y: 0, z: z + Math.sin(a) * rr, rx: rand(-0.4, 0.4), ry: rand(0, 6), rz: rand(-0.4, 0.4), sx: w, sy: hh, sz: w, life: dur * rand(0.9, 1.1) });
  }
}
/** 炎剑从天而降，插地时回调 onLand(x, z) */
export function fireSwordDrop(x, z, onLand, { y = 6, life = 1.0 } = {}) {
  swords.add({ x, y, z, rx: rand(-0.12, 0.12), ry: rand(0, 6.283), rz: rand(-0.15, 0.15), sx: 1, life, cb: onLand });
}
/** 火焰贴片（带火焰色带）：一团火舌 */
export function fireBillow(x, y, z, { n = 1, size = 1, life = 0.6, vx = 0, vy = 2, vz = 0, spread = 0.3, alpha = 0.85 } = {}) {
  for (let i = 0; i < n; i++) {
    flares.emit({ x: x + rand(-spread, spread), y: y + rand(-spread, spread) * 0.5, z: z + rand(-spread, spread), vx: vx + rand(-0.5, 0.5), vy: vy + rand(0, 1.5), vz: vz + rand(-0.5, 0.5),
      frame: A.FLAME + ((Math.random() * 4) | 0), size: size * rand(0.5, 0.8), size1: size * rand(1.2, 1.8), life: life * rand(0.75, 1.15), ramp: true, alpha, rot: rand(-0.4, 0.4), spin: rand(-1, 1), drag: 1.5, gravity: -2, fin: 0.12, ease: 2 });
  }
}

// 爆炸组合：星芒 + 火球/奥术球 + 火花 + 碎石 + 烟 + 冲击环 + 焦痕
export function explosion(x, y, z, scale = 1, color = [1, 0.55, 0.2]) {
  const fire = color[0] >= color[2];
  const s = scale;
  flares.emit({ x, y, z, frame: A.STAR, size: 2.6 * s, size1: 4 * s, life: 0.15, color: fire ? [1.6, 1.3, 0.9] : mixW(color, 0.35, 1.5), fin: 0, ease: 2 });
  flares.emit({ x, y, z, frame: A.GLOW, size: 2.4 * s, size1: 3.8 * s, life: 0.25, color: fire ? [0.9, 0.45, 0.15] : [color[0] * 0.8, color[1] * 0.8, color[2] * 0.8], alpha: 0.6, fin: 0, ease: 2 });
  flares.emit({ x, y, z, frame: A.RAYS, size: 2.4 * s, size1: 5 * s, life: 0.18, color: fire ? [1.2, 0.8, 0.35] : mixW(color, 0.25, 1.2), alpha: 0.6, fin: 0, ease: 2 });
  const nb = Math.round(10 * s);
  for (let i = 0; i < nb; i++) {
    const a = rand(0, 6.283), sp = rand(1.5, 4) * s;
    if (fire) flares.emit({ x: x + rand(-0.4, 0.4) * s, y: y + rand(-0.2, 0.6) * s, z: z + rand(-0.4, 0.4) * s, vx: Math.cos(a) * sp, vy: rand(1, 4) * s, vz: Math.sin(a) * sp,
      frame: A.FLAME + (i % 4), size: rand(0.9, 1.4) * s, size1: rand(2, 2.8) * s, life: rand(0.4, 0.7), ramp: true, alpha: 0.7, rot: rand(-0.6, 0.6), spin: rand(-1.5, 1.5), drag: 3, gravity: -2, fin: 0.05, ease: 2 });
    else flares.emit({ x: x + rand(-0.4, 0.4) * s, y: y + rand(-0.2, 0.6) * s, z: z + rand(-0.4, 0.4) * s, vx: Math.cos(a) * sp, vy: rand(1, 4) * s, vz: Math.sin(a) * sp,
      frame: A.SMOKE, size: rand(0.7, 1.1) * s, size1: rand(1.8, 2.6) * s, life: rand(0.3, 0.55), color: [color[0] * 0.9, color[1] * 0.9, color[2] * 0.9], alpha: 0.5, rot: rand(0, 6), spin: rand(-2, 2), drag: 3, fin: 0.05, ease: 2 });
  }
  sparks(x, y, z, Math.round(26 * s), fire ? [1, 0.6, 0.25] : color, 12 * s, { up: 5 });
  smokePuff(x, y + 0.5, z, Math.round(8 * s), { size: s, speed: 2.5 * s, shade: 0.16 });
  if (y < 3) {
    shockwave(x, z, { r1: 4.5 * s, dur: 0.45, color: fire ? 0xff8a40 : new THREE.Color().setRGB(color[0], color[1], color[2]).getHex() });
    scorch(x, z, 1.6 * s, 3, 0.65);
    debris(x, z, Math.round(5 * s), { spread: 0.6 * s, size: Math.min(1.5, s) });
  }
  flashLight(x, y + 1, z, fire ? 0xff8a3a : 0xa070ff, 32 * s, 0.4, 12 * s);
}

// =====================================================================
// 屏幕压暗（觉醒演出）：全屏三角，渲染在场景之后、特效之前
// =====================================================================
function makeTint() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0x04030a) }, alpha: { value: 0 } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float alpha; void main(){ gl_FragColor = vec4(color, alpha); }',
    transparent: true, depthTest: false, depthWrite: false,
  }));
  m.frustumCulled = false; m.renderOrder = 1; m.visible = false;
  scene.add(m); registerWarm(m);
  return m;
}
let tintFx = null;
/** 压暗整个场景（特效不受影响）：alpha 峰值，dur 总时长，fin / fout 淡入淡出秒数 */
export function screenTint({ alpha = 0.55, dur = 1.5, fin = 0.25, fout = 0.4, color = 0x04030a } = {}) {
  const U = tint.material.uniforms;
  U.color.value.set(color);
  if (tintFx) tintFx.done = true;
  let t = 0;
  const me = { done: false };
  tintFx = me;
  tint.visible = true;
  return addEffect({
    update(dt) {
      if (me.done) return false;
      t += dt;
      U.alpha.value = alpha * (t < fin ? t / fin : t > dur - fout ? Math.max(0, (dur - t) / fout) : 1);
      return t < dur;
    },
    dispose() { if (tintFx === me) { tint.visible = false; U.alpha.value = 0; tintFx = null; } },
  });
}

/** 能量汇聚：dur 秒内持续从半径 r 的球面向中心吸入光痕 */
export function energyGather(follow, { r = 3, dur = 1, rate = 60, color = 0xb070ff, y = 1 } = {}) {
  const c = rgb(color, 1.8);
  let t = 0, acc = 0;
  return addEffect({
    update(dt) {
      t += dt; acc += dt * rate;
      const cx = follow.x, cy = (follow.y || 0) + y, cz = follow.z;
      while (acc >= 1) {
        acc--;
        const a = rand(0, 6.283), b = rand(-0.6, 1), rr = r * rand(0.7, 1.1), life = rand(0.25, 0.45);
        const px = cx + Math.cos(a) * rr * Math.cos(b), py = cy + Math.sin(b) * rr, pz = cz + Math.sin(a) * rr * Math.cos(b);
        streaks.emit(px, py, pz, (cx - px) / life, (cy - py) / life, (cz - pz) / life, life, rand(0.03, 0.06), c, { gravity: 0, drag: 0, len: 0.06 });
      }
      return t < dur;
    },
  });
}

// =====================================================================
// Boss 追加特效（牛头械王 / 齿轮小机兵）
// =====================================================================
const sectorFS = warningInk + `
  uniform float arc; uniform float r0;
  void main(){
    vec2 p = vUv * 2. - 1.;
    float d = length(p);
    float a = abs(atan(p.y, p.x));
    if (d > 1. || d < r0 || a > arc) discard;
    float edge = max(stripe((arc-a)*d,.012),stripe(d-r0,.009));
    gl_FragColor = radial(p,d,r0,edge);
  }`;
export function sectorTelegraph({ x, z, yaw = 0, r = 6, arc = 0.8, r0 = 0, dur = 1, color = 0xff2a1a, hold = 0.15 }) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { progress: { value: 0 }, arc: { value: arc }, r0: { value: r0 / r }, color: { value: new THREE.Color(color) }, alpha: { value: 1 }, time: { value: 0 } },
    vertexShader: slashVS, fragmentShader: sectorFS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const geo = new THREE.PlaneGeometry(2 * r, 2 * r);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2; m.rotation.z = yaw;
  m.position.set(x, 0.045, z); m.renderOrder = 2;
  scene.add(m);
  let t = 0, alive = true;
  return addEffect({
    mesh: m,
    update(dt) {
      t += dt; mat.uniforms.time.value = t;
      mat.uniforms.progress.value = Math.min(1, t / dur);
      if (t > dur) mat.uniforms.alpha.value = Math.max(0, 1 - (t - dur) / hold);
      return alive && t < dur + hold;
    },
    cancel() { alive = false; m.visible = false; },
    dispose() { scene.remove(m); geo.dispose(); mat.dispose(); },
  });
}

// 火焰喷流：每帧调用一次，从 (x,y,z) 沿方向 (dx,dy,dz)（单位向量）喷出火焰
// o: { len 射程, spread 张角（弧度）, n 每次火舌数, size, smoke 0..1 烟雾概率 }
const EMBER = [2.4, 1.3, 0.4];
export function flameJet(x, y, z, dx, dy, dz, o = {}) {
  const len = o.len ?? 9, spread = o.spread ?? 0.3, n = o.n ?? 6, size = o.size ?? 1;
  const life = 0.55;
  const sp = len / life;
  let ux = -dz, uy = 0, uz = dx; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  for (let i = 0; i < n; i++) {
    const a = rand(-spread, spread), b = rand(-spread, spread) * 0.6;
    const s = sp * rand(0.7, 1.05);
    const ex = dx + ux * a + vx * b, ey = dy + uy * a + vy * b, ez = dz + uz * a + vz * b;
    flares.emit({
      x: x + rand(-0.1, 0.1), y: y + rand(-0.1, 0.1), z: z + rand(-0.1, 0.1),
      vx: ex * s, vy: ey * s + rand(0, 1.2), vz: ez * s,
      frame: A.FLAME + ((Math.random() * 4) | 0), life: life * rand(0.8, 1.1), size: rand(0.35, 0.55) * size, size1: rand(2.2, 3.2) * size,
      ramp: true, alpha: (o.alpha ?? 0.55) * 1.35, rot: rand(0, 6.283), spin: rand(-3, 3), drag: 1.2, gravity: -3, fin: 0.05, ease: 1.6,
    });
  }
  // 喷口白热光
  flares.emit({ x, y, z, frame: A.GLOW, size: 1.2 * size, size1: 1.5 * size, life: 0.06, color: [1.2, 0.6, 0.2], alpha: 0.6, fin: 0 });
  if (Math.random() < 0.7) {
    const k = rand(0.2, 0.9) * len, s2 = rand(2, 5);
    streaks.emit(x + dx * k, y + dy * k, z + dz * k, dx * s2 + rand(-2, 2), rand(2, 5), dz * s2 + rand(-2, 2), rand(0.4, 0.8), rand(0.025, 0.045), EMBER, { gravity: -1, drag: 1, len: 0.05 });
  }
  if (Math.random() < (o.smoke ?? 0.35)) {
    const k = rand(0.6, 1) * len;
    smoke.emit({ x: x + dx * k, y: y + dy * k + 0.8, z: z + dz * k, vx: rand(-0.5, 0.5), vy: rand(1.5, 3), vz: rand(-0.5, 0.5), life: rand(1, 1.6), size: 1.4 * size, size1: 4 * size, color: [0.12, 0.1, 0.1], alpha: 0.5, drag: 0.8 });
  }
}

// 破盾时蜂巢解体。碎片共用一次绘制，沿椭球法线飞散并在重力作用下坠落。
export function shieldShards(x, y, z) {
  const geo = new THREE.CircleGeometry(0.37, 6);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffc84c, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const pieces = new THREE.InstancedMesh(geo, mat, 52);
  pieces.frustumCulled = false;
  pieces.position.set(x, y, z);
  const sample = new THREE.Object3D();
  const cells = Array.from({ length: pieces.count }, (_, i) => {
    const a = i * 2.39996, h = rand(-0.53, 0.96), r = Math.sqrt(1-h*h);
    return { dx: r*Math.cos(a), dz: r*Math.sin(a), h, a, speed: rand(3,9), spin: rand(-9,9) };
  });
  scene.add(pieces);
  let t = 0;
  return addEffect({
    update(dt) {
      t += dt;
      cells.forEach(({dx,dz,h,a,speed,spin}, i) => {
        const r = 3.6 + speed*t;
        sample.position.set(dx*r,h*(r+.4) + t*(3-10*t),dz*r);
        sample.rotation.set(spin*t-h,Math.PI/2-a,spin*t,'YXZ');
        sample.scale.setScalar(Math.max(0, 1-t*t));
        sample.updateMatrix(); pieces.setMatrixAt(i,sample.matrix);
      });
      pieces.instanceMatrix.needsUpdate = true;
      mat.opacity = Math.max(0,.76*(1-t));
      return t < 1;
    },
    dispose() { scene.remove(pieces); pieces.dispose(); geo.dispose(); mat.dispose(); },
  });
}
