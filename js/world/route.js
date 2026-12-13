// 单个领主战场。旧路线函数保留给历史布景脚本。

export const CORRIDOR_W = 7;

export const ROOMS = [
  { id: 1, key: 'boss', name: '湖畔试验台', cx: 0, cz: 0, r: 28, boss: true },
];

/** 房间西侧 / 东侧门口（房间边界上的点） */
export function doorW(rm) { return rm.r ? { x: rm.cx - rm.r, z: rm.cz } : { x: rm.cx - rm.w / 2, z: rm.cz }; }
export function doorE(rm) { return rm.r ? { x: rm.cx + rm.r, z: rm.cz } : { x: rm.cx + rm.w / 2, z: rm.cz }; }

export const CORRIDORS = [];

/** 北侧湖岸线 */
export function shoreZ(x) {
  return -40 + Math.sin(x * 0.071) * 2.2 + Math.sin(x * 0.19 + 1.3);
}

/** 路线整体范围（地面、草地、小地图用） */
export const ROUTE_X0 = ROOMS[0].cx - (ROOMS[0].r || ROOMS[0].w / 2);
export const ROUTE_X1 = ROOMS[0].cx + (ROOMS[0].r || ROOMS[0].w / 2);

// ---------------- 几何：点到形状 ----------------
/** 点是否在房间内部（留出半径 m） */
export function inRoom(rm, x, z, m = 0) {
  if (rm.r) return Math.hypot(x - rm.cx, z - rm.cz) <= rm.r - m;
  return Math.abs(x - rm.cx) <= rm.w / 2 - m && Math.abs(z - rm.cz) <= rm.d / 2 - m;
}
/** 房间内离 (x,z) 最近的点（留出半径 m） */
export function clampRoom(rm, x, z, m = 0) {
  if (rm.r) {
    const dx = x - rm.cx, dz = z - rm.cz, d = Math.hypot(dx, dz), lim = rm.r - m;
    return d > lim ? { x: rm.cx + (dx / d) * lim, z: rm.cz + (dz / d) * lim } : { x, z };
  }
  const hx = rm.w / 2 - m, hz = rm.d / 2 - m;
  return { x: Math.min(rm.cx + hx, Math.max(rm.cx - hx, x)), z: Math.min(rm.cz + hz, Math.max(rm.cz - hz, z)) };
}
/** 小路（胶囊体）内离 (x,z) 最近的点 */
export function clampCorridor(c, x, z, m = 0) {
  const ax = c.a.x, az = c.a.z, bx = c.b.x - ax, bz = c.b.z - az;
  const t = Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz)));
  const px = ax + bx * t, pz = az + bz * t;
  const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz), lim = Math.max(0.05, c.hw - m);
  return d > lim ? { x: px + (dx / d) * lim, z: pz + (dz / d) * lim, out: true } : { x, z, out: false };
}

/** (x,z) 属于哪个房间（不在任何房间内则按 x 取最近的房间） */
export function roomIndexAt(x, z) {
  for (let i = 0; i < ROOMS.length; i++) if (inRoom(ROOMS[i], x, z)) return i;
  let best = 0, bd = Infinity;
  for (let i = 0; i < ROOMS.length; i++) { const d = Math.abs(x - ROOMS[i].cx); if (d < bd) { bd = d; best = i; } }
  return best;
}
