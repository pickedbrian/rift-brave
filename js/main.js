// 入口（3D 版）：渲染器、资源加载、游戏状态机、主循环。当前版本直接进入湖畔领主战。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { G } from './game.js';
import { resetImpact, updateImpact } from './core/impact.js';
import { input } from './core/input.js';
import * as FX from './core/fx.js';
import { initAudio, startMusic, toggleMusic, isMusicOn, sfx, setMusicIntensity } from './core/audio.js';
import { loadAssets, loadProps } from './core/assets.js';
import { buildEnv } from './world/env.js';
import { buildLakeside } from './world/rooms/lakeside.js';
import { ROOMS } from './world/route.js';
import { LightPool } from './world/lights.js';
import { FinishPass } from './core/finish-pass.js';
import { FollowCamera, reducedMotion } from './camera.js';
import { Player } from './actors/player.js';
import { dodge } from './actors/evasion.js';
import { drawSentries } from './actors/sentry-batch.js';
import { spawnGearBot } from './actors/bots.js';
import { spawnBeast } from './actors/beasts.js';
import { Boss } from './actors/boss.js';
import { updateHitboxes, updateProjectiles, clearCombat, separate, confine } from './combat.js';
import { HUD } from './ui/hud.js';

const $ = (id) => document.getElementById(id);

// ---------------- 渲染器 ----------------
const canvasEl = $('view');
const renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 450);
G.scene = scene; G.camera = camera; G.renderer = renderer;

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.32, 0.26, 1.02);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const finish = new FinishPass();
composer.addPass(finish);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------------- 世界 ----------------
const ARENA = ROOMS[0];
G.bounds = ARENA;
G.routeYaw = 0;                 // 镜头初始朝向为 +x
FX.initFX(scene, camera, renderer);
let env, room, lights;
const follow = new FollowCamera(camera, canvasEl);
const hud = (G.hud = new HUD());

let player, boss;

// 头像：用独立的小渲染器给模型拍一张
function snapshot(root, headObj, dist, faceAngle, size = 256) {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(size, size); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
  const s = new THREE.Scene();
  s.add(new THREE.HemisphereLight(0xffffff, 0x443344, 1.6));
  const d = new THREE.DirectionalLight(0xffeedd, 2.5); d.position.set(5, 5, 3); s.add(d);
  const rimL = new THREE.DirectionalLight(0x8a70ff, 2); rimL.position.set(-4, 2, -3); s.add(rimL);
  const parent = root.parent, pos = root.position.clone(), rot = root.rotation.y;
  s.add(root); root.position.set(0, 0, 0); root.rotation.y = 0;
  root.updateMatrixWorld(true);
  const hp = headObj.getWorldPosition(new THREE.Vector3());
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  // 模型面朝 +x：faceAngle = 0 为正面
  cam.position.set(hp.x + Math.cos(faceAngle) * dist, hp.y + dist * 0.12, hp.z + Math.sin(faceAngle) * dist);
  cam.lookAt(hp.x, hp.y - dist * 0.05, hp.z);
  r.render(s, cam);
  const url = r.domElement.toDataURL();
  s.remove(root); if (parent) parent.add(root);
  root.position.copy(pos); root.rotation.y = rot;
  r.dispose(); r.forceContextLoss();
  return url;
}

// ---------------- 状态切换 ----------------
let paused = false, resultTimer = -1, resultShown = false;

function toTitle() {
  G.state = 'title';
  paused = false;
  $('pause').classList.add('hidden');
  $('result').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('title-screen').classList.remove('hidden');
  resetWorld();
  player.root.visible = player.groundGroup.visible = false;
  for (const [i, type] of ['coil', 'ram', 'prism'].entries()) {
    const e = spawnGearBot(boss.x + [.52, -2.36, -.94][i], boss.z + 3.27, { owner: boss, type });
    e.state = 'chase'; e.y = 0;
    e.animate(0, false);
  }
  spawnBeast(boss.x + 2.87, boss.z + 2.39, 'cat');
  spawnBeast(boss.x - 3.69, boss.z + 1.05, 'bull');
  setShowcase(-1);
}

