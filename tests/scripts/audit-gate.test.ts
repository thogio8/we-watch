import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = "scripts/audit-gate.mjs";
const GHSA = "GHSA-aaaa-bbbb-cccc";
const TITLE = "Secret advisory title";

type Entry = { ghsa: string; outsideServedCode?: boolean; reviewBy?: string };

/** `npm audit --json` (v2): each package lists advisories or package names. */
function audit(vulnerabilities: Record<string, (string | { ghsa: string })[]>) {
  const entries = Object.entries(vulnerabilities).map(([name, via]) => [
    name,
    {
      name,
      severity: "high",
      via: via.map((item) =>
        typeof item === "string"
          ? item
          : {
              source: 1,
              name,
              url: `https://github.com/advisories/${item.ghsa}`,
              title: TITLE,
              severity: "high",
              range: "<8.0.0",
            },
      ),
    },
  ]);
  return JSON.stringify({ vulnerabilities: Object.fromEntries(entries) });
}

function acceptedList(entries: Entry[]) {
  const file = join(mkdtempSync(join(tmpdir(), "audit-gate-")), "list.json");
  const list = entries.map((entry) => ({
    packages: ["tar"],
    versions: "7.5.24",
    broughtBy: "vercel",
    reason: "test",
    outsideServedCode: false,
    reviewBy: "2027-03-18",
    ...entry,
  }));
  writeFileSync(file, JSON.stringify(list));
  return file;
}

function gate(
  stdin: string,
  { list = [] as Entry[], args = [] as string[], today = "2026-12-18" } = {},
) {
  const run = spawnSync("node", [SCRIPT, ...args], {
    input: stdin,
    encoding: "utf8",
    env: {
      ...process.env,
      AUDIT_ACCEPTED: acceptedList(list),
      AUDIT_TODAY: today,
    },
  });
  return { code: run.status, out: run.stdout + run.stderr };
}

const TAR = audit({ tar: [{ ghsa: GHSA }] });

describe("la barrière des failles connues", () => {
  it("un avis accepté et à jour passe", () => {
    expect(gate(TAR, { list: [{ ghsa: GHSA }] }).code).toBe(0);
  });

  it("un avis absent de la liste fait échouer et il est nommé", () => {
    const run = gate(TAR);
    expect(run.code).toBe(1);
    expect(run.out).toContain(GHSA);
    expect(run.out).toContain("tar");
    expect(run.out).not.toContain(TITLE);
  });

  it("une revue dépassée fait échouer", () => {
    const run = gate(TAR, { list: [{ ghsa: GHSA }], today: "2027-03-19" });
    expect(run.code).toBe(1);
    expect(run.out).toContain(GHSA);
    expect(
      gate(TAR, { list: [{ ghsa: GHSA }], today: "2027-03-18" }).code,
    ).toBe(0);
  });

  it("une revue sans date fait échouer", () => {
    const run = gate(TAR, { list: [{ ghsa: GHSA, reviewBy: undefined }] });
    expect(run.code).toBe(1);
    expect(run.out).toContain(GHSA);
  });

  it("une revue mal écrite fait échouer", () => {
    for (const reviewBy of ["2027-3-18", "2027-02-30", "18/03/2027"]) {
      const run = gate(TAR, { list: [{ ghsa: GHSA, reviewBy }] });
      expect(run.code).toBe(1);
      expect(run.out).toContain(GHSA);
    }
  });

  it("une revue à plus de 90 jours fait échouer", () => {
    const run = gate(TAR, { list: [{ ghsa: GHSA, reviewBy: "2027-03-19" }] });
    expect(run.code).toBe(1);
    expect(run.out).toContain(GHSA);
    const far = gate(TAR, { list: [{ ghsa: GHSA, reviewBy: "2099-01-01" }] });
    expect(far.code).toBe(1);
  });

  it("une date du jour mal écrite fait échouer", () => {
    expect(gate(TAR, { list: [{ ghsa: GHSA }], today: "2026-12-1" }).code).toBe(
      1,
    );
  });

  it("une entrée devenue inutile avertit sur une PR", () => {
    const run = gate(audit({}), {
      list: [{ ghsa: GHSA }],
      args: ["--stale=warn"],
    });
    expect(run.code).toBe(0);
    expect(run.out).toContain("⚠");
    expect(run.out).toContain(GHSA);
  });

  it("une entrée devenue inutile échoue le lundi", () => {
    const run = gate(audit({}), {
      list: [{ ghsa: GHSA }],
      args: ["--stale=fail"],
    });
    expect(run.code).toBe(1);
    expect(run.out).toContain(GHSA);
  });

  it("en mode --served, seul un avis marqué hors code servi passe", () => {
    const served = ["--served"];
    const inServed = gate(TAR, { list: [{ ghsa: GHSA }], args: served });
    expect(inServed.code).toBe(1);
    expect(inServed.out).toContain(GHSA);
    const outside = [{ ghsa: GHSA, outsideServedCode: true }];
    expect(gate(TAR, { list: outside, args: served }).code).toBe(0);
    const unused = [...outside, { ghsa: "GHSA-zzzz-zzzz-zzzz" }];
    const run = gate(TAR, { list: unused, args: served });
    expect(run.code).toBe(0);
    expect(run.out).not.toContain("GHSA-zzzz-zzzz-zzzz");
  });

  it("une option inconnue fait échouer", () => {
    expect(
      gate(TAR, { list: [{ ghsa: GHSA }], args: ["--stale=x"] }).code,
    ).toBe(1);
  });

  it("une sortie d'audit illisible fait échouer", () => {
    expect(gate("").code).toBe(1);
    expect(gate("not json").code).toBe(1);
    expect(gate('{"error":{"code":"ENOTFOUND"}}').code).toBe(1);
  });

  it("une vulnérabilité seulement transitive ne compte pas d'avis", () => {
    expect(gate(audit({ "@vercel/node": ["undici"] })).code).toBe(0);
  });

  it("la liste du dépôt est valide", () => {
    const list = JSON.parse(
      readFileSync("security/accepted-advisories.json", "utf8"),
    ) as Record<string, unknown>[];
    expect(list.length).toBeGreaterThan(0);
    const fields = [
      "broughtBy",
      "ghsa",
      "outsideServedCode",
      "packages",
      "reason",
      "reviewBy",
      "versions",
    ];
    for (const entry of list) {
      expect(Object.keys(entry).sort()).toEqual(fields);
      expect(entry.ghsa).toMatch(/^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/);
      expect(entry.reviewBy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Array.isArray(entry.packages)).toBe(true);
      expect(typeof entry.outsideServedCode).toBe("boolean");
      expect(String(entry.reason).length).toBeGreaterThan(20);
    }
    const ids = list.map((entry) => entry.ghsa);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
