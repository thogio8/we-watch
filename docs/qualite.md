# Qualité : ce qui tourne, et quand

Mesures datées du 2026-11-04. Les scores bougent : ce document dit comment les relire, les chiffres d'un jour ne sont qu'un repère.

## Vue d'ensemble

| Quand                         | Quoi                                                                                                                                          | Où                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| À chaque pull request         | `checks`, `e2e` (4 machines, chaque test trois fois), revue des dépendances, `supply-chain`, `vercel-build`, `smoke-local`, `rollback-compat`, `lighthouse`, puis le verdict `ready` | `ci.yml`                   |
| À chaque fusion sur `main`    | `checks` et `e2e`, puis `build`, `release` (sauvegarde, migration, mise en ligne, fumée, retour arrière) et `version`                         | `ci.yml`                   |
| Chaque nuit (01h30 UTC)       | sauvegarde chiffrée, exercice de restauration, fumée de la prod, e2e répété trois fois                                                        | `nightly.yml`              |
| Chaque lundi (03h00 UTC)      | tests de mutation, failles acceptées devenues inutiles (`audit-stale`), OpenSSF Scorecard                                                     | `weekly.yml`               |
| En continu, côté GitHub       | CodeQL, détection de secrets et push protection, alertes et mises à jour de sécurité Dependabot, signalement privé de failles                 | onglet Security            |

Une PR verte veut dire « prête pour la prod » : tout ce que le déploiement fera ou vérifiera a déjà tourné sur elle, sans aucun secret (projet Vercel, variables et TMDB factices). Seul ce que Vercel est le seul à voir (taille de fonction, région, runtime réel) reste à la fumée de la prod et au retour arrière automatique.

Chaque workflow se relance à la main (`workflow_dispatch`, onglet Actions → « Run workflow »). GitHub coupe un workflow planifié après 60 jours sans activité sur le dépôt : un push, ou un lancement manuel, le réveille.

## À chaque pull request et chaque fusion sur `main`

**`checks`** (`npm run ci:checks`) : format Prettier, ESLint (taille des fichiers et des fonctions, complexité, sens des couches), types TypeScript, jscpd (aucun bloc dupliqué), knip (aucun code mort), tests Vitest avec seuils de couverture. Il prouve que le code respecte les règles du projet. Résultat : l'onglet Actions. La couverture se lit dans [`docs/coverage.md`](coverage.md).

**`e2e`** : build de production, faux TMDB, parcours Playwright sur trois projets : `iphone` et `desktop` (Chromium) et `iphone-webkit` (WebKit, le moteur de Safari sur iPhone). Les tests de clés d'accès (`@passkey`, qui ont besoin de l'authentificateur virtuel de Chromium) et les captures de référence ne tournent que sous Chromium. Le travail est réparti sur quatre machines, et chaque test y tourne trois fois sans nouvelle tentative (`--repeat-each=3 --retries=0`) : un test instable fait échouer la PR au lieu de passer au second essai. Il prouve que les parcours marchent, que l'accessibilité (axe) est sans défaut grave et que l'interface n'a pas bougé. En cas d'échec, le rapport Playwright est un artefact du run.

## À chaque pull request seulement

Aucun de ces jobs ne voit un secret, aucun n'est prérequis du déploiement. Chacun prouve, sur l'arbre de la PR, une chose que la mise en prod ferait ou vérifierait.

**Revue des dépendances** (`dependency-review`) : refuse l'ajout d'une dépendance qui a une faille connue de sévérité haute. Elle ne regarde que les dépendances ajoutées ou changées : la barrière qui suit couvre les autres.

