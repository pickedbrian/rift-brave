// 全局共享状态（避免模块之间循环依赖）
export const G = {
  scene: null,
  camera: null,
  renderer: null,
  hud: null,
  player: null,
  boss: null,
  enemies: [],       // 所有敌方单位（含 Boss、小兵、炮台）
  projectiles: [],
  hitboxes: [],
  time: 0,           // 游戏内时间（受时间缩放影响）
  timeScale: 1,
  hitstop: 0,        // 命中停顿剩余时间
  impact: null,      // 最近一次命中的世界坐标与镜头反冲
  shake: 0,          // 镜头震动强度
  bounds: { x0: -16, x1: 16, z0: -5.0, z1: 4.0 },
  stats: null,
  state: 'title',    // title | battle | result
  cinematic: 0,      // 觉醒演出剩余时间
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const rand = (a, b) => a + Math.random() * (b - a);
export const lerp = (a, b, t) => a + (b - a) * t;

export function addShake(v) { G.shake = Math.max(G.shake, v); }
export function addHitstop(v) { G.hitstop = Math.max(G.hitstop, v); }
