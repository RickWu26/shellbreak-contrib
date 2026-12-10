import { isDeepStrictEqual } from 'node:util';

export function run({ SB, check }) {
  const P = SB.economyInternals;
  const t0 = 1200.043;
  const dt = 7.961;

  function replay(initial, reuse, chooseRoll) {
    const s = JSON.parse(JSON.stringify(initial));
    const rng = SB.rng;
    const foodRate = P.foodRate;
    const happyStep = SB.economy.happyStep;
    const now = Date.now;
    const rolls = [];
    const sharedHappy = new Set();
    let foodReads = 0;
    let happyReads = 0;
    let wallReads = 0;
    P.foodRate = (...args) => { foodReads++; return foodRate(...args); };
    SB.economy.happyStep = (s, dt, inputs) => {
      if (inputs) sharedHappy.add(inputs);
      else happyReads++;
      return happyStep(s, dt, inputs);
    };
    SB.rng = () => {
      const result = chooseRoll(rolls.length);
      rolls.push([result, s.pop, s.coldTicks, s.famine, s.pollutionDeaths]);
      return result;
    };
    if (s.eventAllUntil) Date.now = () => wallReads++ < 10 ? 1000 : 2000;
    try {
      // 回调调用者每步读取实时输入。这里的回调只采样事件，用作无复用参考。
      const events = [];
      const emit = reuse ? null : (msg, at) => events.push({ msg, at });
      const advanced = SB.offline.integrateFoodPop(s, dt, { t0 }, emit);
      return { s, advanced, rolls, events, foodReads, happyReads: happyReads + sharedHappy.size, wallReads };
    } finally {
      P.foodRate = foodRate;
      SB.economy.happyStep = happyStep;
      SB.rng = rng;
      Date.now = now;
    }
  }

  function compare(name, configure, validate, chooseRoll = () => 0.999999) {
    const initial = SB.state.freshRun(false);
    initial.t = t0 + dt;
    initial._seasonIdx = SB.economy.seasonIdx(initial);
    initial.pop = initial.peak = 3;
    initial.civics.trade = true;
    initial.jobs.gather = 1;
    initial.jobs.merchant = 2;
    initial.lvl.nest = 2;
    configure(initial);
    const base = replay(initial, false, chooseRoll);
    const fast = replay(initial, true, chooseRoll);
    check('区间输入逐步对拍 · ' + name, validate(base, fast) &&
      fast.advanced === base.advanced && fast.wallReads === base.wallReads &&
      isDeepStrictEqual(fast.rolls, base.rolls) && isDeepStrictEqual(fast.s, base.s),
      `藻食取值 ${fast.foodReads}/${base.foodReads}，幸福输入 ${fast.happyReads}/${base.happyReads}，` +
      `${base.events.length} 条人口事件，${base.rolls.length} 次掷骰`);
  }

  function pollution(s) { s.challenge = { id: 'waterpollution', tier: 0 }; }

  compare('幸福度跨档与机器人产出', s => {
    pollution(s);
    s.happy = 0.999999;
    s.robotJobs.gather = 2;
    s.robotJobs.merchant = 2;
    s.lvl.robotbay = 1;
    s.res.kelp = 140;
  }, (base, fast) => base.s.happy > 1 && base.s.got.luxury > 0 && fast.foodReads < base.foodReads &&
    fast.happyReads === 1 && base.happyReads > fast.happyReads);

  compare('仓储上限与暖期分段', s => {
    s.lvl.kelp = 80;
    s.res.kelp = SB.economy.capOf(s, 'kelp') - 0.01;
  }, (base, fast) => base.s.got.kelp > 0 && fast.foodReads < base.foodReads);

  compare('暖石不足与冻伤', s => {
    s.frozen = true;
    s.warmOn = true;
    s.res.warmstone = SB.economy.warmRate(s) * 2.2;
    s.lvl.kelp = 8;
  }, (base, fast) => base.s.frostDeaths === 1 && !base.s.warmBurning &&
    base.rolls[0][2] > 0.1 && fast.foodReads < base.foodReads, i => i === 0 ? 0 : 0.999999);

  compare('饥荒减员与商人回退', s => {
    s.jobs.gather = 0;
    s.jobs.merchant = s.pop;
    s.res.kelp = 0;
    s.famine = 59;
  }, (base, fast) => base.s.famineDeaths > 0 && base.s.jobs.merchant < 3 && fast.foodReads < base.foodReads);

  compare('同一步生育和污染减员', s => {
    pollution(s);
    s.pollution = 6400000;
    s.res.kelp = 140;
    s._grow = SB.economy.growthDuration(s) - 0.05;
  }, (base, fast) => base.events.length === 2 && base.s.pop === 3 && base.s.pollutionDeaths === 1 &&
    fast.foodReads < base.foodReads && fast.happyReads === 2, i => i === 0 ? 0 : 0.999999);

  compare('墙钟产出增益在区间内失效', s => {
    pollution(s);
    s.eventAllUntil = 1500;
  }, (base, fast) => base.wallReads > 10 && fast.foodReads === base.foodReads);
}
