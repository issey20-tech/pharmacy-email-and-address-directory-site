"""Build index.html from template.html and data/pharmacies.json."""
import datetime
import json
import pathlib

root = pathlib.Path(__file__).parent
data = json.loads((root / "data" / "pharmacies.json").read_text())
order = ["Cairns city and north", "Cairns south", "Tablelands and Gulf", "Douglas", "Cassowary Coast", "Hospital pharmacies"]
data.sort(key=lambda p: (order.index(p["area"]), p["suburb"], p["name"]))
keep = ["name", "area", "street", "suburb", "postcode", "postal", "postal_suburb", "postal_postcode", "phone", "email", "website"]
rows = [{k: p.get(k) for k in keep if p.get(k)} for p in data]
html = (root / "template.html").read_text()
html = html.replace("/*DATA*/[]", json.dumps(rows, ensure_ascii=False).replace("</", "<\\/"))
html = html.replace("__DATE__", datetime.date.today().strftime("%B %Y"))
(root / "index.html").write_text(html)
print(len(rows), "pharmacies,", sum(1 for r in rows if r.get("email")), "with email")
