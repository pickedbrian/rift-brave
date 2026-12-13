// HUD：血条、技能栏、Boss 血条、伤害数字、连击、聊天、小地图
import * as THREE from 'three';
import { G, clamp } from '../game.js';
import { BOSS_BARS } from '../actors/boss.js';
import { DODGE_CD, COUNTER_TIME } from '../actors/evasion.js';
import { skillIcon, potionIcon, menuIcon } from './icons.js';


const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const BAR_COLORS = ['#8a3cff', '#e0262e', '#ff7a1a', '#e8c020', '#3cc84a', '#22b8d8', '#3a60ff'];

export class HUD {
  constructor() {
    this.el = {
      hpFill: $('hp-fill'), hpText: $('hp-text'), mpFill: $('mp-fill'), mpText: $('mp-text'),
      orbHp: $('orb-hp'), orbHpT: $('orb-hp-text'), orbMp: $('orb-mp'), orbMpT: $('orb-mp-text'),
      bossBar: $('boss-bar'), bossCur: $('boss-cur'), bossNext: $('boss-next'), bossLag: $('boss-lag'), bossCount: $('boss-count'),
      brkFill: $('boss-break-fill'), brkText: $('boss-break-text'),
      combo: $('combo'), comboCount: $('combo-count'), comboRank: $('combo-rank'),
      dodge: $('dodge'), counter: $('counter-prompt'),
      chat: $('chat-log'), banner: $('banner'), toast: $('toast'), flash: $('flash'), vignette: $('vignette'),
      dmg: $('dmg-layer'), cutin: $('cutin'), buffs: $('buff-icons'), mm: $('mm-canvas'),
    };
    this.combo = 0; this.comboT = 0; this.maxCombo = 0;
    this.el.dodgeText = this.el.dodge.querySelector('span');
    this.el.dodgeFill = this.el.dodge.querySelector('i');
    this.el.counterFill = this.el.counter.querySelector('i');
    this.nums = []; this.dmgPool = [];
    this.lanes = new WeakMap();
    this.castTags = [];
    this.lastBar = -1; this.lagFrac = 1;
    this.flashV = 0;
    this.icons = {};
    this.buildPotions();
    this.buildIcons();
    this.v = new THREE.Vector3();
  }

  showStyle(p) {
    const next = p.rage ? '剑魂' : '狂战士';
    const pending = p.pendingStyle;
    document.querySelectorAll('.style-name').forEach(el=>el.textContent=p.styleName);
    $('style-hint').textContent = pending ? '收招后切换' : '切换职业';
    document.querySelector('[data-act="style"] .style-name').textContent = pending ? '收招后切到'+next : p.styleName;
    if (this.style === p.style) return;
    this.style = p.style;
    $('game').dataset.style = this.style;
    $('title-portrait').src = this.portraits[this.style];
    this.setPortraits(this.portraits[this.style]);
    $('style-preview').textContent = p.rage ? '双刀 · 出血 · 吸血' : '光剑 · 连斩 · 剑阵';
    document.querySelector('.pname').textContent = 'Lv.110 ' + p.styleName;
    document.querySelector('.cutin-text b').textContent = p.skills.find(s=>s.awaken).name;
    document.querySelector('.cutin-text small').textContent = p.styleName + ' · 觉醒奥义';
    $('hero-move').classList.remove('show');
    document.querySelectorAll('[data-preview]').forEach(button=>{
      const skill=p.skills.find(s=>s.key===button.dataset.preview);
      button.innerHTML='<kbd>'+skill.key+'</kbd> '+(skill.awaken ? '觉醒' : skill.name);
      button.title=skill.name+' · '+skill.desc;
    });
    $('pause-skills').innerHTML = '<b>X　'+p.basicName+'</b>' +
      p.skills.map(s=>'<span><kbd>'+s.key+'</kbd> '+s.name+'</span>').join('');
    this.buffShown = -1;
    this.buildSkillBar(p);
  }

