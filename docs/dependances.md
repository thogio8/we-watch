# Failles des dépendances · point du 2026-12-18

Toutes les failles connues sont dans des dépendances **de développement** (outils de build, de test, de lint, CLI Vercel), aucune dans le code servi. Les copies corrigeables **dans leur version majeure** sont corrigées par des `overrides` (`package.json`) ; les autres sont acceptées par écrit, avec leur risque, dans [`security/accepted-advisories.json`](../security/accepted-advisories.json), **seule source de vérité** (résumé plus bas).

`npm audit` du 2026-12-18 : 39 (0 critique, 13 hautes, 26 modérées), comptées une fois par paquet qui les embarque, soit 47 avis, tous dans la liste. `npm audit --omit=dev` : 4 modérées (esbuild via `drizzle-kit`, voir plus bas) ; `npm audit --omit=dev --omit=optional` : 0. Point du 2026-11-04, avant les overrides : 56 (1 critique, 22 hautes, 33 modérées).

## La barrière

À chaque PR (job `supply-chain`) et à chaque `npm run ci`, `scripts/audit-gate.mjs` lit `npm audit --json` et échoue sur tout avis absent de la liste, ou dont l'entrée a dépassé sa date de revue (`reviewBy`, 90 jours) ; sur `npm audit --omit=dev`, seules passent les entrées marquées `outsideServedCode`. Une entrée dont l'avis a disparu n'est qu'un avertissement sur une PR (la PR Dependabot qui corrige une faille reste verte), mais fait échouer `audit-stale` dans `weekly.yml` tant qu'elle n'est pas retirée. Le script n'affiche que des identifiants GHSA et des noms de paquets.

Ajouter une entrée : identifiant GHSA, paquet, copie(s), qui l'amène, raison (pourquoi pas corrigé, et le risque chez nous), `reviewBy` à 90 jours. Jamais une entrée sans raison écrite, ni la liste vidée pour faire passer la barrière.

## Règles

- Un override par version majeure (`"tar@7": "^7.5.24"`) : il ne touche que les copies de cette majeure, jamais une autre (`ajv@6` d'ESLint, `zod@3` de la CLI Vercel restent les leurs).
- Aucune montée de version majeure par override. Pour esbuild en `0.x`, chaque version mineure est une majeure (`0.18` → `0.25` en est une).
- Preuve que la CLI Vercel marche encore : le job `vercel-build` de chaque PR (`scripts/vercel-build-check.sh` : `vercel build --prod`, projet et variables factices, sans jeton, puis le cron de `vercel.json` dans la sortie). En local, le même script, après `npm ci`, dans une copie jetable du dépôt (il écrase `.vercel/`) ; ajouter `VERCEL_CLI_USE_NATIVE_BINARY=0` pour essayer aussi la CLI JavaScript, qui charge les paquets du lockfile.
- `"zod@4": "$zod"` suit la `zod` de l'appli (npm refuse un override différent d'une dépendance directe) : à retirer ou réécrire si l'appli change de version majeure de `zod`, sinon `$zod` ferait monter d'une majeure les copies `zod@4` de la CLI Vercel.
- À revoir à chaque montée de la CLI Vercel, d'ESLint, de Stryker, de Lighthouse ou de `drizzle-kit` ; un override se retire dès que l'outil embarque la version corrigée.

## Corrigées

