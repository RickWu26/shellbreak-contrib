/* 天壳 / SHELLBREAK — 存档导入导出与 TapTap 云存档。
 * 普通网页只提供文件/存档码；云存档严格依赖 TapTap 小游戏运行时，不做假成功兜底。 */
(function (root) {
  'use strict';
  var SB = root.SB || (root.SB = {});
  var CFG = SB.CFG;
  var FORMAT = 'shellbreak-save', FORMAT_VERSION = 1;
  var CLOUD_NAME = 'shellbreak_main', CLOUD_PREVIOUS = 'shellbreak_previous';
  var CLOUD_FILE = 'shellbreak-save-v1.json';
  var CLOUD_COOLDOWN_KEY = 'shellbreak.cloud-upload-at.v1';
  var lastUploadAt = 0, busy = false, uploadInFlight = false, pendingCloudArchive = null;

  function localStore() { try { return root.localStorage || null; } catch (e) { return null; } }
  function rawLocal(key) { var ls = localStore(); try { return ls ? ls.getItem(key) : null; } catch (e) { return null; } }
  function dateLabel(ms) {
    try { return new Date(ms).toLocaleString(); } catch (e) { return new Date(ms).toISOString(); }
  }
  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function formatFallback(value, params) {
    return String(value == null ? '' : value).replace(/\{([^{}]+)\}/g, function (match, name) {
      return params && params[name] !== undefined && params[name] !== null ? String(params[name]) : match;
    });
  }
  function tr(key, params, fallback) {
    var value = SB.i18n && SB.i18n.t ? SB.i18n.t(key, params) : '';
    return value || formatFallback(fallback, params);
  }
  function localizedFailure(error, key, fallback) {
    if (error && error.playerTextLocalized) return errorText(error);
    return tr(key, { error: errorText(error) }, fallback);
  }
  function crc32(text) {
    var crc = -1, i, j, c;
    for (i = 0; i < text.length; i++) {
      crc ^= text.charCodeAt(i);
      for (j = 0; j < 8; j++) { c = crc & 1; crc = (crc >>> 1) ^ (c ? 0xedb88320 : 0); }
    }
    return ((crc ^ -1) >>> 0).toString(16).padStart(8, '0');
  }
  function bundleForSave(save) {
    return { format: FORMAT, version: FORMAT_VERSION, createdAt: Date.now(), save: save,
      checksum: crc32(JSON.stringify(save)) };
  }
  function revisionOf(bundle) {
    if (bundle && bundle.revision) return bundle.revision;
    var _m = bundle && bundle.save && bundle.save.meta;
    /* runs（局数）优先、cycle 兜底：2026-11-06 起 cycle 只数合格轮回，软重置不推进
     * ⇒ 判新旧必须看 runs。老包没有 runs 时回落 cycle（历史上 cycle 就是局数）。 */
    return { cycle: Number(_m && _m.cycle) || 0,
      runs: Number(_m && (_m.runs === undefined || _m.runs === null ? _m.cycle : _m.runs)) || 0,
      seq: Number(SB.store && SB.store.nativeRevision && SB.store.nativeRevision()) || 0,
      savedAt: Number(bundle && bundle.save && bundle.save.run && bundle.save.run._ts) || Date.now() };
  }
  function currentBundle() {
    var s = SB.game && SB.game.run ? SB.game.run() : null;
    var m = SB.game && SB.game.meta ? SB.game.meta() : null;
    if (!s || !m) throw new Error(tr('save.export.recovery.when_load_fails', null, '当前存档无法正常载入；可以先导出原始存档救援包。'));
    var bundle = bundleForSave({ meta: m, run: SB.game.snapshot(s) });
    bundle.revision = revisionOf(bundle);
    return bundle;
  }
  function exportBundle() {
    try { return currentBundle(); }
    catch (liveError) {
      /* 若读档保护已暂停游戏，仍允许玩家把主档和最近原始备份导出带走。 */
      var raw = { meta: rawLocal(CFG.SAVE_KEY), run: rawLocal(CFG.RUN_KEY),
        metaBackup: rawLocal(CFG.SAVE_BACKUP_KEY), runBackup: rawLocal(CFG.RUN_BACKUP_KEY) };
      if (raw.meta === null && raw.run === null && raw.metaBackup === null && raw.runBackup === null) throw liveError;
      return { format: FORMAT, version: FORMAT_VERSION, createdAt: Date.now(), recovery: true,
        raw: raw, checksum: crc32(JSON.stringify(raw)) };
    }
  }
  function validateBundle(value) {
    if (!value || value.format !== FORMAT || value.version !== FORMAT_VERSION)
      throw new Error(tr('save.import.error.unsupported_format', null, '这不是受支持的游戏存档文件或存档码。'));
    if (value.recovery) {
      if (!value.raw || typeof value.raw !== 'object'
          || !(value.raw.meta === null || typeof value.raw.meta === 'string')
          || !(value.raw.run === null || typeof value.raw.run === 'string')
          || !(value.raw.metaBackup === null || typeof value.raw.metaBackup === 'string')
          || !(value.raw.runBackup === null || typeof value.raw.runBackup === 'string'))
        throw new Error(tr('save.import.error.invalid_recovery_bundle', null, '原始救援包格式无效。'));
      if (typeof value.checksum === 'string' && value.checksum !== crc32(JSON.stringify(value.raw)))
        throw new Error(tr('save.import.error.recovery_checksum', null, '救援包校验失败，内容可能不完整或已损坏。'));
      return value;
    }
    if (!value.save) throw new Error(tr('save.import.error.missing_game_data', null, '存档文件缺少游戏数据。'));
    if (typeof value.checksum === 'string' && value.checksum !== crc32(JSON.stringify(value.save)))
      throw new Error(tr('save.import.error.checksum', null, '存档校验失败，内容可能不完整或已损坏。'));
    if (!value.save.meta || !value.save.run) throw new Error(tr('save.import.error.missing_progress', null, '存档缺少跨周目或本周目数据。'));
    return value;
  }
  function downloadFile(name, contents) {
    var blob = new Blob([contents], { type: 'application/json;charset=utf-8' });
    var url = root.URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    root.setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
  }
  function bytesFromText(text) {
    if (root.TextEncoder) return new root.TextEncoder().encode(text);
    var escaped = unescape(encodeURIComponent(text)), out = new Uint8Array(escaped.length);
    for (var i = 0; i < escaped.length; i++) out[i] = escaped.charCodeAt(i);
    return out;
  }
  function textFromBytes(bytes) {
    if (root.TextDecoder) return new root.TextDecoder().decode(bytes);
    var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }
  function base64url(bytes) {
    var binary = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step)
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + step, bytes.length)));
    return root.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function unbase64url(code) {
    var normalized = code.replace(/-/g, '+').replace(/_/g, '/');
    while (normalized.length % 4) normalized += '=';
    var binary = root.atob(normalized), out = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  function streamBytes(bytes, stream) {
    return new root.Response(new root.Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()
      .then(function (buffer) { return new Uint8Array(buffer); });
  }
  function encodeSaveCode(bundle) {
    var bytes = bytesFromText(JSON.stringify(bundle));
    if (typeof root.CompressionStream === 'function' && root.Blob && root.Response) {
      return streamBytes(bytes, new root.CompressionStream('gzip')).then(function (packed) {
        return 'SB1G.' + base64url(packed);
      }).catch(function () { return 'SB1J.' + base64url(bytes); });
    }
    return Promise.resolve('SB1J.' + base64url(bytes));
  }
  function decodeSaveCode(code) {
    var match = /^SB1([GJ])\.([A-Za-z0-9_-]+)$/.exec(String(code || '').trim().replace(/\s+/g, ''));
    if (!match) return Promise.reject(new Error(tr('save.import.code.invalid_format', null, '存档码格式不正确。')));
    var bytes;
    try { bytes = unbase64url(match[2]); } catch (e) { return Promise.reject(new Error(tr('save.import.code.decode_failed', null, '存档码无法解码。'))); }
    if (match[1] === 'J') return Promise.resolve(textFromBytes(bytes));
    if (typeof root.DecompressionStream !== 'function' || !root.Blob || !root.Response)
      return Promise.reject(new Error(tr('save.import.code.compression_unsupported', null, '当前浏览器不支持读取压缩存档码，请在较新的 Chrome 中打开。')));
    return streamBytes(bytes, new root.DecompressionStream('gzip')).then(textFromBytes);
  }
  function setStatus(message, error) {
    var node = document.getElementById('saveManagerStatus');
    if (!node) return;
    node.textContent = message || '';
    node.classList.toggle('error', !!error);
  }
  function setBusy(value) {
    busy = !!value;
    var buttons = document.querySelectorAll('#saveManagerPanel button[data-save-action]');
    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = busy;
  }
  function handleAsyncImport(result, buttonIds) {
    if (!result || typeof result.then !== 'function') return false;
    setBusy(true);
    (buttonIds || []).forEach(function (id) {
      var button = document.getElementById(id);
      if (button) button.disabled = true;
    });
    Promise.resolve(result).then(function () {
      setBusy(false);
    }, function (error) {
      setBusy(false);
      openPanel();
      setStatus(localizedFailure(error, 'save.import.failed', '导入失败：{error}'), true);
    });
    return true;
  }
  /* ── 手动「立即保存」（2026-10-29 用户：「和自动保存放一起就行，只是给玩家一个我保存了的感觉」）
   * 【本质】不是新通道 —— 就是把每 5 秒的自动保存**提前触发一次**。
   *   不新增 key、不改存档格式、不动 meta ⇒ 对老存档零迁移风险，e2e 也不受影响。
   * 【为什么要点完还给结论】玩家点「保存」而按钮毫无反应，比没有这个按钮更慌。
   *   所以三种结局都必须说出来：成功给我们自己的判断、失败给真实原因、坏档直说存不了。
   * 【为什么写完要读回一次】`saveRun` 返回 true 只代表 `setItem` 没抛异常。
   *   容器配额策略可以让 setItem 成功但**读不回来**（正是「退出就没存档」的形状）。
   *   只凭返回值亮「已保存」就是本文档反复禁的「面板撒谎」——宁可报失败，不可假成功。
   *   代价：一次点击读回 ~7.7KB 字符串并 JSON.parse 一次，可忽略（不是热路径）。
   * ⚠️ 绝不在这里改 saveHealth —— 那是 state.js 的账，只读不写，否则两处计数分叉。 */
  function hhmm(ms) {
    try {
      var d = new Date(ms);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    } catch (e) { return ''; }
  }
  /* 反馈同时写到「存档管理面板的状态行」和「设置栏那一行小字」，两处都可能触发保存。 */
  function saveNowFeedback(message, error) {
    setStatus(message, error);
    var hint = document.getElementById('saveNowHint');
    if (hint) {
      hint.textContent = message;
      hint.classList.toggle('error', !!error);
    }
  }
  function syncPlatformSaveHint(key) {
    var platform = root.shellbreakPlatform;
    if (!platform || platform.runtime !== 'xiaohongshu') return false;
    var storage = root.shellbreakXhsStorage;
    var available = !!(storage && storage.isAvailable && storage.isAvailable());
    key = key || (available ? 'save.autosave.hint' : 'save.xhs_storage.unavailable');
    var hint = document.getElementById('saveNowHint');
    if (!hint) return false;
    hint.textContent = tr(key, null, '');
    hint.classList.toggle('error', key !== 'save.autosave.hint');
    hint.setAttribute('role', 'status');
    return true;
  }
  function confirmManualSaveReadback(snap) {
    /* For asynchronous platform storage, this check runs only after the platform
     * write has been flushed and read back. Browser and TapTap paths keep their
     * existing synchronous readback behavior. */
    var txtBack = null;
    try {
      txtBack = (SB.store && SB.store.readLocal)
        ? SB.store.readLocal(CFG.RUN_KEY) : rawLocal(CFG.RUN_KEY);
    } catch (e) { txtBack = null; }
    var back = null;
    try { back = txtBack ? JSON.parse(txtBack) : null; } catch (e) { back = null; }
    if (!back || typeof back !== 'object') {
      saveNowFeedback(tr('save.manual.error.readback_failed', null, '保存失败：写入后读不回来（存储异常）。请立刻导出存档文件。'), true);
      return false;
    }
    if (Number(back._ts) !== Number(snap._ts)) {
      saveNowFeedback(tr('save.manual.error.stale_readback', null, '保存失败：写入后读回来的仍是上次的进度。请立刻导出存档文件。'), true);
      return false;
    }
    var at = Date.now();
    saveNowFeedback(tr('save.manual.success.time', { time: hhmm(at) }, '已保存 · ' + hhmm(at)));
    /* 底部健康度那行是「上次保存：X 秒前」，手动存完立刻刷新，否则玩家会看到
     * 「已保存」和「12 分钟前」同屏打架。 */
    var health = document.getElementById('saveManagerHealth');
    if (health) {
      health.textContent = saveHealthText();
      health.classList.toggle('error', saveHealthBad());
    }
    return true;
  }
  function saveNow() {
    var s = null;
    try { s = SB.game && SB.game.run ? SB.game.run() : null; } catch (e) { s = null; }
    if (!s) { saveNowFeedback(tr('save.manual.error.no_progress', null, '当前没有可保存的进度。'), true); return false; }
    /* ⚠️ 2026-11-03：这里原有一条「破壳即存档保护，拒绝保存」。破壳曾是本局终点，
     *   现在它只是里程碑（后面还有整个 ERA10），broken 会一直为真到换局
     *   ⇒ 那条判据会让玩家破壳后**永远存不了档**，还弹「当前进度异常」误导成存档坏了。
     *   真正的异常态判据是「快照生成失败」，由下面那句负责。 */
    var snap = null;
    try { snap = SB.game.snapshot(s); } catch (e) { snap = null; }
    if (!snap) { saveNowFeedback(tr('save.manual.error.snapshot_failed', null, '保存失败：无法生成进度快照。'), true); return false; }
    var xhsStorage = root.shellbreakXhsStorage;
    if (xhsStorage && (!xhsStorage.isAvailable || !xhsStorage.isAvailable())) {
      saveNowFeedback(tr('save.xhs_storage.unavailable', null, ''), true);
      return false;
    }
    var nativeBefore = (SB.store && SB.store.nativeRevision) ? SB.store.nativeRevision() : 0;
    var ok = false;
    try { ok = SB.state.saveRun(snap); } catch (e) { ok = false; }
    if (SB.store && SB.store.fsAvailable && SB.store.fsAvailable()
        && SB.store.nativeRevision && SB.store.nativeRevision() > nativeBefore) {
      saveNowFeedback('正在校验 TapTap 原生存档…');
      var verified = false;
      var checkTimer = root.setTimeout(function () {
        if (!verified) saveNowFeedback('原生存档写入仍未确认，请重试或导出存档文件。', true);
      }, 3500);
      SB.store.nativeLastWrite().then(function (fileOk) {
        verified = true; root.clearTimeout(checkTimer);
        if (fileOk) saveNowFeedback('已保存到 TapTap 本机文件 · ' + hhmm(Date.now()));
        else saveNowFeedback('原生存档写入未确认，请重试或导出存档文件。', true);
      });
      return true;
    }
    if (!ok) {
      var why = '';
      try { why = (SB.state.saveStatus() || {}).lastError || ''; } catch (e) {}
      saveNowFeedback(tr('save.manual.error.write_failed',
        { error: why || tr('save.manual.error.write_rejected', null, '写入被拒绝') },
        '保存失败：' + (why || '写入被拒绝')), true);
      return false;
    }
    if (xhsStorage) {
      setBusy(true);
      xhsStorage.flushAndVerify([CFG.SAVE_KEY, CFG.RUN_KEY]).then(function (result) {
        setBusy(false);
        if (!result || !result.ok) {
          saveNowFeedback(tr(result && result.unavailable
            ? 'save.xhs_storage.unavailable' : 'save.xhs_storage.write_failed', null, ''), true);
          return;
        }
        confirmManualSaveReadback(snap);
      }, function () {
        setBusy(false);
        saveNowFeedback(tr('save.xhs_storage.write_failed', null, ''), true);
      });
      return true;
    }
    /* 写后读回。⚠️ 2026-10-29 实测踩到的坑：**只 parse 一遍是不够的** ——
     *   容器「假成功」（setItem 不抛异常、其实没落盘）时，读回来的是**上一份旧档**，
     *   它当然能 parse 成功，于是面板亮「已保存」，玩家被结结实实骗一次。
     *   探针 `_cdp_savenow2.mjs` 的 C 分支就是这么抓到「returned:true 但什么都没写」的。
     *   现在改成比对 `_ts`：saveRun 不重写它（含补位分支 patchBadRes 也是原样拷贝），
     *   所以「读回的 _ts == 本次快照的 _ts」才等于「这一次真的落盘了」。 */
    return confirmManualSaveReadback(snap);
  }
  /* ── 诊断出口（2026-10-29）──────────────────────────────────────────
   * 【为什么要有它】玩家报「存档没了」时，我们过去只能靠猜：日志里只有 [rank]，
   *   重启一次连内存计数都没了。这里把「能力探针 / 启动出口 / 写盘计数 / 读回结果 /
   *   丢档次数」拼成一段纯文本，玩家一键复制贴给我们，一条反馈就能定性。
   * ⚠️ 只含布尔位、计数、版本号与错误串，**不含任何存档内容**。 */
  function diagLine() {
    if (!(SB.store && SB.store.diagBrief)) return '';
    try {
      var summary = SB.store.diagBrief();
      return tr('save.diag.title.prefix', { summary: summary }, '存档诊断：{summary}');
    } catch (e) { return ''; }
  }
  function diagnosticsText() {
    var parts = [];
    try { if (SB.store && SB.store.diagText) parts.push(SB.store.diagText()); } catch (e) {}
    try {
      var st = SB.state.saveStatus();
      var english = !!(SB.i18n && SB.i18n.getLocale && SB.i18n.getLocale() === 'en-US');
      parts.push(tr('save.diag.panel.health', {
        elapsed: agoText(st.lastOkAt), rejectedCount: st.skipCount || 0,
        failedCount: st.failCount || 0, patchedCount: st.patchCount || 0,
        rejectedStreak: st.skipAfterOk || 0, failedStreak: st.failAfterOk || 0,
        lastBadField: st.lastSkipKey ? (english ? ' · bad field=' : ' · 坏键=') + st.lastSkipKey : '',
        lastError: st.lastError ? (english ? ' · error=' : ' · 错误=') + st.lastError : ''
      }, '面板 上次保存=' + agoText(st.lastOkAt) + '　拒写=' + (st.skipCount || 0)
        + ' 失败=' + (st.failCount || 0) + ' 补位=' + (st.patchCount || 0)
        + '　连续坏=' + (st.skipAfterOk || 0) + '/' + (st.failAfterOk || 0)
        + (st.lastSkipKey ? '　坏键=' + st.lastSkipKey : '')
        + (st.lastError ? '　错误=' + st.lastError : '')));
    } catch (e) {}
    try {
      var objects = null;
      objects = { cloud: cloudAvailable(), local: rawLocal(CFG.RUN_KEY) ? rawLocal(CFG.RUN_KEY).length : 0 };
      parts.push(tr(objects.cloud ? 'save.diag.cloud_available' : 'save.diag.cloud_unavailable',
        { localBytes: objects.local }, '云端 ' + (objects.cloud ? '可用' : '不可用') + '　本机存档字节=' + objects.local));
    } catch (e) {}
    try {
      var em = SB.store && SB.store.emergencyLoad ? SB.store.emergencyLoad() : null;
      parts.push(em
        ? tr('save.diag.emergency_copy.found', { savedAt: dateLabel(em.at) }, '旧档副本：有（' + dateLabel(em.at) + '）')
        : tr('save.diag.emergency_copy.none', null, '旧档副本：无'));
    } catch (e) {}
    parts.push(tr('save.diag.user_agent', { userAgent: root.navigator && root.navigator.userAgent
      ? String(root.navigator.userAgent).slice(0, 140) : '—' }, '运行环境：' + (root.navigator && root.navigator.userAgent
      ? String(root.navigator.userAgent).slice(0, 140) : '—')));
    return parts.join('\n');
  }
  function copyDiag() {
    var text = diagnosticsText();
    var box = document.getElementById('saveDiagBox');
    if (box) {
      box.value = text;
      box.focus();
      try { box.select(); } catch (e) {}
      /* ⚠️ select() 会把 textarea 滚到**末尾**，首行（版本 / 能力）就被切掉半行，
       * 看着像内容坏了。选完再把视口拨回顶部，选中的内容不受影响。 */
      try { box.scrollTop = 0; } catch (e) {}
    }
    var nav = root.navigator;
    if (nav && nav.clipboard && nav.clipboard.writeText) {
      nav.clipboard.writeText(text).then(function () {
        setStatus(tr('save.diag.copied', null, '诊断信息已复制到剪贴板，直接粘贴发给开发者即可。'));
      }, function () {
        setStatus(tr('save.diag.clipboard_denied', null, '浏览器未授权剪贴板：上面文本框里已生成诊断信息，请手动复制。'));
      });
    } else {
      setStatus(tr('save.diag.manual_copy', null, '上面文本框里已生成诊断信息，请手动复制。'));
    }
  }
  /* 尸检副本导出：只在「上次启动读不到存档」时才存在。
   * ⚠️ 只导出、**永不自动恢复** —— 自动恢复等于让清掉的档自己爬回来。 */
  function emergencyHTML() {
    var em = null;
    try { em = SB.store && SB.store.emergencyLoad ? SB.store.emergencyLoad() : null; } catch (e) {}
    if (!em) return '';
    var kb = Math.max(1, Math.round(((em.run || '').length + (em.meta || '').length) / 1024));
    return '<div class="save-manager-warning">' + escapeHtml(tr('save.manager.emergency_copy.banner',
      { savedAt: dateLabel(em.at), sizeKB: kb }, '发现一份旧档副本（' + dateLabel(em.at) + '，约 ' + kb +
      ' KB）。它是在上次启动读不到存档时自动留下的，只供导出救援，不会自动恢复。')) + '</div>' +
      '<div class="save-manager-actions">' +
      '<button type="button" class="btn" data-save-action="export-emergency">' +
      tr('save.emergency_copy.export.action', null, '导出旧档副本') + '</button>' +
      '</div>';
  }
  function exportEmergency() {
    var em = null;
    try { em = SB.store && SB.store.emergencyLoad ? SB.store.emergencyLoad() : null; } catch (e) {}
    if (!em) { setStatus(tr('save.export.no_emergency_copy', null, '没有可导出的旧档副本。'), true); return; }
    try {
      var raw = { meta: em.meta === undefined ? null : em.meta, run: em.run === undefined ? null : em.run,
        metaBackup: null, runBackup: null };
      var bundle = { format: FORMAT, version: FORMAT_VERSION, createdAt: Date.now(),
        recovery: true, raw: raw, checksum: crc32(JSON.stringify(raw)) };
      downloadFile('shellbreak-emergency-' + new Date().toISOString().slice(0, 10) + '.json',
        JSON.stringify(bundle, null, 2));
      setStatus(tr('save.export.emergency.success', null, '旧档副本已导出。把它发给开发者，或从「从文件导入」直接恢复。'));
    } catch (e) { setStatus(tr('save.export.emergency.failed', { error: e.message || e }, '导出旧档副本失败：{error}'), true); }
  }

  function openPanel() {
    var box = document.getElementById('modalBox'), modal = document.getElementById('modal');
    if (!box || !modal) return;
    /* 归一化（2026-10-29）：存档管理与破壳结算/离线结算共用同一个 #modal，
     * 上一张面板的变体类残留会把它压成别人的排版（见 render.js 的 resetModalChrome）。 */
    if (SB.ui && SB.ui.render && SB.ui.render.resetModalChrome) SB.ui.render.resetModalChrome();
    var cloudOK = cloudAvailable();
    var cloudActions = cloudOK
      ? '<button type="button" class="btn" data-save-action="cloud-upload">' + tr('save.cloud.upload.action', null, '上传到 TapTap 云存档') + '</button>' +
        '<button type="button" class="btn" data-save-action="cloud-download">' + tr('save.cloud.download.action', null, '从 TapTap 云存档恢复') + '</button>'
      : '';
    box.innerHTML =
      '<div class="modal-hd"><b>' + tr('save.action.manage', null, '存档管理') + '</b><button type="button" class="modal-x" id="saveManagerClose" aria-label="' + tr('save.manager.close', null, '关闭') + '">×</button></div>' +
      '<div id="saveManagerPanel">' +
        '<p class="save-manager-intro">' + escapeHtml(tr('save.manager.intro', null, '存档文件和存档码都包含当前周目与跨周目进度。导入会先备份本机现有存档，并在确认后重载游戏。')) + '</p>' +
        /* 本地 / 云端对比（2026-10-28）：玩家自己决定谁覆盖谁，不弹窗、不打扰。 */
        (cloudOK ? cloudCompareHTML() : '') +
        /* 旧档副本（2026-10-29）：只在「上次启动读不到存档」时才出现，没有就返回空串。 */
        emergencyHTML() +
        '<div class="save-manager-actions">' +
          /* 2026-10-29 手动保存：独占第一行（CSS 里跨两列），因为它是玩家最想点的那个。
           * 「导出存档文件」原先是 `.btn.buy`（只是想让它显眼），现在主位让给「立即保存」，
           * 它退回普通按钮 —— 两个主色按钮并排会互相削弱。 */
          '<button type="button" class="btn buy save-manager-primary" data-save-action="save-now">' + tr('save.action.save_now', null, '立即保存') + '</button>' +
          '<button type="button" class="btn" data-save-action="export-file">' + tr('save.export.file.action', null, '导出存档文件') + '</button>' +
          '<button type="button" class="btn" data-save-action="export-code">' + tr('save.export.code.action', null, '生成并复制存档码') + '</button>' +
          '<button type="button" class="btn" data-save-action="import-file">' + tr('save.import.file.action', null, '从文件导入') + '</button>' +
          '<button type="button" class="btn" data-save-action="import-code">' + tr('save.import.code.action', null, '从存档码导入') + '</button>' +
          cloudActions +
          '<button type="button" class="btn" data-save-action="copy-diag">' + tr('save.diag.copy.action', null, '复制诊断信息') + '</button>' +
        '</div>' +
        '<label class="save-manager-label" for="saveCodeBox">' + tr('save.manager.code.label', null, '存档码') + '</label>' +
        '<textarea id="saveCodeBox" rows="4" spellcheck="false" placeholder="' + escapeHtml(tr('save.manager.code.placeholder', null, '生成的存档码会显示在这里；也可以粘贴已有存档码')) + '"></textarea>' +
        /* 诊断文本框常驻但为空：点「复制诊断信息」才写入。剪贴板被拒时这里是唯一的手动出口。 */
        '<label class="save-manager-label" for="saveDiagBox">' + tr('save.manager.diagnostics.label', null, '诊断信息') + '</label>' +
        '<textarea id="saveDiagBox" rows="5" spellcheck="false" readonly placeholder="' + escapeHtml(tr('save.manager.diagnostics.placeholder', null, '点上面的「复制诊断信息」生成；存档出问题时把这段贴给开发者。')) + '"></textarea>' +
        '<input type="file" id="saveFileInput" accept=".json,application/json" hidden>' +
        '<p id="saveManagerStatus" class="save-manager-status" role="status"></p>' +
        /* 存档健康度（2026-10-27）：常显「上次保存 / 云端备份」，写盘被拦或失败就标红。
         * 原先这些失败全被吞掉，玩家唯一的感受就是「存档没了」。 */
        '<p id="saveManagerHealth" class="save-manager-status save-manager-health' +
          (saveHealthBad() ? ' error' : '') + '">' +
          escapeHtml(saveHealthText()) + '</p>' +
        /* 诊断一行（2026-10-29）：能力位 + 启动出口，一眼能看出「有没有备份被读到」。 */
        '<p id="saveManagerDiag" class="save-manager-status save-manager-diag">' +
          escapeHtml(diagLine()) + '</p>' +
      '</div>';
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    var xhsStorage = root.shellbreakXhsStorage;
    if (xhsStorage && (!xhsStorage.isAvailable || !xhsStorage.isAvailable()))
      setStatus(tr('save.xhs_storage.unavailable', null, ''), true);
    document.getElementById('saveManagerClose').onclick = function () { closePanel(); };
    document.getElementById('saveFileInput').onchange = onFileSelected;
    box.querySelectorAll('[data-save-action]').forEach(function (button) {
      button.onclick = function () { onAction(button.getAttribute('data-save-action')); };
    });
    bindCloudCompare();
    fillCloudCompare();      /* 异步取云端摘要；失败只把那一行降级，不影响面板其它功能 */
  }
  function closePanel() {
    if (SB.ui && SB.ui.render && SB.ui.render.hideModal) SB.ui.render.hideModal();
    else {
      var modal = document.getElementById('modal'); if (modal) modal.classList.add('hidden');
      if (document.body) document.body.classList.remove('modal-open');
    }
  }
  function onAction(action) {
    if (busy) return;
    var box = document.getElementById('saveCodeBox');
    if (action === 'save-now') return saveNow();
    if (action === 'export-file') return exportFile();
    if (action === 'export-code') return exportCode();
    if (action === 'import-file') { document.getElementById('saveFileInput').click(); return; }
    if (action === 'import-code') return importCode(box.value);
    if (action === 'cloud-upload') return uploadCloud();
    if (action === 'cloud-download') return downloadCloud();
    if (action === 'copy-diag') return copyDiag();
    if (action === 'export-emergency') return exportEmergency();
  }
  function exportFile() {
    try {
      var bundle = exportBundle();
      /* 2026-10-29：导出的存档文件顺带带上诊断信息 —— 玩家发文件给我们时，
       * 不用再教他单独去点「复制诊断信息」，一条文件就是完整证据。 */
      try { bundle.diagnostics = diagnosticsText(); } catch (e) {}
      downloadFile('shellbreak-save-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(bundle, null, 2));
      setStatus(tr(bundle.recovery ? 'save.export.file.recovery_success' : 'save.export.file.success', null,
        bundle.recovery ? '游戏读档异常：已导出包含本地原始主档和备份的救援文件。' : '存档文件已导出。建议另存到游戏目录以外的位置。'));
    } catch (e) { setStatus(tr('save.export.file.failed', { error: e.message || e }, '导出存档文件失败：{error}'), true); }
  }
  function exportCode() {
    var bundle;
    try { bundle = exportBundle(); } catch (e) { setStatus(tr('save.export.code.failed', { error: e.message || e }, '生成存档码失败：{error}'), true); return; }
    setBusy(true); setStatus(tr('save.export.code.progress', null, '正在压缩并生成存档码…'));
    encodeSaveCode(bundle).then(function (code) {
      var box = document.getElementById('saveCodeBox');
      if (box) box.value = code;
      if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
          return root.navigator.clipboard.writeText(code).then(function () {
            setStatus(tr(bundle.recovery ? 'save.export.recovery_code.copied' : 'save.export.code.copied', null,
              bundle.recovery ? '原始存档救援码已生成并复制到剪贴板。' : '存档码已生成并复制到剪贴板。'));
          }, function () {
          if (box) { box.focus(); box.select(); }
          setStatus(tr(bundle.recovery ? 'save.export.recovery_code.manual_copy' : 'save.export.code.clipboard_denied', null,
            bundle.recovery ? '原始存档救援码已生成；请手动复制文本框内容。' : '存档码已生成；浏览器未授权剪贴板，请手动复制文本框内容。'));
        });
      }
      if (box) { box.focus(); box.select(); }
      setStatus(tr(bundle.recovery ? 'save.export.recovery_code.manual_copy' : 'save.export.code.manual_copy', null,
        bundle.recovery ? '原始存档救援码已生成；请手动复制文本框内容。' : '存档码已生成；请手动复制文本框内容。'));
    }).catch(function (e) { setStatus(tr('save.export.code.failed', { error: e.message || e }, '生成存档码失败：{error}'), true); })
      .then(function () { setBusy(false); });
  }
  function onFileSelected(event) {
    var file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var bundle;
      try { bundle = validateBundle(JSON.parse(String(reader.result || ''))); }
      catch (e) { setStatus(tr('save.import.failed', { error: errorText(e) }, '导入失败：{error}'), true); return; }
      confirmImport(bundle, tr('save.import.source.file', { fileName: file.name }, '文件「{fileName}」'));
    };
    reader.onerror = function () { setStatus(tr('save.import.file.read_failed', null, '读取存档文件失败。'), true); };
    reader.readAsText(file, 'utf-8');
  }
  function importCode(text) {
    setBusy(true); setStatus(tr('save.import.code.progress', null, '正在读取存档码…'));
    decodeSaveCode(text).then(function (json) {
      var bundle = validateBundle(JSON.parse(json));
      setBusy(false); confirmImport(bundle, tr('save.import.source.code', null, '存档码'));
    }).catch(function (e) {
      setBusy(false); setStatus(tr('save.import.failed', { error: e.message || e }, '导入失败：{error}'), true);
    });
  }
  function confirmImport(bundle, source) {
    var box = document.getElementById('modalBox');
    var local = localStore();
    /* 2026-11-06：这里要显示的是「第几周目」= 局数 runs；meta.cycle 已收紧为「合格轮回次数」，
     * 拿它当周目号会在软重置过的档上少报。老包无 runs ⇒ 回落 cycle（那时 cycle 就是局数）。 */
    var _im = bundle.save && bundle.save.meta;
    var runs = _im ? (_im.runs === undefined || _im.runs === null ? _im.cycle : _im.runs) : 0;
    if (bundle.recovery) {
      box.innerHTML = '<h3>' + tr('save.import.recovery.confirm.title', null, '恢复原始救援包？') + '</h3>' +
        '<div class="save-manager-warning">' + escapeHtml(tr('save.import.recovery.confirm.warning', null, '救援包保留的是存档原始文本，不保证其中数据能被当前版本读取。恢复前会把这台设备现有的主档另存为本机备份。')) + '</div>' +
        '<div class="foot" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="saveImportCancel">' + tr('save.action.cancel', null, '取消') + '</button>' +
        '<button type="button" class="btn" id="saveRestoreMain"' + (bundle.raw.meta === null && bundle.raw.run === null ? ' disabled' : '') + '>' + tr('save.import.recovery.restore_primary', null, '还原包内主档') + '</button>' +
        '<button type="button" class="btn buy" id="saveRestoreBackup"' + (bundle.raw.metaBackup === null && bundle.raw.runBackup === null ? ' disabled' : '') + '>' + tr('save.import.recovery.restore_backup', null, '还原包内备份') + '</button></div>';
      document.getElementById('saveImportCancel').onclick = openPanel;
      function restorePair(metaRaw, runRaw) {
        if (!local) { openPanel(); setStatus(tr('save.import.error.local_storage_unavailable.restore', null, '本机存储不可用，未恢复。'), true); return; }
        try {
          var result = SB.game.restoreRawSave({ meta: metaRaw, run: runRaw });
          handleAsyncImport(result, ['saveRestoreMain', 'saveRestoreBackup']);
        }
        catch (e) { openPanel(); setStatus(localizedFailure(e, 'game.save.restore_write_failed',
          '恢复原始存档失败，现有数据已另存到本机备份：{error}'), true); }
      }
      document.getElementById('saveRestoreMain').onclick = function () { restorePair(bundle.raw.meta, bundle.raw.run); };
      document.getElementById('saveRestoreBackup').onclick = function () { restorePair(bundle.raw.metaBackup, bundle.raw.runBackup); };
      return;
    }
    box.innerHTML =
      '<h3>' + tr('save.import.confirm.replace_local.title', null, '覆盖本地存档？') + '</h3>' +
      '<div class="save-manager-warning">' + escapeHtml(tr(runs ? 'save.import.confirm.with_cycle' : 'save.import.confirm.without_cycle',
        runs ? { cycleNumber: runs, sourceLabel: source } : { sourceLabel: source },
        runs ? '即将从{sourceLabel}导入第 {cycleNumber} 周目存档。导入后当前本地进度会被替换；程序会先把当前原始存档保存到本机备份键。' : '即将从{sourceLabel}导入存档。导入后当前本地进度会被替换；程序会先把当前原始存档保存到本机备份键。')) + '</div>' +
      '<div class="save-manager-status">' + tr('save.import.confirm.reload', null, '确认后页面会自动重载。若本机存储无法先备份，导入会中止。') + '</div>' +
      '<div class="foot" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="saveImportCancel">' + tr('save.action.cancel', null, '取消') + '</button><button type="button" class="btn buy" id="saveImportConfirm">' + tr('save.action.backup_and_import', null, '备份并导入') + '</button></div>';
    document.getElementById('saveImportCancel').onclick = openPanel;
    document.getElementById('saveImportConfirm').onclick = function () {
      if (!local) { openPanel(); setStatus(tr('save.import.error.local_storage_unavailable.restore', null, '本机存储不可用，未导入。'), true); return; }
      try {
        var result = SB.game.installImportedSave(bundle);
        handleAsyncImport(result, ['saveImportConfirm']);
      }
      catch (e) { openPanel(); setStatus(localizedFailure(e, 'save.import.failed', '导入失败：{error}'), true); }
    };
  }

  function cloudAvailable() {
    return !!(root.tap && typeof root.tap.getCloudSaveManager === 'function'
      && typeof root.tap.getFileSystemManager === 'function'
      && root.tap.env && root.tap.env.USER_DATA_PATH);
  }
  function cloudObjects() {
    if (!cloudAvailable()) throw new Error(tr('save.cloud.unavailable.error', null,
      '当前不是 TapTap 小游戏运行环境，云存档接口不可用。'));
    return { cloud: root.tap.getCloudSaveManager(), fs: root.tap.getFileSystemManager(), base: root.tap.env.USER_DATA_PATH };
  }
  function callApi(target, method, options) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      function ok(result) { if (!settled) { settled = true; resolve(result || {}); } }
      function fail(error) { if (!settled) { settled = true; reject(error || new Error(method + ' 调用失败')); } }
      var args = Object.assign({}, options, { success: ok, fail: fail });
      try {
        var returned = target[method](args);
        if (returned && typeof returned.then === 'function') returned.then(ok, fail);
      } catch (e) { fail(e); }
    });
  }
  function errorText(error) {
    var msg = error && (error.errMsg || error.message || error.msg);
    var code = error && (error.errno !== undefined ? error.errno : error.code);
    return (code !== undefined ? '[' + code + '] ' : '') + (msg || String(error || '未知错误'));
  }
  function archiveList(cloud) {
    return callApi(cloud, 'getArchiveList', {}).then(function (result) {
      return Array.isArray(result.saves) ? result.saves : (Array.isArray(result.archives) ? result.archives : []);
    });
  }
  function archiveName(item) {
    return item && (item.name || (item.archiveMetaData && item.archiveMetaData.name)
      || (item.archiveMetadata && item.archiveMetadata.name));
  }
  function findOurArchives(cloud) {
    return archiveList(cloud).then(function (list) {
      var matches = list.filter(function (item) {
        return archiveName(item) === CLOUD_NAME || archiveName(item) === CLOUD_PREVIOUS;
      });
      /* ⚠️ 2026-10-28 对照官方 API 文档修正字段名（CloudSaveManager.getArchiveList →
       *   ArchiveDetailData）：官方是 `modifiedTime` / `createdTime`（**秒级**）。
       *   这里原来写的是 updatedAt / modifyTime / createdAt —— 三个都不在官方字段表里，
       *   于是 Number(undefined||undefined||0) 恒为 0 ⇒ 排序恒等、完全失效。
       *   单槽时看不出来；P1 做 5 槽轮转时会把「最旧的」当成「最新的」下载下来。
       *   旧名保留做前向兼容（万一某个基础库版本真是那样拼的）。 */
      matches.sort(function (a, b) {
        var revA = archiveExtra(a), revB = archiveExtra(b);
        var cmp = compareRevision(revB, revA);
        if (cmp) return cmp;
        var ta = Number(a.modifiedTime || a.updatedAt || 0) || Number(a.createdTime || a.createdAt || 0);
        var tb = Number(b.modifiedTime || b.updatedAt || 0) || Number(b.createdTime || b.createdAt || 0);
        return tb - ta;
      });
      return matches;
    });
  }
  function findOurArchive(cloud) {
    return findOurArchives(cloud).then(function (matches) { return matches[0] || null; });
  }
  function archiveExtra(item) {
    try { return JSON.parse(item.extra || (item.archiveMetaData && item.archiveMetaData.extra)
      || (item.archiveMetadata && item.archiveMetadata.extra) || '{}') || {}; }
    catch (e) { return {}; }
  }
  /* 取「局数」比较键：新数据有 runs，老数据只有 cycle（那时 cycle 就是局数）⇒ 回落。
   * ⚠️ 2026-11-06 的坑：cycle 收紧成「合格轮回次数」后，**新旧两份档的 cycle 语义不同**
   * （老云档的 cycle=20 是第 20 局，新档的 cycle=3 是轮回 3 次）—— 若还拿 cycle 单独比一档，
   * 自动备份会误判「云端较新」而拒绝覆盖。故这里只比 runs，cycle 不再参与比较。 */
  function revRuns(r) {
    if (!r) return 0;
    return Number(r.runs !== undefined && r.runs !== null ? r.runs : r.cycle) || 0;
  }
  function compareRevision(a, b) {
    var ar = revRuns(a), br = revRuns(b);
    if (ar && br && ar !== br) return ar - br;
    if (a.seq && b.seq && a.seq !== b.seq) return a.seq - b.seq;
    return (a.savedAt || 0) - (b.savedAt || 0);
  }
  /* 云存档推送核心（2026-10-27）：手动上传与自动备份**共用这一份**。
   * 只有 `silent` 决定要不要动面板状态 —— 自动备份失败绝不能弹提示打扰玩家。
   * ⚠️ 冷却 key 是共享的（平台按账号限流，不是按按钮），所以自动备份成功后
   *    玩家紧接着手动点「上传」会被挡 60 秒，那是**正确**的（TapTap 确实拒）。 */
  function pushCloud(silent) {
    if (uploadInFlight) return Promise.reject(new Error(tr('save.taptap.upload.in_progress', null,
      '已有云存档上传正在进行')));
    var objects, bundle, filePath;
    try {
      objects = cloudObjects(); bundle = currentBundle(); filePath = objects.base + '/' + CLOUD_FILE;
    } catch (e) {
      return Promise.reject(e);
    }
    var now = Date.now(), ls = localStore(), savedAt = 0;
    try { savedAt = Number(ls && ls.getItem(CLOUD_COOLDOWN_KEY)) || 0; } catch (e) {}
    savedAt = Math.max(savedAt, lastUploadAt);
    /* ⚠️ 2026-10-28 冷却从 60s 放宽到 70s：官方 createArchive 文档写明
     *   「createArchive 和 updateArchive 限制一分钟一次」，60 秒正好卡在边界上 ——
     *   玩家在第 60.0 秒点第二次时，平台很可能仍判超频（400001）。
     *   10 秒余量不影响体感，但能消掉这条边界失败。 */
    if (now - savedAt < 70000) {
      var wait = tr('save.taptap.upload.rate_limited', {
        waitSeconds: Math.ceil((70000 - (now - savedAt)) / 1000)
      }, 'TapTap 限制每分钟最多上传一次，请约 {waitSeconds} 秒后重试。');
      if (!silent) setStatus(wait, true);
      return Promise.reject(new Error(wait));
    }
    if (!silent) {
      setBusy(true);
      setStatus(tr('save.taptap.upload.checking', null, '正在写入 TapTap 本地文件并检查云端存档…'));
    }
    uploadInFlight = true;
    return callApi(objects.fs, 'writeFile', { filePath: filePath, data: JSON.stringify(bundle), encoding: 'utf8' })
      .then(function () { return archiveList(objects.cloud); })
      .then(function (all) {
        var archives = all.filter(function (item) {
          return archiveName(item) === CLOUD_NAME || archiveName(item) === CLOUD_PREVIOUS;
        });
        archives.sort(function (a, b) {
          var diff = compareRevision(archiveExtra(b), archiveExtra(a));
          return diff || Number(b.modifiedTime || 0) - Number(a.modifiedTime || 0);
        });
        var newest = archives[0] || null;
        /* 每次只上传一槽：新档写入旧槽，另一槽留下上一版，满足每分钟一次限制。 */
        var archive = archives.length > 1 ? archives[archives.length - 1] : null;
        var targetName = archive ? archiveName(archive)
          : (archives.length ? (archiveName(newest) === CLOUD_NAME ? CLOUD_PREVIOUS : CLOUD_NAME) : CLOUD_NAME);
        /* ── 防倒退守卫（2026-10-28 从严）──────────────────────────
         * 【它防的事故】手机 A 玩到 5 小时（云端 5h）→ 换手机 B（本地还存着 3h 旧档）
         *   → 启动只读本地、不查云 → 30 秒后自动上传 3h → **云端 5h 被 3h 覆盖**
         *   → 回手机 A 也变 3h，那份真档永久没了。
         * 【原判据为什么不够】旧版是「云端 ≥ 600s 且 本地×3 ≤ 云端」，只能挡 10 倍量级；
         *   3h vs 5h 这种**同量级倒退**实测直接放行（`tmp/_cdp_cloudoverwrite.mjs`：UPLOADED）。
         * 【现判据】一律不许倒退：云端比本地多 60 秒以上就跳过。
         *   留 60 秒容忍是因为刚恢复云端档时两边会差几个 tick。
         * ⚠️ 只拦自动备份（silent）。手动上传是玩家明确意图（他可能真想用这份覆盖云端），放行。 */
        if (silent && newest) {
          var localRevision = revisionOf(bundle), cloudRevision = archiveExtra(newest);
          var cloudPlay = Number(newest.playtime
            || (newest.archiveMetaData && newest.archiveMetaData.playtime) || 0) || 0;
          var localPlay = Math.max(0, Math.floor((bundle.save.run && bundle.save.run.t) || 0));
          if (compareRevision(cloudRevision, localRevision) > 0
              || (!cloudRevision.seq && cloudPlay > localPlay + 60)) {
            throw new Error(tr('save.taptap.upload.newer_cloud', null,
              '云端存档较新，已停止自动覆盖；请在存档管理中选择使用哪一份'));
          }
        }
        var current = Date.now(); lastUploadAt = current;
        try { if (ls) ls.setItem(CLOUD_COOLDOWN_KEY, String(current)); } catch (e) {}
        var _meta = (SB.game && SB.game.meta) ? SB.game.meta() : null;
        var revision = revisionOf(bundle);
        var metadata = { name: targetName, summary: 'Shellbreak save · ' + dateLabel(current),
          /* extra 官方限 1000 字节；带上局数（runs）是为了面板能显示「第 N 周目」——
           * 2026-11-06 起 cycle 只数合格轮回，不能再拿来当「第几局」显示。老包没有 runs，
           * 读侧回落 cycle，展示层口径与旧面板一致。 */
          extra: JSON.stringify({ format: FORMAT, version: FORMAT_VERSION,
            cycle: revision.cycle, runs: revision.runs, seq: revision.seq, savedAt: revision.savedAt,
            /* 2026-10-29：诊断摘要随云档走。本机三处（localStorage / tap.setStorage /
             * tapfile）是同生共死的，云端这条 metadata 是**唯一跨设备**还能带出来的证据：
             * 玩家换机或重装后，`getArchiveList` 仍能把这段读回来显示在面板上。
             * ⚠️ 官方 extra 上限 1000 字节，diagBrief 约 90 字符，留足余量。 */
            d: (SB.store && SB.store.diagBrief) ? String(SB.store.diagBrief()).slice(0, 240) : '' }),
          playtime: Math.max(0, Math.floor((SB.game.run() && SB.game.run().t) || 0)) };
        var options = { archiveMetaData: metadata, archiveFilePath: filePath };
        if (archive && archive.uuid) options.archiveUUID = archive.uuid;
        return callApi(objects.cloud, archive ? 'updateArchive' : 'createArchive', options);
      }).then(function (result) { uploadInFlight = false; return result; },
        function (error) { uploadInFlight = false; throw error; });
  }
  function uploadCloud() {
    pushCloud(false).then(function () {
      setBusy(false); setStatus(tr('save.taptap.upload.success', null, 'TapTap 云存档上传成功。'));
    }, function (e) {
      setBusy(false); setStatus(tr('save.cloud.upload_failed', { error: errorText(e) }, '云存档上传失败：{error}'), true);
    });
  }

  /* 自动云备份（2026-10-27，玩家报「存档没了」的根治项）。
   * 原先云存档**纯手动**：玩家不点按钮，云端永远是空的 ⇒ 本地一丢就救不回来。
   * 这里每 30 秒检查一次，满足条件就静默推一份上去。
   * 触发条件（全部满足）：
   *   ① TapTap 小游戏环境（cloudAvailable）—— 浏览器/回归环境直接跳过；
   *   ② 距上次尝试 ≥ AUTO_GAP_MS（5 分钟；平台限流是每分钟 1 次，放宽到 5 分钟够安全）；
   *   ③ 游戏内时间往前进过整分钟（进度没变就不重复传，省调用也省玩家流量）。 */
  var AUTO_GAP_MS = 75 * 1000;
  var autoState = { lastTryAt: 0, lastOkAt: 0, lastError: '', failCount: 0,
    lastMark: '', urgent: false, inFlight: false };
  function autoCloudPump() {
    if (busy || autoState.inFlight) return;  // 手动操作或上一笔上传进行中
    if (!cloudAvailable()) return;           // 非 TapTap 环境：静默跳过，不报错
    var s = null;
    try { s = SB.game && SB.game.run ? SB.game.run() : null; } catch (e) { return; }
    /* ⚠️ 2026-11-03：原先写「破壳未结算时是过渡态，跳过上传」。现在破壳后 broken 长期为真
     *   ⇒ 这条会让破壳后的 ERA10 进度**永远不上云**，跨设备就丢。破壳不再是过渡态。 */
    if (!s) return;
    var now = Date.now();
    if (now - autoState.lastTryAt < AUTO_GAP_MS) return;
    var m = SB.game && SB.game.meta ? SB.game.meta() : null;
    /* 去重键用局数（runs）而不是 cycle：2026-11-06 起 cycle 在软重置后不变，同一 cycle 下
     * 换局不会触发上传。第二分量（nativeRevision / 墙钟分钟）本来就能兜住，但主键正确更省事。 */
    var mark = String((m && (m.runs === undefined ? m.cycle : m.runs)) || 0) + ':'
      + String((SB.store && SB.store.nativeRevision && SB.store.nativeRevision()) || Math.floor((s.t || 0) / 60));
    if (!autoState.urgent && mark === autoState.lastMark && autoState.lastOkAt) return;
    autoState.lastTryAt = now;
    autoState.inFlight = true;
    pushCloud(true).then(function () {
      autoState.lastOkAt = Date.now(); autoState.lastMark = mark;
      autoState.lastError = ''; autoState.failCount = 0; autoState.urgent = false;
    }, function (e) {
      autoState.lastError = errorText(e); autoState.failCount++;
    }).then(function () {
      autoState.inFlight = false;
    });
  }
  function backupSoon() { autoState.urgent = true; autoCloudPump(); }
  function autoCloudStatus() {
    return { lastOkAt: autoState.lastOkAt, lastError: autoState.lastError, failCount: autoState.failCount };
  }
  /* 游戏内时长 → 「3h20m」（2026-10-28）：本地与云端对比要用同一种写法，
   * 否则玩家得自己把「11980 秒」和「3 小时 19 分」对上号。 */
  function playtimeText(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    if (s < 60) return tr('save.time.duration.seconds', { count: s }, '{count} 秒');
    var m = Math.floor(s / 60);
    if (m < 60) return tr('save.time.duration.minutes', { count: m }, '{count} 分钟');
    var h = Math.floor(m / 60), rm = m % 60;
    /* 整点也补 00m：与云端的「1h30m」并排时不补会显得缺一位。 */
    return tr('save.time.duration.hours_minutes', { hours: h, minutesPadded: String(rm).padStart(2, '0') }, '{hours} 小时 {minutesPadded} 分');
  }
  function agoText(ms) {
    if (!ms) return tr('save.time.ago.not_yet', null, '尚未');
    var d = Date.now() - Number(ms);
    if (!isFinite(d) || d < 0) d = 0;
    var sec = Math.floor(d / 1000);
    var count, unit;
    if (sec < 60) { count = sec; unit = 'seconds'; }
    else if (sec < 3600) { count = Math.floor(sec / 60); unit = 'minutes'; }
    else if (sec < 86400) { count = Math.floor(sec / 3600); unit = 'hours'; }
    else { count = Math.floor(sec / 86400); unit = 'days'; }
    var key = 'save.time.ago.' + unit + (count === 1 ? '.one' : '.other');
    var paramName = unit;
    var params = {}; params[paramName] = count;
    var chineseUnit = unit === 'seconds' ? '秒' : unit === 'minutes' ? '分钟' : unit === 'hours' ? '小时' : '天';
    return tr(key, params, '{' + paramName + '} ' + chineseUnit + '前');
  }
  /* 健康度是否处于「异常」态（写盘被拦或失败都比最后一次成功更晚）。
   * 面板据此加 .error 标红；不作任何自动修复 —— 只让玩家看得见。 */
  function saveHealthBad() {
    var st = (SB.state && SB.state.saveStatus) ? SB.state.saveStatus() : null;
    if (!st) return false;
    return (st.skipAfterOk || 0) > 0 || (st.failAfterOk || 0) > 0;
  }
  /* 存档健康度一行文案（面板底部常显）：
   * ok = 上次成功写盘时间；skip/fail 都意味着「浏览器里的进度比存档新」。 */
  function saveHealthText() {
    var st = (SB.state && SB.state.saveStatus) ? SB.state.saveStatus() : null;
    if (!st) return '';
    var parts = [tr('save.health.last_saved', { elapsed: agoText(st.lastOkAt) }, '上次保存：{elapsed}')];
    var bad = false, why = '';
    /* ⚠️ 用「距上次成功之后的坏次数」判定，不用时间戳比较 —— 两者常落在同一毫秒。 */
    if ((st.failAfterOk || 0) > 0) {
      bad = true;
      why = tr('save.health.write_failed', { error: st.lastError || '未知原因', count: st.failAfterOk }, '存档写入失败：{error}（连续 {count} 次）');
    } else if ((st.skipAfterOk || 0) > 0) {
      bad = true;
      why = tr('save.health.write_blocked', { fieldName: st.lastSkipKey || '未知字段' }, '存档写入被拦下（{fieldName} 数值异常），这局进度没有存上');
    }
    if (bad) parts.push('⚠ ' + why);
    /* 2026-10-29（P0-3）：补位是「部分成功」，不能和上面的整份拒写混为一谈，
     * 也不能标红 —— 玩家看到红色「存档失败」会以为全废了，实际只有那一个资源没涨。 */
    if ((st.patchCount || 0) > 0 && !bad) {
      var resourceName = SB.i18n && SB.i18n.resourceName
        ? SB.i18n.resourceName(st.lastPatchKey, st.lastPatchKey || '某项资源') : (st.lastPatchKey || '某项资源');
      parts.push(tr('save.health.resource_repaired', { resourceName: resourceName }, '资源 {resourceName} 数值异常，已用上次记录值补位（其余进度正常保存）'));
    }
    var au = autoCloudStatus();
    /* ⚠️ 2026-10-28：云端**备份时间**从这里移走了 —— 顶部新增的「本地 / 云端」对比块
     *   用的是云端真实 modifiedTime，而这里是本次会话的内存值（刚启动永远是「尚未」）。
     *   两处并存会互相打脸（顶部「12 分钟前备份」vs 底部「云端备份：尚未」）。
     *   这里只留「上次云备份失败」，那是内存态才有的信息，别处拿不到。 */
    if (cloudAvailable() && au.lastError) parts.push('⚠ 上次云备份失败：' + au.lastError);
    return parts.join(' · ');
  }
  /* ── 本地 / 云端对比（2026-10-28 用户「按 A 做」）──────────────────────
   * 【要解决的问题】本地有档时启动**完全不读云**，所以玩家根本不知道云端还有另一份。
   *   换设备后本地那份可能是旧的，云端才是新的（或反之），但界面上没有任何入口让他判断。
   * 【方案 A】不弹窗、不打扰：在存档管理面板顶部并排摆「本地 / 云端」的周目·时长·时间，
   *   不一致时多一行提示，下面两个按钮让玩家自己决定谁覆盖谁。
   * ⚠️ 全部只读。没有任何一条路径会因为「打开面板」而改写存档。 */
  function localDigest() {
    var s = null, m = null;
    try { s = SB.game && SB.game.run ? SB.game.run() : null; } catch (e) {}
    try { m = SB.game && SB.game.meta ? SB.game.meta() : null; } catch (e) {}
    var at = 0;
    try { at = Number(rawLocal(CFG.SAVE_AT_KEY)) || 0; } catch (e) {}
    return {
      playtime: Math.max(0, Math.floor((s && s.t) || 0)),
      /* runs = 局数（第几周目）。2026-11-06 起 meta.cycle 只数合格轮回，不能再当「第几局」
       * 显示；老档无 runs 时回落 cycle（历史上 cycle 就是局数）。 */
      runs: (m && (m.runs === undefined || m.runs === null ? m.cycle : m.runs)) || 1,
      savedAt: at
    };
  }
  /* 云端存档摘要。任何失败都 resolve 成 {ok:false}，面板据此降级显示，绝不抛错。 */
  function cloudDigest() {
    return new Promise(function (resolve) {
      if (!cloudAvailable()) return resolve({ ok: false, reason: 'env' });
      var objects;
      try { objects = cloudObjects(); } catch (e) { return resolve({ ok: false, reason: 'env' }); }
      findOurArchive(objects.cloud).then(function (archive) {
        if (!archive) return resolve({ ok: false, reason: 'none' });
        var extra = {};
        try { extra = JSON.parse(archive.extra || '{}') || {}; } catch (e) {}
        resolve({
          ok: true,
          playtime: Number(archive.playtime) || 0,
          modifiedTime: Number(archive.modifiedTime) || 0,   /* 官方字段：秒级 */
          /* runs = 局数（2026-11-06）：优先读 extra.runs，老包只有 extra.cycle（那时 cycle 就是
           * 局数）⇒ 回落它，展示口径与旧面板一致。 */
          runs: Number(extra.runs !== undefined && extra.runs !== null ? extra.runs : extra.cycle) || 0,
          /* 2026-10-29：上传时塞进 extra 的诊断摘要（见 pushCloud）。本机三处全空时
           * （重装 / 换机 / 被清缓存），这是**唯一**还能看到「上次是怎么丢的」的地方。 */
          diag: String(extra.d || ''),
          size: Number(archive.saveSize) || 0,
          uuid: archive.uuid || ''
        });
      }).catch(function (e) { resolve({ ok: false, reason: errorText(e) }); });
    });
  }
  function digestLine(d, cloud) {
    var parts = [];
    if (d.runs) parts.push(tr('save.digest.cycle', { cycleNumber: d.runs }, '第 {cycleNumber} 周目'));
    parts.push(playtimeText(d.playtime));
    /* 本地是「保存」、云端是「备份」—— 两个动词不能混用，否则玩家会以为自己刚存过云端。 */
    if (d.at) parts.push(tr(cloud ? 'save.digest.cloud_backup' : 'save.digest.local_saved',
      { timeAgo: agoText(d.at) }, cloud ? '云端备份：{timeAgo}' : '本地保存：{timeAgo}'));
    return parts.join(' · ');
  }
  function cloudCompareHTML() {
    var ok = cloudAvailable();
    if (!ok) return '';
    return '<div class="cloud-compare" id="cloudCompare">' +
      '<div class="cc-row"><i class="cc-tag local">' + tr('save.cloud.compare.local', null, '本地') + '</i><span class="cc-body" id="ccLocal">—</span></div>' +
      '<div class="cc-row"><i class="cc-tag cloud">' + tr('save.cloud.compare.cloud', null, '云端') + '</i><span class="cc-body" id="ccCloud">' +
        tr('save.cloud.compare.loading', null, '读取中…') + '</span></div>' +
      '<div class="cc-hint" id="ccHint"></div>' +
      '<div class="cc-actions">' +
        '<button type="button" class="btn" id="ccUseLocal"' + (ok ? '' : ' disabled') + '>' + tr('save.cloud.compare.use_local', null, '用本地覆盖云端') + '</button>' +
        '<button type="button" class="btn" id="ccUseCloud"' + (ok ? '' : ' disabled') + '>' + tr('save.cloud.compare.use_cloud', null, '用云端覆盖本地') + '</button>' +
      '</div></div>';
  }
  function fillCloudCompare() {
    var lc = document.getElementById('ccLocal');
    if (!lc) return;                       /* 面板已关闭 */
    var local = localDigest();
    lc.textContent = digestLine({ runs: local.runs, playtime: local.playtime, at: local.savedAt });
    var hint = document.getElementById('ccHint');
    var btnLocal = document.getElementById('ccUseLocal');
    var btnCloud = document.getElementById('ccUseCloud');
    cloudDigest().then(function (cloud) {
      var node = document.getElementById('ccCloud');
      if (!node) return;                   /* 异步回来时面板已被关掉 */
      if (!cloud.ok) {
        node.textContent = cloud.reason === 'none'
          ? tr('save.cloud.none', null, '还没有云存档')
          : tr('save.cloud.read_failed.short', null, '读取失败');
        /* 云端没档时「用本地覆盖云端」仍然有意义 —— 那等于 createArchive 建第一份。
         * 只有「用云端覆盖本地」必须禁用（没东西可下）。 */
        if (btnCloud) btnCloud.disabled = true;
        if (hint) hint.textContent = cloud.reason === 'none'
          ? tr('save.cloud.create_hint', { backupIntervalSeconds: AUTO_GAP_MS / 1000 }, '上传一次即可创建云存档，之后约每 {backupIntervalSeconds} 秒自动备份。') : '';
        return;
      }
      node.textContent = digestLine({
        runs: cloud.runs, playtime: cloud.playtime,
        at: cloud.modifiedTime ? cloud.modifiedTime * 1000 : 0
      }, true);
      if (btnLocal) btnLocal.disabled = false;
      if (btnCloud) btnCloud.disabled = false;
      if (!hint) return;
      var diff = cloud.playtime - local.playtime;
      /* 阈值 60 秒：小于这个数就是同一份档的正常 tick 漂移，提示「不一致」只会让人困惑。 */
      if (Math.abs(diff) <= 60) {
        hint.textContent = tr('save.cloud.compare.equal', null, '两边进度基本一致。');
        hint.className = 'cc-hint';
      } else if (diff > 0) {
        hint.textContent = tr('save.cloud.compare.cloud_ahead', { duration: playtimeText(diff) }, '云端比本地多 {duration}（本地这份更旧）');
        hint.className = 'cc-hint warn';
      } else {
        hint.textContent = tr('save.cloud.compare.local_ahead', { duration: playtimeText(-diff) }, '本地比云端多 {duration}（云端那份更旧）');
        hint.className = 'cc-hint warn';
      }
      /* 本机没有本地进度（刚重装 / 换机 / 被清缓存）时，把云档带回的上一会话诊断亮出来：
       * 这是丢档现场唯一还能自证的线索，也是让玩家能一键复制发给我们。 */
      if (hint && cloud.diag && !local.savedAt && !local.playtime) {
        hint.textContent = tr('save.cloud.diag.returned', { diagnostics: cloud.diag }, '云端带回上次诊断：{diagnostics}');
        hint.className = 'cc-hint warn';
      }
    });
  }
  function bindCloudCompare() {
    var useLocal = document.getElementById('ccUseLocal');
    var useCloud = document.getElementById('ccUseCloud');
    if (useLocal) useLocal.onclick = function () {
      /* 手动上传走 pushCloud(false)：会绕开「不许倒退」守卫（那是给自动备份的），
       * 但仍然受 70 秒平台频控约束 —— 被挡时把平台原话交给玩家看。 */
      setBusy(true); setStatus(tr('save.cloud.uploading_local', null, '正在用本地存档覆盖云端…'));
      pushCloud(false).then(function () {
        setBusy(false); setStatus(tr('save.cloud.uploaded_local', null, '云端已更新为本地进度。'));
        fillCloudCompare();
      }, function (e) { setBusy(false); setStatus(tr('save.cloud.upload_failed', { error: errorText(e) }, '覆盖失败：{error}'), true); });
    };
    if (useCloud) useCloud.onclick = function () {
      if (busy) return;
      downloadCloud();                     /* 复用现有确认流程（会先备份本地再覆盖） */
    };
  }

  function downloadCloud() {
    var objects;
    try { objects = cloudObjects(); } catch (e) {
      setStatus(tr('save.cloud.read_failed', { error: errorText(e) }, '云存档读取失败：{error}'), true);
      return;
    }
    setBusy(true); setStatus(tr('save.cloud.searching', null, '正在查找 TapTap 云存档…'));
    findOurArchive(objects.cloud).then(function (archive) {
      if (!archive) {
        setBusy(false);
        setStatus(tr('save.cloud.archive.not_found', null,
          '云端没有找到游戏存档；先在 TapTap 小游戏里上传一次即可创建。'), true);
        return;
      }
      if (!archive.uuid || !archive.fileId) {
        setBusy(false);
        setStatus(tr('save.cloud.archive.invalid_id', null,
          '云存档列表缺少 uuid 或 fileId，无法下载。'), true);
        return;
      }
      pendingCloudArchive = { archive: archive, objects: objects };
      setBusy(false);
      var box = document.getElementById('modalBox');
      box.innerHTML = '<h3>' + tr('save.cloud.download.title', null, '下载并覆盖本地？') + '</h3>' +
        '<div class="save-manager-warning">' + tr('save.cloud.restore.confirm.description', null,
          '将从 TapTap 云端下载存档并覆盖这台设备的本地进度。导入前会先备份当前本地存档。此云存档属于当前 TapTap 账号。') + '</div>' +
        '<div class="foot" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="cloudDownloadCancel">'
        + tr('save.action.cancel', null, '取消') + '</button><button type="button" class="btn buy" id="cloudDownloadConfirm">'
        + tr('save.cloud.restore.action', null, '备份并恢复') + '</button></div>';
      document.getElementById('cloudDownloadCancel').onclick = function () { pendingCloudArchive = null; openPanel(); };
      document.getElementById('cloudDownloadConfirm').onclick = restoreCloud;
    }).catch(function (e) {
      setBusy(false);
      setStatus(tr('save.cloud.read_failed', { error: errorText(e) }, '云存档读取失败：{error}'), true);
    });
  }
  /* 覆盖前先把本机这份原样抄一份（面板上承诺过「导入前会先备份当前本地存档」）。
   * 只写两个 backup key，不动主档；失败返回 false，不阻断 —— 主档此时还没被碰。 */
  function backupLocalNow() {
    var ls = localStore();
    if (!ls) return false;
    try {
      var m = ls.getItem(CFG.SAVE_KEY), r = ls.getItem(CFG.RUN_KEY);
      if (m !== null) ls.setItem(CFG.SAVE_BACKUP_KEY, m);
      if (r !== null) ls.setItem(CFG.RUN_BACKUP_KEY, r);
      return true;
    } catch (e) { return false; }
  }
  /* 「用云端覆盖本地」（2026-10-30 改造：不再走 installImportedSave + reload）。
   * 【原来为什么无效】installImportedSave 末尾有一道「原生同步写必须确认」的硬门槛，
   *   而部分真机的 FileSystemManager 没有 writeFileSync ⇒ 那道判据恒 false ⇒
   *   整单回滚 + throw。玩家点完只觉得「按钮没反应」，本机依旧是那份 4 分钟新档。
   * 【现在为什么走 adoptBundle】与启动云端救援**同一条路径**：写盘尽力而为，状态直接
   *   进内存，不 reload。好处有三：① 不依赖 reload（容器里 reload 本身就不稳）；
   *   ② 立刻看得见（22 小时那份当场接管，不用赌重启后还在）；③ 不会形成重载环。
   * ⚠️ 覆盖前仍先备份本机（backupLocalNow），面板上的承诺不能食言。 */
  function restoreCloud() {
    if (!pendingCloudArchive) return;
    pendingCloudArchive = null;
    setBusy(true);
    setStatus(tr('save.cloud.download.progress', null, '正在下载 TapTap 云存档…'));
    restoreFromCloudIfAny(function (cloud) {
      if (!cloud || cloud.status !== 'found' || !cloud.bundle) {
        setBusy(false);
        setStatus(tr('save.cloud.restore.failed', {
          error: (cloud && cloud.error) || tr('save.cloud.download.no_save', null, '没有可用的云存档')
        }, '云存档恢复失败：{error}'), true);
        return;
      }
      backupLocalNow();
      var ok = false;
      try { ok = !!(SB.game && SB.game.adoptBundle && SB.game.adoptBundle(cloud.bundle)); }
      catch (e) {
        setBusy(false);
        setStatus(tr('save.cloud.restore.failed', {
          error: e && e.message ? e.message : String(e)
        }, '云存档覆盖失败：{error}'), true);
        return;
      }
      setBusy(false);
      if (!ok) {
        setStatus(tr('save.cloud.restore.incomplete', null,
          '云存档覆盖失败：存档不完整，本机进度未改动。'), true);
        return;
      }
      closePanel();
      try {
        if (SB.game && SB.game.log)
          SB.game.log(tr('save.cloud.restore.success', null, '已用 TapTap 云存档覆盖本机进度。'));
      } catch (e) {}
    });
  }
  function showLoadProblem(problems) {
    openPanel();
    var list = [];
    if (problems && problems.meta) list.push(tr('save.load.error.meta', { error: problems.meta.message || '格式无效' }, '跨周目存档读取失败：{error}'));
    if (problems && problems.run) list.push(tr('save.load.error.current_run', { error: problems.run.message || '格式无效' }, '本周目存档读取失败：{error}'));
    var node = document.getElementById('saveManagerStatus');
    if (node) {
      var message = tr('save.load.protected', null, '为保护进度，游戏已暂停且没有创建新档。原始存档已尽力备份到本机；请先导出文件或存档码，再尝试导入备份。');
      node.textContent = message + (list.length ? ' ' + tr('save.load.error.details', { details: list.join('；') }, '详情：{details}') : '');
      node.classList.add('error');
    }
  }
  function showRecoveryPending(message) {
    openPanel();
    var node = document.getElementById('saveManagerStatus');
    if (!node) return;
    var isEnglish = !!(SB.i18n && SB.i18n.getLocale && SB.i18n.getLocale() === 'en-US');
    node.textContent = tr('save.load.recovery.paused', null, '为保护旧档，已暂停开新局。')
      + (isEnglish || !message ? '' : message);
    node.classList.add('error');
    var retry = document.createElement('button');
    retry.type = 'button'; retry.className = 'btn';
    retry.textContent = tr('save.action.retry_load', null, '重新检查存档');
    retry.onclick = function () { root.location.reload(); };
    node.appendChild(retry);
    /* 逃生出口（2026-10-29）：暂停开新局是为了**不覆盖旧档**，不是要把玩家永久关在
     *   恢复界面外面 —— 云接口长期抽风的机器上，上面那颗「重新检查」会一直失败。
     *   这里给一条显式的、要点两次的路：第一次只是把按钮改成确认态，第二次才真开新局。
     *   ⚠️ 只在「一局都还没起来」时可用（SB.game.forceFreshBoot 自己会拒绝 S 非空）；
     *     暂停期间本机三处都不会被写，所以此刻开新局覆盖不到任何「我们还没看到的」档。 */
    var fresh = document.createElement('button');
    fresh.type = 'button'; fresh.className = 'btn';
    fresh.textContent = tr('save.action.confirm_fresh_start', null, '确认没有旧档，开新局');
    var armed = false;
    fresh.onclick = function () {
      if (!armed) {
        armed = true;
        fresh.textContent = tr('save.action.confirm_fresh_start.armed', null, '再点一次确认（会以新周目开始，旧档将不再尝试找回）');
        return;
      }
      var started = false;
      try { started = !!(SB.game && SB.game.forceFreshBoot && SB.game.forceFreshBoot()); } catch (e) { started = false; }
      if (!started) { fresh.textContent = tr('save.action.fresh_start_failed', null, '开新局失败，请重新启动游戏'); return; }
      closePanel();
    };
    node.appendChild(fresh);
  }
  /* ── 启动时的云端救援（2026-10-28）──────────────────────────────────
   * 【为什么必须有它】本机三层（localStorage / tap.setStorage / tapfile://usr）是**同生共死**的：
   *   清缓存、换设备、容器重建会让三处同时消失。云端那份自动备份（autoCloudPump 每 5 分钟）
   *   是唯一跨设备、跨重装还活着的档 —— 但此前启动流程**从不查它**：三处本机都空就直接
   *   判「新玩家」开新档。玩家看到的就是「退出之后存档没了」。
   * 【调用时机】只在 game.boot 判定「本机三处都没有」之后（真·最后一根稻草），
   *   正常读档路径永不触发，所以对老玩家零开销、零延迟。
   * 【为什么**不**再借 installImportedSave】2026-10-28 前的实现复用它，而它末尾是
   *   `location.reload()` —— 那是全应用唯一的自动重载点，也是「无限重载环」的唯一发动机
   *   （详见本函数 then 分支的注释）。现在它只把 bundle 交回 game.adoptBundle 就地接管。
   * ⚠️ 必须带 8 秒超时：云端不响应时不能让玩家卡在启动。game.boot 另有 8 秒兜底，
   *   两层超时保证 boot 一定往前走。
   * ⚠️ 60 秒内只试一次：万一写入后被容器拦住，也不会变成每次启动都拉云端。
   *   ⚠️⚠️ 这个节流键存在 localStorage，而 localStorage 在容器里可能不持久 ⇒ 环里它
   *     也失效。真正的保险是「不再 reload」：只拉一次、只接管到内存，不重载就不会成环。 */
  function restoreFromCloudIfAny(cb) {
    var finished = false;
    function done(result) { if (finished) return; finished = true; cb(result); }
    if (!cloudAvailable()) return done({ status: 'unavailable' });
    var objects;
    try { objects = cloudObjects(); } catch (e) { return done({ status: 'error', error: errorText(e) }); }
    var timer = root.setTimeout(function () { done({ status: 'timeout', error: '云端检查超时' }); }, 8000);
    var tempPath = objects.base + '/shellbreak-cloud-recover.json';
    findOurArchives(objects.cloud).then(function (archives) {
      if (!archives.length) { root.clearTimeout(timer); done({ status: 'absent' }); return; }
      function tryArchive(index) {
        if (index >= archives.length) throw new Error('云端两份存档均无法校验');
        var archive = archives[index];
        if (!archive.uuid || !archive.fileId) return tryArchive(index + 1);
        return callApi(objects.cloud, 'getArchiveData', {
          archiveUUID: archive.uuid, archiveFileId: archive.fileId, targetFilePath: tempPath
        }).then(function (res) {
          return callApi(objects.fs, 'readFile', {
            filePath: (res && res.filePath) || tempPath, encoding: 'utf8'
          });
        }).then(function (fileResult) {
          var text = typeof fileResult.data === 'string'
            ? fileResult.data : textFromBytes(new Uint8Array(fileResult.data));
          return validateBundle(JSON.parse(text));
        }).catch(function () { return tryArchive(index + 1); });
      }
      return tryArchive(0).then(function (bundle) {
        root.clearTimeout(timer);
      /* ⚠️⚠️ 2026-10-28 P0：这里**绝不**再调 installImportedSave —— 它末尾是
       *   `location.reload()`，而那是全应用唯一的自动重载点。
       *   在「localStorage 写进去读不回来」的容器里（正是「退出就没存档」的根因），
       *   它会把启动变成「本机空 → 拉云端 → 写盘 → 重载 → 还是空 → 再拉云端 → …」的
       *   无限重载环；而 meta.seenVersion（更新日志已读）与救援节流键都存在同一个地方
       *   ⇒ 每圈都判「该版本首次进入」⇒ 每圈重弹更新日志、每次点击都被重载打断。
       *   现在只负责「把档交出去」，落盘与接管由 game.adoptBundle 就地完成（不重载）。 */
        done({ status: 'found', source: 'cloud', bundle: bundle });
      });
    }).catch(function (e) {
      root.clearTimeout(timer);
      done({ status: 'error', error: errorText(e) });
    });
  }

  /* 自动云备份定时器只装一次（2026-10-30）：就绪门会在 `tap` 晚到后**重新**调 boot，
   * 那时 cloudAvailable 才第一次为真。没有这道闸，第一次（能力未就绪时）那一段白跑、
   * 第二次才装上；有了闸则可以安全重复调用。 */
  var autoPumpTimer = null;
  function boot() {
    syncPlatformSaveHint();
    var button = document.getElementById('btnSaveManager');
    if (button) button.onclick = openPanel;
    /* 设置栏「立即保存」（2026-10-29）：与存档管理面板里那颗调**同一个函数**。
     * 设置面板里没有状态行，反馈落到紧跟按钮下面的 #saveNowHint 那行小字。 */
    var settingsSaveNow = document.getElementById('btnSettingsSaveNow');
    if (settingsSaveNow) settingsSaveNow.onclick = function () { saveNow(); };
    var settingsManager = document.getElementById('btnSettingsSaveManager');
    if (settingsManager) settingsManager.onclick = openPanel;
    /* 自动云备份（2026-10-27）：**只在 TapTap 小游戏环境装定时器**。
     * 普通浏览器与 e2e 沙箱一律不装 —— 装了 node 沙箱进程不肯退出，回归会挂住。 */
    if (cloudAvailable() && root.setInterval && !autoPumpTimer) {
      autoPumpTimer = root.setInterval(autoCloudPump, 30000);
    }
    var settingsWipe = document.getElementById('btnSettingsWipe');
    if (settingsWipe) settingsWipe.onclick = function () {
      SB.ui.render.confirmPanel({
        title: tr('save.clear.confirm.title', null, '清空存档？'),
        body: '<div class="warnbox">' + escapeHtml(tr('save.clear.confirm.warning', null, '这会删掉全部跨周目进度：轮回点、破层层级、已购增益、科技记录，以及当前这局的一切。')) + '</div>' +
              '<div class="note">' + escapeHtml(tr('save.clear.confirm.irreversible', { cycleNumber: 1 }, '页面会回到第 {cycleNumber} 周目的全新状态。此操作不可撤销。')) + '</div>',
        danger: true,
        requireCheck: tr('save.clear.confirm.checkbox', null, '我明白这会抹掉全部轮回点与破层层级，且无法撤销'),
        ok: tr('save.clear.confirm.action', null, '清空存档'),
        onOk: function () { SB.game.wipeSave(); }
      });
    };
  }

  SB.saveTransfer = { boot: boot, open: openPanel, showLoadProblem: showLoadProblem,
    showRecoveryPending: showRecoveryPending,
    currentBundle: currentBundle, validateBundle: validateBundle,
    /* 2026-10-29：手动「立即保存」（面板按钮 + 设置栏按钮共用；e2e 也直接调它）。 */
    saveNow: saveNow,
    syncPlatformSaveHint: syncPlatformSaveHint,
    /* 2026-10-27 新增：自动云备份与存档健康度（供 UI 与回归直接读/驱动）。 */
    autoCloudPump: autoCloudPump, autoCloudStatus: autoCloudStatus,
    backupSoon: backupSoon,
    saveHealthText: saveHealthText, pushCloud: pushCloud,
    /* 2026-10-29 诊断出口（面板「复制诊断信息」/ 导出的存档文件里都会带上）。 */
    diagnosticsText: diagnosticsText, diagLine: diagLine,
    /* 2026-10-28：启动时云端救援（game.boot 的最后一根稻草）+ 环境探测（供 boot 判断）。 */
    restoreFromCloudIfAny: restoreFromCloudIfAny, cloudAvailable: cloudAvailable };
})(typeof window !== 'undefined' ? window : globalThis);
