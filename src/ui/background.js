/* 天壳 / SHELLBREAK — 纪元氛围背景
 * 只读 SB.game.run()，不改游戏状态，不参与 pane 重绘。
 * 每个纪元四帧同场景序列，定时交叉淡入，形成更明显的环境活动。
 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  var sceneA = null, sceneB = null;
  var currentEra = 0, frameIndex = 0, timer = 0, preloadTimer = 0, active = null;
  var idle = false;
  var INTERVAL = 5200;
  var frames = {};

  for (var i = 1; i <= 8; i++) {
    frames[i] = [
      'assets/backgrounds/sequence/era-' + i + '/frame-01.webp',
      'assets/backgrounds/sequence/era-' + i + '/frame-02.webp',
      'assets/backgrounds/sequence/era-' + i + '/frame-03.webp',
      'assets/backgrounds/sequence/era-' + i + '/frame-04.webp'
    ];
  }

  function reduced() {
    var q = (root.location && root.location.search) || '';
    if (/[?&]fx=off(?:&|$)/.test(q)) return true;
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function preload(list) {
    if (!root.Image) return;
    for (var i = 0; i < list.length; i++) {
      var im = new root.Image();
      im.src = list[i];
    }
  }

  function setScene(url, immediate) {
    if (!sceneA || !sceneB) return;
    var next = active === sceneA ? sceneB : sceneA;
    next.style.backgroundImage = 'url("' + url + '")';
    if (immediate || !active) {
      sceneA.classList.remove('is-visible');
      sceneB.classList.remove('is-visible');
      next.classList.add('is-visible');
    } else {
      next.classList.add('is-visible');
      active.classList.remove('is-visible');
    }
    active = next;
  }

  function stopTimer() {
    if (timer) {
      root.clearInterval(timer);
      timer = 0;
    }
    if (preloadTimer) {
      root.clearTimeout(preloadTimer);
      preloadTimer = 0;
    }
  }

  function scheduleNextPreload() {
    if (!root.Image || reduced() || document.hidden || !root.setTimeout) return;
    var list = frames[currentEra];
    if (!list || list.length < 2) return;
    if (preloadTimer) root.clearTimeout(preloadTimer);
    preloadTimer = root.setTimeout(function () {
      preloadTimer = 0;
      var current = frames[currentEra];
      if (current && current.length > 1) preload([current[(frameIndex + 1) % current.length]]);
    }, Math.max(0, INTERVAL - 1000));
  }

  function startTimer() {
    stopTimer();
    if (idle || reduced() || document.hidden) return;
    scheduleNextPreload();
    timer = root.setInterval(function () {
      if (!frames[currentEra] || frames[currentEra].length < 2) return;
      frameIndex = (frameIndex + 1) % frames[currentEra].length;
      setScene(frames[currentEra][frameIndex], false);
      scheduleNextPreload();
    }, INTERVAL);
  }

  function applyEra(era) {
    era = Math.max(1, Math.min(8, +era || 1));
    /* ERA6–8 都有专属四帧序列；保留缺失资源时回退到破壳纪的保护逻辑。 */
    currentEra = frames[era] ? era : 5;
    frameIndex = 0;
    var list = frames[currentEra];
    document.body.setAttribute('data-bg-era', String(era));
    setScene(list[0], !active);
    startTimer();
  }

  function sync() {
    if (!sceneA || !sceneB || !SB.game || !SB.game.run) return;
    var s = SB.game.run();
    var era = Math.max(1, Math.min(8, +(s && s.era) || 1));
    var sceneEra = frames[era] ? era : 5;
    if (sceneEra !== currentEra) applyEra(era);
  }

  function boot() {
    sceneA = document.querySelector('#atmosphere .scene-a');
    sceneB = document.querySelector('#atmosphere .scene-b');
    if (!sceneA || !sceneB) return;
    applyEra((SB.game.run() || {}).era || 1);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) sync();
      startTimer();
    });
  }

  function setIdle(on) {
    if (idle === on) return;
    idle = on;
    if (sceneA && sceneB) startTimer();
  }

  SB.ui = SB.ui || {};
  SB.ui.background = { boot: boot, sync: sync, applyEra: applyEra, setIdle: setIdle };
})(typeof window !== 'undefined' ? window : globalThis);
