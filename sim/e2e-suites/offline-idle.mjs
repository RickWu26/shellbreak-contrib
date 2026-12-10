import { isDeepStrictEqual } from 'node:util';
import { mulberry32 } from '../load-sb.mjs';

export function run({ SB, check }) {
  const clone = value => JSON.parse(JSON.stringify(value));
  const start = SB.state.freshRun(false);
  // 单人空仓夹具也能在带跨周目奖励的全量套件中运行。
  start.pop = start.peak = 1;
  for (const key of Object.keys(start.res)) start.res[key] = 0;
  start.perk = SB.state.emptyPerks();
  start.shell = start.iceShell = SB.CFG.ICE_SHELL;
  const happyStep = SB.economy.happyStep;
  const rng = SB.rng;

  function replay(allowSkip, settle, random = mulberry32(20261210)) {
    let steps = 0;
    let rolls = 0;
    SB.economy.happyStep = (s, dt, inputs) => {
      steps++;
      const idle = happyStep(s, dt, inputs);
      // 参考路径执行同一条公式。忽略返回值会让调度器继续重放余下微步。
      return allowSkip && idle;
    };
    SB.rng = () => { rolls++; return random(); };
    try {
      const value = settle();
      return { value, steps, rolls };
    } finally {
      SB.economy.happyStep = happyStep;
      SB.rng = rng;
    }
  }

  function foodChunk(makeFixture, allowSkip) {
    return replay(allowSkip, () => {
      const s = clone(start);
      const t0 = 1200.043;
      const dt = 7.961;
      s.t = t0 + dt;
      s._seasonIdx = SB.economy.seasonIdx(s);
      makeFixture(s);
      const events = [];
      const advanced = SB.offline.integrateFoodPop(s, dt, { t0 }, (msg, at) => events.push([msg, at]));
      return { advanced, s, events };
    }, () => 0);
  }

  const fixtures = [
    ['分数栅格与旧档残余进度', s => { s.happy = -1; s.famine = 48; s._grow = 2; }, 'skip'],
    ['空仓时的藻食生产', s => { s.lvl.kelp = 1; }, 'kelp'],
    ['藻食阈值与生育', s => {
      s.res.kelp = SB.CFG.GROW_KEEP;
      s.lvl.kelp = 40;
      s.lvl.nest = 1;
      s._grow = SB.economy.growthDuration(s) - 0.05;
    }, 'event'],
    ['奢侈品累计台账', s => { s.robotJobs.merchant = 1; }, 'luxury'],
    ['解锁后的幸福度', s => { s.civics.trade = true; }, 'happy'],
    ['饥荒人口与职业回退', s => { s.pop = s.peak = 2; s.famine = 59; s.jobs.miner = 2; }, 'event'],
    ['冰封冷却与冻伤骰', s => { s.pop = s.peak = 2; s.frozen = true; }, 'roll'],
    ['暖石保温耗尽', s => {
      s.frozen = true;
      s.warmOn = true;
      s.res.warmstone = SB.economy.warmRate(s) * 1.3;
    }, 'warmstone'],
    ['水体污染致死骰', s => { s.pop = s.peak = 2; s.challenge = { id: 'waterpollution', tier: 0 }; s.pollution = 6400000; }, 'roll']
  ];
  for (const [name, fixture, signal] of fixtures) {
    const base = foodChunk(fixture, false);
    const fast = foodChunk(fixture, true);
    const { advanced, s, events } = base.value;
    const covered = {
      skip: fast.steps < base.steps, event: events.length > 0, roll: base.rolls > 0 && events.length > 0,
      happy: s.happy !== 0, kelp: s.got.kelp > 0, luxury: s.got.luxury > 0,
      warmstone: s.res.warmstone < SB.economy.warmRate(s) && !s.warmBurning
    }[signal];
    check('空仓离线逐步对拍 · ' + name, covered && fast.rolls === base.rolls &&
      Math.abs(fast.value.advanced - advanced) <= 1e-9 && isDeepStrictEqual(fast.value.s, s) &&
      isDeepStrictEqual(fast.value.events, events),
      `${fast.steps}/${base.steps} 次幸福度结算，${events.length} 条事件，${base.rolls} 次掷骰`);
  }

  function savePartial(s) {
    const tick = SB.economy.tick;
    const now = Date.now;
    const wall = now();
    let ticks = 0;
    SB.economy.tick = (...args) => { ticks++; return tick(...args); };
    Date.now = () => wall + (ticks >= 64 ? 1 : 0);
    try {
      SB.game.drainCatchUp(1);
      SB.state.saveRun(SB.game.snapshot(s));
    } finally {
      SB.economy.tick = tick;
      Date.now = now;
    }
  }

  function catchUp(allowSkip, secs, configure, resume) {
    SB.game.resetRun();
    let s = SB.game.run();
    Object.assign(s, clone(start));
    configure(s);
    SB.game.renderAll();
    return replay(allowSkip, () => {
      const t0 = s.t;
      SB.game.planCatchUp(s, secs, true);
      let checkpoint;
      if (resume) {
        savePartial(s);
        SB.game.boot();
        s = SB.game.run();
        checkpoint = s.offlineCatchup && { t: s.t, left: s.offlineCatchup.left };
        SB.game.planCatchUp(s, 0, true);
      }
      SB.game.drainCatchUp(1000000);
      const saved = SB.state.loadRun();
      return { s, advanced: s.t - t0, saved, active: SB.game.runtimeStatus().catchupActive, checkpoint };
    });
  }

  const noChanges = () => {};
  const base = catchUp(false, 28800, noChanges);
  const fast = catchUp(true, 28800, noChanges);
  const { s, saved, active, advanced } = fast.value;
  check('8 小时单人空仓补算逐字段一致并落盘', advanced === 28800 && !active && saved &&
    saved.offlineCatchup === null && saved.t === s.t && fast.rolls === base.rolls &&
    isDeepStrictEqual(s, base.value.s), `推进 ${advanced} 秒，${fast.rolls} 次换季掷骰`);
  check('8 小时单人空仓省去至少 90% 的食物微步', fast.steps <= base.steps / 10,
    `${fast.steps}/${base.steps} 次`);
  const resumed = catchUp(true, 28800, noChanges, true);
  const { checkpoint } = resumed.value;
  const { _ts: firstStamp, ...finalSave } = clone(saved || {});
  const { _ts: resumedStamp, ...resumedSave } = clone(resumed.value.saved || {});
  const resumeDiff = Object.keys({ ...finalSave, ...resumedSave }).filter(key =>
    !isDeepStrictEqual(finalSave[key], resumedSave[key]));
  check('8 小时单人空仓从落盘断点恢复并收尾', checkpoint && checkpoint.t > 0 &&
    checkpoint.t + checkpoint.left === 28800 && !resumed.value.active && resumed.rolls === fast.rolls &&
    resumedStamp >= firstStamp && resumedSave.offlineCatchup === null && resumeDiff.length === 0,
    checkpoint && `已结算 ${checkpoint.t} 秒，续算 ${checkpoint.left} 秒` +
      (resumeDiff.length ? `，差异字段 ${resumeDiff.join(', ')}` : ''));

  function seasonFixture(s) {
    s.t = s.seasonLengths[0] - 1;
    s._seasonIdx = 0;
    s.civics.explore = true;
    s.lvl.caravanserai = 1;
    s.jobs.coralwright = 1;
  }
  const baseGrant = catchUp(false, 4, seasonFixture);
  const fastGrant = catchUp(true, 4, seasonFixture);
  check('空仓快进保留季节资源发放且只掷一次发放骰', fastGrant.rolls === 1 &&
    fastGrant.rolls === baseGrant.rolls && fastGrant.value.s.got.coral > 4 * SB.UNIT.coral &&
    isDeepStrictEqual(fastGrant.value.s, baseGrant.value.s),
    `累计珊瑚 ${fastGrant.value.s.got.coral.toFixed(3)}，${fastGrant.rolls} 次掷骰`);
}
