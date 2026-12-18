# CI « PRÊT POUR LA PROD » Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sur chaque PR, rejouer sans secret tout ce que le déploiement fera (build Vercel, fumée, retour arrière sur base migrée), plus Lighthouse, l'e2e strict et une barrière de failles, résumés par un job final « PRÊT POUR LA PROD ».

**Architecture:** Nouveaux jobs dans `.github/workflows/ci.yml` (PR seulement), chacun adossé à un script du dépôt lançable en local et, quand il a de la logique, testé dans `tests/scripts/` (exécution du script par `spawnSync`, comme `release-pr-files.test.ts`). La fumée locale réutilise l'infrastructure e2e (Playwright, faux TMDB, `scripts/e2e.sh`) via une config dédiée, comme Lighthouse.

**Tech Stack:** GitHub Actions, Node 24, npm audit, Vercel CLI (devDependency exacte), Playwright 1.66 (image Docker), Vitest, zizmor.

**Spec:** `docs/superpowers/specs/2026-12-18-ci-pret-pour-la-prod-design.md`

## Global Constraints

- Aucun secret dans un job de PR ; `permissions: contents: read` ; actions épinglées par SHA de commit avec `# vX.Y.Z` ; `persist-credentials: false` sur chaque checkout ; `timeout-minutes` sur chaque job (règles vérifiées par `tests/scripts/nightly-workflow.test.ts`).
- Nouveaux jobs sur `pull_request` seulement, mêmes `paths-ignore` que la CI ; `build`, `release`, `version` ne changent pas de comportement.
- Pas de montée majeure par override ; un override par majeure (`"tar@7": …`).
- Scripts : aucun secret ni corps de réponse affiché ; le script de failles n'affiche que des GHSA et des noms de paquets.
- ESLint (200 lignes / fichier, 80 / fonction, complexité 10), jscpd, knip s'appliquent aux scripts ; tout nouveau fichier d'entrée hors `scripts/*.mjs`, `tests/**`, `e2e/**` s'ajoute à `knip.json`.
- Commits : `type(scope): description`, header seul, en anglais, **sans** trailer `Co-Authored-By` ; noms de tests en français.
- Fusion : PR, CI verte, `gh pr merge --rebase` ; jamais de push sur `main`.

## Review Focus

