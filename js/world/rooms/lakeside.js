// 湖畔试验台（Boss 房）布景
// 圆形场地 arena = {cx, cz, r}；北侧（−z）是湖，南侧是缓坡；四根金属桅杆是落雷的视觉来源
import * as THREE from 'three';
import { G, rand } from '../../game.js';
import * as FX from '../../core/fx.js';
import { drawBullEmblem, rng } from '../../core/textures.js';
import { PropBatch, cloneProp, propInfo } from '../../core/assets.js';
import { scatterGrass } from '../env.js';

const sockPos = (prop, sock) => { const s = propInfo(prop)?.sockets?.[`${prop}__S_${sock}`]; return s ? new THREE.Vector3(...s) : new THREE.Vector3(); };
/** 部件本地坐标 → 世界坐标（yaw 绕 y 轴） */
function local(x, z, yaw, v) { const c = Math.cos(yaw), s = Math.sin(yaw); return new THREE.Vector3(x + v.x * c + v.z * s, v.y, z - v.x * s + v.z * c); }
/** 让部件正面（+z）朝向点 (tx, tz) 的 yaw */
const faceYaw = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

// 同一张可平铺的灰度图控制钢板拉丝、磨花和油渍的反光宽度。
function brushedSteel() {
  const c=document.createElement('canvas'), size=512;
  c.width=c.height=size;
  const g=c.getContext('2d'), rnd=rng(906);
  g.fillStyle='#c7c7c7'; g.fillRect(0,0,size,size);
  function tile(x,y,margin,draw) {
    for (const dx of [0,x<margin ? size : -size]) {
      if (dx && x>=margin && x<=size-margin) continue;
      for (const dy of [0,y<margin ? size : -size]) {
        if (dy && y>=margin && y<=size-margin) continue;
        draw(x+dx,y+dy);
      }
    }
  }
  for (let i=0;i<85;i++) {
    const r=12+rnd()*95, dark=rnd()>.48;
    tile(rnd()*size,rnd()*size,r,(x,y)=>{
      const a=g.createRadialGradient(x,y,0,x,y,r);
      a.addColorStop(0,dark ? '#47474777' : '#ffffff88');
      a.addColorStop(1,dark ? '#47474700' : '#ffffff00');
      g.fillStyle=a;
      g.fillRect(x-r,y-r,2*r,2*r);
    });
  }
  for (let i=0;i<4600;i++) {
    const scratch=i<130, a=scratch ? rnd()*Math.PI : -.21+rnd()*.022;
    const len=scratch ? 8+rnd()*62 : 3+rnd()*24;
    g.strokeStyle=scratch ? '#11111168' : rnd()<.5 ? '#ffffff55' : '#10101019';
    g.lineWidth=scratch ? 1.16 : .56;
    tile(rnd()*size,rnd()*size,len,(x,y)=>{
      g.beginPath(); g.moveTo(x,y); g.lineTo(x+len*Math.cos(a),y+len*Math.sin(a)); g.stroke();
    });
  }
  const map=new THREE.CanvasTexture(c);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.repeat.set(6,6);
  map.anisotropy=8;
  return map;
}

