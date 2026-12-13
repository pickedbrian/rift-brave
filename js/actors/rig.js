// 简易骨骼：每个关节是一个 Group，姿势 = 关节旋转表，按指数平滑过渡
import * as THREE from 'three';

export class Rig {
  constructor() {
    this.joints = {};
    this.target = {};
    this.speed = 18;
  }
  // 从已有节点树（如 GLB）构建：名为 `<prefix>__<joint>` 的非网格节点即关节。
  // 跳过插槽 S_*、网格 mN、辅助组 pd*，以及 exclude 中的非关节组（model/sword/barrels 由角色代码自行驱动）。
  // 关节初始旋转若非单位四元数，存入 userData.baseQuat，update 时与姿势旋转复合。
  static fromObject(root, prefix, { exclude = Rig.NON_JOINTS } = {}) {
    const rig = new Rig();
    const re = new RegExp('^' + prefix + '__([A-Za-z][A-Za-z0-9]*)$');
    root.traverse((o) => {
      const m = re.exec(o.name);
      if (!m || o.isMesh || o.isSkinnedMesh) return;
      const jn = m[1];
      if (/^(S_|m\d+$|pd)/.test(jn) || exclude.includes(jn)) return;
      if (rig.joints[jn]) { console.warn(`Rig.fromObject: duplicate joint "${jn}"`); return; }
      o.userData.base = o.position.clone();
      const q = o.quaternion;
      if (Math.abs(q.x) + Math.abs(q.y) + Math.abs(q.z) > 1e-6) {
        o.userData.baseQuat = q.clone();
        rig.hasBase = true;
      }
      o.rotation.set(0, 0, 0);
      rig.joints[jn] = o;
    });
    if (rig.hasBase) rig._applyBase();
    return rig;
  }
  // 有初始旋转的关节：rotation 保存姿势值，quaternion = baseQuat * pose。
  // 直接写四元数分量，避免触发 onChange 把复合结果回写到 rotation。
  _applyBase() {
    for (const k in this.joints) {
      const j = this.joints[k], b = j.userData.baseQuat;
      if (!b) continue;
      _q.setFromEuler(j.rotation).premultiply(b);
      const q = j.quaternion; q._x = _q.x; q._y = _q.y; q._z = _q.z; q._w = _q.w;
    }
  }
  add(name, parent, x = 0, y = 0, z = 0) {
    const j = new THREE.Group();
    j.position.set(x, y, z);
    j.userData.base = j.position.clone();
    (typeof parent === 'string' ? this.joints[parent] : parent).add(j);
    this.joints[name] = j;
    return j;
  }
  // pose: { joint: [rx, ry, rz] }，未指定的关节回到 0
  pose(p, speed = 18) {
    this.speed = speed;
    for (const k in this.joints) this.target[k] = p[k] || ZERO;
    if (p._y !== undefined) this.targetY = p._y; else this.targetY = 0;
  }
  // 立即设为某姿势
  snap(p) {
    this.pose(p);
    for (const k in this.joints) { const t = this.target[k]; this.joints[k].rotation.set(t[0], t[1], t[2]); }
    if (this.hasBase) this._applyBase();
  }
  update(dt) {
    const a = 1 - Math.exp(-this.speed * dt);
    for (const k in this.joints) {
      const j = this.joints[k], t = this.target[k] || ZERO;
      j.rotation.x += (t[0] - j.rotation.x) * a;
      j.rotation.y += (t[1] - j.rotation.y) * a;
      j.rotation.z += (t[2] - j.rotation.z) * a;
    }
    if (this.hasBase) this._applyBase();
  }
}
Rig.NON_JOINTS = ['model', 'sword', 'barrels'];
const ZERO = [0, 0, 0];
const _q = new THREE.Quaternion();

// 姿势混合工具：在基础姿势上叠加偏移
export function blend(base, over, k = 1) {
  const out = { ...base };
  for (const j in over) {
    if (j === '_y') { out._y = (base._y || 0) + over._y * k; continue; }
    const b = base[j] || ZERO, o = over[j];
    out[j] = [b[0] + o[0] * k, b[1] + o[1] * k, b[2] + o[2] * k];
  }
  return out;
}

