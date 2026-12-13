// 同一快捷键共享冷却、消耗和觉醒条件。两套招式分别驱动角色动作与伤害判定。
import * as Sword from './sword-art.js';
import * as Rage from './rage-art.js';
import { enchant } from './hero-art.js';

const slots = [
  ['Q','upper',1500,2.5], ['W','triple',3000,6], ['E','quake',4000,8],
  ['R','thrust',2500,5], ['T','slam',4500,9], ['Y','buff',3000,30],
  ['A','crescent',2000,4], ['S','spin',6000,12], ['D','thunder',7000,14],
  ['F','flame',8000,18], ['G','phantom',10000,24], ['H','ultimate',20000,1],
];

function skillList(book) {
  return slots.map(([key,id,mp,cd])=>{
    const [name,icon,run,desc] = book[key];
    return {key,code:'Key'+key,id,mp,cd,name,icon,run,desc,
      ground:key!=='A' && key!=='Q',awaken:key==='H',aimRange:key==='A' ? 14 : 8};
  });
}

export const SKILLS = skillList({
  Q:['上挑','upper',Sword.upper,'低身上撩，挑起身前的敌人'],
  W:['三段斩','triple',Sword.rush,'三次前冲，可用方向键修正走向'],
  E:['拔刀斩','draw',Sword.draw,'短暂收刀后横扫四周'],
  R:['破军升龙击','thrust',Sword.charge,'霸体冲撞，接近后挑飞'],
  T:['猛龙断空斩','dragon',p=>Sword.rush(p,true),'穿过目标，往返四次'],
  Y:['破极兵刃','buff',enchant,'18 秒内攻击伤害提升 35%'],
  A:['剑气斩','crescent',Sword.crescent,'斜向剑气贯穿前方敌人'],
  S:['破空拔刀斩','spin',p=>Sword.draw(p,true),'扩大斩击范围，正反两次拔刀'],
  D:['流心·跃','slam',Sword.leap,'跳进斩击，落地震飞周围目标'],
  F:['瞬斩','thunder',Sword.flash,'穿身回斩，沿突进路线延迟命中'],
  G:['幻影剑舞','phantom',Sword.dance,'十二连斩，收尾释放三道剑气'],
  H:['极·鬼剑术（暴风式）','ultimate',Sword.storm,'二十四柄剑影交错穿刺，最后在阵心爆发'],
});

export const RAGE_SKILLS = skillList({
  Q:['十字斩','cross',Rage.cross,'双刃交错，两次斩击叠加出血'],
  W:['崩山击','slam',Rage.smash,'跳起双刀劈落，震飞敌人'],
  E:['怒气爆发','quake',Rage.fury,'脚下连续喷发四轮血柱'],
  R:['嗜魂之手','drain',Rage.siphon,'近身吸血再轰飞，最多回复 8% 生命'],
  T:['血气之刃','thrust',Rage.bloodBlade,'前刺后引爆命中点的血气'],
  Y:['暴走','buff',enchant,'18 秒内攻击伤害提升 35%'],
  A:['血气斩','crescent',Rage.bloodWave,'挥出可贯穿敌人的血弧'],
  S:['嗜魂封魔斩','spin',Rage.vortex,'吸附前方小怪，以血刃上斩收尾'],
  D:['血气爆发','eruption',Rage.eruption,'前方血池六次喷涌后集中炸开'],
  F:['崩山裂地斩','rift',p=>Rage.smash(p,true),'跃起重砸，向前撕开三道血泉'],
  G:['浴血之怒','blood',Rage.bloodRage,'消耗 6% 生命，吸血后大范围爆发'],
  H:['魔狱血刹','hell',Rage.hellBlade,'吸取血气凝成巨刃，劈开地面引发连续血泉'],
});
