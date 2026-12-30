// Shared "confirmed by phone" ticks and "does not exist" reports. One small blob each: ticks/<entry id>.<email|postal|gone>
import { put, del, list } from "@vercel/blob";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function readAll() {
  const ticks = {};
  let cursor;
  do {
    const page = await list({ prefix: "ticks/", cursor, limit: 1000 });
    for (const b of page.blobs) ticks[b.pathname.slice(6)] = { at: b.uploadedAt, url: b.url };
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return ticks;
}

const publicView = ticks => Object.fromEntries(Object.entries(ticks).map(([k, v]) => [k, v.at]));

export async function GET() {
  try { return json(publicView(await readAll())); }
  catch (e) { return json({ error: "Could not read confirmations" }, 500); }
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const { id, field, confirmed } = body || {};
  if (typeof id !== "string" || !/^[a-z0-9-]{1,90}$/.test(id) || !["email", "postal", "gone"].includes(field) || typeof confirmed !== "boolean")
    return json({ error: "Bad request" }, 400);
  const key = `${id}.${field}`;
  try {
    const ticks = await readAll();
    if (confirmed && !ticks[key]) {
      if (Object.keys(ticks).length >= 600) return json({ error: "Too many confirmations stored" }, 409);
      await put(`ticks/${key}`, "1", { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "text/plain" });
      ticks[key] = { at: new Date().toISOString() };
    } else if (!confirmed && ticks[key]) {
      await del(ticks[key].url);
      delete ticks[key];
    }
    return json(publicView(ticks));
  } catch (e) { return json({ error: "Could not save the confirmation" }, 500); }
}
