// Run against a local Chrome with remote debugging enabled (CDP_PORT defaults to 9333):
// node sim/resource-grid-browser.mjs [game URL]. All saves stay in a disposable browser context.
import assert from 'node:assert/strict';
import { connect } from '../_cdp.mjs';

const browser = await connect();
let contextId;
try {
  contextId = (await browser.send('Target.createBrowserContext')).result.browserContextId;
  const { targetId } = (await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: contextId })).result;
  const { sessionId } = (await browser.send('Target.attachToTarget', { targetId, flatten: true })).result;
  const evaluate = expr => browser.evaluate(expr, true, sessionId);
  await browser.send('Page.enable', {}, sessionId);
  await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "localStorage.setItem('shellbreak.onboarding', '0');"
  }, sessionId);
  const url = process.argv[2] || new URL('../index.html', import.meta.url).href;
  const nav = await browser.send('Page.navigate', { url }, sessionId);
  assert.ok(!nav.result?.errorText, nav.result?.errorText);
  const deadline = Date.now() + 15000;
  while (!(await evaluate("!!document.querySelector('#res [data-res-detail]')"))) {
    assert.ok(Date.now() < deadline, 'Resource inventory did not open');
    await new Promise(resolve => setTimeout(resolve, 30));
  }

  const result = await evaluate('(' + function probe() {
    const s = SB.game.run(), refresh = SB.ui.render.renderTick;
    const grid = document.getElementById('res'), craft = document.getElementById('res-craft');
    const cell = key => grid.querySelector('[data-res-detail="' + key + '"]');
    s.civics.trade = true;
    s.civics.theology = true;
    s.gov = 'classical_republic';
    s.jobs.merchant = 1;
    s.lvl.workshop = 1;
    refresh();
    const kelp = cell('kelp'), amount = kelp.querySelector('b').firstChild;
    const luxury = cell('luxury').querySelector('.lux-out');
    const initial = [...grid.children, ...craft.children];
    const changes = new MutationObserver(() => {});
    for (const root of [grid, craft]) changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    for (let i = 0; i < 10; i++) refresh();
    const steadyWrites = changes.takeRecords().length;
    changes.disconnect();
    s.res.kelp = SB.economy.capOf(s, 'kelp');
    s.jobs.merchant += 1;
    s.religionName = 'Sea & Sky';
    refresh();
    const readings = kelp.querySelector('.cap.full') && amount.data === SB.economy.fmtAmt(s.res.kelp)
      && luxury.textContent === SB.economy.happyLedger(s).out.toFixed(2)
      && cell('faith').querySelector('.res-name').textContent === 'Sea & Sky';
    const retained = initial.every(node => node.isConnected);
    s.civics.trade = false;
    refresh();
    return { steadyWrites, retained, readings: !!readings, relocked: !cell('luxury'), keptKelp: kelp === cell('kelp') };
  } + ')()');
  assert.deepEqual(result, { steadyWrites: 0, retained: true, readings: true, relocked: true, keptKelp: true });

  const pos = await evaluate(`(() => {
    const icon = document.querySelector('#res [data-res-detail="kelp"] img');
    icon.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = icon.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...pos, button: 'left', clickCount: 1 }, sessionId);
  await evaluate('SB.game.run().res.kelp -= 1; SB.ui.render.renderTick()');
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...pos, button: 'left', clickCount: 1 }, sessionId);
  assert.ok(await evaluate("!!document.querySelector('#modal:not(.hidden) .res-detail')"), 'Click interrupted by resource update');
  console.log('Resource grid: stable DOM, live values, unlocks and pointer interaction passed.');
} finally {
  if (contextId) await browser.send('Target.disposeBrowserContext', { browserContextId: contextId });
  browser.close();
}
