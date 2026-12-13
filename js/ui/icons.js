// 程序化绘制 UI 图标（技能、菜单、药剂）
import { canvas } from '../core/textures.js';

function goldGrad(ctx, s) {
  const g = ctx.createLinearGradient(0, 0, 0, s);
  g.addColorStop(0, '#fff6c8'); g.addColorStop(0.45, '#ffc845'); g.addColorStop(1, '#b8660c');
  return g;
}

// ---------------- 技能图标 ----------------
const skillIcons = new Map();
export function skillIcon(type, S = 92, rage = false) {
  const key = type+'-'+S+'-'+rage;
  if (skillIcons.has(key)) return skillIcons.get(key);
  const [c, ctx] = canvas(S, S);
  const [a,b] = rage ? ['#8b1421','#16030b'] : ['#10578e','#030c26'];
  const bg = ctx.createRadialGradient(S * 0.5, S * 0.45, 4, S * 0.5, S * 0.5, S * 0.75);
  bg.addColorStop(0, a); bg.addColorStop(1, b);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.scale(S / 92, S / 92);
  ctx.shadowColor = rage ? '#ff3411' : '#00acff'; ctx.shadowBlur = 9;
  const ink = ctx.createLinearGradient(-12,-26,12,35);
  ink.addColorStop(0,'#fff');
  ink.addColorStop(.43,rage ? '#ffb78a' : '#c0fdff');
  ink.addColorStop(1,rage ? '#ff1c16' : '#389aff');
  ctx.fillStyle = ctx.strokeStyle = ink;
  const fillG = (path) => { ctx.beginPath(); path(); ctx.fill(); };
  const crescent = (r1, r2, off, rot) => {
    ctx.save(); ctx.rotate(rot);
    ctx.beginPath(); ctx.arc(0, 0, r1, -2.2, 2.2); ctx.arc(off, 0, r2, 2.0, -2.0, true); ctx.closePath(); ctx.fill();
    ctx.restore();
  };
  switch (type) {
    case 'cross':
      for (const side of [-1,1]) {
        ctx.save(); ctx.rotate(side*.76);
        fillG(()=>{ctx.moveTo(0,-45);ctx.lineTo(6,6);ctx.lineTo(-1,45);ctx.lineTo(-4,-4);});
        ctx.restore();
      }
      break;
    case 'draw': case 'dragon':
      ctx.rotate(-.43);
      for(let i=0;i<(type==='dragon'?3:1);i++) {
        ctx.save();ctx.translate(-i*5,i*12-6);
        fillG(()=>{ctx.moveTo(-39,7);ctx.quadraticCurveTo(27,-28,42,4);ctx.quadraticCurveTo(19,-13,-39,7);});
        ctx.restore();
      }
      if(type==='draw') {
        ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(0,3,38,16,0,0,Math.PI*2);ctx.stroke();
      }
      break;
    case 'blood': case 'drain':
      fillG(()=>{ctx.moveTo(0,-34);ctx.bezierCurveTo(-4,-15,-24,2,-18,20);
        ctx.bezierCurveTo(-9,44,29,32,18,5);ctx.closePath();});
      ctx.lineWidth=4;
      if (type==='drain') for (const i of [0,1,2]) {
        ctx.beginPath();ctx.arc(0,0,34,i*2,i*2+1.5);ctx.stroke();
      } else for (const i of [-1,1]) {
        ctx.beginPath();ctx.ellipse(i*26,-10,4,10,-i*.48,0,Math.PI*2);ctx.fill();
      }
      break;
    case 'rift': case 'hell':
      for (const side of [-1,1]) {
        ctx.save();ctx.scale(side,1);
        fillG(()=>{ctx.moveTo(3,32);ctx.lineTo(38,8);ctx.lineTo(22,12);
          ctx.lineTo(34,-24);ctx.lineTo(16,-1);ctx.lineTo(12,-10);});ctx.restore();
      }
      fillG(()=>{ctx.moveTo(-6,-37);ctx.lineTo(6,-37);ctx.lineTo(5,6);ctx.lineTo(0,20);ctx.lineTo(-5,6);});
      if (type==='hell') {ctx.fillRect(-19,-23,38,6);ctx.fillRect(-14,-33,28,4);}
      break;
    case 'upper': crescent(34, 30, -9, -Math.PI / 2 - 0.6); fillG(() => { ctx.moveTo(-6, 30); ctx.lineTo(0, -34); ctx.lineTo(6, 30); }); break;
    case 'triple': for (let i = -1; i <= 1; i++) { ctx.save(); ctx.translate(i * 16, 0); ctx.rotate(0.6); fillG(() => { ctx.moveTo(-3, -36); ctx.lineTo(4, -36); ctx.lineTo(1, 36); ctx.lineTo(-1, 36); }); ctx.restore(); } break;
    case 'quake':
      for (let i = -2; i <= 2; i++) fillG(() => { const h = 30 - Math.abs(i) * 7; ctx.moveTo(i * 15 - 7, 26); ctx.lineTo(i * 15, 26 - h - 10); ctx.lineTo(i * 15 + 7, 26); });
      ctx.fillRect(-38, 26, 76, 6); break;
    case 'thrust':
      fillG(() => { ctx.moveTo(-38, -4); ctx.lineTo(18, -6); ctx.lineTo(38, 0); ctx.lineTo(18, 6); ctx.lineTo(-38, 4); });
      for (let i = 0; i < 3; i++) ctx.fillRect(-36, -18 + i * 15 + (i === 1 ? 100 : 0), 26 - i * 4, 3);
      ctx.fillRect(-36, -16, 24, 3); ctx.fillRect(-36, 13, 20, 3); break;
    case 'slam':
      fillG(() => { ctx.moveTo(-5, -38); ctx.lineTo(5, -38); ctx.lineTo(5, 10); ctx.lineTo(0, 22); ctx.lineTo(-5, 10); });
      ctx.fillRect(-14, -26, 28, 5);
      ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(0, 28, 34, 8, 0, 0, Math.PI * 2); ctx.stroke(); break;
    case 'buff':
      for (let i = -1; i <= 1; i++) fillG(() => { ctx.moveTo(i * 20, -34 + Math.abs(i) * 10); ctx.lineTo(i * 20 + 12, -14 + Math.abs(i) * 10); ctx.lineTo(i * 20 + 5, -14 + Math.abs(i) * 10); ctx.lineTo(i * 20 + 5, 30); ctx.lineTo(i * 20 - 5, 30); ctx.lineTo(i * 20 - 5, -14 + Math.abs(i) * 10); ctx.lineTo(i * 20 - 12, -14 + Math.abs(i) * 10); });
      break;
    case 'crescent': crescent(32, 28, -12, 0); break;
    case 'spin':
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, 12 + i * 11, i * 2, i * 2 + 4); ctx.stroke(); }
      fillG(() => { ctx.arc(0, 0, 6, 0, Math.PI * 2); }); break;
    case 'thunder':
      fillG(() => { ctx.moveTo(8, -38); ctx.lineTo(-16, 4); ctx.lineTo(-2, 4); ctx.lineTo(-10, 38); ctx.lineTo(18, -8); ctx.lineTo(3, -8); ctx.lineTo(14, -38); }); break;
    case 'flame':
      for (let i = 0; i < 8; i++) { ctx.save(); ctx.rotate((i / 8) * Math.PI * 2); fillG(() => { ctx.moveTo(-3, -16); ctx.lineTo(3, -16); ctx.lineTo(2, -38); ctx.lineTo(0, -42); ctx.lineTo(-2, -38); }); ctx.restore(); }
      fillG(() => { ctx.moveTo(0, -14); ctx.quadraticCurveTo(14, 0, 0, 14); ctx.quadraticCurveTo(-14, 0, 0, -14); }); break;
    case 'phantom':
      for (let i = 0; i < 5; i++) { ctx.save(); ctx.rotate(-0.9 + i * 0.45); ctx.globalAlpha = 0.5 + i * 0.12; fillG(() => { ctx.moveTo(-2, -38); ctx.lineTo(2, -38); ctx.lineTo(1, 38); ctx.lineTo(-1, 38); }); ctx.restore(); }
      break;
    case 'ultimate':
      for (let i = 0; i < 12; i++) { ctx.save(); ctx.rotate((i / 12) * Math.PI * 2); ctx.globalAlpha = 0.6; fillG(() => { ctx.moveTo(-2, -20); ctx.lineTo(0, -44); ctx.lineTo(2, -20); }); ctx.restore(); }
      ctx.globalAlpha = 1;
      fillG(() => { ctx.moveTo(-7, -26); ctx.lineTo(7, -26); ctx.lineTo(6, 22); ctx.lineTo(0, 36); ctx.lineTo(-6, 22); });
      ctx.fillRect(-18, -32, 36, 6); ctx.fillRect(-3, -42, 6, 10); break;
  }
  ctx.restore();
  // 边框高光
  ctx.strokeStyle = rage ? '#db694f' : '#62bde6'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, S - 2, S - 2);
  const url = c.toDataURL();
  skillIcons.set(key,url);
  return url;
}

