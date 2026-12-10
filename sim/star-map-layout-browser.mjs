// Checks the frame viewport and both map views in Chrome. Set CDP_PORT to the local debugging port.
import assert from 'node:assert/strict';
import { connect } from '../_cdp.mjs';

const browser = await connect();
let targetId;
try {
  targetId = (await browser.send('Target.createTarget', { url: 'about:blank' })).result.targetId;
  const { sessionId } = (await browser.send('Target.attachToTarget', { targetId, flatten: true })).result;
  const send = (method, params) => browser.send(method, params, sessionId);
  const evaluate = expression => browser.evaluate(expression, true, sessionId);
  const url = process.argv[2] || new URL('../src/ui/star-map-frame.html', import.meta.url).href;
  await send('Page.navigate', { url });
  const deadline = Date.now() + 10000;
  while (!await evaluate("typeof window._smGetView === 'function'")) {
    assert.ok(Date.now() < deadline, 'Star map did not initialize');
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  await evaluate("window.postMessage({type:'sb-spacecraft', era:10}, '*')");
  for (const width of [346, 925, 1040, 1204, 1884]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const [phase, button] of [['phase1', 'saturn'], ['phase2', 'overview']]) {
      await evaluate("document.getElementById('sm-crumb-" + button + "').click()");
      assert.equal(await evaluate('window._smGetView()'), phase);
      const gaps = await evaluate(`(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const root = box('#star-map-mock');
        const map = box('#sm-${phase} .sm-map'), detail = box('#sm-${phase} .sm-detail');
        return [root.left, document.documentElement.clientWidth - root.right,
          map.left - detail.left, map.right - detail.right];
      })()`);
      assert.ok(gaps.every(gap => Math.abs(gap) <= 1), width + 'px ' + phase + ': ' + gaps);
    }
  }
  console.log('Both star-map views align with the viewport and details at all five widths.');
} finally {
  if (targetId) await browser.send('Target.closeTarget', { targetId });
  browser.close();
}
