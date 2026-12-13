// 资源加载：Blender 导出的角色 GLB（assets/models/chars.glb）
// 结构：CHAR__<char> / <char>__model / <char>__<joint>...，插槽 <char>__S_<name>，网格 <char>__mN
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig, collectMaterials } from '../actors/rig.js';

const CHARS_URL = new URL('../../assets/models/chars.glb', import.meta.url).href;
// 自发光强度（emissive 最大分量 × intensity）达到此值视为发光部件：受击不闪白、不投影
const GLOW_LEVEL = 1.5;

let promise = null;
export const assets = { gltf: null, chars: {}, loadMs: 0 };

// onProgress(loaded, total)：total 未知时为 0
export function loadAssets(onProgress) {
  if (promise) return promise;
  const t0 = performance.now();
  promise = new GLTFLoader().loadAsync(CHARS_URL, (e) => onProgress && onProgress(e.loaded, e.lengthComputable ? e.total : 0))
    .then((gltf) => {
      assets.gltf = gltf;
      for (const o of gltf.scene.children) {
        if (!o.name.startsWith('CHAR__')) continue;
        assets.chars[o.name.slice(6)] = o;
        o.traverse((c) => {
          if (!c.isMesh) return;
          const m = c.material, e = m.emissive;
          if (e && Math.max(e.r, e.g, e.b) * m.emissiveIntensity >= GLOW_LEVEL) m.userData.noFlash = true;
          if (m.userData.tuned) return;
          m.userData.tuned = true;
          // 夜景下主角脸部偏白发灰：皮肤压暗、加暖、提高粗糙度；眼睛发光减弱，避免泛光糊掉五官
          if (m.name === 'H_Skin') { m.color.multiplyScalar(0.72); m.color.r *= 1.06; m.roughness = Math.max(m.roughness, 0.72); m.metalness = 0; }
          if (m.name === 'H_Eye') m.emissiveIntensity *= 0.45;
        });
      }
      assets.loadMs = performance.now() - t0;
      return assets;
    })
    .catch((err) => { promise = null; throw err; });
  return promise;
}

export function characterRim(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    float rimAngle = 1. - clamp(dot(normal,normalize(vViewPosition)),0.,1.);
    float rimGain = rimAngle*rimAngle*rimAngle * smoothstep(-.72,.58,normal.y);
    vec3 rimTint = mix(vec3(.051,.126,.23),vec3(.25,.132,.062),smoothstep(-.34,.82,normal.x));
    outgoingLight += rimTint*rimGain*(.59+.47*metalnessFactor);
    #include <opaque_fragment>`);
}

// 返回 { root, model, rig, sockets, parts, mats }
//  root    : CHAR__<name> 的深拷贝（几何体共享，材质每实例独立）
//  model   : <name>__model 节点（姿势的 _y 应用到 model.position.y）
//  rig     : Rig.fromObject 构建，joints 为 GLB 节点
//  sockets : { bladeBase, bladeTip } / { pipe0..3, head, eyes, muzzle, fist }
//  parts   : 其他具名非关节组（model / sword / barrels）
//  mats    : collectMaterials(root)，供 setFlash 使用
export function instantiateChar(name) {
  const src = assets.chars[name];
  if (!src) throw new Error(`instantiateChar: "${name}" not loaded (have: ${Object.keys(assets.chars).join(', ') || 'none'})`);
  const root = src.clone(true);
  const matMap = new Map();
  const sockets = {}, parts = {};
  const pre = name + '__';
  root.traverse((o) => {
    if (o.isMesh) {
      let m = matMap.get(o.material);
      if (!m) {
        m = o.material.clone();
        if (name!=='sentry' && m.isMeshStandardMaterial && !m.userData.noFlash) m.onBeforeCompile=characterRim;
        matMap.set(o.material, m);
      }
      o.material = m;
      o.castShadow = !m.userData.noFlash;
      o.receiveShadow = true;
      return;
    }
    if (!o.name.startsWith(pre)) return;
    const k = o.name.slice(pre.length);
    if (k.startsWith('S_')) sockets[k.slice(2)] = o;
    else if (Rig.NON_JOINTS.includes(k)) parts[k] = o;
  });
  const rig = Rig.fromObject(root, name);
  return { root, model: parts.model, rig, sockets, parts, mats: collectMaterials(root) };
}

// =====================================================================================
// 场景部件（assets/models/props.glb + props.json）
// 结构：PROP__<name> / <name>__mesh（合并网格，按材质拆成多个 primitive）/ <name>__<part> / <name>__S_<socket>
// =====================================================================================
const PROPS_URL = new URL('../../assets/models/props.glb', import.meta.url).href;
const PROPS_INFO_URL = new URL('../../assets/models/props.json', import.meta.url).href;
let propsPromise = null;
export const props = { gltf: null, info: {}, roots: {}, wind: { value: 0 } };