function resetWorld() {
  resetImpact();
  clearCombat();
  FX.clearFX();
  for (const e of G.enemies) if (e !== boss && e.removeFromScene) e.removeFromScene(scene);
  // 直接从领主房开战，不再经过前置路线。
  player.reset(-6.5, 0, 0);
  player.groundGroup.visible = true;
  player.victoryPose = false;
  player.root.visible = true;
  // 彻底清空上次战斗的状态，标题与战斗共用同一个场景。
  boss.inspecting = false;
  boss.setTitle(1, -3, -1.87);
  boss.roomIdx = 0;
  G.enemies = [boss];
  hud.setRoom(`${ARENA.name} - 领主房`);
  G.timeScale = 1; G.hitstop = 0; G.shake = 0; G.cinematic = 0;
  resultTimer = -1; resultShown = false;
  setMusicIntensity(0);
}

function startBattle() {
  initAudio(); startMusic();
  sfx('ui');
  resetWorld();
  hud.reset();
  G.state = 'battle';
  G.stats = { start: G.time, damage: 0, hits: 0, maxCombo: 0, taken: 0, skills: 0, breaks: 0, turrets: 0, ko: 0 };
  follow.snap(player);
  boss.reset(6, 0, Math.PI);
  hud.banner('领主战', true);
  $('title-screen').classList.add('hidden');
  $('result').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('hud').classList.remove('hidden');
  hud.chat('sys', '[系统] 进入领主房：湖畔试验台。');
  hud.chat('norm', '[提示] 按住 X 连击，Shift 闪避。完美闪避后按 X 反击。');
  hud.chat('norm', '[提示] V 切换职业，Esc 查看招式。');
  hud.chat('warn', '[系统] 领主 · 牛头械王 出现！');
  paused = false;
}