  heroMove(name) {
    if (G.state !== 'battle') return;
    const el=$('hero-move');
    el.textContent=name;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  buildSkillBar(p) {
    const grid = $('skill-grid');
    grid.innerHTML = '';
    this.slots = {};
    for (const sk of p.skills) {
      const d = document.createElement('div');
      d.className = 'skill';
      const url = skillIcon(sk.icon,92,p.rage);
      this.icons[sk.id] = url;
      d.style.backgroundImage = `url(${url})`;
      d.title = `[${sk.key}] ${sk.name}　MP ${sk.mp}　${sk.awaken ? '觉醒槽蓄满时释放' : '冷却 '+sk.cd+' 秒'}\n${sk.desc}`;
      d.innerHTML = `<span class="key">${sk.key}</span><canvas class="cd" width="46" height="46"></canvas><span class="cdtext"></span>`;
      grid.appendChild(d);
      this.slots[sk.id] = { el: d, cv: d.querySelector('canvas'), txt: d.querySelector('.cdtext'), last: -1 };
    }
  }

  buildPotions() {
    const pots = $('potions');
    pots.innerHTML = '';
    this.pots = {};
    [['hp', '1'], ['mp', '2'], ['crystal', '3']].forEach(([k, key]) => {
      const d = document.createElement('div');
      d.className = 'potion';
      d.style.backgroundImage = `url(${potionIcon(k)})`;
      d.innerHTML = `<span class="key">${key}</span><span class="num">0</span><canvas class="cd" width="46" height="46"></canvas>`;
      d.title = { hp: '生命药剂：恢复 40% HP', mp: '魔力药剂：恢复 40% MP', crystal: '时空结晶：重置所有技能冷却' }[k];
      pots.appendChild(d);
      this.pots[k] = { el: d, num: d.querySelector('.num'), cv: d.querySelector('canvas') };
    });
  }

  buildIcons() {
    document.querySelectorAll('[data-ico]').forEach((el) => {
      const url = menuIcon(el.dataset.ico);
      const target = el.tagName === 'I' ? el : el.querySelector('i');
      if (target) { target.style.background = `url(${url}) center / contain no-repeat`; }
    });
  }

  setPortraits(player, boss) {
    if (player) { $('player-portrait').src = player; document.querySelector('.cutin-portrait').style.backgroundImage = `url(${player})`; }
    if (boss) $('boss-portrait').src = boss;
  }

  reset() {
    this.combo = 0; this.comboT = 0; this.maxCombo = 0;
    this.el.combo.classList.add('hidden');
    this.el.counter.classList.add('hidden');
    $('hero-move').classList.remove('show');
    for (const n of this.nums) this.freeNum(n);
    this.nums.length = 0; this.comboPop=false; this.lanes=new WeakMap();
    for (const tag of this.castTags) tag.hidden = true;
    this.el.chat.innerHTML = '';
    this.comboDone = false;
    this.lastBar = -1;
    this.showBoss(false);
    $('q-main').textContent = '击败领主「牛头械王」'; $('q-main').className = '';
    $('q-combo').textContent = '达成 30 连击（0/30）'; $('q-combo').className = '';
    $('q-turret').textContent = '保护模式中限时清除机兵（0/2）'; $('q-turret').className = ''; this.turrets = 0;
    this.el.banner.classList.remove('show');
    this.el.cutin.classList.remove('show');
    $('hero-move').classList.remove('show');
    this.el.vignette.classList.remove('dark');
    this.el.toast.classList.remove('show');
    this.flashV = this.hurtT = 0;
    clearTimeout(this.cutinTimer); clearTimeout(this.darkTimer);
  }

  showBoss(v) { this.el.bossBar.classList.toggle('hidden', !v); }
  setRoom(name) { const t = document.querySelector('#minimap .mm-title'); if (t) t.textContent = name; }

  // ---------------- 事件 ----------------
  damage(target,value,kind,text,contact) {
    const c=contact || target.center || target;
    const power=contact?.power ?? .35;
    const quick=power<.33, heavy=power>.69;
    const crit=kind==='crit', tick=kind==='bleed' || kind==='burn';
    const label=v=>text || (kind==='heal' || kind==='mana' ? '+' : '')+fmt(v);
    // 同帧多股剑气或密集型小伤害使用同一个数字，保留暴击与出血的区分。
    for (let i=this.nums.length-1;i>=0;i--) {
      const o=this.nums[i];
      if (o.target!==target || o.kind!==kind || text || o.value==null || o.heavy!==heavy) continue;
      if (o.t===0 || (this.nums.length>16 && o.t<.125)) {
        o.value+=value;
        o.el.textContent=label(o.value);
        o.t=Math.min(o.t,.04);
        return;
      }
    }
    const el=this.dmgPool.pop() || document.createElement('div');
    el.className='dmg '+kind+(heavy ? ' heavy' : quick ? ' quick' : '')+(contact?.blood ? ' blood' : '');
    el.textContent=label(value);
    el.style.opacity=0;
    if (!el.parentNode) this.el.dmg.appendChild(el);
    el.style.display='';
    const lane=this.lanes.get(target) || 0;
    if (contact) this.lanes.set(target,(lane+1)%6);
    const side=tick ? -1 : !contact ? 0 : lane%2 ? 1 : -1;
    const top=target.y+target.h;
    this.nums.push({
      el, target, kind, heavy, side, t:0, value:text ? null : value,
      life:tick ? .64 : quick ? .56 : heavy || crit ? .94 : .78,
      wx:c.x, wz:c.z, wy:contact ? Math.min(top+.14,c.y+(target.isBoss ? 1.2 : .66)) : top+.16,
      power, row:tick ? 1 : contact ? Math.floor(lane/2) : 0,
    });
    if (this.nums.length>40) this.freeNum(this.nums.shift());
  }
  freeNum(n) { n.el.style.display = 'none'; this.dmgPool.push(n.el); }

  addCombo() {
    this.combo++; this.comboT = 2.4;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    if (G.stats) G.stats.maxCombo = this.maxCombo;
    const c = this.el.combo;
    c.classList.remove('hidden');
    this.el.comboCount.textContent = this.combo;
    this.el.comboRank.textContent = rankOf(this.combo);
    this.comboPop=true;
    if (this.combo >= 30 && !this.comboDone) { this.comboDone = true; $('q-combo').textContent = '已完成（30/30）'; $('q-combo').className = 'done'; this.chat('guild', '[任务] 连招大师 已完成！'); }
    else if (!this.comboDone) $('q-combo').textContent = `达成 30 连击（${Math.min(30, this.maxCombo)}/30）`;
  }

  // 保护模式限时清怪成功（Boss 调用）
  questShield() {
    this.turrets = (this.turrets || 0) + 1;
    $('q-turret').textContent = this.turrets >= 2 ? '已完成（2/2）' : `保护模式中限时清除机兵（${this.turrets}/2）`;
    if (this.turrets >= 2) $('q-turret').className = 'done';
  }
  questTurret() { this.questShield(); }

  questBoss() { $('q-main').textContent = '已完成：领主已被击败'; $('q-main').className = 'done'; }

  chat(type, text) {
    const d = document.createElement('div');
    d.className = type; d.textContent = text;
    this.el.chat.appendChild(d);
    while (this.el.chat.children.length > 5) this.el.chat.firstChild.remove();
  }

  banner(text, red) {
    const b = this.el.banner;
    b.textContent = text;
    b.classList.toggle('red', !!red);
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  }

  toast(text) {
    const t = this.el.toast;
    t.textContent = text; t.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('show'), 1400);
  }

