// 战斗核心（3D）：角色基类、攻击判定、伤害结算、状态效果、投射物
//
// 坐标与朝向约定（全项目统一）：
//   yaw = 绕 y 轴的朝向角；前方 f = (cos yaw, 0, −sin yaw)；右方 r = (sin yaw, 0, cos yaw)
//   yaw = 0 面朝 +x。GLB 模型默认面朝 +x，所以 model.rotation.y = yaw 即可。
//   由方向 (dx, dz) 求 yaw：yawOf(dx, dz) = atan2(−dz, dx)
import * as THREE from 'three';
import { G, rand, clamp } from './game.js';
import * as FX from './core/fx.js';
import { sfx } from './core/audio.js';
import { registerImpact } from './core/impact.js';
import { Recoil, setFlash, collectMaterials } from './actors/rig.js';

export const yawOf = (dx, dz) => Math.atan2(-dz, dx);
export function angDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }

export class Actor {
  constructor(o) {
    this.team = o.team;
    this.maxHp = this.hp = o.hp;
    this.r = o.r ?? o.w ?? 0.45;   // 碰撞 / 受击圆柱半径
    this.w = this.r; this.d = this.r; // 兼容旧字段
    this.h = o.h ?? 1.8;           // 身高
    this.x = o.x ?? 0; this.y = 0; this.z = o.z ?? 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.yaw = o.yaw ?? 0;
    this.alive = true;
    this.invuln = 0;
    this.flashT = 0;
    this.root = new THREE.Group();
    this.mats = [];
    this.isBoss = false;
    this.status = {};              // name -> { t, dps, stacks, ... }
    this.mass = o.mass ?? 1;       // 推挤权重
  }
  // ---- 朝向工具 ----
  get fx() { return Math.cos(this.yaw); }
  get fz() { return -Math.sin(this.yaw); }
  /** 以自身为原点：前方 k 米、右方 s 米处的世界坐标 */
  fwd(k = 0, s = 0, yaw = this.yaw) { const fx = Math.cos(yaw), fz = -Math.sin(yaw); return { x: this.x + fx * k - fz * s, z: this.z + fz * k + fx * s }; }
  face(dx, dz) { if (dx || dz) this.yaw = yawOf(dx, dz); }
  faceTo(t) { this.face(t.x - this.x, t.z - this.z); }
  /** 平滑转向目标方向，maxRate 弧度/秒 */
  turnTo(targetYaw, maxRate, dt) { const d = angDiff(this.yaw, targetYaw); this.yaw += clamp(d, -maxRate * dt, maxRate * dt); }
  distTo(t) { return Math.hypot(t.x - this.x, t.z - this.z); }

  initFlash() { this.mats = collectMaterials(this.root); }
  clearFlash() {
    this.recoil?.clear();
    this.flashT = 0;
    setFlash(this.mats, 0);
  }
  flinch(dx,dz,side,up,power,color) {
    this.recoil ??= new Recoil(this);
    this.recoil.start(this,dx,dz,side,up,power);
    this.flashDuration = this.flashT = .055 + .053*power;
    this.flashStrength = Math.min(.78, (this.flashMax ?? .57) * (.61 + power*.72));
    this.flashTint = color;
    this.updateFlash(0);
  }
  updateFlash(dt) {
    this.recoil?.update(dt);
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt);
      const t = Math.min(1,this.flashT / (this.flashDuration || .09));
      setFlash(this.mats, t * t * (this.flashStrength ?? .6), this.flashTint || 0xffffff);
    }
  }
  get center() { return { x: this.x, y: this.y + this.h * 0.55, z: this.z }; }
  // 受到攻击；子类覆盖 receive()/react()
  receive(hit) { return true; }
  react(hit) {}

  // ---- 状态效果 ----
  // bleed / burn：持续掉血（dps = 每秒伤害，bleed 可叠层）；stun / para：无法行动；slow：移速倍率 mul
  addStatus(name, o = {}) {
    if (!this.alive || (this.statusImmune && this.statusImmune.includes(name))) return;
    const cur = this.status[name];
    if (name === 'bleed' && cur) {
      cur.stacks = Math.min(o.maxStacks ?? 3, cur.stacks + 1);
      cur.t = Math.max(cur.t, o.dur ?? 4);
      cur.dps = Math.max(cur.dps, o.dps ?? 0);
    } else {
      this.status[name] = { t: o.dur ?? 3, dps: o.dps ?? 0, mul: o.mul ?? 0.5, stacks: 1, tick: 0, src: o.src };
    }
    this.onStatus && this.onStatus(name, this.status[name]);
  }
  hasStatus(name) { return !!this.status[name]; }
  clearStatus(...names) { for (const n of names.length ? names : Object.keys(this.status)) delete this.status[n]; }
  get moveMul() { return this.status.slow ? this.status.slow.mul : 1; }
  get disabled() { return !!(this.status.stun || this.status.para); }
  updateStatus(dt) {
    for (const k in this.status) {
      const s = this.status[k];
      s.t -= dt;
      if (s.dps > 0 && this.alive) {
        s.tick += dt;
        if (s.tick >= 0.5) {
          s.tick -= 0.5;
          const dmg = Math.round(s.dps * 0.5 * s.stacks * rand(0.95, 1.05));
          this.hp = Math.max(0, this.hp - dmg);
          G.hud && G.hud.damage(this, dmg, k === 'burn' ? 'burn' : 'bleed');
          if (this.team === 'player' && G.stats) G.stats.taken += dmg;
          if (s.src?.team === 'player' && G.stats) G.stats.damage += dmg;
          const c = this.center;
          if (k === 'bleed') FX.sparks(c.x, c.y, c.z, 4, [0.8, 0.05, 0.05], 3, { up: 1 });
          else FX.emit({ x: c.x + rand(-0.3, 0.3), y: c.y, z: c.z + rand(-0.3, 0.3), vy: 2, life: 0.5, size: 0.4, color: [1, 0.45, 0.1] });
          if (this.hp <= 0 && this.alive) { this.die && this.die({ dmg, att: s.src, kx: 0, kz: 0, hb: {} }); }
        }
      }
      if (s.t <= 0) delete this.status[k];
    }
  }
}