function arenaFloorTexture() {
  const size = 1024, c = document.createElement('canvas'); c.width = c.height = size * 2;
  const ctx = c.getContext('2d'), random = rng(36), mid = size / 2;
  ctx.scale(2, 2);
  ctx.fillStyle = '#22282d'; ctx.fillRect(0, 0, size, size);
  const base = ctx.createRadialGradient(mid, mid, 90, mid, mid, mid);
  base.addColorStop(0, '#38393b'); base.addColorStop(0.55, '#2c333b'); base.addColorStop(1, '#171c22');
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  // 扇形钢板、压缝和内外双层轮缘。
  for (let i = 0; i < 32; i++) {
    const a0 = i / 32 * Math.PI * 2, a1 = (i + 1) / 32 * Math.PI * 2;
    ctx.beginPath(); ctx.arc(mid, mid, 454, a0 + 0.009, a1 - 0.009); ctx.arc(mid, mid, 242, a1 - 0.009, a0 + 0.009, true); ctx.closePath();
    ctx.fillStyle = i % 4 === 0 ? 'rgba(145,91,51,0.13)' : `rgba(175,190,198,${0.025 + random() * 0.035})`; ctx.fill();
    ctx.strokeStyle = 'rgba(8,12,16,0.72)'; ctx.lineWidth = 3; ctx.stroke();
    const a = (a0 + a1) * 0.5;
    ctx.beginPath(); ctx.moveTo(mid + Math.cos(a) * 250, mid + Math.sin(a) * 250); ctx.lineTo(mid + Math.cos(a) * 448, mid + Math.sin(a) * 448);
    ctx.strokeStyle = 'rgba(4,8,12,0.56)'; ctx.lineWidth = 2; ctx.stroke();
  }
  for (const [r, w, col] of [[185, 5, '#78603f'], [236, 3, '#8c7048'], [455, 7, '#716047'], [482, 4, '#11181e']]) {
    ctx.beginPath(); ctx.arc(mid, mid, r, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
  }
  // 紧固件、刻度与磨损细痕。
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * Math.PI * 2, r = i % 2 ? 468 : 224, x = mid + Math.cos(a) * r, y = mid + Math.sin(a) * r;
    ctx.beginPath(); ctx.arc(x, y, i % 4 === 0 ? 6 : 3, 0, Math.PI * 2);
    ctx.fillStyle = i % 4 === 0 ? '#9b8055' : '#131a20'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(mid + Math.cos(a) * 195, mid + Math.sin(a) * 195); ctx.lineTo(mid + Math.cos(a) * 218, mid + Math.sin(a) * 218);
    ctx.strokeStyle = 'rgba(205,178,126,0.36)'; ctx.lineWidth = 3; ctx.stroke();
  }
  // 中央轴承的车削刻线、凹槽和黄铜铆钉。
  for (const [radius,width,col] of [[164,2,'#161b21'],[168,1,'#685c4e'],[180,1,'#171d22'],
    [189,1,'#aa8050'],[192,2,'#11171b'],[231,1.4,'#696258'],[239,2,'#191c21']]) {
    ctx.beginPath();ctx.arc(mid,mid,radius,0,Math.PI*2);
    ctx.lineWidth=width;ctx.strokeStyle=col;ctx.stroke();
  }
  for (let i=0;i<24;i++) {
    ctx.save(); ctx.translate(mid,mid); ctx.rotate(i*Math.PI/12);
    for (const [r,offset,col] of [[4.2,0,'#14161b'],[3.1,-.5,'#ad895e'],[2.5,.23,'#5c4c38'],[1.15,0,'#191d1e']]) {
      ctx.fillStyle=col; ctx.beginPath();ctx.arc(174+offset,0,r,0,Math.PI*2);ctx.fill();
    }
    for(let k=0;k<3;k++) {
      ctx.fillStyle='rgba(172,155,125,.43)';
      ctx.fillRect(171,10+k*4,5,.95);
    }
    ctx.restore();
  }
  const emblem = ctx.createRadialGradient(mid, mid, 40, mid, mid, 220);
  emblem.addColorStop(0, 'rgba(103,33,31,0.52)'); emblem.addColorStop(1, 'rgba(77,26,24,0.12)');
  ctx.fillStyle = emblem; ctx.beginPath(); ctx.arc(mid, mid, 220, 0, Math.PI * 2); ctx.fill();
  const badge = document.createElement('canvas'); badge.width = badge.height = 720;
  const ink = badge.getContext('2d');
  ink.translate(360, 360); ink.rotate(Math.PI / 2); ink.scale(2, 2);
  drawBullEmblem(ink, 0, 0, 156, 'rgba(205,121,78,0.64)', 5);
  ctx.drawImage(badge, mid - 180, mid - 180, 360, 360);
  for (let i = 0; i < 32; i++) {
    ctx.save(); ctx.translate(mid,mid); ctx.rotate((i+0.5)*Math.PI/16);
    for (const side of [-1,1]) {
      ctx.fillStyle = '#141c23'; ctx.fillRect(272, side*12-2, 147, 4);
      ctx.fillStyle = '#64605c'; ctx.fillRect(272, side*12+2, 147, 1);
      for (const x of [259,436]) {
        ctx.beginPath(); ctx.arc(x,side*12,4.2,0,Math.PI*2); ctx.fillStyle = '#171819'; ctx.fill();
        ctx.beginPath(); ctx.arc(x,side*12-0.5,2.6,0,Math.PI*2); ctx.fillStyle = '#837162'; ctx.fill();
      }
    }
    ctx.restore();
  }
  for (let i = 0; i < 4200; i++) {
    const x = random() * size, y = random() * size, len = 2 + random() * 16;
    ctx.strokeStyle = random() < 0.5 ? 'rgba(211,190,157,0.07)' : 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len * (random() - 0.5), y + len * (random() - 0.5)); ctx.stroke();
  }
  const pixels = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = 10 * (random() - 0.5);
    for (let k = i; k < i+3; k++) pixels.data[k] += grain;
  }
  ctx.putImageData(pixels, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function buildArenaSeal(cx, cz, radius) {
  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  const seal = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, energy: { value: new THREE.Color() } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float time; uniform vec3 energy;
      const float TAU = 6.28318530718;
      float ringLine(float r, float at, float w){ return 1.0 - smoothstep(w, w * 2.2, abs(r - at)); }
      void main(){
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p), a = atan(p.y, p.x);
        float rings = ringLine(r, 0.29, 0.004) + ringLine(r, 0.52, 0.003) + ringLine(r, 0.76, 0.003) + ringLine(r, 0.94, 0.0025);
        float ticks64 = 1.0 - smoothstep(0.012, 0.028, abs(fract((a + TAU) / TAU * 64.0) - 0.5));
        float ticks24 = 1.0 - smoothstep(0.018, 0.045, abs(fract((a + TAU) / TAU * 24.0) - 0.5));
        float tickBand = ticks64 * step(0.80, r) * (1.0 - step(0.93, r));
        float runeBand = ticks24 * step(0.57, r) * (1.0 - step(0.72, r));
        float arcs = ringLine(r, 0.76, 0.012) * step(0.32, fract(a * 2.0 + time * 0.035));
        float center = ringLine(r, 0.29, 0.014) * (0.45 + 0.25 * sin(time * 1.4));
        float fade = 1.0 - smoothstep(0.96, 1.0, r);
        vec3 cyan = vec3(0.035, 0.17, 0.26);
        vec3 amber = vec3(0.25, 0.12, 0.035);
        float goldMix = clamp(runeBand * 0.8 + arcs * 0.45, 0.0, 1.0);
        vec3 col = mix(cyan, amber, goldMix);
        float ink = rings * 0.075 + tickBand * 0.1 + runeBand * 0.065 + arcs * 0.08 + center * 0.06;
        float pulse = 0.78 + 0.22 * sin(time * 1.1 + r * 8.0);
        float slot = fract(a / TAU * 32.0);
        float bank = (smoothstep(.10,.13,slot)-smoothstep(.87,.90,slot)) * ringLine(r,.875,.004);
        float tick = tickBand * step(.89,r);
        float wave = .36+.64*pow(.5+.5*cos(4.*a-time*1.35),3.);
        vec3 light = energy * ((bank + tick*.65)*wave + arcs*.14 + center*.12);
        gl_FragColor = vec4((col * pulse * ink + light)*fade, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, toneMapped: false,
  }));
  seal.rotation.x = -Math.PI / 2;
  seal.position.y = 0.035;
  seal.renderOrder = 3;
  seal.frustumCulled = false;
  group.add(seal);
  const brass = new THREE.MeshStandardMaterial({ color: 0x332d25, metalness: 0.48, roughness: 0.72 });
  const rail = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.94, 0.028, 8, 192), brass);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = 0.052;
  rail.receiveShadow = true;
  group.add(rail);
  return { group, update(t) {
    const u = seal.material.uniforms, b = G.boss;
    u.time.value = t;
    u.energy.value.setHex(b?.shielded ? 0xffbc3a : b?.phase === 3 ? 0xff3823 : b?.phase === 2 ? 0xa678ff : 0x50a9dc);
  } };
}

