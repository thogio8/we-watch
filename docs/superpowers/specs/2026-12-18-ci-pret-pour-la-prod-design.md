# CI « PRÊT POUR LA PROD » : design

Validé avec le mainteneur le 2026-12-18 (approche 1, ci-dessous). Ne touche ni à l'appli ni à sa spec : seulement à la CI (`.github/workflows/`), à quelques scripts et à la doc de qualité.

## 1. Intention

L'appli est finie ; le mainteneur la garde maintenue parce qu'elle est publique. L'essentiel des PR à venir sont des mises à jour de dépendances (Dependabot), et **chaque fusion sur `main` part en prod**. Le mainteneur valide toujours chaque fusion à la main, mais veut que la CI de la PR lui dise sans ambiguïté « OK pour la prod » : tout ce qui peut casser au déploiement doit avoir déjà été essayé sur la PR, et l'appli doit rester sûre (aucune faille connue non assumée).

Le dépôt est public : le temps de CI ne coûte rien. **La lenteur n'est pas un critère** ; la fidélité à la prod et la sécurité le sont.

Aujourd'hui, une PR verte laisse passer :

- un build Vercel cassé : `vercel build` ne tourne que sur `main`, après la fusion (job `build`). Effet : `main` rouge, `release` sautée, prod intacte mais bloquée jusqu'à une PR de réparation (cas concret : PR #56, CLI Vercel 65 → 69, et tout override qui touche la CLI, `docs/dependances.md`) ;
- une prod qui démarre mal : la fumée (`scripts/smoke-prod.sh`) ne vise que la prod, après la mise en ligne ; un échec y déclenche le retour arrière ;
- une migration qui casse l'ancien code : si la fumée échoue, la CI remet l'ancien code sur la base **déjà migrée**. La compatibilité n'est garantie que par une règle d'écriture (`CLAUDE.md`, « Migrations rétrocompatibles »), jamais testée ;
- une régression de performance ou d'accessibilité mesurée par Lighthouse, et un test e2e instable : ils ne tournent que le lundi (`weekly.yml`) ou la nuit (`nightly.yml`, e2e répété) ;
- une nouvelle faille connue dans une dépendance déjà présente : `dependency-review` ne regarde que les dépendances **ajoutées ou changées** par la PR, au-dessus de « haute ».

## 2. Objectifs, non-objectifs, anti-objectifs

- **Objectifs** : sur chaque PR, rejouer sans secret tout ce que le déploiement fera ou vérifiera (build Vercel, fumée, retour arrière sur base migrée), plus Lighthouse et l'e2e répété ; bloquer toute faille connue non assumée par écrit ; un seul job final, « prêt pour la prod », vert seulement si tout l'est, avec un résumé lisible.
- **Non-objectifs** : pas de déploiement de preview sur Vercel (voir §3) ; pas de changement du ruleset GitHub ni de check obligatoire (le mainteneur valide à la main ; la PR de version n'a pas de CI) ; pas de tests de mutation sur la PR (score sans seuil, 60 min : restent hebdomadaires) ; pas de fusion automatique ; ne pas fermer les alertes Dependabot dans ce chantier (la liste du §4.6 le permettra ensuite, avec l'accord du mainteneur).
- **Anti-objectifs** (un échec même si « ça marche ») : un secret (jeton Vercel, base, `BACKUP_KEY`…) à portée d'un job de PR ; une PR verte alors qu'un job a été sauté par erreur ; un check qui ne casse jamais (un test de retour arrière qui ne lance aucun test, une fumée qui accepte tout) ; une barrière de failles qu'on contourne en vidant la liste sans raison écrite.

## 3. Approches

1. **Rejouer la prod sur la PR, sans secret** (choisie). Tout ce qui précède, avec des variables factices et le faux TMDB. Ne voit pas ce qui ne casse que chez Vercel (taille de fonction, région, runtime réel) : la fumée de prod et le retour arrière automatique restent ce filet.
2. Approche 1 + un vrai déploiement de preview par PR (base Turso de preview). Le plus fidèle, mais il faut donner le jeton Vercel aux PR Dependabot, donc à du code de dépendances pas encore relu : le risque M1 de `docs/security-audit-2.0.md`, contraire à l'objectif de sécurité. Écartée.
3. Le minimum : `vercel build` et Lighthouse sur la PR. Une PR verte ne voudrait toujours pas dire « tout est bon ». Écartée.

## 4. Design