function showResult(win) {
  resultShown = true;
  const s = G.stats;
  const time = G.time - s.start;
  const mm = Math.floor(time / 60), ss = Math.floor(time % 60);
  let rank = 'C';
  if (win) {
    const score = 100 - Math.max(0, time - 150) * 0.2 - (s.taken / player.maxHp) * 20 + Math.min(20, s.maxCombo / 3) + s.breaks * 3;
    rank = score >= 95 ? 'SSS' : score >= 85 ? 'SS' : score >= 75 ? 'S' : score >= 62 ? 'A' : score >= 50 ? 'B' : 'C';
  }
  $('result-title').textContent = win ? '地下城通关' : '勇士倒下了';
  $('result-title').classList.toggle('fail', !win);
  $('result-rank').textContent = win ? rank : 'FAILED';
  $('result-rank').style.fontSize = win ? '' : '7rem';
  $('retry-label').textContent = win ? '再次挑战' : '原地复活';
  $('result-stats').innerHTML = [
    ['通关时间', `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`],
    ['最大连击', s.maxCombo],
    ['总伤害', Math.round(s.damage).toLocaleString('en-US')],
    ['命中次数', s.hits],
    ['承受伤害', Math.round(s.taken).toLocaleString('en-US')],
    ['释放技能', s.skills],
    ['破韧次数', s.breaks],
    ['击破数 KO', s.ko],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  $('result').classList.remove('hidden');
  if (win) sfx('victory');
}

// ---------------- UI 事件 ----------------
$('btn-start').addEventListener('click', () => player && startBattle());
$('title-style').addEventListener('click', toggleHero);
$('hero-style').addEventListener('click', () => player?.toggleStyle());
let showcase = -1, previewYaw = 0;
const views = [
  ['械王之巢', '突破猫妖与牛头兵的围攻，击败牛头械王。选择敌人可查看招式。'],
  ['牛头械王', '生命降到 70% 和 35% 时开启护盾，限时清除机兵即可破盾。'],
  ['弧电机兵', '双线圈蓄能后向四周放电，可能造成麻痹。趁蓝圈收束前打断它。'],
  ['冲角机兵', '压低双角，沿橙色箭头直线冲撞。向两侧闪开，趁它急停时反击。'],
  ['棱晶机兵', '晶簇锁定你站立的位置，随后降下减速光柱。离开紫圈即可避开。'],
  ['夜爪猫妖', '夜爪猫妖从侧翼跃扑，双爪会造成流血。看见青绿圆环就离开落点。'],
  ['铸甲牛头兵', '铸甲牛头兵举起双拳，砸地击退前方敌人。绕出橙色扇区，趁它收拳时反击。'],
  ['英雄','按 X 或技能键试招，Shift 预览闪避，H 释放觉醒。'],
];
const HERO_VIEW = views.length-2;
let previewDistance=3.8, previewRange=3.8, previewKey=null;
function toggleHero() {
  if (!player) return;
  if (G.state==='title') setShowcase(HERO_VIEW);
  player.toggleStyle();
}
function setShowcase(i) {
  if (!player) return;
  const hero = i===HERO_VIEW;
  if (hero || showcase===HERO_VIEW) {
    player.reset(-6.5,0,0);
    clearCombat(); FX.clearFX();
    G.cinematic=G.shake=G.hitstop=0;
    previewDistance=previewRange=3.8;
    previewKey=null;
  }
  player.root.visible=player.groundGroup.visible=hero;
  $('preview-keys').classList.toggle('hidden',!hero);
  showcase = i;
  previewYaw = 0;
  boss.inspecting = i === 0;
  G.enemies.forEach((e, n) => {
    e.root.visible = (e.groundGroup || e.shadow).visible = i < 0 || n === i;
    if (e.isBeast) e.yaw = e.cat ? -2.36 : -1.14;
    else if (n) e.yaw = -1.77 - (e.x-boss.x)*.092;
    else e.yaw = e.visYaw = -1.87;
  });
  $('enemy-info').textContent = views[i + 1][1];
  $('title-screen').classList.toggle('inspecting', i >= 0);
  document.querySelectorAll('.enemy-tab').forEach((el, n) => el.setAttribute('aria-pressed', n === i+1));
}
document.querySelectorAll('.enemy-tab').forEach((el, i) => {
  el.title = views[i][0];
  el.addEventListener('click', () => setShowcase(i-1));
});
$('title-screen').addEventListener('pointerdown', e => {
  if (showcase >= 0 && !e.target.closest('button')) $('title-screen').setPointerCapture(e.pointerId);
});
$('title-screen').addEventListener('pointermove', e => {
  if ($('title-screen').hasPointerCapture(e.pointerId)) previewYaw += e.movementX * .014;
});
document.querySelectorAll('[data-preview]').forEach(button=>{
  button.addEventListener('click',()=>{previewKey=button.dataset.preview;});
});

function previewHero(dt) {
  const skill = player.skills.find(s=>input.wasPressed(s.code) || previewKey===s.key);
  const chain = player.state==='attack' && player.canAct() && input.isDown('KeyX');
  if (input.dodgePressed()) {
    initAudio();
    player.reset(-6.5,0,0);
    dodge(player,player.inputDir());
    previewRange=6.2;
    previewKey=null;
    $('enemy-info').textContent='闪避　·　实战中完美闪避后，按 X 追击对手。';
  } else if (skill || input.wasPressed('KeyX') || chain) {
    initAudio();
    if (skill || player.state!=='attack' || player.comboStep>=4) player.reset(-6.5,0,0);
    if (skill) {
      if (skill.awaken) player.awaken=100;
      player.useSkill(skill.key);
      previewRange=({E:9,S:12,H:13,G:10,F:10,D:7,T:7})[skill.key] ?? 5.7;
    } else {
      player.doAttack();
      previewRange=5.4;
    }
    $('enemy-info').textContent=player.styleName+'　·　'+(skill?.name ?? player.basicName);
    previewKey=null;
  }
  player.update(dt);
  if (!player.action) previewRange=3.8;
  previewDistance+=(previewRange-previewDistance)*(1-Math.exp(-dt*(previewRange>previewDistance ? 9 : 2.6)));
  // 预览仅推进弹道和特效，标题页没有受击目标。
  updateProjectiles(dt);
  G.shake=0;
}
$('btn-pause').addEventListener('click', () => togglePause());

function togglePause(force) {
  if (G.state !== 'battle' || resultShown) return;
  paused = force ?? !paused;
  $('pause').classList.toggle('hidden', !paused);
  $('sound-label').textContent = '音乐：' + (isMusicOn() ? '开' : '关');
}
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
  sfx('ui');
  const act = b.dataset.act;
  if (act === 'resume') togglePause(false);
  else if (act === 'style') player.toggleStyle();
  else if (act === 'retry') {
    if (resultShown && !player.alive && boss.alive) {
      $('result').classList.add('hidden'); resultShown = false; resultTimer = -1;
      player.alive = true; player.hp = player.maxHp; player.mp = player.maxMp; player.state = 'idle'; player.invuln = 3; player.clearStatus();
      player.rig.pose(player.rig.target);
      hud.chat('sys', '[系统] 使用复活币，原地满状态复活！');
      FX.pillar(player.x, player.z, { r: 1.2, h: 10, color: 0xffe080, dur: 1 });
    } else startBattle();
  } else if (act === 'title') toTitle();
  else if (act === 'sound') { const on = toggleMusic(); $('sound-label').textContent = '音乐：' + (on ? '开' : '关'); }
}));

