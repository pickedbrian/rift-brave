// 伤害、硬直按每个目标结算。镜头、顿帧和声音只取一次挥击中最有分量的命中。
import { G, clamp, addHitstop } from '../game.js';
import { sfx } from './audio.js';
import * as FX from './fx.js';

const levels = {
  echo:     { power: .14, stop: 0 },
  rapid:    { power: .25, stop: .008 },
  normal:   { power: .42, stop: .026 },
  heavy:    { power: .76, stop: .064 },
  slam:     { power: .89, stop: .079 },
  finish:   { power: 1.08, stop: .099 },
  break:    { power: 1.24, stop: .12 },
};
let pending = null;

export function resetImpact() {
  pending = G.impact = null;
}

export function registerImpact(tg, hit, frame, broken) {
  const { att, hb, crit, kx, kz } = hit;
  const enemy = att.team !== 'player', blood = !!hb.blood;
  const type = broken ? 'break' : !tg.hp && tg.isBoss ? 'finish' :
    hb.impact || (hb.light ? 'echo' : hb.heavy ? 'heavy' : 'normal');
  const level = levels[type] || levels.normal;
  const quick = type === 'rapid' || type === 'echo';
  const power = level.power + (crit ? quick ? .045 : .105 : 0);
  const stop = enemy ? 0 : level.stop + (crit && !quick ? .011 : 0);
  const metal = !!tg.metal;
  // 接触点取来刀一侧，限制在受击者的身体和刀弧高度之间。
  const dx = tg.x - frame.ox, dz = tg.z - frame.oz, d = Math.hypot(dx, dz);
  const nx = d > .1 ? dx/d : kx, nz = d > .1 ? dz/d : kz;
  const edge = tg.r * (tg.isBoss ? .99 : .81);
  const h = hb.blade ? frame.oy + hb.blade.y : tg.h * .53 + tg.y;
  const x = tg.x - nx * edge, z = tg.z - nz * edge;
  const y = clamp(h, tg.y + tg.h * (tg.isBoss ? .285 : .22), tg.y + tg.h * .84);
  const angle = hb.blade?.angle ?? (hb.launch ? 1.15 : -.58);
  const side = Math.cos(angle), up = Math.sin(angle);
  const color = broken ? [1.38,.69,.13] : hb.color != null ? FX.rgb(hb.color) : enemy ? [1,.36,.16] : [.24,.78,1];
  hit.contact = { x, y, z, power, angle, blood };
  if (!enemy && hb.blade) tg.armor?.cut(hit.contact);
  const pull = hb.knock < 0 ? -1 : 1;
  tg.flinch(kx*pull, kz*pull, side, up, power, blood ? 0xff6249 : enemy ? 0xffb071 : 0xaeeaff);
  if (!hb.noSpark) FX.hitSpark(x,y,z,kx,kz,{ crit, power, color, enemy, metal, blood, angle });
  if (enemy && hb.light) return;
  if (broken) {
    FX.burstRing(x,y,z,{r0:.12,r1:2.83,color:0xffb748,dur:.28});
    FX.shockwave(tg.x,tg.z,{r0:1.4,r1:5.3,color:0xfcb149,dur:.42,alpha:.68});
  }

  // 贯穿剑气、突进和多股剑气共用一次反馈，破韧可以覆盖它。
  const group = hb.impactGroup || hb;
  if (group.kickedAt != null && group.kickedAt !== G.time && !broken && !(tg.isBoss && !tg.hp)) return;
  group.kickedAt = G.time;
  const score = power + (tg.isBoss ? .075 : 0) - Math.min(.06, d*.005);
  if (!pending || pending.score < score) {
    pending = { x, y, z, kx, kz, side, up, power, type, blood, enemy, metal, crit, stop, score, quick,
      melee: !enemy && hb.blade && !hb.fixed && !hb.impactGroup };
  }
}

// 每帧战斗逻辑结束后调用。震动、火花和受击回弹在顿帧期间仍然可见。
export function updateImpact(dt) {
  if (G.impact && (G.impact.age += dt) > .32) G.impact = null;
  if (!pending) return;
  const hit = pending;
  pending = null;
  const { power, quick, stop, metal, enemy, blood, crit } = hit;
  if (!enemy) {
    addHitstop(stop);
    if (hit.melee && G.player.trail.active && !quick) G.player.brace(hit);
    sfx(metal ? 'hitMetal' : 'hit', .42 + .68*power);
    if (blood) sfx('blood', quick ? .31 : .43 + power*.39);
    if (crit && !quick) sfx('crit', .45);
    if (power > .69 && hit.type !== 'break') sfx(metal ? 'armorImpact' : 'bodyImpact', power);
  }
  // 不让后续的轻微擦伤抢走重斩尚未结束的反冲。
  if (!G.impact || G.impact.power * Math.exp(-G.impact.age*14) <= power) {
    hit.age = 0;
    G.impact = hit;
  }
}
