// 姿势库（纯数据）：游戏与 Blender 渲染管线共用
// 每个关节 [rx, ry, rz]（Three.js 坐标系，Euler XYZ）；_y 为整体下沉量

// 主角
export const P = {
  idle: {
    _y: -0.07,
    hips: [0, 0.15, 0], torso: [0, 0.25, -0.12], neck: [0, -0.2, 0.05], head: [0, -0.1, 0],
    shoulderR: [0.15, 0, 0.55], elbowR: [0, 0, 0.75], handR: [0, 0, -0.35],
    shoulderL: [-0.2, 0, 0.35], elbowL: [0, 0, 1.1], handL: [0, 0, 0],
    thighR: [-0.08, 0, 0.42], kneeR: [0, 0, -0.38], footR: [0, 0, -0.05],
    thighL: [0.08, 0, -0.32], kneeL: [0, 0, -0.32], footL: [0, 0, 0.3],
    coat: [0, 0, 0.05],
  },
  jump: {
    _y: 0, hips: [0, 0, 0], torso: [0, 0.1, -0.15],
    shoulderR: [0, 0, 1.2], elbowR: [0, 0, 0.6], handR: [0, 0, -0.6],
    shoulderL: [0, 0, -0.6], elbowL: [0, 0, 0.6],
    thighR: [0, 0, 1.2], kneeR: [0, 0, -1.6], thighL: [0, 0, 0.3], kneeL: [0, 0, -1.2], coat: [0, 0, 0.6],
  },
  fall: {
    _y: 0, torso: [0, 0.1, 0], shoulderR: [0, 0, 0.9], elbowR: [0, 0, 0.4], handR: [0, 0, -0.4],
    shoulderL: [0, 0, 0.8], elbowL: [0, 0, 0.3], thighR: [0, 0, 0.5], kneeR: [0, 0, -0.6], thighL: [0, 0, -0.2], kneeL: [0, 0, -0.5], coat: [0, 0, 1.0],
  },
  // 普攻 1：下劈
  a1w: { _y: -0.05, torso: [0, 0.5, 0.18], shoulderR: [0, 0, 2.7], elbowR: [0, 0, 0.4], handR: [0, 0, 0.5], shoulderL: [0, 0, 0.8], elbowL: [0, 0, 1.2], thighR: [0, 0, 0.3], kneeR: [0, 0, -0.2], thighL: [0, 0, -0.3], kneeL: [0, 0, -0.3] },
  a1h: { _y: -0.2, torso: [0, -0.35, -0.42], neck: [0, 0, 0.2], shoulderR: [0, 0, 0.45], elbowR: [0, 0, 0.1], handR: [0, 0, -0.45], shoulderL: [0, 0, -0.5], elbowL: [0, 0, 0.5], thighR: [0, 0, 0.75], kneeR: [0, 0, -0.75], thighL: [0, 0, -0.55], kneeL: [0, 0, -0.2], coat: [0, 0, 0.4] },
  // 普攻 2：上撩
  a2w: { _y: -0.22, torso: [0, -0.4, -0.35], shoulderR: [0, 0, -0.5], elbowR: [0, 0, 0.2], handR: [0, 0, 0.1], shoulderL: [0, 0, 0.6], elbowL: [0, 0, 1], thighR: [0, 0, 0.6], kneeR: [0, 0, -0.8], thighL: [0, 0, -0.4], kneeL: [0, 0, -0.3] },
  a2h: { _y: -0.02, torso: [0, 0.4, 0.15], neck: [0, 0, -0.15], shoulderR: [0, 0, 2.6], elbowR: [0, 0, 0.2], handR: [0, 0, 0.6], shoulderL: [0, 0, -0.6], elbowL: [0, 0, 0.4], thighR: [0, 0, 0.35], kneeR: [0, 0, -0.3], thighL: [0, 0, -0.35], kneeL: [0, 0, -0.1] },
  // 普攻 3：突刺
  a3w: { _y: -0.12, torso: [0, 0.9, 0.05], shoulderR: [0, 0, 0.3], elbowR: [0, 0, 2.0], handR: [0, 0, -1.9], shoulderL: [0, 0, 1.3], elbowL: [0, 0, 0.1], thighR: [0, 0, 0.2], kneeR: [0, 0, -0.5], thighL: [0, 0, -0.5], kneeL: [0, 0, -0.4] },
  a3h: { _y: -0.28, torso: [0, -0.5, -0.5], shoulderR: [0, 0, 1.55], elbowR: [0, 0, 0.05], handR: [0, 0, -1.55], shoulderL: [0, 0, -0.9], elbowL: [0, 0, 0.3], thighR: [0, 0, 1.0], kneeR: [0, 0, -1.0], thighL: [0, 0, -0.8], kneeL: [0, 0, -0.1], coat: [0, 0, 0.7] },
  // 普攻 4：跃斩重击
  a4w: { _y: 0.1, torso: [0, 0.2, 0.35], neck: [0, 0, -0.2], shoulderR: [0, 0, 3.0], elbowR: [0, 0, 0.6], handR: [0, 0, 0.9], shoulderL: [0, 0, 2.6], elbowL: [0, 0, 0.6], thighR: [0, 0, 0.9], kneeR: [0, 0, -1.4], thighL: [0, 0, -0.2], kneeL: [0, 0, -0.9] },
  a4h: { _y: -0.38, torso: [0, -0.2, -0.75], neck: [0, 0, 0.35], shoulderR: [0, 0, 0.2], elbowR: [0, 0, 0.1], handR: [0, 0, -0.6], shoulderL: [0, 0, 0.1], elbowL: [0, 0, 0.3], thighR: [0, 0, 1.1], kneeR: [0, 0, -1.3], thighL: [0, 0, -0.7], kneeL: [0, 0, -0.5], coat: [0, 0, 0.8] },
  // 下刺地面
  stab: { _y: -0.45, torso: [0, 0, -0.55], neck: [0, 0, 0.3], shoulderR: [0, 0, 0.9], elbowR: [0, 0, 0.1], handR: [0, 0, -2.6], shoulderL: [0, 0, 0.8], elbowL: [0, 0, 0.2], thighR: [0, 0, 1.2], kneeR: [0, 0, -1.6], thighL: [0, 0, -0.6], kneeL: [0, 0, -0.9], coat: [0, 0, 0.6] },
  // 施法：剑指天空
  cast: { _y: -0.05, torso: [0, 0.6, 0.15], neck: [0, 0.3, -0.3], shoulderR: [0, 0, 3.0], elbowR: [0, 0, 0.1], handR: [0, 0, -1.4], shoulderL: [0, 0, 1.6], elbowL: [0, 0, 0.1], handL: [0, 0, 0.3], thighR: [0, 0, 0.3], kneeR: [0, 0, -0.2], thighL: [0, 0, -0.3], kneeL: [0, 0, -0.2] },
  // 旋转
  spin: { _y: -0.15, torso: [0, 0, -0.1], shoulderR: [-1.4, 0, 1.4], elbowR: [0, 0, 0.1], handR: [0, 0, -1.2], shoulderL: [1.4, 0, 1.0], elbowL: [0, 0, 0.2], thighR: [0, 0, 0.4], kneeR: [0, 0, -0.5], thighL: [0, 0, -0.4], kneeL: [0, 0, -0.4], coat: [0, 0, 1.2] },
  dash: { _y: -0.3, torso: [0, -0.2, -0.9], neck: [0, 0, 0.5], shoulderR: [0, 0, -1.0], elbowR: [0, 0, 0.2], handR: [0, 0, 0.6], shoulderL: [0, 0, -1.2], elbowL: [0, 0, 0.3], thighR: [0, 0, 1.2], kneeR: [0, 0, -1.4], thighL: [0, 0, -0.9], kneeL: [0, 0, -0.6], coat: [0, 0, 1.4] },
  backstep: { _y: 0.1, torso: [0, 0, 0.3], shoulderR: [0, 0, 0.3], elbowR: [0, 0, 0.6], handR: [0, 0, 0.3], shoulderL: [0, 0, -0.5], elbowL: [0, 0, 0.5], thighR: [0, 0, 0.9], kneeR: [0, 0, -1.4], thighL: [0, 0, 0.5], kneeL: [0, 0, -1.6], coat: [0, 0, -0.3] },
  hurt: { _y: -0.1, torso: [0, 0, 0.45], neck: [0, 0, -0.35], shoulderR: [0, 0, -0.7], elbowR: [0, 0, 0.5], handR: [0, 0, 0.5], shoulderL: [0, 0, -0.9], elbowL: [0, 0, 0.3], thighR: [0, 0, 0.3], kneeR: [0, 0, -0.4], thighL: [0, 0, -0.3], kneeL: [0, 0, -0.2] },
  down: { _y: -0.78, hips: [0, 0, 1.45], torso: [0, 0, 0.05], neck: [0, 0, -0.2], shoulderR: [0, 0, 2.6], elbowR: [0, 0, 0.3], handR: [0, 0, 0.2], shoulderL: [0, 0, 2.2], elbowL: [0, 0, 0.4], thighR: [0, 0, 0.3], kneeR: [0, 0, -0.6], thighL: [0, 0, 0.1], kneeL: [0, 0, -0.2] },
  airslash: { _y: 0, torso: [0, -0.2, -0.4], shoulderR: [0, 0, 0.4], elbowR: [0, 0, 0.1], handR: [0, 0, -0.3], shoulderL: [0, 0, -0.6], elbowL: [0, 0, 0.6], thighR: [0, 0, 1.3], kneeR: [0, 0, -1.6], thighL: [0, 0, 0.5], kneeL: [0, 0, -1.2], coat: [0, 0, 0.8] },
  airwind: { _y: 0, torso: [0, 0.3, 0.2], shoulderR: [0, 0, 2.8], elbowR: [0, 0, 0.3], handR: [0, 0, 0.6], shoulderL: [0, 0, 0.4], elbowL: [0, 0, 0.8], thighR: [0, 0, 1.2], kneeR: [0, 0, -1.6], thighL: [0, 0, 0.3], kneeL: [0, 0, -1.2] },
  victory: { _y: 0, torso: [0, 0.6, 0.1], neck: [0, 0.4, -0.2], shoulderR: [0.3, 0, 1.2], elbowR: [0, 0, 1.4], handR: [0, 0, -2.4], shoulderL: [0, 0, 0.2], elbowL: [0, 0, 0.3], thighR: [0, 0, 0.15], thighL: [0, 0, -0.15] },
};

