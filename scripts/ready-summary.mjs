// Final job of a pull request: reads NEEDS (toJSON(needs)), writes a table to
// GITHUB_STEP_SUMMARY and exits 1 unless every job succeeded. A skipped or
// cancelled job counts as not ready: it proved nothing.
import { appendFileSync } from "node:fs";

const PROOF = {
  checks: "Format, lint, types, doublons, code mort, tests unitaires",
  e2e: "Parcours complets, chaque test trois fois sans nouvelle tentative",
  "dependency-review": "Aucune nouvelle dépendance à faille grave",
  "supply-chain": "Failles connues, signatures, lockfile, workflows (zizmor)",
  "vercel-build": "Le build Vercel de la prod passe",
  "rollback-compat": "L'ancien code tourne sur la base migrée (retour arrière)",
  "smoke-local": "La fumée de la prod passe sur ce build",
  lighthouse: "Seuils Lighthouse tenus sur les écrans connectés",
};

function readNeeds() {
  try {
    const needs = JSON.parse(process.env.NEEDS ?? "");
    if (needs && typeof needs === "object") return needs;
  } catch {
    // Reported below: no verdict must never look like a green one.
  }
  console.error("NEEDS absent ou illisible : pas prêt");
  return process.exit(1);
}

const needs = readNeeds();
const rows = Object.entries(needs).map(([name, { result }]) => ({
  name,
  ok: result === "success",
  proof: PROOF[name] ?? "—",
}));
const notReady = rows.filter((row) => !row.ok).map((row) => row.name);

const lines = [
  "| Job | Résultat | Ce qu'il prouve |",
  "| --- | --- | --- |",
  ...rows.map((r) => `| ${r.name} | ${r.ok ? "✓" : "✕"} | ${r.proof} |`),
  "",
  notReady.length === 0
    ? "**PRÊT POUR LA PROD**"
    : `**PAS PRÊT** : ${notReady.join(", ")}`,
];
const report = lines.join("\n") + "\n";
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
} else {
  console.log(report);
}
process.exit(notReady.length === 0 ? 0 : 1);
