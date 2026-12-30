// Shared edits made on the site, kept in the project's Vercel Blob store. Everything is encoded in blob pathnames,
// so one list() call reads it all:
//   ticks/<entry id>.<email|postal|gone>            a "confirmed by phone" tick or a "does not exist" report
//   extra/<entry id>/<base64url of [label, email]>  an additional email with a label such as "Webster pack"
import { put, del, list } from "@vercel/blob";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const enc = v => Buffer.from(JSON.stringify(v)).toString("base64url");
const dec = s => { try { const v = JSON.parse(Buffer.from(s, "base64url").toString()); return Array.isArray(v) && v.length === 2 ? v : null; } catch { return null; } };
const ID = /^[a-z0-9-]{1,90}$/;
const EMAIL = /^[^\s@<>"',;]{1,64}@[a-z0-9.-]{1,120}\.[a-z]{2,24}$/i;

async function readAll() {
  const state = { ticks: {}, emails: {}, urls: {}, count: 0 };
  let cursor;
  do {
    const page = await list({ cursor, limit: 1000 });
    for (const b of page.blobs) {
      state.count++;
      state.urls[b.pathname] = b.url;
      if (b.pathname.startsWith("ticks/")) state.ticks[b.pathname.slice(6)] = b.uploadedAt;
      else if (b.pathname.startsWith("extra/")) {
        const [, id, key] = b.pathname.split("/");
        const v = key && dec(key);
        if (v) (state.emails[id] ||= []).push({ key, label: String(v[0]), email: String(v[1]), at: b.uploadedAt });
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  for (const l of Object.values(state.emails)) l.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return state;
}
const view = s => ({ ticks: s.ticks, emails: s.emails });
const save = path => put(path, "1", { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "text/plain" });

export async function GET() {
  try { return json(view(await readAll())); }
  catch (e) { return json({ error: "Could not read saved edits" }, 500); }
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const { id, action = "tick" } = body || {};
  if (typeof id !== "string" || !ID.test(id)) return json({ error: "Bad request" }, 400);
  try {
    const s = await readAll();
    if (action === "tick") {
      const { field, confirmed } = body;
      if (!["email", "postal", "gone"].includes(field) || typeof confirmed !== "boolean") return json({ error: "Bad request" }, 400);
      const key = `${id}.${field}`;
      if (confirmed && !s.ticks[key]) {
        if (s.count >= 2000) return json({ error: "Too many edits stored" }, 409);
        await save(`ticks/${key}`); s.ticks[key] = new Date().toISOString();
      } else if (!confirmed && s.ticks[key]) { await del(s.urls[`ticks/${key}`]); delete s.ticks[key]; }
    } else if (action === "addEmail") {
      const email = String(body.email || "").trim().toLowerCase();
      const label = String(body.label || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);
      if (!EMAIL.test(email)) return json({ error: "That does not look like an email address" }, 400);
      if (!label) return json({ error: "Say what the email is for, such as Webster pack" }, 400);
      const mine = s.emails[id] || [];
      if (mine.some(e => e.email === email)) return json({ error: "That email is already listed here" }, 409);
      if (mine.length >= 8 || s.count >= 2000) return json({ error: "Too many emails stored" }, 409);
      const key = enc([label, email]);
      await save(`extra/${id}/${key}`);
      (s.emails[id] ||= []).push({ key, label, email, at: new Date().toISOString() });
    } else if (action === "removeEmail") {
      const path = `extra/${id}/${String(body.key || "")}`;
      if (s.urls[path]) { await del(s.urls[path]); s.emails[id] = (s.emails[id] || []).filter(e => e.key !== body.key); }
    } else return json({ error: "Bad request" }, 400);
    return json(view(s));
  } catch (e) { return json({ error: "Could not save" }, 500); }
}
