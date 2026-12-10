/* 星图面板：动画星图在 iframe 中；选择天体后，父页面在 iframe 下方渲染该星球的建筑，
 * 建造 / 升级 / 启停直接复用巢穴建筑列表的 data-build 与 data-*-inc/dec 委托动作。 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  SB.ui = SB.ui || {};
  var parts = SB.ui.renderParts || (SB.ui.renderParts = {});
  var selectedBody = 'europa';
  var starMapView = 'phase1';
  var starMapRequestedActive = false, starMapInViewport = false;
  var observedStarMapFrame = null, starMapObserver = null, lastSentStarMapActive = null;
  var starMapFrameReady = false, starMapState = null, starMapWarmupPending = false;
  var starMapAtlasTarget = null;
  var BODY_BUILDINGS = {
    europa: ['satellite', 'spacestation'],
    rhea: ['rheamine'],
    titan: ['titancloud'],
    ring: [],
    enceladus: ['enceladus_launch']
  };
  var BODY_NAME_KEYS = {
    europa: 'ui.star_map.body.europa.name',
    rhea: 'ui.star_map.body.rhea.name',
    titan: 'ui.star_map.body.titan.name',
    ring: 'ui.star_map.body.saturn_ring_factory.name',
    enceladus: 'ui.star_map.body.enceladus.name'
  };

  function tr(key, params) {
    return SB.i18n && SB.i18n.t ? SB.i18n.t(key, params) : '';
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function buildingName(building) {
    return SB.i18n && SB.i18n.buildingName
      ? SB.i18n.buildingName(building.id, building.name)
      : building.name;
  }

  function bodyBuildingCounts(s, id) {
    var level = (s.lvl && s.lvl[id]) || 0;
    var running = level;
    if (id === 'satellite') running = Math.max(0, level - (s.satelliteStop || 0));
    if (id === 'spacestation') running = Math.max(0, level - (s.spacestationStop || 0));
    return { level: level, running: running };
  }

  function drawBodyBuilding(s, id) {
    var b = SB.habitat.buildingById(id);
    if (!b) return '';
    var count = bodyBuildingCounts(s, id);
    var unlocked = SB.habitat.unlocked(s, b);
    var blocked = !SB.habitat.needMet(s, b);
    var cost = SB.economy.costOf(s, id);
    var canBuy = unlocked && !blocked && SB.economy.canAfford(s, cost);
    /* 成本文案走 SB.economy.buildCostTxt（2026-10-28 轻车熟路首建免费）：与巢穴页同源，
     *   否则卫星/空间站这两行会退化成「建造 」空尾巴。 */
    var label = !unlocked
      ? tr('ui.status.not_unlocked')
      : tr(count.level > 0 ? 'ui.star_map.building.action.upgrade' : 'ui.star_map.building.action.build', {
        buildCostText: SB.economy.buildCostTxt(s, id, cost)
      });
    if (blocked) {
      var need = SB.habitat.buildingById(b.need);
      label = need
        ? tr('ui.star_map.building.prerequisite', { prerequisiteBuildingName: buildingName(need) })
        : tr('ui.star_map.building.prerequisite.generic');
    }
    var operating = '';
    if (id === 'satellite' && count.level > 0) {
      operating = '<span class="furnctl' + (count.running ? ' on' : '') + '">' +
        '<button class="fbtn" data-satellite-dec="1" title="' + escapeHtml(tr('ui.star_map.satellite.stop_one.tooltip')) + '"' + (count.running <= 0 ? ' disabled' : '') + '>−</button>' +
        '<b class="fnum">' + escapeHtml(tr('ui.star_map.building.running_count', { runningCount: count.running, buildingCount: count.level })) + '</b>' +
        '<button class="fbtn" data-satellite-inc="1" title="' + escapeHtml(tr('ui.star_map.satellite.start_one.tooltip')) + '"' + (count.running >= count.level ? ' disabled' : '') + '>＋</button>' +
        SB.ui.drawTag(s, 'satellite') + '</span>';
    }
    if (id === 'spacestation' && count.level > 0) {
      operating = '<span class="furnctl' + (count.running ? ' on' : '') + '">' +
        '<button class="fbtn" data-spacestation-dec="1" title="' + escapeHtml(tr('ui.star_map.station.stop_one.tooltip')) + '"' + (count.running <= 0 ? ' disabled' : '') + '>−</button>' +
        '<b class="fnum">' + escapeHtml(tr('ui.star_map.building.running_count', { runningCount: count.running, buildingCount: count.level })) + '</b>' +
        '<button class="fbtn" data-spacestation-inc="1" title="' + escapeHtml(tr('ui.star_map.station.start_one.tooltip')) + '"' + (count.running >= count.level ? ' disabled' : '') + '>＋</button>' +
        SB.ui.drawTag(s, id) + '</span>';
    }
    var localizedName = buildingName(b);
    var description = (SB.ui && SB.ui.buildingDescText) ? SB.ui.buildingDescText(s, b) : b.desc;
    if (!unlocked) description += ' · ' + tr('ui.status.not_unlocked');
    return '<div class="row bld-row' + (count.level ? ' is-owned' : '') + '"><div>' +
      '<div class="nm"><span class="bld-label"><button type="button" class="building-name" data-build-info="' + id + '">' + escapeHtml(localizedName) +
      '</button> <span class="tag">' + escapeHtml(tr('ui.star_map.building.count', { buildingCount: count.level })) + '</span></span><span class="bld-ops">' + operating + '</span></div>' +
      '<div class="ds">' + escapeHtml(description) + '</div></div>' +
      '<button class="btn buy" data-build="' + id + '"' + (canBuy ? '' : ' disabled') + '>' + escapeHtml(label) + '</button></div>';
  }

  function renderSelectedBody(s) {
    var panel = root.document && root.document.getElementById('star-map-buildings');
    if (!panel || !s) return;
    if (starMapView === 'phase2') { panel.style.display = 'none'; return; }
    panel.style.display = '';
    var ids = BODY_BUILDINGS[selectedBody] || [];
    var owned = ids.reduce(function (sum, id) { return sum + ((s.lvl && s.lvl[id]) || 0); }, 0);
    var active = ids.reduce(function (sum, id) { return sum + bodyBuildingCounts(s, id).running; }, 0);
    var bodyName = tr(BODY_NAME_KEYS[selectedBody] || 'ui.star_map.body.generic.name');
    var html = '<div class="cardhd" style="--hc:#87a7ff"><span>' + escapeHtml(tr('ui.star_map.building.header', { bodyName: bodyName })) +
      '</span><span class="hcsub">' + escapeHtml(tr('ui.star_map.building.summary', {
        builtBuildingCount: owned,
        runningBuildingCount: active
      })) + '</span></div>';
    if (ids.length) {
      html += ids.map(function (id) { return drawBodyBuilding(s, id); }).join('');
    } else {
      html += '<div class="note">' + escapeHtml(tr('ui.star_map.building.empty')) + '</div>';
    }
    panel.innerHTML = html;
  }

  function onStarMapMessage(event) {
    var iframe = root.document && root.document.querySelector('#pane-star-map iframe.starmap-frame');
    var data = event && event.data;
    if (!iframe || event.source !== iframe.contentWindow || !data) return;
    if (data.type === 'sb-star-map-ready') {
      observeStarMapFrame();
      starMapFrameReady = true;
      lastSentStarMapActive = null;
      if (starMapState) iframe.contentWindow.postMessage(starMapState, '*');
      syncStarMapFrameActive();
      loadStarMapAtlases(iframe.contentWindow);
      return;
    }
    if (data.type === 'sb-star-map-height') {
      iframe.style.height = Math.max(600, Math.min(1200, Number(data.height) || 780)) + 'px';
      return;
    }
    if (data.type === 'sb-star-map-view') {
      starMapView = data.view === 'phase2' ? 'phase2' : 'phase1';
      if (starMapView === 'phase2') {
        var panel = root.document.getElementById('star-map-buildings');
        if (panel) panel.style.display = 'none';
      } else renderSelectedBody(SB.game && SB.game.run ? SB.game.run() : null);
      return;
    }
    if (data.type !== 'sb-star-map-select-body') return;
    if (!Object.prototype.hasOwnProperty.call(BODY_BUILDINGS, data.body)) return;
    selectedBody = data.body;
    renderSelectedBody(SB.game && SB.game.run ? SB.game.run() : null);
  }
  if (root.addEventListener) root.addEventListener('message', onStarMapMessage);

  function syncStarMapFrameActive() {
    var iframe = observedStarMapFrame;
    if (!starMapFrameReady || !iframe || !iframe.contentWindow || !iframe.contentWindow.postMessage) return;
    var active = !!(starMapRequestedActive && starMapInViewport && !(root.document && root.document.hidden));
    if (active === lastSentStarMapActive) return;
    lastSentStarMapActive = active;
    iframe.contentWindow.postMessage({ type: 'sb-star-map-active', active: active }, '*');
  }

  function observeStarMapFrame() {
    var iframe = root.document && root.document.querySelector('#pane-star-map iframe.starmap-frame');
    if (iframe !== observedStarMapFrame) {
      if (starMapObserver) { starMapObserver.disconnect(); starMapObserver = null; }
      observedStarMapFrame = iframe;
      starMapFrameReady = false;
      starMapState = null;
      lastSentStarMapActive = null;
      if (!iframe) return;
      var hasObserver = typeof root.IntersectionObserver === 'function';
      starMapInViewport = !hasObserver;
      if (hasObserver) {
        starMapObserver = new root.IntersectionObserver(function (entries) {
          var entry = entries && entries[0];
          if (!entry || entry.target !== observedStarMapFrame) return;
          starMapInViewport = !!entry.isIntersecting;
          syncStarMapFrameActive();
        }, { threshold: 0 });
        starMapObserver.observe(iframe);
      }
    }
    syncStarMapFrameActive();
  }

  function afterPaintWhenIdle(callback) {
    root.requestAnimationFrame(function () {
      if (root.requestIdleCallback) root.requestIdleCallback(callback);
      else root.setTimeout(callback, 0);
    });
  }

  /* 在父页加载离线图集，再交给沙箱。这样双击 file:// 入口也能保留 iframe 的不透明来源。 */
  function loadStarMapAtlases(target) {
    var pending = !!starMapAtlasTarget;
    starMapAtlasTarget = target;
    if (pending) return;
    afterPaintWhenIdle(function () {
      var script = root.document.createElement('script');
      script.src = 'src/ui/star-map-atlases.js?v=1';
      script.async = true;
      function clearRequest() {
        starMapAtlasTarget = null;
        script.remove();
      }
      script.onload = script.onerror = clearRequest;
      root.document.head.appendChild(script);
    });
  }

  parts.installStarMapAtlases = function (sources) {
    if (starMapAtlasTarget) starMapAtlasTarget.postMessage({ type: 'sb-star-map-atlases', sources: sources }, '*');
  };

  function starMapUnlocked(s) {
    return !!(s && (s.shellOpened || s.breakSettled) && s.shell <= 0);
  }

  function starMapWarmupPane() {
    var doc = root.document, game = SB.game;
    if (!doc || doc.hidden || !game || !game.run || !starMapUnlocked(game.run())) return null;
    if ((game.getTab && game.getTab() === 'star-map') ||
        (game.runtimeStatus && game.runtimeStatus().catchupActive)) return null;
    var pane = doc.getElementById('pane-star-map');
    if (!pane || !pane.classList.contains('hidden') || pane.querySelector('iframe.starmap-frame') ||
        doc.querySelector('#modal:not(.hidden), #introMask:not(.hidden), #obStart')) return null;
    return pane;
  }

  parts.scheduleStarMapWarmup = function (mount) {
    if (starMapWarmupPending || !root.requestAnimationFrame || !starMapWarmupPane()) return;
    starMapWarmupPending = true;
    afterPaintWhenIdle(function () {
      starMapWarmupPending = false;
      var pane = starMapWarmupPane();
      if (pane) mount(pane);
    });
  };

  parts.sendStarMapState = function (iframe, data) {
    if (iframe !== observedStarMapFrame) observeStarMapFrame();
    if (iframe !== observedStarMapFrame) return;
    starMapState = data;
    if (starMapFrameReady) iframe.contentWindow.postMessage(data, '*');
  };

  function paneStarMap() {
    var s = SB.game && SB.game.run ? SB.game.run() : null;
    if (!starMapUnlocked(s))
      return '<div class="note">' + escapeHtml(tr('ui.star_map.locked_hint')) + '</div>';
    return '<div class="starmap-frame-wrap">' +
      '<iframe class="starmap-frame" sandbox="allow-scripts" ' +
      'src="src/ui/star-map-frame.html?v=13" title="' + escapeHtml(tr('ui.star_map.frame.title')) + '" ' +
      'style="display:block;width:100%;height:780px;border:0;border-radius:12px;background:#07111d"></iframe></div>' +
      '<div id="star-map-buildings" class="star-map-buildings"></div>';
  }

  parts.paneStarMap = paneStarMap;
  parts.refreshStarMapBuildings = renderSelectedBody;
  /* 切页签/切前后台时通知 iframe 停或启动画。只发 UI 信号，不碰任何局内或局外状态。 */
  parts.setStarMapActive = function (on) {
    starMapRequestedActive = !!on;
    observeStarMapFrame();
  };
})(typeof window !== 'undefined' ? window : globalThis);