// 常用几何体工具
export function box(w, h, d, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  parent && parent.add(m);
  return m;
}
export function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, parent, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  parent && parent.add(m);
  return m;
}
export function sphere(r, mat, x = 0, y = 0, z = 0, parent, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat);
  m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; m.receiveShadow = true;
  parent && parent.add(m);
  return m;
}
// 带圆角的胶囊肢体：从关节向 -y 延伸
export function limb(r1, r2, len, mat, parent) {
  const g = new THREE.CapsuleGeometry((r1 + r2) / 2, len, 4, 10);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = (y + len / 2 + (r1 + r2) / 2) / (len + r1 + r2);
    const r = r2 + (r1 - r2) * t;
    const s = r / ((r1 + r2) / 2);
    pos.setX(i, pos.getX(i) * s); pos.setZ(i, pos.getZ(i) * s);
  }
  g.computeVertexNormals();
  g.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  parent && parent.add(m);
  return m;
}

// 受击闪白：给所有材质加 emissive 叠加
export function collectMaterials(root) {
  // 同一材质只记录一次（GLB 实例中多个网格共用材质）；材质或网格 userData.noFlash 均可排除
  const mats = [], seen = new Set();
  root.traverse((o) => {
    const m = o.material;
    if (o.isMesh && m && m.emissive && !o.userData.noFlash && !m.userData.noFlash && !seen.has(m)) {
      seen.add(m);
      mats.push({ m, e: m.emissive.clone(), i: m.emissiveIntensity });
    }
  });
  return mats;
}
export function setFlash(mats, k, color = 0xffffff) {
  const c = new THREE.Color(color);
  for (const it of mats) {
    if (k <= 0) { it.m.emissive.copy(it.e); it.m.emissiveIntensity = it.i; }
    else { it.m.emissive.copy(it.e).lerp(c, k); it.m.emissiveIntensity = Math.max(it.i, k * 1.2); }
  }
}

// 受击层以关节当帧的位置为支点，不写入原姿势。脚底、碰撞和 AI 朝向保持独立。
export function recoilLayer(joint) {
  if (!joint?.parent) return null;
  const pivot = new THREE.Group();
  joint.parent.add(pivot);
  pivot.add(joint);
  return (x,y,z) => {
    pivot.rotation.set(x,y,z);
    pivot.position.copy(joint.position).applyQuaternion(pivot.quaternion).negate().add(joint.position);
  };
}

export class Recoil {
  constructor(actor) {
    const j = actor.rig?.joints || actor.j || {};
    this.torso = recoilLayer(j.torso || j.chest || j.body);
    this.head = recoilLayer(j.neck || j.head || j.optic);
    this.weight = actor.isBoss ? .094 : actor.isGearBot || actor.cat ? .31 : .21;
    this.time = this.duration = 1;
  }
  start(actor, dx, dz, side, up, power) {
    if (this.time < .04 && this.power > power) return;
    const yaw = actor.visYaw ?? actor.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
    const force = this.weight * power * (actor.superArmor > 0 ? .38 : 1);
    this.power = power;
    this.time = 0;
    this.duration = .145 + power * .127 + (actor.isBoss ? .06 : 0);
    this.x = force * (dx*s + dz*c + side*.34);
    this.y = force * (side*.86 - (dx*s + dz*c)*.29);
    this.z = force * (-(dx*c - dz*s) + up*.39);
  }
  update(dt) {
    if (this.time >= this.duration) return;
    this.time += dt;
    const u = this.time / this.duration;
    const bend = (v) => v >= 1 ? 0 : Math.sin(v*6.65+.36) * (1-v)**2 * 1.38;
    const a = bend(u), b = bend(Math.max(0,(u-.08)/.92))*.74;
    this.torso?.(this.x*a,this.y*a,this.z*a);
    this.head?.(this.x*b,this.y*b*.67,this.z*b);
  }
  clear() {
    this.time = 1;
    this.torso?.(0,0,0);
    this.head?.(0,0,0);
  }
}
