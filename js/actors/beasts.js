// 开场守兽。两只猫妖从不同侧接近，轮流扑击。牛头兵向前压制。
import * as THREE from 'three';
import { G, addShake, clamp, lerp } from '../game.js';
import { Actor, hitbox, yawOf, confine } from '../combat.js';
import { instantiateChar } from '../core/assets.js';
import * as FX from '../core/fx.js';
import { sfx } from '../core/audio.js';

const TYPES = {
  cat: { name: '夜爪猫妖', hp: 225000, r: .69, h: 1.36, mass: .86, speed: 5.6,
    color: 0x41ffce, range: 5.8, wind: .54, flight: .32, radius: 1.37, recovery: .54, cd: 2.6 },
  bull: { name: '铸甲牛头兵', hp: 480000, r: .9, h: 2.76, mass: 2.6, speed: 3.25,
    color: 0xff652e, range: 3.35, wind: 1.04, flight: 0, radius: 3.85, arc: .87, recovery: .83, cd: 2.1 },
};
const sides = ['L', 'R'];
const v = new THREE.Vector3();
const shadowGeometry = new THREE.PlaneGeometry(2.85, 2.1).rotateX(-Math.PI/2);
let shadowMaterial;

class Beast extends Actor {
  constructor(x, z, type, flank) {
    const spec = TYPES[type];
    super({ team: 'enemy', x, z, hp: spec.hp, r: spec.r, h: spec.h, mass: spec.mass });
    this.isBeast = true;
    this.type = type;
    this.cat = type === 'cat';
    this.spec = spec;
    this.name = spec.name;
    this.tint = FX.rgb(spec.color);
    this.flank = flank;
    this.phase = flank * 1.4;
    this.cool = this.cat && flank > 0 ? 2.26 : 1.12;
    const preview = G.state === 'title';
    this.state = preview ? 'chase' : 'spawn';
    this.t = preview ? 0 : .55;
    this.ghost = !preview;
    this.faceTo(G.player);

    const inst = instantiateChar(type);
    this.model = inst.model;
    this.root.add(inst.root);
    this.j = inst.rig.joints;
    this.sockets = inst.sockets;
    this.mats = inst.mats;
    this.materials = new Set();
    this.root.traverse(o => {
      if (!o.isMesh) return;
      this.materials.add(o.material);
      if (o.material.name === type+'_Iris') this.iris = o.material;
    });
    shadowMaterial ??= new THREE.MeshBasicMaterial({ map: FX.tex.shadow, transparent: true, depthWrite: false });
    this.shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    G.scene.add(this.root, this.shadow);
    if (!preview) this.y = 2.8;
    this.animate(0, false);
  }

  removeFromScene() {
    this.cancelCast();
    this.root.removeFromParent();
    this.shadow.removeFromParent();
    for (const m of this.materials) m.dispose();
  }

  receive() { return this.alive && this.state !== 'spawn'; }

  cancelCast() {
    if (this.cast) {
      this.cast.warning.cancel();
      if (this.cast.hb) this.cast.hb.cancelled = true;
      this.cast = null;
    }
    this.anchored = this.ghost = false;
  }

  react({ hb, kx, kz }) {
    this.cancelCast();
    this.cool = Math.max(.85, this.cool);
    const knock = (hb.knock ?? 2.5) * (this.cat ? 1 : .64);
    this.vx = kx * knock;
    this.vz = kz * knock;
    if (hb.launch || hb.knockdown || this.y > .01) {
      this.state = 'air';
      this.vy = hb.launch || 4;
    } else {
      this.state = 'hurt';
      this.t = hb.stun ?? .32;
    }
  }

  die(hit) {
    if (!this.alive) return;
    this.alive = false;
    this.cancelCast();
    this.state = 'dying';
    this.t = .52;
    this.vy = 4;
    if (hit?.att?.team === 'player' && G.stats) G.stats.ko++;
    const c = this.center;
    FX.sparks(c.x, c.y, c.z, 12, this.tint, 5, { up: 4 });
    sfx('hit', .55);
  }