**`supply-chain`** (`npm run supply-chain`, aussi dans `npm run ci`) : toute faille connue de `npm audit`, dépendances de développement comprises, doit être acceptée par écrit dans `security/accepted-advisories.json` avec sa raison et une date de revue à 90 jours (`scripts/audit-gate.mjs`), et rien d'autre que les entrées « hors code servi » dans `npm audit --omit=dev` ; chaque paquet du lockfile vient du registre npm avec son empreinte (`scripts/lockfile-check.mjs`) ; les signatures et attestations du registre sont valides (`npm audit signatures`) ; puis zizmor analyse les workflows et échoue sur toute alerte de sévérité moyenne ou plus (alertes ignorées et leurs raisons : `.github/zizmor.yml`). Il prouve qu'aucune faille connue n'est là sans être assumée. Une entrée devenue inutile n'est ici qu'un avertissement, dans le journal du job. Règles de la liste : [`docs/dependances.md`](dependances.md).

**`vercel-build`** (`scripts/vercel-build-check.sh`) : `vercel build --prod` avec la même CLI et le même mode que le job `build` de `main`, mais un projet et des variables factices, sans jeton : rien ne part chez Vercel. La sortie doit déclarer le cron quotidien de `vercel.json`. Il prouve qu'une montée de dépendance ou un override ne casse pas le build de la prod, ce qu'on ne voyait avant qu'après la fusion.

**`smoke-local`** (`npm run test:smoke`, `playwright.smoke.config.ts`) : le build de la PR servi par `next start` en mode production, inscription sur invitation comme en prod, base SQLite et faux TMDB de l'e2e, puis la fumée de la prod (`scripts/smoke-prod.sh`, telle quelle) contre lui. Il prouve que la prod démarrera et passera la fumée qui suit chaque mise en ligne. La sortie de la fumée est dans le journal du job.

**`rollback-compat`** (`scripts/rollback-compat.sh`) : si la fumée de la prod échoue, la CI remet l'ancien code sur une base déjà migrée. Quand la PR change `drizzle/`, ce job prend le code de la base de la PR, lui donne les migrations de la PR et y lance tout l'e2e Chromium, sans nouvelle tentative. Il prouve que les migrations sont rétrocompatibles (règle de `CLAUDE.md`). Sans migration, il réussit en le disant. En cas d'échec, artefact `playwright-report-rollback-compat`.

**`lighthouse`** (`npm run test:lighthouse`) : performance, accessibilité et bonnes pratiques des écrans connectés, en mobile, sous Chromium dans Docker. Seuils : performance ≥ 80, accessibilité = 100, bonnes pratiques ≥ 90. Mesures du 2026-11-04 (performance / accessibilité / bonnes pratiques) :

| Écran        | Perf. | Access. | Bonnes prat. |
| ------------ | ----- | ------- | ------------ |
| `/connexion` | 100   | 100     | 100          |
| `/`          | 100   | 100     | 100          |
| `/swipe`     | 92    | 100     | 100          |
| `/list`      | 91-92 | 100     | 100          |

Résultat : résumé du job et artefact `lighthouse-report` (30 jours).

**`ready`** (`scripts/ready-summary.mjs`) : le verdict. Il attend tous les jobs de la PR et n'est vert que si chacun a réussi ; un job échoué, annulé, sauté ou manquant le rend rouge. Il écrit dans le résumé du run un tableau (une ligne par job, ✓ ou ✕, ce qu'il prouve) puis « PRÊT POUR LA PROD » ou « PAS PRÊT » avec les jobs en cause. C'est le check à lire avant de fusionner.

## À chaque fusion sur `main`

**`build`, `release`, `version`** (fusion sur `main` seulement, une fois le reste vert) : la nouvelle version est construite sans être mise en ligne, la base est sauvegardée puis migrée, la version est mise en ligne et vérifiée par un test de fumée, et retirée automatiquement si la fumée échoue. Le détail est dans `CLAUDE.md` (« Pièges »).

## Chaque nuit

