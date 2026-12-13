import * as THREE from 'three';
import { G, clamp, addShake } from '../game.js';
import { sfx } from '../core/audio.js';
import * as FX from '../core/fx.js';
import { P } from './poses.js';
import { cut, strike, wave, awaken, afterImage, drawWind, drawHit, ICE, TAU } from './hero-art.js';

// 剑灵在蓄力时显形。菱形截面两面明暗不同，光脊和剑格由顶点色绘制。
function spiritGeometry() {
  const xyz = [], colors = [];
  function facet(a,b,c,light) {
    xyz.push(...a,...b,...c);
    for (let i=0; i<3; i++) colors.push(light,light,light);
  }
  for (const s of [-1,1]) {
    const base=[.11,.046*s,0], edge=[.73,.027*s,0], tip=[1,0,0];
    for (const z of [-1,1]) {
      const ridge=[.16,0,z*.023], ridgeEnd=[.71,0,z*.013];
      const tone=s*z>0 ? .96 : .29;
      const start=[.088,.054*s,0],end=[.73,.033*s,0];
      // 独立刃线、细长血槽和剑格的镂空尖翼。
      facet(start,end,base,2.32);
      facet(base,end,edge,2.12);
      facet(end,tip,edge,2.55);
      facet([.13,0,z*.023],[.42,s*.004,z*.019],[.82,0,z*.011],1.95);
      facet([.085,.038*s,0],[.17,.108*s,0],[.256,.141*s,0],1.66);
      facet([.17,.108*s,0],[.18,.124*s,0],[.256,.141*s,0],2.35);
      facet([.018,0,z*.014],[-.102,.016*s,0],[-.166,0,0],1.4);
      facet(base,edge,ridge,tone);
      facet(ridge,edge,ridgeEnd,tone);
      facet(ridgeEnd,edge,tip,tone*1.7);
      facet([.068,0,0],[.15,s*.125,0],ridge,2.1);
      facet([.136,0,0],[.052,.039*s,0],[-.106,0,0],.85);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return g;
}
const geometry = spiritGeometry();
const materials = new Map();
function spirit(color) {
  if (!materials.has(color)) materials.set(color, new THREE.MeshBasicMaterial({
    color, vertexColors:true, side:THREE.DoubleSide, transparent:true,
    blending:THREE.AdditiveBlending, depthWrite:false, opacity:.82, forceSinglePass:true,
  }));
  const m = new THREE.Mesh(geometry, materials.get(color));
  m.renderOrder = 11;
  m.scale.setScalar(0);
  m.name = 'sword-spirit';
  G.scene.add(m);
  return m;
}

export function upper(p) {
  p.startAction({dur:.41,cancel:.26,events:[
    [0,()=>p.rig.pose(P.a2w,42)],
    [.09,()=>{
      p.rig.pose(P.a2h,32); p.trail.active=true; sfx('swingHeavy');
      cut(p,{rotX:.12,a0:-1.13,a1:1.75,r1:3.2,oy:.85});
      strike(p,380000,{rad:3.1,launch:11,brk:8,heavy:true});
      const c=p.fwd(1.8); FX.sparks(c.x,.2,c.z,14,[.28,.8,1],4,{up:9});
    }],
    [.25,()=>{p.trail.active=false;}],
  ]});
}

// 三段斩每一段都可修正方向，猛龙穿过目标后折返。
export function rush(p,dragon=false) {
  const n=dragon ? 4 : 3, step=dragon ? .24 : .21, events=[];
  const yaw=p.yaw;
  const dur=step*n+.14;
  p.superArmor=step*n;
  if (dragon) { p.ghost=true; p.invuln=.3; }
  for (let i=0;i<n;i++) {
    const t=i*step, last=i===n-1;
    events.push([t,()=>{
      if (dragon) p.yaw=yaw+(i%2 ? Math.PI : 0);
      else p.aimForAttack();
      p.rig.pose(dragon ? P.dash : i%2 ? P.a2w : P.a1w,36);
      p.trail.active=false; p.push(0);
    }],[t+.054,()=>{
      sfx('dash'); p.trail.active=true; p.push(dragon ? 36 : 16);
      p.rig.pose(i%2 ? P.a2h : drawHit,32);
      cut(p,{rotX:i%2 ? -.92 : 1.18,r1:dragon ? 3.55 : 2.9,dur:.2});
      strike(p,dragon ? 516000 : 338000,{shape:'box',x0:-1.4,x1:2.6,zr:dragon ? 1.8 : 1.25,
        dur:step-.055,knock:.75,launch:last ? 5 : 0,brk:5,heavy:last,impact:last ? 'heavy' : 'rapid'});
      if (dragon) {
        const c=p.fwd(5.8);
        for (const side of [-1,1]) {
          const b=p.fwd(0,side*.68);
          FX.beam(b.x,.35,b.z,c.x,1.45,c.z,{width:.21,dur:.19,color:ICE});
        }
      }
    }],[t+step-.023,()=>{p.push(0);p.trail.active=false;}]);
  }
  p.startAction({dur,events,cancel:dur-.11,
    update() { if (p.trail.active) afterImage(p); },
    cleanup() { p.ghost=false; p.push(0); if (dragon) p.yaw=yaw; },
  });
}

export function draw(p,wide=false) {
  const ready=wide ? .43 : .24, radius=wide ? 8.7 : 5.75;
  const events=[
    [0,()=>{
      p.rig.pose(drawWind,26); p.superArmor=ready+.23;
      FX.energyGather(p,{r:radius*.59,dur:ready*.85,rate:60,color:ICE,y:.72});
      FX.runeCircle(p.x,p.z,{r:1.5,dur:ready+.18,color:ICE,spin:-3});
    }],
    [ready-.06,()=>{
      const c=p.fwd(.15,-.5);
      FX.flare({...c,y:.81,frame:FX.ATLAS.STAR,life:.16,fin:0,size:1.85,color:[.6,1,1.45]});
    }],
    [ready,()=>{
      p.trail.active=true; p.rig.pose(drawHit,43); sfx('unsheathe'); afterImage(p);
      cut(p,{r0:1,r1:radius,a0:Math.PI,a1:-Math.PI,rotX:1.53,oy:1.1,ox:0,
        dur:.42,sweep:.115,tail:1,width:.55,sparks:26,follow:null});
      FX.shockwave(p.x,p.z,{r1:radius,dur:.32,color:ICE});
      FX.flashLight(p.x,1.6,p.z,ICE,34,.24);
      strike(p,wide ? 1730000 : 1230000,{shape:'circle',rad:radius,fixed:true,knock:3,heavy:true,brk:13});
    }],
    [ready+.16,()=>{p.trail.active=false;p.rig.pose(P.a3w,13);}],
  ];
  if (wide) events.push([ready+.23,()=>{
    sfx('swingHeavy'); p.rig.pose(P.a2h,32); p.trail.active=true;
    cut(p,{r1:radius,a0:-3.14,a1:3.14,rotX:1.46,sweep:.14,tail:.95,dur:.44,oy:1.32});
    strike(p,950000,{shape:'circle',rad:radius,fixed:true,impact:'heavy',launch:6,brk:10,knock:6});
  }]);
  p.startAction({dur:ready+(wide ? .58 : .38),cancel:ready+(wide ? .44 : .23),events});
}

export function charge(p) {
  p.superArmor=.56;
  p.startAction({dur:.73,cancel:.56,events:[
    [0,()=>p.rig.pose(P.dash,30)],
    [.09,()=>{
      p.push(19); sfx('dash');
      strike(p,310000,{shape:'box',x1:2,zr:1.35,dur:.27,knock:3.8,stun:.57});
      FX.burstRing(p.x,.96,p.z,{color:ICE,r1:1.9});
    }],
    [.32,()=>{ p.push(0); p.rig.pose(P.a2w,43); }],
    [.4,()=>{
      p.rig.pose(P.a2h,35); p.trail.active=true; sfx('swingHeavy');
      for (const rotX of [-.39,.39]) cut(p,{rotX,r1:3.45,a0:-1.27,a1:1.9,oy:.85});
      strike(p,730000,{rad:3.55,launch:12,heavy:true,brk:10});
    }],
  ],update() { if (p.vx || p.vz) afterImage(p); },cleanup(){p.push(0);}});
}

export function crescent(p) {
  p.startAction({dur:.49,cancel:.32,events:[
    [0,()=>p.rig.pose(P.a2w,25)],
    [.13,()=>{
      p.trail.active=true; p.rig.pose(P.a2h,24); sfx('unsheathe',.78);
      cut(p,{a0:-1,a1:1.7,rotX:.44}); wave(p,810000,1.5,.47);
    }],
  ]});
}

export function leap(p) {
  p.vy=0;
  p.startAction({dur:.84,keepY:true,cancel:.72,events:[
    [0,()=>p.rig.pose(P.a2w,30)],
    [.09,()=>{p.push(9);p.rig.pose(P.airwind,19);sfx('jump');}],
    [.41,()=>{
      p.push(4); p.rig.pose(P.airslash,26); p.trail.active=true;
      cut(p,{r1:3.38,a0:1.9,a1:-1.8,rotX:.26,oy:.5});
      strike(p,970000,{rad:3.5,y0:-3,launch:3,knock:1,brk:8}); sfx('swing');
    }],
    [.62,()=>{
      p.push(0);p.y=0; p.rig.pose(P.stab,27);sfx('land');
      FX.shockwave(p.x,p.z,{color:ICE,r1:4.3,dur:.36});
      strike(p,1130000,{shape:'circle',rad:4.3,launch:6,heavy:true,impact:'slam',brk:12});
    }],
  ],update(dt,t){
    const k=clamp((t-.09)/.53,0,1);
    p.y=8.8*k*(1-k);
    if (p.y>.6) afterImage(p);
  },cleanup(){p.push(0);}});
}

export function flash(p) {
  const start=p.fwd(), yaw=p.yaw;
  let length=0;
  p.startAction({dur:.72,cancel:.62,events:[
    [0,()=>{p.rig.pose(drawWind,28);sfx('unsheathe');}],
    [.17,()=>{p.ghost=true;p.invuln=.38;p.push(57);p.rig.pose(P.dash,38);p.trail.active=true;}],
    [.32,()=>{
      p.push(0); p.ghost=false; p.rig.pose(drawHit,32); p.trail.active=false;
      length=p.distTo(start);
      FX.beam(start.x,.92,start.z,p.x,1.3,p.z,{width:.25,dur:.38,color:ICE});
    }],
    [.48,()=>{
      sfx('swingHeavy');
      for (let i=0;i<5;i++) {
        const c={x:start.x+p.fx*length*(i+.5)/5,z:start.z+p.fz*length*(i+.5)/5};
        FX.slash({...c,y:1.2,yaw:yaw+1.57,rotX:i%2 ? -.8 : .8,a0:-1.7,a1:1.45,r1:2.4,color:ICE,sparks:5});
      }
      strike(p,3160000,{shape:'box',fixed:true,cx:start.x,cz:start.z,yaw,x0:-.6,x1:length+1.8,zr:2.36,impact:'finish',heavy:true,brk:22,launch:5});
      p.yaw=yaw+Math.PI;
    }],
  ],update(){if (p.ghost) afterImage(p);},cleanup(){p.push(0);p.ghost=false;}});
}

export function dance(p) {
  const blades=Array.from({length:6},(_,i)=>spirit(i%2 ? ICE : 0xc8fcff));
  const events=[[0,()=>{
    p.rig.pose(drawWind,25); p.superArmor=1.71;
    FX.energyGather(p,{r:3,dur:.18,color:ICE});
  }]];
  const planes=[.45,-.92,1.56,-.36,1.14,-1.42];
  for (let i=0;i<12;i++) {
    const at=.145+i*.089;
    events.push([at,()=>{
      const up=i%2;
      p.trail.active=true; p.rig.pose([P.a1h,P.a2h,drawHit,P.a1w][i%4],48);
      sfx('swing',.7);
      cut(p,{a0:up ? -1.18 : 1.7,a1:up ? 1.49 : -1.12,rotX:planes[i%6],
        r1:3.78,oy:.93+i%3*.28,sweep:.06,dur:.2,sparks:3,ox:.4});
      strike(p,231000,{shape:'box',x0:-.22,x1:4.35,zr:1.88,y1:4.6,knock:.15,stun:.51,impact:'rapid',brk:2.2,awaken:.6});
      if (i%3===0) afterImage(p);
    }]);
  }
  events.push([1.2,()=>{
    p.trail.active=false;p.rig.pose(P.a4w,23);sfx('cast',.68);
    FX.energyGather(p,{r:3.3,dur:.17,color:ICE,rate:100});
  }],[1.42,()=>{
    p.trail.active=true;p.rig.pose(P.a4h,32);sfx('unsheathe');
    cut(p,{a0:2.1,a1:-1.33,r1:4.4,rotX:.16,sweep:.11,sparks:15});
    const volley={};
    for (const i of [-1,0,1]) wave(p,788000,1.98,i*.84+.08,i*.113,volley);
    FX.flashLight(p.x,1.2,p.z,ICE,40,.25);
    addShake(.24);
  }]);
  p.startAction({dur:1.84,cancel:1.7,events,
    update(dt,t) {
      blades.forEach((blade,i)=>{
        const a=i*TAU/6+t*3.45, converge=clamp((t-1.2)/.22,0,1);
        const radius=(1-converge)*1.22;
        const c=p.fwd(-.45+Math.max(0,t-1.37)*19,Math.cos(a)*radius);
        blade.position.set(c.x,1.48+Math.sin(a)*radius,c.z);
        blade.rotation.set(a,p.yaw,.05,'YXZ');
        blade.scale.setScalar(1.6*clamp(t*8,0,1)*clamp((1.58-t)*7,0,1));
      });
    },
    cleanup(){for (const blade of blades) blade.removeFromParent();},
  });
}

// 环形剑阵分两层落位，剑影成对对穿。每对剑越过阵心时结算一次直线判定。
export function storm(p) {
  const c=p.fwd(3.35), n=12, radius=6.2;
  const blades=Array.from({length:n*2},(_,i)=>spirit(i%2 ? 0xbffaff : ICE));
  const events=[[0,()=>{
    p.rig.pose(P.cast,18);
    FX.runeCircle(c.x,c.z,{r:radius,dur:2.72,spin:-.7,color:ICE});
    FX.energyGather(c,{r:6,y:2,dur:.51,color:ICE,rate:100});
  }]];
  const paths=blades.map((blade,i)=>{
    const a=(i%n)*Math.PI/n+p.yaw+(i>=n ? Math.PI : 0);
    return {blade,a,x:Math.cos(a),z:-Math.sin(a),at:.54+i%n*.12};
  });
  for (let i=0;i<n;i++) {
    const q=paths[i];
    events.push([q.at+.1,()=>{
      const dx=q.x*radius,dz=q.z*radius;
      sfx(i%4===0 ? 'unsheathe' : 'swing',.73);
      p.trail.active=true;
      p.rig.pose([P.a1h,P.a2h,drawHit,drawWind][i%4],34);
      FX.beam(c.x-dx,1.7,c.z-dz,c.x+dx,1.7,c.z+dz,{width:.34,dur:.22,color:ICE});
      strike(p,524000,{fixed:true,cx:c.x,cz:c.z,shape:'box',yaw:q.a,x0:-radius,x1:radius,zr:2.1,
        impact:'rapid',blade:{angle:q.a,y:1.7},y1:5,brk:3,knock:.1,stun:.5});
      if (!(i%3)) afterImage(p);
    }]);
  }
  events.push([2.19,()=>{
    p.rig.pose(P.a4w,26); sfx('cast'); p.trail.active=false;
    FX.energyGather(c,{r:radius,y:1.7,dur:.24,color:ICE,rate:160});
  }],[2.49,()=>{
    p.trail.active=true; p.rig.pose(P.stab,29); sfx('bigBoom',.82);
    FX.pillar(c.x,c.z,{r:2,h:10,dur:.56,color:ICE});
    FX.shockwave(c.x,c.z,{r1:radius+.7,dur:.56,color:ICE});
    FX.groundCrack(c.x,c.z,{r:4.8,color:ICE});
    FX.sparks(c.x,1,c.z,55,[.55,.9,1],13,{up:9});
    strike(p,4100000,{shape:'circle',rad:radius+.7,fixed:true,cx:c.x,cz:c.z,launch:11,knock:7,y1:9,brk:29,heavy:true,impact:'finish'});
    addShake(.6);
  }]);
  awaken(p,{dur:2.97,events,
    update(dt,t) {
      for (const q of paths) {
        const {blade,a,x,z,at}=q;
        const k=clamp((t-at)/.24,0,1);
        const gather=clamp((t-2.18)/.31,0,1);
        const d=radius*(1-2*k)*(1-gather);
        blade.position.set(c.x+x*d,1.75+Math.abs(1-2*k)*(.7+Math.sin(a*5)*1.4)+gather*1.5,c.z+z*d);
        blade.rotation.set(0,a+Math.PI+Math.PI*k*k*k,-1.4+1.4*Math.sin(k*Math.PI)-.4*gather,'YXZ');
        blade.scale.setScalar((2.1+Math.sin(k*Math.PI)*1.57)*clamp(t*3,0,1)*clamp((2.56-t)*12,0,1));
      }
    },
    cleanup(){for (const blade of blades) blade.removeFromParent();},
  });
}