  chase(dt, p) {
    this.vx = this.vz = 0;
    if (!p.alive || this.disabled || G.state !== 'battle') return;
    const { speed, range } = this.spec;
    const dx = p.x-this.x, dz = p.z-this.z, d = Math.hypot(dx, dz);
    this.cool -= dt;
    if (d <= range && this.cool <= 0 && (!this.cat || !G.enemies.some(e =>
      e !== this && e.type === 'cat' && e.cast))) {
      this.startCast(p);
      return;
    }
    // 猫妖退出近身范围后沿切线绕行，牛头兵留在重拳距离内。
    const offset = this.cat ? 3.65 : 2.05;
    const approach = clamp((d-offset)*.71, -.7, 1);
    const side = this.cat ? this.flank * (d > range ? .26 : .71) : 0;
    const rate = speed*this.moveMul / Math.max(.01, d*Math.max(1, Math.hypot(approach, side)));
    this.vx = (dx*approach - dz*side)*rate;
    this.vz = (dz*approach + dx*side)*rate;
    this.turnTo(d > range ? yawOf(this.vx,this.vz) : yawOf(dx,dz), 6.4, dt);
  }

  startCast(p) {
    this.faceTo(p);
    this.vx = this.vz = 0;
    this.anchored = true;
    this.state = 'wind';
    const { wind, flight, radius, arc, color } = this.spec;
    this.t = wind;
    const { x, z } = this.cat ? p : this;
    const zone = { x, z, r: radius, color, dur: wind+flight, hold: .09 };
    const warning = this.cat ? FX.telegraph(zone) : FX.sectorTelegraph({ ...zone, arc, yaw: this.yaw });
    // 固定目标点。前爪落在圆心，身体落后约一米，避免把原地站立的玩家推出判定。
    const travel = this.cat ? Math.max(0, this.distTo(p) - 1.12) : 0;
    this.cast = { label:this.cat ? '夜爪扑击' : '双拳震地', x, z, yaw: this.yaw, startX: this.x, startZ: this.z, travel, warning, pulse: 0 };
    if (this.cat) sfx('hiss', .47);
    else sfx('roar', .35);
  }

  charge(dt) {
    const a = this.cast;
    if ((a.pulse -= dt) <= 0) {
      a.pulse = .064;
      for (const side of sides) {
        this.sockets[(this.cat ? 'eye' : 'fist')+side].getWorldPosition(v);
        FX.flare({ x:v.x, y:v.y, z:v.z, frame:FX.ATLAS.STAR, size:this.cat ? .31 : .76, life:.1, color:this.tint });
        if (!this.cat) FX.sparks(v.x, v.y, v.z, 2, this.tint, 1.7, { up:2 });
      }
    }
    if (this.t > 0) return;
    if (this.cat) {
      this.state = 'leap';
      this.ghost = true;
      this.t += this.spec.flight;
      FX.smokePuff(this.x, .12, this.z, 4, { size:.38, shade:.35 });
      sfx('dash', .74);
    } else this.impact();
  }

  leap() {
    const a = this.cast;
    const u = clamp(1 - this.t/this.spec.flight, 0, 1);
    this.x = a.startX + this.fx*a.travel*u;
    this.z = a.startZ + this.fz*a.travel*u;
    this.y = 4*u*(1-u)*(.58+.105*a.travel);
    for (const side of sides) {
      this.sockets['paw'+side].getWorldPosition(v);
      FX.streak(v.x, v.y, v.z, -this.fx*5, .2, -this.fz*5, .13, .048, this.tint, { gravity:0 });
    }
    if (this.t <= 0) this.impact();
  }