| Paquet | Avant → après | Avis | Amené par |
| --- | --- | --- | --- |
| `tar@7` | 7.5.11 → 7.5.24 | GHSA-23hp-3jrh-7fpw (critique), GHSA-8x88-c5mf-7j5w, GHSA-r292-9mhp-454m, GHSA-vmf3-w455-68vh, GHSA-w8wr-v893-vjvp, GHSA-gvwx-54wh-qm9j | `vercel` (`@vercel/container`, `@vercel/nft`) |
| `undici@5` | 5.28.4 → 5.29.0 | GHSA-c76h-2ccp-4975, GHSA-cxrh-j4jr-qwg3 | `vercel`, `@vercel/node` |
| `js-yaml@4` | 4.1.1 → 4.3.2 | GHSA-52cp-r559-cp3m, GHSA-5p4m-2wfm-xmqj, GHSA-2883-xcg3-v3hh, GHSA-h67p-54hq-rp68 | `vercel` (`@vercel/python-analysis`) |
| `path-to-regexp@6` | 6.1.0 → 6.3.0 | GHSA-9wv6-86v2-598j | `vercel` (`@vercel/node`, `@vercel/remix-builder`) |
| `path-to-regexp@8` | 8.3.0 → 8.4.2 | GHSA-j3q9-mxjg-w52f, GHSA-27v5-c462-wpq7 | `vercel` (`@vercel/backends`, `express`, `hono`) |
| `smol-toml@1` | 1.5.2 → 1.9.1 | GHSA-7w5x-hrqm-74c2, GHSA-v3rj-xjv7-4jmq, GHSA-r4xh-jqrq-34v2 | `vercel` |
| `ajv@8` | 8.6.3 → 8.20.0 | GHSA-2g4f-4pwh-qvx6 | `vercel` (`@vercel/static-config`) |
| `zod@4` | 4.1.11 → 4.6.7 (`$zod`, la version de l'appli) | GHSA-mrhx-c7xc-m3w5 | `vercel` (`@vercel/cli-config`, `@vercel/sandbox`) |
| `minimatch@10` | 10.1.1 → 10.2.6 (3 avis hauts sur 4) | GHSA-3ppc-4f35-3m26, GHSA-7r86-cg39-jmmj, GHSA-23c5-xmqv-rm74 | `vercel` (`@vercel/python-analysis`) |
| `semver@7` | 7.5.4 → 7.8.6 | GHSA-rfgr-cjwv-66j6 | `vercel` (`@vercel/fun`) |
| `semver@6` | 6.3.1 → 6.3.2 | GHSA-rfgr-cjwv-66j6 | ESLint (`eslint-plugin-import`, `eslint-plugin-react`, `@babel/core`), `vercel` (`@vercel/redwood`) |
| `glob@13` | 13.0.6 → 13.0.7 (1 avis sur 3) | GHSA-3g3m-2fjr-6pw4 | `vercel` (`@vercel/nft`) |

## Acceptées (résumé)

Le détail, avis par avis, est dans [`security/accepted-advisories.json`](../security/accepted-advisories.json) ; ce tableau n'en est que la vue d'ensemble au 2026-12-18. Aucune n'a de correctif sans montée de version majeure.

| Paquet (copie) | Amené par | Avis | Risque chez nous |
| --- | --- | --- | --- |
| `tar@7` (7.5.24) | `vercel` (`@vercel/container`, `@vercel/fun`, `@vercel/nft`) | 22 (hauts et modérés), corrigés en 8.0.0 | La CLI n'extrait que des archives qu'elle télécharge elle-même (`vercel dev`, jamais lancé ; images de conteneur, inutilisées par un projet Next). |
| `undici@5` (5.29.0) | `vercel`, `@vercel/node` | 16, dont des hauts, corrigés en 6.x | Client HTTP de la CLI, qui ne parle qu'à l'API Vercel. Les copies 6, 7 et 8 sont déjà corrigées. |
| `@fastify/busboy@2` (2.1.1) | `undici@5` | 2, dont un haut, corrigés en 3.2.x | Envois multipart reçus par `undici@5` : la CLI n'en reçoit aucun. |
| `zod@3` (3.22.4) | `vercel` (`@vercel/backends`, `express`, `hono`, `python-analysis`) | 1 haut, corrigé en 4.6.6 | Builders de backends que notre projet Next n'utilise pas. La `zod` de l'appli est en 4.x, corrigée. |
| `minimatch@10` (10.2.6) | ESLint, `typescript-eslint`, Stryker, `glob@13`, `vercel` | 2 modérés, corrigés en 11.x | Motifs de fichiers écrits dans nos configurations, pas d'entrée non fiable. |
| `glob@13` | `vercel` (`@vercel/nft`) | 2 modérés, corrigés après 14.0.5 | Parcours de fichiers locaux du traçage, sur des motifs écrits par l'outil. |
| `esbuild@0.27` (0.27.7) | `vercel` (`@vercel/backends`) | 1 modéré, corrigé en 0.28.1 | Serveur de dev d'esbuild sous Windows : jamais lancé, la CI tourne sous Linux. |
| `esbuild@0.18` (0.18.20) | `drizzle-kit` (`@esbuild-kit/esm-loader`) | 1 modéré, corrigé en 0.25.0 | Serveur de dev d'esbuild, jamais lancé ; `drizzle-kit` ne charge même pas `@esbuild-kit`. Seule entrée « hors code servi » : `npm audit --omit=dev` compte `drizzle-kit` parce qu'il est aussi un pair facultatif de `better-auth`, jamais installé ni embarqué. Voir I3 de `security-audit-2.0.md`. |
