// 所有贴图都用 Canvas 2D 程序化绘制
import * as THREE from 'three';

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, { repeat, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// 简单的伪随机，保证每次生成一致
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function noise(ctx, w, h, amount, r) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// ---------- 牛头 + 齿轮 徽记 ----------
export function drawBullEmblem(ctx, cx, cy, R, color, lineW) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = lineW;
  // 齿轮外环
  const teeth = 16;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const r1 = i % 2 === 0 ? R : R * 0.9;
    const a2 = a + Math.PI / teeth;
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.lineTo(Math.cos(a2) * r1, Math.sin(a2) * r1);
  }
  ctx.closePath(); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, R * 0.78, 0, Math.PI * 2); ctx.stroke();
  // 牛头
  const s = R * 0.62;
  ctx.beginPath();
  ctx.moveTo(-s * 0.42, -s * 0.35);
  ctx.quadraticCurveTo(-s * 1.25, -s * 0.5, -s * 1.15, -s * 1.2); // 左角
  ctx.quadraticCurveTo(-s * 0.95, -s * 0.62, -s * 0.3, -s * 0.62);
  ctx.lineTo(s * 0.3, -s * 0.62);
  ctx.quadraticCurveTo(s * 0.95, -s * 0.62, s * 1.15, -s * 1.2); // 右角
  ctx.quadraticCurveTo(s * 1.25, -s * 0.5, s * 0.42, -s * 0.35);
  ctx.lineTo(s * 0.5, s * 0.1);
  ctx.lineTo(s * 0.28, s * 0.85);
  ctx.quadraticCurveTo(0, s * 1.05, -s * 0.28, s * 0.85);
  ctx.lineTo(-s * 0.5, s * 0.1);
  ctx.closePath();
  ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1;
  // 眼睛与鼻孔镂空
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath(); ctx.ellipse(-s * 0.24, -s * 0.12, s * 0.13, s * 0.08, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(s * 0.24, -s * 0.12, s * 0.13, s * 0.08, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-s * 0.1, s * 0.62, s * 0.06, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(s * 0.1, s * 0.62, s * 0.06, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// ---------- 地面：金属地板 + 警示条 + 中央徽记 ----------
export function floorTexture() {
  const W = 2048, H = 1024;
  const [c, ctx] = canvas(W, H);
  const r = rng(7);
  ctx.fillStyle = '#3a3634';
  ctx.fillRect(0, 0, W, H);
  // 金属板
  const pw = 128, ph = 128;
  for (let y = 0; y < H; y += ph) {
    for (let x = 0; x < W; x += pw) {
      const v = 46 + r() * 22;
      const g = ctx.createLinearGradient(x, y, x + pw, y + ph);
      g.addColorStop(0, `rgb(${v + 6},${v},${v - 4})`);
      g.addColorStop(1, `rgb(${v - 10},${v - 14},${v - 16})`);
      ctx.fillStyle = g;
      ctx.fillRect(x + 2, y + 2, pw - 4, ph - 4);
      // 防滑纹
      if (r() < 0.35) {
        ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 3;
        for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
          const px = x + 10 + i * 14, py = y + 10 + j * 14;
          ctx.beginPath();
          if ((i + j) % 2) { ctx.moveTo(px, py); ctx.lineTo(px + 8, py + 4); } else { ctx.moveTo(px, py + 4); ctx.lineTo(px + 8, py); }
          ctx.stroke();
        }
      }
      // 铆钉
      ctx.fillStyle = 'rgba(160,150,140,0.5)';
      for (const [dx, dy] of [[10, 10], [pw - 10, 10], [10, ph - 10], [pw - 10, ph - 10]]) {
        ctx.beginPath(); ctx.arc(x + dx, y + dy, 3.5, 0, Math.PI * 2); ctx.fill();
      }
      // 锈迹
      if (r() < 0.4) {
        ctx.fillStyle = `rgba(${120 + r() * 40},${50 + r() * 20},20,${0.08 + r() * 0.12})`;
        ctx.beginPath(); ctx.ellipse(x + r() * pw, y + r() * ph, 10 + r() * 40, 6 + r() * 25, r() * 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  // 板缝
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 3;
  for (let x = 0; x <= W; x += pw) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += ph) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

  // 警示条（前后边缘）
  const stripe = (y0, h) => {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, y0, W, h); ctx.clip();
    ctx.fillStyle = '#1a1612'; ctx.fillRect(0, y0, W, h);
    ctx.fillStyle = '#c99a1e';
    for (let x = -h; x < W + h; x += 56) {
      ctx.beginPath(); ctx.moveTo(x, y0 + h); ctx.lineTo(x + 28, y0 + h); ctx.lineTo(x + 28 + h, y0); ctx.lineTo(x + h, y0); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 300; i++) ctx.fillRect(r() * W, y0 + r() * h, 4 + r() * 20, 2 + r() * 4);
    ctx.restore();
  };
  stripe(130, 34);
  stripe(H - 236, 34);

  // 中央徽记（暗红色）
  const cx = W / 2, cy = H * 0.5;
  ctx.save();
  ctx.translate(cx, cy); ctx.scale(1.9, 1); ctx.translate(-cx, -cy);
  const rg = ctx.createRadialGradient(cx, cy, 30, cx, cy, 250);
  rg.addColorStop(0, 'rgba(90,20,22,0.85)'); rg.addColorStop(0.8, 'rgba(70,16,18,0.7)'); rg.addColorStop(1, 'rgba(60,10,10,0)');
  ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(cx, cy, 250, 0, Math.PI * 2); ctx.fill();
  drawBullEmblem(ctx, cx, cy, 220, 'rgba(150,70,60,0.95)', 10);
  ctx.restore();
  noise(ctx, W, H, 18, r);
  return tex(c);
}

// 熔岩格栅（自发光贴图）
export function grateTexture() {
  const [c, ctx] = canvas(512, 128);
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#ffb347'); g.addColorStop(0.5, '#ff6a00'); g.addColorStop(1, '#a01e00');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#120a06';
  for (let x = 0; x < 512; x += 32) ctx.fillRect(x, 0, 10, 128);
  for (let y = 0; y < 128; y += 42) ctx.fillRect(0, y, 512, 8);
  ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 8; ctx.strokeRect(0, 0, 512, 128);
  return tex(c, { repeat: [1, 1] });
}

// 背景墙
export function wallTexture() {
  const W = 1024, H = 512;
  const [c, ctx] = canvas(W, H);
  const r = rng(11);
  ctx.fillStyle = '#2a201c'; ctx.fillRect(0, 0, W, H);
  // 砖块
  const bw = 64, bh = 32;
  for (let y = 0; y < H; y += bh) {
    const off = (y / bh) % 2 ? bw / 2 : 0;
    for (let x = -bw; x < W + bw; x += bw) {
      const v = 34 + r() * 18;
      ctx.fillStyle = `rgb(${v + 12},${v + 2},${v - 4})`;
      ctx.fillRect(x + off + 2, y + 2, bw - 4, bh - 4);
    }
  }
  // 金属横梁
  for (const y of [120, 380]) {
    const g = ctx.createLinearGradient(0, y, 0, y + 30);
    g.addColorStop(0, '#5a4c40'); g.addColorStop(0.5, '#3a302a'); g.addColorStop(1, '#1a1410');
    ctx.fillStyle = g; ctx.fillRect(0, y, W, 30);
    ctx.fillStyle = '#7a6a58';
    for (let x = 10; x < W; x += 40) { ctx.beginPath(); ctx.arc(x, y + 15, 3, 0, Math.PI * 2); ctx.fill(); }
  }
  // 烟熏
  const g2 = ctx.createLinearGradient(0, 0, 0, H);
  g2.addColorStop(0, 'rgba(0,0,0,0.6)'); g2.addColorStop(0.5, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(30,8,0,0.5)');
  ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
  noise(ctx, W, H, 22, r);
  return tex(c, { repeat: [3, 1] });
}

export function metalPanelTexture(seed = 3, base = [70, 64, 60]) {
  const [c, ctx] = canvas(256, 256);
  const r = rng(seed);
  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`; ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 244, 244);
  ctx.beginPath(); ctx.moveTo(0, 128); ctx.lineTo(256, 128); ctx.stroke();
  ctx.fillStyle = 'rgba(200,190,170,0.4)';
  for (const [x, y] of [[16, 16], [240, 16], [16, 240], [240, 240], [16, 118], [240, 118], [16, 138], [240, 138]]) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); }
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = `rgba(${100 + r() * 60},${40 + r() * 20},10,${r() * 0.15})`;
    ctx.beginPath(); ctx.ellipse(r() * 256, r() * 256, 5 + r() * 30, 3 + r() * 15, r() * 3, 0, Math.PI * 2); ctx.fill();
  }
  noise(ctx, 256, 256, 26, r);
  return tex(c);
}

export function hazardTexture() {
  const [c, ctx] = canvas(256, 64);
  ctx.fillStyle = '#16120e'; ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#d8a01e';
  for (let x = -64; x < 320; x += 48) { ctx.beginPath(); ctx.moveTo(x, 64); ctx.lineTo(x + 24, 64); ctx.lineTo(x + 88, 0); ctx.lineTo(x + 64, 0); ctx.fill(); }
  noise(ctx, 256, 64, 30, rng(5));
  return tex(c, { repeat: [1, 1] });
}

// 集装箱 "B-04"
export function crateTexture(label = 'B-04') {
  const [c, ctx] = canvas(512, 512);
  const r = rng(21);
  ctx.fillStyle = '#5a4a3e'; ctx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 32) {
    ctx.fillStyle = x % 64 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.05)';
    ctx.fillRect(x, 0, 16, 512);
  }
  ctx.strokeStyle = '#2a201a'; ctx.lineWidth = 18; ctx.strokeRect(9, 9, 494, 494);
  ctx.fillStyle = '#d8a01e';
  ctx.save(); ctx.beginPath(); ctx.rect(18, 420, 476, 60); ctx.clip();
  for (let x = 0; x < 560; x += 60) { ctx.beginPath(); ctx.moveTo(x, 480); ctx.lineTo(x + 30, 480); ctx.lineTo(x + 90, 420); ctx.lineTo(x + 60, 420); ctx.fill(); }
  ctx.restore();
  ctx.fillStyle = 'rgba(230,220,200,0.75)';
  ctx.font = 'bold 120px Impact, Arial Black, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, 256, 250);
  noise(ctx, 512, 512, 34, r);
  return tex(c);
}

// 红色旗帜，带牛头徽记
export function bannerTexture() {
  const [c, ctx] = canvas(256, 640);
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, '#4a0a0e'); g.addColorStop(0.5, '#8a1820'); g.addColorStop(1, '#4a0a0e');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(256, 0); ctx.lineTo(256, 560); ctx.lineTo(128, 640); ctx.lineTo(0, 560); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#c8962e'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(14, 552); ctx.lineTo(128, 622); ctx.lineTo(242, 552); ctx.lineTo(242, 0); ctx.stroke();
  drawBullEmblem(ctx, 128, 250, 96, '#d9a85a', 5);
  for (let y = 0; y < 640; y += 6) { ctx.fillStyle = `rgba(0,0,0,${0.05 + 0.05 * Math.sin(y * 0.3)})`; ctx.fillRect(0, y, 256, 3); }
  return tex(c);
}

// 胸甲披布
export function tabardTexture() {
  const [c, ctx] = canvas(256, 512);
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, '#5a0c12'); g.addColorStop(0.5, '#9a1c24'); g.addColorStop(1, '#5a0c12');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 512);
  ctx.strokeStyle = '#d0a040'; ctx.lineWidth = 10; ctx.strokeRect(12, -10, 232, 500);
  drawBullEmblem(ctx, 128, 180, 80, '#e0b060', 4);
  return tex(c);
}

// 通用发光圆点
export function glowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner); g.addColorStop(0.25, mid); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return tex(c, { srgb: false });
}

export function smokeTexture() {
  const [c, ctx] = canvas(128, 128);
  const r = rng(99);
  for (let i = 0; i < 26; i++) {
    const x = 64 + (r() - 0.5) * 50, y = 64 + (r() - 0.5) * 50, rad = 18 + r() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
  return tex(c, { srgb: false });
}

// 斩击弧光贴图：u 沿弧线方向（头亮尾暗），v 沿半径方向（外缘亮）
export function slashTexture() {
  const [c, ctx] = canvas(256, 64);
  const img = ctx.createImageData(256, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 255, v = y / 63;
      const head = Math.pow(u, 1.6);
      const edge = Math.exp(-Math.pow((v - 0.82) / 0.13, 2)) + 0.35 * Math.pow(v, 3);
      const a = Math.min(1, head * edge * 1.2) * (u > 0.97 ? (1 - u) / 0.03 : 1);
      const i = (y * 256 + x) * 4;
      const core = Math.min(1, edge * head * 1.6);
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
      img.data[i] = 255 * Math.min(1, 0.6 + core);
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = tex(c, { srgb: false });
  return t;
}

export function ringTexture() {
  const [c, ctx] = canvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 60, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.15)');
  g.addColorStop(0.93, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  return tex(c, { srgb: false });
}

// 魔法阵（脚下光环 / 技能法阵）
export function circleRuneTexture() {
  const [c, ctx] = canvas(512, 512);
  ctx.translate(256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 240, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, 222, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, 0, 150, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, b = a + (Math.PI * 2) / 3;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 222, Math.sin(a) * 222); ctx.lineTo(Math.cos(b) * 222, Math.sin(b) * 222); ctx.stroke();
  }
  ctx.font = 'bold 26px serif'; ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.textAlign = 'center';
  const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  for (let i = 0; i < 24; i++) {
    ctx.save(); ctx.rotate((i / 24) * Math.PI * 2); ctx.fillText(runes[i], 0, -226 + 30); ctx.restore();
  }
  return tex(c, { srgb: false });
}

// 简单的线性渐变条（用于光柱等）
export function beamTexture() {
  const [c, ctx] = canvas(64, 256);
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 256);
  const g2 = ctx.createLinearGradient(0, 0, 0, 256);
  g2.addColorStop(0, 'rgba(0,0,0,1)'); g2.addColorStop(0.15, 'rgba(0,0,0,0)'); g2.addColorStop(0.85, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = g2; ctx.fillRect(0, 0, 64, 256);
  return tex(c, { srgb: false });
}

export function shadowBlobTexture() {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.6, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return tex(c, { srgb: false });
}

// 巨型齿轮窗（发光蓝色）
export function gearWindowTexture() {
  const [c, ctx] = canvas(1024, 1024);
  ctx.translate(512, 512);
  const g = ctx.createRadialGradient(0, 0, 50, 0, 0, 500);
  g.addColorStop(0, '#9fd8ff'); g.addColorStop(0.5, '#3f7fd0'); g.addColorStop(1, '#0c2050');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 470, 0, Math.PI * 2); ctx.fill();
  // 窗格
  ctx.strokeStyle = '#120c0a'; ctx.lineWidth = 26;
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 470, Math.sin(a) * 470); ctx.stroke(); }
  for (const rr of [140, 300, 470]) { ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke(); }
  ctx.lineWidth = 10;
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2 + 0.13; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 300, Math.sin(a) * 300); ctx.lineTo(Math.cos(a) * 470, Math.sin(a) * 470); ctx.stroke(); }
  ctx.fillStyle = '#120c0a'; ctx.beginPath(); ctx.arc(0, 0, 70, 0, Math.PI * 2); ctx.fill();
  return tex(c);
}

// 地面预警贴图（红色）
export function warnTexture() {
  const [c, ctx] = canvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,40,30,0.15)'); g.addColorStop(0.85, 'rgba(255,40,30,0.4)'); g.addColorStop(0.95, 'rgba(255,90,60,0.95)'); g.addColorStop(1, 'rgba(255,40,30,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  return tex(c, { srgb: false });
}

// =====================================================================
// VFX 贴图：图集 / 噪声 / 法阵（程序化生成，全部白色 + alpha，着色在 shader 里做）
// =====================================================================

// 可平铺的值噪声（周期 period）
function makeNoise2(seed, period) {
  const r = rng(seed), N = period, g = new Float32Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x, y) => g[(((y % N) + N) % N) * N + (((x % N) + N) % N)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
function fbmFn(seed, period, oct = 4) {
  const fs = [];
  for (let o = 0; o < oct; o++) fs.push(makeNoise2(seed + o * 17, period << o));
  return (x, y) => { let s = 0, a = 0.5, f = 1, n = 0; for (const fn of fs) { s += fn(x * f, y * f) * a; n += a; a *= 0.5; f *= 2; } return s / n; };
}

/** 平铺 fbm 噪声（R=低频 G=高频 B=细胞状条纹），用于斩击侵蚀、光柱流动、刀光 */
export function noiseTexture() {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const img = ctx.createImageData(S, S);
  const f1 = fbmFn(3, 4, 5), f2 = fbmFn(9, 8, 4), f3 = fbmFn(21, 16, 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, i = (y * S + x) * 4;
    img.data[i] = f1(u * 4, v * 4) * 255;
    img.data[i + 1] = f2(u * 8, v * 8) * 255;
    const s = f3(u * 16, v * 16);
    img.data[i + 2] = Math.pow(1 - Math.abs(s * 2 - 1), 3) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * 特效图集 4×4（每格 256px）。帧号：
 * 0 柔光  1 十字星芒  2 细光环  3 冲击环  4-7 火舌  8 烟团  9 火花点  10 裂纹  11 焦痕  12 符文环  13 横向光痕  14 菱形闪光  15 放射线
 */
export const ATLAS = { GLOW: 0, STAR: 1, RING: 2, SHOCK: 3, FLAME: 4, SMOKE: 8, SPARK: 9, CRACK: 10, SCORCH: 11, GLYPH: 12, STREAK: 13, DIAMOND: 14, RAYS: 15 };
export function fxAtlasTexture() {
  const C = 256, W = C * 4;
  const [c, ctx] = canvas(W, W);
  const fb = fbmFn(5, 4, 4), fb2 = fbmFn(77, 8, 3);
  const cell = (idx, fn) => {
    const img = ctx.createImageData(C, C);
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const px = (x + 0.5) / C * 2 - 1, py = 1 - (y + 0.5) / C * 2;
      let a = Math.abs(px) > 0.97 || Math.abs(py) > 0.97 ? 0 : fn(px, py);
      a = a < 0 ? 0 : a > 1 ? 1 : a;
      const i = (y * C + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a * 255;
    }
    ctx.putImageData(img, (idx % 4) * C, Math.floor(idx / 4) * C);
  };
  const g = (v, s) => Math.exp(-(v / s) * (v / s));
  // 0 柔光：指数衰减，中心很亮、边缘拖得长
  cell(0, (x, y) => { const r = Math.hypot(x, y); return (Math.exp(-r * r * 10) * 0.85 + Math.exp(-r * 6) * 0.15) * (1 - r * r); });
  // 1 十字星芒
  cell(1, (x, y) => {
    const r = Math.hypot(x, y);
    const h = g(y, 0.02 + 0.03 * (1 - Math.abs(x))) * Math.pow(1 - Math.min(1, Math.abs(x)), 2);
    const v = g(x, 0.02 + 0.03 * (1 - Math.abs(y))) * Math.pow(1 - Math.min(1, Math.abs(y)), 2);
    const dx = (x + y) * 0.7071, dy = (x - y) * 0.7071;
    const d = (g(dy, 0.02) * Math.pow(Math.max(0, 1 - Math.abs(dx) * 1.6), 2) + g(dx, 0.02) * Math.pow(Math.max(0, 1 - Math.abs(dy) * 1.6), 2)) * 0.45;
    return h + v + d + Math.exp(-r * r * 60) + Math.exp(-r * r * 10) * 0.3;
  });
  // 2 细光环
  cell(2, (x, y) => { const r = Math.hypot(x, y); return g(r - 0.84, 0.03) + g(r - 0.84, 0.12) * 0.25; });
  // 3 冲击环：外缘亮、向内渐隐，带一点噪声
  cell(3, (x, y) => { const r = Math.hypot(x, y); const n = fb(Math.atan2(y, x) / Math.PI * 2 + 2, r * 2); return (g(r - 0.86, 0.04) + Math.pow(Math.min(1, r / 0.86), 6) * 0.1 * (r < 0.86 ? 1 : 0)) * (0.6 + n * 0.7) * (r < 0.95 ? 1 : Math.max(0, 1 - (r - 0.95) * 20)); });
  // 4-7 火舌：泪滴形 + 噪声扭曲（y 向上）
  for (let k = 0; k < 4; k++) {
    cell(4 + k, (x, y) => {
      const t = (y + 1) / 2;   // 0 底 → 1 顶
      const disp = (fb(t * 2.2 + k * 3.1, k * 1.7) - 0.5) * 0.7 * t;
      const w = 0.62 * Math.pow(Math.max(0, 1 - t), 0.85) * Math.min(1, t * 4 + 0.35) ;
      const dx = Math.abs(x - disp);
      let a = w > 0 ? 1 - dx / w : 0;
      a = Math.max(0, a);
      const n = fb2(x * 2 + k, y * 2 - k);
      return Math.pow(a, 0.8) * (0.55 + n * 0.7) * Math.min(1, (1 - t) * 3) * Math.min(1, (t + 0.05) * 5);
    });
  }
  // 8 烟团
  cell(8, (x, y) => { const r = Math.hypot(x, y); const n = fb(x * 1.5 + 4, y * 1.5 + 4); return Math.max(0, 1 - r / (0.55 + n * 0.45)) * (0.4 + n * 0.8); });
  // 9 火花点
  cell(9, (x, y) => { const r = Math.hypot(x, y); return Math.exp(-r * r * 70) + Math.exp(-r * r * 9) * 0.25; });
  // 11 焦痕
  cell(11, (x, y) => { const r = Math.hypot(x, y); const n = fb(x * 1.2 + 9, y * 1.2 + 9); return Math.min(1, Math.max(0, (1 - (r + (n - 0.5) * 0.6)) * 1.6)) * (0.6 + n * 0.5); });
  // 13 横向光痕
  cell(13, (x, y) => { const e = Math.max(0, 1 - Math.abs(x)); return g(y, 0.035 * e + 0.004) * Math.pow(e, 1.2) + g(y, 0.16 * e + 0.01) * 0.25 * e * e; });
  // 14 菱形闪光
  cell(14, (x, y) => { const d = Math.abs(x) / 0.22 + Math.abs(y); return Math.max(0, 1 - d) ** 2 + Math.exp(-(x * x + y * y) * 40) * 0.6; });
  // 15 放射线
  {
    const rr = rng(15), rays = [];
    for (let i = 0; i < 28; i++) rays.push([rr() * Math.PI * 2, 0.01 + rr() * 0.025, 0.55 + rr() * 0.45]);
    cell(15, (x, y) => {
      const r = Math.hypot(x, y), a = Math.atan2(y, x);
      let s = 0;
      for (const [ra, w, len] of rays) { let d = Math.abs(a - ra); d = Math.min(d, Math.PI * 2 - d); s += g(d * r, w) * (r < len ? 1 : 0) * Math.max(0, 1 - r / len); }
      return s * Math.min(1, Math.max(0, (r - 0.12) * 5));
    });
  }
  // 10 裂纹 / 12 符文环：用 Canvas 线条绘制
  const cx10 = 2 * C + C / 2, cy10 = 2 * C + C / 2;
  ctx.save();
  ctx.beginPath(); ctx.rect(2 * C + 4, 2 * C + 4, C - 8, C - 8); ctx.clip();
  ctx.strokeStyle = '#fff'; ctx.lineCap = 'round'; ctx.shadowColor = 'rgba(255,255,255,0.9)'; ctx.shadowBlur = 6;
  const rr = rng(42);
  const branch = (x, y, a, len, w, depth) => {
    let px = x, py = y;
    const steps = 5 + Math.floor(rr() * 4);
    for (let i = 0; i < steps; i++) {
      a += (rr() - 0.5) * 0.9;
      const nx = px + Math.cos(a) * len / steps, ny = py + Math.sin(a) * len / steps;
      ctx.lineWidth = Math.max(0.6, w * (1 - i / steps * 0.6));
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
      if (depth > 0 && rr() < 0.3) branch(nx, ny, a + (rr() < 0.5 ? -1 : 1) * (0.5 + rr() * 0.6), len * 0.45, w * 0.6, depth - 1);
      px = nx; py = ny;
    }
  };
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + rr() * 0.5; branch(cx10 + Math.cos(a) * 6, cy10 + Math.sin(a) * 6, a, 70 + rr() * 50, 5.5, 2); }
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(cx10, cy10, 9, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // 12 符文环
  ctx.save();
  ctx.translate(0 * C + C / 2 + 0, 3 * C + C / 2);
  ctx.strokeStyle = '#fff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 4; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 112, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, 84, 0, Math.PI * 2); ctx.stroke();
  drawGlyphRing(ctx, 98, 20, 9, rng(12));
  ctx.restore();
  return tex(c, { srgb: false });
}

// 程序化"符文"：几笔折线组成的小字符，排成一圈
function drawGlyphRing(ctx, R, n, s, r) {
  for (let i = 0; i < n; i++) {
    ctx.save(); ctx.rotate((i / n) * Math.PI * 2); ctx.translate(0, -R);
    ctx.beginPath();
    const k = 2 + Math.floor(r() * 3);
    for (let j = 0; j < k; j++) {
      const x0 = (r() - 0.5) * s * 1.4, y0 = (r() - 0.5) * s * 2, x1 = (r() - 0.5) * s * 1.4, y1 = (r() - 0.5) * s * 2;
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    }
    if (r() < 0.4) { ctx.moveTo(s * 0.5, 0); ctx.arc(0, 0, s * 0.5, 0, Math.PI * 2); }
    ctx.stroke(); ctx.restore();
  }
}

/** 技能法阵：多重环 + 刻度 + 符文带 + 六芒星 + 内环小圆；外带与内带在 shader 里反向旋转（分界半径 0.62） */
export function magicCircleTexture() {
  const S = 1024, h = S / 2;
  const [c, ctx] = canvas(S, S);
  ctx.translate(h, h);
  ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(255,255,255,0.85)'; ctx.shadowBlur = 10;
  const ring = (r, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); };
  // 外带（r > 0.62）
  ring(500, 9); ring(482, 2.5); ring(400, 3); ring(388, 1.5);
  for (let i = 0; i < 120; i++) { const a = (i / 120) * Math.PI * 2, l = i % 5 ? 10 : 22; ctx.lineWidth = i % 5 ? 2 : 3.5; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 482, Math.sin(a) * 482); ctx.lineTo(Math.cos(a) * (482 - l), Math.sin(a) * (482 - l)); ctx.stroke(); }
  ctx.lineWidth = 3.5; drawGlyphRing(ctx, 435, 30, 26, rng(31));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * 500, Math.sin(a) * 500, 16, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.stroke(); }
  // 内带（r < 0.62 ≈ 317px）
  ring(305, 6); ring(292, 2);
  const star = (n, r, w) => { ctx.lineWidth = w; ctx.beginPath(); for (let i = 0; i <= n; i++) { const a = (i * 2 / n) * Math.PI * 2 - Math.PI / 2; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); };
  // 六芒星（两个三角形）
  for (const off of [0, Math.PI / 3]) { ctx.lineWidth = 5; ctx.beginPath(); for (let i = 0; i <= 3; i++) { const a = off + (i / 3) * Math.PI * 2 - Math.PI / 2; const x = Math.cos(a) * 292, y = Math.sin(a) * 292; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 - Math.PI / 2; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(Math.cos(a) * 292, Math.sin(a) * 292, 24, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(Math.cos(a) * 292, Math.sin(a) * 292, 8, 0, Math.PI * 2); ctx.fill(); }
  ring(168, 4); ring(150, 1.5);
  ctx.lineWidth = 2.5; drawGlyphRing(ctx, 230, 18, 20, rng(57));
  star(5, 140, 3);
  ring(48, 5);
  ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill();
  // 中心柔光
  const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 500);
  gr.addColorStop(0, 'rgba(255,255,255,0.25)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.shadowBlur = 0; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 500, 0, Math.PI * 2); ctx.fill();
  return tex(c, { srgb: false });
}

/** 柔光点（粒子用）：指数衰减，避免"肥皂泡"感 */
export function softGlowTexture() {
  const [c, ctx] = canvas(128, 128);
  const img = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const r = Math.hypot(x - 63.5, y - 63.5) / 64, i = (y * 128 + x) * 4;
    const a = r >= 1 ? 0 : (Math.exp(-r * r * 12) * 0.9 + Math.exp(-r * 5) * 0.3) * (1 - r * r);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.min(1, a) * 255;
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, { srgb: false });
}

/** 烟（替换旧版）：fbm 团块，边缘破碎 */
export function smokeTexture2() {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  const img = ctx.createImageData(S, S);
  const f = fbmFn(99, 4, 5);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = x / S * 2 - 1, py = y / S * 2 - 1, r = Math.hypot(px, py), i = (y * S + x) * 4;
    const n = f(x / S * 2 + 1, y / S * 2 + 1);
    const a = Math.max(0, 1 - r / (0.45 + n * 0.55)) * (0.35 + n * 0.9);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 200 + n * 55; img.data[i + 3] = Math.min(1, a * 0.85) * 255;
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, { srgb: false });
}