// ---------------- 药剂 ----------------
export function potionIcon(kind, S = 92) {
  const [c, ctx] = canvas(S, S);
  ctx.translate(S / 2, S / 2);
  if (kind === 'crystal') {
    const g = ctx.createLinearGradient(-20, -36, 20, 36);
    g.addColorStop(0, '#f4d8ff'); g.addColorStop(0.5, '#a050ff'); g.addColorStop(1, '#3a0a7a');
    ctx.shadowColor = '#c070ff'; ctx.shadowBlur = 14;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(18, -10); ctx.lineTo(10, 36); ctx.lineTo(-10, 36); ctx.lineTo(-18, -10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(-6, -8); ctx.lineTo(-3, 30); ctx.lineTo(-10, 36); ctx.lineTo(-18, -10); ctx.closePath(); ctx.fill();
  } else {
    const col = kind === 'hp' ? ['#ff9a8a', '#e01818', '#600004'] : ['#9ad0ff', '#1c64e0', '#04195a'];
    ctx.fillStyle = '#c8a060'; ctx.fillRect(-8, -36, 16, 10);
    ctx.fillStyle = 'rgba(220,230,240,0.35)';
    ctx.beginPath(); ctx.moveTo(-7, -26); ctx.lineTo(7, -26); ctx.lineTo(7, -14); ctx.arc(0, 12, 26, -1.3, Math.PI + 1.3); ctx.closePath(); ctx.fill();
    const g = ctx.createRadialGradient(-6, 6, 2, 0, 12, 26);
    g.addColorStop(0, col[0]); g.addColorStop(0.5, col[1]); g.addColorStop(1, col[2]);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 12, 23, -0.3, Math.PI + 0.3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.ellipse(-9, 2, 4, 8, 0.4, 0, Math.PI * 2); ctx.fill();
  }
  return c.toDataURL();
}

// ---------------- 菜单图标 ----------------
export function menuIcon(type, S = 88) {
  const [c, ctx] = canvas(S, S);
  ctx.translate(S / 2, S / 2);
  ctx.scale(S / 88, S / 88);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const gold = goldGrad(ctx, 40);
  const dk = '#3a2208';
  ctx.fillStyle = gold; ctx.strokeStyle = dk; ctx.lineWidth = 3;
  const F = (fn) => { ctx.beginPath(); fn(); ctx.fill(); ctx.stroke(); };
  switch (type) {
    case 'gift':
      F(() => ctx.rect(-26, -6, 52, 34)); F(() => ctx.rect(-30, -16, 60, 12));
      ctx.fillStyle = '#c02020'; ctx.fillRect(-5, -16, 10, 44);
      ctx.fillStyle = gold; F(() => { ctx.ellipse(-10, -22, 10, 6, -0.5, 0, Math.PI * 2); }); F(() => { ctx.ellipse(10, -22, 10, 6, 0.5, 0, Math.PI * 2); }); break;
    case 'cart':
      F(() => { ctx.moveTo(-34, -24); ctx.lineTo(-24, -24); ctx.lineTo(-16, 12); ctx.lineTo(26, 12); ctx.lineTo(32, -14); ctx.lineTo(-20, -14); });
      F(() => ctx.arc(-12, 24, 6, 0, Math.PI * 2)); F(() => ctx.arc(20, 24, 6, 0, Math.PI * 2)); break;
    case 'hammer':
      ctx.save(); ctx.rotate(-0.7);
      F(() => ctx.rect(-4, -10, 8, 46)); F(() => ctx.rect(-20, -26, 40, 18)); ctx.restore(); break;
    case 'coins':
      for (const [x, y] of [[-12, 12], [12, 12], [0, -6]]) { F(() => ctx.ellipse(x, y + 8, 16, 7, 0, 0, Math.PI * 2)); F(() => ctx.rect(x - 16, y - 4, 32, 12)); F(() => ctx.ellipse(x, y - 4, 16, 7, 0, 0, Math.PI * 2)); }
      break;
    case 'map':
      F(() => { ctx.moveTo(-30, -22); ctx.lineTo(-10, -28); ctx.lineTo(10, -22); ctx.lineTo(30, -28); ctx.lineTo(30, 24); ctx.lineTo(10, 30); ctx.lineTo(-10, 24); ctx.lineTo(-30, 30); ctx.closePath(); });
      ctx.strokeStyle = '#a02010'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(-20, 16); ctx.quadraticCurveTo(0, -10, 18, -12); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#c02020'; ctx.beginPath(); ctx.arc(18, -12, 4, 0, Math.PI * 2); ctx.fill(); break;
    case 'badge':
      F(() => { for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 16 : 32; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); });
      ctx.fillStyle = '#c02020'; ctx.beginPath(); ctx.arc(0, 2, 8, 0, Math.PI * 2); ctx.fill(); break;
    case 'char':
      F(() => ctx.arc(0, -14, 14, 0, Math.PI * 2)); F(() => { ctx.moveTo(-28, 32); ctx.quadraticCurveTo(-26, 2, 0, 2); ctx.quadraticCurveTo(26, 2, 28, 32); ctx.closePath(); }); break;
    case 'bag':
      F(() => { ctx.moveTo(-26, -6); ctx.quadraticCurveTo(-30, 30, 0, 30); ctx.quadraticCurveTo(30, 30, 26, -6); ctx.closePath(); });
      F(() => ctx.rect(-20, -18, 40, 12)); ctx.strokeStyle = dk; ctx.beginPath(); ctx.arc(0, -18, 10, Math.PI, 0); ctx.stroke(); break;
    case 'book':
      F(() => { ctx.moveTo(0, -20); ctx.quadraticCurveTo(-16, -28, -32, -22); ctx.lineTo(-32, 24); ctx.quadraticCurveTo(-16, 18, 0, 26); ctx.quadraticCurveTo(16, 18, 32, 24); ctx.lineTo(32, -22); ctx.quadraticCurveTo(16, -28, 0, -20); });
      ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, 26); ctx.stroke(); break;
    case 'scroll':
      F(() => ctx.rect(-22, -26, 44, 52)); F(() => ctx.rect(-28, -32, 56, 10)); F(() => ctx.rect(-28, 22, 56, 10));
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-14, -12 + i * 9); ctx.lineTo(14, -12 + i * 9); ctx.stroke(); } break;
    case 'shield':
      F(() => { ctx.moveTo(0, -32); ctx.lineTo(28, -22); ctx.lineTo(24, 10); ctx.quadraticCurveTo(14, 26, 0, 34); ctx.quadraticCurveTo(-14, 26, -24, 10); ctx.lineTo(-28, -22); ctx.closePath(); });
      ctx.fillStyle = '#9a1818'; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(16, -14); ctx.lineTo(13, 8); ctx.quadraticCurveTo(6, 18, 0, 22); ctx.quadraticCurveTo(-6, 18, -13, 8); ctx.lineTo(-16, -14); ctx.closePath(); ctx.fill(); break;
    case 'guild':
      F(() => ctx.rect(-4, -34, 6, 66));
      F(() => { ctx.moveTo(2, -32); ctx.lineTo(32, -24); ctx.lineTo(24, -12); ctx.lineTo(32, 0); ctx.lineTo(2, -4); ctx.closePath(); }); break;
    case 'mail':
      F(() => ctx.rect(-30, -20, 60, 42)); ctx.beginPath(); ctx.moveTo(-30, -20); ctx.lineTo(0, 6); ctx.lineTo(30, -20); ctx.stroke(); break;
    case 'gear':
      F(() => { for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 24 : 32; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); });
      ctx.fillStyle = '#2a1a08'; ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill(); break;
    case 'globe':
      ctx.lineWidth = 4; ctx.strokeStyle = gold;
      ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 12, 30, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(30, 0); ctx.stroke(); break;
    case 'fatigue':
      F(() => ctx.arc(0, 0, 34, 0, Math.PI * 2));
      ctx.fillStyle = '#2a1a08';
      ctx.beginPath(); ctx.moveTo(-14, -18); ctx.lineTo(4, -18); ctx.lineTo(-4, -2); ctx.lineTo(12, -2); ctx.lineTo(-8, 22); ctx.lineTo(-2, 4); ctx.lineTo(-16, 4); ctx.closePath(); ctx.fill(); break;
  }
  return c.toDataURL();
}
