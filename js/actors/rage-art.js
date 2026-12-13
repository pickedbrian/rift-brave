// 狂战士：双刀、出血、聚怪和血气回流。
import * as THREE from 'three';
import { G, rand, clamp, addShake } from '../game.js';
import * as FX from '../core/fx.js';
import * as Blood from '../core/blood.js';
import { sfx } from '../core/audio.js';
import { P } from './poses.js';
import { cut, strike, wave, awaken, afterImage, leftWind, leftHit, cleave, RED, TAU } from './hero-art.js';

const reach={...P.a3h,torso:[0,.68,-.32],shoulderL:[.18,0,1.56],elbowL:[0,0,.09],handL:[0,0,-1.58],
  shoulderR:[-.26,0,-.56],elbowR:[0,0,.48],handR:[0,0,-.12]};
const open={...P.spin,torso:[0,0,.23],neck:[0,0,-.34],shoulderL:[1.2,0,1.38],handL:[0,0,-1.18]};
const crouch={...P.stab,torso:[0,0,-.7],shoulderL:[.4,0,.81],handL:[0,0,-1.44],handR:[0,0,-1.42]};

// 同一份网格由中央液柱、周围的螺旋薄片和外抛的细流组成，沿高度逐渐分离。
function jetGeometry() {
  const positions=[], coords=[], indices=[];
  for (let i=0;i<13;i++) {
    const center=i===0, spray=i>6;
    const cols=center ? 48 : 6, rows=26;
    const start=positions.length/3, phase=i*2.39996;
    for (let j=0;j<=rows;j++) {
      const v=j/rows, arc=Math.sin(Math.PI*v);
      const reach=center ? 1 : (.68+.28*Math.cos(phase*3))*(spray ? .73 : 1);
      for (let k=0;k<=cols;k++) {
        const u=k/cols, offset=(u-.5)*2;
        const twist=phase + v*(spray ? -.39 : .78) + .12*Math.sin(phase*5+v*7);
        const a=center ? u*TAU : twist+offset*(spray ? .083 : .36)*(1-.84*v);
        const crest=.12*Math.sin(a*5+v*4)+.062*Math.sin(a*9-v*6);
        const r=center ? (.64+.16*Math.cos(a*6+v*7)+crest)*(1-.85*v) :
          .38 + (spray ? 1.24*v+.31*arc : .3*arc+.42*v*v) + crest + .069*offset*offset;
        const y=center ? v*(.82+crest) : reach*(v+(spray ? .39 : .1)*arc)*(1-.046*offset*offset);
        positions.push(r*Math.cos(a),y,r*Math.sin(a));
        coords.push(u,v,phase);
        if (j<rows && k<cols) {
          const b=start+j*(cols+1)+k;
          indices.push(b,b+cols+1,b+1,b+1,b+cols+1,b+cols+2);
        }
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('jetCoord',new THREE.Float32BufferAttribute(coords,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
const jetMesh=jetGeometry();
const jetMaterial=new THREE.ShaderMaterial({
  uniforms:{age:{value:0},grain:{value:null}}, side:THREE.DoubleSide,transparent:true,
  depthWrite:false,forceSinglePass:true,
  vertexShader:`
    attribute vec3 jetCoord;
    uniform float age;
    varying vec3 coord,eye,n;
    void main(){
      coord=jetCoord;
      vec3 p=position;
      float h=jetCoord.y;
      p.xz *= 1.+h*.09*sin(16.*h-age*34.+jetCoord.z);
      p.xz += vec2(.14,-.08)*h*h*sin(jetCoord.z+age*19.);
      vec4 mv=modelViewMatrix*vec4(p,1.);
      eye=-mv.xyz; n=normalMatrix*normal;
      gl_Position=projectionMatrix*mv;
    }`,
  fragmentShader:`
    uniform sampler2D grain;
    uniform float age;
    varying vec3 coord,eye,n;
    void main(){
      float v=coord.y, core=1.-step(.01,coord.z);
      vec2 flow=vec2(coord.x*mix(.62,3.,core)+coord.z,v*.76-age*2.32);
      vec3 f=texture2D(grain,flow).rgb;
      float breakup=.11+smoothstep(.22,.52,age)*.67+smoothstep(.45,1.,v)*.42;
      float wet=smoothstep(breakup-.12,breakup+.08,f.r*.59+f.g*.41+.13);
      float rim=pow(1.-clamp(abs(dot(normalize(n),normalize(eye))),0.,1.),2.4);
      float sheen=smoothstep(.68,.91,f.b*.63+f.r*.69);
      float thickness=.36+.64*core;
      vec3 red=mix(vec3(.092,.0007,.004),vec3(.84,.004,.022),clamp(v*.53+f.r*.77-.15*thickness,0.,1.));
      red+=vec3(1.19,.066,.028)*(rim*.67+sheen*.51);
      red+=vec3(1.23,.49,.32)*pow(sheen,4.)*(.24+rim*.68);
      float alpha=wet*(.71+.22*core)*(1.-smoothstep(.88,1.,v));
      gl_FragColor=vec4(red,alpha);
    }`,
});
const jets=[new THREE.Mesh(jetMesh,jetMaterial.clone())];
FX.registerWarm(jets[0]);
function fountain(c,height,width) {
  let jet=jets.find(o=>!o.parent);
  if (!jet) {
    const mat=jetMaterial.clone();
    jet=new THREE.Mesh(jetMesh,mat);
    jets.push(jet);
  }
  jet.renderOrder=14;
  jet.material.uniforms.grain.value=FX.tex.noise;
  const origin={x:c.x,z:c.z};
  jet.position.set(c.x,.042,c.z);
  jet.rotation.y=rand(0,TAU);
  jet.scale.set(width,.02,width);
  jet.material.uniforms.age.value=0;
  G.scene.add(jet);
  Blood.pool(c.x,c.z,width*3.8);
  FX.shockwave(c.x,c.z,{r0:.09,r1:width*1.59,dur:.29,color:0xb90421,alpha:.46});
  for (let i=0;i<22;i++) {
    const a=rand(0,TAU),s=rand(.8,3.6)*width;
    Blood.drop(c.x,.15,c.z,Math.cos(a)*s,Math.sqrt(42*height)*rand(.54,1.08),Math.sin(a)*s,rand(.031,.098)*width,i%4===0);
  }
  let t=0,split=false;
  FX.addEffect({
    update(dt) {
      t+=dt;
      jet.material.uniforms.age.value=t;
      const rise=1-(1-Math.min(1,t/.19))**2;
      const w=width*(1-.64*Math.min(1,t/.54));
      jet.scale.set(w,height*rise*Math.max(.025,1-((Math.max(0,t-.18))/.38)**2),w);
      jet.rotation.y+=dt*1.14;
      if (t>.19 && !split) {
        split=true;
        for (let i=0;i<11;i++) {
          const a=i*TAU/11, dx=Math.cos(a),dz=Math.sin(a);
          Blood.drop(origin.x+dx*w*.6,height*rand(.64,.96),origin.z+dz*w*.6,dx*2.8,rand(-2.1,1.4),dz*2.8,rand(.038,.082)*width,i%3===0);
        }
      }
      return t<.54;
    },
    dispose(){jet.removeFromParent();},
  });
}

function rupture(c,r,h=3) {
  sfx('boom',.74); sfx('blood');
  FX.groundCrack(c.x,c.z,{r:r*.91,color:RED,dur:1.4});
  FX.shockwave(c.x,c.z,{r1:r,color:RED,dur:.38});
  FX.debris(c.x,c.z,9,{spread:r*.31,up:1.12});
  FX.flashLight(c.x,1,c.z,RED,26,.26);
  fountain(c,h,Math.min(1.65,r*.35));
  addShake(.25);
}

function blast(p,c,r,dmg,opts={}) {
  strike(p,dmg,{impact:opts.heavy ? 'slam' : 'rapid',shape:'circle',fixed:true,cx:c.x,cz:c.z,rad:r,knock:3,launch:4,y1:5,brk:7,...opts});
}

// 从实际命中点拉出两束弧形血流，末端跟随左手。治疗受每次施法的总上限约束。
function drain(p,cap,perTarget) {
  let left=cap;
  return tg=>{
    if (left<.00001 || !p.alive) return;
    const gain=Math.min(perTarget,left);
    left-=gain;
    const c=tg.center, hand=new THREE.Vector3();
    p.rig.joints.handL.getWorldPosition(hand);
    Blood.absorb(c,hand,p.fx,p.fz);
    let t=0;
    FX.addEffect({update(dt) {
      t+=dt;
      if (!p.alive) return false;
      p.rig.joints.handL.getWorldPosition(hand);
      if (t<.39) return true;
      const healed=Math.min(p.maxHp-p.hp,Math.round(p.maxHp*gain));
      if (healed>0) {
        p.hp+=healed; G.hud.damage(p,healed,'heal');
        FX.burstRing(p.x,1,p.z,{color:RED,r1:1.28});
      }
      return false;
    }});
  };
}

export function cross(p) {
  p.startAction({dur:.58,cancel:.42,events:[
    [0,()=>p.rig.pose(leftWind,33)],
    [.084,()=>{
      p.rig.pose(leftHit,38); p.trail.active=true; sfx('swing');
      cut(p,{rotX:-.76,oy:1.33,dur:.39});
      strike(p,175000,{knock:.5,brk:3});
    }],
    [.19,()=>p.rig.pose(P.a1w,43)],
    [.25,()=>{
      p.rig.pose(P.a1h,40); sfx('swingHeavy');
      cut(p,{rotX:.78,r1:3.16,dur:.32});
      const c=p.fwd(2.1);
      for (const side of [-1,1]) {
        const a=p.fwd(2.1,-side*1.25),b=p.fwd(2.1,side*1.25);
        FX.beam(a.x,.08,a.z,b.x,2.68,b.z,{color:RED,width:.22,dur:.32});
      }
      FX.flashLight(c.x,1.25,c.z,RED,18,.16);
      strike(p,249000,{impact:'heavy',rad:3.2,brk:5,launch:3});
    }],
  ]});
}

// 崩山击和崩山裂地斩有不同的跳跃轨迹。重斩落地后沿朝向依次撕开三道裂隙。
export function smash(p,major=false) {
  const land=major ? .68 : .41, height=major ? 3.5 : 1.55;
  p.vy=0; p.superArmor=land+.17;
  const events=[
    [0,()=>p.rig.pose(crouch,32)],
    [.088,()=>{p.rig.pose(P.a4w,22);p.push(major ? 6.6 : 10);sfx('jump');}],
    [land-.13,()=>{
      p.trail.active=true; p.rig.pose(cleave,26); sfx('swingHeavy');
      for (const side of [-1,1]) cut(p,{a0:2.29,a1:-1.26,r1:major ? 4.05 : 2.98,rotX:side*.37,oz:side*.33,sweep:.15});
    }],
    [land,()=>{
      p.y=0; p.push(0); p.rig.pose(crouch,34);
      const c=p.fwd(1.42),r=major ? 4.3 : 3.28;
      rupture(c,r,major ? 4.7 : 2.8);
      blast(p,c,r,major ? 1030000 : 945000,{heavy:true,brk:12,launch:major ? 5 : 8});
    }],
  ];
  if (major) for (let i=0;i<3;i++) events.push([land+.13+i*.14,()=>{
    const c=p.fwd(2.4+i*2.2);
    rupture(c,3.2,3.8+i*.9); blast(p,c,3.2,920000,{heavy:i===2,impact:i===2 ? 'finish' : 'rapid',launch:i===2 ? 10 : 2});
  }]);
  p.startAction({dur:land+(major ? .81 : .39),cancel:land+(major ? .62 : .22),keepY:true,events,
    update(dt,t) {
      const k=clamp((t-.088)/(land-.088),0,1);
      p.y=4*height*k*(1-k);
      if (major && k>0 && k<1) afterImage(p,RED);
    },cleanup(){p.push(0);},
  });
}

export function fury(p) {
  const events=[
    [0,()=>{p.rig.pose(crouch,26);p.superArmor=.91;sfx('cast');}],
    [.2,()=>{p.rig.pose(open,32);rupture(p,4.35,3.2);}],
  ];
  for (let i=0;i<4;i++) events.push([.21+i*.145,()=>{
    const a=i*TAU/4;
    for (const side of [-1,1]) fountain(p.fwd(Math.cos(a)*2.35*side,Math.sin(a)*2.35*side),2.4+i*.54,.82);
    blast(p,p,4.35,317000,{knock:i===3 ? 4 : .33,launch:i===3 ? 9 : 0,heavy:i===3,brk:4});
    FX.shockwave(p.x,p.z,{r1:4.35,dur:.25,color:RED});
  }]);
  p.startAction({dur:1,cancel:.84,events});
}

export function siphon(p) {
  let connected=false;
  const heal=drain(p,.08,.04);
  p.startAction({dur:.78,cancel:.65,events:[
    [0,()=>{p.rig.pose(leftWind,30);p.offhand.visible=false;}],
    [.14,()=>{
      p.rig.pose(reach,32);sfx('dash');
      strike(p,218000,{shape:'box',x1:3.25,zr:1.16,knock:-4,stun:.66,
        onHit(tg){ connected=true;heal(tg); }});
    }],
    [.3,()=>{p.rig.pose({...reach,elbowL:[0,0,1.96]},26);}],
    [.48,()=>{
      p.rig.pose(reach,38);
      const c=p.fwd(1.65);
      FX.burstRing(c.x,1.13,c.z,{color:RED,r1:2.58});
      if (!connected) return;
      Blood.spray(c.x,1.22,c.z,p.fx,p.fz,36,1.32);
      blast(p,c,2.39,761000,{heavy:true,launch:6,knock:9,knockFrom:'forward'});
    }],
  ],cleanup(){p.offhand.visible=true;}});
}

export function bloodBlade(p) {
  let point;
  p.superArmor=.61;
  p.startAction({dur:.89,cancel:.76,events:[
    [0,()=>{p.rig.pose(P.a3w,27); FX.energyGather(p,{r:2.8,color:RED,dur:.16});}],
    [.17,()=>{
      p.trail.active=true; p.rig.pose(P.a3h,38); p.push(14);sfx('dash');
      p.sword.scale.x=1.85;
      cut(p,{a0:.33,a1:-.33,r1:3.9,rotX:1.56,dur:.27});
      strike(p,430000,{shape:'box',x1:3.7,zr:1.2,dur:.19,knock:1,stun:.6,
        onHit(tg){point ??= {x:tg.x,z:tg.z};}});
    }],
    [.38,()=>{p.push(0);p.rig.pose(P.a3w,31);p.sword.scale.x=1.07;}],
    [.52,()=>{
      const c=point ?? p.fwd(2.8);
      rupture(c,3.72,4.25); blast(p,c,3.72,1580000,{heavy:true,brk:15,launch:7});
    }],
  ],cleanup(){p.sword.scale.x=1.07;p.push(0);}});
}

export function bloodWave(p) {
  p.startAction({dur:.53,cancel:.39,events:[
    [0,()=>p.rig.pose(leftWind,23)],
    [.17,()=>{
      p.trail.active=true;p.rig.pose(leftHit,39);sfx('swingHeavy');
      cut(p,{rotX:-1.34}); wave(p,764000,1.67,1.26);
    }],
  ]});
}

export function vortex(p) {
  const c=p.fwd(2);
  p.superArmor=1.24;
  const events=[[0,()=>{
    p.rig.pose(reach,24); p.offhand.visible=false; sfx('cast');
    FX.runeCircle(c.x,c.z,{r:3.6,dur:1.12,spin:-4,color:RED});
    FX.energyGather(c,{r:5.2,dur:.91,color:RED,y:.72,rate:100});
  }]];
  for (let i=0;i<5;i++) events.push([.13+i*.16,()=>{
    cut(p,{oy:.55,ox:2,a0:Math.PI,a1:-Math.PI,r1:4.8-i*.62,rotX:1.5,dur:.33,sweep:.19,sparks:7});
    blast(p,c,4.85,174000,{launch:0,knock:-6,stun:.52,brk:2});
  }]);
  events.push([.89,()=>{p.rig.pose(P.a2w,30);p.offhand.visible=true;}],
    [1.06,()=>{
      p.rig.pose(P.a2h,26);p.trail.active=true;sfx('swingHeavy');
      cut(p,{r1:5.15,rotX:.55,a0:-1.2,a1:1.86,sweep:.15,sparks:30});
      strike(p,1670000,{impact:'finish',arc:1.65,rad:5.2,launch:9,knock:5,heavy:true,brk:15});
    }]);
  p.startAction({dur:1.49,cancel:1.32,events,
    update(dt,t){
      if (G.state==='title' || t>.94) return;
      for (const e of G.enemies) {
        if (!e.alive || e.isBoss || e.anchored || e.untargetable || e.state==='spawn') continue;
        const dx=c.x-e.x,dz=c.z-e.z;
        if (dx*dx+dz*dz>25) continue;
        const k=1-Math.exp(-dt*4.6);
        e.x+=dx*k;e.z+=dz*k;
      }
    },cleanup(){p.offhand.visible=true;}});
}

export function eruption(p) {
  const c=p.fwd(2.72), events=[[0,()=>{
    p.rig.pose(crouch,25); p.superArmor=.76;
    FX.energyGather(c,{r:4,dur:.33,color:RED,y:.1});
    Blood.pool(c.x,c.z,5);
  }]];
  for (let i=0;i<6;i++) events.push([.28+i*.091,()=>{
    const a=TAU*i/6;
    fountain({x:c.x+Math.cos(a)*2.58,z:c.z+Math.sin(a)*2.58},3.6,1.14);
    blast(p,c,4.1,233000,{knock:.15,launch:0,brk:2.1});
  }]);
  events.push([.84,()=>{
    p.rig.pose(open,28);rupture(c,4.85,5.9);
    blast(p,c,4.85,986000,{heavy:true,launch:10,brk:12});
  }]);
  p.startAction({dur:1.2,cancel:1.08,events});
}

export function bloodRage(p) {
  // 以生命换取范围爆发，保留至少一点生命。
  const cost=Math.min(p.hp-1,Math.round(p.maxHp*.06));
  if (G.state==='battle' && cost>0) { p.hp-=cost; G.hud.damage(p,cost,'player'); }
  p.superArmor=1.17;
  p.startAction({dur:1.46,cancel:1.24,events:[
    [0,()=>{
      p.rig.pose(crouch,23);sfx('blood');
      Blood.pool(p.x,p.z,3.5);
      FX.energyGather(p,{r:5.4,dur:.43,color:RED,rate:125});
      FX.screenTint({color:0x240007,dur:1.03,alpha:.31});
    }],
    [.31,()=>{
      p.rig.pose(open,28);sfx('roar',.51);
      blast(p,p,6.3,705000,{knock:-3.5,launch:0,stun:.85,onHit:drain(p,.09,.03)});
    }],
    [.64,()=>{
      p.rig.pose(cleave,24);sfx('bigBoom',.84);
      rupture(p,6.3,6.5);
      for (let i=0;i<9;i++) fountain(p.fwd(3.67*Math.cos(i*TAU/9),3.67*Math.sin(i*TAU/9)),rand(3.4,5.2),1.28);
      blast(p,p,6.3,2770000,{heavy:true,impact:'finish',knock:1.2,launch:5,brk:18});
    }],
    [.91,()=>{
      p.trail.active=true;p.rig.pose(P.a2h,32);
      cut(p,{a0:-3.14,a1:3.14,r1:6.3,rotX:1.46,sweep:.14,dur:.43,tail:1,sparks:40});
      blast(p,p,6.3,1420000,{heavy:true,launch:9,brk:12});
    }],
  ]});
}

export function hellBlade(p) {
  // 血刹从主手的剑身长出，角色扬刀和劈落时由手腕带动整把巨刃。
  const size=p.sword.scale.clone(), c=p.fwd(3.56);
  const events=[
    [0,()=>{
      p.rig.pose(open,18);p.offhand.visible=false;
      FX.runeCircle(c.x,c.z,{r:6.5,dur:2.75,color:RED,spin:-2});
      FX.energyGather(p,{r:6,dur:.78,rate:115,color:RED,y:2});
      Blood.pool(c.x,c.z,6.5);
    }],
    [.35,()=>{
      sfx('blood');
      blast(p,c,6.6,603000,{knock:-5,launch:0,stun:1.12,onHit:drain(p,.12,.035)});
      p.rig.pose({...P.a4w,handR:[0,0,-1.76],torso:[0,.2,.12]},16);
    }],
    [1.01,()=>{
      p.trail.active=true; p.rig.pose({...cleave,shoulderR:[0,0,1.44],handR:[0,0,-.96]},24);
      cut(p,{r1:7.3,rotX:.17,a0:2.1,a1:-.75,sweep:.2,dur:.59,sparks:35});
      sfx('swingHeavy');
    }],
    [1.21,()=>{
      p.rig.pose(crouch,24);p.trail.active=false; sfx('bigBoom');
      rupture(c,6.58,5.7);
      blast(p,c,6.58,2400000,{heavy:true,knock:.1,launch:0,brk:16});
    }],
  ];
  for (let i=0;i<6;i++) events.push([1.36+.145*i,()=>{
    const a=i*TAU/6;
    for (const side of [-1,1]) {
      const r=side*(5-i*.62);
      fountain({x:c.x+r*Math.cos(a),z:c.z+r*Math.sin(a)},4+i*.65,1.26);
    }
    FX.shockwave(c.x,c.z,{r1:6.5,color:RED,dur:.45});
    blast(p,c,6.5,576000,{brk:3,knock:.1,launch:0,stun:.62,y1:7});
  }]);
  events.push([2.38,()=>{
    p.rig.pose(open,26);sfx('bigBoom');
    rupture(c,7,9);
    FX.pillar(c.x,c.z,{color:RED,r:1.35,h:11,dur:.44});
    Blood.spray(c.x,2,c.z,p.fx,p.fz,66,1.87);
    blast(p,c,7,3900000,{heavy:true,impact:'finish',brk:28,knock:9,launch:13,y1:9});
    addShake(.68);
  }]);
  awaken(p,{dur:3.05,events,
    update(dt,t) {
      const k=clamp((t-.36)/.61,0,1)*clamp((1.44-t)/.23,0,1);
      p.sword.scale.set(size.x+3.2*k,size.y+4.8*k,size.z+2.4*k);
    },
    cleanup(){p.offhand.visible=true;p.sword.scale.copy(size);},
  });
}
