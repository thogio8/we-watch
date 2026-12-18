import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// ci.yml is read as text (no YAML dependency).
const text = readFileSync(".github/workflows/ci.yml", "utf8");

const DEPLOY_PATH = ["build", "release", "version", "ready"];

const jobsText = text.slice(text.indexOf("\njobs:\n"));
const jobNames = [...jobsText.matchAll(/^ {2}([\w-]+):$/gm)].map(
  (m) => m[1] as string,
);
const start = text.indexOf("\n  ready:\n");
const ready = start === -1 ? "" : text.slice(start + 1);
const needs = /^ {4}needs:\s*\[([^\]]*)\]/m.exec(ready)?.[1] ?? "";

describe("le job ready de ci.yml", () => {
  it("ready attend chaque job de PR", () => {
    expect(ready).not.toBe("");
    const waited = needs.split(/[\s,]+/).filter(Boolean);
    const prJobs = jobNames.filter((name) => !DEPLOY_PATH.includes(name));
    expect(prJobs.length).toBeGreaterThan(0);
    for (const name of prJobs) expect(waited, name).toContain(name);
    expect(waited).not.toContain("build");
    expect(waited).not.toContain("release");
  });

  it("le résumé attend les mêmes jobs que ready", () => {
    const script = readFileSync("scripts/ready-summary.mjs", "utf8");
    const proof = script.slice(script.indexOf("const PROOF"));
    const keys = [
      ...proof.slice(0, proof.indexOf("};")).matchAll(/^ {2}"?([\w-]+)"?:/gm),
    ].map((m) => m[1]);
    const waited = needs.split(/[\s,]+/).filter(Boolean);
    expect([...keys].sort()).toEqual([...waited].sort());
  });

  it("ready tourne même après un échec, sur les PR seulement", () => {
    expect(ready).toMatch(
      /if: always\(\) && github\.event_name == 'pull_request'/,
    );
  });

  it("NEEDS passe par l'env, jamais dans le texte du script", () => {
    expect(ready).toContain("NEEDS: ${{ toJSON(needs) }}");
    expect(ready).toMatch(/run: node scripts\/ready-summary\.mjs/);
  });
});
