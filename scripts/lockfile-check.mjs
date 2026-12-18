// Exit 1 if a package of the lockfile (root and workspace links excepted) is
// not resolved from the npm registry over https, or has no integrity hash.
// Prints only package paths.
import { readFileSync } from "node:fs";

const REGISTRY = "https://registry.npmjs.org/";
const { packages = {} } = JSON.parse(
  readFileSync(process.argv[2] ?? "package-lock.json", "utf8"),
);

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