Tous les nouveaux jobs suivent les règles déjà en place dans `ci.yml` : `permissions: contents: read`, actions épinglées par SHA (version en commentaire), `persist-credentials: false`, Node 24 avec le cache npm, `timeout-minutes` sur chaque job, **aucun secret**. Ils tournent sur `pull_request` (avec les mêmes `paths-ignore` que la CI) ; sauf mention, pas sur `push` vers `main` (le job `build` réel y fait déjà le build Vercel, et la PR, à jour avec `main` grâce à la protection `strict`, a déjà tout vérifié sur le même arbre).

### 4.1 Build Vercel (`vercel-build`)

`npm ci`, puis un script `scripts/vercel-build-check.sh` (utilisable en local) qui :

- écrit un `.vercel/project.json` factice (`projectId`/`orgId` factices, `settings.framework: "nextjs"`, `nodeVersion: "24.x"`) et un `.vercel/.env.production.local` de variables factices valides pour `src/env.ts` (`BETTER_AUTH_URL` en https, `SIGNUP=invite`) ;
- lance `npx --no vercel build --prod`, **sans** `VERCEL_TOKEN`, dans le même mode de CLI que le job `build` de `main` (le défaut, binaire natif) ;
- vérifie que `.vercel/output/config.json` existe et déclare le cron `/api/cron/refresh-movies` de `vercel.json`.

Essayé le 2026-12-18 sur `main` : passe en ~11 s, binaire natif comme CLI JavaScript (`VERCEL_CLI_USE_NATIVE_BINARY=0`), sans réseau vers Vercel.

### 4.2 Fumée sur le build de la PR (`smoke-local`)

`next build`, puis `next start` sur un port local avec l'environnement de l'e2e (`e2eEnv` de `e2e/env.ts` : base SQLite migrée, faux TMDB), **sauf** `SIGNUP=invite` ; puis `scripts/smoke-prod.sh` tel quel avec `PROD_URL=http://localhost:<port>`, `CRON_SECRET` factice et `EXPECT_SIGNUP=invite`. La fumée vérifie donc la même liste qu'en prod (CSP, redirection, mode invitation, options passkey avec `rpId` = `localhost`, chemins Better Auth fermés, contrôle d'origine, cron ménage + rafraîchissement sans échec). `next start` est en mode production : le contrôle d'origine forcé (`originCheckForcedOn`) est actif comme en prod. Le faux TMDB est démarré par un petit script réutilisant `tests/fake-tmdb/handler.ts` (comme `e2e/global-setup.ts`).

`smoke-prod.sh` ne change pas de comportement ; s'il faut l'adapter à http (aucun point connu), l'adaptation garde la prod identique et `tests/scripts/smoke-prod.test.ts` la couvre.

### 4.3 Retour arrière sur base migrée (`rollback-compat`)

But : prouver que le code de la base de la PR (`main`) tourne sur une base migrée par la PR, ce que fait la CI quand la fumée échoue.

- Ne s'exécute que si la PR change `drizzle/` ; sinon le job réussit aussitôt en disant pourquoi (un job sauté par `if:` compterait comme « skipped » dans le job final, §4.7, ce qu'on veut éviter : le job tourne toujours, et c'est une étape qui décide).
- Extrait le commit de base de la PR (`github.event.pull_request.base.sha`) dans un second dossier, y **remplace `drizzle/` par celui de la PR**, puis y lance `npm ci` et `npm run test:e2e` (projets Chromium, captures comprises : ce sont celles du code de base). `e2e/global-setup.ts` de la base migre alors les bases des workers avec les migrations de la PR, et tout l'e2e de l'ancien code tourne sur le nouveau schéma.
- Échec = la migration n'est pas rétrocompatible : le message le dit et renvoie à la règle de `CLAUDE.md`.

### 4.4 Lighthouse (`lighthouse`)

`npm run test:lighthouse` (seuils de `e2e/lighthouse/lighthouse.spec.ts`), rapport en artefact et scores dans le résumé, comme le job de `weekly.yml`, qui le **quitte** (il ne mesurerait plus rien de neuf).

### 4.5 E2E strict

Le job `e2e` de `ci.yml` (PR et `main`) passe à `--repeat-each=3 --retries=0` : un test instable fait échouer la PR au lieu de passer au second essai. Les quatre machines restent ; le `timeout-minutes` monte en conséquence (celui de `e2e-repeat` de `nightly.yml`, 30 min). `nightly.yml` garde son `e2e-repeat` (dérive des images et du temps sans commit).

### 4.6 Barrière de failles (`supply-chain`)

Un job, trois contrôles, aucun réseau hors du registre npm :