export function loadProps(onProgress) {
  if (propsPromise) return propsPromise;
  propsPromise = Promise.all([
    new GLTFLoader().loadAsync(PROPS_URL, (e) => onProgress && onProgress(e.loaded, e.lengthComputable ? e.total : 0)),
    fetch(PROPS_INFO_URL).then((r) => r.json()),
  ]).then(([gltf, info]) => {
    props.gltf = gltf; props.info = info;
    for (const o of gltf.scene.children) if (o.name.startsWith('PROP__')) props.roots[o.name.slice(6)] = o;
    gltf.scene.updateMatrixWorld(true);
    // 发光材质不投影；草丛材质加风动
    gltf.scene.traverse((c) => {
      if (!c.isMesh) return;
      const m = c.material;
      const e = m.emissive;
      if (e && Math.max(e.r, e.g, e.b) * m.emissiveIntensity >= GLOW_LEVEL) m.userData.glow = true;
      if (m.name === 'P_Grass' && !m.userData.wind) addWind(m);
      // 夜景色调：坡地草皮压暗、降饱和，与地面草地贴图衔接
      if (m.name === 'P_Turf' && !m.userData.tuned) { m.userData.tuned = true; if (m.map) m.color.setRGB(0.55, 0.6, 0.5, THREE.SRGBColorSpace); else m.color.setRGB(0.15, 0.21, 0.12, THREE.SRGBColorSpace); m.roughness = 1; }
      // 地面贴花：边缘草色压暗到与地面一致，避免出现浅色光圈
      if ((m.name === 'P_Dirt' || m.name === 'P_Scorch') && !m.userData.tuned) { m.userData.tuned = true; m.color.setRGB(0.62, 0.66, 0.58, THREE.SRGBColorSpace); m.roughness = 1; }
    });
    return props;
  }).catch((err) => { propsPromise = null; throw err; });
  return propsPromise;
}

/** 草叶风动：按实例世界位置相位摆动，摆幅随顶点高度平方增大 */
function addWind(mat) {
  mat.userData.wind = true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = props.wind;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec2 ip = vec2(0.0);
        #ifdef USE_INSTANCING
          ip = instanceMatrix[3].xz;
        #endif
        float h = max(position.y, 0.0);
        float ph = uWind * 1.7 + ip.x * 0.35 + ip.y * 0.27;
        float sway = (sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.25) * h * h * 0.55;
        transformed.x += sway;
        transformed.z += sway * 0.6;
      }`);
  };
  mat.needsUpdate = true;
}

export function propInfo(name) { return props.info[name]; }

/** 深拷贝一个部件（几何体与材质共享）。用于需要动画 / 拆散 / 单独控制的部件 */
export function cloneProp(name, { cast = true } = {}) {
  const src = props.roots[name];
  if (!src) throw new Error(`cloneProp: "${name}" not loaded`);
  const root = src.clone(true);
  const parts = {}, sockets = {};
  const pre = name + '__';
  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = cast && !o.material.userData.glow; o.receiveShadow = true; }
    if (!o.name.startsWith(pre)) return;
    const k = o.name.slice(pre.length);
    if (k.startsWith('S_')) sockets[k.slice(2)] = o;
    else if (k !== 'mesh') parts[k] = o;
  });
  return { root, parts, sockets };
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

/**
 * 静态部件批量实例化：同一部件的所有实例 → 每个材质 primitive 一个 InstancedMesh。
 * 每个房间用一个 PropBatch，build() 后得到一个 Group（整体可见性切换 = 房间流式激活）。
 */
export class PropBatch {
  constructor(name = 'batch') { this.name = name; this.items = new Map(); }
  /** yaw：绕 y 轴旋转（部件正面朝 +z）；scale 可为数字或 [sx,sy,sz] */
  add(prop, x, z, yaw = 0, scale = 1, y = 0) {
    if (!props.roots[prop]) { console.warn('PropBatch: unknown prop', prop); return this; }
    let a = this.items.get(prop); if (!a) this.items.set(prop, (a = []));
    a.push({ x, y, z, yaw, scale });
    return this;
  }
  get count() { let n = 0; for (const a of this.items.values()) n += a.length; return n; }
  build({ castShadow = true, receiveShadow = true, noCast = [] } = {}) {
    const group = new THREE.Group(); group.name = 'PropBatch:' + this.name;
    for (const [prop, list] of this.items) {
      const src = props.roots[prop];
      const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
      src.traverse((mesh) => {
        if (!mesh.isMesh) return;
        if (mesh.name.includes('__S_')) return;
        const rel = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
        const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
        im.name = prop;
        list.forEach((it, i) => {
          _q.setFromAxisAngle(_up, it.yaw);
          if (Array.isArray(it.scale)) _s.set(it.scale[0], it.scale[1], it.scale[2]); else _s.setScalar(it.scale);
          _m.compose(_p.set(it.x, it.y, it.z), _q, _s).multiply(rel);
          im.setMatrixAt(i, _m);
        });
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        im.castShadow = castShadow && !mesh.material.userData.glow && !noCast.includes(prop);
        im.receiveShadow = receiveShadow;
        group.add(im);
      });
    }
    return group;
  }
}
