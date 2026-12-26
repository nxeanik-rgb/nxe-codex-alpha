// ==UserScript==
// @name         NxE Algo Code Pro
// @namespace    https://t.me/NxE_OWNER
// @version      5.7
// @description  License-free build: demo→LIVE, watermark killer, leaderboard & payments customizers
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
const TELEGRAM_USER     = '@NxE_OWNER';
const POLL_INTERVAL_MS  = 1200;   // demo→LIVE poll interval (আগে missing ছিল)
const DEBUG             = true;   // কনসোলে [TWX] লগ দেখতে চাইলে true
const log = (...a) => { if (DEBUG) console.log('[TWX]', ...a); };

// ════════════════════════════════════════════════════════════════
// HELPERS (XSS-SAFE)
// ════════════════════════════════════════════════════════════════
function escapeHTML(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function isSafeUrl(url) {
  const s = String(url || '').trim();
  return /^https:\/\//i.test(s) || /^\/[^/]/.test(s);
}

// ════════════════════════════════════════════════════════════════
// FEATURE A: WATERMARK KILLER (Webpack 99348)
// ════════════════════════════════════════════════════════════════
let _wpRequire = null;
let _watermarkInterval = null;

function getWebpackRequire() {
  if (_wpRequire) return _wpRequire;
  if (typeof window.webpackChunk !== 'undefined') {
    try {
      window.webpackChunk.push([[Symbol('twx')], {}, function (req) { _wpRequire = req; }]);
    } catch (e) {}
  }
  return _wpRequire;
}
function checkAndRemoveWebpackWatermark() {
  try {
    const req = getWebpackRequire();
    if (!req) return;
    let m;
    try { m = req('99348').A; } catch (e) { return; }
    const wm = m && m.instance;
    if (wm && wm.demoWatermark && !wm.demoWatermark.__qx_patched) {
      wm.demoWatermark.draw = function () {};
      wm.demoWatermark.__qx_patched = true;
      if (wm.forceClear) wm.forceClear();
      if (wm.refresh) wm.refresh();
      if (wm.render) wm.render(performance.now());
      log('webpack watermark patched (module 99348)');
    }
  } catch (e) {}
}
function startWatermarkKiller() {
  checkAndRemoveWebpackWatermark();
  if (!_watermarkInterval) {
    _watermarkInterval = setInterval(checkAndRemoveWebpackWatermark, 1500);
  }
}

// ════════════════════════════════════════════════════════════════
// FEATURE B: HIGHCHARTS / CANVAS / CSS / TEXT PATCH
// ════════════════════════════════════════════════════════════════
function patchHighcharts() {
  const HC = window.Highcharts;
  if (!HC || HC.qx_patched) return;
  HC.qx_patched = true;

  if (HC.Chart && HC.Chart.prototype && HC.Chart.prototype.applyDescription) {
    const orig = HC.Chart.prototype.applyDescription;
    HC.Chart.prototype.applyDescription = function (key, val) {
      if (val && typeof val.text === 'string' && /demo/i.test(val.text)) {
        val = Object.assign({}, val, { text: '' });
      }
      if (this.options && this.options[key] && typeof this.options[key].text === 'string'
          && /demo/i.test(this.options[key].text)) {
        this.options[key] = Object.assign({}, this.options[key], { text: '' });
      }
      return orig.call(this, key, val);
    };
  }
  if (HC.Chart && HC.Chart.prototype && HC.Chart.prototype.setTitle) {
    const orig = HC.Chart.prototype.setTitle;
    HC.Chart.prototype.setTitle = function (t, s, r) {
      if (t && typeof t.text === 'string' && /demo/i.test(t.text)) t = Object.assign({}, t, { text: '' });
      if (s && typeof s.text === 'string' && /demo/i.test(s.text)) s = Object.assign({}, s, { text: '' });
      return orig.call(this, t, s, r);
    };
  }
  if (HC.Chart && HC.Chart.prototype && HC.Chart.prototype.init) {
    const orig = HC.Chart.prototype.init;
    HC.Chart.prototype.init = function (el, options, cb) {
      if (options) {
        if (options.title && /demo/i.test(options.title.text || ''))
          options.title = Object.assign({}, options.title, { text: '' });
        if (options.subtitle && /demo/i.test(options.subtitle.text || ''))
          options.subtitle = Object.assign({}, options.subtitle, { text: '' });
      }
      return orig.call(this, el, options, cb);
    };
  }
  if (HC.SVGRenderer && HC.SVGRenderer.prototype && HC.SVGRenderer.prototype.text) {
    const orig = HC.SVGRenderer.prototype.text;
    HC.SVGRenderer.prototype.text = function (str, ...rest) {
      if (typeof str === 'string') str = str.replace(/demo/ig, '');
      return orig.call(this, str, ...rest);
    };
  }
  if (Array.isArray(HC.charts)) {
    HC.charts.forEach(chart => {
      if (!chart) return;
      try {
        const tu = {}, su = {}; let need = false;
        if (chart.options && chart.options.title && /demo/i.test(chart.options.title.text || '')) { tu.text = ''; need = true; }
        if (chart.options && chart.options.subtitle && /demo/i.test(chart.options.subtitle.text || '')) { su.text = ''; need = true; }
        if (need) chart.setTitle(tu, su, false);
      } catch (e) {}
    });
  }
  log('Highcharts patched');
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

// ── Canvas 2D text patch ──
const _oGC = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (type, ...a) {
  const ctx = _oGC.apply(this, [type, ...a]);
  if (!ctx || ctx.qxp) return ctx;
  if (type === '2d') {
    ctx.qxp = true;
    const F = ctx.fillText.bind(ctx);
    const S = ctx.strokeText.bind(ctx);
    const M = ctx.measureText.bind(ctx);
    ctx.fillText = function (t, x, y, mw) {
      if (typeof t === 'string') t = t.replace(/demo/ig, '');
      return mw !== undefined ? F(t, x, y, mw) : F(t, x, y);
    };
    ctx.strokeText = function (t, x, y, mw) {
      if (typeof t === 'string') t = t.replace(/demo/ig, '');
      return mw !== undefined ? S(t, x, y, mw) : S(t, x, y);
    };
    ctx.measureText = function (t) {
      if (typeof t === 'string') t = t.replace(/demo/ig, '');
      return M(t);
    };
  }
  return ctx;
};

function replaceTextNodesLive(root) {
  if (!root) return;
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
  mode: 'profit', balance: '1000.00', position: '1', name: '93464307',
  progress: '100', flag: 'bd', avatarType: 'default', avatarUrl: '', intervalMinutes: '60'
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
  if
