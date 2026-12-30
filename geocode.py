"""Look up coordinates for each pharmacy with OpenStreetMap Nominatim; writes data/coords.json."""
import json, pathlib, re, time, urllib.parse, urllib.request

root = pathlib.Path(__file__).parent
data = json.loads((root / "data" / "pharmacies.json").read_text())
centres = root / "data" / "health_centres.json"
if centres.exists():
    data += json.loads(centres.read_text())
out_path = root / "data" / "coords.json"
coords = json.loads(out_path.read_text()) if out_path.exists() else {}

def lookup(q):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q, "format": "jsonv2", "limit": 1, "countrycodes": "au", "viewbox": "141,-9,147,-19.5", "bounded": 1})
    req = urllib.request.Request(url, headers={"User-Agent": "pharmacy-directory-build/1.0"})
    time.sleep(1.1)
    r = json.load(urllib.request.urlopen(req, timeout=30))
    return (round(float(r[0]["lat"]), 5), round(float(r[0]["lon"]), 5)) if r else None

for p in data:
    if p["name"] in coords:
        continue
    street = re.sub(r"\s*\(.*?\)", "", p["street"])
    parts = [s.strip() for s in street.split(",")]
    numbered = [s for s in parts if re.match(r"\d+[A-Za-z]?(\s*-\s*\d+)?\s+[A-Za-z]", s)]
    tail = f"{p['suburb']} QLD {p['postcode']}, Australia"
    tries = [(f"{s}, {tail}", "address") for s in numbered[-1:]]
    if numbered:  # a range such as 2-4 Silo Road: retry with the first number
        tries.append((re.sub(r"^(\d+)[A-Za-z]?\s*-\s*\d+", r"\1", numbered[-1]) + ", " + tail, "address"))
    if parts[-1]:
        tries.append((f"{parts[-1]}, {tail}", "street"))
    tries.append((tail, "suburb"))
    for loc in re.findall(r"[A-Za-z][A-Za-z ]+", p.get("locality", "")):  # e.g. "Masig Island (Yorke Island)"
        tries.append((f"{loc.strip()}, Queensland, Australia", "suburb"))
    for q, precision in tries:
        hit = lookup(q)
        if hit:
            coords[p["name"]] = {"lat": hit[0], "lng": hit[1], "precision": precision}
            break
    print(p["name"], coords.get(p["name"]))
    out_path.write_text(json.dumps(coords, indent=1, ensure_ascii=False))
