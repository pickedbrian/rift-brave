// 两个职业共用的判定、刀弧、剑气与普通攻击。血属性存到攻击判定上。
import * as THREE from 'three';
import { G, rand } from '../game.js';
import { hitbox, projectile } from '../combat.js';
import { input } from '../core/input.js';
import * as FX from '../core/fx.js';
import * as Blood from '../core/blood.js';
import { sfx } from '../core/audio.js';
import { P } from './poses.js';

export const ICE = 0x52caff, RED = 0xff1024;
export const TAU = Math.PI*2;
const iceHit = {color:[.26,.78,1]};
const bloodHit = {blood:true,color:[1,.045,.028],status:{bleed:{dur:3.5,dps:15500,maxStacks:3}}};

export function strike(p,dmg,options={}) {
  if (G.state==='title') return;
  // 让刀锋扫到身体前方时才触发接触。突进保留原来的判定距离和收招时刻。
  const blade = p.swing?.time === G.time ? p.swing : null;
  const duration = options.dur ?? .1;
  const delay = blade && options.dur == null ? Math.min(.056, blade.contact, duration*.56) : 0;
  return hitbox({owner:p,dmg,blade,delay,shape:'sector',arc:1.25,rad:2.8,y1:3.8,stun:.36,knock:1.7,brk:4,
    ...(p.rage ? bloodHit : iceHit), ...options,dur:duration-delay});
}

export function cut(p,options={}) {
  const {oy=1.15,r1=2.75,rotX=1.24} = options;
  const arc = {x:p.x,y:p.y+oy,z:p.z,yaw:p.yaw,follow:p,oy,ox:.16,
    a0:1.68,a1:-1.15,r0:.42,r1,rotX,dur:.26,sweep:.085,tail:.84,...options};
  if (!arc.crescent) {
    // 刀面在接触处的切线，横向为角色右手方向，纵向为上挑。
    const sign = Math.sign(arc.a1-arc.a0);
    p.swing = { time:G.time, yaw:arc.yaw, y:oy, angle:Math.atan2(sign*Math.cos(rotX),sign*Math.sin(rotX)),
      contact:arc.sweep * Math.abs(arc.a0 / (arc.a1-arc.a0)) };
  }
  if (p.rage) {
    FX.slash({...arc,blood:true,width:1.07,sparks:options.sparks ?? 12});
    FX.slash({...arc,color:RED,r1:r1*1.025,width:.23,core:.14,glow:1.35,sparks:0});
  } else {
    FX.slash({color:ICE,width:.7,core:1.22,sparks:5,...arc});
    FX.slash({...arc,rotX:rotX+.075,r1:r1*.88,width:.2,color:0xbcf5ff,core:.65,sparks:0});
  }
}

// 右手斜劈、横向反切、交叉回身和双刀齐落分别驱动躯干与手腕。
export const drawWind = {...P.a3w,_y:-.27,torso:[0,.98,-.34],neck:[0,-.57,.24],
  shoulderR:[-.51,.19,.18],elbowR:[0,.48,1.02],handR:[0,1.68,-.88],
  shoulderL:[.14,.12,.22],elbowL:[0,0,.4],kneeR:[0,0,-.96]};
export const drawHit = {...P.a3h,_y:-.24,torso:[0,-.87,-.25],neck:[0,.54,.1],
  shoulderR:[-.56,-.61,1.37],handR:[0,-.39,-1.26],coat:[0,0,1.1]};
export const leftWind = {...P.a2w,torso:[0,-.85,-.16],shoulderL:[.3,.3,2.5],handL:[0,.18,.42],
  elbowL:[0,0,.37],shoulderR:[-.28,0,.24],handR:[0,-.2,-.16]};
export const leftHit = {...P.a1h,torso:[0,.68,-.39],shoulderL:[.17,-.26,1.02],elbowL:[0,0,.15],
  handL:[0,-.65,-1.19],shoulderR:[-.28,0,-.42],handR:[0,-.4,-.23]};
export const cleave = {...P.a4h,shoulderL:[.26,0,.62],handL:[0,.28,-.79],shoulderR:[-.26,0,.62],handR:[0,-.28,-.79]};
const swordCombo = [
  [P.a1w,P.a1h,.86,92000],[drawWind,drawHit,1.52,105000],
  [P.a3w,P.a3h,-1.16,117000],[P.a2w,P.a2h,.27,174000],
];
const rageCombo = [
  [P.a1w,P.a1h,1.03,134000],[leftWind,leftHit,-.89,146000],
  [P.a2w,P.a2h,.6,156000],[P.a4w,cleave,.31,222000],
];

