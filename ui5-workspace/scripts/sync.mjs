// Copies the themes of the agent applications from the console into
// webapp/theme. There is one source: ui5-admin-cinque. Never edit a copy;
// edit the original and run `npm run sync`. `--check` fails on a difference
// (part of every build).
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = resolve(root, "../ui5-admin-cinque/webapp/theme"), to = resolve(root, "webapp/theme");
const files = (folder) => existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => resolve(e.parentPath, e.name).slice(folder.length + 1)).sort() : [];
const check = process.argv.includes("--check");
if (!existsSync(from)) { console.log("ui5-admin-cinque is not here: the themes are not compared"); process.exit(0); }
const wanted = files(from), here = files(to);
const stale = [...new Set([...wanted, ...here])].filter((f) => !wanted.includes(f) || !here.includes(f) || !readFileSync(resolve(from, f)).equals(readFileSync(resolve(to, f))));
if (check && stale.length) { console.error(`Differ from the console: ${stale.join(", ")}. Run: npm run sync`); process.exit(1); }
if (!check && stale.length) { rmSync(to, { recursive: true, force: true }); cpSync(from, to, { recursive: true }); }
console.log(`theme: ${wanted.length} files ${check ? "are the same as in" : "taken from"} the console`);