// 外圈铺设防滑板和嵌灯护栏。沿圆周展开 UV，复用一段钢板刻线和检修格栅。
function buildPerimeter(cx, cz, r) {
  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  const tile = document.createElement('canvas');
  tile.width = 512; tile.height = 1024;
  const ctx = tile.getContext('2d'), random = rng(917);
  const fill = (color, ...rect) => { ctx.fillStyle = color; ctx.fillRect(...rect); };
  fill('#111820', 0, 0, 512, 1024);
  for (const x of [4, 260]) {
    for (const y of [78, 512]) {
      fill('#545456', x, y, 246, 425);
      fill(x === 4 ? '#33373d' : '#2c3239', x+2, y+3, 244, 422);
      for (const u of [x+12, x+225]) for (const v of [y+18,y+395]) {
        fill('#181d23',u,v,10,10); fill('#6e6051',u+1,v+1,7,6);
      }
      for (let j=0;j<16;j++) {
        fill('#15181d',x+48,y+97+14*j,150,9);
        fill('#494d51',x+48,y+106+14*j,150,2);
      }
    }
  }
  for (let i=-1;i<8;i++) {
    ctx.save(); ctx.translate(i*64,14); ctx.transform(1,0,.65,1,0,0);
    fill('#956330',0,0,34,44); ctx.restore();
  }
  for (const y of [65,951,989]) fill('#896445',0,y,512,6);
  for (let i=0;i<26000;i++) fill(random()>.5?'#0002':'#fff1',random()*512,random()*1024,1,random()*5);
  const texture = new THREE.CanvasTexture(tile);
  texture.wrapS = THREE.RepeatWrapping; texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
  const geo = new THREE.RingGeometry(17.78, r+.4, 256, 1);
  const uv = geo.attributes.uv;
  for (let i=0;i<uv.count;i++) uv.setXY(i, (i%257)/256*32, i<257 ? 0 : 1);
  const floor = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map:texture, bumpMap:texture, bumpScale:.032, roughness:.76, metalness:.59, envMapIntensity:.79,
  }));
  floor.rotation.x = -Math.PI/2; floor.position.y = .018; floor.receiveShadow = true;
  group.add(floor);

  const iron = new THREE.MeshStandardMaterial({color:0x29303a, metalness:.74,roughness:.46});
  const bronze = new THREE.MeshStandardMaterial({color:0x996136, metalness:.7,roughness:.41});
  const bulbs = new THREE.MeshBasicMaterial({color:0xff983b});
  bulbs.color.multiplyScalar(2.5);
  // 低矮的护栏沿实际碰撞边界排列，镜头从场外观察也能看到玩家。
  const cube = new THREE.BoxGeometry(), o = new THREE.Object3D();
  const segments = (count, mat, radius, y, width, height, depth, offset=0) => {
    const mesh = new THREE.InstancedMesh(cube,mat,count);
    for(let i=0;i<count;i++){
      const a = (i+offset)*Math.PI*2/count;
      o.position.set(radius*Math.cos(a), y, radius*Math.sin(a));
      o.rotation.y = -a; o.scale.set(depth,height,width);
      o.updateMatrix(); mesh.setMatrixAt(i,o.matrix);
    }
    mesh.receiveShadow = mat !== bulbs; group.add(mesh);
  };
  segments(64,iron,r+.35,.36,2.75,.72,.58);
  segments(64,bronze,r+.35,.77,2.76,.11,.68);
  segments(64,bronze,r+.35,.12,2.76,.08,.68);
  segments(64,iron,r+.33,.48,.29,.96,.88,.5);
  segments(64,bulbs,r+.33,.88,.31,.09,.89,.5);
  segments(64,bulbs,r+.04,.49,1.18,.063,.082);
  return group;
}

