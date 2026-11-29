
 
<div align="center">

![StremioX — une couche de personnalisation réversible pour Stremio Desktop (sombre)](docs/assets/stremiox-banner.png#gh-dark-mode-only)
![StremioX — une couche de personnalisation réversible pour Stremio Desktop (clair)](docs/assets/stremiox-banner-light.png#gh-light-mode-only)

[![CI](https://github.com/Zxldrok/StremioX/actions/workflows/ci.yml/badge.svg)](https://github.com/Zxldrok/StremioX/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/Zxldrok/StremioX?label=version&color=blue)](https://github.com/Zxldrok/StremioX/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D6.svg)](docs/STATUS.md)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

</div>

<p align="center">
  <strong>Langue :</strong> <a href="README.md">English</a> · <a href="README.fr.md"><strong>Français</strong></a>
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#demarrage-rapide">Démarrage rapide</a> ·
  <a href="#fonctionnalites">Fonctionnalités</a> ·
  <a href="#modele-de-securite">Sécurité</a> ·
  <a href="#documentation">Docs</a>
</p>

**Une couche de personnalisation réversible pour l’application officielle Stremio Desktop sur Windows.**

StremioX ajoute des thèmes, des extensions sandboxées, un marketplace signé et un panneau de contrôle intégré à la véritable expérience Stremio. Il ne remplace pas Stremio par un autre lecteur, ne fork pas l’application et ne lit pas les données de compte, de bibliothèque ou d’identifiants. Chaque modification est sauvegardée, limitée à l’état géré par StremioX et réversible.

> **Bêta — pas encore fonctionnelle au quotidien.** StremioX est un projet expérimental encore en développement actif. Les vérifications automatisées et les tests isolés décrits ci-dessous passent, mais cela ne signifie pas que le produit est prêt pour un usage régulier. Ne l’utilisez pas comme configuration principale de Stremio.

> Version actuelle : **0.4.2** · Vérifié avec Stremio Desktop **4.4.181** · Marketplace communautaire avec 12 modules par défaut, `doctor` et la complétion PowerShell disponibles. · [Site du projet](https://zxldrok.github.io/StremioX/)

---

## Pourquoi StremioX

| Principe | Ce que cela signifie concrètement |
| --- | --- |
| **L’application officielle reste officielle** | StremioX démarre le véritable exécutable Stremio avec l’argument pris en charge `--webui-url`. Aucun patch ASAR, aucun shell de remplacement. |
| **Réversible par conception** | Une sauvegarde vérifiée est créée avant toute modification. `stremiox uninstall` restaure le raccourci géré et arrête l’overlay local. |
| **Local-first et privé** | L’overlay n’écoute que sur `127.0.0.1`. Les endpoints de contrôle exigent un jeton généré. Aucune donnée utilisateur Stremio n’est lue. |
| **Extensible, mais sandboxé** | Les thèmes sont uniquement du CSS. Les extensions s’exécutent dans un iframe masqué avec une liste d’autorisations explicite et aucun accès réseau ni au DOM arbitraire. |
| **Distribution vérifiée** | Les releases publient exactement un ZIP Windows x64 et son fichier SHA-256. L’installation et la mise à jour échouent si la somme est absente ou incorrecte. |

---

## Installation

Dans PowerShell :

```powershell
iwr -useb https://raw.githubusercontent.com/Zxldrok/StremioX/main/install.ps1 | iex
```

L’installateur détecte Stremio, télécharge la release vérifiée `v0.4.2`, installe un runtime Node.js portable si nécessaire, crée la commande globale `stremiox` et la vérifie. La SHA-256 de l’archive publiée est :

```text
7e9ef270edc509977788acf2028172ef6b0762e446baa6953104d458cef486f2
```

Supprimez la personnalisation avec `stremiox uninstall --confirm`. Supprimez StremioX lui-même avec :

```powershell
& "$env:LOCALAPPDATA\StremioX\install.ps1" -Uninstall
```

Ajoutez `-Purge` à cette commande uniquement si vous voulez aussi supprimer l’état StremioX sous `%APPDATA%\StremioX`.

---

## Démarrage rapide

```powershell
stremiox detect --json                 # inspecter l’installation Stremio détectée
stremiox install --confirm             # appliquer le patch réversible et démarrer l’overlay
stremiox status --json                 # afficher l’état du patch et de l’overlay
stremiox doctor --offline --json       # diagnostics locaux en lecture seule, sans réseau
stremiox update --check --json         # vérification de release en lecture seule
stremiox update --confirm --json       # télécharger, vérifier et appliquer une mise à jour
stremiox uninstall --confirm           # restaurer le patch et arrêter l’overlay
```

<details>
<summary>Surface CLI complète</summary>

| Commande | Statut |
| --- | --- |
| `--help`, `--version` | Implémenté |
| `detect [--json]` | Implémenté |
| `doctor [--offline] [--json]` | Implémenté — diagnostics en lecture seule, sans secret |
| `backup create \| list \| verify \| restore` | Implémenté |
| `apply` / `remove` | Implémenté — uniquement les arguments de raccourci/lanceur gérés |
| `install` / `uninstall` | Implémenté — personnalisation et suppression en une étape |
| `status` | Implémenté |
| `overlay start \| status \| stop` | Implémenté |
| `overlay serve` | Serveur interne au premier plan utilisé par `start` |
| `themes list \| install \| enable \| disable \| uninstall` | Implémenté |
| `extensions list \| install \| enable \| disable \| uninstall` | Implémenté |
| `marketplace browse \| show \| overview \| install \| update \| remove \| sources \| sources audit` | Implémenté — `market` est un alias |
| `marketplace publish info \| validate \| template` | Implémenté — génération et validation de projet créateur sans identifiants |
| `completion powershell` / `completion pwsh` | Implémenté — compléteur statique hors ligne |

Ne vous fiez pas aux commandes marquées **Planned**.

Pour activer la complétion :

```powershell
stremiox completion powershell | Set-Content -Encoding UTF8 (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')
. (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')
```

Le script généré est statique et hors ligne : il n’appelle jamais `stremiox`, n’ouvre aucun socket, ne lit pas l’état StremioX et n’écrit pas dans `$PROFILE`.

</details>

---

## Fonctionnalités

### Panneau de contrôle intégré

Lorsque l’overlay est actif, un petit lanceur `SX` apparaît dans la fenêtre officielle de Stremio. Appuyez sur `Ctrl` + `Shift` + `S` pour afficher/masquer le panneau, ou sur `Escape` pour le fermer. Il ouvre un tiroir nommé avec huit onglets réels :

- **Accueil** — patch actif, état de l’overlay et de StremioX.
- **Marketplace** — vitrine sombre avec recherche instantanée, onglets de catégories, vraies captures, badges de confiance/signature, vues détaillées et actions installer/mettre à jour/désinstaller.
- **Espace créateur** — règles réelles de `stremiox.json`, liste d’autorisations des extensions et commandes CLI sans identifiants pour la publication GitHub.
- **Thèmes** — activer, désactiver, supprimer et aperçu isolé, plus une galerie de miniatures rendue dans des iframes sandboxées.
- **Extensions** — gestion des extensions selon les autorisations.
- **Paramètres** — sources signées, audit des sources en lecture seule, diagnostics et état du runtime.
- **Mises à jour** — vérification réelle des releases GitHub avec état de rafraîchissement explicite.
- **À propos** — dépôt, version et informations de sécurité.

Chaque onglet appelle les API backend existantes via des routes `/stremiox/api/*` étroites et protégées par jeton. Il n’y a ni second installateur, ni données simulées, ni état parallèle. Les aperçus de thèmes s’affichent dans une iframe `sandbox=""` ; les captures du marketplace sont récupérées avec le jeton et affichées en blob URLs. Les actions affichent des toasts occupation/succès/erreur, et `/stremiox/api/doctor` exécute les mêmes diagnostics hors ligne que le CLI sans jamais renvoyer le jeton de bouclage.

### Thèmes

Paquets CSS uniquement stockés sous `%APPDATA%\StremioX\themes`. Ils sont validés contre la version du shell détectée et le build UI épinglé, puis composés dans l’ordre des dépendances dans `/stremiox/inject.css`. Les thèmes ne peuvent pas contenir de JavaScript. Les paquets supprimés sont déplacés dans `.trash` pour récupération.

```powershell
pnpm cli -- themes install examples/themes/violet-accent
pnpm cli -- themes enable violet-accent
pnpm cli -- themes disable violet-accent
```

### Extensions

Paquets locaux stockés sous `%APPDATA%\StremioX\extensions`. Ils déclarent des autorisations explicites comme `badge`, `notice` et `style-css`, et s’exécutent dans un iframe sandboxé sans réseau, stockage ni accès arbitraire au DOM.

```powershell
pnpm cli -- extensions install examples/extensions/badge-note
pnpm cli -- extensions enable badge-note
```

### Marketplace

Le marketplace combine un catalogue local autoritatif et des sources HTTPS signées indépendamment. Les clés publiques, la confiance et la priorité sont épinglées localement ; une source distante ne peut pas se déclarer elle-même fiable. La navigation utilise des snapshots en cache vérifiés, et les octets des paquets sont comparés à leur table SHA-256 publiée avant installation.

Le catalogue communautaire signé intégré contient **13 entrées** : Aurora Accent plus 12 modules par défaut : `sx-midnight-pro`, `compact-library`, `a11y-contrast-focus`, `reduce-motion-low-power`, `local-clock-badge`, `version-badge`, `shortcut-hint`, `offline-notice`, `panel-accent-pack`, `french-polish`, `poster-frame-fix` et `no-spoiler-cards`. Sept sont des thèmes CSS uniquement et cinq sont des extensions widget sandboxées n’utilisant que `badge`, `notice` ou `style-css`. Elles sont disponibles via la source communautaire intégrée ; enregistrez et actualisez cette source une fois si elle n’est pas déjà présente. Rien n’est installé ou activé automatiquement.

```powershell
pnpm cli -- marketplace sources add-default --confirm
pnpm cli -- marketplace sources refresh
pnpm cli -- marketplace sources audit --json
pnpm cli -- marketplace browse --scope all --json
pnpm cli -- marketplace install violet-accent --confirm
```

Sans `--source`, les installations et les mises à jour restent locales. Les créateurs communautaires publient depuis leurs propres dépôts GitHub via des soumissions signées et GitHub Actions ; aucun identifiant GitHub n’est demandé dans StremioX. Les règles de signature, le champ `featured` signé et l’audit des sources en lecture seule sont documentés dans `docs/MARKETPLACE_PUBLISHERS.md` ; le parcours complet du créateur et le comportement de la vitrine sont dans `docs/COMMUNITY_MARKETPLACE.md` ; la provenance et l’enregistrement des sources sont dans `docs/PHASE13_REMOTE_MARKETPLACE.md`.

---

## Architecture

```text
official Stremio Desktop
        │  --webui-url=http://127.0.0.1:11470/
        ▼
loopback overlay (127.0.0.1:11470)
        │  token-protected /stremiox/api/*
        ▼
existing StremioX packages
   core · detector · backup · patcher · overlay
   themes · extensions · marketplace · doctor · CLI
```

Paquets du workspace :

| Paquet | Responsabilité |
| --- | --- |
| `@stremiox/core` | Utilitaires version, système de fichiers, hachage et configuration |
| `@stremiox/detector` | Détection et validation de Stremio sous Windows |
| `@stremiox/backup` | Sauvegardes immuables, vérification et restauration |
| `@stremiox/patcher` | Stratégies réversibles de patch du raccourci/lanceur |
| `@stremiox/overlay` | Serveur local, proxy, cache d’assets et panneau de contrôle |
| `@stremiox/themes` | Composition CSS sensible à la version |
| `@stremiox/extensions` | Runtime d’extensions sandboxé |
| `@stremiox/marketplace` | Catalogue local, sources signées et vérifications d’intégrité |
| `@stremiox/doctor` | Diagnostics en lecture seule partagés par le CLI et le panneau |
| `@stremiox/cli` | Interface en ligne de commande publique |

---

## Modèle de sécurité

- La détection lit uniquement les métadonnées d’installation ; elle ne lit jamais les données utilisateur de Stremio.
- La vérification de la sauvegarde et le contrôle du processus en cours sont répétés immédiatement avant chaque écriture.
- Les cibles de sauvegarde/restauration sont limitées aux raccourcis et lanceurs gérés par StremioX. Les liens sont rejetés.
- Les endpoints de contrôle de l’overlay exigent un jeton généré. Les en-têtes sont restreints à une liste autorisée et les requêtes ont des timeouts.
- Les auto-boucles sont rejetées par hôte **et** par port ; le proxy vérifie le serveur Stremio local avant de transmettre.
- Les messages d’extension exigent une origine opaque, un nonce par frame, une source exacte et un `MessagePort` transféré.
- L’installation et la mise à jour n’acceptent que l’asset exact `stremiox-<version>-windows-x64.zip` ainsi que son fichier `.sha256`.
- Les archives de release sont déterministes : les fichiers texte reconnus sont normalisés en LF, les entrées sont triées et `MANIFEST.json` enregistre chaque hachage intégré. Les octets signés du marketplace ne sont jamais réécrits.
- Les diagnostics ne réparent jamais l’état, ne téléchargent pas d’artefacts et n’émettent aucun jeton, identifiant ou contenu de fichier.
- La complétion PowerShell est générée localement à partir de métadonnées CLI littérales ; elle n’appelle jamais le réseau, ne lit pas d’état et ne modifie pas `$PROFILE`.

Le dossier de validation complet se trouve dans `docs/STATUS.md`, `docs/PHASE14_STABILITY.md`, `docs/PHASE15_PRODUCT_POLISH.md` et `docs/PHASE16_POWERSHELL_COMPLETION.md`.

---

## Développement

Prérequis : Windows pour la détection et l’application complètes, Node.js `>=22` et pnpm `11.29.0`.

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm validate:catalog
pnpm release:pack
pnpm validate:release
```

`test.bat` fournit un menu pour les mêmes vérifications, ainsi que des tests de smoke CLI réels et isolés. La validation runtime lance brièvement Stremio en isolation et ne patch jamais l’installation.

Point d’entrée CLI de développement :

```powershell
pnpm cli -- --help
```

---

## Documentation

| Document | Contenu |
| --- | --- |
| [Project description](docs/PROJECT_DESCRIPTION.md) | Descriptions courte, moyenne et longue canoniques |
| [Status](docs/STATUS.md) | Fonctionnalités implémentées, totaux de tests et vérifications de sécurité |
| [Phase 14 stability](docs/PHASE14_STABILITY.md) | Vérification release, self-update et panneau |
| [Phase 15 product polish](docs/PHASE15_PRODUCT_POLISH.md) | Doctor, release déterministe, finitions du panneau, site et curation marketplace |
| [Phase 16 PowerShell completion](docs/PHASE16_POWERSHELL_COMPLETION.md) | Complétion statique hors ligne des commandes/flags/valeurs et validation |
| [Community Marketplace](docs/COMMUNITY_MARKETPLACE.md) | Dépôts créateurs, validation PR, publication signée et vitrine |
| [Marketplace publishers](docs/MARKETPLACE_PUBLISHERS.md) | Signature du catalogue, `featured` et audit des sources |
| [Local UI overlay](docs/PHASE8_LOCAL_UI_OVERLAY.md) | Conception de l’overlay et du proxy |
| [Themes](docs/PHASE9_THEMES.md) | Format de manifeste et composition |
| [Extensions](docs/PHASE10_EXTENSIONS.md) | Sandbox et modèle d’autorisations |
| [Local marketplace](docs/PHASE11_MARKETPLACE.md) | Fondations du catalogue |
| [Signed sources](docs/PHASE13_REMOTE_MARKETPLACE.md) | Règles de provenance et d’intégrité |
| [Installer](docs/PHASE12_INSTALLER.md) | Distribution et overrides de test isolés |
| [Architecture](docs/PHASE2_ARCHITECTURE.md) | Structure des modules et décisions de conception |

---

## Statut

Les phases 1 à 16 et le Community Marketplace sont implémentés et vérifiés, y compris `doctor`, la complétion PowerShell statique et la publication créateur pilotée par GitHub. StremioX cible actuellement Windows x64 et a été validé avec Stremio Desktop `4.4.181`. Il reste en **bêta** et n’est **pas fonctionnel pour un usage quotidien** ; les tests réussis sont une preuve d’ingénierie, pas une garantie de disponibilité pour l’utilisateur final.

## Licence

MIT — voir [LICENSE](LICENSE).
