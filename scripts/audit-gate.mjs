// Reads `npm audit --json` (format v2) on stdin and the advisories accepted in
// writing (security/accepted-advisories.json, or the path in AUDIT_ACCEPTED).
// Exit 1 on an advisory not in the list, an entry past its `reviewBy` (today:
// AUDIT_TODAY, else the UTC date), or unreadable audit output; with --served
// (`npm audit --omit=dev`), only entries marked `outsideServedCode` pass. An
// entry the audit no longer reports warns (--stale=warn) or fails (default,
// --stale=fail); --served never reports them. Prints only GHSA ids and
// package names, never an advisory's text.
import { readFileSync } from "node:fs";

const LIST = process.env.AUDIT_ACCEPTED ?? "security/accepted-advisories.json";
const TODAY = process.env.AUDIT_TODAY ?? new Date().toISOString().slice(0, 10);
const MAX_REVIEW_DAYS = 90;
const DAY_MS = 86_400_000;

/** A strict YYYY-MM-DD that is a real calendar day, as a UTC timestamp. */
function dayOf(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(text))) return null;
  const time = Date.parse(`${text}T00:00:00Z`);
  const real =
    !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
  return real ? time : null;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function options(args) {
  const served = args.includes("--served");
  const rest = args.filter((arg) => arg !== "--served");
  const stale = rest.length === 0 ? "--stale=fail" : rest[0];
  if (rest.length > 1 || !["--stale=warn", "--stale=fail"].includes(stale)) {
    fail(`options inconnues : ${rest.join(" ")}`);
  }
  return { served, staleFails: stale === "--stale=fail" };
}

/** Reads the list; a review date missing, misspelt or past the 90-day cap fails. */
function readAccepted() {
  const today = dayOf(TODAY);
  if (today === null) fail(`date du jour illisible : ${TODAY}`);
  const list = JSON.parse(readFileSync(LIST, "utf8"));
  const bad = list.filter((entry) => {
    const review = dayOf(entry.reviewBy);
    return review === null || review > today + MAX_REVIEW_DAYS * DAY_MS;
  });
  if (bad.length > 0) {
    fail(
      bad
        .map(
          (entry) =>
            `date de revue absente, mal écrite ou à plus de 90 jours : ${entry.ghsa}`,
        )
        .join("\n"),
    );
  }
  return new Map(list.map((entry) => [entry.ghsa, entry]));
}

function readAudit() {
  try {
    const audit = JSON.parse(readFileSync(0, "utf8"));
    if (typeof audit.vulnerabilities === "object" && audit.vulnerabilities) {
      return audit.vulnerabilities;
    }
  } catch {
    // Reported below: unreadable output must never look like a clean audit.
  }
  return fail("sortie de npm audit illisible : barrière fermée");
}

/** GHSA id → names of the packages it is reported under. */
function advisories(vulnerabilities) {
  const found = new Map();
  for (const [name, { via = [] }] of Object.entries(vulnerabilities)) {
    for (const item of via.filter((entry) => typeof entry === "object")) {
      const ghsa = String(item.url ?? item.source)
        .split("/")
        .pop();
      found.set(ghsa, [...(found.get(ghsa) ?? []), name]);
    }
  }
  return found;
}

function problemsWith(found, accepted, served) {
  const problems = [];
  for (const [ghsa, packages] of found) {
    const entry = accepted.get(ghsa);
    const where = `${ghsa} (${[...new Set(packages)].join(", ")})`;
    if (!entry) problems.push(`non accepté : ${where}`);
    else if (served && entry.outsideServedCode !== true) {
      problems.push(`dans le code servi : ${where}`);
    } else if (entry.reviewBy < TODAY) {
      problems.push(`revue dépassée le ${entry.reviewBy} : ${where}`);
    }
  }
  return problems;
}

const { served, staleFails } = options(process.argv.slice(2));
const found = advisories(readAudit());
const accepted = readAccepted();
const problems = problemsWith(found, accepted, served);
const stale = served ? [] : [...accepted.keys()].filter((id) => !found.has(id));

for (const ghsa of stale) {
  console.log(`⚠ entrée inutile, à retirer de ${LIST} : ${ghsa}`);
}
if (problems.length > 0) fail(problems.join("\n"));
if (staleFails && stale.length > 0) process.exit(1);
console.log(`${found.size} avis, tous acceptés par écrit`);
