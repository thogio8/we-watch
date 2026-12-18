import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = "scripts/ready-summary.mjs";

function summarize(needs: Record<string, string> | undefined) {
  const dir = mkdtempSync(join(tmpdir(), "ready-"));
  const file = join(dir, "summary.md");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    NODE_ENV: "test",
    GITHUB_STEP_SUMMARY: file,
  };
  if (needs) {
    env.NEEDS = JSON.stringify(
      Object.fromEntries(
        Object.entries(needs).map(([name, result]) => [name, { result }]),
      ),
    );
  }
  const run = spawnSync("node", [SCRIPT], { env, encoding: "utf8" });
  let summary = "";
  try {
    summary = readFileSync(file, "utf8");
  } catch {
    // No summary written.
  }
  rmSync(dir, { recursive: true });
  return { code: run.status, summary, out: run.stdout + run.stderr };
}

const EXPECTED = [
  "checks",
  "e2e",
  "dependency-review",
  "supply-chain",
  "vercel-build",
  "rollback-compat",
  "smoke-local",
  "lighthouse",
];
const green = Object.fromEntries(EXPECTED.map((name) => [name, "success"]));

describe("le résumé du job « prêt pour la prod »", () => {
  it("tout vert : PRÊT POUR LA PROD", () => {
    const run = summarize(green);
    expect(run.code).toBe(0);
    expect(run.summary).toContain("**PRÊT POUR LA PROD**");
    expect(run.summary).toContain("| Job | Résultat | Ce qu'il prouve |");
  });

  it("un job sauté n'est pas prêt", () => {
    const run = summarize({ ...green, e2e: "skipped" });
    expect(run.code).toBe(1);
    expect(run.summary).toContain("**PAS PRÊT** : e2e");
  });

  it("un job annulé n'est pas prêt", () => {
    const run = summarize({ ...green, lighthouse: "cancelled" });
    expect(run.code).toBe(1);
    expect(run.summary).toContain("lighthouse");
  });

  it("un job en échec n'est pas prêt", () => {
    const run = summarize({ ...green, checks: "failure", e2e: "failure" });
    expect(run.code).toBe(1);
    expect(run.summary).toContain("**PAS PRÊT** : checks, e2e");
  });

  it("un job inconnu du script s'affiche avec un tiret", () => {
    const run = summarize({ ...green, nouveau: "success" });
    expect(run.code).toBe(0);
    expect(run.summary).toContain("| nouveau | ✓ | — |");
  });

  it("des résultats vides ne sont pas prêts", () => {
    const run = summarize({});
    expect(run.code).toBe(1);
    expect(run.summary).not.toContain("**PRÊT POUR LA PROD**");
  });

  it("un job attendu absent n'est pas prêt et il est nommé", () => {
    const incomplete = { ...green };
    delete incomplete["supply-chain"];
    const run = summarize(incomplete);
    expect(run.code).toBe(1);
    expect(run.summary).toContain("**PAS PRÊT** : supply-chain");
    expect(run.summary).toContain("| supply-chain | ✕ |");
  });

  it("NEEDS absent ou illisible fait échouer", () => {
    expect(summarize(undefined).code).toBe(1);
    const run = spawnSync("node", [SCRIPT], {
      env: { PATH: process.env.PATH, NODE_ENV: "test", NEEDS: "pas du json" },
      encoding: "utf8",
    });
    expect(run.status).toBe(1);
    expect(summarize([] as unknown as Record<string, string>).code).toBe(1);
  });
});