// 牛头械王
export const BP = {
  idle: {
    _y: -0.05, hips: [0, 0, 0], torso: [0, 0.1, -0.28], neck: [0, 0, 0.12], head: [0, 0, 0.05],
    shoulderR: [-0.15, 0, 0.55], elbowR: [0, 0, 0.75], gun: [0, 0, 0],
    shoulderL: [0.15, 0, 0.35], elbowL: [0, 0, 0.9], fist: [0, 0, 0],
    thighR: [-0.1, 0, 0.45], kneeR: [0, 0, -0.65], footR: [0, 0, 0.2],
    thighL: [0.1, 0, -0.2], kneeL: [0, 0, -0.5], footL: [0, 0, 0.55],
    cloth: [0, 0, 0.05],
  },
  punchW: { _y: -0.2, torso: [0, -0.6, 0.0], neck: [0, 0.3, 0.1], shoulderR: [0, 0, 0.9], elbowR: [0, 0, 0.6], shoulderL: [0.4, 0, -0.9], elbowL: [0, 0, 1.7], thighR: [0, 0, 0.6], kneeR: [0, 0, -0.9], thighL: [0, 0, -0.5], kneeL: [0, 0, -0.4], footL: [0, 0, 0.5] },
  punchH: { _y: -0.35, torso: [0, 0.55, -0.55], neck: [0, -0.2, 0.3], shoulderR: [0, 0, -0.3], elbowR: [0, 0, 0.8], shoulderL: [-0.1, 0, 1.55], elbowL: [0, 0, 0.1], thighR: [0, 0, 0.9], kneeR: [0, 0, -0.9], thighL: [0, 0, -0.7], kneeL: [0, 0, -0.2], footL: [0, 0, 0.6], cloth: [0, 0, 0.5] },
  stompW: { _y: 0.15, torso: [0, 0, 0.25], neck: [0, 0, -0.35], shoulderR: [0, 0, 2.0], elbowR: [0, 0, 0.5], shoulderL: [0, 0, 2.2], elbowL: [0, 0, 0.6], thighR: [0, 0, 1.5], kneeR: [0, 0, -1.8], footR: [0, 0, 0.3], thighL: [0, 0, -0.1], kneeL: [0, 0, -0.2], cloth: [0, 0, -0.2] },
  stompH: { _y: -0.6, torso: [0, 0, -0.6], neck: [0, 0, 0.4], shoulderR: [0, 0, 0.2], elbowR: [0, 0, 0.3], shoulderL: [0, 0, 0.3], elbowL: [0, 0, 0.3], thighR: [0, 0, 0.9], kneeR: [0, 0, -1.2], footR: [0, 0, 0.3], thighL: [0, 0, -0.6], kneeL: [0, 0, -0.8], footL: [0, 0, 0.9], cloth: [0, 0, 0.6] },
  aim: { _y: -0.15, torso: [0, 0.35, -0.15], neck: [0, -0.2, 0], shoulderR: [0, 0, 1.45], elbowR: [0, 0, 0.12], shoulderL: [0.3, 0, 0.2], elbowL: [0, 0, 1.2], thighR: [0, 0, 0.5], kneeR: [0, 0, -0.7], thighL: [0, 0, -0.45], kneeL: [0, 0, -0.3], footL: [0, 0, 0.5] },
  chargeW: { _y: -0.45, torso: [0, 0, -0.85], neck: [0, 0, 0.55], head: [0, 0, 0.3], shoulderR: [0, 0, -0.6], elbowR: [0, 0, 1.0], shoulderL: [0, 0, -0.6], elbowL: [0, 0, 1.0], thighR: [0, 0, 1.0], kneeR: [0, 0, -1.4], footR: [0, 0, 0.4], thighL: [0, 0, -0.8], kneeL: [0, 0, -0.5], footL: [0, 0, 0.9], cloth: [0, 0, 0.8] },
  roar: { _y: 0.05, torso: [0, 0, 0.3], neck: [0, 0, -0.5], head: [0, 0, -0.3], shoulderR: [-0.8, 0, 1.0], elbowR: [0, 0, 1.2], shoulderL: [0.8, 0, 1.0], elbowL: [0, 0, 1.2], thighR: [-0.15, 0, 0.3], kneeR: [0, 0, -0.4], thighL: [0.15, 0, -0.3], kneeL: [0, 0, -0.3], footL: [0, 0, 0.3] },
  groggy: { _y: -1.0, torso: [0, 0.2, -0.8], neck: [0, 0.3, 0.5], head: [0.3, 0, 0.3], shoulderR: [0, 0, -0.1], elbowR: [0, 0, 0.3], shoulderL: [0, 0, 0.1], elbowL: [0, 0, 0.2], thighR: [0, 0, 1.6], kneeR: [0, 0, -1.9], footR: [0, 0, 0.3], thighL: [0, 0, 0.1], kneeL: [0, 0, -1.9], footL: [0, 0, 1.3], cloth: [0, 0, 0.2] },
  dead: { _y: -1.55, hips: [0, 0, 0.0], torso: [0.3, 0.3, -1.0], neck: [0.3, 0.4, 0.6], head: [0.5, 0, 0.4], shoulderR: [0, 0, -0.4], elbowR: [0, 0, 0.1], shoulderL: [0, 0, 0.8], elbowL: [0, 0, 0.1], thighR: [0, 0, 1.6], kneeR: [0, 0, -2.0], thighL: [0, 0, 1.5], kneeL: [0, 0, -2.0], footL: [0, 0, 0.4] },
  laserW: { _y: -0.1, torso: [0, 0, 0.35], neck: [0, 0, -0.6], head: [0, 0, -0.4], shoulderR: [-0.6, 0, 0.4], elbowR: [0, 0, 1.4], shoulderL: [0.6, 0, 0.4], elbowL: [0, 0, 1.4], thighR: [0, 0, 0.5], kneeR: [0, 0, -0.6], thighL: [0, 0, -0.4], kneeL: [0, 0, -0.3] },
  laserH: { _y: -0.25, torso: [0, 0, -0.3], neck: [0, 0, 0.4], head: [0, 0, 0.45], shoulderR: [-0.6, 0, 0.3], elbowR: [0, 0, 1.4], shoulderL: [0.6, 0, 0.3], elbowL: [0, 0, 1.4], thighR: [0, 0, 0.7], kneeR: [0, 0, -0.9], thighL: [0, 0, -0.5], kneeL: [0, 0, -0.4] },
  // ---- 3D 版新招式（巨斧在左手：斧柄沿 fist 局部 +x，斧刃朝局部 −y）----
  // 巨斧直劈：举斧过头（斧刃朝上）→ 砸地（斧头落在前方约 5.5 m）
  cleaveW: { _y: 0.05, torso: [0, 0.15, 0.35], neck: [0, 0, -0.3], head: [0, 0, -0.1], shoulderL: [0.1, 0, 2.8], elbowL: [0, 0, 0.6], fist: [0, 0, 0.25], shoulderR: [-0.2, 0, 0.4], elbowR: [0, 0, 1.0], thighR: [0, 0, 0.5], kneeR: [0, 0, -0.6], thighL: [0, 0, -0.35], kneeL: [0, 0, -0.3], footL: [0, 0, 0.4], cloth: [0, 0, -0.1] },
  cleaveH: { _y: -0.45, torso: [0, -0.2, -0.65], neck: [0, 0, 0.35], shoulderL: [0, 0, 1.0], elbowL: [0, 0, 0.1], fist: [0, 0, -0.3], shoulderR: [0, 0, -0.2], elbowR: [0, 0, 0.9], thighR: [0, 0, 1.0], kneeR: [0, 0, -1.1], thighL: [0, 0, -0.7], kneeL: [0, 0, -0.3], footL: [0, 0, 0.7], cloth: [0, 0, 0.5] },
  // 巨斧横扫：斧子拖在左后方贴地 → 扫到右前方（手臂斜向下，斧刃朝挥动方向）
  sweepW: { _y: -0.35, torso: [0, 0.8, -0.15], neck: [0, -0.5, 0.05], shoulderL: [0.9, 0, -0.4], elbowL: [0, 0, 0], fist: [3.1416, 0, 1.5708], shoulderR: [0, 0, 0.5], elbowR: [0, 0, 1.1], thighR: [-0.3, 0, 0.5], kneeR: [0, 0, -0.8], thighL: [0.3, 0, -0.4], kneeL: [0, 0, -0.5], footL: [0, 0, 0.4] },
  sweepH: { _y: -0.4, torso: [0, -0.8, -0.3], neck: [0, 0.5, 0.15], shoulderL: [0.9, 0, 1.15], elbowL: [0, 0, 0], fist: [3.1416, 0, 1.5708], shoulderR: [0.3, 0, 0.2], elbowR: [0, 0, 1.2], thighR: [-0.3, 0, 0.7], kneeR: [0, 0, -0.9], thighL: [0.3, 0, -0.5], kneeL: [0, 0, -0.3], footL: [0, 0, 0.6] },
  // 喷射火焰：蓄力（喷口抬起）→ 喷射（喷口指向正前方、躯干左拧把喷口带到中线）
  flameW: { _y: -0.1, torso: [0, -0.25, 0.15], neck: [0, 0.15, -0.15], shoulderR: [0, 0, 0.7], elbowR: [0, 0, 1.3], shoulderL: [0.3, 0, 0.2], elbowL: [0, 0, 0.9], thighR: [0, 0, 0.4], kneeR: [0, 0, -0.5], thighL: [0, 0, -0.4], kneeL: [0, 0, -0.3], footL: [0, 0, 0.4] },
  flame: { _y: -0.3, torso: [0, 0.45, -0.2], neck: [0, -0.3, 0.1], shoulderR: [0, 0, 1.3], elbowR: [0, 0, 0.05], shoulderL: [0.4, 0, -0.2], elbowL: [0, 0, 1.0], thighR: [-0.15, 0, 0.7], kneeR: [0, 0, -0.9], thighL: [0.15, 0, -0.55], kneeL: [0, 0, -0.3], footL: [0, 0, 0.6] },
  // 抛投：右臂（喷口钳）前伸抓取 → 举过头顶 → 向上甩出
  grabW: { _y: -0.35, torso: [0, 0.5, -0.55], neck: [0, -0.3, 0.3], shoulderR: [0, 0, 1.25], elbowR: [0, 0, 0.15], shoulderL: [0.3, 0, -0.3], elbowL: [0, 0, 0.8], thighR: [0, 0, 0.9], kneeR: [0, 0, -1.0], thighL: [0, 0, -0.6], kneeL: [0, 0, -0.3], footL: [0, 0, 0.6] },
  grabHold: { _y: 0, torso: [0, 0.3, 0.25], neck: [0, -0.2, -0.3], shoulderR: [-0.15, 0, 2.75], elbowR: [0, 0, 0.25], shoulderL: [0.3, 0, 0.4], elbowL: [0, 0, 0.9], thighR: [0, 0, 0.35], kneeR: [0, 0, -0.4], thighL: [0, 0, -0.3], kneeL: [0, 0, -0.2] },
  grabThrow: { _y: 0.1, torso: [0, 0.1, 0.4], neck: [0, 0, -0.5], head: [0, 0, -0.2], shoulderR: [0, 0, 3.1], elbowR: [0, 0, -0.1], shoulderL: [0.4, 0, 0.6], elbowL: [0, 0, 0.8], thighR: [0, 0, 0.2], kneeR: [0, 0, -0.2], thighL: [0, 0, -0.2], kneeL: [0, 0, -0.1], footL: [0, 0, 0.2] },
  // 落雷：巨斧竖直高举引雷
  summon: { _y: 0.05, torso: [0, 0.1, 0.3], neck: [0, 0, -0.55], head: [0, 0, -0.3], shoulderL: [0.25, 0, 2.95], elbowL: [0, 0, 0.1], fist: [0, 0, -1.7], shoulderR: [-0.9, 0, 0.9], elbowR: [0, 0, 0.6], thighR: [-0.2, 0, 0.35], kneeR: [0, 0, -0.4], thighL: [0.2, 0, -0.3], kneeL: [0, 0, -0.3], footL: [0, 0, 0.3] },
  // 破韧倒地后起身（双臂张开、半蹲蓄力）
  wakeUp: { _y: -0.55, torso: [0, 0, 0.15], neck: [0, 0, -0.3], shoulderR: [-1.0, 0, 0.6], elbowR: [0, 0, 0.8], shoulderL: [1.0, 0, 0.6], elbowL: [0, 0, 0.8], thighR: [0, 0, 1.3], kneeR: [0, 0, -1.6], footR: [0, 0, 0.3], thighL: [0, 0, -0.2], kneeL: [0, 0, -1.0], footL: [0, 0, 1.0] },
  // 保护模式：巨斧拄地、双臂前撑
  shield: { _y: -0.2, torso: [0, 0, -0.15], neck: [0, 0, 0.05], shoulderL: [-0.25, 0, 1.55], elbowL: [0, 0, 0.35], fist: [0, 0, -3.4], shoulderR: [0.3, 0, 1.2], elbowR: [0, 0, 0.6], thighR: [-0.2, 0, 0.3], kneeR: [0, 0, -0.5], thighL: [0.2, 0, -0.25], kneeL: [0, 0, -0.5], footL: [0, 0, 0.25] },
  // 标题画面：拄斧站立
  plant: { _y: -0.05, torso: [0, 0, -0.05], shoulderL: [-0.15, 0, 1.4], elbowL: [0, 0, 0.4], fist: [0, 0, -3.35], shoulderR: [-0.15, 0, 0.45], elbowR: [0, 0, 0.6], thighR: [-0.1, 0, 0.2], kneeR: [0, 0, -0.3], thighL: [0.1, 0, -0.15], kneeL: [0, 0, -0.3], footL: [0, 0, 0.2] },
  // 后跃（空中）
  leap: { _y: 0, torso: [0, 0, -0.4], shoulderL: [0.2, 0, -0.5], elbowL: [0, 0, 0.9], shoulderR: [-0.2, 0, -0.5], elbowR: [0, 0, 0.9], thighR: [0, 0, 1.4], kneeR: [0, 0, -1.8], thighL: [0, 0, 0.6], kneeL: [0, 0, -1.4] },
};