  flash(v = 0.8) { this.flashV = Math.max(this.flashV, v); }
  hurtFlash() { this.hurtT = 0.3; }
  cutin() {
    if (G.state !== 'battle') return;
    const c = this.el.cutin;
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
    this.el.vignette.classList.add('dark');
    this.cutinTimer = setTimeout(() => { c.classList.remove('show'); }, 900);
    this.darkTimer = setTimeout(() => this.el.vignette.classList.remove('dark'), 2600);
  }
  skillFlash(id) {
    const s = this.slots[id];
    if (!s) return;
    s.el.classList.remove('flash'); void s.el.offsetWidth; s.el.classList.add('flash');
  }

  // ---------------- 每帧 ----------------
  update(dt, camera) {
    const p = G.player, b = G.boss;
    if (p) {
      const hr = p.hp / p.maxHp, mr = p.mp / p.maxMp;
      this.el.hpFill.style.transform = `scaleX(${hr})`;
      this.el.mpFill.style.transform = `scaleX(${mr})`;
      this.el.hpText.textContent = `${fmt(p.hp)} / ${fmt(p.maxHp)}`;
      this.el.mpText.textContent = `${fmt(p.mp)} / ${fmt(p.maxMp)}`;
      this.el.orbHp.style.height = hr * 100 + '%';
      this.el.orbMp.style.height = mr * 100 + '%';
      this.el.orbHpT.textContent = Math.ceil(hr * 100) + '%';
      this.el.orbMpT.textContent = Math.ceil(mr * 100) + '%';
      const dodgeCD = p.cool.dodge || 0;
      const label = dodgeCD ? (Math.ceil(dodgeCD * 10) / 10).toFixed(1) + 's' : '闪避';
      if (this.el.dodgeText.textContent !== label) this.el.dodgeText.textContent = label;
      this.el.dodge.classList.toggle('cooling', dodgeCD > 0);
      this.el.dodgeFill.style.transform = 'scaleX(' + (1 - dodgeCD / DODGE_CD) + ')';
      this.el.counter.classList.toggle('hidden', !p.counter);
      if (p.counter) {
        const left = clamp((p.counter.until - G.time) / COUNTER_TIME, 0, 1);
        this.el.counterFill.style.transform = 'scaleX(' + left + ')';
      }
      // 技能冷却
      for (const sk of p.skills) {
        const s = this.slots[sk.id];
        const cd = p.cool[sk.id] || 0;
        const k = cd > 0 ? cd / sk.cd : 0;
        const key = Math.round(k * 60) + (p.mp < sk.mp ? 1000 : 0);
        if (key !== s.last) {
          s.last = key;
          drawCd(s.cv, k);
          s.txt.textContent = cd > 0.05 ? (cd >= 1 ? Math.ceil(cd) : cd.toFixed(1)) : '';
          s.el.classList.toggle('nomp', p.mp < sk.mp);
        } else if (cd > 0.05 && cd < 1) s.txt.textContent = cd.toFixed(1);
        else if (cd <= 0.05 && s.txt.textContent) s.txt.textContent = '';
      }
      for (const k in this.pots) {
        const pt = this.pots[k];
        pt.num.textContent = p.potions[k];
        drawCd(pt.cv, p.potCool > 0 ? p.potCool / 1.2 : 0);
      }
      // Buff 图标
      const want = p.buffT > 0 ? 1 : 0;
      if (want !== this.buffShown) {
        this.buffShown = want;
        this.el.buffs.innerHTML = want ? `<div class="buff" style="background-image:url(${this.icons.buff})"><i></i></div>` : '';
      }
      if (want) { const i = this.el.buffs.querySelector('i'); if (i) i.textContent = Math.ceil(p.buffT); }
      // 觉醒槽
      if (!this.el.awaken) {
        const grid = document.getElementById('skill-grid');
        const wrap = document.createElement('div'); wrap.id = 'awaken';
        wrap.innerHTML = '<div class="aw-fill"></div><span>觉醒</span>';
        grid.parentElement.insertBefore(wrap, grid);
        this.el.awaken = wrap; this.el.awFill = wrap.firstChild;
      }
      const aw = Math.min(1, (p.awaken || 0) / 100);
      this.el.awFill.style.transform = `scaleX(${aw})`;
      this.el.awaken.classList.toggle('full', aw >= 1);
      this.slots.ultimate.el.classList.toggle('locked', aw < 1);
      this.el.awaken.lastChild.textContent = aw >= 1 ? 'H　觉醒就绪' : '觉醒　'+Math.floor(aw*100)+'%';
      // 低血量
      this.el.vignette.classList.toggle('hurt', (this.hurtT > 0) || (hr < 0.25 && p.alive));
      if (this.hurtT > 0) this.hurtT -= dt;
    }
    // Boss 血条
    if (b) {
      const barHp = b.maxHp / BOSS_BARS;
      const idx = Math.max(0, Math.ceil(b.hp / barHp));
      const frac = idx === 0 ? 0 : (b.hp - (idx - 1) * barHp) / barHp;
      if (idx !== this.lastBar) {
        this.lastBar = idx;
        this.el.bossCur.style.background = gradOf(BAR_COLORS[idx % BAR_COLORS.length]);
        this.el.bossNext.style.background = idx > 1 ? gradOf(BAR_COLORS[(idx - 1) % BAR_COLORS.length]) : '#0b0605';
        this.el.bossLag.style.transition = 'none';
        this.el.bossLag.style.transform = 'scaleX(1)';
        void this.el.bossLag.offsetWidth;
        this.el.bossLag.style.transition = '';
      }
      this.el.bossCur.style.transform = `scaleX(${frac})`;
      this.el.bossLag.style.transform = `scaleX(${frac})`;
      this.el.bossCount.textContent = 'x' + idx;
      const phase = ['降临', '第一阶段', '第二阶段', '狂暴'][b.phase];
      const move = b.action?.label || (b.shielded ? '护盾展开' : b.groggy > 0 ? '破韧' : '');
      $('boss-action').textContent = move ? phase+'　·　'+move : phase;
      const bleed = b.status.bleed;
      $('boss-bleed').textContent = bleed ? '出血 ×'+bleed.stacks : '';
      const br = this.el.brkFill.parentElement;
      if (b.groggy > 0) { br.classList.add('groggy'); this.el.brkFill.style.transform = `scaleX(${Math.min(1, b.groggy / (b.groggyMax || 5))})`; this.el.brkText.textContent = '破韧中'; }
      else { br.classList.remove('groggy'); this.el.brkFill.style.transform = `scaleX(${b.brk / b.maxBreak})`; this.el.brkText.textContent = '破韧'; }
    }
    // 保护模式提示
    const pr = b && b.protect;
    if (!this.el.protect) {
      const d = document.createElement('div'); d.id = 'protect-tip'; d.className = 'hidden';
      document.getElementById('hud').appendChild(d); this.el.protect = d;
    }
    if (pr && pr.active && (pr.stage === 'shield' || pr.stage === 'fail')) {
      this.el.protect.classList.remove('hidden');
      if (pr.stage === 'shield') this.el.banner.classList.remove('show');
      this.el.protect.innerHTML = pr.stage === 'fail'
        ? `<b>护盾未破</b>　援军 ${pr.botsLeft} 台　护盾剩余 <em>${pr.timeLeft.toFixed(1)}s</em>`
        : `<b>保护模式</b>　清除机兵 <em>${pr.total - pr.botsLeft} / ${pr.total}</em>　剩余 <em class="${pr.timeLeft < 6 ? 'warn' : ''}">${Math.max(0, pr.timeLeft).toFixed(1)}s</em>`;
    } else this.el.protect.classList.add('hidden');
    // 同一帧即使命中数十台机兵也只重播一次动画。
    if (this.comboPop) {
      this.comboPop=false;
      const el=this.el.comboCount;
      el.getAnimations().forEach(animation=>animation.cancel());
      el.animate([{transform:'scale(1.31) rotate(-3deg)'},{transform:'scale(.95)',offset:.72},{transform:'scale(1)'}],
        {duration:168,easing:'ease-out'});
    }
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) { this.combo = 0; this.el.combo.classList.add('hidden'); }
    }
    // 只显示正在出招的小怪。按屏幕坐标错开重叠的招式名。
    const W = innerWidth, H = innerHeight;
    let used = 0;
    for (const e of G.enemies) {
      if (!e.cast || e.state === 'recover' || !e.alive) continue;
      this.v.set(e.x,e.y+e.h+.39,e.z).project(camera);
      if (Math.abs(this.v.x)>.94 || Math.abs(this.v.y)>.74 || Math.abs(this.v.z)>1) continue;
      let tag = this.castTags[used];
      if (!tag) {
        tag = document.createElement('div');
        tag.className = 'cast-tag';
        $('hud').appendChild(tag);
        this.castTags.push(tag);
      }
      const x = W*(.5+.5*this.v.x);
      let y = H*(.5-.5*this.v.y);
      const scale = Math.min(W/160,H/90);
      for (let i=0; i<used; i++) {
        const other = this.castTags[i];
        if (Math.abs(x-other.sx)<13*scale && Math.abs(y-other.sy)<3*scale) {
          y = other.sy-3.2*scale;
          i = -1;
        }
      }
      tag.sx = x; tag.sy = y;
      tag.hidden = false;
      if (tag.textContent !== e.cast.label) tag.textContent = e.cast.label;
      tag.style.color = '#' + e.spec.color.toString(16).padStart(6,'0');
      tag.style.transform = 'translate('+x+'px,'+y+'px) translate(-50%,-50%)';
      tag.style.setProperty('--charge', e.state==='wind' ? clamp(1-e.t/e.spec.wind,0,1) : 1);
      used++;
    }
    for (let i=used; i<this.castTags.length; i++) this.castTags[i].hidden = true;
    // 伤害数字
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i];
      n.t += dt;
      if (n.t > n.life) { this.freeNum(n); this.nums.splice(i, 1); continue; }
      this.v.set(n.wx, n.wy, n.wz).project(camera);
      const sx = (this.v.x * 0.5 + 0.5) * W, sy = (-this.v.y * 0.5 + 0.5) * H;
      if (Math.abs(this.v.z)>1 || Math.abs(this.v.x)>1.13) { n.el.style.opacity=0; continue; }
      const k=n.t/n.life, unit=Math.min(W/1600,H/900);
      const launch=1-Math.exp(-n.t*12);
      const rise=n.kind==='player' ? 56*k : 63*launch + 49*k - 22*k*k;
      const x=sx+n.side*unit*(49+52*launch+19*n.row+22*k);
      const y=sy-unit*(n.row*23+rise);
      const yy=y<H*.18 ? H*.18+(H*.18-y)*.23 : y;
      const pop=1+(.23+.47*n.power)*Math.exp(-n.t*15)*Math.cos(n.t*32);
      n.el.style.transform=`translate(${x}px,${yy}px) translate(-50%,-50%) rotate(${n.side*(n.heavy ? 5 : 2)}deg) scale(${pop})`;
      n.el.style.opacity=clamp((1-k)*3.6,0,1);
    }
    // 屏幕闪白
    if (this.flashV > 0) { this.flashV = Math.max(0, this.flashV - dt * 2.5); }
    this.el.flash.style.opacity = this.flashV;
    this.drawMinimap();
  }

  drawMinimap() {
    const cv = this.el.mm, ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    // 雷达上方始终对应镜头前方，半径与实际战场等比。
    const { cx, cz, r } = G.bounds, R = W / 2 - 11;
    const c = Math.cos(G.camYaw), s = Math.sin(G.camYaw);
    const pos = ({ x, z }) => [W/2 + ((x-cx)*s + (z-cz)*c)*R/r, H/2 - ((x-cx)*c - (z-cz)*s)*R/r];
    const dot = (x, y, d, fill, line) => {
      ctx.beginPath(); ctx.arc(x, y, d, 0, 2*Math.PI); ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.stroke();
    };
    dot(W/2, H/2, R, '#101b26', '#ac8550');
    dot(W/2, H/2, R*17.8/r, '#1b3141', '#516473');
    for (const rod of G.room.rods) dot(...pos(rod), 5, '#ffe2a4', '#673e1a');
    for (const e of G.enemies) {
      if (!e.alive || !e.root.visible) continue;
      const [x, y] = pos(e);
      if (e.isBoss) {
        dot(x, y, 13, '#de3825', '#ffb861');
        ctx.beginPath(); ctx.moveTo(x-16,y-17); ctx.lineTo(x,y); ctx.lineTo(x+16,y-17);
        ctx.strokeStyle = '#fff0b0'; ctx.lineWidth = 4; ctx.stroke();
      } else dot(x, y, 6, '#' + e.spec.color.toString(16).padStart(6,'0'), e.state === 'wind' ? '#fff' : '#10141e');
    }
    const [x, y] = pos(G.player);
    ctx.save(); ctx.translate(x, y); ctx.rotate(G.camYaw - G.player.yaw);
    ctx.beginPath(); ctx.moveTo(0,-15); ctx.lineTo(10,10); ctx.lineTo(0,6); ctx.lineTo(-10,10); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#132537'; ctx.lineWidth = 3; ctx.fill(); ctx.stroke(); ctx.restore();
  }
}

function rankOf(c) {
  if (c >= 40) return 'SSS';
  if (c >= 30) return 'SS';
  if (c >= 22) return 'S';
  if (c >= 14) return 'A';
  if (c >= 7) return 'B';
  return 'C';
}
export { rankOf };

function gradOf(c) { return `linear-gradient(180deg, rgba(255,255,255,.45) 0%, ${c} 35%, ${c} 70%, rgba(0,0,0,.45) 100%)`; }

function drawCd(cv, k) {
  const ctx = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  ctx.clearRect(0, 0, w, h);
  if (k <= 0) return;
  ctx.fillStyle = 'rgba(0,0,0,0.68)';
  ctx.beginPath(); ctx.moveTo(w / 2, h / 2);
  ctx.arc(w / 2, h / 2, w, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k, false);
  ctx.closePath(); ctx.fill();
}
