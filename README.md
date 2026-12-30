# Cairns and Hinterland Pharmacy and Health Centre Directory

A one-page public directory of pharmacies in the Cairns and Hinterland Hospital and Health Service area (Far North Queensland): email, street address, postal address and phone.

- `data/pharmacies.json`, `data/health_centres.json` — the records, with the source URL for each listing and email
- `template.html` — the page
- `build.py` — writes `index.html` from the two (`python3 build.py`)
- `index.html` — the built site (deployed as a static page)

Details were compiled from search results of public directories and pharmacy websites in December 2026 and were not confirmed with each pharmacy.

The map uses Leaflet (bundled in `vendor/`) with OpenStreetMap tiles. `geocode.py` looks up coordinates with OpenStreetMap Nominatim and writes `data/coords.json`; rerun it after adding pharmacies.

"Confirmed by phone" ticks are shared between visitors. `api/confirmations.js` is a Vercel Function that stores them in the project's Vercel Blob store (one small blob per tick).