// 机械兵
export const GP = {
  idle: { _y: 0, torso: [0, 0.2, -0.1], shoulderR: [0, 0, 1.2], elbowR: [0, 0, 0.3], shoulderL: [0, 0, 0.9], elbowL: [0, 0, 0.9], thighR: [0, 0, 0.3], kneeR: [0, 0, -0.4], thighL: [0, 0, -0.25], kneeL: [0, 0, -0.3] },
  aim: { _y: -0.05, torso: [0, 0.35, 0], shoulderR: [0, 0, 1.55], elbowR: [0, 0, 0.05], shoulderL: [0, 0, 1.3], elbowL: [0, 0, 0.5], thighR: [0, 0, 0.45], kneeR: [0, 0, -0.5], thighL: [0, 0, -0.35], kneeL: [0, 0, -0.3] },
  hurt: { _y: -0.05, torso: [0, 0, 0.5], head: [0, 0, -0.4], shoulderR: [0, 0, -0.5], elbowR: [0, 0, 0.4], shoulderL: [0, 0, -0.7], elbowL: [0, 0, 0.3], thighR: [0, 0, 0.3], kneeR: [0, 0, -0.3], thighL: [0, 0, -0.3] },
  down: { _y: -0.55, hips: [0, 0, 1.5], torso: [0, 0, 0.1], shoulderR: [0, 0, 2.5], shoulderL: [0, 0, 2.2], thighR: [0, 0, 0.2], kneeR: [0, 0, -0.4], thighL: [0, 0, 0.1] },
  air: { _y: 0, hips: [0, 0, 0.7], torso: [0, 0, 0.3], head: [0, 0, -0.3], shoulderR: [0, 0, 2.2], elbowR: [0, 0, 0.4], shoulderL: [0, 0, 1.8], thighR: [0, 0, 0.8], kneeR: [0, 0, -1.0], thighL: [0, 0, 0.3], kneeL: [0, 0, -0.6] },
};