/**
 * 创建一个攻击判定（在攻击者局部坐标系中检测，目标视为半径 r 的圆柱）
 * o: {
 *   owner, dur, delay, dmg, hits, interval,
 *   shape: 'box'(默认) | 'circle' | 'sector',
 *     box:    x0..x1 = 前方范围，zr = 左右半宽
 *     circle: rad = 半径（以原点为中心）
 *     sector: rad = 半径，arc = 半张角（弧度），朝前方
 *   y0, y1 = 相对高度范围
 *   fixed: true → 原点固定在世界坐标 (cx, cy, cz)，朝向固定为 yaw（默认 = 创建时 owner.yaw）
 *          false → 原点与朝向每帧跟随 owner，已挥出的刀弧保留出刀时的朝向
 *   ox, oz: 原点相对 owner 的前方 / 右方偏移（仅非 fixed）
 *   knock, launch, stun, brk, heavy, light, grab, knockdown, knockFrom: 'origin' | 'forward'
 *   status: { bleed: {dur, dps}, burn: {...}, stun: {dur}, slow: {dur, mul}, para: {dur} }
 *   onHit(tg, hit), color, noSpark, critRate
 * }
 */
export function hitbox(o) {
  const hb = {
    t: -(o.delay || 0), dur: o.dur ?? 0.1, hits: o.hits ?? 1, interval: o.interval ?? 0.1,
    y0: o.y0 ?? 0, y1: o.y1 ?? 2.2, zr: o.zr ?? 0.8, x0: o.x0 ?? 0, x1: o.x1 ?? 1.8,
    shape: o.shape || 'box', rad: o.rad ?? 3, arc: o.arc ?? Math.PI / 2,
    map: new Map(), ...o,
  };
  hb.team = o.owner.team;
  if (o.fixed) {
    hb.cx = o.cx ?? o.owner.x; hb.cz = o.cz ?? o.owner.z; hb.cy = o.cy ?? 0;
    hb.yaw = o.yaw ?? o.owner.yaw;
  }
  G.hitboxes.push(hb);
  return hb;
}

/** 判定框当前的原点与朝向 */
function hbFrame(hb) {
  if (hb.fixed) return { ox: hb.cx, oy: hb.cy, oz: hb.cz, yaw: hb.yaw };
  const own = hb.owner, yaw = hb.blade?.yaw ?? own.yaw;
  const p = own.fwd(hb.ox || 0, hb.oz || 0, yaw);
  return { ox: p.x, oy: own.y, oz: p.z, yaw };
}

/** 检测目标是否在判定内；命中返回 {lx, lz}（目标在判定局部坐标中的位置），否则 null */
function inside(hb, F, tg) {
  if (tg.y + tg.h < F.oy + hb.y0 || tg.y > F.oy + hb.y1) return null;
  const dx = tg.x - F.ox, dz = tg.z - F.oz;
  const fx = Math.cos(F.yaw), fz = -Math.sin(F.yaw);
  const lx = dx * fx + dz * fz;        // 沿前方
  const lz = dx * -fz + dz * fx;       // 沿右方
  const r = tg.r;
  if (hb.shape === 'circle') return Math.hypot(lx, lz) <= hb.rad + r ? { lx, lz } : null;
  if (hb.shape === 'sector') {
    const d = Math.hypot(lx, lz);
    if (d > hb.rad + r || d + r < (hb.r0 ?? 0)) return null;
    if (d < r + 0.3) return { lx, lz };            // 贴身时总能命中
    const a = Math.abs(Math.atan2(lz, lx)) - Math.asin(Math.min(1, r / d));
    return a <= hb.arc ? { lx, lz } : null;
  }
  if (lx < hb.x0 - r || lx > hb.x1 + r || Math.abs(lz) > hb.zr + r) return null;
  return { lx, lz };
}

