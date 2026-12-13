// 领主近卫共用一套 Blender 关节和装甲。型号决定冠饰、动作、预警与判定。
import * as THREE from 'three';
import { G, rand, addShake, clamp } from '../game.js';
import { Actor, hitbox, yawOf, confine } from '../combat.js';
import { instantiateChar } from '../core/assets.js';
import * as FX from '../core/fx.js';
import { sfx } from '../core/audio.js';

export const GEARBOT_HP = 175000;
const TYPES = {
  coil:  { name: '弧电机兵', shell: 0x2688bc, color: 0x50dfff, wind: 0.62, range: 1.65, radius: 1.45, speed: 4.5, cd: 2.4 },
  ram:   { name: '冲角机兵', shell: 0xde4623, color: 0xff822d, wind: 0.85, range: 7, width: 1.35, speed: 3.8, cd: 3.1 },
  prism: { name: '棱晶机兵', shell: 0x8655cf, color: 0xd278ff, wind: 1.05, range: 8, radius: 1.6, speed: 3.6, cd: 3.7 },
};
const v = new THREE.Vector3(), v2 = new THREE.Vector3();
const shadowGeo = new THREE.PlaneGeometry(1.55, 1.35).rotateX(-Math.PI / 2);
let shadowMat;

// 从在场单位计算，死亡、打断和重试都不会泄漏名额。给近战保留机会。
function canCast(type) {
  let busy = 0, same = 0;
  for (const e of G.enemies) {
    if (!e.isGearBot || !e.alive || (e.state !== 'wind' && e.state !== 'rush')) continue;
    busy++;
    if (e.type === type) same++;
  }
  return busy < 4 && same < (type === 'coil' ? 2 : 1);
}

