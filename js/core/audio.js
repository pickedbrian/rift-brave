// WebAudio 合成音效 + 程序化背景音乐
let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
let musicOn = true, musicTimer = null, nextNoteTime = 0, step = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.7;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 6;
  master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0.32; musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function noise(t, dur, { type = 'bandpass', f0 = 2000, f1 = 600, q = 1, vol = 0.5, attack = 0.005, bus = sfxBus } = {}) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const filt = ctx.createBiquadFilter(); filt.type = type; filt.Q.value = q;
  filt.frequency.setValueAtTime(f0, t); filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filt); filt.connect(g); g.connect(bus);
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
}

function tone(t, dur, { type = 'sine', f0 = 440, f1 = f0, vol = 0.4, attack = 0.005, bus = sfxBus, detune = 0 } = {}) {
  const o = ctx.createOscillator(); o.type = type; o.detune.value = detune;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus);
  o.start(t); o.stop(t + dur + 0.05);
}

const lastPlay = {};
export function sfx(name, vol = 1) {
  if (!ctx) return;
  const now = ctx.currentTime;
  // 同名音效限频，避免多段命中叠爆
  if (lastPlay[name] && now - lastPlay[name] < 0.03) return;
  lastPlay[name] = now;
  const t = now + 0.005;
  switch (name) {
    case 'swing': noise(t, 0.16, { f0: 900, f1: 3800, q: 2, vol: 0.35 * vol }); break;
    case 'swingHeavy': noise(t, 0.28, { f0: 500, f1: 2600, q: 1.5, vol: 0.5 * vol }); tone(t, 0.25, { type: 'sine', f0: 220, f1: 90, vol: 0.2 * vol }); break;
    case 'hit':
      noise(t, 0.09, { type: 'lowpass', f0: 4000, f1: 800, vol: 0.5 * vol });
      tone(t, 0.12, { type: 'triangle', f0: 180, f1: 60, vol: 0.45 * vol });
      tone(t, 0.05, { type: 'square', f0: 1400, f1: 700, vol: 0.06 * vol });
      break;
    case 'hitMetal':
      noise(t, 0.12, { type: 'highpass', f0: 3000, f1: 1800, vol: 0.3 * vol });
      tone(t, 0.18, { type: 'square', f0: 1200 + Math.random() * 400, f1: 900, vol: 0.06 * vol });
      tone(t, 0.14, { type: 'triangle', f0: 160, f1: 55, vol: 0.45 * vol });
      break;
    case 'armorImpact':
    case 'bodyImpact': {
      const metal = name === 'armorImpact';
      const pitch = .92 + Math.random()*.16;
      noise(t,.074,{type:'bandpass',f0:metal ? 4300 : 1700,f1:390,q:.74,vol:.55*vol,attack:.001});
      tone(t,.16,{type:'triangle',f0:218*pitch,f1:63,vol:.33*vol,attack:.002});
      tone(t+.021,.31,{f0:86*pitch,f1:39,vol:.58*vol,attack:.012});
      if (metal) {
        for (const f of [694,1610,2550]) tone(t+.013,.28,{f0:f*pitch,f1:f*pitch*.93,vol:.051*vol,attack:.002});
        noise(t+.063,.19,{type:'highpass',f0:5100,f1:2300,vol:.12*vol});
      } else noise(t+.034,.21,{type:'lowpass',f0:770,f1:100,q:.9,vol:.67*vol});
      break;
    }
    case 'crit':
      tone(t, 0.3, { type: 'sawtooth', f0: 900, f1: 2400, vol: 0.08 * vol });
      noise(t, 0.2, { type: 'lowpass', f0: 6000, f1: 500, vol: 0.5 * vol });
      break;
    case 'boom':
      noise(t, 0.9, { type: 'lowpass', f0: 1800, f1: 60, vol: 0.9 * vol, attack: 0.01 });
      tone(t, 0.7, { type: 'sine', f0: 120, f1: 30, vol: 0.8 * vol });
      break;
    case 'bigBoom':
      noise(t, 1.6, { type: 'lowpass', f0: 3000, f1: 40, vol: 1 * vol, attack: 0.01 });
      tone(t, 1.4, { type: 'sine', f0: 90, f1: 22, vol: 1 * vol });
      tone(t, 0.6, { type: 'sawtooth', f0: 200, f1: 40, vol: 0.2 * vol });
      break;
    case 'stomp':
      tone(t, 0.5, { type: 'sine', f0: 80, f1: 25, vol: 1 * vol });
      noise(t, 0.6, { type: 'lowpass', f0: 900, f1: 80, vol: 0.7 * vol });
      break;
    case 'gun': noise(t, 0.06, { type: 'bandpass', f0: 2500, f1: 900, q: 0.8, vol: 0.35 * vol }); tone(t, 0.05, { type: 'square', f0: 300, f1: 90, vol: 0.12 * vol }); break;
    case 'laserCharge': tone(t, 0.9, { type: 'sawtooth', f0: 200, f1: 1600, vol: 0.06 * vol, attack: 0.3 }); break;
    case 'laser':
      tone(t, 0.5, { type: 'sawtooth', f0: 1400, f1: 300, vol: 0.12 * vol });
      noise(t, 0.5, { type: 'bandpass', f0: 3000, f1: 1500, q: 2, vol: 0.3 * vol });
      break;
    case 'missile': noise(t, 0.6, { type: 'bandpass', f0: 600, f1: 2500, q: 1.5, vol: 0.25 * vol, attack: 0.1 }); break;
    case 'jump': noise(t, 0.12, { f0: 400, f1: 1200, vol: 0.2 * vol }); break;
    case 'land': tone(t, 0.1, { type: 'sine', f0: 120, f1: 50, vol: 0.3 * vol }); break;
    case 'dash': noise(t, 0.2, { f0: 600, f1: 3000, q: 1, vol: 0.3 * vol }); break;
    case 'perfectDodge':
      noise(t,.14,{type:'bandpass',f0:5500,f1:740,q:1.1,vol:.4*vol,attack:.002});
      tone(t,.27,{f0:988,f1:984,vol:.12*vol,attack:.003});
      tone(t+.048,.38,{f0:1480,f1:1476,vol:.09*vol,attack:.004});
      tone(t+.052,.22,{f0:2960,f1:2952,vol:.035*vol,attack:.003});
      break;
    case 'cast':
      for (let i = 0; i < 4; i++) tone(t + i * 0.04, 0.3, { type: 'sine', f0: 700 + i * 260, f1: 1400 + i * 300, vol: 0.06 * vol });
      noise(t, 0.3, { type: 'highpass', f0: 4000, f1: 8000, vol: 0.12 * vol });
      break;
    case 'thunder':
      noise(t, 0.7, { type: 'lowpass', f0: 8000, f1: 200, vol: 0.8 * vol, attack: 0.002 });
      tone(t, 0.3, { type: 'square', f0: 90, f1: 40, vol: 0.2 * vol });
      break;
    case 'fire': noise(t, 0.6, { type: 'bandpass', f0: 500, f1: 1800, q: 0.6, vol: 0.5 * vol, attack: 0.05 }); break;
    case 'blood':
      noise(t,.19,{f0:1700,f1:130,q:.65,vol:.56*vol});
      for (let i=0;i<5;i++) tone(t+.014*i,.065,{f0:260+Math.random()*360,f1:76,vol:.095*vol});
      tone(t,.21,{f0:103,f1:38,vol:.3*vol});
      break;
    case 'unsheathe':
      noise(t, .32, { type:'highpass', f0:2900, f1:7400, vol:.33*vol });
      for (const f of [880,1320,1890]) tone(t, .67, { type:'sine', f0:f, f1:f*1.29, vol:.07*vol });
      break;
    case 'hiss':
      noise(t, .43, { type:'highpass', f0:2200, f1:6100, vol:.32*vol, attack:.07 });
      tone(t, .34, { type:'triangle', f0:740, f1:310, vol:.15*vol });
      break;
    case 'roar':
      tone(t, 1.3, { type: 'sawtooth', f0: 110, f1: 55, vol: 0.4 * vol, attack: 0.08 });
      tone(t, 1.3, { type: 'sawtooth', f0: 113, f1: 52, vol: 0.3 * vol, attack: 0.08, detune: 30 });
      noise(t, 1.3, { type: 'lowpass', f0: 1200, f1: 200, vol: 0.5 * vol, attack: 0.08 });
      break;
    case 'steam': noise(t, 0.8, { type: 'highpass', f0: 3000, f1: 5000, vol: 0.18 * vol, attack: 0.05 }); break;
    case 'potion': tone(t, 0.25, { type: 'sine', f0: 500, f1: 1200, vol: 0.2 * vol }); tone(t + 0.08, 0.25, { type: 'sine', f0: 800, f1: 1600, vol: 0.15 * vol }); break;
    case 'hurt': tone(t, 0.18, { type: 'square', f0: 260, f1: 120, vol: 0.12 * vol }); noise(t, 0.15, { type: 'lowpass', f0: 2000, f1: 300, vol: 0.4 * vol }); break;
    case 'ui': tone(t, 0.08, { type: 'triangle', f0: 900, f1: 1300, vol: 0.15 * vol }); break;
    case 'break':
      for (let i = 0; i < 6; i++) tone(t + i * 0.03, 0.35, { type: 'square', f0: 2000 - i * 200, f1: 400, vol: 0.05 * vol });
      noise(t, 0.6, { type: 'highpass', f0: 2000, f1: 6000, vol: 0.4 * vol });
      break;
    case 'victory': {
      const notes = [523, 659, 784, 1047, 784, 1047];
      notes.forEach((f, i) => tone(t + i * 0.12, 0.5, { type: 'triangle', f0: f, vol: 0.18 * vol }));
      break;
    }
  }
}