  impact() {
    const { x, z, yaw } = this.cast;
    const { radius, arc, color, recovery, cd } = this.spec;
    const common = { owner:this, fixed:true, cx:x, cz:z, yaw, rad:radius, dur:.09, color:this.tint };
    if (this.cat) {
      this.cast.hb = hitbox({ ...common, shape:'circle', blade:{angle:-1.57+this.flank*.72,y:.86}, y1:1.45, dmg:6200, knock:2.3, stun:.16,
        status:{ bleed:{ dur:2.1, dps:1350, maxStacks:2 } } });
      for (const s of [-1,1]) {
        for (let i=-1; i<=1; i++) {
          const q = this.fwd(.12, i*.148);
          FX.slash({ x:q.x, y:.86, z:q.z, yaw, rotX:s*.72, r0:.78, r1:1.46,
            a0:1.19, a1:-1, dur:.29, sweep:.095, width:.31, color, sparks:3 });
        }
      }
      for (const s of [-1,1]) {
        const start=this.fwd(.42,.5*s), end=this.fwd(1.27,-.38*s);
        FX.beam(start.x,.83,start.z,end.x,.058,end.z,{width:.091,color,dur:.21});
        FX.streak(end.x,.086,end.z,this.fx*3,.62,this.fz*3,.2,.042,this.tint,{gravity:8});
      }
      FX.shockwave(x, z, { r0:.1, r1:radius, dur:.24, color });
      sfx('swing', 1);
    } else {
      this.cast.hb = hitbox({ ...common, shape:'sector', impact:'slam', blade:{angle:-1.53,y:.61}, arc, y1:1.12, dmg:13500, heavy:true, knock:10, stun:.39 });
      const q = this.fwd(1.23);
      FX.groundCrack(q.x, q.z, { r:1.7, color, dur:1.37 });
      FX.debris(q.x, q.z, 10, { spread:.76, speed:.82, size:.64 });
      FX.slash({ x, y:.09, z, yaw, rotX:Math.PI/2, r0:1.55, r1:radius,
        a0:-arc, a1:arc, color, crescent:true, dur:.31, width:.56 });
      for (let i=-3; i<=3; i++) {
        const th = yaw+arc*i/3.5, dx = Math.cos(th), dz = -Math.sin(th);
        FX.streak(x+dx, .12, z+dz, dx*10, 1.45, dz*10, .27, .12, this.tint, { gravity:5 });
        FX.sparks(x+dx*1.35, .13, z+dz*1.35, 4, this.tint, 6, { up:3, dirX:dx, dirZ:dz });
      }
      FX.smokePuff(q.x, .09, q.z, 6, { size:.62, shade:.31 });
      sfx('stomp', .95);
      addShake(.21);
    }
    FX.flashLight(x, .7, z, color, this.cat ? 9 : 23, .18, 5);
    this.state = 'recover';
    this.ghost = this.anchored = false;
    this.t = recovery;
    this.cool = cd;
  }

  update(dt) {
    this.updateStatus(dt);
    this.t -= dt;
    const p = G.player;
    if (this.cast && (this.disabled || !p.alive)) {
      this.cancelCast();
      this.state = this.y > 0 ? 'air' : 'chase';
      this.cool = 1;
    }
    switch (this.state) {
      case 'spawn': {
        const u = Math.max(0, this.t/.55);
        this.y = 2.8*u*(2-u);
        if (u === 0) {
          this.state = 'chase';
          this.ghost = false;
          FX.smokePuff(this.x, .07, this.z, 4, { size:.5, shade:.33 });
          FX.shockwave(this.x, this.z, { r1:1.18, color:this.spec.color, dur:.31 });
          sfx('land', .68);
        }
        break;
      }
      case 'chase': this.chase(dt, p); break;
      case 'wind': this.charge(dt); break;
      case 'leap': this.leap(); break;
      case 'recover':
        if (this.t <= 0) { this.cancelCast(); this.state = 'chase'; }
        break;
      case 'hurt':
        this.vx *= Math.exp(-8*dt);
        this.vz *= Math.exp(-8*dt);
        if (this.t <= 0) this.state = 'chase';
        break;
      case 'air':
      case 'dying':
        this.vy -= 28*dt;
        this.y = Math.max(0, this.y + this.vy*dt);
        if (this.alive && !this.y && this.vy < 0) {
          this.vy = 0;
          this.state = 'hurt';
          this.t = .32;
          FX.smokePuff(this.x, .08, this.z, 3, { size:.41 });
        } else if (!this.alive && this.t <= 0) {
          FX.smokePuff(this.x, .24, this.z, 6, { size:.62, shade:.24 });
          FX.sparks(this.x, .3, this.z, 16, this.tint, 4, { up:3 });
          this.remove = true;
        }
        break;
    }
    this.x += this.vx*dt;
    this.z += this.vz*dt;
    confine(this);
    this.animate(dt, this.state === 'chase' && Math.hypot(this.vx,this.vz) > .25);
  }

