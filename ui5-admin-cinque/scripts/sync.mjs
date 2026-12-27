// Copies the pure rules and the HTTP client of ui5-admin into webapp/shared.
// There is one source for what the admin API takes: ui5-admin. Never edit a
// copy; edit the original and run `npm run sync`. `--check` fails on a
// difference (part of every build).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = resolve(root, "../ui5-admin/webapp"), to = resolve(root, "webapp/shared");
const files = [
	...["types", "AdminService", "connectorTypes", "costTypes", "dataCatalogTypes", "inaTypes", "modelProviderTypes", "workflowApprovalTypes"].map((n) => `service/${n}.ts`),
	...["builtins", "remoteUrl", "validators", "oauthConfig", "odataCatalog", "odataEntry", "inaEntry", "hanaEntry", "bitbucketEntry", "gitEntry",
		"reconcileEntry", "stepKinds", "workflowSteps", "workflowStepRules", "workflowApprovals", "invokeSettings", "modelPrices", "modelProviders",
		"costMonths", "importBundle", "dataCatalog", "dataCatalogLinks", "autoRefresh", "inaQueries", "odataDestinations"].map((n) => `model/${n}.ts`),
	"i18n/i18n.properties",
];
// The one difference: this app stands at /console and calls the admin API at its own address.
const PREFIX = ['PREFIX = "backend/"', 'PREFIX = "/admin/api/"'];
const check = process.argv.includes("--check");
if (check && !existsSync(from)) { console.log("ui5-admin is not here: the copies are not compared"); process.exit(0); }
const stale = [];
for (const file of files) {
	let text = readFileSync(resolve(from, file), "utf8");
	if (file === "service/AdminService.ts") {
		if (!text.includes(PREFIX[0])) throw new Error("AdminService.ts: the prefix is not where it was");
		text = text.replace(PREFIX[0], PREFIX[1]);
	}
	const target = resolve(to, file);
	if (existsSync(target) && readFileSync(target, "utf8") === text) continue;
	if (check) { stale.push(file); continue; }
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, text);
}
if (stale.length) { console.error(`Differ from ui5-admin: ${stale.join(", ")}. Run: npm run sync`); process.exit(1); }
console.log(`shared: ${files.length} files ${check ? "are the same as in" : "taken from"} ui5-admin`);
