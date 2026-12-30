// Shared edits made on the site, kept in the project's Vercel Blob store. Everything is encoded in blob pathnames,
// so one list() call reads it all:
//   ticks/<entry id>.<email|postal|gone|x + email hash>~<INITIALS>          a "confirmed by phone" tick or a "does not exist" report
//   extra/<entry id>/<base64url of [label, email, INITIALS]>  an additional email with a label such as "Webster pack"
//   order/<entry id>/<tokens joined by dots>~<INITIALS>     display order of an entry's emails ("p" = primary, else the email's short hash)
//   log/<timestamp>-<base64url of [INITIALS, action, entry id, detail]>   one line per change, so removals are tracked too
// Initials are typed by the visitor; they identify who made a change but are not a login.
import { put, del, list } from "@vercel/blob";
import { createHash, timingSafeEqual } from "node:crypto";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const enc = v => Buffer.from(JSON.stringify(v)).toString("base64url");
const dec = s => { try { const v = JSON.parse(Buffer.from(s, "base64url").toString()); return Array.isArray(v) ? v.map(String) : null; } catch { return null; } };
const ID = /^[a-z0-9-]{1,90}$/;
const EMAIL = /^[^\s@<>"',;]{1,64}@[a-z0-9.-]{1,120}\.[a-z]{2,24}$/i;
const BY = /^[A-Z]{2,4}$/;
// Optional shared team passcode, set as the TEAM_PASSCODE environment variable in Vercel (never in this repository).
// When it is set, every change must carry it; reading stays open to everyone.
const CODE = (process.env.TEAM_PASSCODE || "").trim();
const sha = v => createHash("sha256").update(String(v)).digest();
const passOk = v => !CODE || timingSafeEqual(sha(String(v ?? "").trim()), sha(CODE));
const MAX = 6000;
const hash = email => createHash("sha1").update(email).digest("hex").slice(0, 8);
const FIELD = /^(email|postal|gone|x[0-9a-f]{8})$/;

async function readAll() {
  const state = { ticks: {}, emails: {}, order: {}, orderPath: {}, log: [], urls: {}, tickPath: {}, count: 0 };
  let cursor;
  do {
    const page = await list({ cursor, limit: 1000 });
    for (const b of page.blobs) {
      state.count++;
      state.urls[b.pathname] = b.url;
      if (b.pathname.startsWith("ticks/")) {
        const [key, by] = b.pathname.slice(6).split("~");
        state.ticks[key] = { at: b.uploadedAt, by: by || "" }; state.tickPath[key] = b.pathname;
      } else if (b.pathname.startsWith("extra/")) {
        const [, id, key] = b.pathname.split("/");
        const v = key && dec(key);
        if (v && v.length >= 2) (state.emails[id] ||= []).push({ key, h: hash(v[1]), label: v[0], email: v[1], by: v[2] || "", at: b.uploadedAt });
      } else if (b.pathname.startsWith("order/")) {
        const [, id, rest] = b.pathname.split("/");
        if (rest) { state.order[id] = rest.split("~")[0].split("."); state.orderPath[id] = b.pathname; }
      } else if (b.pathname.startsWith("log/")) {
        const name = b.pathname.slice(4), dash = name.indexOf("-"), v = dec(name.slice(dash + 1));
        if (v && v.length >= 3) state.log.push({ at: new Date(Number(name.slice(0, dash)) || b.uploadedAt).toISOString(), by: v[0], action: v[1], id: v[2], detail: v[3] || "" });
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  for (const l of Object.values(state.emails)) l.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  state.log.sort((a, b) => b.at.localeCompare(a.at));
  return state;
}
const view = s => ({ locked: !!CODE, ticks: s.ticks, emails: s.emails, order: s.order, log: s.log.slice(0, 150) });
const save = path => put(path, "1", { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "text/plain" });
async function record(s, by, action, id, detail = "") {
  const now = Date.now();
  await save(`log/${now}-${enc([by, action, id, detail])}`);
  s.log.unshift({ at: new Date(now).toISOString(), by, action, id, detail });
}

export async function GET() {
  try { return json(view(await readAll())); }
  catch (e) { return json({ error: "Could not read saved edits" }, 500); }
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const { id, action = "tick" } = body || {};
  const by = String((body && body.by) || "").trim().toUpperCase();
  if (typeof id !== "string" || !ID.test(id)) return json({ error: "Bad request" }, 400);
  if (!BY.test(by)) return json({ error: "Enter your initials (2 to 4 letters) before making a change" }, 400);
  if (!passOk(body.pass)) { await new Promise(r => setTimeout(r, 600)); return json({ error: "Wrong team passcode", locked: true }, 401); }
  if (action === "check") return json({ ok: true, locked: !!CODE });
  try {
    const s = await readAll();
    if (s.count >= MAX) return json({ error: "Too many edits stored" }, 409);
    if (action === "tick") {
      const { field, confirmed } = body;
      if (typeof field !== "string" || !FIELD.test(field) || typeof confirmed !== "boolean") return json({ error: "Bad request" }, 400);
      const extra = field[0] === "x" ? (s.emails[id] || []).find(e => e.h === field.slice(1)) : null;
      if (field[0] === "x" && !extra) return json({ error: "That email is no longer listed" }, 409);
      const key = `${id}.${field}`, what = field === "gone" ? "not existing" : extra ? `email ${extra.email}` : field === "email" ? "email" : "postal address";
      if (confirmed && !s.ticks[key]) {
        await save(`ticks/${key}~${by}`); s.ticks[key] = { at: new Date().toISOString(), by };
        await record(s, by, field === "gone" ? "Reported as not existing" : `Confirmed ${what} by phone`, id);
      } else if (!confirmed && s.ticks[key]) {
        await del(s.urls[s.tickPath[key]]); delete s.ticks[key];
        await record(s, by, field === "gone" ? "Removed the not-existing report" : `Removed ${what} confirmation`, id);
      }
    } else if (action === "addEmail") {
      const email = String(body.email || "").trim().toLowerCase();
      const label = String(body.label || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);
      if (!EMAIL.test(email)) return json({ error: "That does not look like an email address" }, 400);
      if (!label) return json({ error: "Say what the email is for, such as Webster pack" }, 400);
      const mine = s.emails[id] || [];
      if (mine.some(e => e.email === email)) return json({ error: "That email is already listed here" }, 409);
      if (mine.length >= 8) return json({ error: "Too many emails on this entry" }, 409);
      const key = enc([label, email, by]);
      await save(`extra/${id}/${key}`);
      (s.emails[id] ||= []).push({ key, h: hash(email), label, email, by, at: new Date().toISOString() });
      await record(s, by, "Added email", id, `${label}: ${email}`);
    } else if (action === "removeEmail") {
      const path = `extra/${id}/${String(body.key || "")}`;
      if (s.urls[path]) {
        const old = (s.emails[id] || []).find(e => e.key === body.key);
        await del(s.urls[path]); s.emails[id] = (s.emails[id] || []).filter(e => e.key !== body.key);
        const tk = old && `${id}.x${old.h}`;
        if (tk && s.ticks[tk]) { await del(s.urls[s.tickPath[tk]]); delete s.ticks[tk]; }
        await record(s, by, "Removed email", id, old ? `${old.label}: ${old.email}` : "");
      }
    } else if (action === "order") {
      const order = body.order;
      if (!Array.isArray(order) || order.length < 2 || order.length > 9 || new Set(order).size !== order.length || !order.every(t => t === "p" || /^[0-9a-f]{8}$/.test(t)))
        return json({ error: "Bad request" }, 400);
      if (s.orderPath[id]) await del(s.urls[s.orderPath[id]]);
      await save(`order/${id}/${order.join(".")}~${by}`); s.order[id] = order;
      await record(s, by, "Reordered emails", id);
    } else return json({ error: "Bad request" }, 400);
    return json(view(s));
  } catch (e) { return json({ error: "Could not save" }, 500); }
}
