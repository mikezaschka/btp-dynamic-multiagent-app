"""Registers the examples in a running application, over its own admin API: python3 load.py http://127.0.0.1:7942

The OData services come from the mock's $metadata and the queries from its description, so the load
also proves that both can be read. What exists already under the same name is replaced.
"""
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent / "examples"
BASE = sys.argv[1].rstrip("/")


def call(method, path, body=None):
    request = urllib.request.Request(
        BASE + "/admin/api/" + path, method=method, data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest"})
    try:
        with urllib.request.urlopen(request, timeout=120) as answer:
            text = answer.read()
            return json.loads(text) if text else None
    except urllib.error.HTTPError as e:
        raise SystemExit(f"FAIL {method} {path}: {e.code} {e.read().decode()[:600]}") from None


def definition(spec):
    preview = call("POST", "odata/metadata", {k: spec[k] for k in ("destination", "service_path", "odata_version")} | {"user_context": False})
    sets = []
    for found in preview["entity_sets"]:
        want = spec["sets"].get(found["name"])
        if not want:
            continue
        fields = [{
            "name": f["name"], "type": f["type"], "label": f.get("label") or "", "personal_data": f["name"] in want.get("personal", []),
            "selectable": f["name"] not in want.get("personal", []), "filterable": f["name"] not in want.get("personal", []), "writable": f["name"] in want.get("write", []),
        } for f in found["fields"]]
        sets.append({"name": found["name"], "title": want["title"], "description": want.get("description", ""), "entity_type": found["entity_type"], "keys": found["keys"],
                     "operations": want["operations"], "fields": fields, "navigations": [n for n in found["navigations"] if n["target"] in spec["sets"]]})
    operations = []
    for found in preview["operations"]:
        want = spec["operations"].get(found["name"])
        if not want:
            continue
        returns = found["suggested"]["returns"] or {}
        operations.append({k: found[k] for k in ("name", "qualified_name", "kind", "http_method", "bound_to", "parameters")} | {
            "title": want["title"], "description": want["description"], "enabled": True, "changes_data": not want.get("reads"),
            "returns": {"entity_set": returns["entity_set"], "collection": returns["collection"]} if returns.get("entity_set") in spec["sets"] else None})
    missing = (set(spec["sets"]) - {s["name"] for s in sets}) | (set(spec["operations"]) - {o["name"] for o in operations})
    if missing:
        raise SystemExit(f"FAIL {spec['name']}: the mock does not offer {', '.join(sorted(missing))}")
    return {"entity_sets": sets, "operations": operations}, preview["fetched_at"]


def main():
    sources = json.loads((HERE / "sources.json").read_text(encoding="utf-8"))
    services = {}
    for spec in sources["odata_services"]:
        parts, read = definition(spec)
        services[spec["name"]] = {k: spec[k] for k in ("name", "title", "purpose", "not_for", "destination", "odata_version", "service_path")} | {
            "kind": "odata", "user_context": False, "enabled": True, "definition": parts, "metadata_fetched_at": read}
    for spec in sources["broken_services"]:
        services[spec["name"]] = services[spec["like"]] | {k: spec[k] for k in ("name", "title", "destination", "purpose")} | {"not_for": ""}
    queries = [q | {"user_context": False, "enabled": True, "package": ""} for q in sources["ina_queries"]]
    bundle = json.loads((HERE / "bundle.json").read_text(encoding="utf-8"))
    call("POST", "import", bundle | {"odata_services": list(services.values()), "ina_queries": queries, "replace": "--replace" in sys.argv})
    for query in queries:
        call("POST", f"ina/queries/{query['name']}/describe")
    # An import never carries who a workflow runs as. Locally that is the one user there is.
    names = {w["name"] for w in bundle["workflows"]}
    for row in call("GET", "workflows"):
        if row["name"] in names:
            whole = call("GET", f"workflows/{row['id']}")
            call("PUT", f"workflows/{row['id']}", whole | {"run_as_principal": "local-dev"})
    print(f"Loaded {len(services)} OData services, {len(queries)} queries, {len(bundle['agents'])} agents, {len(bundle['workflows'])} workflows")


main()