function targetsFor(team) {
  if (G.state === 'title') return [];
  if (team === 'player') return G.enemies;
  return G.player ? [G.player] : [];
}

export function updateHitboxes(dt) {
  for (let i = G.hitboxes.length - 1; i >= 0; i--) {
    const hb = G.hitboxes[i];
    hb.t += dt;
    if (hb.t < 0) continue;
    if (hb.t > hb.dur || (!hb.fixed && !hb.owner.alive) || hb.cancelled) { G.hitboxes.splice(i, 1); continue; }
    const F = hbFrame(hb);
    for (const tg of targetsFor(hb.team)) {
      const dodge = tg.action?.evasion;
      if (!tg.alive || tg.untargetable || (tg.invuln > 0 && !dodge)) continue;
      if (!inside(hb, F, tg) && !(dodge?.origin && inside(hb, F, dodge.origin))) continue;
      const rec = hb.map.get(tg) || { n: 0, last: -99 };
      if (rec.n >= hb.hits || hb.t - rec.last < hb.interval) continue;
      rec.n++; rec.last = hb.t; hb.map.set(tg, rec);
      // 已躲过的一击也记入次数，持续的抓取、冲锋不能在无敌结束后再补同一击。
      if (dodge) { dodge.avoid(hb.owner); continue; }
      applyHit(hb.owner, tg, hb, F);
    }
  }
}

/**
 * 结算一次命中。F = 判定原点/朝向（可省略：默认用攻击者位置与朝向）
 * 传给 tg.react(hit) 的 hit = { dmg, crit, kx, kz (单位击退方向), hb, att }
 */
export function applyHit(att, tg, hb, F) {
  F = F || { ox: att.x, oy: att.y, oz: att.z, yaw: att.yaw ?? 0 };
  if (!tg.receive(hb, F)) return;
  let dmg = hb.dmg * rand(0.92, 1.08);
  let crit = false;
  if (att.team === 'player') {
    crit = Math.random() < (hb.critRate ?? 0.28);
    if (crit) dmg *= 1.6;
    dmg *= att.dmgMul ? att.dmgMul() : 1;
    if (tg.groggy > 0) dmg *= 1.5;
  }
  if (tg.dmgTakenMul) dmg *= tg.dmgTakenMul;
  dmg = Math.round(dmg);
  tg.hp = Math.max(0, tg.hp - dmg);
  const staggered = tg.groggy > 0;
  // 击退方向：圆形/固定判定从原点向外；其余沿攻击者前方
  let kx, kz;
  const radial = hb.knockFrom === 'origin' || (hb.knockFrom !== 'forward' && (hb.shape === 'circle' || hb.fixed));
  if (radial) { kx = tg.x - F.ox; kz = tg.z - F.oz; const l = Math.hypot(kx, kz); if (l > 1e-3) { kx /= l; kz /= l; } else { kx = Math.cos(F.yaw); kz = -Math.sin(F.yaw); } }
  else { kx = Math.cos(F.yaw); kz = -Math.sin(F.yaw); }
  const hit = { dmg, crit, kx, kz, hb, att };
  tg.react(hit);
  if (hb.status && tg.alive) for (const k in hb.status) tg.addStatus(k, { ...hb.status[k], src: att });

  registerImpact(tg, hit, F, !staggered && tg.groggy > 0);
  if (att.team === 'player') {
    G.hud && G.hud.damage(tg, dmg, crit ? 'crit' : 'normal', null, hit.contact);
    G.hud && G.hud.addCombo();
    if (G.stats) { G.stats.damage += dmg; G.stats.hits++; }
    att.onDealHit && att.onDealHit(tg, hit);
  } else {
    if (!hb.light) { sfx('hurt', 1); G.hud && G.hud.hurtFlash(); }
    G.hud && G.hud.damage(tg, dmg, 'player');
    if (G.stats) G.stats.taken += dmg;
  }
  hb.onHit && hb.onHit(tg, hit);
  if (tg.hp <= 0 && tg.alive) tg.die && tg.die(hit);
}

// ---------------- 投射物 ----------------
/**
 * o: { owner, x,y,z, vx,vy,vz, r, dmg, life, mesh, pierce, gravity, groundHit, onHit, onUpdate, onExpire, hitOpts }
 * mesh 会自动朝向速度方向（rotation.y = yaw），除非 o.noOrient
 */
