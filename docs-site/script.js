(function () {
  "use strict";

  var translations = {
    fr: {
      "meta.title": "StremioX — Personnalisation réversible pour Stremio Desktop",
      "meta.description": "StremioX ajoute des thèmes, des extensions isolées, une place de marché signée et un panneau de contrôle intégré à l'application officielle Stremio Desktop sur Windows — de façon réversible et locale.",
      "meta.ogTitle": "StremioX — Personnalisation réversible pour Stremio Desktop",
      "meta.ogDescription": "Thèmes, extensions isolées, place de marché signée et panneau de contrôle intégré. L'application officielle reste officielle.",
      "brand.aria": "Accueil StremioX",
      "nav.aria": "Navigation principale",
      "nav.features": "Fonctionnalités",
      "nav.how": "Comment ça marche",
      "nav.safety": "Sécurité",
      "nav.marketplace": "Place de marché",
      "lang.select": "Choisir la langue",
      "lang.fr": "Français",
      "lang.en": "English",
      "lang.label.fr": "🇫🇷 FR",
      "lang.label.en": "🇬🇧 EN",
      "hero.eyebrow": "Version 0.2.1 · Windows x64 · Stremio Desktop 4.4.181",
      "hero.h1a": "Faites de Stremio le vôtre.",
      "hero.h1b": "Tout en restant officiel.",
      "hero.lead": "StremioX ajoute des thèmes, des extensions isolées, une place de marché signée et un panneau de contrôle intégré à la vraie application Stremio Desktop. Chaque modification est sauvegardée, ciblée et réversible.",
      "hero.installLabel": "Une commande dans PowerShell",
      "hero.copy": "Copier",
      "hero.copyAria": "Copier la commande",
      "hero.installNote": "ZIP vérifié + fichier SHA-256. Aucune donnée de compte ou de bibliothèque n'est lue.",
      "hero.copySuccess": "Commande copiée dans le presse-papiers.",
      "hero.copyFallbackSuccess": "Commande copiée dans le presse-papiers.",
      "hero.copyFail": "Copie échouée — sélectionnez la commande manuellement.",
      "hero.download": "Télécharger v0.2.1",
      "hero.quickStart": "Lire le guide de démarrage",
      "hero.bannerAlt": "Bannière StremioX : une couche de personnalisation réversible pour Stremio Desktop",
      "hero.caption": "Interface officielle · superposition locale · état isolé",
      "metrics.aria": "Principes de conception",
      "metrics.asar": "Correctifs ASAR",
      "metrics.loopback": "Liaison locale uniquement",
      "metrics.signing": "Sources de catalogues signées",
      "metrics.rollback": "Retour en arrière complet",
      "features.kicker": "Fonctionnalités",
      "features.h2": "Tout passe par l'application officielle.",
      "features.p": "StremioX lance le vrai exécutable Stremio avec une URL d'interface web prise en charge. Aucun lecteur de remplacement, aucun client forké et aucune modification de l'interface Stremio.",
      "features.c1.title": "Le panneau de contrôle",
      "features.c1.p": "Appuyez sur <kbd>Ctrl</kbd> + <kbd>Maj</kbd> + <kbd>S</kbd> dans Stremio. Sept onglets basés sur l'API gèrent le correctif, la place de marché, les thèmes, les extensions, les paramètres, les mises à jour et les diagnostics.",
      "features.c2.title": "Thèmes CSS uniquement",
      "features.c2.p": "Les paquets validés composent une couche de style isolée, vérifiée par rapport à la version de l'interface détectée. Le JavaScript dans les thèmes est refusé.",
      "features.c3.title": "Extensions isolées",
      "features.c3.p": "Les extensions déclarent des autorisations explicites et s'exécutent dans une iframe d'origine opaque avec une CSP stricte : pas de réseau, de stockage, de cookies ou d'accès DOM arbitraire.",
      "features.c4.title": "Place de marché signée",
      "features.c4.p": "Les sources HTTPS sont épinglées par clé publique. Les catalogues ne peuvent pas s'auto-faire confiance ; les octets des paquets doivent correspondre à leur table SHA-256 publiée avant installation.",
      "features.c5.title": "Réversible par conception",
      "features.c5.p": "Une sauvegarde vérifiée est créée avant toute modification. Retirez le correctif en une commande ; chaque cible gérée est restaurée depuis une sauvegarde contrôlée.",
      "features.c6.title": "Diagnostic intégré",
      "features.c6.p": "<code>stremiox doctor</code> rapporte la version, la détection, l'état du correctif, l'intégrité de la sauvegarde, la superposition, la provenance de la place de marché et l'état de la version. Il est en lecture seule et sans secret.",
      "how.kicker": "Comment ça marche",
      "how.h2": "Trois commandes pour passer de Stremio d'origine à un Stremio personnalisé.",
      "how.s1.title": "Détecter l'installation réelle",
      "how.s1.p": "Le registre, les raccourcis et l'identité de l'exécutable sont vérifiés avant toute écriture.",
      "how.s2.title": "Installer la couche réversible",
      "how.s2.p": "Une sauvegarde vérifiée est créée, un lanceur géré est appliqué et la superposition locale démarre.",
      "how.s3.title": "Personnaliser et vérifier",
      "how.s3.p": "Parcourez les paquets signés, activez les thèmes et confirmez que l'installation est toujours saine.",
      "safety.kicker": "Sécurité",
      "safety.h2": "La confidentialité est une contrainte de conception, pas un réglage.",
      "safety.p1": "<strong>Local d'abord.</strong> La superposition ne se lie qu'à l'interface locale et chaque point de contrôle nécessite un jeton généré.",
      "safety.p2": "<strong>Aucun accès au compte.</strong> StremioX ne lit jamais les données de compte, de bibliothèque ou d'identifiants, et ne conserve jamais les charges utiles proxifiées.",
      "safety.p3": "<strong>Distribution sécurisée.</strong> Les versions publient exactement un ZIP et son fichier SHA-256. L'installation et la mise à jour s'arrêtent si la somme de contrôle est absente ou incorrecte.",
      "safety.p4": "<strong>Archives déterministes.</strong> Le texte est normalisé avant l'empaquetage et un <code>MANIFEST.json</code> enregistre l'empreinte de chaque fichier intégré.",
      "safety.panelFoot": "Aucun secret, aucune réparation, aucun téléchargement en mode diagnostic.",
      "marketplace.kicker": "Place de marché",
      "marketplace.h2": "Découvrez des paquets sans faire aveuglément confiance au catalogue.",
      "marketplace.p": "Le catalogue communautaire intégré est signé avec une clé Ed25519 épinglée. Les paquets en vedette font partie du document signé, et non d'un remplacement local non signé. Les audits sont en lecture seule et ne téléchargent jamais rien.",
      "marketplace.note1": "<strong>Local par défaut.</strong> Les installations et mises à jour restent locales sauf si <code>--source</code> est spécifié.",
      "marketplace.note2": "<strong>Octets vérifiés.</strong> Les fichiers distants ne sont téléchargés que lors d'une installation/mise à jour explicite et contrôlés par rapport à la table de hachage signée.",
      "marketplace.note3": "<strong>Provenance vérifiable.</strong> La confiance, les ID de clé, les nombres de signatures et l'état du cache sont visibles en une seule commande.",
      "cta.h2": "Prêt à essayer ?",
      "cta.p": "Windows x64 · Stremio Desktop 4.4.181 · Sous licence MIT.",
      "cta.button": "Télécharger la version",
      "footer.p": "Projet indépendant. Non affilié à Stremio. Stremio Desktop officiel reste officiel.",
      "footer.aria": "Liens de pied de page",
      "footer.repo": "Dépôt",
      "footer.releases": "Versions",
      "footer.status": "Statut"
    },
    en: {
      "meta.title": "StremioX — Reversible customization for Stremio Desktop",
      "meta.description": "StremioX adds themes, sandboxed extensions, a signed marketplace and an integrated control panel to the official Stremio Desktop app on Windows — reversibly and locally.",
      "meta.ogTitle": "StremioX — Reversible customization for Stremio Desktop",
      "meta.ogDescription": "Themes, extensions, a signed marketplace and an integrated control panel. Official app stays official.",
      "brand.aria": "StremioX home",
      "nav.aria": "Main navigation",
      "nav.features": "Features",
      "nav.how": "How it works",
      "nav.safety": "Safety",
      "nav.marketplace": "Marketplace",
      "lang.select": "Choose language",
      "lang.fr": "French",
      "lang.en": "English",
      "lang.label.fr": "🇫🇷 FR",
      "lang.label.en": "🇬🇧 EN",
      "hero.eyebrow": "Version 0.2.1 · Windows x64 · Stremio Desktop 4.4.181",
      "hero.h1a": "Make Stremio yours.",
      "hero.h1b": "Keep it official.",
      "hero.lead": "StremioX adds themes, sandboxed extensions, a signed marketplace and an integrated control panel to the real Stremio Desktop app. Every change is backed up, scoped and reversible.",
      "hero.installLabel": "One command in PowerShell",
      "hero.copy": "Copy",
      "hero.copyAria": "Copy install command",
      "hero.installNote": "Verified ZIP + SHA-256 sidecar. No account or library data is read.",
      "hero.copySuccess": "Command copied to clipboard.",
      "hero.copyFallbackSuccess": "Command copied to clipboard.",
      "hero.copyFail": "Copy failed — select the command manually.",
      "hero.download": "Download v0.2.1",
      "hero.quickStart": "Read the quick start",
      "hero.bannerAlt": "StremioX banner: a reversible customization layer for Stremio Desktop",
      "hero.caption": "Official shell · local overlay · namespaced state",
      "metrics.aria": "Design principles",
      "metrics.asar": "ASAR patches",
      "metrics.loopback": "Overlay binding only",
      "metrics.signing": "Signed catalog sources",
      "metrics.rollback": "Full rollback",
      "features.kicker": "Features",
      "features.h2": "Everything runs through the official app.",
      "features.p": "StremioX starts the real Stremio executable with a supported web UI URL. There is no replacement player, no forked client and no fork of the Stremio shell.",
      "features.c1.title": "The control panel",
      "features.c1.p": "Press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> inside Stremio. Seven API-backed tabs manage the patch, marketplace, themes, extensions, settings, updates and diagnostics.",
      "features.c2.title": "CSS-only themes",
      "features.c2.p": "Validated packages compose into an isolated style layer, checked against the detected shell version and pinned UI build. JavaScript in themes is rejected.",
      "features.c3.title": "Sandboxed extensions",
      "features.c3.p": "Extensions declare explicit permissions and run in an opaque-origin iframe with a strict CSP: no network, storage, cookies or arbitrary DOM access.",
      "features.c4.title": "Signed marketplace",
      "features.c4.p": "HTTPS sources are pinned by public key. Catalogs cannot grant themselves trust; package bytes must match their published SHA-256 map before installation.",
      "features.c5.title": "Reversible by design",
      "features.c5.p": "A verified backup is created before any mutation. Remove the patch with one command; every managed target is restored from a checked backup.",
      "features.c6.title": "Built-in doctor",
      "features.c6.p": "<code>stremiox doctor</code> reports version, detection, patch state, backup integrity, overlay, marketplace provenance and release status. It is read-only and secret-free.",
      "how.kicker": "How it works",
      "how.h2": "Three commands from stock Stremio to customized Stremio.",
      "how.s1.title": "Detect the real installation",
      "how.s1.p": "Registry, shortcuts and executable identity are checked before any write is allowed.",
      "how.s2.title": "Install the reversible layer",
      "how.s2.p": "A verified backup is created, a managed launcher is applied and the loopback overlay starts.",
      "how.s3.title": "Customize and check",
      "how.s3.p": "Browse signed packages, enable themes and confirm the installation is still healthy.",
      "safety.kicker": "Safety",
      "safety.h2": "Privacy is a design constraint, not a setting.",
      "safety.p1": "<strong>Local-first.</strong> The overlay binds only to the loopback interface and every control endpoint requires a generated token.",
      "safety.p2": "<strong>No account access.</strong> StremioX never reads account, library or credential data, and never persists proxied payloads.",
      "safety.p3": "<strong>Fail-closed distribution.</strong> Releases publish exactly one ZIP and its SHA-256 sidecar. Install and update stop on a missing or mismatched checksum.",
      "safety.p4": "<strong>Deterministic archives.</strong> Text is normalized before packaging and a <code>MANIFEST.json</code> records every embedded file digest.",
      "safety.panelFoot": "No secrets, no repairs, no downloads in diagnostic mode.",
      "marketplace.kicker": "Marketplace",
      "marketplace.h2": "Discover packages without trusting the catalog blindly.",
      "marketplace.p": "The bundled community catalog is signed with a pinned Ed25519 key. Featured packages are part of the signed document, not an unsigned local override. Audits are read-only and never fetch.",
      "marketplace.note1": "<strong>Local by default.</strong> Installs and updates stay local unless <code>--source</code> is given.",
      "marketplace.note2": "<strong>Verified bytes.</strong> Remote files are downloaded only on explicit install/update and checked against the signed hash map.",
      "marketplace.note3": "<strong>Auditable provenance.</strong> Trust, key IDs, signature counts and cache state are visible in one command.",
      "cta.h2": "Ready to try it?",
      "cta.p": "Windows x64 · Stremio Desktop 4.4.181 · MIT licensed.",
      "cta.button": "Get the release",
      "footer.p": "Independent project. Not affiliated with Stremio. Official Stremio Desktop remains official.",
      "footer.aria": "Footer links",
      "footer.repo": "Repository",
      "footer.releases": "Releases",
      "footer.status": "Status"
    }
  };

  var STORAGE_KEY = "stremiox-lang";
  var currentLang = "fr";

  function getStoredLang() {
    try {
      var stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === "fr" || stored === "en") return stored;
    } catch (e) { /* storage unavailable */ }
    return null;
  }

  function storeLang(lang) {
    try { window.localStorage.setItem(STORAGE_KEY, lang); } catch (e) { /* ignore */ }
  }

  function applyLanguage(lang) {
    var dict = translations[lang] || translations.fr;
    currentLang = lang;

    document.documentElement.lang = lang;
    document.title = dict["meta.title"] || document.title;

    var nodes = document.querySelectorAll("[data-i18n], [data-i18n-html], [data-i18n-content], [data-i18n-aria], [data-i18n-alt]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var key, value;
      if (el.hasAttribute("data-i18n")) {
        key = el.getAttribute("data-i18n");
        value = dict[key];
        if (value !== undefined) el.textContent = value;
      }
      if (el.hasAttribute("data-i18n-html")) {
        key = el.getAttribute("data-i18n-html");
        value = dict[key];
        if (value !== undefined) el.innerHTML = value;
      }
      if (el.hasAttribute("data-i18n-content")) {
        key = el.getAttribute("data-i18n-content");
        value = dict[key];
        if (value !== undefined) el.setAttribute("content", value);
      }
      if (el.hasAttribute("data-i18n-aria")) {
        key = el.getAttribute("data-i18n-aria");
        value = dict[key];
        if (value !== undefined) el.setAttribute("aria-label", value);
      }
      if (el.hasAttribute("data-i18n-alt")) {
        key = el.getAttribute("data-i18n-alt");
        value = dict[key];
        if (value !== undefined) el.setAttribute("alt", value);
      }
    }

    var label = document.getElementById("lang-current");
    if (label) label.textContent = dict["lang.label." + lang] || lang.toUpperCase();

    var options = document.querySelectorAll(".lang-option");
    for (var j = 0; j < options.length; j++) {
      var opt = options[j];
      var active = opt.getAttribute("data-lang") === lang;
      opt.classList.toggle("is-active", active);
      if (active) opt.setAttribute("aria-current", "true");
      else opt.removeAttribute("aria-current");
    }

    storeLang(lang);
  }

  // Copy button
  var button = document.getElementById("copy-install");
  var command = document.getElementById("install-command");
  var status = document.getElementById("copy-status");
  if (button && command && status) {
    var original = status.textContent;
    var resetTimer = null;

    function announce(message) {
      status.textContent = message;
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(function () {
        status.textContent = original;
        resetTimer = null;
      }, 2600);
    }

    function fallbackCopy(text) {
      var helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      var copied = document.execCommand("copy");
      document.body.removeChild(helper);
      return copied;
    }

    button.addEventListener("click", function () {
      var text = command.textContent || "";
      var dict = translations[currentLang] || translations.fr;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          announce(dict["hero.copySuccess"]);
        }).catch(function () {
          announce(fallbackCopy(text) ? dict["hero.copyFallbackSuccess"] : dict["hero.copyFail"]);
        });
        return;
      }
      announce(fallbackCopy(text) ? dict["hero.copyFallbackSuccess"] : dict["hero.copyFail"]);
    });
  }

  // Language selector
  var langToggle = document.getElementById("lang-toggle");
  var langMenu = document.getElementById("lang-menu");
  if (langToggle && langMenu) {
    function closeMenu() {
      langMenu.hidden = true;
      langToggle.setAttribute("aria-expanded", "false");
    }
    langToggle.addEventListener("click", function (event) {
      event.stopPropagation();
      var open = langToggle.getAttribute("aria-expanded") === "true";
      langMenu.hidden = open;
      langToggle.setAttribute("aria-expanded", open ? "false" : "true");
    });
    langMenu.addEventListener("click", function (event) {
      var opt = event.target.closest(".lang-option");
      if (!opt) return;
      applyLanguage(opt.getAttribute("data-lang"));
      closeMenu();
    });
    document.addEventListener("click", function (event) {
      if (!langMenu.hidden && !langMenu.contains(event.target) && event.target !== langToggle) closeMenu();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !langMenu.hidden) closeMenu();
    });
  }

  applyLanguage(getStoredLang() || "fr");
})();