1. `npm audit` en panne (réseau, registre) donne une sortie vide ou non JSON : la barrière doit **échouer**, jamais passer → test « une sortie d'audit illisible fait échouer » (Task 2).
2. Un paquet vulnérable seulement par transitivité (`via` ne contient que des noms de paquets, aucun objet d'avis) : ne compte pas d'avis, ne plante pas → test dédié (Task 2).
3. Un job sauté ou annulé (`skipped`, `cancelled`) doit faire échouer « prêt pour la prod », pas passer → test (Task 7).
4. Un job de PR ajouté plus tard et oublié dans `ready.needs` → test de workflow qui l'attrape (Task 7).
5. Le retour arrière doit vraiment échouer sur une migration incompatible (anti-objectif : un check qui ne casse jamais) → preuve par une migration destructive jetable (Task 5).

---

## PR A : `chore(deps)` (branche `chore/deps-overrides-tar-undici`, depuis `origin/main`)

### Task 1: Overrides `tar@7` et `undici@5` dans leur majeure

**Files:**
- Modify: `package.json` (`overrides`), `package-lock.json`
- Modify: `docs/dependances.md` (tableau « Corrigées », lignes `tar@7` et nouvelle `undici@5` ; retirer les deux avis corrigés de la ligne « Écartées » `undici@5`)

- [ ] **Step 1:** `"tar@7": "^7.5.24"`, ajouter `"undici@5": "^5.29.0"` ; `npm install`.
- [ ] **Step 2:** Vérifier : `npm ls tar undici --all | grep -E "tar@|undici@5"` → seulement `tar@7.5.24` (ou plus) et `undici@5.29.0`.
- [ ] **Step 3:** Preuve `vercel build` hors du dépôt (`git worktree add --detach <scratch> HEAD`, `npm ci`, `.vercel/project.json` = `{"projectId":"prj_fake","orgId":"team_fake","settings":{"framework":"nextjs","nodeVersion":"24.x"}}`, `.vercel/.env.production.local` factice valide pour `src/env.ts`), `npx --no vercel build --prod` sans `VERCEL_TOKEN`, puis la même chose avec `VERCEL_CLI_USE_NATIVE_BINARY=0`. Attendu : exit 0 les deux fois, `.vercel/output/config.json` présent. Supprimer le worktree.
- [ ] **Step 4:** `npm run ci` → vert.
- [ ] **Step 5:** Commit `chore(deps): patch tar 7 and undici 5 within their major versions`, push, `gh pr create`, CI verte, `gh pr merge --rebase`, suivre `gh run watch` sur `main`. Puis rebaser `ci/ready-for-production` sur `origin/main`.

---

## PR B : CI (branche `ci/ready-for-production`)

### Task 2: Barrière des failles connues

**Files:**
- Create: `scripts/audit-gate.mjs`, `security/accepted-advisories.json`
- Test: `tests/scripts/audit-gate.test.ts`
- Modify: `package.json` (script `audit:gate`)

**Interfaces:**
- Produces: `npm audit --json | node scripts/audit-gate.mjs [--served] [--stale=warn|fail]` ; exit 0 ou 1. Date du jour lue dans `AUDIT_TODAY` (`YYYY-MM-DD`) si posée, sinon la date UTC. Liste lue dans `security/accepted-advisories.json`, ou dans `AUDIT_ACCEPTED` (chemin) si posé (tests).
- Format d'une entrée : `{ "ghsa": "GHSA-…", "packages": ["tar"], "versions": "7.5.24", "broughtBy": "vercel (@vercel/nft, @vercel/container)", "reason": "…", "outsideServedCode": false, "reviewBy": "YYYY-MM-DD" }`. GHSA d'un avis = dernier segment de `via[].url` (objets seulement).
- npm script `audit:gate` : `npm audit --json | node scripts/audit-gate.mjs --stale=warn && npm audit --omit=dev --json | node scripts/audit-gate.mjs --served`.

- [ ] **Step 1: Tests** (fixtures JSON au format `npm audit --json` v2 écrites dans le test, liste dans un fichier temporaire via `AUDIT_ACCEPTED`) :
  - « un avis accepté et à jour passe » → code 0.
  - « un avis absent de la liste fait échouer et il est nommé » → code 1, sortie contient le GHSA et le paquet, jamais le `title` de l'avis.
  - « une revue dépassée fait échouer » (`AUDIT_TODAY` après `reviewBy`) → 1, nomme le GHSA.
  - « une entrée devenue inutile avertit sur une PR » (`--stale=warn`) → 0, sortie contient `⚠` et le GHSA ; « … échoue le lundi » (`--stale=fail`) → 1.
  - « en mode --served, seul un avis marqué hors code servi passe » → avis listé avec `outsideServedCode: false` → 1 ; `true` → 0 ; et `--served` ne signale jamais d'entrée inutile.
  - « une sortie d'audit illisible fait échouer » : stdin vide → 1 ; stdin `not json` → 1.
  - « une vulnérabilité seulement transitive ne compte pas d'avis » : `via: ["undici"]` seul → 0 sans entrée requise.
  - « la liste du dépôt est valide » : `security/accepted-advisories.json` se lit, chaque entrée a les sept champs, `reviewBy` au format date, aucun GHSA en double.
- [ ] **Step 2:** `npx vitest run tests/scripts/audit-gate.test.ts` → FAIL (script absent).
- [ ] **Step 3:** Écrire `scripts/audit-gate.mjs` (commentaire de tête comme `release-pr-files.mjs` : ce qu'il lit, ses codes de sortie).
- [ ] **Step 4:** Remplir `security/accepted-advisories.json` : un objet par GHSA de `npm audit --json` d'aujourd'hui (après PR A), raison tirée du tableau « Écartées » de `docs/dependances.md` ou écrite sur le même modèle (le risque chez nous), `reviewBy` = aujourd'hui + 90 jours ; les 4 avis `drizzle-kit` / `esbuild` / `@esbuild-kit` de `--omit=dev` avec `outsideServedCode: true`.
- [ ] **Step 5:** Tests → PASS ; `npm run audit:gate` → exit 0.
- [ ] **Step 6:** Commit `ci: fail on any known advisory not accepted in writing`.

### Task 3: Lockfile, signatures, script `supply-chain`

**Files:**
- Create: `scripts/lockfile-check.mjs`
- Test: `tests/scripts/lockfile-check.test.ts`
- Modify: `package.json` (scripts `supply-chain`, `ci`)

**Interfaces:**
- Produces: `node scripts/lockfile-check.mjs [path]` (défaut `package-lock.json`) : exit 1 si un paquet de `packages` (hors racine `""` et hors liens `link: true`) a un `resolved` qui ne commence pas par `https://registry.npmjs.org/` ou n'a pas d'`integrity` ; nomme le paquet.
- npm scripts : `supply-chain` = `npm run audit:gate && node scripts/lockfile-check.mjs && npm audit signatures` ; `ci` = `npm run ci:checks && npm run supply-chain && npm run test:e2e`.

- [ ] **Step 1: Tests** : « le lockfile du dépôt passe » (0) ; « un paquet hors du registre npm est nommé » (`resolved: "https://evil.example/x.tgz"` → 1, nom dans la sortie) ; « un paquet sans integrity est nommé » (1) ; « un paquet en http est refusé » (1) ; « un lien de workspace est ignoré » (0).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Écrire le script. **Step 4:** Run → PASS ; `npm run supply-chain` → exit 0.
- [ ] **Step 5:** Commit `ci: check the lockfile sources and registry signatures`.

### Task 4: Job `supply-chain` et zizmor

**Files:**
- Modify: `.github/workflows/ci.yml` (job `supply-chain`), éventuellement les autres workflows (corrections zizmor)
- Create: `.github/zizmor.yml` seulement si une alerte est ignorée (raison en commentaire)

- [ ] **Step 1:** Job `supply-chain` (`if: github.event_name == 'pull_request'`) : checkout, setup-node 24 (cache npm), `npm ci --ignore-scripts`, `npm run supply-chain`, puis l'action officielle zizmor (`zizmorcore/zizmor-action`, épinglée par SHA ; dernière version publiée) avec un seuil « moyenne » et sans envoi SARIF (aucune permission d'écriture).
- [ ] **Step 2:** Lancer zizmor en local sur `.github/workflows` (image `ghcr.io/zizmorcore/zizmor` ou `uvx zizmor`), même version et même seuil. Pour chaque alerte : correction si elle ne change pas ce que fait le job (ex. retirer `cache: npm` de `build` et `release`), sinon entrée dans `.github/zizmor.yml` avec sa raison. Rejouer jusqu'à zéro alerte.
- [ ] **Step 3:** `npx vitest run tests/scripts/nightly-workflow.test.ts` → PASS.
- [ ] **Step 4:** Commit `ci: audit dependencies and workflows on every pull request` (et, séparés, les éventuels `ci: …` de correction zizmor).

### Task 5: Build Vercel et retour arrière sur base migrée

**Files:**
- Create: `scripts/vercel-build-check.sh`, `scripts/rollback-compat.sh`
- Modify: `.github/workflows/ci.yml` (jobs `vercel-build`, `rollback-compat`)

**Interfaces:**
- Produces: `bash scripts/vercel-build-check.sh` (depuis la racine, après `npm ci`) : écrit `.vercel/project.json` et `.vercel/.env.production.local` factices (Task 1, Step 3), lance `npx --no vercel build --prod` sans `VERCEL_TOKEN` (`env -u`), puis exige que `.vercel/output/config.json` contienne le chemin `/api/cron/refresh-movies` (le lire d'abord dans une sortie réelle pour confirmer la clé où Vercel le range). Exit 1 avec « ✕ … : expected …, received … » sinon.
- Produces: `bash scripts/rollback-compat.sh <base_dir> <pr_dir>` : si `diff -rq <base_dir>/drizzle <pr_dir>/drizzle` ne trouve rien → « – aucune migration dans cette PR : rien à prouver » et exit 0 ; sinon remplace `<base_dir>/drizzle` par celui de la PR, puis dans `<base_dir>` : `npm ci` et `npm run test:e2e -- --project=iphone --project=desktop` ; en cas d'échec, « ✕ l'ancien code ne tourne pas sur la base migrée : migration non rétrocompatible (CLAUDE.md, « Migrations rétrocompatibles ») » et exit 1.

- [ ] **Step 1:** Écrire `vercel-build-check.sh` ; le lancer → exit 0. Preuve négative : retirer le cron de `vercel.json` dans une copie jetable → exit 1 avec le message. Annuler.
- [ ] **Step 2:** Job `vercel-build` (PR) : checkout, setup-node, `npm ci`, `bash scripts/vercel-build-check.sh`.
- [ ] **Step 3:** Écrire `rollback-compat.sh`. Preuve positive : `<base>` = worktree de `origin/main`, `<pr>` = la branche → message « rien à prouver », exit 0. Preuve négative (Review Focus 5) : dans un worktree jetable de la PR, ajouter une migration `ALTER TABLE group_movie DROP COLUMN favorite_at;` (journal drizzle mis à jour par `npm run db:generate` après avoir retiré la colonne du schéma) → exit 1 avec le message. Supprimer les worktrees.
- [ ] **Step 4:** Job `rollback-compat` (PR, `timeout-minutes: 30`) : deux checkouts (`path: pr`, puis `ref: ${{ github.event.pull_request.base.sha }}`, `path: base`), setup-node, `bash pr/scripts/rollback-compat.sh base pr`. Rapport Playwright en artefact si échec (chemin dans `base/`).
- [ ] **Step 5:** `npx vitest run tests/scripts/nightly-workflow.test.ts` → PASS.
- [ ] **Step 6:** Commits `ci: build the Vercel output on every pull request` et `ci: prove the previous release runs on the migrated database`.

### Task 6: Fumée locale, Lighthouse, e2e strict

**Files:**
- Create: `playwright.smoke.config.ts`, `e2e/smoke/smoke-local.spec.ts`
- Modify: `playwright.config.ts` (`testIgnore` : aussi `e2e/smoke/`), `knip.json` (entrée `playwright.smoke.config.ts`), `package.json` (script `test:smoke`), `.github/workflows/ci.yml` (jobs `smoke-local`, `lighthouse` ; job `e2e`), `.github/workflows/weekly.yml` (retirer `lighthouse`)

**Interfaces:**
- `playwright.smoke.config.ts` : sur le modèle de `playwright.lighthouse.config.ts` (un worker, le serveur du worker 0), `testDir: "e2e/smoke"`, serveur avec `env: { ...e2eEnv(0), SIGNUP: "invite" }`.
- `e2e/smoke/smoke-local.spec.ts` : un test « la fumée de prod passe sur le build de la PR » qui lance `bash scripts/smoke-prod.sh` (`execFile`) avec `PROD_URL = appUrl(0)`, `CRON_SECRET = e2eEnv(0).CRON_SECRET`, `EXPECT_SIGNUP = "invite"`, et attend exit 0 ; la sortie du script est jointe au rapport (`testInfo.attach`).
- npm script `test:smoke` : `bash scripts/e2e.sh --config=playwright.smoke.config.ts`.

- [ ] **Step 1:** Écrire config et spec ; `npm run test:smoke` → PASS (les lignes ✓ de la fumée, cron compris, dans le rapport).
- [ ] **Step 2:** Preuve négative : `EXPECT_SIGNUP` laissé à `invite` mais serveur en `SIGNUP: "open"` (modif jetable) → FAIL « signup open ». Annuler.
- [ ] **Step 3:** Jobs `smoke-local` (`npm ci`, `npm run test:smoke`) et `lighthouse` (copie du job de `weekly.yml`, qui le perd) sur PR ; job `e2e` : `-- --shard=${{ matrix.shard }}/4 --repeat-each=3 --retries=0`, `timeout-minutes: 30`.
- [ ] **Step 4:** `npm run ci` → vert ; `npx vitest run tests/scripts` → PASS.
- [ ] **Step 5:** Commits `ci: smoke test the pull request build like production`, `ci: run Lighthouse and the strict e2e on every pull request`.

### Task 7: Job final « prêt pour la prod » et lundi

**Files:**
- Create: `scripts/ready-summary.mjs`
- Test: `tests/scripts/ready-summary.test.ts`, `tests/scripts/ci-workflow.test.ts`
- Modify: `.github/workflows/ci.yml` (job `ready`), `.github/workflows/weekly.yml` (job `audit-stale`)

**Interfaces:**
- Produces: `node scripts/ready-summary.mjs` lit `NEEDS` (JSON de `toJSON(needs)` : `{ "<job>": { "result": "success"|"failure"|"cancelled"|"skipped" } }`), écrit dans le fichier `GITHUB_STEP_SUMMARY` (si posé) un tableau `| Job | Résultat | Ce qu'il prouve |` (✓ / ✕, une phrase par job connue du script, « — » pour un job inconnu), puis `**PRÊT POUR LA PROD**` si tout est `success` (exit 0), sinon `**PAS PRÊT** : <jobs>` (exit 1).
- Job `ready` (PR) : `needs: [checks, e2e, dependency-review, supply-chain, vercel-build, rollback-compat, smoke-local, lighthouse]`, `if: always()`, une étape `env: NEEDS: ${{ toJSON(needs) }}` → `node scripts/ready-summary.mjs` (checkout nécessaire).
- Job `audit-stale` (weekly) : checkout, setup-node, `npm audit --json | node scripts/audit-gate.mjs --stale=fail`.

- [ ] **Step 1: Tests `ready-summary`** : « tout vert : PRÊT POUR LA PROD » (0, résumé contient la phrase) ; « un job sauté n'est pas prêt » (`skipped` → 1, nomme le job) ; « un job annulé n'est pas prêt » ; « un job en échec n'est pas prêt » ; « NEEDS absent ou illisible fait échouer ».
- [ ] **Step 2: Test `ci-workflow`** : « ready attend chaque job de PR » : tout job de `ci.yml` autre que `build`, `release`, `version`, `ready` figure dans `needs` de `ready` ; « ready tourne même après un échec » (`if: always()`).
- [ ] **Step 3:** Run → FAIL. **Step 4:** Écrire le script et les deux jobs. **Step 5:** Run → PASS ; `npm run ci` → vert.
- [ ] **Step 6:** Commits `ci: summarize every check into a ready-for-production job` et `ci: fail weekly while an accepted advisory is stale`.

### Task 8: Documentation, puis PR

**Files:**
- Modify: `CLAUDE.md` (« Fusion sur main » : jobs de PR et `ready` ; retirer « La CI des PR ne lance pas `vercel build` … » des overrides et la remplacer par le job ; « Migrations rétrocompatibles » : désormais prouvé par `rollback-compat` ; `weekly.yml` sans Lighthouse, avec `audit-stale` ; commande `npm run supply-chain`, `npm run test:smoke` dans le tableau), `docs/qualite.md` (vue d'ensemble et une section par nouveau job), `docs/dependances.md` (la liste `security/accepted-advisories.json` est la source de vérité ; la preuve à la main remplacée par `vercel-build`).

- [ ] **Step 1:** Écrire les trois docs. **Step 2:** `npm run ci` → vert.
- [ ] **Step 3:** Commit `docs: describe the ready-for-production checks`.
- [ ] **Step 4:** Push, `gh pr create` ; vérifier sur la PR que chaque nouveau job tourne et que `ready` affiche le tableau ; CI verte puis `gh pr merge --rebase` (accord du mainteneur sur la liste des failles acceptées d'abord) ; `gh run watch` sur `main`.
