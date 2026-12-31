// Forgiving search for the directory: every word must match, in any order;
// abbreviations, punctuation and small typos are tolerated; best matches rank first.
(function (root) {
  const CANON = { street: "st", road: "rd", drive: "dr", highway: "hwy", avenue: "ave", corner: "cnr", mount: "mt", saint: "st",
    chemists: "chemist", pharmacies: "pharmacy", centre: "center", centres: "center", centers: "center",
    hospitals: "hospital", clinic: "center", clinics: "center", is: "island", isl: "island", islands: "island" };
  const ALIASES = { twc: "terrywhite chemmart", tw: "terrywhite", cw: "chemist warehouse", cwh: "chemist warehouse", dds: "discount drug",
    ti: "thursday island", phcc: "primary health", phc: "primary health", mphs: "multi purpose", mps: "multi purpose", chc: "community health",
    accho: "aboriginal community controlled", atsi: "aboriginal", ed: "emergency", pd: "port douglas", hhs: "hhs" };
  const norm = s => String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const words = s => norm(s).split(" ").filter(Boolean).map(w => CANON[w] || w);
  function lev(a, b, max) {            // edit distance, giving up once it exceeds max
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  const SYN = { chemist: "pharmacy", pharmacy: "chemist" };   // close enough to match, but ranked below the exact word
  const WEIGHTS = [["name", 10], ["town", 7], ["kind", 3], ["address", 3], ["email", 4], ["phone", 4], ["homes", 6], ["other", 1]];

  function makeSearch(data) {
    const index = data.map(p => {
      const f = { name: p.name, town: [p.suburb, p.town, p.locality, p.postal_suburb, p.area].join(" "), kind: p.kind,
        address: [p.street, p.postcode, p.postal, p.postal_postcode, p.addr].join(" "), email: [p.email].concat((p.extra || []).map(e => e.email + " " + e.label)).join(" "),
        phone: p.phone, homes: (p.homes || []).concat(p.serves || []).join(" "), other: [p.hours].concat((p.details || []).map(d => d[1])).join(" ") };
      const fields = WEIGHTS.map(([k, w]) => ({ w, words: words(f[k]), joined: words(f[k]).join("") }));
      return { fields, digits: String(p.phone || "").replace(/\D/g, ""), email: [p.email].concat((p.extra || []).map(e => e.email)).join(" ").toLowerCase() };
    });
    const vocab = new Set(); index.forEach(e => e.fields.forEach(f => f.words.forEach(w => vocab.add(w))));

    function tokenScore(entry, t, fuzzy) {
      let best = 0;
      for (const f of entry.fields) {
        for (const w of f.words) {
          let s = 0;
          if (w === t) s = 2; else if (SYN[t] === w) s = 1.2; else if (w.startsWith(t)) s = 1.5; else if (t.length >= 3 && w.includes(t)) s = 1;
          else if (fuzzy && t.length >= 4 && lev(w, t, t.length >= 8 ? 2 : 1) <= (t.length >= 8 ? 2 : 1)) s = 0.6;
          if (s * f.w > best) best = s * f.w;
        }
        if (!best && t.length >= 4 && f.joined.includes(t)) best = Math.max(best, 0.8 * f.w);   // "livelife" typed as one word
      }
      if (!best && /^\d{4,}$/.test(t) && entry.digits.includes(t)) best = 4;                    // phone typed without spaces
      return best;
    }

    return function search(query) {
      const raw = String(query || "").trim();
      if (!raw) return null;
      if (raw.includes("@")) {                       // an email, or part of one
        const q = raw.toLowerCase().replace(/\s+/g, "");
        const hits = new Map(); index.forEach((e, i) => { if (e.email.includes(q)) hits.set(i, 10); });
        if (hits.size) return { hits, tokens: [q] };
      }
      const tokens = norm(raw).split(" ").filter(Boolean).flatMap(w => (ALIASES[w] || w).split(" ")).map(w => CANON[w] || w);
      const digitRun = raw.replace(/\D/g, "");
      const fuzzy = tokens.map(t => !vocab.has(t) && ![...vocab].some(w => w.startsWith(t) || (t.length >= 3 && w.includes(t))));
      const hits = new Map();
      index.forEach((e, i) => {
        if (digitRun.length >= 6 && /^[\d\s()+-]+$/.test(raw)) { if (e.digits.includes(digitRun)) hits.set(i, 10); return; }
        let total = 0;
        for (let k = 0; k < tokens.length; k++) { const s = tokenScore(e, tokens[k], fuzzy[k]); if (!s) return; total += s; }
        hits.set(i, total);
      });
      return { hits, tokens: norm(raw).split(" ").filter(Boolean) };
    };
  }
  root.makeSearch = makeSearch;
})(typeof window !== "undefined" ? window : globalThis);
