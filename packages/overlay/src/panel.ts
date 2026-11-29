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
  width: 440px;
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
  var VIEWS = ['home', 'marketplace', 'themes', 'extensions', 'settings', 'updates', 'about'];
  var LABELS = {
    home: 'Accueil', marketplace: 'Marketplace', themes: 'Th\u00e8mes',
    extensions: 'Extensions', settings: 'Param\u00e8tres', updates: 'Mises \u00e0 jour', about: '\u00c0 propos'
  };
  var state = {
    view: 'home', detail: null, kind: 'all', search: '', objectUrls: [],
    toastTimer: null, lastUpdateCheck: null, diagnostics: null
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

  function renderTabs() {
    var tabs = document.getElementById('stremiox-tabs');
    if (!tabs) return;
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

  function packageCard(entry, installedVersion, onDetails) {
    var source = entry.provenance ? entry.provenance.source : undefined;
    var thumb = el('img', { class: 'sx-thumb', alt: '', src: '' });
    void mediaUrl(entry.id, 0, source).then(function (url) { if (url) thumb.src = url; });
    var trust = entry.provenance ? entry.provenance.trust : (entry.trust || 'local');
    var badges = el('div', { class: 'sx-badges' }, [
      entry.featured ? badge('\u2605 S\u00e9lection', 'featured') : null,
      badge(entry.kind, 'accent'),
      badge(trust, trust === 'verified' ? 'verified' : trust === 'community' ? 'community' : ''),
      entry.provenance ? badge(entry.provenance.signatureCount + ' signature(s)', 'verified') : null,
      badge('v' + entry.version),
      installedVersion ? badge('install\u00e9 v' + installedVersion, 'good') : null
    ]);
    var actions = el('div', { class: 'sx-card-actions' }, [
      button('D\u00e9tails', onDetails),
      installedVersion
        ? button('D\u00e9sinstaller', function () {
            void action('marketplace/remove', { id: entry.id, source: source }, entry.name + ' d\u00e9sinstall\u00e9');
          }, 'danger')
        : button('Installer', function () {
            void action('marketplace/install', { id: entry.id, source: source }, entry.name + ' install\u00e9');
          }, 'primary')
    ]);
    return el('div', { class: 'sx-card' }, [
      el('div', { class: 'sx-card-row' }, [thumb, el('div', { class: 'sx-card-main' }, [
        el('h4', { class: 'sx-card-title', text: entry.name }),
        el('div', { class: 'sx-card-meta', text: (entry.author || 'Auteur inconnu') + (entry.category ? ' \u00b7 ' + entry.category : '') }),
        el('p', { class: 'sx-card-desc', text: entry.description || 'Aucune description.' }),
        badges,
        actions
      ])])
    ]);
  }

  async function renderMarketplace(payload, error) {
    var entries = payload.data.entries.slice();
    var query = state.search.trim().toLowerCase();
    if (state.kind !== 'all') entries = entries.filter(function (entry) { return entry.kind === state.kind; });
    if (query) entries = entries.filter(function (entry) {
      return (entry.name + ' ' + entry.id + ' ' + (entry.description || '')).toLowerCase().indexOf(query) >= 0;
    });
    entries.sort(function (left, right) {
      if (Boolean(left.featured) !== Boolean(right.featured)) return left.featured ? -1 : 1;
      return String(left.name).toLowerCase() < String(right.name).toLowerCase() ? -1 : 1;
    });
    var installedMap = {};
    payload.data.installed.forEach(function (item) { installedMap[item.id] = item.version; });
    function openDetails(entry) {
      state.detail = { type: 'package', id: entry.id, source: entry.provenance ? entry.provenance.source : undefined };
      void loadView();
    }
    var featured = state.kind === 'all' && !query
      ? entries.filter(function (entry) { return entry.featured; })
      : [];
    var mainEntries = featured.length > 0
      ? entries.filter(function (entry) { return !entry.featured; })
      : entries;
    var cards = mainEntries.map(function (entry) { return packageCard(entry, installedMap[entry.id], function () { openDetails(entry); }); });
    var toolbar = el('div', { class: 'sx-toolbar' }, [
      el('input', {
        class: 'sx-input', type: 'search', placeholder: 'Rechercher un package\u2026', value: state.search,
        oninput: function (event) { state.search = event.target.value; void renderCurrentFromCache(payload); }
      }),
      button('Tous', function () { state.kind = 'all'; void renderCurrentFromCache(payload); }, state.kind === 'all' ? 'primary' : ''),
      button('Th\u00e8mes', function () { state.kind = 'theme'; void renderCurrentFromCache(payload); }, state.kind === 'theme' ? 'primary' : ''),
      button('Extensions', function () { state.kind = 'extension'; void renderCurrentFromCache(payload); }, state.kind === 'extension' ? 'primary' : '')
    ]);
    var view = el('div', {}, [
      toolbar,
      featured.length > 0
        ? section('S\u00e9lection', 'Paquets mis en avant dans le catalogue sign\u00e9.',
            featured.map(function (entry) { return packageCard(entry, installedMap[entry.id], function () { openDetails(entry); }); }))
        : null,
      section('Marketplace', entries.length + ' r\u00e9sultat(s) \u00b7 sources sign\u00e9es et catalogue local.', cards.length ? cards : [empty('Aucun package ne correspond \u00e0 cette recherche.')])
    ]);
    return error ? withError(view, error) : view;
  }

  async function renderPackageDetails(payload) {
    var details = payload.data;
    var entry = details.entry;
    var source = entry.provenance ? entry.provenance.source : undefined;
    var thumb = el('img', { class: 'sx-thumb', alt: '', src: '' });
    void mediaUrl(entry.id, 0, source).then(function (url) { if (url) thumb.src = url; });
    var compatibility = details.compatibilityIssues.length
      ? el('div', { class: 'sx-error', text: details.compatibilityIssues.join(' \u00b7 ') })
      : badge('Compatible', 'good');
    var dependencies = details.dependencies.length
      ? el('ul', { class: 'sx-list' }, details.dependencies.map(function (dependency) {
          return el('li', {}, [
            dependency.id + ' v' + dependency.version + ' \u2014 ',
            el('code', { text: dependency.available ? 'disponible' : 'indisponible' })
          ]);
        }))
      : el('p', { class: 'sx-section-note', text: 'Aucune d\u00e9pendance.' });
    var installed = details.installedVersion !== null;
    var actions = el('div', { class: 'sx-card-actions' }, [
      installed
        ? button('D\u00e9sinstaller', function () {
            void action('marketplace/remove', { id: entry.id, source: source }, entry.name + ' d\u00e9sinstall\u00e9');
          }, 'danger')
        : button('Installer', function () {
            void action('marketplace/install', { id: entry.id, source: source }, entry.name + ' install\u00e9');
          }, 'primary'),
      button('Retour', function () { state.detail = null; void loadView(); })
    ]);
    return el('div', {}, [
      el('button', { type: 'button', class: 'sx-btn sx-back', text: '\u2190 Marketplace', onclick: function () { state.detail = null; void loadView(); } }),
      el('div', { class: 'sx-card' }, [
        el('div', { class: 'sx-card-row' }, [thumb, el('div', { class: 'sx-card-main' }, [
          el('h3', { class: 'sx-card-title', text: entry.name }),
          el('div', { class: 'sx-card-meta', text: (entry.author || 'Auteur inconnu') + ' \u00b7 v' + entry.version }),
          el('p', { class: 'sx-card-desc', text: entry.description || 'Aucune description.' }),
          el('div', { class: 'sx-badges' }, [
            entry.featured ? badge('\u2605 S\u00e9lection', 'featured') : null,
            badge(entry.kind, 'accent'),
            badge(entry.provenance ? entry.provenance.trust : (entry.trust || 'local'), 'verified'),
            entry.provenance ? badge(entry.provenance.signatureCount + ' signature(s)', 'verified') : null,
            entry.homepage ? el('a', { class: 'sx-badge', href: entry.homepage, target: '_blank', rel: 'noopener noreferrer', text: 'Site de l\\'\u00e9diteur' }) : null
          ]),
          el('div', { style: 'height:10px' }), compatibility,
          el('h4', { class: 'sx-section-title', text: 'D\u00e9pendances' }), dependencies,
          actions
        ])])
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
      el('div', { class: 'sx-card-actions' }, [button('Ouvrir le Marketplace', function () { state.kind = 'extension'; state.view = 'marketplace'; renderTabs(); void loadView(); }, 'primary')])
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
      return el('div', { class: 'sx-card' }, [
        el('h4', { class: 'sx-card-title', text: source.label || source.name }),
        el('div', { class: 'sx-card-meta', text: source.url }),
        el('div', { class: 'sx-badges' }, [
          badge(source.enabled ? 'activ\u00e9e' : 'd\u00e9sactiv\u00e9e', source.enabled ? 'good' : 'warn'),
          badge(source.trust, 'accent'),
          badge(keys.length + ' cl\u00e9(s)'),
          badge(source.minSignatures + ' signature(s) requise(s)')
        ]),
        el('div', { class: 'sx-card-actions' }, [
          button('Supprimer', function () { void action('settings/sources/remove', { name: source.name }, source.name + ' supprim\u00e9e'); }, 'danger')
        ])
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
        home: 'state', marketplace: 'marketplace', themes: 'themes',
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
    document.documentElement.setAttribute('data-stremiox-overlay', '1');
    var backdrop = el('div', { id: 'stremiox-panel-backdrop', onclick: function () { toggle(false); } });
    var panel = el('div', { id: 'stremiox-panel', role: 'dialog', 'aria-label': 'StremioX' }, [
      el('header', { class: 'sx-header' }, [
        el('div', { class: 'sx-title-row' }, [
          el('div', {}, [
            el('h2', { class: 'sx-title', text: 'StremioX' }),
            el('p', { class: 'sx-subtitle', text: 'Personnalisation int\u00e9gr\u00e9e \u00b7 v' + VERSION })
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
      text: 'SX', onclick: function () { toggle(); }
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
