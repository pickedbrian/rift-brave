// 瞬步保留起步位置，敌人的实际攻击扫过残影或本体时才判完美闪避。
import { G, addHitstop } from '../game.js';
import { input } from '../core/input.js';
import { sfx } from '../core/audio.js';
import * as FX from '../core/fx.js';
import { P } from './poses.js';
import { afterImage, cut, strike, drawWind, drawHit, cleave } from './hero-art.js';

export const DODGE_CD = 1.2;
export const COUNTER_TIME = .9;
const PERFECT = .16, INVULN = .28, TRAVEL = .22;
const GOLD = 0xffcf5c;

function perfect(p, attacker, origin) {
  p.counter = { target:attacker, until:G.time+COUNTER_TIME, queued:input.wasPressed('KeyX') };
  addHitstop(.045);
  sfx('perfectDodge');
  afterImage(p, GOLD);
  FX.shockwave(origin.x,origin.z,{r0:.28,r1:2.5,color:GOLD,dur:.3,alpha:.85});
  FX.burstRing(p.x,.96,p.z,{r0:.1,r1:1.6,color:GOLD,dur:.23});
  FX.flashLight(p.x,1.3,p.z,GOLD,14,.22,4);
  FX.flare({x:p.x,y:1.14,z:p.z,frame:FX.ATLAS.STAR,size:1.7,size1:.15,life:.25,fin:0,color:[2,1.52,.55]});
  FX.sparks(p.x,1,p.z,15,[1,.73,.21],7,{up:2,gravity:10});
}

export function dodge(p,dir) {
  const {x,y,z,r,h} = p;
  const dx = dir ? dir.x : -p.fx, dz = dir ? dir.z : -p.fz;
  const evasion = {
    origin:{x,y,z,r,h},
    avoid(attacker) {
      if (!this.origin) return;
      perfect(p,attacker,this.origin);
      this.origin = null;
    },
  };
  // 取消普攻时，已经挥出的近战判定不能随闪步横穿人群。
  for (const hb of G.hitboxes) {
    if (hb.owner===p && hb.blade && !hb.fixed) hb.cancelled=true;
  }
  p.queued = p.running = false;
  p.comboStep = p.comboTimer = 0;
  p.cool.dodge = DODGE_CD;
  p.startAction({
    state:'dodge', dur:.33, cancel:.25, evasion,
    events:[
      [0,()=>{
        p.ghost=true;
        p.invuln=Math.max(p.invuln,INVULN);
        p.vy=0;
        if (dir) p.face(dx,dz);
        p.rig.pose(dir ? P.dash : {...P.backstep,_y:-.22,torso:[0,.25,.16],coat:[0,0,-.7]},39);
        sfx('dash',1.15);
        FX.smokePuff(x,.07,z,5,{size:.42,shade:.46,life:.26});
        FX.sparks(x,.15,z,8,FX.rgb(p.accent),5,{dirX:-dx,dirZ:-dz,up:1.2,life:.7});
      }],
      [PERFECT,()=>{ evasion.origin=null; }],
      [TRAVEL,()=>{
        p.ghost=false;
        p.rig.pose({...P.idle,_y:-.15,kneeR:[0,0,-.65],thighR:[0,0,.54]},28);
        FX.smokePuff(p.x,.07,p.z,3,{size:.33,shade:.42,life:.22});
      }],
      [INVULN,()=>{ p.action.evasion=null; }],
    ],
    update(dt,t) {
      // 对位移曲线求帧间差值，顿帧和低帧率下都能走完同一段距离。
      const a=Math.max(0,1-(t-dt)/TRAVEL), b=Math.max(0,1-t/TRAVEL);
      const speed=3.65*(a*a-b*b)/dt;
      p.vx=dx*speed; p.vz=dz*speed;
      if (t<TRAVEL) afterImage(p,p.counter ? GOLD : p.accent);
    },
    cleanup() { p.ghost=false; p.push(0); },
  });
}

function counterTarget(p,attacker) {
  const valid=e=>e.alive && !e.untargetable && !e.shielded && e.state!=='spawn';
  if (valid(attacker)) return attacker;
  let best=null, distance=8;
  for (const e of G.enemies) {
    if (!valid(e)) continue;
    const d=p.distTo(e);
    if (d<distance) { best=e; distance=d; }
  }
  return best;
}

// 短按可提前输入，按住 X 连击时也能接反击。一次完美闪避只能消费一次。
export function tryCounter(p) {
  const c=p.counter;
  if (!c || (p.state!=='dodge' && p.state!=='idle')) return false;
  if (input.wasPressed('KeyX') || input.isDown('KeyX')) c.queued=true;
  if (!c.queued) return false;
  if (p.state==='dodge' && p.action.t<.18) return true;

  const target=counterTarget(p,c.target), rage=p.rage;
  const follow=()=>target?.alive && !target.untargetable;
  const tilt=rage ? .74 : 1.27;
  p.startAction({
    dur:.41, cancel:.31,
    events:[
      [0,()=>{
        if (follow()) p.faceTo(target);
        else p.aimForAttack();
        p.invuln=Math.max(p.invuln,.3);
        p.rig.pose(rage ? P.a4w : drawWind,38);
        sfx('dash',.8);
        G.hud?.heroMove(rage ? '完美反击 · 血刃交叉' : '完美反击 · 回身斩');
      }],
      [.096,()=>{ p.trail.active=true; }],
      [.16,()=>{
        p.push(0);
        if (follow()) p.faceTo(target);
        p.rig.pose(rage ? cleave : drawHit,44);
        sfx(rage ? 'swingHeavy' : 'unsheathe');
        const length=follow() ? Math.max(3.6,p.distTo(target)) : 3.6;
        cut(p,{r1:3.65,rotX:tilt,sweep:.068,oy:1.19,sparks:16});
        if (rage) cut(p,{r1:3.52,rotX:-tilt,ox:-.12,sweep:.068,sparks:9});
        // 远处施法者由剑气追到，近身刀弧和剑气共用一次伤害判定。
        if (length>3.6) {
          const end=p.fwd(length);
          FX.beam(p.x,1.22,p.z,end.x,1.08,end.z,{width:.26,dur:.23,color:p.accent});
          cut(p,{...end,y:1.08,follow:null,rotX:tilt,r1:1.85,sweep:.065,sparks:6});
        }
        strike(p,870000,{shape:'box',x0:-.45,x1:length+.2,zr:1.72,y1:4.5,
          critRate:1,impact:'finish',heavy:true,brk:16,knock:5,launch:6,stun:.58});
      }],
      [.29,()=>{ p.trail.active=false; p.rig.pose(P.idle,15); }],
    ],
    update(dt,t) {
      if (t>=.16 || !follow()) { p.push(0); return; }
      p.faceTo(target);
      const gap=Math.max(0,p.distTo(target)-target.r-1.1);
      p.push(Math.min(36,gap/dt));
      if (gap>.1) afterImage(p,p.accent);
    },
    cleanup() { p.push(0); },
  });
  return true;
}