export function normalAttack(p,i) {
  const rage=p.rage, end=i===3, speed=p.basicSpeed;
  const [wind,hit,rotX,dmg]=(rage ? rageCombo : swordCombo)[i];
  const up = rage ? i===2 : end;
  const wt=((rage ? .095 : .063)+(end ? .045 : 0))/speed;
  const cancel=wt+((rage ? .149 : .112)+(end ? .095 : 0))/speed;
  const timing={sweep:.085/speed,dur:.26/speed};
  if (!i) G.hud?.heroMove(p.basicName);
  const release = {
    ...hit, _y:(hit._y||0)+.065,
    torso:[0,hit.torso[1]*1.12,hit.torso[2]+.09], neck:[0,-hit.torso[1]*.5,.04],
    coat:[0,0,end ? 1.04 : .68],
  };
  const events = [
    [0,()=>p.rig.pose(wind,36*speed)],
    [wt-.023/speed,()=>{
      p.trail.active=true;
      if (p.y<.08) {
        const foot=p.fwd(-.26,i%2 ? .17 : -.17);
        FX.smokePuff(foot.x,.06,foot.z,end ? 4 : 2,{size:end ? .54 : .31,shade:.44,rise:.24,life:.29});
      }
    }],
    [wt,()=>{
      p.rig.pose(hit,(end ? 33 : 39)*speed);
      p.push(i===2 ? 11 : 7);
      sfx(rage || end ? 'swingHeavy' : 'swing',.83);
      const r=end ? 3.12 : 2.6;
      cut(p,{...timing,rotX,r1:r,a0:up ? -.98 : 1.72,a1:up ? 1.75 : -.97,oy:i===1 ? 1 : 1.22});
      strike(p,dmg,{rad:r,brk:end ? 5 : 2.5,knock:end ? 4 : 1.3,heavy:end,impact:rage && end ? 'slam' : end ? 'heavy' : 'normal',launch:end ? (rage ? 4 : 8) : 0});
      if (rage && end) {
        cut(p,{...timing,rotX:-.35,r1:r,ox:-.12});
        const c=p.fwd(1.75);
        Blood.pool(c.x,c.z,1.8); FX.groundCrack(c.x,c.z,{r:1.6,color:RED,dur:.82});
      }
    }],
    [wt+(end ? .119 : .081)/speed,()=>p.rig.pose(release,16*speed)],
    [cancel-.015/speed,()=>{p.trail.active=false;}],
  ];
  if (!rage && !end) events.push([wt+.064,()=>{
    cut(p,{rotX:rotX-.32,oy:1.28,r1:2.86,a0:1.2,a1:-.91,sparks:1,dur:.16,sweep:.06});
    strike(p,38000,{impact:'echo',knock:.45,brk:1,awaken:.36});
  }]);
  p.startAction({state:'attack',dur:cancel+.16/speed,cancel,events,
    update(dt) {
      p.vx*=Math.exp(-dt*14); p.vz*=Math.exp(-dt*14);
      if (input.wasPressed('KeyX')) p.queued=true;
    },
  });
}

// 剑气的圆心退到弹体后方，使新月前缘与实际碰撞位置重合。
export function wave(p,dmg,rad,tilt,angle=0,group=null) {
  const yaw=p.yaw+angle, rage=p.rage, c=p.fwd(.8), life=.73;
  const q=projectile({owner:p,...c,y:1.16,vx:Math.cos(yaw)*19,vz:-Math.sin(yaw)*19,r:rad,dmg,life,pierce:true,
    hitOpts:{...(rage ? bloodHit : iceHit),impactGroup:group,impact:group ? 'finish' : 'normal',
      blade:{angle:Math.PI*.5-tilt,y:0},knock:5,brk:8,stun:.46,launch:3},
    onUpdate(q,dt) {
      if (rage && Math.random()<dt*80) Blood.drop(q.x,q.y,q.z,q.vx*.16,rand(0,2),q.vz*.16,.046,true);
      FX.emit({x:q.x,y:q.y+rand(-.5,.5),z:q.z,vy:.6,size:.16,life:.19,color:rage ? [1,.02,.01] : [.3,.8,1]});
    },
  });
  const r=rad*1.36;
  cut(p,{follow:q,ox:-r,oy:0,rotX:tilt,yaw,a0:-1.18,a1:1.18,r0:.05,r1:r,crescent:true,dur:life,sparks:0});
}

