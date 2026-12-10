// Run against a local Chrome with remote debugging enabled (CDP_PORT defaults to 9333).
// node sim/research-pane-browser.mjs [game URL]
import assert from 'node:assert/strict';
import { connect } from '../_cdp.mjs';

const browser = await connect();
const url = process.argv[2] || new URL('../index.html', import.meta.url).href;
let contextId;
try {
  contextId = (await browser.send('Target.createBrowserContext')).result.browserContextId;
  const { targetId } = (await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: contextId })).result;
  const { sessionId } = (await browser.send('Target.attachToTarget', { targetId, flatten: true })).result;
  const evaluate = expression => browser.evaluate(expression, true, sessionId);
  await browser.send('Page.enable', {}, sessionId);
  await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.shellbreakPlatform = { runtime: 'electron', localizationEnabled: true };
      localStorage.setItem('shellbreak.onboarding', '0');
      localStorage.setItem('shellbreak.locale', 'zh-CN');
    `
  }, sessionId);
  const nav = await browser.send('Page.navigate', { url }, sessionId);
  assert.ok(!nav.result?.errorText, nav.result?.errorText);
  const deadline = Date.now() + 15000;
  while (!(await evaluate('!!(window.SB && SB.game && SB.game.run())'))) {
    assert.ok(Date.now() < deadline, 'Game did not boot');
    await new Promise(resolve => setTimeout(resolve, 30));
  }

  const result = await evaluate('(' + function probe() {
    const s = SB.game.run();
    const pane = document.getElementById('pane-tech');
    const selector = key => pane.querySelector(key);
    const jump = era => selector('.erabtn[data-era="' + era + '"] .n').click();
    const selectedEra = () => Number(selector('#eraNav .erabtn.on')?.dataset.era);
    const flavor = () => selector('.tnflavor')?.textContent;

    SB.game.setSpeed(0);
    SB.game.setTab('tech');
    const locked = SB.game.getTab() !== 'tech' && !selector('#techScroll');
    s.era = 7;
    s.lvl.kelp = 5;
    for (const tech of SB.TECHS) {
      if (tech.era < s.era && !tech.challengeOnly) {
        s.techs[tech.id] = true;
        s.techLv[tech.id] = SB.tech.maxLevel(tech);
        s.eureka[tech.id] = true;
      }
      if (tech.era === s.era && !tech.challengeOnly) {
        s.eureka[tech.id] = true;
        s.eurekaMet[tech.id] = true;
      }
    }
    for (const key of Object.keys(s.res)) s.res[key] = key === 'science' ? 0 : 100000;
    SB.ui.render.syncTabLocks();
    document.getElementById('tab-tech').click();
    const scroll = selector('#techScroll');
    const card = selector('[data-tree-node]');
    const meter = selector('[data-live-sci]');
    if (!scroll || !card || !meter) throw new Error('Technology fixture did not construct the long tree and meter');
    const retained = () => scroll === selector('#techScroll') && card.isConnected;
    const located = era => {
      const current = selector('#techScroll');
      const expected = Math.min(SB.tech.eraAnchorX(era), current.scrollWidth - current.clientWidth);
      return Math.abs(current.scrollLeft - expected) < 1;
    };

    jump(1);
    const eraOne = retained() && selectedEra() === 1 && located(1) &&
      flavor() === SB.i18n.t('tech.era.undercurrent.description');
    jump(2);
    const eraTwo = retained() && selectedEra() === 2 && located(2) &&
      flavor() === SB.i18n.t('tech.era.coldfire.description');
    const reachedPosition = scroll.scrollLeft;
    jump(11);
    const future = retained() && selectedEra() === 11 && scroll.scrollLeft === reachedPosition && !flavor();
    jump(2);

    s.res.science = 1;
    SB.ui.render.renderPanes();
    const meterKey = meter.getAttribute('data-live-sci');
    const tech = SB.tech.byId(meterKey.slice(5));
    const expectedWidth = Number((100 / SB.tech.researchCost(s, tech)).toFixed(1));
    const live = retained() && meter.isConnected && Number.parseFloat(meter.style.width) === expectedWidth &&
      selector('[data-live-num="' + meterKey + '"]').textContent === SB.economy.fmtAmt(s.res.science);

    SB.game.setTab('village');
    SB.game.setTab('tech');
    const reopened = retained() && selectedEra() === 2 && located(2);
    const chineseFlavor = flavor();
    const localized = SB.i18n.setLocale('en-US') && selectedEra() === 2 && located(2) &&
      flavor() === SB.i18n.t('tech.era.coldfire.description') && chineseFlavor !== flavor();

    selector('[data-tree-node]').click();
    const detail = !!document.querySelector('#modal.tree-modal:not(.hidden)');
    return { locked, eraOne, eraTwo, future, live, reopened, localized, detail };
  } + ')()');
  assert.deepEqual(result, {
    locked: true, eraOne: true, eraTwo: true, future: true,
    live: true, reopened: true, localized: true, detail: true
  });
  console.log('Technology pane: unlock, retained DOM, era navigation, live values, reopen, locale and details passed.');
} finally {
  if (contextId) await browser.send('Target.disposeBrowserContext', { browserContextId: contextId });
  browser.close();
}
