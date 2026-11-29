import { STREMIOX_VERSION } from "@stremiox/core";

export const PANEL_CSS = `
/* StremioX integrated panel. Namespaced so the official WebUI keeps its own layout. */
html[data-stremiox-overlay="1"] { --sx-accent: #9a7cff; }
#stremiox-launcher {
  position: fixed;
  left: 14px;
  bottom: 38px;
  z-index: 2147483100;
  width: 44px;
  height: 44px;
  border: 1px solid rgba(154, 124, 255, 0.55);
  border-radius: 14px;
  background: linear-gradient(145deg, #2a2146, #15131d);
  color: #e9e3ff;
  font: 800 13px/44px system-ui, -apple-system, "Segoe UI", sans-serif;
  letter-spacing: 0.04em;
  text-align: center;
  cursor: pointer;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.04) inset;
  transition: transform 160ms ease, box-shadow 160ms ease;
}
#stremiox-launcher:hover { transform: translateY(-2px); box-shadow: 0 14px 34px rgba(74, 45, 160, 0.5); }
#stremiox-launcher:focus-visible { outline: 2px solid var(--sx-accent); outline-offset: 2px; }
#stremiox-panel-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483098;
  background: rgba(5, 5, 9, 0.52);
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease;
}
#stremiox-panel {
  position: fixed;
  top: 14px;
  right: 14px;
  bottom: 14px;
  z-index: 2147483099;
  display: flex;
  flex-direction: column;
  width: min(720px, calc(100vw - 28px));
  max-width: calc(100vw - 28px);
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 18px;
  background: rgba(16, 16, 22, 0.96);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.65);
  color: #f2f0f7;
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  transform: translateX(calc(100% + 30px));
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  overflow: hidden;
  backdrop-filter: blur(14px);
}
html[data-stremiox-panel="open"] #stremiox-panel { transform: none; }
html[data-stremiox-panel="open"] #stremiox-panel-backdrop { opacity: 1; pointer-events: auto; }
#stremiox-panel * { box-sizing: border-box; }
.sx-header { padding: 18px 18px 10px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
.sx-title-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sx-title { margin: 0; font-size: 19px; font-weight: 750; letter-spacing: -0.01em; }
.sx-subtitle { margin: 3px 0 0; color: #908ba3; font-size: 12px; }
.sx-close {
  width: 30px; height: 30px; border: 0; border-radius: 9px; cursor: pointer;
  background: rgba(255, 255, 255, 0.06); color: #d6d2e2; font-size: 18px; line-height: 30px;
}
.sx-close:hover { background: rgba(255, 255, 255, 0.12); }
.sx-tabs {
  display: flex; gap: 6px; padding: 10px 14px; overflow-x: auto;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07); scrollbar-width: none;
}
.sx-tabs::-webkit-scrollbar { display: none; }
.sx-tab {
  flex: 0 0 auto; padding: 7px 11px; border: 1px solid transparent; border-radius: 999px;
  background: transparent; color: #a9a4ba; cursor: pointer; font-size: 12px; font-weight: 600;
}
.sx-tab:hover { color: #efeaff; background: rgba(255, 255, 255, 0.05); }
.sx-tab[data-active="true"] { color: #fff; background: rgba(154, 124, 255, 0.18); border-color: rgba(154, 124, 255, 0.45); }
.sx-content { flex: 1; overflow-y: auto; padding: 16px; scrollbar-color: #3a344c transparent; }
.sx-section-title { margin: 0 0 4px; font-size: 15px; font-weight: 700; }
.sx-section-note { margin: 0 0 14px; color: #908ba3; font-size: 12px; }
.sx-grid { display: grid; grid-template-columns: 1fr; gap: 10px; }
.sx-card {
  padding: 13px; border: 1px solid rgba(255, 255, 255, 0.07); border-radius: 13px;
  background: rgba(255, 255, 255, 0.035);
}
.sx-card:hover { border-color: rgba(154, 124, 255, 0.28); }
.sx-card-row { display: flex; gap: 12px; align-items: flex-start; }
.sx-thumb {
  flex: 0 0 72px; width: 72px; height: 72px; border-radius: 10px; object-fit: cover;
  background: linear-gradient(140deg, #28223c, #14131c); border: 1px solid rgba(255, 255, 255, 0.06);
}
.sx-card-main { flex: 1; min-width: 0; }
.sx-card-title { margin: 0; font-size: 14px; font-weight: 700; overflow-wrap: anywhere; }
.sx-card-meta { margin-top: 2px; color: #8f8aa1; font-size: 11px; }
.sx-card-desc { margin: 8px 0 0; color: #c5c1d0; font-size: 12px; overflow-wrap: anywhere; }
.sx-badges { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
.sx-badge {
  padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700;
  background: rgba(255, 255, 255, 0.07); color: #bdb8cc; text-transform: capitalize;
}
.sx-badge.accent { background: rgba(154, 124, 255, 0.18); color: #d7c8ff; }
.sx-badge.good { background: rgba(74, 200, 138, 0.15); color: #8ee3b5; }
.sx-badge.warn { background: rgba(240, 176, 72, 0.14); color: #f3c684; }
.sx-card-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 11px; }
.sx-btn {
  padding: 6px 11px; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 8px;
  background: rgba(255, 255, 255, 0.06); color: #eae6f5; cursor: pointer;
  font-size: 11px; font-weight: 650;
}
.sx-btn:hover { background: rgba(255, 255, 255, 0.11); }
.sx-btn.primary { background: linear-gradient(135deg, #7b5cf0, #a27bff); border-color: transparent; color: #fff; }
.sx-btn.danger { color: #ffb9bd; border-color: rgba(255, 118, 125, 0.25); }
.sx-btn:disabled { opacity: 0.45; cursor: default; }
.sx-toolbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 12px; }
.sx-input {
  flex: 1; min-width: 140px; padding: 7px 10px; border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px; background: rgba(0, 0, 0, 0.25); color: #f2f0f7; font: inherit; font-size: 12px;
}
.sx-input::placeholder { color: #6f6a80; }
.sx-stat-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.sx-stat { padding: 12px; border-radius: 12px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.06); }
.sx-stat strong { display: block; font-size: 22px; line-height: 1.2; color: #efeaff; }
.sx-stat span { color: #908ba3; font-size: 11px; }
.sx-list { list-style: none; margin: 8px 0 0; padding: 0; }
.sx-list li { padding: 7px 0; border-top: 1px solid rgba(255, 255, 255, 0.055); font-size: 12px; color: #c8c3d3; }
.sx-list code { color: #9a7cff; font-size: 11px; }
.sx-empty { padding: 28px 14px; text-align: center; color: #8f8aa1; font-size: 12px; }
.sx-error { margin-bottom: 10px; padding: 9px 11px; border-radius: 9px; background: rgba(255, 96, 106, 0.1); color: #ffc0c4; font-size: 12px; }
.sx-preview { width: 100%; height: 260px; margin-top: 10px; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px; background: #101014; }
.sx-code { max-height: 220px; overflow: auto; margin-top: 10px; padding: 10px; border-radius: 9px; background: rgba(0, 0, 0, 0.35); color: #c9c2dd; font: 11px/1.5 ui-monospace, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.sx-toast {
  position: fixed; left: 50%; bottom: 26px; z-index: 2147483101;
  max-width: min(440px, calc(100vw - 32px)); padding: 10px 14px; border-radius: 10px;
  background: #201d2b; border: 1px solid rgba(255, 255, 255, 0.1); color: #f2f0f7;
  font-size: 12px; box-shadow: 0 12px 34px rgba(0, 0, 0, 0.5);
  transform: translate(-50%, 16px); opacity: 0; pointer-events: none; transition: all 180ms ease;
}
.sx-toast[data-visible="true"] { transform: translate(-50%, 0); opacity: 1; }
.sx-toast[data-kind="error"] { border-color: rgba(255, 118, 125, 0.45); color: #ffc0c4; }
.sx-back { margin-bottom: 12px; }
.sx-header-hint { margin-left: auto; color: #7d7890; font-size: 10px; white-space: nowrap; }
.sx-badge.featured { background: rgba(240, 190, 90, 0.16); color: #ffd98f; }
.sx-badge.verified { background: rgba(74, 200, 138, 0.16); color: #96e8bd; }
.sx-badge.community { background: rgba(90, 170, 240, 0.16); color: #a9d3ff; }
.sx-store-hero {
  position: relative; overflow: hidden; margin: -4px 0 14px; padding: 20px;
  border: 1px solid rgba(154, 124, 255, 0.18); border-radius: 16px;
  background: radial-gradient(110% 90% at 100% 0%, rgba(123, 92, 240, 0.28), transparent 60%),
    linear-gradient(145deg, rgba(35, 29, 54, 0.95), rgba(17, 16, 24, 0.95));
}
.sx-store-hero::after {
  content: ''; position: absolute; right: -40px; top: -70px; width: 190px; height: 190px;
  border-radius: 50%; background: rgba(154, 124, 255, 0.07); pointer-events: none;
}
.sx-eyebrow { margin: 0 0 4px; color: #b9a6ff; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; }
.sx-store-title { margin: 0; font-size: 25px; font-weight: 800; letter-spacing: -0.03em; }
.sx-store-subtitle { margin: 4px 0 16px; color: #a49eb8; font-size: 12px; }
.sx-search-wrap { position: relative; max-width: 520px; }
.sx-search {
  width: 100%; padding: 11px 13px 11px 36px; border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 11px; background: rgba(6, 6, 10, 0.55); color: #f4f1ff; font: inherit; font-size: 13px;
}
.sx-search::placeholder { color: #7d7690; }
.sx-search:focus { outline: none; border-color: rgba(154, 124, 255, 0.6); box-shadow: 0 0 0 3px rgba(154, 124, 255, 0.12); }
.sx-search-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: #8d86a5; font-size: 14px; pointer-events: none; }
.sx-cats {
  display: flex; gap: 7px; margin: 0 0 16px; padding-bottom: 4px;
  overflow-x: auto; scrollbar-width: none;
}
.sx-cats::-webkit-scrollbar { display: none; }
.sx-cat {
  flex: 0 0 auto; padding: 7px 12px; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 999px;
  background: rgba(255, 255, 255, 0.035); color: #a8a2b9; cursor: pointer; font-size: 11px; font-weight: 700;
}
.sx-cat:hover { color: #efeaff; background: rgba(255, 255, 255, 0.08); }
.sx-cat[data-active="true"] {
  color: #fff; border-color: rgba(154, 124, 255, 0.5);
  background: linear-gradient(135deg, rgba(123, 92, 240, 0.55), rgba(162, 123, 255, 0.32));
}
.sx-store-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
.sx-store-card {
  display: flex; flex-direction: column; overflow: hidden; padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 14px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.055), rgba(255, 255, 255, 0.02));
  transition: transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
}
.sx-store-card:hover { transform: translateY(-2px); border-color: rgba(154, 124, 255, 0.38); box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28); }
.sx-store-art {
  position: relative; height: 138px; overflow: hidden;
  background: radial-gradient(90% 80% at 20% 0%, rgba(154, 124, 255, 0.3), transparent 65%),
    linear-gradient(140deg, #231d36, #111019);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.sx-store-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sx-store-art-empty {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  color: rgba(233, 227, 255, 0.18); font-size: 36px; font-weight: 800; letter-spacing: -0.05em;
}
.sx-store-body { display: flex; flex: 1; flex-direction: column; padding: 13px; }
.sx-store-name { margin: 0; font-size: 14px; font-weight: 750; overflow-wrap: anywhere; }
.sx-store-author { margin-top: 2px; color: #9a93ae; font-size: 11px; }
.sx-store-desc { flex: 1; margin: 9px 0 0; color: #c9c4d4; font-size: 11px; line-height: 1.45; overflow-wrap: anywhere; }
.sx-store-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; }
.sx-store-score { color: #b8b1c8; font-size: 10px; white-space: nowrap; }
.sx-store-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 11px; }
.sx-store-actions .sx-btn { flex: 1; text-align: center; }
.sx-detail-hero { overflow: hidden; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 16px; background: rgba(255, 255, 255, 0.03); }
.sx-detail-art { height: 230px; background: linear-gradient(140deg, #241d39, #101016); }
.sx-detail-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sx-detail-body { padding: 18px; }
.sx-detail-title { margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.03em; overflow-wrap: anywhere; }
.sx-detail-meta { margin-top: 5px; color: #a49eb6; font-size: 12px; }
.sx-detail-desc { margin: 14px 0 0; color: #d3cede; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.sx-info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 9px; margin-top: 16px; }
.sx-info { padding: 10px; border: 1px solid rgba(255, 255, 255, 0.06); border-radius: 10px; background: rgba(0, 0, 0, 0.16); }
.sx-info span { display: block; color: #837d94; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; }
.sx-info strong { display: block; margin-top: 3px; color: #ece7f7; font-size: 12px; overflow-wrap: anywhere; }
.sx-subhead { margin: 18px 0 8px; font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #9a93ae; }
.sx-permission {
  display: flex; gap: 9px; align-items: flex-start; padding: 9px 10px; margin-top: 6px;
  border: 1px solid rgba(255, 255, 255, 0.06); border-radius: 10px; background: rgba(255, 255, 255, 0.03);
}
.sx-permission code { flex: 0 0 auto; color: #c9b6ff; font-size: 11px; }
.sx-permission span { color: #b5afc2; font-size: 11px; }
.sx-screens { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 9px; }
.sx-screen { width: 100%; height: 108px; object-fit: cover; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px; background: #12111a; }
.sx-steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 11px; }
.sx-step { padding: 14px; border: 1px solid rgba(255, 255, 255, 0.07); border-radius: 13px; background: rgba(255, 255, 255, 0.035); }
.sx-step-number { display: inline-flex; width: 24px; height: 24px; align-items: center; justify-content: center; border-radius: 8px; background: rgba(154, 124, 255, 0.2); color: #d8ccff; font-size: 11px; font-weight: 800; }
.sx-step h4 { margin: 10px 0 5px; font-size: 13px; }
.sx-step p { margin: 0; color: #bbb5c8; font-size: 11px; line-height: 1.5; }
.sx-links { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 11px; }
.sx-links .sx-btn { text-decoration: none; }
.sx-gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.sx-preview-mini {
  width: 100%; height: 92px; border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 9px; background: #12111a; pointer-events: none;
}
.sx-gallery-card { padding: 10px; border-radius: 11px; background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.06); }
.sx-gallery-title { margin: 8px 0 0; font-size: 12px; font-weight: 650; }
.sx-check-row {
  display: flex; gap: 8px; align-items: flex-start; padding: 7px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.055); font-size: 11px;
}
.sx-check-dot { flex: 0 0 8px; width: 8px; height: 8px; margin-top: 5px; border-radius: 50%; background: #4ac88a; }
.sx-check-dot.warn { background: #f0b048; }
.sx-check-dot.fail { background: #f06f78; }
.sx-check-dot.skip { background: #6f6a80; }
.sx-toast[data-kind="busy"] { border-color: rgba(154, 124, 255, 0.45); }
.sx-toast[data-kind="busy"]::before {
  content: ''; display: inline-block; width: 9px; height: 9px; margin-right: 8px;
  border: 2px solid rgba(255, 255, 255, 0.25); border-top-color: #cbb8ff;
  border-radius: 50%; animation: sx-spin 700ms linear infinite;
}
@keyframes sx-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  #stremiox-panel, #stremiox-panel-backdrop, .sx-toast { transition: none; }
  .sx-toast[data-kind="busy"]::before { animation: none; }
}
`;