export function enchant(p) {
  p.startAction({dur:.47,cancel:.34,events:[
    [0,()=>{
      p.rig.pose(p.rage ? leftWind : P.cast,22); sfx('cast');
      FX.energyGather(p,{r:2.8,dur:.28,rate:85,color:p.accent});
    }],
    [.23,()=>{
      p.buffT=18;
      p.rig.pose(p.rage ? {...P.spin,torso:[0,0,.26],neck:[0,0,-.36]} : P.a2h,28);
      FX.runeCircle(p.x,p.z,{r:2.3,dur:1.1,follow:p,color:p.accent});
      FX.burstRing(p.x,1.16,p.z,{r1:2.7,color:p.accent});
      if (p.rage) {
        sfx('blood'); Blood.spray(p.x,1.1,p.z,p.fx,p.fz,22);
      } else sfx('unsheathe');
    }],
  ]});
}

export function awaken(p,action) {
  p.startAction({...action,cleanup() {
    action.cleanup?.();
    p.awakenLock=p.noBlink=false; p.invuln=.45; G.cinematic=0;
  }});
  p.awakenLock=p.noBlink=true;
  p.invuln=action.dur+.3;
  G.cinematic=1.4;
  G.hud?.cutin();
  FX.screenTint({color:p.rage ? 0x1c0005 : 0x010e20,alpha:.48,dur:action.dur-.12});
  sfx('cast');
}

// 残影仅保存出刀瞬间的部件矩阵，复用角色几何和最多六组网格。
const ghostSlots=[];
const ghostInverse=new THREE.Matrix4();
let lastGhost=-1;
function createGhost(p) {
  const root=new THREE.Group(), parts=[];
  const material=new THREE.ShaderMaterial({
    uniforms:{color:{value:new THREE.Color()},age:{value:0},grain:{value:FX.tex.noise}},
    vertexShader:`
      varying float edge;
      varying vec3 world;
      void main() {
        vec4 mv=modelViewMatrix*vec4(position,1.);
        world=(modelMatrix*vec4(position,1.)).xyz;
        edge=1.-clamp(abs(dot(normalize(normalMatrix*normal),normalize(mv.xyz))),0.,1.);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform float age;
      uniform vec3 color;
      uniform sampler2D grain;
      varying float edge;
      varying vec3 world;
      void main() {
        vec2 coord=vec2(world.x+world.z,world.y);
        float streak=texture2D(grain,coord*vec2(.16,1.32)+vec2(age*.52,0.)).g;
        float dissolve=smoothstep(age-.16,age+.15,streak+.15);
        float rim=edge*edge;
        vec3 light=color*(.41+.81*rim)+vec3(.26)*rim;
        gl_FragColor=vec4(light,(.135+.57*rim)*dissolve*(1.-age));
      }`,
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  });
  p.inst.root.traverse(part=>{
    if (!part.isMesh) return;
    const mesh=new THREE.Mesh(part.geometry,material);
    mesh.matrixAutoUpdate=false;
    mesh.renderOrder=9;
    root.add(mesh);
    parts.push({part,mesh});
  });
  const slot={root,parts,material};
  ghostSlots.push(slot);
  return slot;
}

export function afterImage(p,color=ICE) {
  if (G.time-lastGhost<.05) return;
  const slot=ghostSlots.find(o=>!o.root.parent) || (ghostSlots.length<6 && createGhost(p));
  if (!slot) return;
  lastGhost=G.time;
  const {root,parts,material}=slot;
  p.root.updateWorldMatrix(true,true);
  ghostInverse.copy(p.root.matrixWorld).invert();
  for (const {part,mesh} of parts) {
    let visible=true;
    for (let o=part;o && o!==p.root;o=o.parent) if (!o.visible) { visible=false; break; }
    mesh.visible=visible;
    if (visible) mesh.matrix.multiplyMatrices(ghostInverse,part.matrixWorld);
  }
  material.uniforms.age.value=0;
  material.uniforms.color.value.setHex(color);
  root.position.set(p.x,p.y,p.z);
  root.rotation.y=p.yaw;
  root.scale.copy(p.root.scale);
  G.scene.add(root);
  FX.addEffect({
    update(dt) {
      material.uniforms.age.value+=dt/.28;
      return material.uniforms.age.value<1;
    },
    dispose(){root.removeFromParent();},
  });
}