// ---------------- 镜头 ----------------
function updateCamera(rdt) {
  if (G.freeCam) return;   // 调试：外部接管镜头（截图用）
  if (G.state === 'title') {
    const sway = Math.sin(G.time * 0.24);
    const wide = Math.max(1, 1.56 / camera.aspect);
    const unit = G.enemies[showcase];
    if (showcase === HERO_VIEW) {
      const angle=previewYaw+1.02, dx=Math.cos(angle), dz=Math.sin(angle);
      const d=previewDistance*wide, tilt=previewDistance-3.8;
      const x=player.x-.25*d*dz+tilt*.17, z=player.z+.25*d*dx;
      camera.position.set(x+d*dx,1.64+tilt*.66,z+d*dz);
      camera.lookAt(x,1.02+tilt*.16,z);
    } else if (showcase === 0) {
      boss.visYaw = boss.yaw = boss.root.rotation.y = -1.57 + previewYaw;
      camera.position.set(boss.x - 1.97 + sway * .42, 3.38, boss.z + 10.34*wide);
      camera.lookAt(boss.x - 1.88, 3.48, boss.z);
    } else if (unit) {
      const [yaw, offset, eye, center, distance] = unit.cat ? [-2.56, .89, 1.49, .9, 3.91] :
        unit.isBeast ? [-1.94, 1.08, 1.96, 1.51, 4.52] : [-1.78, .67, 1.2, .87, 2.94];
      unit.yaw = unit.root.rotation.y = yaw + previewYaw;
      const x = unit.x - offset;
      camera.position.set(x + sway * .38, eye, unit.z + distance*wide);
      camera.lookAt(x, center, unit.z);
    } else {
      camera.position.set(boss.x - 3.7 + sway * .78, 3.52, boss.z + 11.1*wide);
      camera.lookAt(boss.x - 2.52, 2.92, boss.z);
    }
    return;
  }
  follow.update(rdt);
}