export function buildLakeside(scene, arena, { lakeZ = -40, lights } = {}) {
  const { cx, cz, r } = arena;
  const group = new THREE.Group(); group.name = 'lakeside';
  const obstacles = [];
  const steel = arenaFloorTexture(), finish = brushedSteel();
  const arenaFloor = new THREE.Mesh(
    new THREE.CircleGeometry(17.8, 160),
    new THREE.MeshStandardMaterial({ map:steel, bumpMap:steel, bumpScale:.028, color:0xb5c3d0,
      roughnessMap:finish, roughness:.84, metalness:.61, envMapIntensity:.76 }),
  );
  arenaFloor.rotation.x = -Math.PI / 2; arenaFloor.position.set(cx, 0.022, cz); arenaFloor.receiveShadow = true;
  group.add(arenaFloor);
  const seal = buildArenaSeal(cx, cz, 18.5);
  group.add(seal.group, buildPerimeter(cx,cz,r));
  const B = new PropBatch('lakeside');
  const at = (a, R) => [cx + Math.cos(a) * R, cz + Math.sin(a) * R];

  // ---- 南侧缓坡（坡面朝向场地中心）----
  for (let i = 0; i <= 11; i++) {
    const a = 0.05 + (i / 11) * 3.14;
    const [x, z] = at(a, r + 7.5);
    B.add('hill_edge', x, z, faceYaw(x, z, cx, cz), [1.15, rand(0.9, 1.4), 1]);
  }
  // 东西两侧外沿也补几段，让场地看起来是一块被丘陵环抱的湖湾
  for (const a of [-0.25, -0.55, Math.PI + 0.42, Math.PI + 0.72]) {
    const [x, z] = at(a, r + 9);
    B.add('hill_edge', x, z, faceYaw(x, z, cx, cz), [1.1, rand(0.7, 1.0), 1]);
  }

  // 沿护栏布置发电机、旗杆与检修台，在后方山坡留出湖景。
  for (let i=0; i<8; i++) {
    const a = i*Math.PI/4;
    const [x,z] = at(a, r+2.15);
    const yaw = faceYaw(x,z,cx,cz);
    B.add('generator',x,z,yaw,1.14);
    for (const side of [-1,1]) {
      const [u,v] = at(a+side*.105,r+2.24);
      B.add(i%2 ? 'exp_tank' : 'banner_pole',u,v,yaw, i%2 ? 1.06 : .95);
    }
  }

  // ---- 四根落雷桅杆 ----
  const rods = [];
  for (const a of [0.7, 2.45, 3.85, 5.55]) {
    const [x, z] = at(a, r - 5.5);
    const yaw = rand(0, 6.28);
    B.add('lightning_rod', x, z, yaw);
    obstacles.push({ x, z, r: 0.55, h: 9 });
    rods.push(local(x, z, yaw, sockPos('lightning_rod', 'tip')));
  }

  // ---- 枯树（场地外）----
  const treeSpots = [[-0.4, 9], [0.5, 12], [1.2, 8], [1.9, 14], [2.6, 10], [3.4, 7], [-0.9, 6], [4.1, 11]];
  for (const [a, d] of treeSpots) {
    const [x, z] = at(a + Math.PI * 0.0, r + d);
    if (z < lakeZ + 3) continue;
    B.add(Math.random() < 0.5 ? 'dead_tree_a' : 'dead_tree_b', x, z, rand(0, 6.28), rand(0.9, 1.35));
  }
  // 灌木
  for (let i = 0; i < 18; i++) { const [x, z] = at(rand(0.1, 2.85), r + rand(1, 6)); B.add('bush', x, z, rand(0, 6.28), rand(0.7, 1.3)); }

  // ---- 废弃的帝国试验设备（东南角）----
  const eq = (prop, a, R, yawOff = 0, s = 1, col = 0) => {
    const [x, z] = at(a, R); const yaw = faceYaw(x, z, cx, cz) + yawOff;
    B.add(prop, x, z, yaw, s);
    if (col) obstacles.push({ x, z, r: col, h: 2.5 });
    return { x, z, yaw };
  };
  const gen = eq('generator', 0.95, r + 2.7, 0.2);
  const tank = eq('exp_tank', 1.12, r + 2.2, -0.3);
  eq('summoner_broken', 1.23, r + 2.6, 0.6);
  eq('crate_stack', 1.32, r + 3.5, 0.4);
  eq('crate', 1.48, r + 1.2, 1.1); eq('barrel', 1.39, r + 1.6, 0); eq('barrel', 1.41, r + 1.6, 0);
  // 西南角：瞭望台 + 旗杆
  eq('watch_platform', 2.13, r + 4.5, 0.3);
  eq('banner_pole', 2.75, r + 1.5, 0);

  // 草仅生长在护栏外的土层。
  const grass = new PropBatch('lakeside-grass');
  scatterGrass(grass, 3200, cx - 75, cx + 75, lakeZ + 1.5, cz + 70, (x, z) => {
    const d = Math.hypot(x - cx, z - cz);
    if (d < r + 1.2) return 0;
    return 1;
  });
  group.add(B.build());
  group.add(grass.build({ castShadow: false }));

  // ---- 路灯（3 盏，暖色点光源）----
  // 两盏近身光源使用场景现有的固定灯池。刀尖的余光会在钢板和装甲上移动。
  const bladeLight = lights.add({x:cx,y:1,z:cz,intensity:0,distance:4.6,decay:1.6});
  const coreLight = lights.add({x:cx,y:2,z:cz,intensity:0,distance:5.7,decay:1.7});
  const tip = new THREE.Vector3();
  const lamps = [];
  for (const a of [2.0, 2.9, -2.6]) {
    const [x, z] = at(a, r + 0.8);
    const yaw = faceYaw(x, z, cx, cz) + Math.PI / 2;
    const lp = cloneProp('lamp_post');
    lp.root.position.set(x, 0, z); lp.root.rotation.y = yaw;
    group.add(lp.root);
    const p = local(x, z, yaw, sockPos('lamp_post', 'light'));
    const L = lights.add({ x: p.x, y: p.y - 0.25, z: p.z, color: 0xffb060, intensity: 30, distance: 18, decay: 1.6, room: 0 });
    lamps.push({ L, ph: rand(0, 6) });
  }
  // 实验罐的绿光、发电机的电弧点
  const tp = local(tank.x, tank.z, tank.yaw, sockPos('exp_tank', 'glow'));
  const tankL = lights.add({ x: tp.x, y: tp.y, z: tp.z, color: 0x60ff90, intensity: 8, distance: 7, decay: 2, room: 0 });
  const arcP = local(gen.x, gen.z, gen.yaw, sockPos('generator', 'arc'));

  scene.add(group);

  let arcT = 1;
  return {
    group, obstacles, rods, anchors: {},
    update(t, dt) {
      if (!group.visible) return;
      seal.update(t);
      const p=G.player,b=G.boss;
      if (p?.root.visible && p.alive) {
        p.bladeTip.getWorldPosition(tip);
        bladeLight.x=tip.x; bladeLight.y=Math.max(.5,tip.y); bladeLight.z=tip.z;
        bladeLight.col.setHex(p.accent);
        const intensity=p.trail.active ? (p.rage ? 5.8 : 4.2) : .72 + .19*Math.sin(4*t);
        bladeLight.intensity+=(intensity-bladeLight.intensity)*(1-Math.exp(-dt*19));
      } else bladeLight.intensity=0;
      if (b?.root.visible && b.alive) {
        coreLight.x=b.x+b.fx*1.8; coreLight.z=b.z+b.fz*1.8; coreLight.y=b.y+1.36;
        coreLight.col.setHex(b.shielded ? 0xffc04b : b.enraged ? 0xff2509 : 0xff6325);
        coreLight.intensity=(b.enraged ? 4.8 : 2.5) + Math.sin(t*4.2)*.46;
      } else coreLight.intensity=0;
      for (const l of lamps) l.L.intensity = 28 + Math.sin(t * 9 + l.ph) * 1.5 + (Math.random() < 0.004 ? -16 : 0);
      tankL.intensity = 7 + Math.sin(t * 2.3) * 2;
      arcT -= dt;
      if (arcT <= 0 && FX.arc) {
        arcT = rand(0.8, 2.6);
        FX.arc(arcP.x - 0.35, arcP.y, arcP.z, arcP.x + 0.35, arcP.y + rand(-0.1, 0.1), arcP.z, { color: 0x9ad0ff, width: 0.06, dur: 0.12 });
      }
    },
  };
}
