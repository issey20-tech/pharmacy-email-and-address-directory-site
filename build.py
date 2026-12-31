"""Build index.html from template.html and data/pharmacies.json."""
import datetime
import json
import pathlib
import re

root = pathlib.Path(__file__).parent
data = json.loads((root / "data" / "pharmacies.json").read_text())
centres = root / "data" / "health_centres.json"
if centres.exists():
    data += json.loads(centres.read_text())
order = ["Cairns City and North", "Cairns South", "Tablelands and Gulf", "Douglas", "Cassowary Coast", "Cape York and Torres Strait"]
BEACHES = {"Smithfield", "Trinity Beach", "Kewarra Beach", "Clifton Beach", "Palm Cove", "Yorkeys Knob"}
MERGE = {"Bentley Park": "Edmonton", "Jumbun via Tully": "Tully", "Mossman Gorge": "Mossman", "Lotus Glen": "Mareeba",
         "Nanum": "Weipa", "Trunding": "Weipa", "Injinoo": "Bamaga and Northern Peninsula", "Seisia": "Bamaga and Northern Peninsula",
         "Bamaga": "Bamaga and Northern Peninsula", "Kowanyama / Pormpuraaw": "Kowanyama", "Diwan": "Daintree"}


def town(p):
    """The town heading an entry is listed under, e.g. every Cairns suburb goes under Cairns."""
    s = p["suburb"]
    if s in BEACHES:
        return "Cairns Northern Beaches"
    if p.get("postcode") in ("4870", "4868") or s == "Cairns":
        return "Cairns"
    if s in MERGE:
        return MERGE[s]
    if p.get("postcode") == "4875" and s != "Thursday Island":
        return "Torres Strait Outer Islands"
    return s


for p in data:
    p["town"] = town(p)
data.sort(key=lambda p: (order.index(p["area"]) if p["town"] != "Cairns" else -1, p["town"] != "Cairns Northern Beaches" and p["area"] == order[0], p["town"], p["kind"] not in ("Community Pharmacy", "Hospital Pharmacy"), p["suburb"], p["name"]))
keep = ["name", "kind", "area", "street", "suburb", "postcode", "postal", "postal_suburb", "postal_postcode", "phone", "email", "hours", "website", "ym", "ym_email", "details", "addr", "locality", "town"]
coords = json.loads((root / "data" / "coords.json").read_text())
seen = {}
rows = []
for p in data:
    r = {k: p.get(k) for k in keep if p.get(k) or (k == "ym_email" and p.get(k) is False)}
    r["id"] = re.sub(r"[^a-z0-9]+", "-", p["name"].lower()).strip("-")
    c = coords.get(p["name"])
    if c:
        n = seen[(c["lat"], c["lng"])] = seen.get((c["lat"], c["lng"]), -1) + 1
        r["lat"], r["lng"] = c["lat"] + 0.00025 * n, c["lng"] + 0.00025 * n  # fan out pins that share a spot
    rows.append(r)
# Look-up tabs: nursing homes (RACFs) and remote communities, each grouped under the pharmacy that supplies them.
# Every group is linked to its directory entry so the two can point at each other.
by_name = {r["name"]: r for r in rows}
def lookup(file, key):
    groups = json.loads((root / "data" / file).read_text())
    for g in groups:
        if "homes" in g: g["items"] = g.pop("homes")
        if "email" in g: g["emails"] = [g.pop("email")]
        m = by_name.get(g.pop("match", None))
        if m:
            g["pid"] = m["id"]
            m[key] = [h["name"] for h in g["items"]]
            m[key + "_q"] = g["emails"][0]
        else:
            print("no directory match for", g["pharmacy"])
    return groups
racf = lookup("nursing_homes.json", "homes")
comm = lookup("communities.json", "serves")
html = (root / "template.html").read_text()
html = html.replace("/*DATA*/[]", json.dumps(rows, ensure_ascii=False).replace("</", "<\\/"))
html = html.replace("/*RACF*/[]", json.dumps(racf, ensure_ascii=False).replace("</", "<\\/"))
html = html.replace("/*COMM*/[]", json.dumps(comm, ensure_ascii=False).replace("</", "<\\/"))
html = html.replace("__DATE__", datetime.date.today().strftime("%B %Y"))
(root / "index.html").write_text(html)
print(sum(len(g["items"]) for g in racf), "nursing homes,", len(racf), "supplying pharmacies;", sum(len(g["items"]) for g in comm), "communities,", len(comm), "pharmacies")
print(len(rows), "entries,", sum(1 for r in rows if r.get("email")), "with email")
