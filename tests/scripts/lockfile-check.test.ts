import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = "scripts/lockfile-check.mjs";
const REGISTRY = "https://registry.npmjs.org/";

type Entry = Record<string, unknown>;

function check(packages: Record<string, Entry> = {}, usesRepoLockfile = false) {
  const file = join(mkdtempSync(join(tmpdir(), "lockfile-")), "lock.json");
  writeFileSync(
    file,
    JSON.stringify({ lockfileVersion: 3, packages: { "": {}, ...packages } }),
  );
  const run = spawnSync("node", usesRepoLockfile ? [SCRIPT] : [SCRIPT, file], {
    encoding: "utf8",
  });
  return { code: run.status, out: run.stdout + run.stderr };
}

const sound = {
  resolved: `${REGISTRY}ok/-/ok-1.0.0.tgz`,
  integrity: "sha512-x",
};

describe("le contrôle des sources du lockfile", () => {
  it("le lockfile du dépôt passe", () => {
    expect(check({}, true).code).toBe(0);
  });

  it("un paquet du registre npm avec integrity passe", () => {
    expect(check({ "node_modules/ok": sound }).code).toBe(0);
  });

  it("un paquet hors du registre npm est nommé", () => {
    const run = check({
      "node_modules/evil": { ...sound, resolved: "https://evil.example/x.tgz" },
    });
    expect(run.code).toBe(1);
    expect(run.out).toContain("node_modules/evil");
  });

  it("un paquet sans integrity est nommé", () => {
    const run = check({
      "node_modules/bare": { resolved: `${REGISTRY}bare/-/bare-1.0.0.tgz` },
    });
    expect(run.code).toBe(1);
    expect(run.out).toContain("node_modules/bare");
  });

  it("un paquet en http est refusé", () => {
    const run = check({
      "node_modules/plain": {
        ...sound,
        resolved: "http://registry.npmjs.org/plain.tgz",
      },
    });
    expect(run.code).toBe(1);
    expect(run.out).toContain("node_modules/plain");
  });

  it("un lien de workspace est ignoré", () => {
    expect(
      check({
        "node_modules/local": { resolved: "packages/local", link: true },
      }).code,
    ).toBe(0);
  });
});
