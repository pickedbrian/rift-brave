// 主角：剑魂 / 狂战士。模型来自 Blender 导出的 GLB（CHAR__hero），姿势库见 poses.js
import * as THREE from 'three';
import { G, clamp, rand } from '../game.js';
import { Actor, yawOf, angDiff } from '../combat.js';
import { input } from '../core/input.js';
import { sfx } from '../core/audio.js';
import * as FX from '../core/fx.js';
import { instantiateChar } from '../core/assets.js';
import { SKILLS, RAGE_SKILLS } from './skills.js';
import { normalAttack, strike, cut, ICE, RED } from './hero-art.js';
import { dodge, tryCounter } from './evasion.js';
import { spray, drop } from '../core/blood.js';
import { SwordTrail } from '../core/trail.js';
import { P } from './poses.js';
import { recoilLayer } from './rig.js';
export { P };

const GRAV = 34;
const TURN = 16;            // 转身速度（弧度/秒）
const AWAKEN_MAX = 100;

// 刀光拖尾：见 core/trail.js（年龄淡出 + Catmull-Rom 平滑 + 噪声侵蚀）

export class Player extends Actor {
  constructor() {
    super({ team: 'player', hp: 355880, r: 0.4, h: 1.8, mass: 1 });
    this.maxMp = this.mp = 274635;
    this.cool = {};
    this.state = 'idle';
    this.action = null;
    this.comboStep = 0;
    this.queued = false;
    this.running = false;
    this.buffT = 0;
    this.potCool = 0;
    this.potions = { hp: 50, mp: 100, crystal: 12 };
    this.runPhase = 0;
    this.downT = 0;
    this.stunT = 0;
    this.airAttacks = 0;
    this.superArmor = 0;
    this.style = 'sword';
    this.pendingStyle = null;
    this.awaken = 0;
    this.moveYaw = 0;          // 当前输入的移动方向（世界）
    this.hasMove = false;
    this.grab = null;          // 被抓取：{ by, socket, mash }
    this.build();
    this.equip(this.style);
  }

