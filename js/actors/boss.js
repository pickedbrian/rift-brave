// 领主 - 牛头械王（3D 版）
// 模型：Blender GLB（instantiateChar('boss')），左手巨斧、右臂喷火口、背部齿轮、发光关节。
// 招式：巨斧直劈 / 横扫、喷射火焰、抛投、蛮牛冲锋、落雷（二阶段起）、起身冲击波（破韧后）、
//       保护模式（70% / 35%：后跃 + 金色护盾 + 齿轮小机兵 + 20 秒倒计时）。
// 阶段：一 100%~70%；二（保护模式①之后）加入落雷、间隔缩短；三（保护模式②之后）狂暴：全部加速、劈砍后追加横扫、关节红光。
import * as THREE from 'three';
import { G, clamp, rand, addShake, addHitstop } from '../game.js';
import { Actor, hitbox, applyHit, yawOf, angDiff, confine } from '../combat.js';
import * as FX from '../core/fx.js';
import { sfx, setMusicIntensity } from '../core/audio.js';
import { instantiateChar } from '../core/assets.js';
import { BP } from './poses.js';
import { ArmorMarks } from './armor.js';
import { SwordTrail } from '../core/trail.js';
import { spawnGearBot } from './bots.js';
import { spawnBeast } from './beasts.js';

export const BOSS_BARS = 35;
export const BOSS_HP = 70000000;

const PROTECT_AT = [0.7, 0.35];   // 保护模式触发血量
const PROTECT_TIME = 20;          // 限时（秒）
const PROTECT_FAIL_TIME = 15;     // 失败后护盾持续时间
const BOTS_BASE = 24;             // 第一次召唤数量（第二次 +30%）
const FORMATION = ['coil', 'ram', 'coil', 'prism', 'coil', 'ram', 'coil', 'prism'];
const GROGGY_TIME = 4.5;          // 破韧倒地时间
const PROTECT_STUN = 4;           // 护盾被打破后的眩晕时间
const TURN_IDLE = 1.25;           // 待机转身速度（弧度/秒）——绕背有意义
const TURN_WALK = 1.7;
const MIN_GAP = 0.6;              // 两次攻击之间的最短间隔
const ENRAGE_GLOW = new THREE.Color(0xff2a10);

const hud = (fn, ...a) => G.hud && G.hud[fn] && G.hud[fn](...a);

export class Boss extends Actor {
  constructor() {
    super({ team: 'enemy', hp: BOSS_HP, r: 1.8, h: 5.5, mass: 40 });
    this.isBoss = true; this.metal = true; this.solid = true;
    this.name = '领主 - 牛头械王';
    this.maxBreak = 100; this.brk = 0; this.groggy = 0; this.groggyMax = GROGGY_TIME; this.brkIdle = 0;
    this.statusImmune = ['stun', 'para', 'slow'];
    this.state = 'title'; this.action = null; this.think = 1;
    this.cds = {}; this.phase = 1;
    this.visYaw = 0; this.wakeShock = false;
    this.walkPhase = 0; this.gearSpin = 0; this.gearSpeed = 0.8; this.barrelSpin = 0; this.barrelSpeed = 0;
    this.untargetable = true;
    this.shielded = false;
    this.protect = { active: false, timeLeft: 0, botsLeft: 0, total: 0, index: -1, stage: '' };
    this.protectDone = [false, false];
    this.bots = [];
    this.timers = [];      // 游戏时间计时器：{ t, fn, tick? }
    this.ai = true;        // 调试：false 时不主动出招
    this.onPhase = null;   // 可由 main 设置：阶段切换回调 (phase) => {}
    this.home = { x: 0, z: 0, yaw: 0 };
    this.build();
    this.flashMax = 0.32;
  }

  // ---------------- 模型 ----------------
  build() {
    const inst = (this.inst = instantiateChar('boss'));
    this.rig = inst.rig;
    this.model = inst.model;
    this.root.add(inst.root);
    this.mats = inst.mats;
    this.armor = new ArmorMarks(inst);
    const S = (this.sockets = inst.sockets);
    this.headJ = this.rig.joints.head;
    this.gearJ = this.rig.joints.gear;
    this.gunJ = this.rig.joints.gun;
    this.barrels = inst.parts.barrels;
    this.muzzle = S.muzzle;
    this.pipes = [S.pipe0, S.pipe1, S.pipe2, S.pipe3].filter(Boolean);
    // 发光材质（关节、格栅、眼睛）：记录原始自发光，用于呼吸光 / 狂暴变红 / 死亡熄灭
    this.glows = [];
    const seen = new Set();
    inst.root.traverse((o) => {
      const m = o.isMesh && o.material;
      if (!m || !m.emissive || !m.userData.noFlash || seen.has(m)) return;
      seen.add(m);
      const e = m.emissive;
      this.glows.push({ m, e: e.clone(), i: m.emissiveIntensity, eye: m.name === 'B_Eye' });
    });
    // 喷口光晕
    const mkGlow = (color, s) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: FX.tex.glow, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      sp.scale.set(s, s, 1); sp.renderOrder = 21; return sp;
    };
    this.muzzleGlow = mkGlow(0xff6a20, 2.2); this.muzzle.add(this.muzzleGlow);
    this.axeGlow = mkGlow(0xb8a0ff, 3); (S.axeTip || S.fist).add(this.axeGlow);