function escapeJs(value: string | undefined): string {
  return JSON.stringify(value ?? "").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function panelJs(token: string | undefined): string {
  return `
(function () {
  var TOKEN = ${escapeJs(token)};
  var VERSION = ${escapeJs(STREMIOX_VERSION)};
  var VIEWS = ['home', 'marketplace', 'creator', 'themes', 'extensions', 'settings', 'updates', 'about'];
  var LABELS = {
    home: 'Accueil', marketplace: 'Marketplace', creator: 'Espace cr\u00e9ateur', themes: 'Th\u00e8mes',
    extensions: 'Extensions', settings: 'Param\u00e8tres', updates: 'Mises \u00e0 jour', about: '\u00c0 propos'
  };
  var MARKET_TABS = [
    { id: 'all', label: 'Tout' },
    { id: 'themes', label: 'Th\u00e8mes' },
    { id: 'extensions', label: 'Extensions' },
    { id: 'widgets', label: 'Widgets' },
    { id: 'popular', label: 'Populaires' },
    { id: 'new', label: 'Nouveaut\u00e9s' },
    { id: 'installed', label: 'Install\u00e9s' }
  ];
  var PERMISSION_HELP = {
    badge: 'Affiche un badge dans l\\'interface StremioX.',
    notice: 'Affiche une notification dans le panneau.',
    'style-css': 'Injecte une feuille de style dans l\\'isolat de l\\'extension.'
  };
  var state = {
    view: 'home', detail: null, search: '', marketTab: 'all',
    objectUrls: [], toastTimer: null, lastUpdateCheck: null, diagnostics: null
  };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    var options = attrs || {};
    Object.keys(options).forEach(function (key) {
      if (key === 'text') node.textContent = String(options[key]);
      else if (key === 'class') node.className = options[key];
      else if (key === 'style') node.setAttribute('style', options[key]);
      else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2).toLowerCase(), options[key]);
      else if (options[key] !== undefined && options[key] !== null) node.setAttribute(key, String(options[key]));
    });
    (children || []).forEach(function (child) {
      if (child) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function api(path, options) {
    var init = Object.assign({ method: 'GET', cache: 'no-store', headers: { 'x-stremiox-token': TOKEN } }, options || {});
    return fetch('/stremiox/api/' + path, init).then(function (response) {
      return response.text().then(function (text) {
        var payload = {};
        try { payload = text ? JSON.parse(text) : {}; } catch (error) { throw new Error('Invalid StremioX API response'); }
        if (!response.ok || (payload.status && payload.status !== 'ok')) {
          throw new Error(payload.message || ('Request failed with HTTP ' + response.status));
        }
        return payload;
      });
    });
  }

  function apiJson(path, body) {
    return api(path, {
      method: 'POST',
      headers: { 'x-stremiox-token': TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify(body || {})
    });
  }

  function revokeUrls() {
    state.objectUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    state.objectUrls = [];
  }

  function mediaUrl(id, index, source) {
    var query = 'id=' + encodeURIComponent(id) + '&index=' + index + (source ? '&source=' + encodeURIComponent(source) : '');
    return fetch('/stremiox/api/marketplace/media?' + query, {
      headers: { 'x-stremiox-token': TOKEN }, cache: 'no-store'
    }).then(function (response) {
      if (!response.ok) throw new Error('Screenshot could not be loaded');
      return response.blob();
    }).then(function (blob) {
      var url = URL.createObjectURL(blob);
      state.objectUrls.push(url);
      return url;
    }).catch(function () { return ''; });
  }

  function toast(message, kind, sticky) {
    var node = document.getElementById('stremiox-toast');
    if (!node) return;
    var normalized = kind === 'error' ? 'error' : kind === 'busy' ? 'busy' : kind === 'info' ? 'info' : 'ok';
    node.textContent = message;
    node.setAttribute('data-kind', normalized);
    node.setAttribute('data-visible', 'true');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = sticky
      ? null
      : setTimeout(function () { node.setAttribute('data-visible', 'false'); }, normalized === 'error' ? 6000 : 3600);
  }

  function hideToast() {
    var node = document.getElementById('stremiox-toast');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = null;
    if (node) node.setAttribute('data-visible', 'false');
  }

  function badge(text, kind) {
    return el('span', { class: 'sx-badge' + (kind ? ' ' + kind : ''), text: text });
  }

  function sourceOf(entry) {
    return entry.provenance ? entry.provenance.source : undefined;
  }

  function trustOf(entry) {
    return entry.provenance ? entry.provenance.trust : (entry.trust || 'local');
  }

  function isWidget(entry) {
    return entry.creationType === 'widget' || String(entry.category || '').toLowerCase() === 'widget';
  }

  function formatDate(value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || '');
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function compareVersions(left, right) {
    var a = String(left || '0').split('.').map(function (part) { return parseInt(part, 10) || 0; });
    var b = String(right || '0').split('.').map(function (part) { return parseInt(part, 10) || 0; });
    for (var index = 0; index < Math.max(a.length, b.length); index += 1) {
      var difference = (a[index] || 0) - (b[index] || 0);
      if (difference !== 0) return difference > 0 ? 1 : -1;
    }
    return 0;
  }

  function statusBadges(entry, installedVersion) {
    var trust = trustOf(entry);
    return [
      entry.featured ? badge('★ S\u00e9lection', 'featured') : null,
      badge(isWidget(entry) ? 'widget' : entry.kind, 'accent'),
      badge(trust, trust === 'verified' ? 'verified' : trust === 'community' ? 'community' : ''),
      entry.provenance ? badge(entry.provenance.signatureCount + ' signature(s)', 'verified') : null,
      badge('v' + entry.version),
      installedVersion ? badge('install\u00e9 v' + installedVersion, 'good') : null
    ].filter(Boolean);
  }

  function button(label, onClick, kind) {
    return el('button', {
      type: 'button', class: 'sx-btn' + (kind ? ' ' + kind : ''), text: label, onclick: onClick
    });
  }

  function section(title, note, children) {
    return el('section', {}, [
      el('h3', { class: 'sx-section-title', text: title }),
      note ? el('p', { class: 'sx-section-note', text: note }) : null,
      el('div', { class: 'sx-grid' }, children)
    ]);
  }

  function storeSection(title, note, children) {
    return el('section', {}, [
      el('h3', { class: 'sx-section-title', text: title }),
      note ? el('p', { class: 'sx-section-note', text: note }) : null,
      el('div', { class: 'sx-store-grid' }, children)
    ]);
  }

  function empty(message) {
    return el('div', { class: 'sx-empty', text: message });
  }

  function withError(content, error) {
    return el('div', {}, [
      el('div', { class: 'sx-error', text: error }),
      content
    ]);
  }

  function setBusy(busy) {
    state.busy = busy;
    var tabs = document.getElementById('stremiox-tabs');
    if (!tabs) return;
    Array.prototype.forEach.call(tabs.children, function (child) { child.disabled = busy; });
  }

  async function action(path, body, success) {
    setBusy(true);
    toast('Application en cours\u2026', 'busy', true);
    try {
      var result = await apiJson(path, body);
      toast(success || result.message || 'Action termin\u00e9e', 'ok');
      await loadView();
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  }

  function content() { return document.getElementById('stremiox-content'); }

  function updateHeader() {
    var title = document.getElementById('stremiox-header-title');
    var subtitle = document.getElementById('stremiox-header-subtitle');
    if (!title || !subtitle) return;
    if (state.view === 'marketplace') {
      title.textContent = 'Marketplace';
      subtitle.textContent = 'La communaut\u00e9 StremioX';
    } else if (state.view === 'creator') {
      title.textContent = 'Espace cr\u00e9ateur';
      subtitle.textContent = 'Publication via GitHub';
    } else {
      title.textContent = 'StremioX';
      subtitle.textContent = 'Personnalisation int\u00e9gr\u00e9e \u00b7 v' + VERSION;
    }
  }

  function renderTabs() {
    var tabs = document.getElementById('stremiox-tabs');
    if (!tabs) return;
    updateHeader();
    tabs.textContent = '';
    VIEWS.forEach(function (view) {
      tabs.appendChild(el('button', {
        type: 'button', class: 'sx-tab', text: LABELS[view],
        'data-active': state.view === view ? 'true' : 'false',
        onclick: function () { state.detail = null; state.view = view; renderTabs(); void loadView(); }
      }));
    });
  }

  async function renderHome(payload) {
    var data = payload.data;
    var stats = el('div', { class: 'sx-stat-grid' }, [
      el('div', { class: 'sx-stat' }, [el('strong', { text: String(data.version) }), el('span', { text: 'Version install\u00e9e' })]),
      el('div', { class: 'sx-stat' }, [el('strong', { text: String(data.overlay.port) }), el('span', { text: 'Port de l\\'overlay' })]),
      el('div', { class: 'sx-stat' }, [el('strong', { text: String(data.counts.themes) }), el('span', { text: 'Th\u00e8mes disponibles' })]),
      el('div', { class: 'sx-stat' }, [el('strong', { text: String(data.counts.extensions) }), el('span', { text: 'Extensions disponibles' })])
    ]);
    var quick = section('Acc\u00e8s rapide', 'Toutes les actions utilisent les API StremioX existantes.', [
      el('div', { class: 'sx-card-actions' }, [
        button('Parcourir le Marketplace', function () { state.view = 'marketplace'; renderTabs(); void loadView(); }, 'primary'),
        button('Espace cr\u00e9ateur', function () { state.view = 'creator'; renderTabs(); void loadView(); }),
        button('Voir les mises \u00e0 jour', function () { state.view = 'updates'; renderTabs(); void loadView(); })
      ])
    ]);
    var installed = section('Actifs', 'Personnalisations actuellement appliqu\u00e9es.', [
      el('div', { class: 'sx-card' }, [
        el('div', { class: 'sx-card-meta', text: 'Th\u00e8mes : ' + (data.activeThemes.join(', ') || 'aucun') }),
        el('div', { class: 'sx-card-meta', text: 'Extensions : ' + (data.enabledExtensions.join(', ') || 'aucune') })
      ])
    ]);
    return el('div', {}, [stats, el('div', { style: 'height:14px' }), quick, el('div', { style: 'height:14px' }), installed]);
  }

  function storeHero() {
    return el('div', { class: 'sx-store-hero' }, [
      el('p', { class: 'sx-eyebrow', text: 'StremioX Community' }),
      el('h3', { class: 'sx-store-title', text: 'Marketplace' }),
      el('p', { class: 'sx-store-subtitle', text: 'La communaut\u00e9 StremioX' }),
      el('div', { class: 'sx-search-wrap' }, [
        el('span', { class: 'sx-search-icon', text: '\u2315' }),
        el('input', {
          class: 'sx-search', type: 'search',
          placeholder: 'Rechercher une cr\u00e9ation, un auteur, une cat\u00e9gorie\u2026',
          value: state.search,
          oninput: function (event) {
            state.search = event.target.value;
            void renderCurrentFromCache(state.marketPayload);
          }
        })
      ])
    ]);
  }

  function marketTabs() {
    var nav = el('div', { class: 'sx-cats' });
    MARKET_TABS.forEach(function (tab) {
      nav.appendChild(el('button', {
        type: 'button', class: 'sx-cat', text: tab.label,
        'data-active': state.marketTab === tab.id ? 'true' : 'false',
        onclick: function () {
          state.marketTab = tab.id;
          void renderCurrentFromCache(state.marketPayload);
        }
      }));
    });
    return nav;
  }

  function matchesTab(entry, tab, installedMap) {
    if (tab === 'themes') return entry.kind === 'theme' && !isWidget(entry);
    if (tab === 'extensions') return entry.kind === 'extension' && !isWidget(entry);
    if (tab === 'widgets') return isWidget(entry);
    if (tab === 'popular') return Boolean(entry.featured);
    if (tab === 'new') return true;
    if (tab === 'installed') return installedMap[entry.id] !== undefined;
    return true;
  }

  function packageCard(entry, installedVersion, onDetails) {
    var source = sourceOf(entry);
    var image = el('img', { alt: '', src: '' });
    var art = el('div', { class: 'sx-store-art' }, [
      el('div', { class: 'sx-store-art-empty', text: String(entry.name || 'SX').slice(0, 2).toUpperCase() }),
      image
    ]);
    void mediaUrl(entry.id, 0, source).then(function (url) { if (url) image.src = url; });
    var needsUpdate = installedVersion !== undefined && compareVersions(entry.version, installedVersion) > 0;
    var primary = installedVersion === undefined
      ? button('Installer', function () {
          void action('marketplace/install', { id: entry.id, source: source }, entry.name + ' install\u00e9');
        }, 'primary')
      : needsUpdate
        ? button('Mettre \u00e0 jour', function () {
            void action('marketplace/update', { id: entry.id, source: source }, entry.name + ' mis \u00e0 jour');
          }, 'primary')
        : button('Install\u00e9', function () { /* already current */ });
    if (installedVersion !== undefined && !needsUpdate) primary.disabled = true;
    var score = entry.provenance && entry.validation
      ? 'Valid\u00e9 \u00b7 ' + entry.validation.status
      : trustOf(entry) === 'local' ? 'Catalogue local' : 'Catalogue sign\u00e9';
    return el('article', { class: 'sx-store-card' }, [
      art,
      el('div', { class: 'sx-store-body' }, [
        el('h4', { class: 'sx-store-name', text: entry.name }),
        el('div', { class: 'sx-store-author', text: (entry.author || 'Auteur inconnu') + (entry.authorUrl ? ' \u00b7 GitHub' : '') }),
        el('div', { class: 'sx-badges' }, statusBadges(entry, installedVersion)),
        el('p', { class: 'sx-store-desc', text: entry.description || 'Aucune description fournie par le cr\u00e9ateur.' }),
        el('div', { class: 'sx-store-footer' }, [
          el('span', { class: 'sx-store-score', text: score }),
          el('span', { class: 'sx-store-score', text: formatDate(entry.publishedAt) })
        ]),
        el('div', { class: 'sx-store-actions' }, [
          button('D\u00e9tails', onDetails), primary
        ])
      ])
    ]);
  }

  async function renderMarketplace(payload, error) {
    state.marketPayload = payload;
    var installedMap = {};
    payload.data.installed.forEach(function (item) { installedMap[item.id] = item.version; });
    var query = state.search.trim().toLowerCase();
    var entries = payload.data.entries.filter(function (entry) {
      if (!matchesTab(entry, state.marketTab, installedMap)) return false;
      if (!query) return true;
      var haystack = [
        entry.name, entry.id, entry.author, entry.category, entry.description,
        (entry.features || []).join(' ')
      ].join(' ').toLowerCase();
      return haystack.indexOf(query) >= 0;
    });
    if (state.marketTab === 'new') {
      entries.sort(function (left, right) {
        return Date.parse(right.publishedAt || '') - Date.parse(left.publishedAt || '');
      });
    } else {
      entries.sort(function (left, right) {
        if (Boolean(left.featured) !== Boolean(right.featured)) return left.featured ? -1 : 1;
        return String(left.name).toLowerCase() < String(right.name).toLowerCase() ? -1 : 1;
      });
    }
    function openDetails(entry) {
      state.detail = { type: 'package', id: entry.id, source: sourceOf(entry) };
      void loadView();
    }
    var cards = entries.map(function (entry) {
      return packageCard(entry, installedMap[entry.id], function () { openDetails(entry); });
    });
    if (state.marketTab === 'installed' && !query) {
      var knownIds = {};
      payload.data.entries.forEach(function (entry) { knownIds[entry.id] = true; });
      payload.data.installed.filter(function (record) { return !knownIds[record.id]; }).forEach(function (record) {
        cards.push(el('article', { class: 'sx-store-card' }, [
          el('div', { class: 'sx-store-body' }, [
            el('h4', { class: 'sx-store-name', text: record.id }),
            el('div', { class: 'sx-store-author', text: 'Installation locale \u00b7 ' + record.kind }),
            el('div', { class: 'sx-badges' }, [badge('v' + record.version), badge('local')]),
            el('p', { class: 'sx-store-desc', text: 'Ce paquet est install\u00e9 mais n\\'appara\u00eet pas dans le catalogue affich\u00e9.' }),
            el('div', { class: 'sx-store-actions' }, [
              button('D\u00e9sinstaller', function () {
                void action('marketplace/remove', { id: record.id }, record.id + ' d\u00e9sinstall\u00e9');
              }, 'danger')
            ])
          ])
        ]));
      });
    }
    var tab = MARKET_TABS.find(function (item) { return item.id === state.marketTab; }) || MARKET_TABS[0];
    var note = state.marketTab === 'popular'
      ? 'S\u00e9lection curat\u00e9e dans le catalogue sign\u00e9 ; aucun score simul\u00e9.'
      : state.marketTab === 'new'
        ? 'Tri par date de publication fournie par le catalogue sign\u00e9.'
        : state.marketTab === 'installed'
          ? 'Paquets pr\u00e9sents dans le registre d\\'installation local.'
          : entries.length + ' r\u00e9sultat(s) \u00b7 catalogue local et sources sign\u00e9es v\u00e9rifi\u00e9es.';
    var view = el('div', {}, [
      storeHero(),
      marketTabs(),
      storeSection(
        tab.label, note,
        cards.length ? cards : [empty(query ? 'Aucune cr\u00e9ation ne correspond \u00e0 cette recherche.' : 'Aucune cr\u00e9ation dans cette cat\u00e9gorie.')]
      )
    ]);
    return error ? withError(view, error) : view;
  }

  function infoCell(label, value) {
    return el('div', { class: 'sx-info' }, [
      el('span', { text: label }),
      el('strong', { text: value || '\u2014' })
    ]);
  }

  function permissionRow(permission) {
    return el('div', { class: 'sx-permission' }, [
      el('code', { text: permission }),
      el('span', { text: PERMISSION_HELP[permission] || 'Permission d\u00e9clar\u00e9e par le cr\u00e9ateur.' })
    ]);
  }

  async function renderPackageDetails(payload) {
    var details = payload.data;
    var entry = details.entry;
    var source = sourceOf(entry);
    var heroImage = el('img', { alt: '', src: '' });
    void mediaUrl(entry.id, 0, source).then(function (url) { if (url) heroImage.src = url; });
    var installed = details.installedVersion !== null;
    var needsUpdate = installed && compareVersions(entry.version, details.installedVersion) > 0;
    var primary = !installed
      ? button('Installer', function () {
          void action('marketplace/install', { id: entry.id, source: source }, entry.name + ' install\u00e9');
        }, 'primary')
      : needsUpdate
        ? button('Mettre \u00e0 jour', function () {
            void action('marketplace/update', { id: entry.id, source: source }, entry.name + ' mis \u00e0 jour');
          }, 'primary')
        : button('Install\u00e9', function () { /* already current */ });
    if (installed && !needsUpdate) primary.disabled = true;
    var actions = el('div', { class: 'sx-store-actions' }, [
      primary,
      installed ? button('D\u00e9sinstaller', function () {
        void action('marketplace/remove', { id: entry.id, source: source }, entry.name + ' d\u00e9sinstall\u00e9');
      }, 'danger') : null,
      button('Retour', function () { state.detail = null; void loadView(); })
    ].filter(Boolean));
    var links = el('div', { class: 'sx-links' }, [
      entry.authorUrl ? el('a', { class: 'sx-btn', href: entry.authorUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Profil GitHub' }) : null,
      entry.repository ? el('a', { class: 'sx-btn', href: entry.repository, target: '_blank', rel: 'noopener noreferrer', text: 'D\u00e9p\u00f4t source' }) : null,
      entry.homepage ? el('a', { class: 'sx-btn', href: entry.homepage, target: '_blank', rel: 'noopener noreferrer', text: 'Site officiel' }) : null
    ].filter(Boolean));
    var features = (entry.features || []).length
      ? el('ul', { class: 'sx-list' }, (entry.features || []).map(function (feature) {
          return el('li', { text: feature });
        }))
      : el('p', { class: 'sx-section-note', text: 'Aucune fonctionnalit\u00e9 d\u00e9clar\u00e9e.' });
    var permissions = (entry.permissions || []).length
      ? el('div', {}, (entry.permissions || []).map(permissionRow))
      : el('p', { class: 'sx-section-note', text: 'Aucune permission \u00e9tendue ; aucun acc\u00e8s r\u00e9seau ou stockage n\\'est autoris\u00e9.' });
    var gallery = el('div', { class: 'sx-screens' }, (entry.screenshots || []).map(function (relative, index) {
      var image = el('img', { class: 'sx-screen', alt: 'Capture ' + (index + 1), src: '' });
      void mediaUrl(entry.id, index, source).then(function (url) { if (url) image.src = url; });
      return image;
    }));
    var dependencies = details.dependencies.length
      ? el('ul', { class: 'sx-list' }, details.dependencies.map(function (dependency) {
          return el('li', {}, [
            dependency.id + ' v' + dependency.version + ' \u2014 ',
            el('code', { text: dependency.available ? 'disponible' : 'indisponible' })
          ]);
        }))
      : el('p', { class: 'sx-section-note', text: 'Aucune d\u00e9pendance.' });
    var compatibility;
    if (details.compatibilityStatus === 'unknown') {
      compatibility = el('div', { class: 'sx-section-note', text: 'Compatibilit\u00e9 inconnue : la version du Shell Stremio n\\'a pas pu \u00eatre d\u00e9tect\u00e9e. ' + (details.shellDetectionMessage || '') });
    } else if (details.compatibilityIssues.length) {
      compatibility = el('div', { class: 'sx-error', text: details.compatibilityIssues.join(' \u00b7 ') });
    } else {
      compatibility = badge('Compatible avec cet environnement', 'good');
    }
    var provenance = entry.provenance
      ? entry.provenance.source + ' \u00b7 ' + entry.provenance.trust + ' \u00b7 ' + entry.provenance.signatureCount + ' signature(s)'
      : 'Catalogue local';
    return el('div', {}, [
      el('button', {
        type: 'button', class: 'sx-btn sx-back', text: '\u2190 Marketplace',
        onclick: function () { state.detail = null; void loadView(); }
      }),
      el('div', { class: 'sx-detail-hero' }, [
        el('div', { class: 'sx-detail-art' }, [heroImage]),
        el('div', { class: 'sx-detail-body' }, [
          el('p', { class: 'sx-eyebrow', text: isWidget(entry) ? 'Widget communautaire' : entry.kind }),
          el('h3', { class: 'sx-detail-title', text: entry.name }),
          el('div', { class: 'sx-detail-meta', text: (entry.author || 'Auteur inconnu') + ' \u00b7 v' + entry.version }),
          el('p', { class: 'sx-detail-desc', text: entry.description || 'Aucune description fournie par le cr\u00e9ateur.' }),
          el('div', { class: 'sx-badges' }, statusBadges(entry, details.installedVersion || undefined)),
          el('div', { class: 'sx-info-grid' }, [
            infoCell('Cat\u00e9gorie', entry.category),
            infoCell('Licence', entry.license),
            infoCell('Publi\u00e9', formatDate(entry.publishedAt)),
            infoCell('Validation', entry.provenance && entry.validation ? entry.validation.status : 'catalogue sign\u00e9'),
            infoCell('Shell d\u00e9tect\u00e9', details.shellVersion ? 'v' + details.shellVersion : 'inconnu'),
            infoCell('Taille', entry.size ? Math.round(entry.size / 1024) + ' Ko' : null)
          ]),
          el('div', { class: 'sx-subhead', text: 'Installation' }),
          compatibility,
          actions,
          links
        ])
      ]),
      (entry.screenshots || []).length
        ? section('Captures', 'Images v\u00e9rifi\u00e9es par SHA-256 avant affichage.', [gallery])
        : null,
      section('Fonctionnalit\u00e9s', 'D\u00e9clarations fournies par le cr\u00e9ateur.', [features]),
      section('Permissions', 'Acc\u00e8s explicites et sandbox\u00e9s, valid\u00e9s \u00e0 l\\'installation.', [permissions]),
      section('D\u00e9pendances', 'Paquets requis pour une installation coh\u00e9rente.', [dependencies]),
      section('Historique', 'Journal des versions publi\u00e9 par le cr\u00e9ateur.', [
        el('pre', { class: 'sx-code', text: entry.changelog || 'Aucun historique fourni.' })
      ]),
      section('Provenance', 'Source immuable et empreinte du manifeste.', [
        el('div', { class: 'sx-card' }, [
          el('div', { class: 'sx-card-meta', text: provenance }),
          el('pre', { class: 'sx-code', text: entry.integrity['manifest.json'] || 'Aucune empreinte.' })
        ])
      ])
    ].filter(Boolean));
  }

  function renderCreator(payload) {
    var info = payload.data;
    var steps = [
      ['1', 'G\u00e9n\u00e9rer le projet', 'Utilisez le mod\u00e8le officiel depuis le d\u00e9p\u00f4t StremioX, ou la commande CLI locale, pour cr\u00e9er un projet qui vous appartient.'],
      ['2', 'D\u00e9crire la cr\u00e9ation', 'Renseignez ' + info.manifestFile + ' avec l\\'auteur, le d\u00e9p\u00f4t GitHub, les captures, les permissions et les empreintes SHA-256.'],
      ['3', 'Valider localement', 'La CLI v\u00e9rifie les deux manifestes, les hashes, la compatibilit\u00e9 et analyse statiquement le code source du sandbox.'],
      ['4', 'Proposer une publication', 'Poussez un tag immuable, puis ouvrez une Pull Request dans le d\u00e9p\u00f4t central. GitHub Actions valide avant signature.']
    ].map(function (item) {
      return el('div', { class: 'sx-step' }, [
        el('span', { class: 'sx-step-number', text: item[0] }),
        el('h4', { text: item[1] }),
        el('p', { text: item[2] })
      ]);
    });
    var ruleList = el('ul', { class: 'sx-list' }, info.rules.map(function (rule) {
      return el('li', { text: rule });
    }));
    var permissionList = el('div', { class: 'sx-badges' }, info.extensionPermissions.map(function (permission) {
      return badge(permission, 'accent');
    }));
    var command = [
      'stremiox marketplace publish template . --kind theme --id my-theme --name "My Theme"',
      '  --author "Your Name" --author-url https://github.com/YOU',
      '  --repository https://github.com/YOU/my-stremiox-theme',
      '',
      'stremiox marketplace publish validate .',
      '  --raw-base https://raw.githubusercontent.com/YOU/my-stremiox-theme/v1.0.0'
    ].join('\\n');
    var links = [
      ['Guide de publication', info.links.guide],
      ['Mod\u00e8le officiel', info.links.template],
      ['R\u00e8gles', info.links.rules],
      ['D\u00e9p\u00f4t du catalogue', info.links.catalog],
      ['Ouvrir une PR', info.links.submit]
    ].map(function (item) {
      return el('a', {
        class: 'sx-btn', href: item[1], target: '_blank', rel: 'noopener noreferrer', text: item[0]
      });
    });
    return el('div', {}, [
      el('div', { class: 'sx-store-hero' }, [
        el('p', { class: 'sx-eyebrow', text: 'Creator Space' }),
        el('h3', { class: 'sx-store-title', text: 'Espace cr\u00e9ateur' }),
        el('p', {
          class: 'sx-store-subtitle',
          text: 'Publiez vos cr\u00e9ations depuis votre propre d\u00e9p\u00f4t GitHub. StremioX ne demande jamais d\\'identifiants GitHub.'
        })
      ]),
      section('Parcours de publication', 'Quatre \u00e9tapes v\u00e9rifiables, sans compte ni secret dans l\\'application.', [
        el('div', { class: 'sx-steps' }, steps)
      ]),
      el('div', { style: 'height:14px' }),
      section('R\u00e8gles de s\u00e9curit\u00e9', 'Ces r\u00e8gles sont appliqu\u00e9es par la validation locale et par GitHub Actions.', [ruleList]),
      el('div', { style: 'height:14px' }),
      section('Permissions des extensions', 'Seules ces permissions sandbox\u00e9es sont accept\u00e9es.', [permissionList]),
      el('div', { style: 'height:14px' }),
      section('Commandes locales', 'G\u00e9n\u00e9ration et validation re\u00e9elles ; aucune cr\u00e9ation factice n\\'est ajout\u00e9e au catalogue.', [
        el('div', { class: 'sx-card' }, [
          el('pre', { class: 'sx-code', text: command }),
          el('div', { class: 'sx-links' }, links)
        ])
      ])
    ]);
  }

  async function renderThemes(payload) {
    var themes = payload.data;
    var cards = themes.map(function (theme) {
      var actions = el('div', { class: 'sx-card-actions' }, [
        theme.enabled
          ? button('D\u00e9sactiver', function () { void action('themes/disable', { id: theme.id }, theme.name + ' d\u00e9sactiv\u00e9'); })
          : button('Activer', function () { void action('themes/enable', { id: theme.id }, theme.name + ' activ\u00e9'); }, 'primary'),
        button('Aper\u00e7u', async function () {
          try {
            var preview = await api('themes/preview?id=' + encodeURIComponent(theme.id));
            showThemePreview(theme.name, preview.data.css);
          } catch (error) { toast(error.message || 'Aper\u00e7u indisponible', 'error'); }
        }),
        button('Supprimer', function () { void action('themes/remove', { id: theme.id }, theme.name + ' supprim\u00e9'); }, 'danger')
      ]);
      var flags = el('div', { class: 'sx-badges' }, [
        theme.enabled ? badge('actif', 'good') : badge('inactif'),
        badge(theme.valid ? 'int\u00e8gre' : 'invalide', theme.valid ? 'good' : 'warn'),
        badge(theme.compatible ? 'compatible' : 'incompatible', theme.compatible ? 'good' : 'warn'),
        theme.version ? badge('v' + theme.version) : null
      ]);
      return el('div', { class: 'sx-card' }, [
        el('h4', { class: 'sx-card-title', text: theme.name }),
        el('div', { class: 'sx-card-meta', text: theme.id + (theme.shellRange ? ' \u00b7 Stremio ' + theme.shellRange : '') }),
        flags,
        theme.issues.length ? el('div', { class: 'sx-error', text: theme.issues.join(' \u00b7 ') }) : null,
        actions
      ]);
    });
    var gallery = await Promise.all(themes.slice(0, 6).map(async function (theme) {
      var css = '';
      try {
        var preview = await api('themes/preview?id=' + encodeURIComponent(theme.id));
        css = preview.data.css;
      } catch (error) { css = ''; }
      var frame = el('iframe', {
        class: 'sx-preview-mini', title: 'Aper\u00e7u de ' + theme.name,
        srcdoc: previewDocument(css), sandbox: ''
      });
      return el('div', { class: 'sx-gallery-card' }, [
        frame,
        el('p', { class: 'sx-gallery-title', text: theme.name }),
        el('div', { class: 'sx-card-actions' }, [
          button('Aper\u00e7u complet', async function () {
            try {
              var full = await api('themes/preview?id=' + encodeURIComponent(theme.id));
              showThemePreview(theme.name, full.data.css);
            } catch (error) { toast(error.message || 'Aper\u00e7u indisponible', 'error'); }
          })
        ])
      ]);
    }));
    return el('div', {}, [
      section('Galerie d\\'aper\u00e7us', 'Aper\u00e7us isol\u00e9s, g\u00e9n\u00e9r\u00e9s depuis les feuilles de style install\u00e9es.', gallery.length ? gallery : [empty('Installez un th\u00e8me pour voir la galerie.')]),
      el('div', { style: 'height:14px' }),
      section('Th\u00e8mes install\u00e9s', 'Activation, aper\u00e7u isol\u00e9 et suppression via l\\'API des th\u00e8mes.', cards.length ? cards : [empty('Aucun th\u00e8me install\u00e9. Installez-en un depuis le Marketplace.')])
    ]);
  }

  function previewDocument(css) {
    var safeCss = String(css || '').replace(/<\\/style/gi, '<\\\\/style');
    return '<!doctype html><html><head><meta charset="utf-8"><style>' + safeCss +
      '</style><style>body{font:14px system-ui;background:#17151f;color:#f4f1ff;margin:0;padding:20px}' +
      '.demo{padding:18px;border-radius:12px;background:#211d2e;border:1px solid rgba(255,255,255,.1)}' +
      '.demo button{padding:8px 14px;border:0;border-radius:8px;background:#9a7cff;color:#fff}</style></head>' +
      '<body><div class="demo"><h3>Aper\u00e7u du th\u00e8me</h3><p>Les styles sont isol\u00e9s dans cette iframe.</p>' +
      '<button>Exemple de bouton</button></div></body></html>';
  }

  function showThemePreview(name, css) {
    var frame = el('iframe', { class: 'sx-preview', title: 'Aper\u00e7u de ' + name, srcdoc: previewDocument(css), sandbox: '' });
    var panel = el('div', {}, [
      el('button', { type: 'button', class: 'sx-btn sx-back', text: '\u2190 Th\u00e8mes', onclick: function () { void loadView(); } }),
      el('h3', { class: 'sx-section-title', text: 'Aper\u00e7u : ' + name }),
      frame,
      el('pre', { class: 'sx-code', text: String(css || '').slice(0, 20000) })
    ]);
    var target = content();
    if (target) { revokeUrls(); target.textContent = ''; target.appendChild(panel); }
  }

  function showDiagnostics(report) {
    var tone = report.status === 'ok' ? 'good' : report.status === 'error' ? 'fail' : 'warn';
    var rows = report.checks.map(function (check) {
      return el('div', { class: 'sx-check-row' }, [
        el('span', { class: 'sx-check-dot ' + check.status }),
        el('div', {}, [
          el('strong', { text: check.label }),
          el('div', { class: 'sx-card-meta', text: check.detail })
        ])
      ]);
    });
    var panel = el('div', {}, [
      el('button', { type: 'button', class: 'sx-btn sx-back', text: '\u2190 Param\u00e8tres', onclick: function () { void loadView(); } }),
      el('div', { class: 'sx-card' }, [
        el('h3', { class: 'sx-section-title', text: 'Diagnostics locaux' }),
        el('div', { class: 'sx-badges' }, [
          badge(report.status, tone),
          badge(report.mode),
          badge(report.summary.pass + ' OK'),
          badge(report.summary.warn + ' \u00e0 surveiller', report.summary.warn ? 'warn' : '')
        ]),
        el('div', { style: 'height:10px' }),
        el('div', {}, rows),
        el('p', { class: 'sx-section-note', text: 'Aucune modification, aucun secret et aucun t\u00e9l\u00e9chargement pendant ce diagnostic.' })
      ])
    ]);
    var target = content();
    if (target) { target.textContent = ''; target.appendChild(panel); }
  }

  async function renderExtensions(payload) {
    var extensions = payload.data;
    var cards = extensions.map(function (extension) {
      var permissions = el('div', { class: 'sx-badges' },
        (extension.permissions || []).map(function (permission) { return badge(permission, 'accent'); })
      );
      var actions = el('div', { class: 'sx-card-actions' }, [
        extension.enabled
          ? button('D\u00e9sactiver', function () { void action('extensions/disable', { id: extension.id }, extension.name + ' d\u00e9sactiv\u00e9e'); })
          : button('Activer', function () { void action('extensions/enable', { id: extension.id }, extension.name + ' activ\u00e9e'); }, 'primary'),
        button('Supprimer', function () { void action('extensions/remove', { id: extension.id }, extension.name + ' supprim\u00e9e'); }, 'danger')
      ]);
      return el('div', { class: 'sx-card' }, [
        el('h4', { class: 'sx-card-title', text: extension.name }),
        el('div', { class: 'sx-card-meta', text: extension.id + (extension.version ? ' \u00b7 v' + extension.version : '') }),
        permissions,
        el('div', { class: 'sx-badges' }, [
          extension.enabled ? badge('active', 'good') : badge('inactive'),
          badge(extension.valid ? 'int\u00e8gre' : 'invalide', extension.valid ? 'good' : 'warn'),
          badge(extension.compatible ? 'compatible' : 'incompatible', extension.compatible ? 'good' : 'warn')
        ]),
        extension.issues.length ? el('div', { class: 'sx-error', text: extension.issues.join(' \u00b7 ') }) : null,
        actions
      ]);
    });
    var browse = el('div', { class: 'sx-card' }, [
      el('p', { class: 'sx-card-desc', text: 'Les extensions du catalogue sont dans le Marketplace, avec licence, version et source sign\u00e9e.' }),
      el('div', { class: 'sx-card-actions' }, [button('Ouvrir le Marketplace', function () { state.marketTab = 'extensions'; state.view = 'marketplace'; renderTabs(); void loadView(); }, 'primary')])
    ]);
    return el('div', {}, [
      section('Extensions install\u00e9es', 'Permissions sandbox\u00e9es : badge, notice, style-css.', cards.length ? cards : [empty('Aucune extension install\u00e9e.')]),
      el('div', { style: 'height:14px' }),
      browse
    ]);
  }

  async function renderUpdates(payload) {
    var items = payload.data;
    var cards = items.map(function (item) {
      var flags = el('div', { class: 'sx-badges' }, [
        badge(item.kind, 'accent'),
        item.updateAvailable ? badge('v' + item.currentVersion + ' \u2192 v' + item.availableVersion, 'warn') : badge('\u00e0 jour', 'good')
      ]);
      var actions = el('div', { class: 'sx-card-actions' }, [
        item.updateAvailable ? button('Mettre \u00e0 jour', function () {
          void action('marketplace/update', { id: item.id, source: item.source === 'local' ? undefined : item.source }, item.id + ' mis \u00e0 jour');
        }, 'primary') : null
      ]);
      return el('div', { class: 'sx-card' }, [
        el('h4', { class: 'sx-card-title', text: item.id }), flags,
        item.error ? el('div', { class: 'sx-error', text: item.error }) : null, actions
      ]);
    });
    var available = items.filter(function (item) { return item.updateAvailable; }).length;
    var checked = state.lastUpdateCheck;
    var statusText = checked === null
      ? 'V\u00e9rification \u00e0 la demande. Aucune mise \u00e0 jour n\\'est appliqu\u00e9e automatiquement.'
      : 'Derni\u00e8re v\u00e9rification : ' + checked + ' \u00b7 ' + available + ' mise(s) disponible(s).';
    var statusCard = el('div', { class: 'sx-card' }, [
      el('div', { class: 'sx-card-meta', text: statusText }),
      el('div', { class: 'sx-card-actions' }, [
        button('V\u00e9rifier les mises \u00e0 jour', async function () {
          setBusy(true);
          toast('V\u00e9rification des catalogues\u2026', 'busy', true);
          try {
            await api('updates');
            state.lastUpdateCheck = new Date().toLocaleTimeString();
            await loadView();
            toast('V\u00e9rification termin\u00e9e', 'ok');
          } catch (error) {
            hideToast();
            toast(error instanceof Error ? error.message : String(error), 'error');
          } finally { setBusy(false); }
        }, 'primary')
      ])
    ]);
    return el('div', {}, [
      statusCard,
      el('div', { style: 'height:12px' }),
      section('Mises \u00e0 jour des packages', 'Comparaison read-only entre le catalogue sign\u00e9 et les versions install\u00e9es.', cards.length ? cards : [empty('Aucun package install\u00e9 via le Marketplace.')])
    ]);
  }

  async function renderSettings(payload) {
    var data = payload.data;
    var sourceCards = data.sources.map(function (source) {
      var keys = Object.keys(source.publicKeys || {});
      var removeArmed = false;
      var removeButton = button('Supprimer', function () {
        if (!removeArmed) {
          removeArmed = true;
          removeButton.textContent = 'Confirmer la suppression';
          removeButton.setAttribute('aria-label', 'Confirmer la suppression de ' + source.name);
          return;
        }
        void action('settings/sources/remove', { name: source.name, confirmed: true }, source.name + ' supprim\u00e9e');
      }, 'danger');
      return el('div', { class: 'sx-card' }, [
        el('h4', { class: 'sx-card-title', text: source.label || source.name }),
        el('div', { class: 'sx-card-meta', text: source.url }),
        el('div', { class: 'sx-badges' }, [
          badge(source.enabled ? 'activ\u00e9e' : 'd\u00e9sactiv\u00e9e', source.enabled ? 'good' : 'warn'),
          badge(source.trust, 'accent'),
          badge(keys.length + ' cl\u00e9(s)'),
          badge(source.minSignatures + ' signature(s) requise(s)')
        ]),
        el('div', { class: 'sx-card-actions' }, [removeButton])
      ]);
    });
    var overlay = el('div', { class: 'sx-card' }, [
      el('h4', { class: 'sx-card-title', text: 'Overlay' }),
      el('ul', { class: 'sx-list' }, [
        el('li', { text: 'H\u00f4te : ' + data.overlay.host + ':' + data.overlay.port }),
        el('li', { text: 'Source WebUI : ' + data.overlay.sourceUrl }),
        el('li', { text: 'Build : ' + data.overlay.uiBuild }),
        el('li', { text: 'Backend actif : ' + (data.overlay.activeBackendPort || 'aucun') }),
        el('li', { text: 'Marqueur discret : ' + (data.overlay.showBadge ? 'oui' : 'non') })
      ])
    ]);
    var storageData = data.storage || {};
    var storage = el('div', { class: 'sx-card' }, [
      el('h4', { class: 'sx-card-title', text: 'Stockage du Marketplace' }),
      el('ul', { class: 'sx-list' }, [
        el('li', { text: 'Sources : ' + (storageData.sources || 'inconnu') }),
        el('li', { text: 'Snapshots : ' + (storageData.snapshots || 'inconnu') }),
        el('li', { text: 'Journal : ' + (storageData.audit || 'inconnu') })
      ])
    ]);
    var audit = data.audit.length
      ? el('ul', { class: 'sx-list' }, data.audit.map(function (item) {
          return el('li', {}, [item.action + ' \u00b7 ' + item.decision + ' \u00b7 ', el('code', { text: item.id || item.source })]);
        }))
      : empty('Aucune op\u00e9ration enregistr\u00e9e.');
    return el('div', {}, [
      section('Sources du Marketplace', 'Chaque source est v\u00e9rifi\u00e9e avec des cl\u00e9s Ed25519 \u00e9pingl\u00e9es.', sourceCards.length ? sourceCards : [empty('Aucune source enregistr\u00e9e.')]),
      el('div', { class: 'sx-card-actions' }, [
        button('Actualiser les sources', function () { void action('settings/sources/refresh', {}, 'Sources actualis\u00e9es'); }, 'primary'),
        button('Ajouter la source communautaire', function () { void action('settings/sources/add-default', {}, 'Source communautaire ajout\u00e9e'); })
      ]),
      el('div', { style: 'height:14px' }),
      section('Backend', 'Connexion loopback et contexte de compatibilit\u00e9.', [overlay]),
      el('div', { style: 'height:14px' }),
      section('Stockage', 'Chemins r\u00e9solus par cette interface ; comparez-les avec \`stremiox marketplace sources paths\`.', [storage]),
      el('div', { style: 'height:14px' }),
      section('Journal d\\'audit', 'Derni\u00e8res d\\'\u00e9cisions d\\'installation, mise \u00e0 jour et suppression.', [audit]),
      el('div', { style: 'height:14px' }),
      section('Diagnostics', 'V\u00e9rifications locales en lecture seule : Stremio, backups, patch, overlay, catalogue.', [
        el('div', { class: 'sx-card' }, [
          el('div', { class: 'sx-card-actions' }, [
            button('Ex\u00e9cuter les diagnostics', async function () {
              setBusy(true);
              toast('Diagnostic en cours\u2026', 'busy', true);
              try {
                var report = await api('doctor');
                hideToast();
                showDiagnostics(report.data);
              } catch (error) {
                hideToast();
                toast(error instanceof Error ? error.message : String(error), 'error');
              } finally { setBusy(false); }
            }, 'primary')
          ])
        ])
      ])
    ]);
  }

  function renderAbout(payload) {
    var data = payload.data;
    return section('StremioX ' + data.version, 'Interface intégrée à Stremio Desktop, sans modifier la WebUI officielle.', [
      el('div', { class: 'sx-card' }, [
        el('p', { class: 'sx-card-desc', text: data.status }),
        el('ul', { class: 'sx-list' }, [
          el('li', { text: 'Build WebUI : ' + data.overlay.uiBuild }),
          el('li', { text: 'Source : ' + data.overlay.sourceUrl }),
          el('li', { text: 'D\u00e9marr\u00e9 le : ' + data.overlay.startedAt })
        ]),
        el('div', { class: 'sx-card-actions' }, [
          el('a', { class: 'sx-btn', href: data.repository, target: '_blank', rel: 'noopener noreferrer', text: 'D\u00e9p\u00f4t GitHub' })
        ])
      ])
    ]);
  }

  async function renderCurrentFromCache(payload) {
    var target = content();
    if (!target) return;
    revokeUrls();
    target.textContent = '';
    try {
      var view;
      if (state.view === 'marketplace' && state.detail && state.detail.type === 'package') {
        var detailPayload = await api('marketplace/details?id=' + encodeURIComponent(state.detail.id) +
          (state.detail.source ? '&source=' + encodeURIComponent(state.detail.source) : ''));
        view = await renderPackageDetails(detailPayload);
      } else if (state.view === 'home') view = await renderHome(payload);
      else if (state.view === 'marketplace') view = await renderMarketplace(payload, null);
      else if (state.view === 'creator') view = await renderCreator(payload);
      else if (state.view === 'themes') view = await renderThemes(payload);
      else if (state.view === 'extensions') view = await renderExtensions(payload);
      else if (state.view === 'updates') view = await renderUpdates(payload);
      else if (state.view === 'settings') view = await renderSettings(payload);
      else view = renderAbout(payload);
      target.appendChild(view);
    } catch (error) {
      target.appendChild(el('div', { class: 'sx-error', text: error instanceof Error ? error.message : String(error) }));
    }
  }

  async function loadView() {
    var target = content();
    if (!target) return;
    setBusy(true);
    try {
      var routes = {
        home: 'state', marketplace: 'marketplace', creator: 'marketplace/creator', themes: 'themes',
        extensions: 'extensions', settings: 'settings', updates: 'updates', about: 'about'
      };
      var payload = (state.view === 'marketplace' && state.detail)
        ? undefined
        : await api(routes[state.view] || 'state');
      await renderCurrentFromCache(payload);
    } catch (error) {
      target.textContent = '';
      target.appendChild(el('div', { class: 'sx-error', text: error instanceof Error ? error.message : String(error) }));
    } finally {
      setBusy(false);
    }
  }

  function toggle(open) {
    var next = open === undefined ? document.documentElement.getAttribute('data-stremiox-panel') !== 'open' : open;
    document.documentElement.setAttribute('data-stremiox-panel', next ? 'open' : 'closed');
    if (next) void loadView();
    else revokeUrls();
  }

  function init() {
    if (document.getElementById('stremiox-panel')) return;
    document.title = 'StremioX';
    document.documentElement.setAttribute('data-stremiox-overlay', '1');
    var backdrop = el('div', { id: 'stremiox-panel-backdrop', onclick: function () { toggle(false); } });
    var panel = el('div', { id: 'stremiox-panel', role: 'dialog', 'aria-label': 'StremioX' }, [
      el('header', { class: 'sx-header' }, [
        el('div', { class: 'sx-title-row' }, [
          el('div', {}, [
            el('h2', { id: 'stremiox-header-title', class: 'sx-title', text: 'StremioX' }),
            el('p', { id: 'stremiox-header-subtitle', class: 'sx-subtitle', text: 'Personnalisation int\u00e9gr\u00e9e \u00b7 v' + VERSION })
          ]),
          el('span', { class: 'sx-header-hint', text: 'Ctrl + Maj + S' }),
          el('button', { type: 'button', class: 'sx-close', 'aria-label': 'Fermer', text: '\u00d7', onclick: function () { toggle(false); } })
        ])
      ]),
      el('nav', { id: 'stremiox-tabs', class: 'sx-tabs' }),
      el('div', { id: 'stremiox-content', class: 'sx-content' })
    ]);
    var launcher = el('button', {
      id: 'stremiox-launcher', type: 'button', title: 'Ouvrir StremioX (Ctrl + Maj + S)', 'aria-label': 'Ouvrir StremioX',
      onclick: function () { toggle(); }
    });
    var toastNode = el('div', { id: 'stremiox-toast', class: 'sx-toast', role: 'status', 'data-visible': 'false' });
    document.body.appendChild(backdrop);
    document.body.appendChild(panel);
    document.body.appendChild(launcher);
    document.body.appendChild(toastNode);
    document.addEventListener('keydown', function (event) {
      var open = document.documentElement.getAttribute('data-stremiox-panel') === 'open';
      if (event.key === 'Escape' && open) { toggle(false); return; }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        toggle(!open);
      }
    });
    renderTabs();
  }

  if (document.body) init();
  else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
`;
}
