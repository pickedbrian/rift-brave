// 夜间野外环境：夜空、月亮、湖面（沿整条路线的湖岸线）、远山（跟随镜头）、地面、月光、远景地标
import * as THREE from 'three';
import { G, rand } from '../game.js';
import * as FX from '../core/fx.js';
import { PropBatch, props, cloneProp } from '../core/assets.js';
import { shoreZ, ROUTE_X0, ROUTE_X1 } from './route.js';

function grassTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#1d2a17'; g.fillRect(0, 0, 512, 512);
  // 色斑
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * 512, y = Math.random() * 512, r = 10 + Math.random() * 40;
    const k = Math.random();
    g.fillStyle = k < 0.5 ? `rgba(40,58,28,${0.25 + Math.random() * 0.3})` : k < 0.85 ? `rgba(18,26,14,${0.3 + Math.random() * 0.3})` : `rgba(52,48,30,${0.2 + Math.random() * 0.2})`;
    for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) { g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill(); }
  }
  // 草叶短线
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 512, y = Math.random() * 512, l = 3 + Math.random() * 6, a = -Math.PI / 2 + (Math.random() - 0.5) * 0.9;
    g.strokeStyle = `rgba(${60 + Math.random() * 40},${80 + Math.random() * 50},${40 + Math.random() * 20},${0.25 + Math.random() * 0.35})`;
    g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const skyVS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`;
const skyFS = `varying vec3 vDir; uniform vec3 moonDir; uniform float time;
  float hash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  void main(){
    vec3 d = normalize(vDir); float h = d.y;
    vec3 zen=vec3(.005,.012,.04), mid=vec3(.016,.036,.084), hor=vec3(.025,.059,.099);
    vec3 col = mix(hor, mid, smoothstep(0.0, 0.18, h)); col = mix(col, zen, smoothstep(0.18, 0.8, h));
    if (h < 0.0) col = hor * 0.6;
    // 星星
    vec3 cell = floor(d * 220.0); float s = hash(cell);
    float tw = 0.6 + 0.4 * sin(time * 2.0 + s * 40.0);
    col += vec3(0.8,0.85,1.0) * step(0.9975, s) * smoothstep(0.05, 0.3, h) * tw * 0.9;
    // 月亮光晕
    float m = max(dot(d, moonDir), 0.0);
    col += vec3(0.35,0.45,0.7) * pow(m, 40.0) * 0.6 + vec3(0.2,0.28,0.45) * pow(m, 6.0) * 0.25;
    col += vec3(1.0,0.97,0.88) * smoothstep(0.9993, 0.9996, m) * 1.6;
    gl_FragColor = vec4(col, 1.0);
  }`;

const lakeFS = `#include <fog_pars_fragment>
  uniform float time; uniform vec3 moonDir; uniform vec3 camPos; varying vec3 vW;
  float n2(vec2 p){ return sin(p.x)*sin(p.y); }
  void main(){
    vec2 p = vW.xz * 0.35;
    float w = n2(p + vec2(time*0.4, time*0.25)) * 0.5 + n2(p*2.3 - vec2(time*0.3, -time*0.5)) * 0.3 + n2(p*5.1 + time*0.8) * 0.15;
    vec3 nrm = normalize(vec3(w*0.25, 1.0, w*0.18));
    vec3 v = normalize(camPos - vW);
    float fres = pow(1.0 - max(dot(nrm, v), 0.0), 4.0);
    vec3 base = vec3(0.01,0.03,0.07);
    vec3 sky = vec3(0.06,0.1,0.18);
    vec3 r = reflect(-v, nrm);
    float spec = pow(max(dot(r, moonDir), 0.0), 220.0) * 3.0 + pow(max(dot(r, moonDir), 0.0), 18.0) * 0.12;
    vec3 col = mix(base, sky, fres) + vec3(0.85,0.9,1.0) * spec;
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }`;
const lakeVS = `varying vec3 vW;
  #include <fog_pars_vertex>
  void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
  }`;

/**
 * 撒草：在 [x0,x1]×[z0,z1] 内随机放 n 丛草；accept(x, z) 返回保留概率（0~1）
 */
export function scatterGrass(batch, n, x0, x1, z0, z1, accept = () => 1) {
  let k = 0, guard = n * 6;
  while (k < n && guard-- > 0) {
    const x = rand(x0, x1), z = rand(z0, z1);
    if (Math.random() > accept(x, z)) continue;
    batch.add('grass_clump', x, z, rand(0, 6.28), rand(0.8, 1.5));
    k++;
  }
  return batch;
}

export function buildEnv(scene, renderer, { arena = { cx: 0, cz: 0, r: 28 }, lakeZ = -40 } = {}) {
  const env = { lights: [], update: null };
  scene.background = new THREE.Color(0x05080f);
  scene.fog = new THREE.Fog(0x142439, 16, 77);
  scene.environmentIntensity = .275;
  renderer.toneMappingExposure = 1.16;

  const moonDir = new THREE.Vector3(-.4, .61, -.79).normalize();
  // 天空
  const skyMat = new THREE.ShaderMaterial({ vertexShader: skyVS, fragmentShader: skyFS, uniforms: { moonDir: { value: moonDir }, time: { value: 0 } }, side: THREE.BackSide, depthWrite: false, fog: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);

  // 光照：冷色月光（唯一投影光源）+ 蓝紫半球光
  const hemi = new THREE.HemisphereLight(0x8ba7df, 0x503834, .87);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xb8d7ff, 2.85);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera; sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 1; sc.far = 120;
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.03;
  scene.add(moon); scene.add(moon.target);
  // 角色补光：暖色，跟随主角，让人物不至于全黑
  const rim = new THREE.DirectionalLight(0xffb46b, 1.57);
  rim.position.set(30, 12, 20); scene.add(rim); scene.add(rim.target);

  // 地面只覆盖领主房与周边缓冲，湖面和远景继续提供纵深。
  const GW = Math.max(220, arena.r * 8), GD = 360, GCX = (ROUTE_X0 + ROUTE_X1) / 2, GCZ = 40;
  const gt = grassTexture(); gt.repeat.set(GW / 8.5, GD / 8.5);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GW, GD), new THREE.MeshStandardMaterial({ map: gt, roughness: 0.95, metalness: 0, color: 0xd0dcc4 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(GCX, 0, GCZ); ground.receiveShadow = true;
  scene.add(ground);
  // 场地内略亮的一圈（踩踏过的泥土感）
  const dirt = new THREE.Mesh(new THREE.CircleGeometry(arena.r - 2, 48), new THREE.MeshStandardMaterial({ color: 0x2a2a1c, roughness: 1, transparent: true, opacity: 0.35, depthWrite: false }));
  dirt.rotation.x = -Math.PI / 2; dirt.position.set(arena.cx, 0.01, arena.cz); dirt.receiveShadow = true;
  scene.add(dirt);

  // 湖面（北侧）
  const lakeMat = new THREE.ShaderMaterial({ vertexShader: lakeVS, fragmentShader: lakeFS, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, moonDir: { value: moonDir }, camPos: { value: new THREE.Vector3() } }]) });
  // 湖面：南缘沿湖岸线 shoreZ(x) 弯曲的长条（x 方向分段）
  const LX0 = ROUTE_X0 - 220, LX1 = ROUTE_X1 + 240, LZN = -340, SEG = 260;
  const lpos = [], lidx = [];
  for (let i = 0; i <= SEG; i++) {
    const x = LX0 + (LX1 - LX0) * (i / SEG);
    lpos.push(x, 0, shoreZ(x) + 0.6, x, 0, LZN);
    if (i < SEG) { const b = i * 2; lidx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const lakeGeo = new THREE.BufferGeometry();
  lakeGeo.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3)); lakeGeo.setIndex(lidx);
  const lake = new THREE.Mesh(lakeGeo, lakeMat);
  lake.position.y = 0.03;
  scene.add(lake);
  // 湖岸石（Blender 部件 shore_rock / rock_b，实例化），沿整条湖岸线
  const shoreB = new PropBatch('shore');
  for (let x = LX0 + 20; x < LX1 - 20; x += rand(5, 9)) {
    const z = shoreZ(x);
    shoreB.add('shore_rock', x, z + rand(-1.2, 1.2), rand(0, 6.28), rand(0.8, 1.6), -0.15);
    if (Math.random() < 0.3) shoreB.add('rock_b', x + rand(-2, 2), z + rand(0.5, 3), rand(0, 6.28), rand(0.4, 0.8), -0.2);
  }
  scene.add(shoreB.build({ noCast: ['shore_rock'] }));

  // 远景层（远山部件 + 程序化山脊）跟随镜头水平移动：距离足够远，看不出视差，
  const far = new THREE.Group(); far.name = 'far';
  const farB = new PropBatch('far');
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand(-0.05, 0.05), R = rand(150, 175);
    farB.add('far_mountain', Math.cos(a) * R, Math.sin(a) * R, Math.atan2(-Math.cos(a), -Math.sin(a)), [rand(0.9, 1.3), rand(0.7, 1.2), 1]);
  }
  far.add(farB.build({ castShadow: false }));
  far.traverse((o) => { o.frustumCulled = false; });
  scene.add(far);

  // 远景地标：湖心灯塔（旋转灯室 + 红色信标）、南坡废弃实验塔（暗红警示灯）
  // 信标光晕用不受雾影响的加色精灵，保证 100 m 以外仍能看到红点
  const beaconMat = () => new THREE.SpriteMaterial({ map: FX.tex.glow, color: 0xff3a24, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
  const lh = cloneProp('lighthouse', { cast: false });
  lh.root.position.set(arena.cx + 58, 0, lakeZ - 92);
  lh.root.rotation.y = rand(0, 6.28);
  scene.add(lh.root);
  const lhGlow = new THREE.Sprite(beaconMat()); lhGlow.scale.setScalar(9);
  lh.sockets.beacon.add(lhGlow);
  const tw = cloneProp('test_tower', { cast: false });
  tw.root.position.set(arena.cx - 34, 0, arena.cz + 66);
  tw.root.rotation.y = 0.6;
  scene.add(tw.root);
  const twGlow = new THREE.Sprite(beaconMat()); twGlow.scale.setScalar(4);
  tw.sockets.light.add(twGlow);

  // 远山：环形低模山脊（只有剪影，靠雾融入夜空）
  const mtnMat = new THREE.MeshStandardMaterial({ color: 0x0e1626, roughness: 1, flatShading: true });
  const mtn = new THREE.Group();
  for (let k = 0; k < 3; k++) {
    const R = 190 + k * 35, seg = 90, pos = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const hgt = 18 + k * 12 + Math.sin(a * 5 + k) * 10 + Math.sin(a * 13 + k * 2) * 5 + Math.abs(Math.sin(a * 2.3 + k)) * 18;
      pos.push(Math.cos(a) * R, -2, Math.sin(a) * R, Math.cos(a) * (R + 8), hgt, Math.sin(a) * (R + 8));
      if (i < seg) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const mm = mtnMat.clone(); mm.color.offsetHSL(0, 0, -k * 0.02);
    const m = new THREE.Mesh(g, mm); m.material.side = THREE.DoubleSide;
    mtn.add(m);
  }
  far.add(mtn);

  // 细小的热屑沿场地边缘飘散
  let ffT = 0;
  env.update = (t, dt) => {
    skyMat.uniforms.time.value = t;
    lakeMat.uniforms.time.value = t;
    lakeMat.uniforms.camPos.value.copy(G.camera.position);
    sky.position.copy(G.camera.position);
    far.position.set(G.camera.position.x,0,G.camera.position.z);
    // 阴影范围跟随主角
    const p = G.player || { x: 0, z: 0 };
    moon.target.position.set(p.x, 0, p.z);
    moon.position.copy(moon.target.position).addScaledVector(moonDir,61);
    rim.position.set(p.x+34,14,p.z+21);
    rim.target.position.set(p.x, 1, p.z);
    props.wind.value = t;
    // 灯室旋转：遮光板转到正面时信标变亮
    if (lh.parts.lamp) lh.parts.lamp.rotation.y = t * 0.5;
    lhGlow.material.opacity = 0.55 + 0.45 * Math.max(0, Math.sin(t * 1.0));
    twGlow.material.opacity = (t % 2.4) < 1.2 ? 0.9 : 0.15;
    ffT += dt;
    if (ffT > 0.08) {
      ffT = 0;
      const a = Math.random() * Math.PI * 2, R = rand(4, arena.r + 6);
      FX.emit({ x: p.x + Math.cos(a) * R * 0.6, y: rand(0.3, 2.4), z: p.z + Math.sin(a) * R * 0.6, vx: rand(-0.3, 0.3), vy: rand(-0.1, 0.25), vz: rand(-0.3, 0.3), life: rand(2, 3.5), size: .086, color: [1.23,.62,.23], alpha:.72, drag: 0.2 });
    }
  };
  env.moon = moon;
  return env;
}
