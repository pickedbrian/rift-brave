// 第三人称追尾镜头
// - 镜头水平朝向 yaw（与角色 yaw 同一约定：前方 = (cos yaw, 0, −sin yaw)），默认缓慢对齐 G.routeYaw（路线前进方向）
// - 鼠标拖拽临时旋转 / 俯仰，松开后约 2 秒回正
// - Boss 或锁定目标在附近时，镜头看向两者之间，并适度拉远
// - 输出 G.camYaw 供角色做「相对镜头」的移动
import * as THREE from 'three';
import { G, clamp, lerp } from './game.js';
import { angDiff } from './combat.js';

const PITCH = 0.48;
const DIST = 9.25;
export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export class FollowCamera {
  constructor(camera, dom) {
    this.cam = camera;
    this.yaw = 0; this.pitch = PITCH; this.dist = DIST;
    this.dragYaw = 0; this.dragPitch = 0; this.dragging = false; this.releaseT = 0;
    this.target = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.zoom = 0;
    this.lockTarget = null;
    this.quakeTime = 0;
    let lx = 0, ly = 0;
    dom.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; this.dragging = true; lx = e.clientX; ly = e.clientY; dom.setPointerCapture(e.pointerId); });
    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.dragYaw -= (e.clientX - lx) * 0.006;
      this.dragPitch = clamp(this.dragPitch + (e.clientY - ly) * 0.004, -0.35, 0.5);
      lx = e.clientX; ly = e.clientY;
    });
    const up = () => { if (this.dragging) { this.dragging = false; this.releaseT = 0.6; } };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
  }

  /** 立即对准（切场景 / 开局时） */
  snap(p) {
    this.yaw = G.routeYaw = 0; this.dragYaw = this.dragPitch = 0;
    this.quakeTime = 0;
    this.dist = 15; this.lift = 1; this.zoom = 0; this.releaseT = 0; this.lockTarget = null;
    this.target.set(p.x, p.y, p.z); this.look.set(p.x + 3, p.y + 2.4, p.z);
    G.camYaw = this.yaw;
    this.apply(0);
  }

  update(dt) {
    const p = G.player;
    if (!p) return;
    // 拖拽偏移在松开后逐渐回正
    if (!this.dragging) {
      if (this.releaseT > 0) this.releaseT -= dt;
      else { const k = 1 - Math.exp(-dt * 1.6); this.dragYaw *= 1 - k; this.dragPitch *= 1 - k; }
    }
    // 关注对象：锁定目标 > 附近的 Boss
    let focus = this.lockTarget && this.lockTarget.alive ? this.lockTarget : null;
    const b = G.boss;
    if (!focus && b && b.alive && (!b.untargetable || b.state === 'intro') && b.distTo(p) < 26) focus = b;  // 登场演出时也取景
    // 保持连续的跟随方向，近身交错时避免突然翻转。
    if (focus && focus.distTo(p) > 3.6) {
      const fy = Math.atan2(-(focus.z - p.z), focus.x - p.x);
      const delta = angDiff(G.routeYaw, fy);
      G.routeYaw += clamp(delta, -0.95, 0.95) * dt * 1.6;
    }
    const base = G.routeYaw;
    // 近身时略微侧拍，让英雄和巨型敌人的轮廓在屏幕上错开。
    const sideView = focus?.isBoss ? clamp((9-focus.distTo(p))/5,0,1) : 0;
    const want = base + this.dragYaw + sideView * .36;
    this.yaw += angDiff(this.yaw, want) * (1 - Math.exp(-dt * (this.dragging ? 20 : 2.2)));
    // 跟随点
    const k = 1 - Math.exp(-dt * 8);
    this.target.x += (p.x - this.target.x) * k;
    this.target.z += (p.z - this.target.z) * k;
    this.target.y += (Math.min(p.y, p.state === 'grabbed' ? 7 : 3) * 0.55 - this.target.y) * k;  // 被抓举高时镜头跟上
    let lx = this.target.x, lz = this.target.z, extra = 0, lift = 0;
    if (focus) {
      const d = Math.hypot(focus.x - p.x, focus.z - p.z);
      const intro = focus.state === 'intro';
      const w = intro ? 0.23 : clamp(1 - (d - 4) / 22, 0, 1) * 0.34;
      lx = lerp(lx, focus.x, w); lz = lerp(lz, focus.z, w);
      extra = clamp(d * .27, 0, 5.4) + (focus.isBoss ? 1.62 : 0) + (intro ? 1.5 : 0);
      // 巨型 Boss 靠近时抬高视线，避免头部出画 / 被血条挡住
      if (focus.isBoss) lift = intro ? 0.96 : clamp(1 - (d - 4) / 22, 0.45, 1) * 1.07;
    }
    this.lift = (this.lift || 0) + (lift - (this.lift || 0)) * (1 - Math.exp(-dt * 3));
    const kl = 1 - Math.exp(-dt * 5);
    this.look.x += (lx - this.look.x) * kl;
    this.look.z += (lz - this.look.z) * kl;
    this.look.y += (this.target.y + 1.4 + this.lift + this.zoom * 1.38 - this.look.y) * kl;  // 觉醒演出时抬高视线，让巨剑入画
    // 觉醒时给剑阵和血泉留出空间
    this.zoom += ((p.awakenLock ? 1 : 0) - this.zoom) * Math.min(1, dt * 3);
    this.dist += (DIST + extra - this.dist) * Math.min(1, dt * 2);
    G.camYaw = this.yaw;
    this.apply(dt);
  }

  apply(dt) {
    const pitch = clamp(this.pitch + this.dragPitch - this.zoom * .19, 0.08, 1.2);
    const dist = this.dist * (1 + this.zoom * .105);
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const c = this.cam;
    c.position.set(this.look.x - fx * dist * Math.cos(pitch), this.look.y + dist * Math.sin(pitch), this.look.z - fz * dist * Math.cos(pitch));
    c.lookAt(this.look);
    // 在相机局部坐标施加位移，不改变玩家输入方向。暂停时保留当帧姿态。
    const motion = reducedMotion.matches ? .14 : 1;
    if (G.shake > 0) {
      this.quakeTime += dt;
      G.shake = Math.max(0, G.shake - dt * 3.5 * (1 + G.shake));
      const t = this.quakeTime, amp = Math.min(.95,G.shake)*motion;
      c.translateX(amp * (.124*Math.sin(t*87) + .049*Math.cos(t*125)));
      c.translateY(amp * .122*Math.cos(t*72));
    }
    const hit = G.impact;
    if (!hit) return;
    const t = hit.age, force = hit.power*hit.power*motion;
    const lateral = (hit.kz*fx - hit.kx*fz)*.58 + hit.side*.7;
    const kick = Math.exp(-t*17)*Math.cos(t*53)*force;
    const punch = Math.exp(-t*15)*(.49+12*t)*force;
    c.translateX(-lateral*kick*.17);
    c.translateY((hit.up*.12-.041)*kick);
    c.translateZ((hit.enemy ? .51 : -.65)*punch);
    c.rotateZ(-lateral*kick*.014);
  }
}
