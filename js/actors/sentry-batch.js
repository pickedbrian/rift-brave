// 关节保留各自的世界矩阵。绘制阶段把同一 GLB 部件的可见实例压入连续缓冲区。
// 全场只保留一组批次，换波、重试和图鉴切换均复用。
import * as THREE from 'three';
import { characterRim } from '../core/assets.js';

const CAPACITY = 48; // 护盾 31 台 + 8 台援军，超过容量时自动另起一批
const batches = new Map();
const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
const bounds = new THREE.Sphere(new THREE.Vector3(), 1.65);
const radiance = new THREE.Color();

function createBatch(scene, src) {
  const lit = src.material.isMeshStandardMaterial;
  let geometry = src.geometry, material = src.material;
  if (lit) {
    // 共用原有索引、顶点和贴图。漆色由 instanceColor 传入，自发光单独传入以保留受击闪白和充能。
    geometry = new THREE.BufferGeometry();
    geometry.setIndex(src.geometry.index);
    for (const [name, attr] of Object.entries(src.geometry.attributes)) geometry.setAttribute(name, attr);
    const glow = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY*3), 3);
    glow.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('unitGlow', glow);
    material = src.material.clone();
    material.color.setRGB(1, 1, 1);
    material.onBeforeCompile = shader => {
      characterRim(shader);
      shader.vertexShader = 'attribute vec3 unitGlow; varying vec3 vUnitGlow;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvUnitGlow = unitGlow;');
      shader.fragmentShader = 'varying vec3 vUnitGlow;\n' +
        shader.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vUnitGlow;\n#include <emissivemap_fragment>');
    };
  }
  const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
  mesh.name = 'sentries/' + src.name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (lit) {
    mesh.setColorAt(0, material.color);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }
  mesh.count = 0;
  mesh.receiveShadow = src.receiveShadow;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

function submit(scene, part) {
  const key = part.geometry;
  let group = batches.get(key);
  if (!group) { group = []; batches.set(key, group); }
  let mesh = group.find(o => o.count < CAPACITY);
  if (!mesh) { mesh = createBatch(scene, part); group.push(mesh); }
  const i = mesh.count++;
  mesh.setMatrixAt(i, part.matrixWorld);
  if (mesh.instanceColor) {
    const m = part.material;
    mesh.setColorAt(i, m.color);
    radiance.copy(m.emissive).multiplyScalar(m.emissiveIntensity);
    mesh.geometry.attributes.unitGlow.setXYZ(i, radiance.r, radiance.g, radiance.b);
  }
}

export function drawSentries(scene, camera, enemies) {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const group of batches.values()) for (const mesh of group) mesh.count = 0;
  for (const unit of enemies) {
    if (!unit.isGearBot || !unit.root.visible || unit.remove) continue;
    bounds.center.set(unit.x,unit.y+.86,unit.z);
    if (!frustum.intersectsSphere(bounds)) continue;
    unit.root.updateMatrixWorld();
    for (const part of unit.parts) submit(scene, part);
    if (unit.shadow.visible) {
      unit.shadow.updateMatrixWorld();
      submit(scene, unit.shadow);
    }
  }
  for (const group of batches.values()) for (const mesh of group) {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) continue;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
      mesh.geometry.attributes.unitGlow.needsUpdate = true;
    }
  }
}