export function projectile(o) {
  const p = { t: 0, life: 3, r: 0.4, pierce: false, hitSet: new Set(), vx: 0, vy: 0, vz: 0, ...o };
  p.team = o.owner.team;
  if (p.mesh) { p.mesh.position.set(p.x, p.y, p.z); if (!p.noOrient) p.mesh.rotation.y = yawOf(p.vx, p.vz); G.scene.add(p.mesh); }
  G.projectiles.push(p);
  return p;
}

function touchesProjectile(p, tg) {
  return Math.hypot(tg.x-p.x, tg.z-p.z) <= tg.r+p.r &&
    p.y >= tg.y-p.r && p.y <= tg.y+tg.h+p.r;
}

export function updateProjectiles(dt) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const p = G.projectiles[i];
    p.t += dt;
    if (p.gravity) p.vy -= p.gravity * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.onUpdate && p.onUpdate(p, dt);
    let dead = p.t > p.life || p.dead;
    if (!dead && p.y <= 0 && p.groundHit) { p.groundHit(p); dead = true; }
    if (!dead) {
      for (const tg of targetsFor(p.team)) {
        const dodge = tg.action?.evasion;
        if (!tg.alive || tg.untargetable || (tg.invuln > 0 && !dodge) || p.hitSet.has(tg)) continue;
        if (!touchesProjectile(p, tg) && !(dodge?.origin && touchesProjectile(p, dodge.origin))) continue;
        p.hitSet.add(tg);
        if (dodge) { dodge.avoid(p.owner); continue; }
        const sp = Math.hypot(p.vx, p.vz) || 1;
        const hb = { owner: p.owner, team: p.team, dmg: p.dmg, knockFrom: 'forward', ...p.hitOpts, impactGroup: p.hitOpts?.impactGroup || p };
        applyHit(p.owner, tg, hb, { ox: p.x - p.vx / sp, oy: p.y, oz: p.z - p.vz / sp, yaw: yawOf(p.vx, p.vz) });
        p.onHit && p.onHit(p, tg);
        if (!p.pierce) { dead = true; break; }
      }
    }
    if (p.mesh) p.mesh.position.set(p.x, p.y, p.z);
    if (dead) {
      p.onExpire && p.onExpire(p);
      if (p.mesh) { G.scene.remove(p.mesh); p.mesh.traverse((m) => { m.geometry && m.geometry.dispose(); }); }
      G.projectiles.splice(i, 1);
    }
  }
}

/** 角色之间的简单推挤（圆柱分离），以及场景圆形障碍物 G.obstacles = [{x, z, r}] */
export function separate(actors, dt) {
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (!a.alive || a.ghost) continue;
    for (let j = i + 1; j < actors.length; j++) {
      const b = actors[j];
      if (!b.alive || b.ghost) continue;
      if (Math.abs(a.y - b.y) > Math.min(a.h, b.h) * 0.7) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
      if (d >= m || d < 1e-4) continue;
      if (a.anchored && b.anchored) continue;
      const push = m - d, wa = a.anchored ? 0 : b.anchored ? 1 : b.mass / (a.mass + b.mass), wb = 1 - wa;
      a.x -= (dx / d) * push * wa; a.z -= (dz / d) * push * wa;
      b.x += (dx / d) * push * wb; b.z += (dz / d) * push * wb;
    }
  }
  if (G.obstacles) for (const a of actors) {
    if (!a.alive || a.ghost) continue;
    for (const o of G.obstacles) {
      if (a.y > (o.h ?? 1)) continue;
      const dx = a.x - o.x, dz = a.z - o.z, d = Math.hypot(dx, dz), m = a.r + o.r;
      if (d >= m || d < 1e-4) continue;
      a.x += (dx / d) * (m - d); a.z += (dz / d) * (m - d);
      a.onObstacle && a.onObstacle(o);
    }
  }
}

/** 把角色限制在可行走区域内：G.walkable(x, z, r, actor) 返回修正后的 {x, z}；默认圆形场地 G.bounds = {cx, cz, r} */
export function confine(a) {
  if (G.walkable) { const p = G.walkable(a.x, a.z, a.r, a); a.x = p.x; a.z = p.z; return; }
  const b = G.bounds;
  if (b && b.r) {
    const dx = a.x - b.cx, dz = a.z - b.cz, d = Math.hypot(dx, dz), lim = b.r - a.r;
    if (d > lim) { a.x = b.cx + (dx / d) * lim; a.z = b.cz + (dz / d) * lim; }
  }
}

export function clearCombat() {
  for (const p of G.projectiles) if (p.mesh) G.scene.remove(p.mesh);
  G.projectiles.length = 0;
  G.hitboxes.length = 0;
}
