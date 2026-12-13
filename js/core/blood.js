// 非加色的液滴与贴地血迹。两批实例共用临时变换，命中密集时轮换覆盖。
import * as THREE from 'three';
import { rand } from '../game.js';

const TAU = 2 * Math.PI;
const drops = Array.from({length: 480}, () => ({active:false}));
const stains = Array.from({length: 112}, () => ({life:0}));
const dummy = new THREE.Object3D(), axis = new THREE.Vector3(0,1,0), v = new THREE.Vector3();
const tint = new THREE.Color();
let fluid, ground, nextDrop = 0, nextStain = 0;

function splatterMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.translate(128,128);
  const fill = ctx.createRadialGradient(-16,-15,8,0,0,85);
  fill.addColorStop(0,'#80000a'); fill.addColorStop(.8,'#a50612'); fill.addColorStop(1,'#4e0006');
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i=0;i<180;i++) {
    const a=i*TAU/180;
    const r=62+7*Math.cos(7*a)+5*Math.sin(13*a)+rand(-4,4);
    ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);
  }
  ctx.closePath(); ctx.fill();
  for (let i=0;i<55;i++) {
    const a=rand(0,TAU), r=rand(56,115), w=rand(1,6);
    ctx.beginPath();
    ctx.ellipse(Math.cos(a)*r,Math.sin(a)*r,Math.min(126-r,w*rand(1,3)),w,a,0,TAU);
    ctx.fill();
  }
  ctx.strokeStyle='rgba(255,115,103,.45)'; ctx.lineWidth=2;
  ctx.beginPath(); ctx.arc(0,0,52,3.7,4.46); ctx.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function initBlood(scene) {
  fluid = new THREE.InstancedMesh(new THREE.SphereGeometry(1,9,6),
    new THREE.MeshStandardMaterial({roughness:.26,metalness:.08,emissive:0x330003}),drops.length);
  // 在首帧预编译前分配实例颜色，避免第一次命中时切换着色器。
  fluid.setColorAt(0,tint);
  fluid.instanceColor.setUsage(THREE.DynamicDrawUsage);
  const plane = new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  plane.setAttribute('opacity',new THREE.InstancedBufferAttribute(new Float32Array(stains.length),1));
  ground = new THREE.InstancedMesh(plane,new THREE.ShaderMaterial({
    uniforms:{map:{value:splatterMap()}}, transparent:true, depthWrite:false,
    vertexShader:`attribute float opacity;
      varying vec2 st; varying float alpha;
      void main(){st=uv; alpha=opacity;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D map; varying vec2 st; varying float alpha;
      void main(){ vec4 c=texture2D(map,st); gl_FragColor=vec4(c.rgb,c.a*alpha); }`,
  }),stains.length);
  ground.renderOrder=2;
  plane.attributes.opacity.setUsage(THREE.DynamicDrawUsage);
  for (const batch of [fluid,ground]) {
    batch.frustumCulled=false; batch.count=0;
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(batch);
  }
}

export function pool(x,z,size=1,angle=rand(0,TAU)) {
  Object.assign(stains[nextStain],{x,z,size,angle,life:rand(3,5),age:0});
  nextStain=(nextStain+1)%stains.length;
}

export function drop(x,y,z,vx,vy,vz,r,mark=false) {
  Object.assign(drops[nextDrop],{x,y,z,vx,vy,vz,r,mark,flow:null,active:true,color:rand(.32,1)});
  nextDrop=(nextDrop+1)%drops.length;
}

// 每颗血珠在弧线上错开出发，抵达手掌后直接回收。
export function absorb(start,hand,fx,fz) {
  for (let i=0;i<32;i++) {
    const side=i%2 ? -.5 : .5;
    const d=drops[nextDrop];
    drop(start.x,start.y,start.z,0,0,0,rand(.042,.083));
    d.flow={start,hand,side,fx,fz,time:-i*.004};
  }
}

export function spray(x,y,z,dx,dz,n=16,power=1,angle=null) {
  const yaw = Math.atan2(dz,dx);
  for (let i=0;i<n;i++) {
    if (angle!=null && i%3!==0) {
      const tilt=angle+rand(-.28,.28), v=rand(2,7)*power*(i%5===1 ? -.7 : 1);
      const cross=Math.cos(tilt)*v, depth=rand(-2.6,2.1)*power;
      drop(x,y,z,dx*depth-dz*cross,Math.sin(tilt)*v+rand(.8,2.8),dz*depth+dx*cross,rand(.022,.059)*power,i%4===0);
      continue;
    }
    const a=yaw+rand(-1.25,1.25)+(i%5===1?Math.PI:0), speed=rand(1,6)*power;
    drop(x,y,z,Math.cos(a)*speed,rand(-1,5.4)*power,Math.sin(a)*speed,rand(.024,.068)*power,i%5===0);
  }
}

export function updateBlood(dt) {
  if (dt<=0) return;
  let count=0;
  for (const d of drops) {
    if (!d.active) continue;
    if (d.flow) {
      const f=d.flow, {start,hand,side,fx,fz}=f;
      const k=(f.time+=dt)/.26;
      if (k<0) continue;
      if (k>=1) { d.active=false; d.flow=null; continue; }
      const b=Math.sin(k*Math.PI);
      const x=start.x+(hand.x-start.x)*k-fz*b*side;
      const y=start.y+(hand.y-start.y)*k+b*(.78+side*.3);
      const z=start.z+(hand.z-start.z)*k+fx*b*side;
      d.vx=(x-d.x)/dt; d.vy=(y-d.y)/dt; d.vz=(z-d.z)/dt;
      d.x=x; d.y=y; d.z=z;
    } else {
      d.vy-=21*dt;
      d.x+=d.vx*dt; d.y+=d.vy*dt; d.z+=d.vz*dt;
      if (d.y<.025) {
        d.active=false;
        if (d.mark) pool(d.x,d.z,Math.min(1.15,d.r*14),-Math.atan2(d.vz,d.vx));
        continue;
      }
    }
    dummy.position.set(d.x,d.y,d.z);
    v.set(d.vx,d.vy,d.vz);
    dummy.scale.set(d.r,d.r*(1+Math.min(5,v.length()*.38)),d.r);
    dummy.quaternion.setFromUnitVectors(axis,v.normalize());
    dummy.updateMatrix();
    fluid.setColorAt(count,tint.setRGB(d.color,.003,.009));
    fluid.setMatrixAt(count++,dummy.matrix);
  }
  fluid.count=count;
  if (count) { fluid.instanceMatrix.needsUpdate=true; fluid.instanceColor.needsUpdate=true; }
  count=0;
  const opacity=ground.geometry.attributes.opacity;
  for (const s of stains) {
    if (s.age>=s.life || !s.life) continue;
    s.age+=dt;
    const size=s.size*(1-.68*Math.exp(-12*s.age));
    dummy.position.set(s.x,.028,s.z); dummy.rotation.set(0,s.angle,0);
    dummy.scale.set(size*1.32,1,size*.84); dummy.updateMatrix();
    opacity.setX(count,Math.max(0,Math.min(.88,(s.life-s.age)*.75)));
    ground.setMatrixAt(count++,dummy.matrix);
  }
  ground.count=count;
  if (count) { ground.instanceMatrix.needsUpdate=true; opacity.needsUpdate=true; }
}

export function clearBlood() {
  for (const d of drops) { d.active=false; d.flow=null; }
  for (const s of stains) s.life=0;
  fluid.count=ground.count=0;
}