  // ---------------- 模型 ----------------
  build() {
    const inst = instantiateChar('hero');
    this.inst = inst;
    this.rig = inst.rig;
    this.model = inst.model;           // 姿势 _y 作用于 model.position.y
    this.root.add(inst.root);
    this.sword = inst.parts.sword;
    this.braceR = recoilLayer(this.rig.joints.shoulderR);
    this.braceL = recoilLayer(this.rig.joints.shoulderL);
    this.bladeBase = inst.sockets.bladeBase;
    this.bladeTip = inst.sockets.bladeTip;
    this.mats = inst.mats;
    this.scarf = [1, 2, 3, 4, 5].map((i) => this.rig.joints['scarf' + i]);
    // 副武器独立挂在左手，用同一套几何与着色，刀尖按左腕的实际运动采样。
    this.offhand = this.sword.clone(true);
    this.offhand.name = 'blood-blade';
    this.offhand.scale.set(.92,1.15,1);
    this.offhand.rotation.y = .2;
    this.rig.joints.handL.add(this.offhand);
    // 剑身光晕
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: FX.tex.glow, color: ICE, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(1.9, 0.7, 1); glow.position.set(0.9, 0, 0); this.sword.add(glow);
    this.swordGlow = glow;
    this.offhand.add(glow.clone());
    this.bladePulse = {value:0};
    // 在 GLB 的金属剑面上沿着剑脊推进亮纹。双刀共享脉冲，受击闪白不会覆盖底色。
    this.sword.traverse(o => {
      const mat=o.material;
      if (mat?.name!=='H_Blade') return;
      mat.onBeforeCompile = shader => {
        shader.uniforms.bladePulse=this.bladePulse;
        shader.vertexShader='varying vec3 bladePos;\n'+shader.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\nbladePos=position;');
        shader.fragmentShader='varying vec3 bladePos; uniform float bladePulse;\n'+shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          float wave = bladePos.x*9.0-bladePulse*5.0;
          float vein = sin(wave+.55*sin(wave*2.4+bladePos.y*38.0));
          totalEmissiveRadiance *= .76+1.18*pow(.5+.5*vein,4.0);`);
      };
    });

    // 脚下光环与圆形阴影（不跟随跳跃高度）
    const ringMat = new THREE.MeshBasicMaterial({ map: FX.tex.rune, color: ICE, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), ringMat);
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.04; this.ring.renderOrder = 4;
    this.groundGroup = new THREE.Group();
    this.groundGroup.add(this.ring);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ map: FX.tex.shadow, transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03; this.groundGroup.add(sh); this.blob = sh;

    this.rig.snap(P.idle);
    this.trail = new SwordTrail(ICE);
    this.leftTrail = new SwordTrail(RED, { maxAge:.18 });
  }

  addToScene(scene) { scene.add(this.root); scene.add(this.groundGroup); scene.add(this.trail.mesh, this.leftTrail.mesh); }

  get rage() { return this.style === 'rage'; }
  get basicSpeed() { return this.rage ? 1.2 : 1; }
  get skills() { return this.rage ? RAGE_SKILLS : SKILLS; }
  get styleName() { return this.rage ? '狂战士' : '剑魂'; }
  get basicName() { return this.rage ? '血之狂暴' : '里·鬼剑术'; }
  get accent() { return this.rage ? RED : ICE; }

  equip(style) {
    this.style = style;
    this.counter = null;
    this.pendingStyle = null;
    this.comboStep = this.comboTimer = 0;
    this.nextSkill = this.swing = null;
    this.queued = false;
    this.offhand.visible = this.rage;
    this.sword.scale.set(1.07,this.rage ? 1.36 : .86,1);
    this.swordGlow.material.color.setHex(this.accent);
    this.trail.reset(); this.leftTrail.reset();
    this.clearBrace();
    this.trail.setColor(this.accent,this.rage);
    this.leftTrail.setColor(RED,true);
    this.clearFlash();
    const colors = this.rage ? {
      H_Coat:[0xffa0a1,0x120103], H_Hair:[0xcd2535,0x620006], H_Eye:[0xff3322,0xff1000],
      H_Blade:[0x390812,0x90000b], H_Rune:[0xff633d,0xff1003], H_Gem:[0xff3522,0xe80500],
    } : {
      H_Coat:[0x9cdcff,0x021025], H_Hair:[0xd8ebff,0x273a54], H_Eye:[0xa9edff,0x39caff],
      H_Blade:[0x73aeef,0x168dff], H_Rune:[0xdeffff,0x60eaff], H_Gem:[0x55dfff,0x09bcff],
    };
    this.inst.root.traverse(o => {
      const m = o.material, c = m && colors[m.name];
      if (!c) return;
      m.color.setHex(c[0]); m.emissive.setHex(c[1]);
    });
    this.initFlash();
  }

  toggleStyle() {
    if (!this.alive || this.victoryPose) return;
    if (this.pendingStyle) {
      this.pendingStyle = null;
      G.hud.showStyle(this);
      return;
    }
    const next = this.rage ? 'sword' : 'rage';
    if (this.action) {
      this.pendingStyle = next;
      G.hud.showStyle(this);
    } else this.changeStyle(next);
  }

  changeStyle(next) {
    this.equip(next);
    G.hud.showStyle(this);
    if (G.state !== 'battle') return;
    sfx(this.rage ? 'blood' : 'unsheathe');
    FX.burstRing(this.x,this.y+.9,this.z,{r1:2,color:this.accent});
    FX.runeCircle(this.x,this.z,{r:1.65,dur:.55,color:this.accent,follow:this});
    G.hud.toast(this.styleName + ' · ' + this.basicName);
  }

  reset(x = 0, z = 0, yaw = 0) {
    this.interrupt();
    this.counter = null;
    this.comboStep = this.comboTimer = 0;
    this.nextSkill = this.swing = null;
    this.leftTrail.reset();
    this.clearBrace();
    if (this.pendingStyle) {
      this.equip(this.pendingStyle);
      G.hud.showStyle(this);
    }
    this.hp = this.maxHp; this.mp = this.maxMp; this.alive = true;
    this.x = x; this.z = z; this.y = 0; this.vx = this.vy = this.vz = 0;
    this.trail.reset();
    this.queued = this.running = this.awakenLock = this.noBlink = false;
    this.stunT = this.downT = this.airAttacks = 0;
    this.clearFlash();
    this.yaw = yaw; this.state = 'idle'; this.action = null; this.cool = {};
    this.buffT = 0; this.potCool = 0; this.invuln = 0; this.superArmor = 0; this.awaken = 0;
    this.potions = { hp: 50, mp: 100, crystal: 12 };
    this.grab = null; this.clearStatus();
    this.model.rotation.set(0, 0, 0); this.model.position.y = 0;
    this.rig.snap(P.idle);
  }

  dmgMul() { return this.buffT > 0 ? 1.35 : 1; }

  // 刀锋触碰后手臂短暂回收，再把剩余动作送出去。仅在近战命中时叠加。
  clearBrace() {
    this.pressure=null;
    this.braceR(0,0,0); this.braceL(0,0,0);
  }
  brace(hit) {
    this.pressure={time:0,power:hit.power,up:hit.up,side:hit.side,blood:hit.blood};
  }
  updateBrace(dt) {
    const h=this.pressure;
    if (!h) return;
    h.time+=dt;
    const u=clamp(h.time/(.105+.064*h.power),0,1);
    const k=Math.sin(7.7*u)*(1-u)**2*h.power;
    this.braceR(0,.21*k*h.side,-.27*k*h.up);
    this.braceL(0,.18*k*h.side,-.25*k*h.up*(h.blood ? 1 : -.27));
    if (u>=1) this.pressure=null;
  }

  // 命中敌人时充能觉醒槽
  onDealHit(tg, hit) {
    // 伤害类型在出招时锁定，换职业后仍在飞行的剑气沿用原来的效果。
    if (hit.hb.blood) {
      const {x,y,z,power} = hit.contact;
      spray(x,y,z,hit.kx,hit.kz,power>.7 ? 27 : power>.34 ? 12 : 6,.64+power*.72,hit.contact.angle);
    }
    if (this.awakenLock) return;
    this.awaken = Math.min(AWAKEN_MAX, this.awaken + (hit.hb.awaken ?? (hit.hb.heavy ? 1.6 : 0.8)));
  }

  // ---------------- 朝向 ----------------
  /** 输入方向（相对镜头）→ 世界方向；无输入返回 null */
  inputDir() {
    const ax = input.axis();
    if (!ax.x && !ax.z) return null;
    const cy = G.camYaw ?? 0;            // 镜头水平朝向（yaw）
    const fx = Math.cos(cy), fz = -Math.sin(cy), rx = -fz, rz = fx;
    let dx = fx * -ax.z + rx * ax.x, dz = fz * -ax.z + rz * ax.x;
    const l = Math.hypot(dx, dz);
    return { x: dx / l, z: dz / l };
  }
  /** 攻击 / 技能出手前的朝向：有方向输入则朝输入方向，否则软锁定前方最近的敌人 */
  aimForAttack(range = 5.5) {
    if (G.state === 'title') return;
    const d = G.state === 'battle' ? this.inputDir() : null;
    if (d) { this.yaw = yawOf(d.x, d.z); return; }
    let best = null, bs = Infinity;
    for (const e of G.enemies) {
      if (!e.alive || e.untargetable || e.shielded || e.state === 'spawn') continue;
      const dist = this.distTo(e) - e.r;
      if (dist > range) continue;
      const da = Math.abs(angDiff(this.yaw, yawOf(e.x - this.x, e.z - this.z)));
      if (da > Math.PI * 0.6) continue;
      const s = dist + da * 2;
      if (s < bs) { bs = s; best = e; }
    }
    if (best) this.faceTo(best);
  }

  // ---------------- 动作时间线 ----------------
  startAction(a) {
    this.interrupt();
    this.counter = null;
    this.action = { t: 0, fired: 0, ...a };
    this.action.events = (a.events || []).sort((p, q) => p[0] - q[0]);
    this.state = a.state || 'skill';
  }
  endAction() {
    this.interrupt();
    this.state = this.y > 0.01 ? 'air' : 'idle';
  }

  canAct() { return this.alive && !this.disabled && (this.state === 'idle' || this.state === 'air' || (this.action && this.action.cancel !== undefined && this.action.t >= this.action.cancel)); }

  tryJump() { if (this.y > 0.01) return; this.counter = null; this.vy = 13.5; this.state = 'air'; this.airAttacks = 0; sfx('jump'); this.rig.pose(P.jump, 14); }

  /** 沿当前朝向设置水平速度 */
  push(speed) { this.vx = this.fx * speed; this.vz = this.fz * speed; }

  doAttack() {
    if (this.y > 0.05) return this.airAttack();
    this.aimForAttack();
    this.queued = false;
    normalAttack(this, this.comboStep++ % 4);
    this.comboTimer = .65;
  }

  airAttack() {
    if (this.airAttacks >= 3) return;
    const speed = this.basicSpeed;
    this.airAttacks++;
    this.aimForAttack();
    sfx('swing');
    this.startAction({
      state: 'airattack', dur: .28 / speed, cancel: .16 / speed,
      events: [
        [0, () => this.rig.pose(P.airwind, 34 * speed)],
        [.06 / speed, () => {
          this.rig.pose(P.airslash, 34 * speed); this.trail.active = true;
          this.vy = Math.max(this.vy, 2.5);
          cut(this, { r1:2.45, rotX:this.rage ? .47 : 1, a0:1.8, a1:-1.4, sweep:.085/speed, dur:.26/speed });
          strike(this,76000,{rad:2.45,y0:-1.2,launch:3.5,knock:1.5,brk:2});
        }],
        [.16 / speed, () => { this.trail.active = false; }],
      ],
    });
    this.action.air = true;
  }

  // 后跳：朝输入方向的反向（无输入则向后）闪避，带短暂无敌
  backstep() {
    if (this.y > 0.01) return;
    const d = this.inputDir();
    const bx = d ? -d.x : -this.fx, bz = d ? -d.z : -this.fz;
    if (d) this.yaw = yawOf(d.x, d.z);
    this.invuln = 0.35;
    sfx('dash');
    this.vy = 6;
    this.startAction({
      state: 'backstep', dur: 0.4, cancel: 0.3,
      events: [[0, () => { this.rig.pose(P.backstep, 24); this.vx = bx * 14; this.vz = bz * 14; FX.smokePuff(this.x, 0.1, this.z, 4, { size: 0.5, shade: 0.5 }); }]],
      update: (dt) => { this.vx *= Math.exp(-dt * 6); this.vz *= Math.exp(-dt * 6); },
    });
    this.action.air = true;
  }

  useSkill(key) {
    const sk = this.skills.find((s) => s.key === key);
    if (!sk) return false;
    if ((this.cool[sk.id] || 0) > 0) return false;
    if (sk.awaken && this.awaken < AWAKEN_MAX) { G.hud && G.hud.toast('觉醒槽未满'); return false; }
    if (this.mp < sk.mp) { G.hud && G.hud.toast('魔法值不足'); return false; }
    if (sk.ground && this.y > 0.05) return false;
    this.mp -= sk.mp;
    this.cool[sk.id] = sk.cd;
    if (sk.awaken) this.awaken = 0;
    this.interrupt();
    this.queued = false; this.comboStep = 0;
    this.vx = this.vz = 0;
    this.aimForAttack(sk.aimRange ?? 7);
    G.hud && G.hud.skillFlash(sk.id);
    if (G.state === 'battle' && G.stats) G.stats.skills++;
    sk.run(this);
    G.hud?.heroMove(sk.name);
    return true;
  }

  usePotion(kind) {
    if (this.potCool > 0 || this.potions[kind] <= 0 || !this.alive) return;
    this.potions[kind]--; this.potCool = 1.2;
    sfx('potion');
    if (kind === 'hp') {
      const v = Math.round(this.maxHp * 0.4); this.hp = Math.min(this.maxHp, this.hp + v);
      G.hud.damage(this, v, 'heal'); FX.runeCircle(this.x, this.z, { r: 1.2, dur: 0.8, color: 0x50ff70, follow: this });
      for (let i = 0; i < 20; i++) FX.emit({ x: this.x + rand(-0.5, 0.5), y: rand(0, 1.5), z: this.z + rand(-0.5, 0.5), vy: rand(1, 3), life: 0.8, size: 0.25, color: [0.3, 1, 0.4] });
    } else if (kind === 'mp') {
      const v = Math.round(this.maxMp * 0.4); this.mp = Math.min(this.maxMp, this.mp + v);
      G.hud.damage(this, v, 'mana'); FX.runeCircle(this.x, this.z, { r: 1.2, dur: 0.8, color: 0x50a0ff, follow: this });
      for (let i = 0; i < 20; i++) FX.emit({ x: this.x + rand(-0.5, 0.5), y: rand(0, 1.5), z: this.z + rand(-0.5, 0.5), vy: rand(1, 3), life: 0.8, size: 0.25, color: [0.3, 0.6, 1] });
    } else {
      // 晶石：重置冷却、回蓝，并解除出血 / 灼烧
      this.cool = {};
      this.mp = Math.min(this.maxMp, this.mp + this.maxMp * 0.2);
      this.clearStatus('bleed', 'burn');
      G.hud.damage(this, 0, 'text', '冷却重置 · 净化!');
      FX.pillar(this.x, this.z, { r: 0.9, h: 6, color: 0xc070ff, dur: 0.8 });
    }
  }

  // ---------------- 受击 ----------------
  receive(hb) {
    if (this.invuln > 0 || !this.alive) return false;
    if (this.grab && !hb.grabHit) return false;    // 被抓期间只受抓取方的伤害
    return true;
  }
  interrupt() {
    const a = this.action;
    if (!a) return;
    this.nextSkill = null;
    this.action = null;
    this.trail.active = this.leftTrail.active = false;
    this.model.rotation.set(0, 0, 0);
    a.cleanup?.();
  }
  react(hit) {
    this.counter = null;
    const hb = hit.hb;
    if (hb.grab && hb.grabBy) { this.startGrab(hb.grabBy, hb.grabSocket); return; }
    if (this.grab) return;
    if (this.superArmor > 0) return;
    if (hb.light) return;                // 轻微伤害只掉血不硬直
    this.interrupt();
    this.yaw = yawOf(-hit.kx, -hit.kz);  // 面向攻击来源
    const k = hb.knock ?? 3;
    if (hb.launch || hb.knockdown) {
      this.state = 'down';
      this.vy = hb.launch || 7;
      this.vx = hit.kx * (hb.knock ?? 5); this.vz = hit.kz * (hb.knock ?? 5);
      this.downT = 0;
      this.rig.pose(P.hurt, 20);
    } else {
      this.state = 'hurt';
      this.stunT = hb.stun ?? 0.35;
      this.vx = hit.kx * k; this.vz = hit.kz * k;
      this.rig.pose(P.hurt, 30);
    }
  }
  // 眩晕 / 麻痹开始时打断动作
  onStatus(name) {
    if ((name === 'stun' || name === 'para') && !this.grab && this.alive) {
      this.interrupt();
      if (this.state !== 'down') { this.state = 'stunned'; this.rig.pose(P.hurt, 20); }
    }
  }

  // ---- 抓取（由敌人调用）----
  startGrab(by, socket) {
    this.interrupt();
    this.grab = { by, socket, mash: 0 };
    this.state = 'grabbed';
    this.vx = this.vy = this.vz = 0;
    this.rig.pose(P.hurt, 20);
  }
  /** 释放：v = {x, y, z} 抛出速度；返回挣扎次数（用于减伤） */
  releaseGrab(v = { x: 0, y: 8, z: 0 }) {
    const mash = this.grab ? this.grab.mash : 0;
    this.grab = null;
    this.state = 'down'; this.downT = 0;
    this.vx = v.x; this.vy = v.y; this.vz = v.z;
    this.rig.pose(P.down, 10);
    return mash;
  }

  die() {
    this.alive = false;
    this.counter = null;
    this.grab = null;
    this.state = 'dead';
    this.interrupt();
    this.vy = 6; this.vx = -this.fx * 4; this.vz = -this.fz * 4;
    this.rig.pose(P.down, 10);
  }

  // ---------------- 每帧 ----------------
  update(dt) {
    for (const k in this.cool) if (this.cool[k] > 0) this.cool[k] = Math.max(0, this.cool[k] - dt);
    if (this.invuln > 0) this.invuln -= dt;
    if (this.superArmor > 0) this.superArmor -= dt;
    if (this.buffT > 0) this.buffT -= dt;
    if (this.potCool > 0) this.potCool -= dt;
    if (this.counter && (G.time >= this.counter.until || this.victoryPose)) this.counter = null;
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0 && this.state !== 'attack') this.comboStep = 0; }
    if (this.alive) this.mp = Math.min(this.maxMp, this.mp + this.maxMp * 0.018 * dt);
    this.updateStatus(dt);
    if (this.pendingStyle && !this.action && this.alive) this.changeStyle(this.pendingStyle);

    const controllable = this.alive && G.state === 'battle' && G.cinematic <= 0;
    const dir = controllable ? this.inputDir() : null;
    this.hasMove = !!dir;
    if (dir) this.moveYaw = yawOf(dir.x, dir.z);

    if (controllable && !this.grab && !this.disabled) {
      if (input.wasPressed('Digit1')) this.usePotion('hp');
      if (input.wasPressed('Digit2')) this.usePotion('mp');
      if (input.wasPressed('Digit3')) this.usePotion('crystal');
      if (input.dodgePressed() && !this.cool.dodge && this.y <= .01 && (this.state === 'attack' || this.canAct())) {
        dodge(this, dir);
      } else if (!this.pendingStyle && !tryCounter(this)) {
        const a = this.action;
        const pressed = this.skills.find(sk => input.wasPressed(sk.code));
        // 普攻仍可随时接技。技能收招前的短按会保留到可行动的第一帧。
        if (this.canAct() || this.state === 'attack' || this.state === 'airattack') {
          const key = pressed?.key || this.nextSkill;
          this.nextSkill = null;
          if (key) this.useSkill(key);
        } else if (pressed && a && a.cancel-a.t <= .115) {
          this.nextSkill = pressed.key;
        }
      } else this.nextSkill = null;
    }
    if (this.state === 'stunned' && !this.disabled) this.state = 'idle';

    switch (this.state) {
      case 'idle': {
        if (G.state === 'title') { this.vx = this.vz = 0; this.animIdle(dt); break; }
        if (!controllable) { this.vx = this.vz = 0; this.rig.pose(this.victoryPose ? P.victory : P.idle, 8); break; }
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some((k) => input.wasDoubleTapped(k))) { this.running = true; sfx('dash', 0.5); }
        if (!dir) this.running = false;
        const sp = (this.running ? 8.5 : 5.2) * this.moveMul;
        if (dir) {
          this.turnTo(this.moveYaw, TURN, dt);
          this.vx = dir.x * sp; this.vz = dir.z * sp;
          this.animRun(dt, this.running);
        } else { this.vx = this.vz = 0; this.animIdle(dt); }
        if (input.wasPressed('KeyX') || input.isDown('KeyX')) this.doAttack();
        else if (input.wasPressed('KeyC')) this.tryJump();
        else if (input.wasPressed('KeyZ')) this.backstep();
        if (this.running && Math.random() < dt * 12) { const b = this.fwd(-0.3); FX.smokePuff(b.x, 0.05, b.z, 1, { size: 0.35, shade: 0.45, rise: 0.4, life: 0.5 }); }
        break;
      }
      case 'air': {
        if (controllable) {
          if (dir) { this.turnTo(this.moveYaw, TURN, dt); const sp = this.running ? 7.5 : 4.5; this.vx = dir.x * sp; this.vz = dir.z * sp; }
          if (input.wasPressed('KeyX')) this.doAttack();
        }
        this.rig.pose(this.vy > 0 ? P.jump : P.fall, 10);
        break;
      }
      case 'attack': case 'airattack': case 'skill': case 'backstep': case 'dodge': {
        const a = this.action;
        if (!a) { this.state = 'idle'; break; }
        a.t += dt;
        while (a.fired < a.events.length && a.events[a.fired][0] <= a.t) { a.events[a.fired][1](); a.fired++; if (this.action !== a) break; }
        if (this.action !== a) break;
        a.update && a.update(dt, a.t);
        if (this.action !== a) break;
        if (this.state === 'attack' && !this.pendingStyle && controllable && a.t >= a.cancel) {
          if (this.queued || input.isDown('KeyX') || input.wasPressed('KeyX')) { this.doAttack(); break; }
          if (input.wasPressed('KeyC')) { this.endAction(); this.tryJump(); break; }
          if (input.wasPressed('KeyZ')) { this.endAction(); this.backstep(); break; }
        }
        if (this.state === 'airattack' && !this.pendingStyle && controllable && a.t >= a.cancel && input.wasPressed('KeyX')) { this.doAttack(); break; }
        if (a.t >= a.dur) this.endAction();
        break;
      }
      case 'hurt': {
        this.stunT -= dt;
        this.vx *= Math.exp(-dt * 8); this.vz *= Math.exp(-dt * 8);
        if (this.stunT <= 0) this.state = 'idle';
        break;
      }
      case 'stunned': {
        this.vx *= Math.exp(-dt * 8); this.vz *= Math.exp(-dt * 8);
        const s = Math.sin(G.time * 9) * 0.15;
        this.rig.pose({ ...P.hurt, neck: [s, 0, 0.3], torso: [0, s, -0.2] }, 10);
        if (Math.random() < dt * 6) FX.emit({ x: this.x + rand(-0.3, 0.3), y: this.y + 2.0, z: this.z + rand(-0.3, 0.3), vy: 0.5, life: 0.5, size: 0.22, color: [1, 0.9, 0.3] });
        break;
      }
      case 'grabbed': {
        const g = this.grab;
        if (!g || !g.by.alive) { this.releaseGrab({ x: 0, y: 4, z: 0 }); break; }
        // 连按方向键挣扎（减伤）
        if (controllable && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyX', 'KeyC'].some((k) => input.wasPressed(k))) {
          g.mash++; this.flashT = 0.06; G.hud && g.mash % 3 === 0 && G.hud.damage(this, 0, 'text', '挣扎!');
        }
        if (g.socket) {
          const p = g.socket.getWorldPosition(_v1);
          this.x = p.x; this.z = p.z; this.y = Math.max(0, p.y - 1.1);
        }
        this.vx = this.vy = this.vz = 0;
        this.rig.pose({ ...P.hurt, thighR: [0, 0, 0.4 + Math.sin(G.time * 14) * 0.4], thighL: [0, 0, -0.2 - Math.sin(G.time * 14) * 0.4] }, 20);
        break;
      }
      case 'down': {
        this.vx *= Math.exp(-dt * 2); this.vz *= Math.exp(-dt * 2);
        if (this.y <= 0.001 && this.vy <= 0) {
          this.downT += dt;
          this.vx *= Math.exp(-dt * 8); this.vz *= Math.exp(-dt * 8);
          this.rig.pose(P.down, 16);
          if (this.downT > 0.7) { this.state = 'idle'; this.invuln = 1.0; this.rig.pose(P.idle, 10); }
        } else if (this.vy < 0) this.rig.pose(P.down, 6);
        break;
      }
      case 'dead': {
        this.vx *= Math.exp(-dt * 3); this.vz *= Math.exp(-dt * 3);
        break;
      }
    }

    // 物理
    if (this.state !== 'grabbed') {
      if (this.y > 0 || this.vy > 0) {
        if (!(this.action && this.action.keepY)) this.vy -= GRAV * dt;
        this.y += this.vy * dt;
        if (this.y <= 0) {
          this.y = 0;
          if (this.vy < -6) { sfx('land', 0.6); FX.smokePuff(this.x, 0.05, this.z, 3, { size: 0.5, shade: 0.4, rise: 0.3 }); }
          this.vy = 0;
          if (this.state === 'air') { this.state = 'idle'; this.rig.pose(P.idle, 14); }
          if (this.state === 'airattack' || (this.action && this.action.air && !this.action.keepY && this.state !== 'skill')) this.endAction();
        }
      }
      this.x += this.vx * dt;
      this.z += this.vz * dt;
    }

    // 视觉
    this.rig.update(dt);
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
    this.model.position.y += ((this.rig.targetY || 0) - this.model.position.y) * Math.min(1, dt * 20);
    this.groundGroup.position.set(this.x, 0, this.z);
    const hs = 1 / (1 + this.y * 0.25);
    this.blob.scale.set(hs, hs, 1);
    this.ring.rotation.z += dt * 0.8;
    this.ring.material.opacity = this.alive ? 0.45 + Math.sin(G.time * 3) * 0.1 : 0;
    this.ring.material.color.setHex(this.awaken >= AWAKEN_MAX ? 0xffc040 : this.accent);
    // 围巾飘动（Rig 会把未指定姿势的关节拉回 0，所以在 rig.update 之后覆盖）
    const wind = Math.min(1, Math.hypot(this.vx, this.vz) / 8);
    this.scarf.forEach((s, i) => {
      s.rotation.z = Math.sin(G.time * 7 + i * 0.9) * (0.12 + wind * 0.15) + (this.vy > 0 ? -0.3 : 0.15 + 0.12 * i * (1 - wind));
      s.rotation.y = Math.sin(G.time * 5 + i) * 0.15;
    });
    this.bladePulse.value=G.time;
    this.swordGlow.material.opacity = 0.45 + Math.sin(G.time * 6) * 0.1 + (this.buffT > 0 ? 0.3 : 0);
    const bp = this.bladeBase.getWorldPosition(_v1), tp = this.bladeTip.getWorldPosition(_v2);
    this.trail.update(dt, bp, tp);
    if (this.rage) {
      this.leftTrail.active = this.trail.active && this.offhand.visible;
      if (this.alive && this.trail.active && Math.random()<dt*28) {
        drop(tp.x,tp.y,tp.z,this.fx*.7,rand(-.5,1.2),this.fz*.7,.041,true);
      }
      this.leftTrail.update(dt,this.offhand.localToWorld(_v1.set(.3,0,0)),this.offhand.localToWorld(_v2.set(1.62,0,0)));
    }
    if (this.buffT > 0 && Math.random() < dt * 30) {
      FX.emit({ x: this.x + rand(-0.4, 0.4), y: this.y + rand(0.2, 1.8), z: this.z + rand(-0.4, 0.4), vy: rand(1, 2.5), life: 0.6, size: 0.18, color: this.rage ? [1,.018,.028] : [.23,.8,1] });
    }
    this.root.visible = !(G.state==='battle' && this.invuln > 0 && this.state === 'idle' && Math.floor(G.time * 20) % 2 === 0 && this.invuln < 0.9 && this.alive && !this.noBlink);
  }

  animIdle() {
    const br = Math.sin(G.time * 3.2);
    const p = { ...P.idle };
    p.torso = [0, 0.25, -0.12 + br * 0.03];
    p.shoulderR = [0.15, 0, 0.55 + br * 0.04];
    p._y = -0.07 + br * 0.012;
    if (this.rage) {
      p._y -= .075;
      p.torso = [0,-.16,-.31+br*.045];
      p.shoulderR = [-.53,-.18,.34]; p.handR = [0,-.32,-.92];
      p.shoulderL = [.48,.25,.74]; p.elbowL = [0,0,.67]; p.handL = [0,.21,-1.15];
      p.thighL = [.19,0,-.47]; p.kneeR = [0,0,-.6];
    }
    this.rig.pose(p, 10);
  }
  animRun(dt, running) {
    this.runPhase += dt * (running ? 13 : 9.5);
    const s = Math.sin(this.runPhase), c = Math.cos(this.runPhase);
    const k = running ? 1 : 0.7;
    const p = {
      _y: -0.06 + Math.abs(c) * 0.06 * k - (running ? 0.06 : 0),
      hips: [0, 0, 0], torso: [0, s * 0.15, running ? -0.4 : -0.15], neck: [0, 0, running ? 0.25 : 0.08],
      thighR: [0, 0, s * 0.9 * k + 0.1], kneeR: [0, 0, -0.5 - Math.max(0, -s) * 1.2 * k],
      thighL: [0, 0, -s * 0.9 * k + 0.1], kneeL: [0, 0, -0.5 - Math.max(0, s) * 1.2 * k],
      shoulderR: running ? [0, 0, -0.9] : [0, 0, 0.5 - s * 0.3], elbowR: running ? [0, 0, 0.4] : [0, 0, 0.8], handR: running ? [0, 0, 0.8] : [0, 0, -0.4],
      shoulderL: [0, 0, s * 0.8 * k], elbowL: [0, 0, 0.9],
      coat: [0, 0, running ? 1.0 : 0.35 + Math.abs(s) * 0.1],
    };
    if (this.rage) {
      p.shoulderL = [.4,.25,-.65+s*.25]; p.elbowL = [0,0,.45]; p.handL = [0,.36,-.05];
    }
    this.rig.pose(p, 22);
  }
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