**Sauvegarde et exercice de restauration** : la base de production est sauvegardée, chiffrée (artefact `db-backup-nightly-<run>`, 90 jours), puis la sauvegarde est restaurée dans une base SQLite locale jetable et comparée table par table (`scripts/verify-restore.mjs`). Elle prouve qu'une sauvegarde sert vraiment à restaurer : un compte de lignes différent, ou une sauvegarde sans aucune ligne, fait échouer le run. La sauvegarde prend le même groupe de concurrence que la mise en ligne : elle ne lit jamais la base au milieu d'une migration. Marche à suivre d'une vraie restauration : [`docs/restauration.md`](restauration.md).

Le dépôt étant public, les artefacts de sauvegarde chiffrés (release et nuit, 90 jours) sont téléchargeables par tout utilisateur GitHub connecté : leur confidentialité repose entièrement sur `BACKUP_KEY` (AES-256-GCM, IV aléatoire), jamais commitée ni affichée.

**Fumée de la production** : les mêmes vérifications qu'après une mise en ligne (connexion, en-têtes de sécurité, clés d'accès liées à la bonne adresse, routes fermées, requêtes d'un autre site refusées), sans le rafraîchissement quotidien, que Vercel lance déjà.

**e2e répété** : toute la suite, trois fois, sans nouvelle tentative, comme sur chaque PR, mais sans commit : un test que la dérive du temps ou des images rend instable apparaît ici plutôt que sur la prochaine PR. Résultat : onglet Actions, rapports Playwright en artefact en cas d'échec.

## Chaque lundi

**Tests de mutation** (`npm run mutation`, Stryker) : de petites erreurs sont glissées dans le code métier (`src/domain` et la logique pure de `src/features`), et on regarde si les tests les remarquent. Le score mesure la solidité des tests, pas leur couverture ; il ne bloque rien. Dernière mesure (2026-11-04) : **93,46 %** (1 087 mutants tués, 13 arrêtés par délai, 77 survivants, aucun hors couverture, environ 4 minutes). Les moins bien gardés : `domain/genres.ts` (37,5 %) et `features/draw/drawMotion.ts` (58,7 %). Résultat : artefact `mutation-report` (rapport HTML, 30 jours).

**Failles acceptées devenues inutiles** (`audit-stale`) : `scripts/audit-gate.mjs --stale=fail` échoue tant qu'une entrée de `security/accepted-advisories.json` ne correspond plus à aucun avis de `npm audit` (corrigé entre-temps). Il prouve que la liste reste exacte : sur une PR, une telle entrée ne fait qu'avertir. Les dates de revue dépassées, elles, font déjà échouer la PR Dependabot du lundi. Résultat : journal du job.

**OpenSSF Scorecard** : note publique de l'hygiène du dépôt (actions épinglées, permissions minimales, revue des dépendances, politique de sécurité…). Résultat : le badge du README, le [rapport en ligne](https://scorecard.dev/viewer/?uri=github.com/thogio8/we-watch) et l'onglet Security (Code scanning).

## En continu, côté GitHub

- **CodeQL** (suite étendue) : analyse statique, onglet Security → Code scanning.
- **Secret scanning et push protection** : un secret poussé est signalé, ou refusé avant le push.
- **Dependabot** : alertes de sécurité, mises à jour de sécurité, et une pull request de mises à jour des dépendances npm chaque lundi (celles des actions GitHub : chaque mois).
- **Signalement privé de failles** : voir [`SECURITY.md`](../SECURITY.md).
- **Ruleset `protect-main`** : `main` ne se supprime pas, ne se réécrit pas et n'accepte que des pull requests, fusionnées en rebase ; personne ne contourne. On ne fusionne qu'une PR dont le check `ready` est vert : c'est une règle de travail, car GitHub ne peut pas l'imposer ici sans bloquer la PR de version (pas de CI sur elle, et un dépôt personnel ne peut pas laisser l'app GitHub Actions contourner).

La CI d'un contributeur externe attend l'approbation du mainteneur ([`CONTRIBUTING.md`](../CONTRIBUTING.md)).
