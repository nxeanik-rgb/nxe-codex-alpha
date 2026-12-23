// ==UserScript==
// @name         NxE CODEX ALPHA
// @namespace    https://t.me/NxE_OWNER
// @version      1
// @description  XSS-safe, stable userscript with watermark/chart patches, leaderboard & payments customizers
// @match        *://qxbroker.com/*
// @match        *://market-qx.info/*
// @match        *://*.qxbroker.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  // ════════════════════════════════════════════════════════════════
  // CONFIG
  // ════════════════════════════════════════════════════════════════
  const API_BASE = 'https://YOUR-DOMAIN/api.php'; // নিজের HTTPS api.php লিংক বসান
  const STORAGE_KEY = 'twx_license_v5';
  const CHECK_INTERVAL_MS = 60000;
  const HEARTBEAT_FAIL_LIMIT = 3;
  const POLL_INTERVAL_MS = 3500;
  const SILENT_LOGOUT = true;
  const TELEGRAM_USER = '@NxE_OWNER';
  const TELEGRAM_LINK = 'https://t.me/NxE_OWNER';

  // ════════════════════════════════════════════════════════════════
  // HELPERS (XSS-SAFE)
  // ════════════════════════════════════════════════════════════════
  function escapeHTML(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isSafeUrl(url) {
    const s = String(url || '').trim();
    return /^https:\/\//i.test(s) || /^\/[^/]/.test(s);
  }

  // ════════════════════════════════════════════════════════════════
  // ACCESS LEVELS
  // ════════════════════════════════════════════════════════════════
  const FEATURE_PERMISSIONS = {
    full:      { watermarkKiller: true,  liveFeature: true  },
    watermark: { watermarkKiller: true,  liveFeature: false },
    live:      { watermarkKiller: false, liveFeature: true  }
  };

  let _accessLevel = 'full';
  let _features = { watermarkKiller: true, liveFeature: true };
  let _licenseReady = true;
  let _hbFail = 0;
  let _hbTimer = null;

  function setAccessLevel(level) {
    _accessLevel = (level && FEATURE_PERMISSIONS[level]) ? level : 'full';
    _features = Object.assign({}, FEATURE_PERMISSIONS[_accessLevel]);
  }

  function hasFeature(name) {
    if (!_licenseReady) return false;
    return !!_features[name];
  }

  // ════════════════════════════════════════════════════════════════
  // DEVICE ID & API
  // ════════════════════════════════════════════════════════════════
  function getDeviceId() {
    let id = localStorage.getItem('twx_device_id');
    if (!id) {
      const fp = [
        navigator.userAgent,
        navigator.language,
        screen.width + 'x' + screen.height,
        screen.colorDepth,
        new Date().getTimezoneOffset(),
        navigator.hardwareConcurrency || 0,
        navigator.platform || ''
      ].join('|');
      let h = 0;
      for (let i = 0; i < fp.length; i++) {
        h = ((h << 5) - h + fp.charCodeAt(i)) | 0;
      }
      id = 'dev_' + Math.abs(h).toString(36) + '_' + Date.now().toString(36);
      localStorage.setItem('twx_device_id', id);
    }
    return id;
  }

  async function apiCall(action, body) {
    const url = API_BASE + '?action=' + encodeURIComponent(action);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return await res.json();
  }

  function saveLicense(data) { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
  function loadLicense() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function clearLicense() { localStorage.removeItem(STORAGE_KEY); }

  function forceLogout(reason) {
    clearLicense();
    _licenseReady = false;
    console.warn('[TWX] Logged out:', reason, '| Contact:', TELEGRAM_USER);
    if (!SILENT_LOGOUT) {
      alert('License error: ' + reason + '\nContact: ' + TELEGRAM_USER);
    }
  }

  // ════════════════════════════════════════════════════════════════
  // HEARTBEAT
  // ════════════════════════════════════════════════════════════════
  async function heartbeat() {
    if (!API_BASE || API_BASE.includes('YOUR-DOMAIN')) return;
    const lic = loadLicense();
    if (!lic || !lic.token) return;
    try {
      const resp = await apiCall('validate', {
        token: lic.token,
        device_id: lic.device_id || getDeviceId()
      });
      if (!resp || !resp.ok) {
        _hbFail++;
        if (_hbFail >= HEARTBEAT_FAIL_LIMIT) {
          forceLogout((resp && resp.error) || 'License invalid');
        }
      } else {
        _hbFail = 0;
        const newLevel = resp.access_level || 'full';
        if (newLevel !== _accessLevel) {
          setAccessLevel(newLevel);
          lic.access_level = newLevel;
          saveLicense(lic);
          applyFeatures();
        }
      }
    } catch (e) {
      console.log('[TWX] Heartbeat network error:', e.message);
    }
  }

  function startHeartbeat() {
    if (_hbTimer) clearInterval(_hbTimer);
    _hbTimer = setInterval(heartbeat, CHECK_INTERVAL_MS);
  }

  // ════════════════════════════════════════════════════════════════
  // FEATURE A: WATERMARK KILLER (Webpack 99348)
  // ════════════════════════════════════════════════════════════════
  let _watermarkKillerOn = false;
  let _wpRequire = null;
  let _watermarkInterval = null;

  function getWebpackRequire() {
    if (_wpRequire) return _wpRequire;
    if (typeof window.webpackChunk !== 'undefined') {
      try {
        window.webpackChunk.push([
          [Symbol('twx')],
          {},
          function (req) { _wpRequire = req; }
        ]);
      } catch (e) {}
    }
    return _wpRequire;
  }

  function checkAndRemoveWebpackWatermark() {
    if (!hasFeature('watermarkKiller')) return;
    try {
      const req = getWebpackRequire();
      if (!req) return;
      let moduleInstance;
      try { moduleInstance = req('99348').A; } catch (e) {}
      if (moduleInstance && moduleInstance.instance && moduleInstance.instance.demoWatermark) {
        const watermark = moduleInstance.instance;
        if (!watermark.demoWatermark.__qx_patched) {
          watermark.demoWatermark.draw = function () {};
          watermark.demoWatermark.__qx_patched = true;
          if (watermark.forceClear) watermark.forceClear();
          if (watermark.refresh) watermark.refresh();
          if (watermark.render) watermark.render(performance.now());
        }
      }
    } catch (e) {}
  }

  function startWatermarkKiller() {
    if (_watermarkKillerOn) return;
    _watermarkKillerOn = true;
    checkAndRemoveWebpackWatermark();
    if (!_watermarkInterval) {
      _watermarkInterval = setInterval(checkAndRemoveWebpackWatermark, 1500);
    }
  }

  // ════════════════════════════════════════════════════════════════
  // FEATURE B: HIGHCHARTS, CANVAS, CSS & TEXT PATCH
  // ════════════════════════════════════════════════════════════════
  let _liveFeatureOn = false;

  function patchHighcharts() {
    if (!hasFeature('liveFeature')) return;
    const HC = window.Highcharts;
    if (!HC || HC.qx_patched) return;
    HC.qx_patched = true;

    if (HC.Chart && HC.Chart.prototype && HC.Chart.prototype.applyDescription) {
      const origApply = HC.Chart.prototype.applyDescription;
      HC.Chart.prototype.applyDescription = function (key, val) {
        if (val && typeof val.text === 'string' && /demo/i.test(val.text)) {
          val = Object.assign({}, val, { text: '' });
        }
        if (this.options && this.options[key] && typeof this.options[key].text === 'string') {
          if (/demo/i.test(this.options[key].text)) {
            this.options[key] = Object.assign({}, this.options[key], { text: '' });
          }
        }
        return origApply.call(this, key, val);
      };
    }

    if (HC.Chart && HC.Chart.prototype && HC.Chart.prototype.setTitle) {
      const origSetTitle = HC.Chart.prototype.setTitle;
      HC.Chart.prototype.setTitle = function (titleOpts, subOpts, redraw) {
        if (titleOpts && typeof titleOpts.text === 'string' && /demo/i.test(titleOpts.text)) {
          titleOpts = Object.assign({}, titleOpts, { text: '' });
        }
        if (subOpts && typeof subOpts.text === 'string' && /demo/i.test(subOpts.text)) {
          subOpts = Object.assign({}, subOpts, { text: '' });
        }
        return origSetTitle.call(this, titleOpts, subOpts, redraw);
      };
    }

    if (HC.Chart && HC.Chart.prototype && HC.Chart.prototype.init) {
      const origInit = HC.Chart.prototype.init;
      HC.Chart.prototype.init = function (el, options, cb) {
        if (options) {
          if (options.title && /demo/i.test(options.title.text || '')) {
            options.title = Object.assign({}, options.title, { text: '' });
          }
          if (options.subtitle && /demo/i.test(options.subtitle.text || '')) {
            options.subtitle = Object.assign({}, options.subtitle, { text: '' });
          }
        }
        return origInit.call(this, el, options, cb);
      };
    }

    if (Array.isArray(HC.charts)) {
      HC.charts.forEach(chart => {
        if (!chart) return;
        try {
          let needsUpdate = false;
          const titleUpdate = {}, subUpdate = {};
          if (chart.options && chart.options.title && /demo/i.test(chart.options.title.text || '')) {
            titleUpdate.text = ''; needsUpdate = true;
          }
          if (chart.options && chart.options.subtitle && /demo/i.test(chart.options.subtitle.text || '')) {
            subUpdate.text = ''; needsUpdate = true;
          }
          if (needsUpdate) chart.setTitle(titleUpdate, subUpdate, false);
        } catch (e) {}
      });
    }

    if (HC.SVGRenderer && HC.SVGRenderer.prototype && HC.SVGRenderer.prototype.text) {
      const origText = HC.SVGRenderer.prototype.text;
      HC.SVGRenderer.prototype.text = function (str, ...rest) {
        if (hasFeature('liveFeature') && typeof str === 'string') str = str.replace(/demo/ig, '');
        return origText.call(this, str, ...rest);
      };
    }
  }

  let _hc = window.Highcharts;
  try {
    Object.defineProperty(window, 'Highcharts', {
      configurable: true,
      get() { return _hc; },
      set(val) { _hc = val; if (_hc) patchHighcharts(); }
    });
  } catch (e) {}

  function removeWatermarkFromDOM() {
    if (!hasFeature('liveFeature')) return;
    document.querySelectorAll('.highcharts-subtitle, .highcharts-title').forEach(el => {
      if (/demo/i.test(el.textContent || '')) {
        el.querySelectorAll('tspan').forEach(ts => { if (ts.textContent !== '') ts.textContent = ''; });
        el.style.cssText = 'display:none!important;opacity:0!important;visibility:hidden!important;';
      }
    });
    document.querySelectorAll('.highcharts-root text, .highcharts-container text, [id*="highcharts"] text, svg text').forEach(el => {
      const txt = el.textContent || '';
      if (/^\s*demo\s*$/i.test(txt) || /d\s*e\s*m\s*o/i.test(txt)) {
        el.querySelectorAll('tspan').forEach(ts => { if (ts.textContent !== '') ts.textContent = ''; });
        el.style.cssText = 'display:none!important;opacity:0!important;';
      }
    });
  }

  function injectCSS() {
    if (!hasFeature('liveFeature')) return;
    if (document.getElementById('qx-style-v5')) return;
    const s = document.createElement('style');
    s.id = 'qx-style-v5';
    s.textContent = `
      .highcharts-subtitle, .highcharts-title,
      g.highcharts-subtitle, g.highcharts-title,
      text.highcharts-subtitle, text.highcharts-title {
        display: none !important; opacity: 0 !important; visibility: hidden !important;
      }
      .watermark, .demo-watermark,
      [class*="watermark" i],
      [class*="demo" i][class*="overlay" i],
      [class*="trial" i],
      [id*="watermark" i],
      [id*="demo" i] {
        display: none !important; opacity: 0 !important;
        visibility: hidden !important; pointer-events: none !important;
      }
      .h5aTJ > svg.icon-academic { display: none !important; }
      .v2KPX.X6PB5, .v2KPX, .lTzTl {
        color: #05cd54 !important; font-size: 11px !important;
        font-weight: 700 !important; line-height: 1 !important;
        margin: 0 !important; padding: 0 !important;
      }
    `;
    (document.head || document.documentElement).appendChild(s);
  }

  // ── NxE Canvas patch (new Quotex SVG/canvas chart) ──
(function initNxECanvasPatch() {
  if (window.__nxeCanvasPatched) return;
  window.__nxeCanvasPatched = true;
  // ── NxE canvas patch (self-invoking, no separate function) ──
(function () {
  if (window.__nxeCanvasPatched) return;
  window.__nxeCanvasPatched = true;
  var _origGC = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type) {
    var ctx = _origGC.apply(this, arguments);
    if (!ctx || ctx.__nxePatched) return ctx;
    if (type === '2d') {
      ctx.__nxePatched = true;
      var _fill = ctx.fillText.bind(ctx);
      var _stroke = ctx.strokeText.bind(ctx);
      var _measure = ctx.measureText.bind(ctx);
      var _fix = function (t) { return (typeof t === 'string') ? t.replace(/demo/ig, 'LIVE') : t; };
      ctx.fillText = function (t, x, y, mw) {
        if (mw !== undefined) return _fill(_fix(t), x, y, mw);
        return _fill(_fix(t), x, y);
      };
      ctx.strokeText = function (t, x, y, mw) {
        if (mw !== undefined) return _stroke(_fix(t), x, y, mw);
        return _stroke(_fix(t), x, y);
      };
      ctx.measureText = function (t) { return _measure(_fix(t)); };
    }
    return ctx;
  };
})();
})();

  function replaceTextNodesLive(root) {
    if (!root || !hasFeature('liveFeature')) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('#qx-lb-popup, #qx-pay-popup, #twx-quick-bar')) return NodeFilter.FILTER_REJECT;
        const t = p.tagName;
        if (t === 'SCRIPT' || t === 'STYLE' || t === 'INPUT' || t === 'TEXTAREA') return NodeFilter.FILTER_REJECT;
        return /demo/i.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    const nodes = [];
    let n;
    while ((n = w.nextNode())) nodes.push(n);
    nodes.forEach(node => {
      const nextVal = node.nodeValue.replace(/demo/ig, 'LIVE');
      if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
    });
  }

  // ── Plane / Pro / VIP Icon ──
  const ICON_PLANE = 'https://i.ibb.co.com/hxz03p55/102407-optimized.png';
  const ICON_PRO   = 'https://i.ibb.co.com/0jSn5nt8/103083-optimized.png';
  const ICON_VIP   = 'https://i.ibb.co.com/VcRTyQ0Y/103055-optimized.png';

  function applyIcon() {
    if (!hasFeature('liveFeature')) return;
    let currentBalance = 0;
    document.querySelectorAll('.v2KPX.X6PB5, .v2KPX, .lTzTl, [class*="balance"]').forEach(el => {
      const txt = el.textContent || '';
      if (/[0-9]/.test(txt)) {
        const val = parseFloat(txt.replace(/[^0-9.-]+/g, ''));
        if (!isNaN(val) && val > currentBalance) currentBalance = val;
      }
    });
    const iconUrl = currentBalance >= 10000 ? ICON_VIP : currentBalance >= 5000 ? ICON_PRO : ICON_PLANE;
    document.querySelectorAll('.h5aTJ').forEach(container => {
      let img = container.querySelector('#twx-status-icon');
      if (!img) {
        img = document.createElement('img');
        img.id = 'twx-status-icon';
        img.alt = 'Status';
        img.style.cssText = 'width:18px;height:18px;object-fit:contain;vertical-align:middle;';
        container.prepend(img);
      }
      if (img.src !== iconUrl) img.src = iconUrl;
    });
  }

  // ════════════════════════════════════════════════════════════════
  // LEADERBOARD CUSTOMIZER
  // ════════════════════════════════════════════════════════════════
  let _lbPopupEl = null;
  let _lbStyleEl = null;
  let _lbSettings = {
    mode: 'profit',
    balance: '1000.00',
    position: '1',
    name: '93464307',
    progress: '100',
    flag: 'bd',
    avatarType: 'default',
    avatarUrl: '',
    intervalMinutes: '60'
  };

  function loadLeaderboardSettings() {
    try {
      const raw = localStorage.getItem('twx_lb_settings');
      if (raw) _lbSettings = Object.assign({}, _lbSettings, JSON.parse(raw));
    } catch (e) {}
  }
  function saveLeaderboardSettings() {
    localStorage.setItem('twx_lb_settings', JSON.stringify(_lbSettings));
  }
  function canShowLeaderboardPopup() {
    const last = parseInt(localStorage.getItem('twx_lb_last_shown') || '0', 10);
    const intervalMs = (parseInt(_lbSettings.intervalMinutes, 10) || 60) * 60000;
    return (Date.now() - last) >= intervalMs;
  }
  function markShownNow() {
    localStorage.setItem('twx_lb_last_shown', String(Date.now()));
  }

  function safeUpdateFlag(container, flagCode) {
    if (!container) return;
    const svg = container.querySelector('svg[class*="flag-"]');
    if (!svg) return;
    const safeCode = String(flagCode || 'bd').toLowerCase().replace(/[^a-z]/g, '') || 'bd';
    const newClass = `flag-${safeCode}`;
    Array.from(svg.classList).forEach(c => {
      if (c.startsWith('flag-') && c !== newClass) svg.classList.remove(c);
    });
    if (!svg.classList.contains(newClass)) svg.classList.add(newClass);
    const expectedAria = `Flag ${safeCode.toUpperCase()}`;
    if (svg.getAttribute('aria-label') !== expectedAria) svg.setAttribute('aria-label', expectedAria);
    const useTag = svg.querySelector('use');
    if (useTag) {
      const expectedHref = `/profile/images/flags.svg#flag-${safeCode}`;
      if (useTag.getAttribute('href') !== expectedHref) useTag.setAttribute('href', expectedHref);
    }
  }

  function applyLeaderboardCustomization() {
    if (!_licenseReady || !_features.liveFeature || _accessLevel === 'watermark') return;

    const balanceContainer = document.querySelector('.Bsca8 .ord28');
    if (balanceContainer) {
      const mode = _lbSettings.mode;
      const rawBalance = String(_lbSettings.balance).replace(/[^0-9.]/g, '');
      const num = parseFloat(rawBalance) || 0;
      const formattedNum = num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      let targetText = '$0.00';
      let targetColor = '#12A75E';
      if (mode === 'zero' || num === 0) {
        targetText = '$0.00'; targetColor = '#12A75E';
      } else if (mode === 'profit') {
        targetText = '$' + formattedNum; targetColor = '#12A75E';
      } else if (mode === 'loss') {
        targetText = formattedNum + '$'; targetColor = '#F15344';
      }

      if (balanceContainer.textContent !== targetText) balanceContainer.textContent = targetText;
      if (balanceContainer.style.color !== targetColor) balanceContainer.style.color = targetColor;
    }

    safeUpdateFlag(document.querySelector('.d6ijp'), _lbSettings.flag);

    const nameContainer = document.querySelector('.d6ijp p');
    if (nameContainer) {
      const nm = String(_lbSettings.name || '93464307').trim().replace(/^#/, '');
      if (nameContainer.textContent !== nm) nameContainer.textContent = nm;
    }

    const posEl = document.querySelector('.Bsca8 .pos, [class*="position"]');
    if (posEl && _lbSettings.position) {
      const pTxt = '#' + String(_lbSettings.position).replace(/^#/, '');
      if (posEl.textContent !== pTxt) posEl.textContent = pTxt;
    }

    const progBar = document.querySelector('.Bsca8 [class*="progress"] > div');
    if (progBar && _lbSettings.progress !== undefined) {
      const pct = Math.max(0, Math.min(100, parseFloat(_lbSettings.progress) || 0));
      progBar.style.width = pct + '%';
    }

    if (_lbSettings.avatarType === 'custom' && isSafeUrl(_lbSettings.avatarUrl)) {
      const avatarImg = document.querySelector('.d6ijp img, .Bsca8 img');
      if (avatarImg && avatarImg.src !== _lbSettings.avatarUrl) {
        avatarImg.src = _lbSettings.avatarUrl;
      }
    }
  }

  function showLeaderboardPopup(force) {
    if (_accessLevel === 'watermark') return;
    if (!force && !canShowLeaderboardPopup()) return;
    markShownNow();

    if (_lbPopupEl) { _lbPopupEl.remove(); _lbPopupEl = null; }
    if (_lbStyleEl) { _lbStyleEl.remove(); _lbStyleEl = null; }

    loadLeaderboardSettings();
    let currentMode = _lbSettings.mode || 'profit';

    _lbPopupEl = document.createElement('div');
    _lbPopupEl.id = 'qx-lb-popup';
    _lbPopupEl.innerHTML = `
      <div class="qx-lb-bg"></div>
      <div class="qx-lb-box">
        <div class="qx-lb-header">
          <h3>Customize Leaderboard (${escapeHTML(TELEGRAM_USER)})</h3>
          <button id="qx-lb-close" type="button">✕</button>
        </div>
        <div class="qx-lb-row">
          <label>Mode</label>
          <div class="qx-lb-modes">
            <button type="button" data-mode="profit" class="qx-mode-btn ${currentMode === 'profit' ? 'active' : ''}">Profit</button>
            <button type="button" data-mode="loss" class="qx-mode-btn ${currentMode === 'loss' ? 'active' : ''}">Loss</button>
            <button type="button" data-mode="zero" class="qx-mode-btn ${currentMode === 'zero' ? 'active' : ''}">Zero</button>
          </div>
        </div>
        <div class="qx-lb-row"><label>Balance</label><input type="text" id="qx-lb-balance" value="${escapeHTML(_lbSettings.balance)}"></div>
        <div class="qx-lb-row"><label>Your Position</label><input type="text" id="qx-lb-position" value="${escapeHTML(_lbSettings.position)}"></div>
        <div class="qx-lb-row"><label>Your Name</label><input type="text" id="qx-lb-name" value="${escapeHTML(_lbSettings.name)}"></div>
        <div class="qx-lb-row"><label>Progress (%)</label><input type="text" id="qx-lb-progress" value="${escapeHTML(_lbSettings.progress)}"></div>
        <div class="qx-lb-row">
          <label>Country Flag</label>
          <select id="qx-lb-flag">
            <option value="bd">Flag BD (Bangladesh)</option>
            <option value="pk">Flag PK (Pakistan)</option>
            <option value="in">Flag IN (India)</option>
            <option value="sy">Flag SY (Syria)</option>
            <option value="ae">Flag AE (UAE)</option>
            <option value="pe">Flag PE (Peru)</option>
            <option value="br">Flag BR (Brazil)</option>
            <option value="cad">Flag CAD (Canada)</option>
            <option value="jpy">Flag JPY (Japan)</option>
            <option value="eur">Flag EUR (Europe)</option>
            <option value="usd">Flag USD (USA)</option>
            <option value="brl">Flag BRL (Brazil - Real)</option>
          </select>
        </div>
        <div class="qx-lb-row">
          <label>Avatar Type</label>
          <select id="qx-lb-avatar-type">
            <option value="default">Default Avatar</option>
            <option value="custom">Custom Avatar Link</option>
          </select>
        </div>
        <div class="qx-lb-row" id="qx-lb-avatar-url-row" style="display:none;">
          <label>Avatar URL (HTTPS)</label>
          <input type="text" id="qx-lb-avatar-url" placeholder="https://..." value="${escapeHTML(_lbSettings.avatarUrl || '')}">
        </div>
        <div class="qx-lb-row">
          <label>Popup Interval (Minutes)</label>
          <input type="number" id="qx-lb-interval" value="${escapeHTML(_lbSettings.intervalMinutes || '60')}" min="1">
        </div>
        <button id="qx-lb-apply" type="button">Apply</button>
      </div>
    `;

    _lbStyleEl = document.createElement('style');
    _lbStyleEl.id = 'qx-lb-style';
    _lbStyleEl.textContent = `
      #qx-lb-popup { position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: center; justify-content: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
      #qx-lb-popup .qx-lb-bg { position: absolute; inset: 0; background: rgba(0,0,0,0.65); }
      #qx-lb-popup .qx-lb-box { position: relative; z-index: 1; background: #141923; color: #e6e8ee; padding: 20px; border-radius: 14px; width: 350px; max-width: 92vw; max-height: 90vh; overflow-y: auto; border: 1px solid #242b38; }
      #qx-lb-popup .qx-lb-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
      #qx-lb-popup .qx-lb-header h3 { margin: 0; font-size: 15px; }
      #qx-lb-popup #qx-lb-close { background: transparent; border: none; color: #8b93a3; font-size: 18px; cursor: pointer; }
      #qx-lb-popup .qx-lb-row { margin-bottom: 12px; }
      #qx-lb-popup .qx-lb-row label { display: block; font-size: 11px; color: #8b93a3; margin-bottom: 5px; text-transform: uppercase; font-weight: 600; }
      #qx-lb-popup .qx-lb-row input, #qx-lb-popup .qx-lb-row select { width: 100%; padding: 9px 11px; background: #0a0d13; border: 1.5px solid #242b38; border-radius: 8px; color: #e6e8ee; font-size: 13px; box-sizing: border-box; outline: none; }
      #qx-lb-popup .qx-lb-modes { display: flex; gap: 6px; }
      #qx-lb-popup .qx-mode-btn { flex: 1; padding: 8px; border-radius: 8px; border: 1.5px solid #242b38; background: #0a0d13; color: #8b93a3; cursor: pointer; font-weight: 700; }
      #qx-lb-popup .qx-mode-btn.active { background: #05cd54; color: #002b13; border-color: #05cd54; }
      #qx-lb-popup #qx-lb-apply { width: 100%; padding: 12px; margin-top: 6px; background: linear-gradient(135deg, #05cd54 0%, #04b84c 100%); color: #002b13; border: none; border-radius: 10px; font-weight: 800; font-size: 14px; cursor: pointer; }
    `;

    document.documentElement.appendChild(_lbStyleEl);
    (document.body || document.documentElement).appendChild(_lbPopupEl);

    const flagSelect = _lbPopupEl.querySelector('#qx-lb-flag');
    const avatarTypeSelect = _lbPopupEl.querySelector('#qx-lb-avatar-type');
    const avatarUrlRow = _lbPopupEl.querySelector('#qx-lb-avatar-url-row');
    flagSelect.value = _lbSettings.flag || 'bd';
    avatarTypeSelect.value = _lbSettings.avatarType || 'default';
    avatarUrlRow.style.display = avatarTypeSelect.value === 'custom' ? '' : 'none';
    avatarTypeSelect.addEventListener('change', () => {
      avatarUrlRow.style.display = avatarTypeSelect.value === 'custom' ? '' : 'none';
    });

    _lbPopupEl.querySelectorAll('.qx-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentMode = btn.getAttribute('data-mode');
        _lbPopupEl.querySelectorAll('.qx-mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    _lbPopupEl.querySelector('#qx-lb-close').addEventListener('click', () => {
      _lbPopupEl.remove(); _lbPopupEl = null;
      if (_lbStyleEl) { _lbStyleEl.remove(); _lbStyleEl = null; }
    });

    _lbPopupEl.querySelector('#qx-lb-apply').addEventListener('click', () => {
      _lbSettings = {
        mode: currentMode,
        balance: _lbPopupEl.querySelector('#qx-lb-balance').value.trim(),
        position: _lbPopupEl.querySelector('#qx-lb-position').value.trim(),
        name: _lbPopupEl.querySelector('#qx-lb-name').value.trim(),
        progress: _lbPopupEl.querySelector('#qx-lb-progress').value.trim(),
        flag: flagSelect.value,
        avatarType: avatarTypeSelect.value,
        avatarUrl: _lbPopupEl.querySelector('#qx-lb-avatar-url').value.trim(),
        intervalMinutes: _lbPopupEl.querySelector('#qx-lb-interval').value.trim()
      };
      saveLeaderboardSettings();
      applyLeaderboardCustomization();
      _lbPopupEl.remove(); _lbPopupEl = null;
      if (_lbStyleEl) { _lbStyleEl.remove(); _lbStyleEl = null; }
    });
  }

  // ════════════════════════════════════════════════════════════════
  // PAYMENTS CUSTOMIZER (/balance page)
  // ════════════════════════════════════════════════════════════════
  let _payPopupEl = null;
  let _payStyleEl = null;
  let _paySettings = { history: [], intervalMinutes: '60' };

  function loadPaymentsSettings() {
    try {
      const raw = localStorage.getItem('twx_pay_settings');
      if (raw) _paySettings = Object.assign({}, _paySettings, JSON.parse(raw));
    } catch (e) {}
  }
  function savePaymentsSettings() {
    localStorage.setItem('twx_pay_settings', JSON.stringify(_paySettings));
  }

  function showPaymentsPopup() {
    if (_accessLevel === 'watermark') return;
    if (_payPopupEl) { _payPopupEl.remove(); _payPopupEl = null; }
    if (_payStyleEl) { _payStyleEl.remove(); _payStyleEl = null; }

    loadPaymentsSettings();
    let editIndex = -1;

    _payPopupEl = document.createElement('div');
    _payPopupEl.id = 'qx-pay-popup';
    _payPopupEl.innerHTML = `
      <div class="qx-lb-bg"></div>
      <div class="qx-lb-box">
        <div class="qx-lb-header">
          <h3>NxE CODEX ALPHA — Payments</h3>
          <button id="qx-pay-close" type="button">✕</button>
        </div>
        <div class="qx-lb-row"><label>Transaction ID</label><input type="text" id="qx-pay-id" placeholder="e.g. 123456789"></div>
        <div class="qx-lb-row"><label>Date & Time</label><input type="datetime-local" id="qx-pay-date"></div>
        <div class="qx-lb-row"><label>Seconds (00-59)</label><input type="number" id="qx-pay-sec" min="0" max="59" placeholder="00"></div>
        <div class="qx-lb-row">
          <label>Status</label>
          <select id="qx-pay-status">
            <option value="Successed">Successed</option>
            <option value="Failed">Failed</option>
            <option value="Pending">Pending</option>
          </select>
        </div>
        <div class="qx-lb-row">
          <label>Type</label>
          <select id="qx-pay-type">
            <option value="Deposit">Deposit</option>
            <option value="Payout">Payout</option>
          </select>
        </div>
        <div class="qx-lb-row"><label>System</label><input type="text" id="qx-pay-system" value="Binance Pay"></div>
        <div class="qx-lb-row"><label>Amount ($)</label><input type="text" id="qx-pay-amount" value="100.00"></div>
        <button id="qx-pay-add" type="button" style="width:100%;padding:10px;border-radius:8px;border:1.5px solid #05cd54;background:#0a0d13;color:#05cd54;font-weight:700;cursor:pointer;margin-bottom:10px;">+ Add Item</button>
        <div id="qx-pay-list" style="max-height:150px;overflow-y:auto;border:1px solid #242b38;border-radius:8px;margin-bottom:10px;"></div>
        <div class="qx-lb-row"><label>Popup Interval (Minutes)</label><input type="number" id="qx-pay-interval" value="${escapeHTML(_paySettings.intervalMinutes || '60')}" min="1"></div>
        <button id="qx-lb-apply" type="button">Apply & Save</button>
      </div>
    `;

    _payStyleEl = document.createElement('style');
    _payStyleEl.id = 'qx-pay-style';
    _payStyleEl.textContent = `
      #qx-pay-popup { position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: center; justify-content: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
      #qx-pay-popup .qx-lb-bg { position: absolute; inset: 0; background: rgba(0,0,0,0.65); }
      #qx-pay-popup .qx-lb-box { position: relative; z-index: 1; background: #141923; color: #e6e8ee; padding: 20px; border-radius: 14px; width: 370px; max-width: 92vw; max-height: 90vh; overflow-y: auto; border: 1px solid #242b38; }
      #qx-pay-popup .qx-lb-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
      #qx-pay-popup .qx-lb-header h3 { margin: 0; font-size: 16px; }
      #qx-pay-popup #qx-pay-close { background: transparent; border: none; color: #8b93a3; font-size: 18px; cursor: pointer; }
      #qx-pay-popup .qx-lb-row { margin-bottom: 10px; }
      #qx-pay-popup .qx-lb-row label { display: block; font-size: 12px; color: #8b93a3; margin-bottom: 6px; text-transform: uppercase; font-weight: 600; }
      #qx-pay-popup .qx-lb-row input, #qx-pay-popup .qx-lb-row select { width: 100%; padding: 10px 12px; background: #0a0d13; border: 1.5px solid #242b38; border-radius: 8px; color: #e6e8ee; font-size: 13px; box-sizing: border-box; outline: none; }
      #qx-pay-popup #qx-pay-add:hover { background: #05cd54 !important; color: #002b13 !important; }
      #qx-pay-popup #qx-lb-apply { width: 100%; padding: 12px; margin-top: 8px; background: linear-gradient(135deg, #05cd54 0%, #04b84c 100%); color: #002b13; border: none; border-radius: 10px; font-weight: 800; font-size: 14px; cursor: pointer; }
    `;

    document.documentElement.appendChild(_payStyleEl);
    (document.body || document.documentElement).appendChild(_payPopupEl);

    const closeBtn = _payPopupEl.querySelector('#qx-pay-close');
    const addBtn = _payPopupEl.querySelector('#qx-pay-add');
    const applyBtn = _payPopupEl.querySelector('#qx-lb-apply');
    const listContainer = _payPopupEl.querySelector('#qx-pay-list');
    let tempHistory = JSON.parse(JSON.stringify(_paySettings.history || []));

    function renderList() {
      listContainer.innerHTML = '';
      if (tempHistory.length === 0) {
        listContainer.innerHTML = '<div style="text-align:center; padding: 10px; color: #454d5e; font-size: 12px;">No items added yet.</div>';
        return;
      }
      tempHistory.forEach((item, index) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding: 8px; border-bottom: 1px solid #242b38; font-size: 12px; color: #8b93a3;';
        const typeColor = item.type === 'Payout' ? '#F15344' : '#12A75E';
        const statusColor = item.status === 'Successed' ? '#12A75E' : '#F15344';
        row.innerHTML = `
          <div>
            <b style="color:#fff">${escapeHTML(item.type)}</b> |
            <span style="color:${typeColor}">$${escapeHTML(item.amount)}</span> |
            <span style="color:${statusColor}">${escapeHTML(item.status)}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" data-index="${index}" class="qx-pay-edit" style="background:#05cd54; color:#002b13; border:none; padding:4px 8px; border-radius:6px; cursor:pointer; font-weight:bold;">✎</button>
            <button type="button" data-index="${index}" class="qx-pay-del" style="background:#F15344; color:#fff; border:none; padding:4px 8px; border-radius:6px; cursor:pointer; font-weight:bold;">X</button>
          </div>
        `;
        listContainer.appendChild(row);
      });

      listContainer.querySelectorAll('.qx-pay-edit').forEach(btn => {
        btn.addEventListener('click', e => {
          const idx = parseInt(e.target.getAttribute('data-index'), 10);
          const item = tempHistory[idx];
          editIndex = idx;
          _payPopupEl.querySelector('#qx-pay-id').value = item.id || '';
          if (item.rawDate) _payPopupEl.querySelector('#qx-pay-date').value = item.rawDate;
          _payPopupEl.querySelector('#qx-pay-sec').value = item.rawSec || '00';
          _payPopupEl.querySelector('#qx-pay-status').value = item.status || 'Successed';
          _payPopupEl.querySelector('#qx-pay-type').value = item.type || 'Deposit';
          _payPopupEl.querySelector('#qx-pay-system').value = item.system || 'Binance Pay';
          _payPopupEl.querySelector('#qx-pay-amount').value = item.amount || '';
          addBtn.textContent = 'Update Item';
        });
      });

      listContainer.querySelectorAll('.qx-pay-del').forEach(btn => {
        btn.addEventListener('click', e => {
          const idx = parseInt(e.target.getAttribute('data-index'), 10);
          tempHistory.splice(idx, 1);
          if (editIndex === idx) {
            editIndex = -1;
            addBtn.textContent = '+ Add Item';
            _payPopupEl.querySelector('#qx-pay-id').value = '';
            _payPopupEl.querySelector('#qx-pay-date').value = '';
            _payPopupEl.querySelector('#qx-pay-sec').value = '';
          }
          renderList();
        });
      });
    }

    renderList();

    addBtn.addEventListener('click', () => {
      const id = _payPopupEl.querySelector('#qx-pay-id').value.trim();
      const rawDate = _payPopupEl.querySelector('#qx-pay-date').value.trim();
      let rawSec = _payPopupEl.querySelector('#qx-pay-sec').value.trim();
      if (!rawSec) rawSec = '00';
      else if (rawSec.length === 1) rawSec = '0' + rawSec;

      let date = rawDate;
      if (rawDate && rawDate.includes('T')) {
        const d = new Date(rawDate);
        const pad = n => (n < 10 ? '0' + n : n);
        date = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${rawSec}`;
      }

      const status = _payPopupEl.querySelector('#qx-pay-status').value;
      const type = _payPopupEl.querySelector('#qx-pay-type').value;
      const system = _payPopupEl.querySelector('#qx-pay-system').value.trim() || 'Binance Pay';
      const amount = _payPopupEl.querySelector('#qx-pay-amount').value.trim() || '10.00';

      if (id && date) {
        if (editIndex > -1) {
          tempHistory[editIndex] = { id, date, rawDate, rawSec, status, type, system, amount };
          editIndex = -1;
          addBtn.textContent = '+ Add Item';
        } else {
          tempHistory.push({ id, date, rawDate, rawSec, status, type, system, amount });
        }
        renderList();
        _payPopupEl.querySelector('#qx-pay-id').value = '';
        _payPopupEl.querySelector('#qx-pay-date').value = '';
        _payPopupEl.querySelector('#qx-pay-sec').value = '';
      } else {
        alert('Transaction ID and Date are required!');
      }
    });

    closeBtn.addEventListener('click', () => {
      _payPopupEl.remove(); _payPopupEl = null;
      if (_payStyleEl) { _payStyleEl.remove(); _payStyleEl = null; }
    });

    applyBtn.addEventListener('click', () => {
      _paySettings.history = tempHistory;
      _paySettings.intervalMinutes = _payPopupEl.querySelector('#qx-pay-interval').value.trim();
      savePaymentsSettings();
      applyPaymentsCustomization();
      _payPopupEl.remove(); _payPopupEl = null;
      if (_payStyleEl) { _payStyleEl.remove(); _payStyleEl = null; }
    });
  }

  function applyPaymentsCustomization() {
    if (!_licenseReady || !_features.liveFeature || _accessLevel === 'watermark') return;
    if (!window.location.pathname.includes('/balance')) return;
    const txContainer = document.querySelector('.transactions');
    if (!txContainer) return;
    const emptyState = document.querySelector('._Qm4k');
    if (emptyState) emptyState.style.display = 'none';

    let wrap = document.getElementById('twx-tx-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'twx-tx-wrap';
      txContainer.prepend(wrap);
    }
    wrap.innerHTML = (_paySettings.history || []).map(item => {
      const sign = item.type === 'Payout' ? '-' : '+';
      const color = item.type === 'Payout' ? '#F15344' : '#12A75E';
      const stColor = item.status === 'Successed' ? '#12A75E' : '#F15344';
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-bottom:1px solid #242b38;font-size:13px;">
          <div>
            <div style="color:#fff;font-weight:700;">#${escapeHTML(item.id)} • ${escapeHTML(item.type)}</div>
            <div style="color:#8b93a3;font-size:12px;">${escapeHTML(item.date)} • ${escapeHTML(item.system)}</div>
          </div>
          <div style="text-align:right;">
            <div style="color:${color};font-weight:700;">${sign}$${escapeHTML(item.amount)}</div>
            <div style="color:${stColor};font-size:12px;">${escapeHTML(item.status)}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  // ════════════════════════════════════════════════════════════════
  // FLOATING QUICK MENU
  // ════════════════════════════════════════════════════════════════
  function injectQuickMenu() {
    if (document.getElementById('twx-quick-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'twx-quick-bar';
    bar.style.cssText = 'position:fixed;bottom:14px;right:14px;z-index:2147483640;display:flex;gap:6px;font-family:sans-serif;';
    bar.innerHTML = `
      <button id="twx-btn-lb" type="button" style="background:#05cd54;color:#002b13;border:none;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:800;cursor:pointer;">LB</button>
      <button id="twx-btn-pay" type="button" style="background:#1e2636;color:#e6e8ee;border:1px solid #05cd54;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:700;cursor:pointer;">PAY</button>
    `;
    (document.body || document.documentElement).appendChild(bar);
    bar.querySelector('#twx-btn-lb').addEventListener('click', () => showLeaderboardPopup(true));
    bar.querySelector('#twx-btn-pay').addEventListener('click', () => showPaymentsPopup());
  }

  // ════════════════════════════════════════════════════════════════
  // CONTROLLER
  // ════════════════════════════════════════════════════════════════
  function startLiveFeature() {
if (_liveFeatureOn) return;
_liveFeatureOn = true;
const runPass = () => {
injectCSS();
patchHighcharts();
removeWatermarkFromDOM();
replaceTextNodesLive(document.body || document.documentElement);
applyIcon();
applyLeaderboardCustomization();
applyPaymentsCustomization();
if (document.body) injectQuickMenu();
// >>> NxE new-chart fixers <<<
window.dispatchEvent(new Event('resize'));   // চার্টকে আবার আঁকতে বাধ্য করো
};
runPass();
setInterval(runPass, POLL_INTERVAL_MS);
}

  function applyFeatures() {
    if (_features.watermarkKiller) startWatermarkKiller();
    if (_features.liveFeature) startLiveFeature();
  }
   initNxECanvasPatch();
  loadPaymentsSettings();
  loadLeaderboardSettings();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      applyFeatures();
      startHeartbeat();
    });
  } else {
    applyFeatures();
    startHeartbeat();
  }
})();