  animate(dt, moving) {
    const j = this.j, time = G.time + this.flank;
    const speed = Math.hypot(this.vx, this.vz);
    if (moving) this.phase += dt*speed*(this.cat ? 3.1 : 3.6);
    const stride = moving ? Math.sin(this.phase) : 0;
    const wind = this.state === 'wind' ? clamp(1-this.t/this.spec.wind, 0, 1) : 0;
    const hit = this.state === 'recover' ? Math.min(1, this.t/this.spec.recovery*1.32) : 0;
    const hurt = this.state === 'hurt' || this.state === 'air' ? 1 : 0;
    const breath = Math.sin(time*3.1);
    const mix = dt ? 1-Math.exp(-dt*22) : 1;
    this.root.position.set(this.x,this.y,this.z);
    this.root.rotation.y = this.yaw;
    this.model.rotation.z = this.alive ? (this.state === 'air' ? .49 : 0) : 1.3*(1-this.t/.52);
    this.model.scale.setScalar(this.alive ? 1 : clamp(this.t/.22, 0, 1));
    this.shadow.position.set(this.x,.035,this.z);
    this.shadow.rotation.y = this.yaw;
    this.shadow.scale.setScalar(this.model.scale.x/(1+this.y*.27));
    this.iris.emissiveIntensity = (this.cat && G.state === 'title' ? .38 : 1.47) + .09*breath + wind*2.4;
    j.head.rotation.y = .09*Math.sin(time*1.7)*(1-wind);
    if (this.cat) {
      const leap = this.state === 'leap' ? 1 : 0;
      const crouch = Math.min(1, wind*1.55) + .57*hit;
      j.body.position.y = .84 + .032*Math.abs(stride) + .009*breath - .16*crouch;
      j.body.rotation.z = lerp(j.body.rotation.z, -.12*crouch + .24*hurt +
        leap*(this.t/this.spec.flight-.5)*.74, mix);
      j.head.rotation.z = -.07+.041*breath + .18*crouch;
      j.jaw.rotation.z = -.052 - .27*(wind+leap) - .035*breath;
      j.tail.rotation.y = .36*Math.sin(time*2.4) + .18*stride;
      j.tail.rotation.z = .37*leap-.21*crouch+.08*breath;
      j.tailMid.rotation.y = .52*Math.sin(time*2.4-.7);
      j.tailTip.rotation.z = .35*Math.cos(time*3.2-1);
      j.tailTip.rotation.y = .62*Math.sin(time*2.4-1.26);
      for (const side of sides) {
        const s = side === 'L' ? -1 : 1, step = s*stride;
        j['ear'+side].rotation.x = s*(.07 + .36*(wind+leap) + .11*Math.sin(time*4+s));
        j['arm'+side].rotation.z = lerp(j['arm'+side].rotation.z, .56*step-.48*crouch+leap*1.09, mix);
        j['wrist'+side].rotation.z = .82*crouch - .51*Math.max(0,step) + .34*leap;
        j['paw'+side].rotation.z = -.34*crouch - .49*leap - .26*step;
        j['leg'+side].rotation.z = lerp(j['leg'+side].rotation.z, -.56*step+.32*crouch-.68*leap, mix);
        j['ankle'+side].rotation.z = -.62*crouch + .48*Math.max(0,step);
        j['heel'+side].rotation.z = .3*crouch + .27*step;
      }
    } else {
      // 先抬臂，最后约 0.18 秒挥下，接触地面时停住再拔拳。
      const lift = Math.min(1, wind*1.67)*clamp((1-wind)/.18,0,1);
      const slam = hit + clamp((wind-.82)/.18,0,1);
      j.body.position.y = 1.09 + .046*Math.abs(stride) - .21*slam;
      j.chest.rotation.z = -.081 + .034*breath + .31*lift - .64*slam + .26*hurt;
      j.chest.rotation.y = stride*.12;
      j.head.rotation.z = -.07 + .19*slam - .15*lift + .028*breath;
      j.jaw.rotation.z = -.06 - .39*lift - .025*breath;
      for (const side of sides) {
        const s = side === 'L' ? -1 : 1, step = stride*s;
        j['arm'+side].rotation.set(-s*(.056+.22*lift), s*.109, -.14-.34*step+2.21*lift+1.06*slam);
        j['elbow'+side].rotation.z = .72+.15*step+.31*lift-.51*slam+.055*breath;
        j['fist'+side].rotation.z = -.14+.26*slam;
        j['leg'+side].rotation.z = .38*step + .35*slam;
        j['knee'+side].rotation.z = -.44*Math.max(0,step) - .64*slam;
      }
    }
  }
}

export function spawnBeast(x, z, type, flank = 1) {
  const e = new Beast(x, z, type, flank);
  G.enemies.push(e);
  return e;
}
