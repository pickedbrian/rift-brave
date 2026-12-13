// 点光源池：场景里固定 POOL 盏 PointLight，每帧分配给离主角最近的「光源点」
// 这样房间流式显隐时灯光数量不变，不会触发全部材质重新编译（卡顿）
import * as THREE from 'three';

const POOL = 6;

export class LightPool {
  constructor(scene) {
    this.sources = [];
    this.lights = [];
    for (let i = 0; i < POOL; i++) {
      const L = new THREE.PointLight(0xffffff, 0, 10, 2);
      L.position.set(0, -50, 0);
      scene.add(L);
      this.lights.push(L);
    }
  }
  /**
   * 注册一个光源点。返回的对象可以每帧改 intensity / 位置等（例如闪烁）。
   * {x, y, z, color, intensity, distance, decay, room}
   */
  add(o) {
    const s = { color: 0xffb060, intensity: 20, distance: 16, decay: 1.6, room: -1, enabled: true, ...o, base: o.intensity ?? 20 };
    s.col = new THREE.Color(s.color);
    this.sources.push(s);
    return s;
  }
  update(fx, fz) {
    const cand = [];
    for (const s of this.sources) {
      if (!s.enabled) continue;
      const d = Math.hypot(s.x - fx, s.z - fz) - s.distance;   // 光照范围边缘离焦点的距离
      if (d < 40) cand.push([d, s]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < POOL; i++) {
      const L = this.lights[i], c = cand[i];
      if (!c) { L.intensity = 0; continue; }
      const s = c[1];
      // 远处的灯慢慢淡出，避免切换灯源时跳变
      const fade = Math.min(1, Math.max(0, (40 - c[0]) / 20));
      L.position.set(s.x, s.y, s.z);
      L.color.copy(s.col);
      L.intensity = s.intensity * fade;
      L.distance = s.distance; L.decay = s.decay;
    }
  }
}
