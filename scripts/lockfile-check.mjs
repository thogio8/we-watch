// Exit 1 if a package of the lockfile (root and workspace links excepted) is
// not resolved from the npm registry over https, or has no integrity hash.
// Prints only package paths.
import { readFileSync } from "node:fs";

const REGISTRY = "https://registry.npmjs.org/";

function fail(message) {
  console.error(`✕ ${message}`);
  process.exit(1);
}

/** A lockfile v2+ with a package list; anything else must never look clean. */
function readPackages() {
  let lock;
  try {
    lock = JSON.parse(
      readFileSync(process.argv[2] ?? "package-lock.json", "utf8"),
    );
  } catch {
    return fail("lockfile illisible");
  }
  const packages = lock?.packages;
  if (
    !(lock?.lockfileVersion >= 2) ||
    typeof packages !== "object" ||
    !packages
  ) {
    return fail("lockfile v2 ou plus avec une liste `packages` attendu");
  }
  if (Object.keys(packages).every((path) => path === "")) {
    return fail("lockfile sans aucun paquet");
  }
  return packages;
}

const packages = readPackages();

const problems = Object.entries(packages)
  .filter(([path, entry]) => path !== "" && entry.link !== true)
  .flatMap(([path, entry]) => [
    ...(String(entry.resolved ?? "").startsWith(REGISTRY)
      ? []
      : [`hors du registre npm : ${path}`]),
    ...(entry.integrity ? [] : [`sans integrity : ${path}`]),
  ]);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${Object.keys(packages).length} paquets, tous du registre npm`);