// ---------------- 主循环 ----------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(1 / 30, (now - last) / 1000);
  last = now;

  if (input.wasPressed('KeyV') && !resultShown) toggleHero();
  if (input.wasPressed('Escape')) togglePause();
  if (input.wasPressed('KeyM')) { initAudio(); toggleMusic(); hud.toast('音乐：' + (isMusicOn() ? '开' : '关')); }
  if (G.state === 'title' && (input.wasPressed('Enter') || input.wasPressed('Space'))) startBattle();

  let dt = rdt * G.timeScale;
  if (paused) dt = 0;
  if (G.hitstop > 0 && !paused) {
    const held = Math.min(G.hitstop,rdt);
    G.hitstop -= held;
    dt = (rdt - held * .94) * G.timeScale;
  }
  if (G.cinematic > 0 && !paused) G.cinematic -= rdt;

  if (dt > 0) {
    G.time += dt;
    player.updateFlash(rdt);
    player.updateBrace(rdt);
    for (const e of G.enemies) e.updateFlash(rdt);
    if (G.state !== 'title') player.update(dt);
    else if (showcase===HERO_VIEW) previewHero(dt);
    for (const e of G.enemies) {
      if (G.state !== 'title' || e.root.visible) e.update(dt);
    }
    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      if (e.remove) { if (e.removeFromScene) e.removeFromScene(scene); G.enemies.splice(i, 1); }
    }
    if (G.state === 'battle') separate([player, ...G.enemies], dt);
    confine(player);
    for (const e of G.enemies) confine(e);
    if (G.state === 'battle') { updateHitboxes(dt); updateProjectiles(dt); }
    updateImpact(rdt);
    FX.updateFX(dt,rdt);

    // 胜负判定
    if (G.state === 'battle' && !resultShown) {
      if (!boss.alive && resultTimer < 0) {
        resultTimer = 4.8;
        hud.questBoss();
        for (const e of G.enemies) if (e !== boss && e.alive) { e.hp = 0; if (e.die) e.die({ kx: 0, kz: 0, hb: {} }); }
        player.victoryPose = true;
        hud.banner('地下城通关!', false);
      }
      if (!player.alive && resultTimer < 0) resultTimer = 2.2;
      if (resultTimer > 0) {
        resultTimer -= rdt;
        if (resultTimer <= 0) showResult(boss.alive === false);
      }
    }
  }
  env.update(G.time, paused ? 0 : rdt);
  room.update(G.time, dt);
  lights.update(player.x, player.z);
  updateCamera(paused ? 0 : rdt);
  drawSentries(scene, camera, G.enemies);  // 更新相机矩阵后再投影世界坐标
  finish.focus(camera,G.impact,reducedMotion.matches);
  if (G.state === 'battle') hud.update(paused ? 0 : rdt, camera);
  composer.render();
  input.endFrame();
}

// ---------------- 启动 ----------------
async function boot() {
  const loadEl = $('loading');
  const label = loadEl && loadEl.querySelector('p');
  const prog = { a: 0, b: 0 };
  const show = () => { if (label) label.textContent = `正在锻造世界…… ${Math.round((prog.a + prog.b) * 50)}%`; };
  await Promise.all([
    loadAssets((l, t) => { if (t) { prog.a = l / t; show(); } }),
    loadProps((l, t) => { if (t) { prog.b = l / t; show(); } }),
  ]);
  env = buildEnv(scene, renderer, { arena: ARENA, lakeZ: -40 });
  lights = G.lights = new LightPool(scene);
  room = G.room = buildLakeside(scene, ARENA, { lakeZ: -40, lights });
  G.obstacles = room.obstacles;
  player = G.player = new Player();
  boss = G.boss = new Boss();
  player.addToScene(scene);
  boss.addToScene(scene);
  // 两套头像只拍摄一次，实战切换无需另建渲染器。
  hud.portraits = {};
  player.rig.snap(player.rig.target);
  for (const style of ['rage','sword']) {
    player.equip(style);
    player.sword.visible = player.offhand.visible = false;
    hud.portraits[style] = snapshot(player.root, player.rig.joints.head, 1.25, .25);
  }
  player.sword.visible = true;
  hud.setPortraits(null, boss.headJ ? snapshot(boss.root, boss.headJ, 5.6, .7) : null);
  hud.showStyle(player);

  // 胜利后让主角停止接受输入
  const orig = player.update.bind(player);
  player.update = (dt) => {
    if (player.victoryPose && player.alive) { const s = G.state; G.state = 'victory'; orig(dt); G.state = s; return; }
    orig(dt);
  };
  toTitle();
  requestAnimationFrame(frame);
  setTimeout(() => loadEl && loadEl.classList.add('done'), 200);
}
boot().catch((e) => { console.error(e); const l = $('loading'); if (l) l.querySelector('p').textContent = '加载失败：' + e.message; });

// 调试用
window.__G = G;