// ---------- 背景音乐：工业风战斗循环 ----------
const BPM = 150;
const bassLine = [40, 40, 52, 40, 43, 40, 50, 47, 40, 40, 52, 40, 38, 38, 47, 45];
const leadLine = [64, 0, 67, 69, 0, 67, 64, 0, 62, 0, 64, 0, 67, 71, 69, 67, 64, 0, 67, 69, 0, 72, 71, 0, 69, 0, 67, 0, 64, 62, 64, 0];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function scheduleStep(t, s) {
  const bar = Math.floor(s / 16) % 4;
  const i = s % 16;
  // 鼓
  if (i % 4 === 0) tone(t, 0.25, { type: 'sine', f0: 140, f1: 38, vol: 0.9, bus: musicBus });
  if (i === 4 || i === 12) noise(t, 0.18, { type: 'bandpass', f0: 1800, f1: 900, q: 0.7, vol: 0.55, bus: musicBus });
  if (i % 2 === 1) noise(t, 0.04, { type: 'highpass', f0: 8000, f1: 9000, vol: 0.18, bus: musicBus });
  if (bar === 3 && i >= 12) noise(t, 0.1, { type: 'bandpass', f0: 1200 + i * 100, f1: 600, vol: 0.4, bus: musicBus });
  // 低音
  const b = bassLine[i] - (bar === 2 ? 2 : 0);
  tone(t, 0.18, { type: 'sawtooth', f0: mtof(b), vol: 0.22, bus: musicBus });
  tone(t, 0.18, { type: 'square', f0: mtof(b - 12), vol: 0.12, bus: musicBus });
  // 主旋律（后半段出现）
  if (bar >= 2 || musicIntensity > 0) {
    const n = leadLine[(s % 32)];
    if (n) {
      tone(t, 0.22, { type: 'square', f0: mtof(n), vol: 0.06, bus: musicBus });
      tone(t, 0.22, { type: 'sawtooth', f0: mtof(n + 12), vol: 0.03, bus: musicBus, detune: 8 });
    }
  }
}

let musicIntensity = 0;
export function setMusicIntensity(v) { musicIntensity = v; }

export function startMusic() {
  if (!ctx || musicTimer) return;
  nextNoteTime = ctx.currentTime + 0.1; step = 0;
  musicTimer = setInterval(() => {
    if (!musicOn) return;
    const stepDur = 60 / BPM / 4;
    while (nextNoteTime < ctx.currentTime + 0.15) {
      scheduleStep(nextNoteTime, step++);
      nextNoteTime += stepDur;
    }
  }, 40);
}
export function stopMusic() { clearInterval(musicTimer); musicTimer = null; }
export function toggleMusic() {
  musicOn = !musicOn;
  if (ctx) { musicBus.gain.setTargetAtTime(musicOn ? 0.32 : 0, ctx.currentTime, 0.05); nextNoteTime = ctx.currentTime + 0.05; }
  return musicOn;
}
export function isMusicOn() { return musicOn; }