export class GearBot extends Actor {
  constructor(x, z, { owner, delay = 0, type = 'coil' } = {}) {
    super({ team: 'enemy', hp: GEARBOT_HP, r: 0.53, h: type === 'prism' ? 1.68 : 1.49, x, z, mass: 0.75 });
    this.type = type;
    this.spec = TYPES[type];
    this.tint = FX.rgb(this.spec.color);
    this.name = this.spec.name;
    this.metal = this.isGearBot = true;
    this.kind = 'gearbot';
    this.owner = owner;
    this.roomIdx = owner?.roomIdx ?? 0;
    this.state = 'spawn';
    this.t = delay;
    this.spawnT = 0;
    this.y = -1.9;
    this.orbit = G.player ? Math.atan2(z - G.player.z, x - G.player.x) : 0;
    this.walkPhase = this.orbit;
    this.standoff = rand(-.4,.4);
    this.speed = this.spec.speed * rand(0.92, 1.08);
    this.cool = rand(0.45, 1.1);
    if (G.player) this.faceTo(G.player);

    const inst = instantiateChar('sentry');
    this.model = inst.model;
    this.root.add(inst.root);
    this.j = inst.rig.joints;
    this.sockets = inst.sockets;
    this.mats = inst.mats;
    this.materials = new Set();
    this.root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = false;
      const m = o.material;
      this.materials.add(m);
      if (m.name === 'S_Enamel') m.color.setHex(this.spec.shell);
      if (m.name === 'S_Lens') { this.lens = m; m.emissive.setHex(this.spec.color); }
    });
    for (const k of Object.keys(TYPES)) this.j[k].visible = k === type;
    for (const side of ['L','R']) {
      this.j['wing'+side].visible = type === 'prism';
      this.j['guard'+side].visible = type === 'ram';
    }
    this.parts = [];
    this.root.traverseVisible(o => { if (o.isMesh) this.parts.push(o); });
    shadowMat ??= new THREE.MeshBasicMaterial({ map: FX.tex.shadow, transparent: true, depthWrite: false });
    this.shadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadow.visible = this.root.visible = false;
    this.root.position.set(x, this.y, z);
  }

  // 未挂入场景树的关节仅用于动作、插槽和受击，渲染统一由 drawSentries 提交。
  removeFromScene() {
    this.cancelCast();
    for (const m of this.materials) m.dispose();
  }

  receive() { return this.alive && this.state !== 'spawn'; }

  cancelCast() {
    if (!this.cast) return;
    this.cast.warning.cancel();
    if (this.cast.hb) this.cast.hb.cancelled = true;
    this.cast = null;
    this.ghost = this.anchored = false;
  }

  react({ hb, kx, kz }) {
    this.cancelCast();
    const k = hb.knock ?? 2.5;
    if (hb.launch || hb.knockdown || this.y > 0.05) {
      this.state = 'air';
      this.vy = Math.max(this.y > 0.05 ? 4 : 0, hb.launch || 5);
    } else {
      this.state = 'hurt';
      this.t = hb.stun ?? 0.3;
    }
    this.vx = kx * k;
    this.vz = kz * k;
    this.cool = Math.max(0.7, this.cool);
  }

  die(hit) {
    if (!this.alive) return;
    this.alive = false;
    this.cancelCast();
    this.state = 'dying';
    this.t = 0;
    this.vy = Math.max(this.vy, 4);
    const c = this.center;
    FX.sparks(c.x, c.y, c.z, 9, this.tint, 8, { up: 4 });
    FX.glowBurst(c.x, c.y, c.z, 1.3, this.tint, 0.17);
    sfx('hitMetal', 0.45);
    if (hit?.att?.team === 'player') {
      if (G.onEnemyKilled) G.onEnemyKilled(this);
      else if (G.stats) G.stats.ko++;
    }
  }

  // 施法时锁定目标和朝向。预警、特效和伤害共用坐标，允许玩家离开范围。
  startCast(p) {
    const { wind, color, radius, width } = this.spec;
    this.faceTo(p);
    this.vx = this.vz = 0;
    this.state = 'wind';
    this.anchored = true;
    this.t = wind;
    const { x, z } = this.type === 'prism' ? p : this;
    let length = Math.min(8, this.distTo(p) + 1.25);
    if (this.type === 'ram') {
      // 墙边的冲锋沿射线截断，路线、移动和伤害共用同一个终点。
      const {cx,cz,r} = G.bounds, dx = this.x-cx, dz = this.z-cz;
      const f = dx*this.fx + dz*this.fz;
      const limit = Math.sqrt(Math.max(0, f*f+(r-this.r)**2-dx*dx-dz*dz)) - f;
      length = Math.min(length, Math.max(0,limit)+.52);
    }
    const zone = this.type === 'ram'
      ? { shape: 'rect', w: length, d: width, rot: this.yaw }
      : { shape: 'circle', r: radius };
    const warning = FX.telegraph({ x, z, ...zone, color, dur: wind, hold: 0.09 });
    this.cast = { label:{coil:'弧电放电',ram:'冲角突击',prism:'棱晶坠落'}[this.type], x, z, length, warning, pulse: 0 };
    FX.burstRing(this.x, 0.93, this.z, { r0: 0.1, r1: 0.61, dur: 0.23, color });
    sfx(this.type === 'ram' ? 'steam' : 'laserCharge', 0.23);
  }

  windUp(dt) {
    const { color, radius } = this.spec, a = this.cast;
    if ((a.pulse -= dt) <= 0) {
      a.pulse = 0.085;
      if (this.type === 'coil') {
        this.sockets.pinL.getWorldPosition(v);
        this.sockets.pinR.getWorldPosition(v2);
        FX.arc(v.x, v.y, v.z, v2.x, v2.y, v2.z, { color, jitter: 0.115, width: 0.045, dur: 0.115 });
      } else if (this.type === 'prism') {
        this.sockets.focus.getWorldPosition(v);
        const angle = this.t * 12;
        if (this.t < .48) FX.beam(v.x,v.y,v.z,a.x,.08,a.z,{ color, width:.046, dur:.106, alpha:.5 });
        FX.flare({ x: v.x, y: v.y, z: v.z, frame: FX.ATLAS.STAR, size: 0.65, life: 0.13, color: this.tint });
        for (const s of [-1, 1]) {
          FX.emit({ x: a.x + Math.cos(angle)*radius*s, y: 0.08, z: a.z + Math.sin(angle)*radius*s,
            vy: 2.8, life: 0.31, size: 0.2, color: this.tint });
        }
      } else {
        const q = this.fwd(-0.42, rand(-0.35, 0.35));
        FX.sparks(q.x, 0.12, q.z, 2, this.tint, 3, { up: 1, dirX: -this.fx, dirZ: -this.fz });
      }
    }
    if (this.t > 0) return;
    if (this.type === 'ram') {
      this.state = 'rush';
      this.ghost = true;
      this.t = a.length / 17;
      a.hb = hitbox({ owner: this, fixed: true, cx: a.x, cz: a.z, x0: 0, x1: 0.52, zr: this.spec.width / 2, y1: 1.5,
        dur: this.t + 0.05, dmg: 7600, knock: 6, stun: 0.21, color: this.tint });
      FX.shockwave(a.x, a.z, { r1: 1.25, color, dur: 0.24 });
      sfx('dash', 0.48);
      return;
    }
    const { x, z } = a;
    const electric = this.type === 'coil';
    const para = electric && Math.random() < 0.3;
    const origin = (electric ? this.sockets.lens : this.sockets.focus).getWorldPosition(new THREE.Vector3());
    a.hb = hitbox({ owner: this, fixed: true, cx: x, cz: z, shape: 'circle', rad: radius,
      dur: 0.105, y1: electric ? 1.6 : 2.6, dmg: electric ? 5500 : 7200, knock: 1.5, light: true,
      color: this.tint, status: para ? { para: { dur: 0.32 } } : electric ? undefined : { slow: { dur: 1.15, mul: 0.72 } },
      onHit: target => {
        if (!electric) return;
        const c = target.center;
        FX.arc(origin.x, origin.y, origin.z, c.x, c.y, c.z, { color, width: 0.085, jitter: 0.14, dur: 0.2 });
      },
    });
    if (electric) {
      for (let i = 0; i < 5; i++) {
        const th = i * Math.PI * 0.4 + this.orbit;
        FX.arc(origin.x, origin.y, origin.z, x+radius*Math.cos(th), 0.06, z+radius*Math.sin(th),
          { color, width: 0.045, jitter: 0.23, dur: 0.19 });
      }
      FX.glowBurst(origin.x, origin.y, origin.z, 1.2, this.tint, 0.14);
    } else {
      FX.beam(origin.x, origin.y, origin.z, x, 0.16, z, { color, width: 0.29, dur: 0.2 });
      FX.pillar(x, z, { r: 0.55, h: 3.9, color, dur: 0.34, base: false });
      FX.groundCrack(x, z, { r: radius, color, dur: 0.95, glow: 0.55 });
    }
    FX.shockwave(x, z, { r0: 0.12, r1: radius, dur: 0.27, color });
    FX.sparks(x, 0.2, z, 10, this.tint, 5, { up: 3 });
    FX.flashLight(x, 0.8, z, color, 9, 0.18, 5);
    sfx('laser', 0.32);
    this.recover();
  }

  recover() {
    this.state = 'recover';
    this.ghost = this.anchored = false;
    this.t = this.type === 'ram' ? 0.59 : 0.36;
    this.cool = this.spec.cd * rand(0.86, 1.17);
    this.vx = this.vz = 0;
  }

  update(dt) {
    const p = G.player, { color } = this.spec;
    this.t -= dt;
    this.updateStatus(dt);
    if (this.cast && (this.disabled || !p?.alive)) {
      this.cancelCast();
      this.recover();
    }
    let moving = false;
    switch (this.state) {
      case 'spawn':
        if (this.t > 0) return;
        if (!this.spawnT) {
          this.root.visible = this.shadow.visible = true;
          FX.smokePuff(this.x, 0.05, this.z, 3, { size: 0.44, shade: 0.28 });
          FX.shockwave(this.x, this.z, { r0: 0.1, r1: 0.94, dur: 0.41, color, alpha: 0.7 });
        }
        this.spawnT += dt;
        this.y = -1.9 * Math.pow(Math.max(0, 1 - this.spawnT / 0.48), 2);
        if (this.spawnT >= 0.48) this.state = 'chase';
        break;
      case 'chase': {
        this.vx = this.vz = 0;
        if (!p?.alive || this.disabled || G.state !== 'battle') break;
        const d = this.distTo(p);
        this.cool -= dt;
        const ready = this.cool <= 0 && canCast(this.type);
        if (d < this.spec.range && ready) {
          this.startCast(p);
          break;
        }
        // 等待出手时绕行，远程机兵也会逐渐接近，方便在倒计时内清理。
        this.orbit += dt * (this.type === 'ram' ? -.53 : .51);
        const crowded = G.enemies.length > 10;
        // 内圈只让准备放电的近战机兵逼近，等待中的机兵和远程单位分层绕行。
        const off = this.type === 'coil' && ready ? .7 : this.standoff + (
          this.type === 'coil' ? (crowded ? 3.1 : 1.9) :
          this.type === 'ram' ? (crowded ? 4.9 : 3.4) : (crowded ? 6.2 : 4.2));

        const dx = p.x + Math.cos(this.orbit)*off - this.x, dz = p.z + Math.sin(this.orbit)*off - this.z;
        const dist = Math.hypot(dx, dz);
        this.turnTo(d < 4 ? yawOf(p.x - this.x, p.z - this.z) : yawOf(dx, dz), 8, dt);
        if (dist > 0.22) {
          const sp = Math.min(this.speed * this.moveMul, dist * 3.5);
          this.vx = dx / dist * sp;
          this.vz = dz / dist * sp;
          moving = true;
        }
        break;
      }
      case 'wind':
        this.windUp(dt);
        break;
      case 'rush': {
        const a = this.cast;
        const travel = Math.min(a.length - 0.52, a.length - Math.max(this.t, 0) * 17);
        // 扫过本帧前进距离，末帧覆盖线尾后自动失效。
        a.hb.x0 = Math.max(0, a.hb.x1 - 0.87);
        a.hb.x1 = travel + 0.52;
        this.x = a.x + this.fx * travel;
        this.z = a.z + this.fz * travel;
        const back = this.fwd(-0.8);
        if (this.t > 0) {
          FX.streak(back.x, 0.52, back.z, -this.fx * 10, 0.4, -this.fz * 10, 0.17, 0.065, this.tint, { gravity: 0 });
        } else {
          FX.shockwave(this.x, this.z, { r1: 1.2, color, dur: 0.25 });
          FX.sparks(this.x, 0.13, this.z, 9, this.tint, 5, { up: 2 });
          FX.scorch(this.x, this.z, 0.62, 1.3);
          a.hb.dur = a.hb.t + dt + 1e-5;
          this.recover();
        }
        break;
      }
      case 'recover':
        if (this.t <= 0) { this.cancelCast(); this.state = 'chase'; }
        break;
      case 'hurt':
        this.vx *= Math.exp(-dt * 8); this.vz *= Math.exp(-dt * 8);
        if (this.t <= 0) this.state = 'chase';
        break;
      case 'air':
      case 'dying':
        this.vy -= 28 * dt;
        this.y = Math.max(0, this.y + this.vy * dt);
        if (this.state === 'air' && !this.y && this.vy < 0) {
          this.vy = 0; this.state = 'hurt'; this.t = 0.45;
          FX.smokePuff(this.x, 0.05, this.z, 2, { size: 0.35, shade: 0.4 });
        } else if (!this.alive && this.t < -0.3) {
          const c = this.center;
          FX.sparks(c.x, c.y, c.z, 9, [1, 0.74, 0.35], 8, { up: 4 });
          FX.smokePuff(c.x, c.y - 0.3, c.z, 3, { size: 0.56, shade: 0.21 });
          FX.burstRing(c.x, c.y, c.z, { r1: 0.95, dur: 0.23, color });
          sfx('boom', 0.25); addShake(0.04);
          this.remove = true;
        }
        break;
    }
    this.x += this.vx * dt; this.z += this.vz * dt;
    confine(this);
    this.animate(dt, moving);
  }

  animate(dt, moving) {
    const j = this.j;
    const wind = this.state === 'wind' ? clamp(1 - this.t / this.spec.wind, 0, 1) : 0;
    const rush = this.state === 'rush', hurt = this.state === 'hurt';
    const drive = rush ? 1 : wind;
    const mix = 1 - Math.exp(-dt * 18);
    if (moving) this.walkPhase += dt * Math.hypot(this.vx, this.vz) * 4.2;
    const stride = moving ? Math.sin(this.walkPhase) : 0;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
    this.model.rotation.z = !this.alive ? -this.t * 9 : this.state === 'air' ? 0.54 : 0;
    const lean = this.type === 'ram' ? -0.49 : 0.21;
    j.body.rotation.z += ((hurt ? 0.24 : drive*lean - (moving ? 0.08 : 0)) - j.body.rotation.z)*mix;
    j.body.position.y = 0.84 + 0.063*Math.abs(stride) - 0.1*drive + 0.015*Math.sin(G.time*4 + this.orbit);
    j.optic.rotation.y = 0.13*Math.sin(this.orbit*2.3)*(1-drive);
    j.rotor.rotation.x += dt * (1.4 + (moving ? 4 : 0) + drive*16);
    j.prism.rotation.y = 0.32*Math.sin(G.time*3+this.orbit);
    j.prism.position.y = 0.32 + 0.1*wind;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? -1 : 1;
      const swing = s * stride;
      if (this.type === 'prism') {
        const spread = -s*(wind*.45 + .11*Math.sin(G.time*3+this.orbit));
        this.j['wing'+side].rotation.x += (spread - this.j['wing'+side].rotation.x)*mix;
      }
      if (this.type === 'ram') this.j['guard'+side].rotation.y = -s*(.26 - .24*drive);
      const arm = j['arm'+side], hand = j['hand'+side];
      arm.rotation.z += ((-swing*0.48+drive*0.99) - arm.rotation.z)*mix;
      arm.rotation.x = -s*(0.12 + drive*0.44);
      hand.rotation.z = -0.28 + swing*0.22 + drive*0.21;
      const leg = j['leg'+side], knee = j['knee'+side];
      leg.rotation.z += (swing*0.68+0.16+drive*0.37 - leg.rotation.z)*mix;
      knee.rotation.z = -0.24 - Math.max(0, -swing)*0.56 - drive*0.49;
    }
    this.lens.emissiveIntensity = (G.state === 'title' ? .93 : 1.32) + 0.25*Math.sin(G.time*4 + this.orbit) + drive*(1.9+Math.sin(G.time*30));
    this.shadow.position.set(this.x, 0.033, this.z);
    this.shadow.scale.setScalar(1 / (1 + Math.max(this.y, 0)*0.25));
  }
}

export function spawnGearBot(x, z, o = {}) {
  const b = new GearBot(x, z, o);
  G.enemies.push(b);
  return b;
}
