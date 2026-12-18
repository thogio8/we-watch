import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = "scripts/lockfile-check.mjs";
const REGISTRY = "https://registry.npmjs.org/";

type Entry = Record<string, unknown>;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

function run(args: string[]) {
  const ran = spawnSync("node", [SCRIPT, ...args], { encoding: "utf8" });
  return { code: ran.status, out: ran.stdout + ran.stderr };
}

/** Writes `content` to a temp lockfile and checks it. */
function checkRaw(content: string) {
  const dir = mkdtempSync(join(tmpdir(), "lockfile-"));
  dirs.push(dir);
  const file = join(dir, "lock.json");
  writeFileSync(file, content);
  return run([file]);
}

function check(packages: Record<string, Entry> = {}, usesRepoLockfile = false) {
  if (usesRepoLockfile) return run([]);
  return checkRaw(
    JSON.stringify({ lockfileVersion: 3, packages: { "": {}, ...packages } }),
  );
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

  it("un lockfile sans packages est refusé", () => {
    const out = checkRaw(JSON.stringify({ lockfileVersion: 3 }));
    expect(out.code).toBe(1);
    expect(out.out).toContain("✕");
  });

  it("un lockfile avec la seule racine est refusé", () => {
    const out = checkRaw(
      JSON.stringify({ lockfileVersion: 3, packages: { "": {} } }),
    );
    expect(out.code).toBe(1);
  });

  it("un lockfile v1 est refusé", () => {
    const out = checkRaw(
      JSON.stringify({
        lockfileVersion: 1,
        dependencies: { a: { resolved: "git+https://evil.example/a.git" } },
      }),
    );
    expect(out.code).toBe(1);
    expect(out.out).toContain("✕");
  });

  it("un lockfile illisible est refusé", () => {
    const out = checkRaw("not json");
    expect(out.code).toBe(1);
    expect(out.out).toContain("✕");
    expect(out.out).not.toContain("at ");
    expect(run(["/nonexistent/lock.json"]).code).toBe(1);
  });
});