- **Failles connues** : `scripts/audit-gate.mjs` lit `npm audit --json` (toutes dépendances, dev comprises) et échoue sur tout avis qui n'est pas dans `security/accepted-advisories.json`. Chaque entrée : identifiant GHSA, paquet, copie(s) concernée(s), qui l'amène, raison (le risque chez nous, comme le tableau « Écartées » de `docs/dependances.md`) et date de revue. La date de revue est à 90 jours ; une entrée dont la date est passée fait échouer le job (le lundi, la PR Dependabot force donc la revue). Une entrée devenue inutile (l'avis a disparu de l'audit) n'est, sur une PR, qu'un **avertissement** dans le résumé : la PR Dependabot qui corrige une faille reste verte ; le même script, lancé par `weekly.yml`, **échoue** tant que l'entrée n'est pas retirée, pour que la liste reste exacte (décidé avec le mainteneur). Le script n'affiche que des identifiants et des noms de paquets. La liste démarre avec les avis acceptés aujourd'hui, revus un par un : l'agent rédige raisons et dates, le mainteneur relit la liste dans la PR (décidé avec le mainteneur). **Avant** ce chantier, une petite PR `chore(deps)` corrige ce qui l'est dans sa version majeure (`"tar@7": "^7.5.24"`, `"undici@5": "^5.29.0"`, preuve par `vercel build` comme le demande `docs/dependances.md`) ; le reste n'a de correctif qu'en montée majeure et entre dans la liste.

Code servi (mon choix) : `npm audit --omit=dev`, dépendances optionnelles **comprises** (les liaisons natives de libSQL en sont et tournent en prod). Seules y sont permises des entrées marquées « hors code servi », avec la raison pour laquelle npm les compte en prod : aujourd'hui les 4 avis `drizzle-kit` / `esbuild` / `@esbuild-kit`, pair facultatif de `better-auth`, jamais embarqué dans l'appli.
- **Signatures** : `npm audit signatures` (signatures du registre et attestations de provenance des paquets installés).
- **Lockfile** : `scripts/lockfile-check.mjs` vérifie que chaque paquet de `package-lock.json` vient de `https://registry.npmjs.org/` et a un `integrity`.

Plus une analyse des workflows par **zizmor** (action officielle épinglée), qui échoue sur toute alerte de sévérité moyenne ou plus. Mon choix : une alerte dont la correction ne change pas ce que fait le job se corrige, jobs de déploiement compris (ex. retirer `cache: npm` de `build` et `release`, empoisonnement du cache) ; toute autre s'ignore dans la configuration de zizmor avec sa raison en commentaire. zizmor peut télécharger son outil et lire l'API GitHub avec le jeton en lecture seule : la règle « aucun réseau hors du registre npm » ne vise que les trois contrôles npm.

`docs/dependances.md` renvoie à la liste comme source de vérité (son tableau « Écartées » en devient le résumé) ; sa « preuve que la CLI Vercel marche encore » à la main est remplacée par le job §4.1.

### 4.7 Job final « prêt pour la prod » (`ready`)

Ne tourne que sur les PR (mon choix). `needs:` tous les jobs de la PR, `dependency-review` compris, `if: always()`. Échoue si l'un d'eux n'a pas réussi (échec, annulation **ou saut**). Le chemin de déploiement (`build`, `release`, `version`) ne change pas et n'en dépend pas. Écrit dans le résumé du run un tableau d'une ligne par job (✓ / ✕ et ce qu'il prouve) et, tout vert, « PRÊT POUR LA PROD ». C'est le check que le mainteneur regarde avant de fusionner.

### 4.8 En local

`npm run ci` (hook pre-push) gagne les contrôles de chaîne d'approvisionnement (`npm run supply-chain` : `audit-gate`, `lockfile-check` et `npm audit signatures`, qui demande le réseau). Le build Vercel, la fumée locale, le retour arrière, Lighthouse et l'e2e répété restent propres à GitHub (trop longs pour un push), mais chaque script se lance seul en local.

### 4.9 Documentation

`CLAUDE.md` (pièges de la CI : liste des jobs de PR, phrase « La CI des PR ne lance pas `vercel build` » retirée, règle des migrations désormais testée, barrière de failles), `docs/qualite.md` (ce que prouve chaque job, où lire ses résultats), `docs/dependances.md` (§4.6).

## 5. Laissé au constructeur

Noms exacts des jobs et des scripts, découpage des étapes, ports, le contenu exact des variables factices, la forme du résumé, la version de zizmor et de ses règles ignorées (chacune avec sa raison), la façon de lancer le faux TMDB hors de Playwright, l'ordre des PR après la PR `chore(deps)` du §4.6 (une seule PR `ci` ou plusieurs petites ; aucune ne publie de version).