    this.axeTrail = new SwordTrail(0xff852c, { maxAge: .185, inner: .35, outer: 1.12 });
    this.horns = [S.hornL, S.hornR];
    // 地面：圆形阴影 + 狂暴光环
    this.groundGroup = new THREE.Group();
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 5.5), new THREE.MeshBasicMaterial({ map: FX.tex.shadow, transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.025; this.groundGroup.add(sh); this.blob = sh;
    const aura = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: FX.tex.rune, color: 0xff2a10, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    aura.rotation.x = -Math.PI / 2; aura.position.y = 0.05; this.groundGroup.add(aura); this.aura = aura;

    // 保护模式护盾：菲涅尔金色护罩 + 地面法阵
    this.shieldMat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, alpha: { value: 0 }, hit: { value: 0 }, contact: {value:new THREE.Vector3(1,0,0)}, color: { value: new THREE.Color(0xffc040) } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float time; uniform float alpha; uniform float hit; uniform vec3 contact; uniform vec3 color; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){
          float f = pow(1. - min(1.,abs(dot(normalize(vN), normalize(vV)))), 2.1);
          vec3 n = normalize(vP);
          vec2 uv = vec2(atan(n.z,n.x)*5.092958, asin(clamp(n.y,-1.,1.))*5.7);
          vec2 cell = vec2(1.,1.73205);
          vec2 a = mod(uv,cell) - cell*.5, b = mod(uv+cell*.5,cell)-cell*.5;
          vec2 q = dot(a,a)<dot(b,b) ? a : b;
          float radius = max(abs(q.x),dot(abs(q),vec2(.5,.866025)));
          float hex = smoothstep(.458,.499,radius);
          float wave = .5+.5*cos((uv.y-q.y)*.86-time*3.5);
          float band = pow(wave,10.);
          float d = length(n-contact);
          float ripple = 1.-smoothstep(.01,.091,abs(d-(1.-hit)*1.21));
          float spark = exp(-d*d*12.)*hit;
          float line = (.12+.22*f+.20*band+spark*.97+hit*ripple*1.21)*hex;
          float intensity = .013+f*.72+band*.075+line+spark*.34+ripple*hit*.33;
          gl_FragColor = vec4(color * intensity + vec3(1.,.8,.39)*(line*.3+f*f*.75),alpha);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    });
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1, 72, 48), this.shieldMat);
    this.shield.scale.set(3.6, 4.0, 3.6); this.shield.position.y = 2.6; this.shield.renderOrder = 23; this.shield.visible = false;
    this.groundGroup.add(this.shield);
    const rune = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: FX.tex.rune, color: 0xffc040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    rune.rotation.x = -Math.PI / 2; rune.position.y = 0.06; this.groundGroup.add(rune); this.shieldRune = rune;

    this.rig.snap(BP.idle);
  }

  addToScene(scene) { scene.add(this.root, this.groundGroup, this.axeTrail.mesh); }

  // ---------------- 生命周期 ----------------
  baseReset(x, z, yaw) {
    this.cancelAction();
    this.axeTrail.reset();
    this.clearFlash();
    this.armor.clear();
    this.shieldMat.uniforms.hit.value = this.gearSpin = this.barrelSpin = 0;
    this.muzzleGlow.material.opacity = this.axeGlow.material.opacity = 0;
    this.hp = this.maxHp; this.alive = true; this.brk = 0; this.brkIdle = 0; this.groggy = 0; this.groggyMax = GROGGY_TIME;
    this.phase = 1; this.enraged = false;
    this.x = x; this.z = z; this.y = 0; this.vx = this.vy = this.vz = 0;
    this.yaw = this.visYaw = yaw;
    this.home = { x, z, yaw };
    this.cds = { cleave: 0, sweep: 1.5, flame: 3, grab: 5, charge: 6, lightning: 2, relay: 0 };
    this.protectDone = [false, false];
    this.protect = { active: false, timeLeft: 0, botsLeft: 0, total: 0, index: -1, stage: '' };
    this.setShield(false, true);
    this.clearBots(true);
    this.timers.length = 0;
    this.landingZone = null;
    this.clearStatus();
    this.slowDone = false; this.deathDone = false; this.finalBoom = false; this.deathT = 0;
    this.root.visible = true; this.groundGroup.visible = true;
    for (const g of this.glows) { g.m.emissive.copy(g.e); g.m.emissiveIntensity = g.i; }
    this.aura.material.opacity = 0;
    this.gearSpeed = 0.8; this.barrelSpeed = 0;
    this.invuln = 0;
  }

  /** 战斗开始：从天而降 → 落地砸斧 → 咆哮（约 3 秒不可选中）→ 开打 */
  reset(x = 0, z = 0, yaw = Math.PI) {
    this.baseReset(x, z, yaw);
    this.state = 'intro'; this.introT = 0; this.landed = false; this.roared = false;
    this.y = 18; this.vy = 0;
    this.untargetable = true;
    this.rig.snap(BP.leap);
  }

  /** 标题画面：湖边拄斧站立，不可选中、无 AI */
  setTitle(x = 0, z = 0, yaw = 0) {
    this.baseReset(x, z, yaw);
    this.state = 'title';
    this.untargetable = true;
    this.rig.snap(BP.plant);
    this.model.position.y = BP.plant._y;
  }

  // ---------------- 计时器（游戏时间，受时间缩放 / 命中停顿影响）----------------
  later(t, fn) { const e = { t, fn }; this.timers.push(e); return e; }
  /** 每帧回调 tick(dt, elapsed)，持续 dur 秒后调用 done */
  during(dur, tick, done) { const e = { t: dur, fn: done || (() => {}), tick, el: 0 }; this.timers.push(e); return e; }
  updateTimers(dt) {
    for (let i = 0; i < this.timers.length; i++) {
      const e = this.timers[i];
      if (e.dead) continue;
      e.t -= dt;
      if (e.tick) { e.el += dt; e.tick(dt, e.el); }
      if (e.t <= 0) { e.dead = true; e.fn(); }
    }
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.timers[i].dead) this.timers.splice(i, 1);
  }

  // ---------------- 受击 ----------------
  receive(hb, frame) {
    if (!this.alive || this.untargetable) return false;
    if (this.shielded) {
      // 护盾：攻击无效（每个判定只提示一次，且限制频率）
      if (hb && hb.team === 'player') {
        this._noEff = this._noEff || new WeakSet();
        if (!this._noEff.has(hb) && G.time - (this._noEffT || -9) > 0.12) {
          this._noEffT = G.time;
          hud('damage', this, 0, 'text', '无效');
          this.shieldMat.uniforms.hit.value = 1;
          if (frame) {
            // 用来刀或弹道的实际原点定位护盾波纹，离手后不受英雄走位影响。
            const dx = frame.ox-this.x, dz = frame.oz-this.z, l = Math.hypot(dx,dz);
            const nx = l>.01 ? dx/l : -Math.cos(frame.yaw), nz = l>.01 ? dz/l : Math.sin(frame.yaw);
            const ny = clamp((frame.oy+(hb.blade?.y ?? 1.28)-this.y-2.6)/4,-.7,.84);
            const r = Math.sqrt(1-ny*ny);
            this.shieldMat.uniforms.contact.value.set(nx*r,ny,nz*r);
            const hx=this.x+nx*3.6*r, hy=this.y+2.6+4*ny, hz=this.z+nz*3.6*r;
            FX.sparks(hx,hy,hz,9,[1,.76,.25],6,{dirX:nx*.72,dirZ:nz*.72,up:2});
            FX.flare({x:hx,y:hy,z:hz,size:1.64,size1:.33,color:[1.8,1.2,.28],
              frame:FX.ATLAS.STAR,life:.18,fin:0,rot:hb.blade?.angle ?? .2});
          }
          sfx('hitMetal', 0.4);
        }
        this._noEff.add(hb);
      }
      return false;
    }
    return true;
  }
  react(hit) {
    if (this.groggy > 0 || this.state === 'dead' || this.state === 'protect') return;
    this.brk += hit.hb.brk || 1;
    this.brkIdle = 0;
    if (this.brk >= this.maxBreak) this.breakDown();
  }

  breakDown() {
    this.brk = 0;
    this.groggy = this.groggyMax = GROGGY_TIME;
    this.cancelAction();
    this.state = 'groggy'; this.wakeShock = true;
    this.vx = this.vz = 0;
    this.rig.pose(BP.groggy, 6);
    sfx('break'); sfx('bigBoom', 0.6); addShake(0.6); addHitstop(0.12);
    hud('banner', '破 韧 !', false);
    hud('chat', 'sys', '[系统] 牛头械王被打倒在地！受到伤害提高 50%，注意它起身时的冲击波！');
    const c = this.center;
    FX.explosion(c.x, 3, c.z, 1.2, [1, 0.8, 0.3]);
    if (G.stats) G.stats.breaks = (G.stats.breaks || 0) + 1;
  }

  /** 中断当前招式（清理预警、判定、抓取） */
  cancelAction() {
    const a = this.action;
    this.action = null;
    if (a) (a.cleanup || []).forEach((f) => f());
    this.releaseHeld({ x: -this.fx * 2, y: 6, z: -this.fz * 2 });
    this.barrelSpeed = 0; this.flameOn = false;
    if (this.state === 'attack') this.state = 'idle';
  }
  releaseHeld(v) {
    const p = G.player;
    if (p && p.grab && p.grab.by === this) return p.releaseGrab(v);
    return 0;
  }

  die() {
    if (!this.alive) return;
    this.cancelAction();
    this.alive = false;
    this.state = 'dead';
    this.deathT = 0;
    this.groggy = 0;
    this.setShield(false);
    this.protect.active = false;
    this.timers.length = 0;
    this.landingZone?.cancel();
    this.clearBots(false);
    this.rig.pose(BP.groggy, 4);
    G.timeScale = 0.25;
    sfx('roar', 0.8);
    hud('chat', 'warn', '[系统] 领主 - 牛头械王 被击败了！');
  }

  // ---------------- 工具 ----------------
  speedMul() { return this.phase >= 3 ? 1.3 : this.phase >= 2 ? 1.12 : 1; }
  playerAngle() { const p = G.player; return angDiff(this.yaw, yawOf(p.x - this.x, p.z - this.z)); }
  wp(obj, v = new THREE.Vector3()) { return obj.getWorldPosition(v); }
  /** 喷口朝向（世界）：gun 关节局部 −y */
  nozzleDir(v = new THREE.Vector3()) { this.gunJ.getWorldQuaternion(_q); return v.set(0, -1, 0).applyQuaternion(_q); }
  /** 从 (x,z) 沿 yaw 到场地边缘的距离 */
  edgeDist(x, z, yaw) {
    const b = G.bounds;
    if (!b || !b.r) return 30;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const ox = x - b.cx, oz = z - b.cz, R = b.r - this.r;
    const bb = ox * fx + oz * fz, c = ox * ox + oz * oz - R * R;
    return Math.max(0, -bb + Math.sqrt(Math.max(0, bb * bb - c)));
  }
  clampToArena(x, z, m = 1) {
    const b = G.bounds;
    if (!b || !b.r) return { x, z };
    const dx = x - b.cx, dz = z - b.cz, d = Math.hypot(dx, dz), lim = b.r - m;
    return d > lim ? { x: b.cx + (dx / d) * lim, z: b.cz + (dz / d) * lim } : { x, z };
  }

  startAction(a) {
    this.action = { t: 0, fired: 0, cleanup: [], ...a };
    this.action.events = (a.events || []).sort((p, q) => p[0] - q[0]);
    this.state = 'attack';
    return this.action;
  }
  endAction() {
    const a = this.action;
    if (a) (a.cleanup || []).forEach((f) => f());
    this.action = null;
    this.state = 'idle';
    this.barrelSpeed = 0;
    if (a && a.next) { a.next(); return; }
    const gap = this.phase >= 3 ? rand(0.6, 0.8) : this.phase >= 2 ? rand(0.65, 1.0) : rand(0.8, 1.3);
    this.think = Math.max(MIN_GAP, gap);
  }
  /** 预警（自动随招式中断而取消） */
  tg(o, sector) {
    const t = sector ? FX.sectorTelegraph(o) : FX.telegraph(o);
    if (this.action) this.action.cleanup.push(() => t.cancel());
    return t;
  }
  hb(o) {
    const h = hitbox({ owner: this, ...o });
    if (this.action) this.action.cleanup.push(() => (h.cancelled = true));
    return h;
  }

  // ---------------- AI ----------------
  decide() {
    const p = G.player;
    if (!p || !p.alive) { this.think = 1; return; }
    const d = this.distTo(p), aa = Math.abs(this.playerAngle());
    const cd = this.cds, ph = this.phase;
    const opts = [];
    if (d < 6.8 && aa < 0.55 && cd.cleave <= 0) opts.push(['cleave', 5]);
    if (d < 6.4 && aa < 1.9 && cd.sweep <= 0) opts.push(['sweep', aa > 0.55 ? 6 : 3]);
    if (d > 3.5 && d < 11 && aa < 0.6 && cd.flame <= 0) opts.push(['flame', 3]);
    if (d < 4.3 && aa < 0.7 && cd.grab <= 0) opts.push(['grab', 3]);
    if (d > 8.5 && aa < 0.45 && cd.charge <= 0) opts.push(['charge', 3]);
    if (ph >= 2 && cd.lightning <= 0) opts.push(['lightning', d > 7 ? 5 : 3]);
    if (ph >= 2 && cd.relay <= 0 && G.room?.rods.length) opts.push(['relay', 4]);
    if (d > 6.5) opts.push(['walk', 3]);
    if (!opts.length) {
      if (aa > 0.5) { this.state = 'turn'; this.turnT = 1.6; return; }
      this.state = 'walk'; this.walkT = rand(0.6, 1.2); return;
    }
    let sum = opts.reduce((s, o) => s + o[1], 0), r = Math.random() * sum, pick = opts[0][0];
    for (const o of opts) { r -= o[1]; if (r <= 0) { pick = o[0]; break; } }
    this.doMove(pick);
  }

  doMove(name) {
    switch (name) {
      case 'cleave': return this.atkCleave();
      case 'sweep': return this.atkSweep();
      case 'flame': return this.atkFlame();
      case 'grab': return this.atkGrab();
      case 'charge': return this.atkCharge();
      case 'lightning': return this.atkLightning();
      case 'relay': return this.atkRelay();
      default: this.state = 'walk'; this.walkT = rand(1.0, 1.8);
    }
  }

  /** 调试：强制出招 / 触发机制。name: cleave sweep flame grab charge lightning relay break protect killBots enrage */
  force(name) {
    if (!this.alive) return false;
    if (name === 'killBots') { for (const b of this.bots) if (b.alive) { b.hp = 0; b.die(); } return true; }
    if (name === 'protect') { const i = this.protectDone[0] ? 1 : 0; this.hp = Math.min(this.hp, Math.floor(this.maxHp * PROTECT_AT[i]) - 1); return true; }
    if (name === 'enrage') { this.phase = 3; this.protectDone = [true, true]; this.enrage(); return true; }
    if (name === 'phase2') { this.setPhase(2); this.protectDone[0] = true; return true; }
    if (this.state === 'protect' || this.state === 'intro' || this.state === 'title') return false;
    if (name === 'break') { this.breakDown(); return true; }
    this.cancelAction();
    this.groggy = 0;
    this.state = 'idle';
    this.cds[name] = 0;
    this.doMove(name);
    return true;
  }

  // ---------------- 巨斧直劈：前方长矩形 ----------------
  atkCleave(chained) {
    const sm = this.speedMul();
    this.cds.cleave = 3.2 / sm;
    const wind = chained ? 0.6 : Math.max(0.62, 0.85 / sm);
    const L = 8.2, W = 3.2;
    this.startAction({
      label: '巨斧直劈',
      dur: wind + 1.0 / sm,
      events: [
        [0, () => {
          this.rig.pose(BP.cleaveW, chained ? 10 : 6); sfx('steam', 0.6);
          const o = this.fwd(0.5);
          this.tg({ x: o.x, z: o.z, shape: 'rect', w: L - 0.5, d: W, rot: this.yaw, dur: wind });
          this.gearSpeed = 2.5;
        }],
        [wind, () => {
          this.action.trailEnd = this.action.t + .2;
          this.rig.pose(BP.cleaveH, 26); sfx('swingHeavy', 1.4);
          this.hb({ x0: 0.5, x1: L, zr: W / 2, y0: 0, y1: 4.5, dur: 0.16, delay: 0.05, impact:'slam', blade:{angle:-1.5,y:1.08}, dmg: 62000, knockdown: true, launch: 9, knock: 8, heavy: true, fixed: true });
          FX.slash({ x: this.x, y: 3.4, z: this.z, yaw: this.yaw, a0: 2.0, a1: -0.7, r0: 2.2, r1: 6.4, color: 0xff8a40, dur: 0.34, sweep: 0.1, width: 0.85, core: 1.4, sparks: 8, follow: this, ox: 0.3, oz: -1.0, oy: 3.4 });
        }],
        [wind + 0.1, () => {
          const p = this.fwd(5.4, -0.5);
          FX.shockwave(p.x, p.z, { r1: 3.4, color: 0xff6a30, dur: 0.4 });
          FX.groundCrack(p.x, p.z, { r: 2.6, color: 0xff5a20, dur: 1.8 }); FX.debris(p.x, p.z, 8, { spread: 0.8 });
          FX.sparks(p.x, 0.3, p.z, 22, [1, 0.6, 0.2], 11, { up: 6 });
          FX.smokePuff(p.x, 0.2, p.z, 7, { size: 0.9, shade: 0.3 });
          for (let i = 1; i <= 4; i++) { const q = this.fwd(1.6 * i, -0.4); FX.smokePuff(q.x, 0.1, q.z, 1, { size: 0.6, shade: 0.32, rise: 0.6 }); }
          FX.flashLight(p.x, 1, p.z, 0xff7a30, 30, 0.3, 10);
          sfx('boom', 0.7); sfx('stomp', 0.8); addShake(0.55);
        }],
      ],
    });
    // 狂暴：劈砍后追加一记横扫
    if (this.phase >= 3 && !chained) this.action.next = () => this.atkSweep(true);
  }

  // ---------------- 巨斧横扫：前方大扇形 ----------------
  atkSweep(chained) {
    const sm = this.speedMul();
    this.cds.sweep = 4 / sm;
    const wind = chained ? 0.55 : Math.max(0.6, 0.8 / sm);
    const R = 7.2, ARC = 1.4;
    // 横扫起手时可以小幅转向（扫的就是侧面）
    const p = G.player;
    if (p && !chained) { const d = this.playerAngle(); this.yaw += clamp(d, -0.5, 0.5); }
    this.startAction({
      label: '熔刃横扫',
      dur: wind + 0.95 / sm,
      events: [
        [0, () => {
          this.rig.pose(BP.sweepW, chained ? 12 : 7); sfx('steam', 0.5);
          this.tg({ x: this.x, z: this.z, yaw: this.yaw, r: R, arc: ARC, r0: 1.4, dur: wind }, true);
        }],
        [wind, () => {
          this.action.trailEnd = this.action.t + .3;
          this.rig.pose(BP.sweepH, 10); sfx('swingHeavy', 1.5);
          this.hb({ shape: 'sector', rad: R, r0: 1.4, arc: ARC, y0: 0, y1: 3.2, dur: 0.22, delay: 0.04, blade:{angle:.03,y:1.3}, dmg: 50000, knock: 11, launch: 6, knockdown: true, heavy: true, fixed: true });
          FX.slash({ x: this.x, y: 1.3, z: this.z, yaw: this.yaw, rotX: Math.PI / 2, a0: -1.6, a1: 1.5, r0: 2.6, r1: 7.0, color: 0xff8a40, dur: 0.4, sweep: 0.18, tail: 0.9 });
          FX.slash({ x:this.x,y:1.18,z:this.z,yaw:this.yaw,rotX:1.48,a0:-1.53,a1:1.41,
            r0:3.7,r1:6.62,color:0xff4716,dur:.36,sweep:.19,width:.26,core:.68,sparks:28 });
          this.action.sweepT = 0.3;
          addShake(0.3);
        }],
      ],
      update: (dt) => {
        const a = this.action;
        if (a.sweepT > 0) {
          a.sweepT -= dt;
          const h = this.wp(this.sockets.axeHead, _v);
          if (h.y < 1.2) { FX.sparks(h.x, 0.1, h.z, 3, [1, 0.6, 0.2], 6, { up: 3 }); FX.smokePuff(h.x, 0.05, h.z, 1, { size: 0.6, shade: 0.33, rise: 0.4 }); }
        }
      },
    });
  }

  // ---------------- 喷射火焰：2.5 秒前方锥形，灼烧 + 短眩晕，缓慢追踪 ----------------
  atkFlame() {
    const sm = this.speedMul();
    this.cds.flame = 9 / sm;
    const wind = 0.95 / sm, JET = 2.5;
    const R = 11.5, ARC = 0.3;
    let tgo;
    const a = this.startAction({
      label: '熔炉喷射',
      dur: wind + JET + 0.7,
      events: [
        [0, () => {
          this.rig.pose(BP.flameW, 6); sfx('laserCharge', 0.6); sfx('steam', 0.5);
          tgo = this.tg({ x: this.x, z: this.z, yaw: this.yaw, r: R, arc: ARC, r0: 2.6, dur: wind, color: 0xff5010 }, true);
          this.barrelSpeed = 4;
        }],
        [wind * 0.45, () => this.rig.pose(BP.flame, 8)],
        [wind, () => {
          this.flameOn = true; a.stunned = false; a.sndT = 0;
          a.jet = this.hb({ shape: 'sector', rad: R, r0: 2.6, arc: ARC, y0: 0, y1: 4, dur: JET, hits: 99, interval: 0.25, dmg: 9000, light: true, fixed: true, cx: this.x, cz: this.z, yaw: this.yaw,
            color: [1, 0.5, 0.15], status: { burn: { dur: 4, dps: 6000 } },
            onHit: (tg) => { if (!a.stunned) { a.stunned = true; tg.addStatus('stun', { dur: 0.6 }); } } });
          a.cleanup.push(() => { this.flameOn = false; });
          addShake(0.25);
        }],
        [wind + JET, () => { this.flameOn = false; this.rig.pose(BP.idle, 4); this.barrelSpeed = 0; }],
      ],
      update: (dt, t) => {
        const m = this.wp(this.muzzle, _v);
        if (t < wind) {
          const k = t / wind;
          this.muzzleGlow.material.opacity = Math.max(this.muzzleGlow.material.opacity, k);
          this.barrelSpeed = 4 + k * 26;
          if (Math.random() < 0.5) FX.emit({ x: m.x + rand(-0.3, 0.3), y: m.y + rand(-0.3, 0.3), z: m.z + rand(-0.3, 0.3), vy: rand(0.5, 2), life: 0.3, size: 0.25, color: [1, 0.5, 0.15] });
          // 蓄力期间预警跟随朝向（缓慢）
          this.turnTo(yawOf(G.player.x - this.x, G.player.z - this.z), 0.5 * sm, dt);
          if (tgo) { tgo.mesh.rotation.z = this.yaw; tgo.mesh.position.set(this.x, 0.045, this.z); }
          return;
        }
        if (!this.flameOn) return;
        // 喷射中：缓慢追踪玩家（绕到侧面 / 背后即可躲开）
        const p = G.player;
        if (p && p.alive) this.turnTo(yawOf(p.x - this.x, p.z - this.z), 0.42 * sm, dt);
        if (a.jet) { a.jet.cx = this.x; a.jet.cz = this.z; a.jet.yaw = this.yaw; }
        this.barrelSpeed = 30;
        this.muzzleGlow.material.opacity = 0.9 + Math.random() * 0.1;
        // 视觉方向：沿朝向略微向下，射程与判定一致
        const fx = this.fx, fz = this.fz, dl = Math.hypot(fx, -0.1, fz);
        FX.flameJet(m.x, m.y, m.z, fx / dl, -0.1 / dl, fz / dl, { len: R - 3, spread: 0.26, n: 3, size: 0.9 });
        if ((a.heat ?? 0) <= 0) {
          a.heat = .17;
          const end = this.fwd(R-.95,rand(-.75,.75));
          FX.scorch(end.x,end.z,1.1,1.95,.34);
          FX.sparks(end.x,.16,end.z,5,[1,.37,.06],5,{up:2,dirX:fx,dirZ:fz});
        }
        a.heat -= dt;
        if (Math.random() < 0.3) {
          const k = rand(3, R), s = rand(-0.25, 0.25) * k;
          const gx = this.x + fx * k - fz * s, gz = this.z + fz * k + fx * s;
          FX.emit({ x: gx, y: 0.1, z: gz, vy: rand(1, 2.5), life: rand(0.4, 0.8), size: rand(0.5, 0.8), size1: 0, color: [0.8, 0.3, 0.06], alpha: 0.7 });
        }
        if (Math.random() < 0.1) FX.flashLight(m.x + fx * 3, 1.5, m.z + fz * 3, 0xff7a30, 18, 0.2, 12);
        a.sndT -= dt;
        if (a.sndT <= 0) { a.sndT = 0.45; sfx('fire', 0.8); }
        addShake(0.06);
      },
    });
  }

  // ---------------- 抛投：伸手前短暂停顿 → 抓住 → 举起 → 抛向高空 → 巨斧砸落（连按减伤）----------------
  atkGrab() {
    const sm = this.speedMul();
    this.cds.grab = 10 / sm;
    const pause = 0.6 / sm;
    const a = this.startAction({
      label: '擒拿重摔',
      dur: 99,
      events: [
        [0, () => {
          this.rig.pose(BP.flameW, 5);
          const o = this.fwd(0.8);
          this.tg({ x: o.x, z: o.z, shape: 'rect', w: 4.2, d: 2.8, rot: this.yaw, dur: pause, color: 0xffa020 });
          sfx('steam', 0.4);
          for (const g of this.glows) if (g.eye) g.m.emissiveIntensity = g.i * 2.5;
          a.cleanup.push(() => { for (const g of this.glows) if (g.eye) g.m.emissiveIntensity = g.i; });
        }],
        [pause, () => {
          this.rig.pose(BP.grabW, 22); sfx('dash', 0.8);
          this.vx = this.fx * 8; this.vz = this.fz * 8;
          this.hb({ fixed: true, x0: 0.8, x1: 5, zr: 1.4, y0: 0, y1: 3.2, dur: 0.3, dmg: 4000, grab: true, grabBy: this, grabSocket: this.muzzle,
            onHit: (tg) => { if (tg === G.player && tg.grab && tg.grab.by === this) { a.caught = true; a.ct = 0; } } });
        }],
      ],
      update: (dt, t) => {
        this.vx *= Math.exp(-dt * 6); this.vz *= Math.exp(-dt * 6);
        const p = G.player;
        if (!a.caught) {
          if (t > pause + 0.45 && !a.whiff) { a.whiff = true; this.rig.pose(BP.idle, 4); }
          if (t > pause + 1.3) this.endAction();
          return;
        }
        a.ct += dt;
        if (!a.lifted) { a.lifted = true; this.rig.pose(BP.grabHold, 5); sfx('roar', 0.5); hud('chat', 'sys', '[系统] 被牛头械王抓住了！连按方向键挣扎可以减轻伤害！'); }
        // 抓握中：挤压伤害
        if (!a.held) return this.grabRelease(a, p, dt);
        for (const s of [0.55, 1.1]) if (a.ct >= s && !a['sq' + s]) {
          a['sq' + s] = true;
          if (p.grab) applyHit(this, p, { owner: this, team: 'enemy', dmg: 7000, grabHit: true, light: true, color: [1, 0.6, 0.2] });
          const m = this.wp(this.muzzle, _v); FX.sparks(m.x, m.y, m.z, 8, [1, 0.6, 0.2], 6);
          sfx('hitMetal', 0.6);
        }
        if (a.ct >= 1.25 && !a.thrown) { a.thrown = true; this.rig.pose(BP.grabThrow, 14); }
        if (a.ct >= 1.45) a.held = false;
      },
    });
    a.held = true;
  }
  grabRelease(a, p, dt) {
    if (!a.released) {
      a.released = true;
      // 计算落点：落在斧头砸下的位置（前方约 5.4 m，偏左）
      const tgt = this.clampToArena(this.fwd(5.4, -0.5).x, this.fwd(5.4, -0.5).z, 1.5);
      const vy = 12, g = 34, y0 = p ? p.y : 5;
      const T = (vy + Math.sqrt(vy * vy + 2 * g * y0)) / g;
      // player.js 'down' 状态里水平速度按 e^(−2t) 衰减：v = 2D / (1 − e^(−2T)) 才能落到目标点
      const kk = 2 / (1 - Math.exp(-2 * T));
      const vx = p ? (tgt.x - p.x) * kk : 0, vz = p ? (tgt.z - p.z) * kk : 0;
      const mash = this.releaseHeld({ x: vx, y: vy, z: vz });
      a.redu = Math.min(0.6, mash * 0.06);
      if (a.redu > 0 && p) hud('damage', p, 0, 'text', `挣扎减伤 ${Math.round(a.redu * 100)}%`);
      sfx('swingHeavy', 1.2); sfx('steam', 0.5);
      a.tgt = tgt; a.T = T; a.rt = 0;
      this.rig.pose(BP.cleaveW, 9);
      this.tg({ x: tgt.x, z: tgt.z, shape: 'circle', r: 2.6, dur: Math.max(0.3, T - 0.15) });
      return;
    }
    a.rt += dt;
    if (!a.smash && a.rt >= a.T - 0.22) {
      a.smash = true;
      this.action.trailEnd = this.action.t + .2;
      this.rig.pose(BP.cleaveH, 26); sfx('swingHeavy', 1.4);
      this.hb({ fixed: true, cx: a.tgt.x, cz: a.tgt.z, shape: 'circle', rad: 2.6, y0: -1, y1: 5, dur: 0.4, delay: 0.08, dmg: Math.round(80000 * (1 - a.redu)), knockdown: true, launch: 6, knock: 6, heavy: true });
      this.later(0.12, () => {
        if (!this.alive || this.action !== a) return;
        FX.shockwave(a.tgt.x, a.tgt.z, { r1: 4, color: 0xff6a30, dur: 0.45 });
        FX.groundCrack(a.tgt.x, a.tgt.z, { r: 2.8, color: 0xff5a20, dur: 1.8 }); FX.debris(a.tgt.x, a.tgt.z, 8, { spread: 0.8 });
        FX.sparks(a.tgt.x, 0.3, a.tgt.z, 26, [1, 0.6, 0.2], 12, { up: 6 });
        FX.smokePuff(a.tgt.x, 0.2, a.tgt.z, 9, { size: 1, shade: 0.3 });
        sfx('bigBoom', 0.7); addShake(0.7);
      });
    }
    if (a.smash && a.rt >= a.T + 1.0) this.endAction();
  }

  // ---------------- 蛮牛冲锋：沿预警直线冲到场地边缘（撞墙硬直）----------------
  atkCharge() {
    const sm = this.speedMul();
    this.cds.charge = 11 / sm;
    const wind = 1.0 / sm;
    const p = G.player;
    if (p) this.yaw = yawOf(p.x - this.x, p.z - this.z);
    const edge = this.edgeDist(this.x, this.z, this.yaw);
    const L = Math.min(edge, 24), wall = edge <= 24;
    const yaw = this.yaw;
    const a = this.startAction({
      label: '蛮牛冲锋',
      dur: 99,
      events: [
        [0, () => {
          this.rig.pose(BP.chargeW, 6); sfx('roar', 0.6);
          this.tg({ x: this.x, z: this.z, shape: 'rect', w: L + 2.6, d: 3.4, rot: yaw, dur: wind });
          this.gearSpeed = 5;
        }],
        [wind, () => {
          a.charging = true; a.dist = 0;
          a.hbx = this.hb({ x0: -0.5, x1: 2.6, zr: 1.7, y0: 0, y1: 4.5, dur: 5, dmg: 70000, launch: 11, knockdown: true, knock: 12, heavy: true });
        }],
      ],
      update: (dt) => {
        this.yaw = yaw;
        if (!a.charging) { if (Math.random() < 0.3) { const b = this.fwd(-1.2); FX.smokePuff(b.x, 0.1, b.z, 1, { size: 0.6, shade: 0.35 }); } return; }
        if (a.crashed) {
          a.crashT += dt;
          this.vx *= Math.exp(-dt * 5); this.vz *= Math.exp(-dt * 5);
          if (a.crashT > (wall ? 1.5 : 0.6)) this.endAction();
          return;
        }
        const sp = 22 * Math.sqrt(sm);
        this.vx = this.fx * sp; this.vz = this.fz * sp;
        a.dist += sp * dt;
        this.walkPhase += dt * 16;
        this.animWalk(1.6, 24);
        this.rig.target.torso = [0, 0, -0.8]; this.rig.target.neck = [0, 0, 0.5]; this.rig.target.head = [0, 0, 0.3];
        const b = this.fwd(-1.2);
        if (Math.random() < 0.7) FX.smokePuff(b.x, 0.1, b.z, 1, { size: 0.8, shade: 0.35, vx: -this.fx * 3 });
        if (Math.random() < 0.5) FX.sparks(this.x, 0.1, this.z, 2, [1, 0.6, 0.2], 5, { dirX: -this.fx, dirZ: -this.fz });
        if (a.dist >= L) {
          a.crashed = true; a.crashT = 0;
          a.hbx.cancelled = true;
          if (wall) {
            this.vx = -this.fx * 4; this.vz = -this.fz * 4;
            const f = this.fwd(2.2);
            sfx('bigBoom', 0.9); addShake(1.0);
            FX.explosion(f.x, 2.5, f.z, 1.3);
            for (let i = 0; i < 6; i++) this.later(i * 0.08, () => FX.sparks(f.x, rand(1, 4), f.z, 6, [1, 0.7, 0.3], 7));
            this.rig.pose(BP.groggy, 8);
            this.brk += 18;
            hud('chat', 'sys', '[系统] 牛头械王撞上了场地边缘，陷入短暂硬直！');
          } else {
            this.vx = this.fx * 6; this.vz = this.fz * 6;
            this.rig.pose(BP.idle, 6);
          }
        }
      },
    });
  }

  // ---------------- 落雷：5～8 道闪电落在玩家周围，最后一道追踪 ----------------
  atkLightning() {
    const sm = this.speedMul();
    this.cds.lightning = (this.phase >= 3 ? 9 : 12) / sm;
    const n = this.phase >= 3 ? 8 : 5 + Math.floor(Math.random() * 3);
    const gapT = 0.32 / sm;
    const ev = [
      [0, () => {
        this.rig.pose(BP.summon, 6); sfx('roar', 0.7); sfx('laserCharge', 0.6);
        hud('chat', 'warn', '[系统] 牛头械王高举巨斧，召唤落雷！');
      }],
    ];
    for (let i = 0; i < n; i++) ev.push([0.55 + i * gapT, () => this.strike(i, n)]);
    ev.push([0.55 + n * gapT + 0.3, () => this.rig.pose(BP.idle, 4)]);
    this.startAction({
      label: '连锁落雷',
      dur: 0.55 + (n - 1) * gapT + 1.28,
      events: ev,
      update: (dt, t) => {
        // 排气管与斧尖电火花
        this.axeGlow.material.opacity = Math.min(1, t * 2) * (0.6 + Math.random() * 0.4);
        if (Math.random() < dt * 14 && this.pipes.length) {
          const pp = this.wp(this.pipes[(Math.random() * this.pipes.length) | 0], _v);
          const tip = this.wp(this.sockets.axeTip || this.sockets.fist, _v2);
          FX.arc(pp.x, pp.y, pp.z, tip.x, tip.y, tip.z, { color: 0xb8a0ff, width: 0.07, dur: 0.12, jitter: 0.5 });
        }
      },
    });
    this.action.cleanup.push(() => { this.axeGlow.material.opacity = 0; });
  }
  strike(i, n) {
    const p = G.player;
    if (!p) return;
    const last = i === n - 1;
    let x = p.x, z = p.z;
    if (!last) {
      const ang = rand(0, Math.PI * 2), r = i === 0 ? rand(0, 1.2) : rand(1.5, 4.5);
      x += Math.cos(ang) * r; z += Math.sin(ang) * r;
    }
    ({ x, z } = this.clampToArena(x, z, 1));
    const DUR = 1.0, RAD = 1.9;
    const t = this.tg({ x, z, shape: 'circle', r: RAD, dur: DUR, color: 0x9a70ff });
    const pos = { x, z };
    // 最后一击会跟踪目标，在命中前 0.4 秒锁定。破韧、换阶段、死亡都会撤销待落的雷。
    const rods = G.room.rods, rod = rods[i % rods.length];
    const own = timer => this.action.cleanup.push(() => { timer.dead = true; });
    if (last) own(this.during(.6, (dt) => {
      const p = G.player, mix = 1 - Math.exp(-dt*19);
      pos.x += (p.x-pos.x)*mix; pos.z += (p.z-pos.z)*mix;
      t.mesh.position.set(pos.x,.04,pos.z);
    }));
    own(this.later(.71, () => {
      FX.runeCircle(pos.x,pos.z,{r:RAD*.76,dur:.36,spin:2.5,color:0xb998ff,intensity:.64});
      FX.arc(rod.x,rod.y,rod.z,pos.x,11,pos.z,{color:0x966aff,width:.11,jitter:.48,dur:.23,segs:24});
    }));
    own(this.later(DUR, () => {
      FX.groundCrack(pos.x,pos.z,{r:RAD,color:0x866eff,dur:1.42,glow:.7});
      FX.lightning(pos.x, pos.z, { top: 18, width: 0.55, color: 0xc0b0ff, dur: 0.4 });
      FX.flashLight(pos.x, 3, pos.z, 0xb8a0ff, 60, 0.3, 14);
      FX.shockwave(pos.x, pos.z, { r1: RAD * 1.6, color: 0xb090ff, dur: 0.35 });
      FX.sparks(pos.x, 0.2, pos.z, 18, [0.75, 0.65, 1], 10, { up: 5 });
      sfx('thunder', 0.7); addShake(0.3);
      this.hb({ fixed: true, cx: pos.x, cz: pos.z, shape: 'circle', rad: RAD, y0: 0, y1: 3, dur: 0.12, dmg: 38000, launch: 6, knockdown: true, knock: 4, color: [0.75, 0.6, 1] });
    }));
  }

  // 四根桅杆按顺序给一条地面回路充能。起手即锁线，沿预警两侧都能闪开。
  atkRelay() {
    const rods = G.room.rods;
    const gap = this.enraged ? .57 : .75, wind = this.enraged ? .9 : 1.12;
    this.cds.relay = this.enraged ? 13 : 17;
    const events = [[0, () => { this.rig.pose(BP.summon, 6); sfx('laserCharge', .72); }]];
    rods.forEach((rod,i) => {
      const start = .28 + gap*i, width = 2.1;
      let yaw, length, x, z;
      events.push([start, () => {
        const p = G.player;
        yaw = yawOf(p.x - rod.x, p.z - rod.z);
        length = Math.hypot(p.x - rod.x, p.z - rod.z) + 3;
        x = rod.x + Math.cos(yaw)*length; z = rod.z - Math.sin(yaw)*length;
        this.tg({ shape:'rect', x:rod.x, z:rod.z, w:length, d:width, rot:yaw, dur:wind, color:0x36caff });
        FX.beam(rod.x,rod.y,rod.z,rod.x,.15,rod.z,{color:0x44caff,width:.44,dur:wind,alpha:.55});
        sfx('laserCharge', .25);
      }]);
      events.push([start+wind, () => {
        const color = 0x46cfff;
        FX.beam(rod.x,.6,rod.z,x,.6,z,{width:.68,color,dur:.28});
        for (const side of [-1,1]) {
          const dx = Math.sin(yaw)*side*.63, dz = Math.cos(yaw)*side*.63;
          FX.arc(rod.x+dx,.6,rod.z+dz,x+dx,.6,z+dz,{color,jitter:.38,width:.092,dur:.22,segs:32});
        }
        FX.sparks(x,.35,z,14,[.21,.72,1],7,{up:4});
        FX.flashLight(x,1,z,color,22,.2,7);
        this.hb({fixed:true, cx:rod.x, cz:rod.z, yaw, x0:0, x1:length, zr:width/2, y1:1.25,
          dmg:23500, dur:.135, knock:3, stun:.16, color:[.32,.88,1]});
        sfx('laser',.62); addShake(.13);
      }]);
    });
    this.startAction({ label:'桅杆过载', dur:.98+wind+(rods.length-1)*gap, events });
  }

  // ---------------- 起身冲击波（破韧倒地之后）----------------
  startWake(shock) {
    const RAD = 7.5;
    const a = this.startAction({
      label: shock ? '起身震荡' : '重整',
      dur: shock ? 1.9 : 1.0,
      events: shock ? [
        [0, () => {
          this.rig.pose(BP.wakeUp, 4); sfx('steam', 0.8);
          this.tg({ x: this.x, z: this.z, shape: 'circle', r: RAD, dur: 1.1 });
          this.gearSpeed = 6;
        }],
        [1.1, () => {
          this.rig.pose(BP.roar, 14); sfx('bigBoom', 1); sfx('roar', 1); addShake(0.9);
          this.hb({ shape: 'circle', rad: RAD, y0: 0, y1: 3, dur: 0.15, dmg: 45000, launch: 10, knockdown: true, knock: 14, heavy: true });
          FX.groundCrack(this.x,this.z,{r:RAD,color:0xfe6624,dur:1.9,glow:.68});
          FX.debris(this.x,this.z,18,{spread:4,speed:1.3});
          FX.shockwave(this.x, this.z, { r1: RAD * 1.5, color: 0xff7a30, dur: 0.6 });
          FX.shockwave(this.x, this.z, { r1: RAD, color: 0xffffff, dur: 0.35, alpha: 0.6 });
          FX.smokePuff(this.x, 0.2, this.z, 18, { size: 1.4, speed: 7, shade: 0.28, spread: 3 });
          FX.sparks(this.x, 0.3, this.z, 30, [1, 0.6, 0.2], 13, { up: 6 });
          FX.flashLight(this.x, 1, this.z, 0xff7a30, 60, 0.4, 16);
          for (const pm of this.pipes) { const v = this.wp(pm, _v); FX.smokePuff(v.x, v.y, v.z, 4, { size: 0.8, shade: 0.75, rise: 4, alpha: 0.6 }); }
        }],
      ] : [
        [0, () => { this.rig.pose(BP.roar, 6); sfx('roar', 0.7); }],
      ],
    });
    a.noInterrupt = true;
  }

  // ---------------- 保护模式 ----------------
  startProtect(i) {
    this.cancelAction();
    this.protectDone[i] = true;
    this.groggy = 0; this.brk = 0;
    this.clearStatus();
    this.state = 'protect';
    this.vx = this.vz = 0;
    // 开场护卫和上轮遗留单位不占本次清除名额，回收后再开始计时。
    this.clearBots(false);
    const total = Math.round(BOTS_BASE * (i ? 1.3 : 1));
    this.protect = { active: true, index: i, stage: 'leap', timeLeft: PROTECT_TIME, botsLeft: total, total, spawnedBatches: 0, batchT: 0 };
    this.untargetable = true;
    // 跃回湖边（出生点）
    const from = { x: this.x, z: this.z };
    let to = this.clampToArena(this.home.x, this.home.z, this.r + 0.5);
    this.leap = { t: 0, dur: 1.15, from, to, h: Math.hypot(to.x - from.x, to.z - from.z) > 2 ? 7 : 3 };
    this.rig.pose(BP.leap, 8);
    this.landingZone = FX.telegraph({x:to.x,z:to.z,r:4.5,dur:this.leap.dur,color:0xff7722});
    sfx('jump', 1); sfx('steam', 0.8);
    FX.smokePuff(this.x, 0.1, this.z, 10, { size: 1.0, shade: 0.3, spread: 2 });
    hud('banner', '保护模式', true);
    hud('chat', 'warn', `[系统] 牛头械王展开护盾！20 秒内消灭全部 ${total} 台近卫即可破盾！`);
    this.gearSpeed = 4;
  }

  updateProtect(dt) {
    const pr = this.protect, p = G.player;
    if (pr.stage === 'leap') {
      const L = this.leap;
      L.t += dt;
      const k = Math.min(1, L.t / L.dur);
      this.x = L.from.x + (L.to.x - L.from.x) * k;
      this.z = L.from.z + (L.to.z - L.from.z) * k;
      this.y = 4 * L.h * k * (1 - k);
      if (p) this.turnTo(yawOf(p.x - this.x, p.z - this.z), 3, dt);
      if (k >= 1) {
        this.y = 0;
        this.rig.pose(BP.shield, 10);
        sfx('bigBoom', 0.9); sfx('stomp', 1); addShake(0.8);
        FX.shockwave(this.x, this.z, { r1: 9, color: 0xffc040, dur: 0.6 });
        FX.smokePuff(this.x, 0.2, this.z, 16, { size: 1.3, speed: 6, shade: 0.3, spread: 3 });
        // 落地震开贴身的玩家
        hitbox({ owner: this, shape: 'circle', rad: 4.5, y0: 0, y1: 3, dur: 0.12, dmg: 8000, knock: 10, launch: 5, knockdown: true });
        this.setShield(true);
        this.untargetable = false;
        sfx('cast', 1);
        pr.stage = 'shield'; pr.batchT = 0.6;
      }
      return;
    }
    // 护盾中：缓慢面向玩家，拄斧呼吸
    if (p) this.turnTo(yawOf(p.x - this.x, p.z - this.z), 0.8, dt);
    const b = Math.sin(G.time * 2);
    this.rig.pose({ ...BP.shield, _y: BP.shield._y + b * 0.04, neck: [0, 0, 0.05 - b * 0.05] }, 5);
    if (pr.stage === 'shield') {
      pr.timeLeft = Math.max(0, pr.timeLeft - dt);
      // 3 批从地下钻出
      if (pr.spawnedBatches < 3) {
        pr.batchT -= dt;
        if (pr.batchT <= 0) {
          const per = Math.floor(pr.total / 3), n = pr.spawnedBatches === 0 ? pr.total - per * 2 : per;
          this.spawnBatch(n);
          pr.spawnedBatches++; pr.batchT = 4;
        }
      }
      pr.botsLeft = this.countBotsLeft();
      if (pr.spawnedBatches >= 3 && pr.botsLeft === 0) return this.protectSuccess();
      if (pr.timeLeft <= 0) return this.onProtectFail();
    } else if (pr.stage === 'fail') {
      pr.timeLeft = Math.max(0, pr.timeLeft - dt);
      pr.botsLeft = this.countBotsLeft();
      if (pr.timeLeft <= 0) this.endProtect(false);
    }
  }
  countBotsLeft() {
    const pr = this.protect;
    const spawned = this.bots.length, alive = this.bots.filter((b) => b.alive).length;
    return alive + Math.max(0, (pr.stage === 'shield' ? pr.total : spawned) - spawned);
  }
  countAliveBots() { let n = 0; for (const e of G.enemies) if (e.isGearBot && e.alive) n++; return n; }
  spawnBatch(n) {
    const p = G.player || { x: this.x, z: this.z };
    for (let k = 0; k < n; k++) {
      let x = 0, z = 0;
      for (let tries = 0; tries < 12; tries++) {
        const a = rand(0, Math.PI * 2), r = rand(5, 12);
        ({ x, z } = this.clampToArena(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 1.5));
        if (Math.hypot(x - this.x, z - this.z) > this.r + 2.5 && Math.hypot(x - p.x, z - p.z) > 3) break;
      }
      const type = FORMATION[this.bots.length % FORMATION.length];
      this.bots.push(spawnGearBot(x, z, { owner: this, type, delay: k * 0.07 }));
    }
    sfx('stomp', 0.6); addShake(0.2);
  }
  protectSuccess() {
    const pr = this.protect;
    hud('banner', '护盾破碎!', false);
    hud('chat', 'sys', `[系统] 护盾被打破了！牛头械王陷入眩晕 ${PROTECT_STUN} 秒！`);
    sfx('break', 1); sfx('bigBoom', 0.8); addShake(0.8); addHitstop(0.1);
    const c = { x: this.x, y: 2.6, z: this.z };
    for (let i = 0; i < 40; i++) {
      const a = rand(0, Math.PI * 2), e = rand(-0.6, 1.2), s = rand(6, 14);
      FX.emit({ x: c.x + Math.cos(a) * 3.4, y: c.y + e * 2.5, z: c.z + Math.sin(a) * 3.4, vx: Math.cos(a) * s, vy: rand(2, 8), vz: Math.sin(a) * s, life: rand(0.5, 1.0), size: rand(0.2, 0.45), color: [1, 0.85, 0.35], gravity: 16, drag: 1 });
    }
    FX.shieldShards(c.x,c.y,c.z);
    FX.glowBurst(c.x, c.y, c.z, 9, [1, 0.85, 0.4], 0.3);
    FX.shockwave(this.x, this.z, { r1: 10, color: 0xffc040, dur: 0.6 });
    FX.flashLight(c.x, c.y, c.z, 0xffc040, 80, 0.5, 18);
    this.setShield(false);
    this.endProtect(true);
    pr.success = true;
    if (G.hud && G.hud.questShield) G.hud.questShield();
  }
  // 超时后追加一队近卫，倒计时结束直接进入下阶段。
  onProtectFail() {
    const pr = this.protect;
    pr.stage = 'fail'; pr.timeLeft = PROTECT_FAIL_TIME;
    hud('banner', '械王怒吼!', true);
    hud('chat', 'warn', `[系统] 未能及时消灭机兵！牛头械王召来了援军，护盾将在 ${PROTECT_FAIL_TIME} 秒后解除。`);
    sfx('roar', 1); addShake(0.5);
    FX.burstRing(this.x, 4.5, this.z, { r1: 9, dur: 0.7, color: 0xffa030 });
    this.spawnBatch(8);
    pr.botsLeft = this.countBotsLeft();
  }
  endProtect(stunned) {
    const pr = this.protect;
    pr.active = false; pr.stage = 'done'; pr.timeLeft = 0;
    this.setShield(false);
    this.untargetable = false;
    const newPhase = pr.index + 2;
    if (newPhase > this.phase) this.setPhase(newPhase);
    if (stunned) {
      this.state = 'groggy'; this.wakeShock = false;
      this.groggy = this.groggyMax = PROTECT_STUN;
      this.rig.pose(BP.groggy, 5);
    } else {
      hud('chat', 'sys', '[系统] 牛头械王的护盾解除了！');
      this.state = 'idle'; this.think = 1.0;
      this.rig.pose(BP.roar, 6); sfx('roar', 0.8);
    }
  }
  setPhase(n) {
    this.phase = n;
    if (n === 2) {
      hud('chat', 'warn', '[系统] 天空聚起雷云，牛头械王开始召唤落雷！');
      this.cds.lightning = Math.min(this.cds.lightning || 0, 3);
    }
    if (n >= 3) this.enrage();
    this.onPhase && this.onPhase(n);
  }
  enrage() {
    if (this.enraged) return;
    this.enraged = true;
    hud('banner', '械王狂暴!', true);
    hud('chat', 'warn', '[系统] 牛头械王进入狂暴状态，全身关节过载发红！');
    for (const g of this.glows) if (!g.eye) g.m.emissive.copy(ENRAGE_GLOW);
    this.aura.material.opacity = 0.55;
    setMusicIntensity && setMusicIntensity(1);
    sfx('roar', 1); addShake(0.6);
    FX.shockwave(this.x, this.z, { r1: 10, color: 0xff4020, dur: 0.7 });
  }
  setShield(on, instant) {
    this.shielded = on;
    this.shieldTarget = on ? 1 : 0;
    if (instant) { this.shieldMat.uniforms.alpha.value = this.shieldTarget; this.shield.visible = on; this.shieldRune.material.opacity = on ? 0.7 : 0; }
    if (on) { this.shield.visible = true; this.shieldMat.uniforms.alpha.value = 0; this.clearStatus(); }
  }
  /** 清理开场守兽及护盾机兵（hard = 直接移除；否则播放死亡） */
  clearBots(hard) {
    for (const b of G.enemies) {
      if (!b.isGearBot && !b.isBeast) continue;
      if (hard) { b.alive = false; b.remove = true; b.cancelCast(); }
      else if (b.alive) { b.hp = 0; b.die(); }
    }
    this.bots = [];
  }

  // ---------------- 每帧 ----------------
  update(dt) {
    const p = G.player;
    this.updateTimers(dt);
    for (const k in this.cds) this.cds[k] -= dt;
    // 破韧条自然恢复
    if (this.groggy <= 0) { this.brkIdle += dt; if (this.brkIdle > 3) this.brk = Math.max(0, this.brk - dt * 6); }
    if (!this.shielded && this.alive) this.updateStatus(dt);
    // 保护模式触发
    if (this.alive && !['intro', 'title', 'dead', 'protect'].includes(this.state)) {
      for (let i = 0; i < 2; i++) if (!this.protectDone[i] && this.hp / this.maxHp <= PROTECT_AT[i]) { this.startProtect(i); break; }
    }

    switch (this.state) {
      case 'title': this.animTitle(); break;
      case 'intro': this.updateIntro(dt); break;
      case 'idle': {
        this.vx *= Math.exp(-dt * 6); this.vz *= Math.exp(-dt * 6);
        if (p && p.alive) this.turnTo(yawOf(p.x - this.x, p.z - this.z), TURN_IDLE * this.speedMul(), dt);
        this.animIdle();
        this.think -= dt;
        if (this.think <= 0 && this.ai && p && p.alive && G.state === 'battle') this.decide();
        break;
      }
      case 'turn': {
        this.vx *= Math.exp(-dt * 6); this.vz *= Math.exp(-dt * 6);
        this.turnT -= dt;
        if (p) this.turnTo(yawOf(p.x - this.x, p.z - this.z), TURN_IDLE * this.speedMul(), dt);
        this.walkPhase += dt * 5;
        this.animWalk(0.35, 8);
        this.footstep(0.5);
        if (!p || Math.abs(this.playerAngle()) < 0.3 || this.turnT <= 0) { this.state = 'idle'; this.think = 0.15; }
        break;
      }
      case 'walk': {
        this.walkT -= dt;
        if (!p) { this.state = 'idle'; break; }
        this.turnTo(yawOf(p.x - this.x, p.z - this.z), TURN_WALK * this.speedMul(), dt);
        const sp = 3.4 * this.speedMul();
        const fwdK = Math.max(0, Math.cos(this.playerAngle()));   // 没转过来时放慢
        this.vx = this.fx * sp * (0.3 + 0.7 * fwdK); this.vz = this.fz * sp * (0.3 + 0.7 * fwdK);
        this.walkPhase += dt * 6 * this.speedMul();
        this.animWalk(1, 10);
        this.footstep(1);
        if (this.walkT <= 0 || this.distTo(p) < 4.6) { this.vx = this.vz = 0; this.state = 'idle'; this.think = rand(0.1, 0.35); }
        break;
      }
      case 'attack': {
        const a = this.action;
        if (!a) { this.state = 'idle'; break; }
        a.t += dt;
        while (a.fired < a.events.length && a.events[a.fired][0] <= a.t) { a.events[a.fired][1](); a.fired++; if (this.action !== a) break; }
        if (this.action !== a) break;
        a.update && a.update(dt, a.t);
        if (this.action === a && a.t >= a.dur) this.endAction();
        if (this.state === 'attack' && !a.charging) { this.vx *= Math.exp(-dt * 4); this.vz *= Math.exp(-dt * 4); }
        break;
      }
      case 'groggy': {
        this.vx *= Math.exp(-dt * 6); this.vz *= Math.exp(-dt * 6);
        this.groggy -= dt;
        const b = Math.sin(G.time * 3) * 0.05;
        this.rig.pose({ ...BP.groggy, neck: [0, 0.3, 0.5 + b], head: [0.3 + b, 0, 0.3] }, 5);
        if (Math.random() < dt * 8) { const h = this.wp(this.headJ, _v); FX.sparks(h.x, h.y + rand(-1, 0.5), h.z, 4, [1, 0.9, 0.4], 5); }
        if (Math.random() < dt * 4) FX.smokePuff(this.x + rand(-1, 1), 3, this.z + rand(-1, 1), 1, { size: 0.6, shade: 0.25, rise: 2 });
        if (this.groggy <= 0) { this.groggy = 0; this.startWake(this.wakeShock); }
        break;
      }
      case 'protect': this.updateProtect(dt); break;
      case 'dead': this.updateDeath(dt); break;
    }

    // 物理（意图速度 → 位置；场地边界）
    if (this.state !== 'protect' && this.state !== 'intro' && this.state !== 'dead') {
      this.x += this.vx * dt; this.z += this.vz * dt;
    }
    if (this.state !== 'title' && this.state !== 'intro') confine(this);
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    if (!this.protect.active && this.protect.stage === 'done') this.protect.botsLeft = this.countAliveBots();

    // 视觉
    this.rig.update(dt);
    // 背部齿轮 / 喷口转筒：Rig 每帧会把关节拉回姿势，所以在 rig.update 之后覆盖
    const gTarget = !this.alive ? 0 : this.state === 'protect' ? 4 : this.phase >= 3 ? 5 : this.state === 'attack' ? 2.4 : 0.9;
    this.gearSpeed += (gTarget - this.gearSpeed) * Math.min(1, dt * 1.5);
    this.gearSpin += this.gearSpeed * dt;
    if (this.gearJ) this.gearJ.rotation.x = this.gearSpin;
    this.barrelSpin += this.barrelSpeed * dt;
    if (this.barrels) this.barrels.rotation.y = this.barrelSpin;
    if (!this.flameOn && this.state !== 'attack') this.muzzleGlow.material.opacity *= Math.exp(-dt * 4);
    else if (!this.flameOn) this.muzzleGlow.material.opacity *= Math.exp(-dt * 1.5);

    this.visYaw += angDiff(this.visYaw, this.yaw) * Math.min(1, dt * 14);
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.visYaw;
    this.model.position.y += ((this.rig.targetY || 0) - this.model.position.y) * Math.min(1, dt * 10);
    this.groundGroup.position.set(this.x, 0, this.z);
    this.armor.update(dt);
    const action = this.action, trail = this.axeTrail;
    trail.active = !!action && action.t < action.trailEnd;
    if (trail.active || trail.n) {
      trail.setColor(this.enraged ? 0xff3417 : 0xff892c);
      trail.update(dt, this.wp(this.sockets.fist, _v), this.wp(this.sockets.axeHead, _v2));
    }
    if (action?.charging && !action.crashed) {
      for (const horn of this.horns) {
        const v = this.wp(horn, _v);
        FX.streak(v.x,v.y,v.z,-this.fx*20,.22,-this.fz*20,.18,.126,[2,.53,.06],{gravity:0,len:.08});
        FX.flare({ x:v.x, y:v.y, z:v.z, frame:FX.ATLAS.STAR, size:.84, life:.09, color:[1,.49,.18] });
      }
    }
    const hs = 1 / (1 + this.y * 0.08); this.blob.scale.set(hs, hs, 1);
    this.aura.rotation.z += dt * 1.5;
    // 护盾淡入淡出
    const su = this.shieldMat.uniforms;
    su.time.value = G.time;
    su.alpha.value += ((this.shieldTarget || 0) - su.alpha.value) * Math.min(1, dt * 4);
    su.hit.value *= Math.exp(-dt * 8);
    this.shield.visible = su.alpha.value > 0.01;
    this.shield.position.y = 2.6 + this.y;
    this.shieldRune.material.opacity = su.alpha.value * 0.45;
    this.shieldRune.rotation.z += dt * 0.6;
    // 关节呼吸光
    if (this.alive) {
      const pulse = 0.85 + Math.sin(G.time * 4) * 0.2 + (this.phase >= 3 ? 0.4 : 0);
      for (const g of this.glows) if (!g.eye) g.m.emissiveIntensity = g.i * pulse;
    }
    // 排气管冒烟；狂暴时背部齿轮冒火
    if (this.alive && this.pipes.length && Math.random() < dt * (this.phase >= 3 ? 14 : 6)) {
      const pm = this.wp(this.pipes[(Math.random() * this.pipes.length) | 0], _v);
      FX.emitSmoke({ x: pm.x, y: pm.y, z: pm.z, vx: rand(-0.4, 0.4), vy: rand(2, 3.5), vz: rand(-0.3, 0.3), life: rand(1.2, 2), size: 0.5, size1: 2.2, color: [0.75, 0.73, 0.72], alpha: 0.45, drag: 0.6 });
      if (Math.random() < 0.3) FX.emit({ x: pm.x, y: pm.y, z: pm.z, vy: 3, life: 0.4, size: 0.2, color: [1, 0.6, 0.2] });
    }
    if (this.alive && this.phase >= 3 && this.gearJ && Math.random() < dt * 20) {
      const gp = this.wp(this.gearJ, _v);
      FX.emit({ x: gp.x + rand(-0.8, 0.8), y: gp.y + rand(-0.8, 0.8), z: gp.z + rand(-0.8, 0.8), vx: -this.fx * 1.5, vy: rand(1.5, 3.5), vz: -this.fz * 1.5, life: rand(0.4, 0.7), size: rand(0.4, 0.7), size1: 0, color: [1, 0.4, 0.08] });
    }
    // 保护模式中桅杆 / 护盾电光
    if (this.shielded && Math.random() < dt * 3 && this.pipes.length) {
      const pm = this.wp(this.pipes[(Math.random() * this.pipes.length) | 0], _v);
      const a = rand(0, Math.PI * 2);
      FX.arc(pm.x, pm.y, pm.z, this.x + Math.cos(a) * 3.4, rand(2, 5), this.z + Math.sin(a) * 3.4, { color: 0xffd060, width: 0.05, dur: 0.12, jitter: 0.4 });
    }
    if (this.alive && this.hp / this.maxHp < 0.5 && Math.random() < dt * 3) {
      const c = this.wp(this.rig.joints.torso, _v);
      FX.sparks(c.x + rand(-1, 1), c.y + rand(0, 2), c.z + rand(-1, 1), 4, [1, 0.8, 0.3], 5);
    }
  }

  footstep(vol) {
    if (this.walkPhase % Math.PI < 0.15 && !this.stepped) {
      this.stepped = true;
      sfx('land', 1.2 * vol); addShake(0.06 * vol);
      FX.smokePuff(this.x, 0.05, this.z, 2, { size: 0.6, shade: 0.35, rise: 0.3 });
    }
    if (this.walkPhase % Math.PI > 0.5) this.stepped = false;
  }

  updateIntro(dt) {
    this.introT += dt;
    if (!this.landed) {
      this.vy -= 40 * dt; this.y = Math.max(0, this.y + this.vy * dt);
      if (this.y === 0) {
        this.landed = true; this.landT = 0; this.vy = 0;
        this.rig.pose(BP.cleaveH, 30);
        sfx('bigBoom', 1); sfx('stomp', 1.2); addShake(1.2);
        FX.shockwave(this.x, this.z, { r1: 14, color: 0xff7a30, dur: 0.8 });
        FX.groundCrack(this.x, this.z, { r: 5, color: 0xff5a20, dur: 2.4 }); FX.debris(this.x, this.z, 16, { spread: 2, speed: 1.4 });
        FX.smokePuff(this.x, 0.2, this.z, 26, { size: 1.6, speed: 7, shade: 0.3, spread: 3 });
        FX.sparks(this.x, 0.2, this.z, 40, [1, 0.6, 0.2], 14, { up: 7 });
        FX.flashLight(this.x, 2, this.z, 0xff7a30, 80, 0.6, 18);
      }
      return;
    }
    this.landT += dt;
    if (this.landT > 0.8 && !this.roared) {
      this.roared = true; this.rig.pose(BP.roar, 6); sfx('roar', 1.2); addShake(0.5);
      for (const [type, forward, side] of [['cat', 5.8, -3.25], ['bull', 4.85, 0], ['cat', 5.8, 3.25]]) {
        const spot = this.fwd(forward, side);
        spawnBeast(spot.x, spot.z, type, Math.sign(side) || 1);
      }
      hud('chat', 'norm', '[提示] 避开猫妖的青绿扑击圈和牛头兵的橙色扇区。攻击可打断蓄力。');
      hud('showBoss', true);
      const h = this.wp(this.headJ, _v);
      FX.burstRing(h.x, h.y, h.z, { r1: 9, dur: 0.7, color: 0xff6030 });
      this.gearSpeed = 8;
      for (const pm of this.pipes) { const v = this.wp(pm, _v); FX.smokePuff(v.x, v.y, v.z, 5, { size: 0.8, shade: 0.75, rise: 4, alpha: 0.6 }); }
    }
    if (this.landT > 2.4) { this.state = 'idle'; this.untargetable = false; this.think = 0.8; this.rig.pose(BP.idle, 4); }
  }

  updateDeath(dt) {
    this.deathT += dt / Math.max(0.25, G.timeScale);
    if (this.deathT > 0.2 && this.deathT < 3.2 && Math.random() < 0.18) {
      const js = ['shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'kneeL', 'kneeR', 'neck', 'hips'];
      const j = this.rig.joints[js[(Math.random() * js.length) | 0]];
      const v = this.wp(j, _v);
      FX.explosion(v.x, v.y, v.z, rand(0.5, 1.0));
      sfx('boom', 0.6); addShake(0.4);
    }
    if (this.deathT > 1.2 && G.timeScale < 1 && !this.slowDone) { this.slowDone = true; G.timeScale = 1; this.rig.pose(BP.dead, 2.5); }
    if (this.deathT > 3.2 && !this.finalBoom) {
      this.finalBoom = true;
      const c = this.wp(this.rig.joints.torso, _v);
      FX.explosion(c.x, c.y, c.z, 2.2); sfx('bigBoom', 1.2); addShake(1);
      hud('flash', 0.6);
      for (const g of this.glows) { g.m.emissive.setHex(0x000000); }
    }
    if (this.deathT > 3.8) this.deathDone = true;
  }

  // ---------------- 程序化动画 ----------------
  animIdle() {
    const b = Math.sin(G.time * 2.2);
    this.rig.pose({ ...BP.idle, _y: -0.05 + b * 0.04, torso: [0, 0.1, -0.28 + b * 0.03], neck: [0, 0, 0.12 - b * 0.04], shoulderR: [-0.15, 0, 0.55 + b * 0.05], shoulderL: [0.15, 0, 0.35 + b * 0.05] }, 6);
  }
  animTitle() {
    if (this.inspecting) { this.animIdle(); return; }
    const b = Math.sin(G.time * 1.6);
    this.rig.pose({ ...BP.plant, _y: BP.plant._y + b * 0.03, torso: [0, 0, -0.05 + b * 0.02], neck: [0, 0, b * 0.03] }, 4);
  }
  /** 行走：左手保持持斧（与 idle 相同的握姿），右臂摆动 */
  animWalk(mult, speed = 10) {
    const s = Math.sin(this.walkPhase), c = Math.cos(this.walkPhase);
    this.rig.pose({
      _y: -0.1 + Math.abs(c) * 0.12 * mult, torso: [0, s * 0.1, -0.33], neck: [0, 0, 0.16], head: [0, 0, 0.05],
      thighR: [0, 0, s * 0.55 * mult + 0.1], kneeR: [0, 0, -0.5 - Math.max(0, -s) * 0.8 * mult],
      thighL: [0, 0, -s * 0.55 * mult + 0.1], kneeL: [0, 0, -0.5 - Math.max(0, s) * 0.8 * mult],
      footR: [0, 0, 0.3], footL: [0, 0, 0.3],
      shoulderR: [-0.15, 0, 0.5 - s * 0.3 * mult], elbowR: [0, 0, 0.8],
      shoulderL: [0.15, 0, 0.38 + s * 0.12 * mult], elbowL: [0, 0, 0.9], fist: [0, 0, 0],
      cloth: [0, 0, 0.15 + Math.abs(s) * 0.15],
    }, speed);
  }
}

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
