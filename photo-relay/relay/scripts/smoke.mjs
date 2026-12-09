// End-to-end check of a running relay.
// Usage: node scripts/smoke.mjs <base-url> <token>
//   e.g. node scripts/smoke.mjs http://localhost:8787 dev-token
import assert from "node:assert/strict";

const [base = "http://localhost:8787", token = "dev-token"] = process.argv.slice(2);
const auth = { Authorization: `Bearer ${token}` };
// 1x1 transparent PNG
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

const step = (name) => console.log(`• ${name}`);

step("rejects missing token");
assert.equal((await fetch(`${base}/pending`)).status, 401);
assert.equal((await fetch(`${base}/pending`, { headers: { Authorization: "Bearer wrong" } })).status, 401);

step("CORS preflight");
const pre = await fetch(`${base}/upload`, { method: "OPTIONS", headers: { Origin: "https://example.com", "Access-Control-Request-Method": "POST" } });
assert.equal(pre.status, 204);
assert.ok(pre.headers.get("access-control-allow-origin"));

step("rejects non-images");
assert.equal((await fetch(`${base}/upload`, { method: "POST", headers: { ...auth, "Content-Type": "text/plain" }, body: "hi" })).status, 415);

step("opens WebSocket");
const wsUrl = base.replace(/^http/, "ws") + `/ws?token=${encodeURIComponent(token)}`;
const ws = new WebSocket(wsUrl);
const messages = [];
const gotImage = new Promise((resolve) => ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  messages.push(m);
  if (m.type === "image") resolve(m);
}));
await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });

step("uploads raw body");
const up = await fetch(`${base}/upload`, { method: "POST", headers: { ...auth, "Content-Type": "image/png", "X-Filename": encodeURIComponent("pixel ✓.png") }, body: png });
assert.equal(up.status, 201, await up.clone().text());
const info = await up.json();
assert.equal(info.filename, "pixel ✓.png");

step("WebSocket receives notification");
const note = await Promise.race([gotImage, new Promise((_, rej) => setTimeout(() => rej(new Error("no ws message")), 5000))]);
assert.equal(note.image.id, info.id);

step("uploads multipart");
const fd = new FormData();
fd.append("file", new Blob([png], { type: "image/png" }), "form.png");
const up2 = await fetch(`${base}/upload`, { method: "POST", headers: auth, body: fd });
assert.equal(up2.status, 201);
const info2 = await up2.json();

step("lists pending");
const list = await (await fetch(`${base}/pending`, { headers: auth })).json();
const ids = list.images.map((i) => i.id);
assert.ok(ids.includes(info.id) && ids.includes(info2.id));

step("downloads image");
const dl = await fetch(`${base}/image/${info.id}`, { headers: auth });
assert.equal(dl.status, 200);
assert.equal(dl.headers.get("content-type"), "image/png");
assert.deepEqual(Buffer.from(await dl.arrayBuffer()), png);

step("rejects bad ids");
assert.equal((await fetch(`${base}/image/..%2fsecret`, { headers: auth })).status, 400);

step("deletes images");
for (const id of [info.id, info2.id]) assert.equal((await fetch(`${base}/image/${id}`, { method: "DELETE", headers: auth })).status, 204);
assert.equal((await fetch(`${base}/image/${info.id}`, { headers: auth })).status, 404);
const after = await (await fetch(`${base}/pending`, { headers: auth })).json();
assert.ok(!after.images.some((i) => i.id === info.id || i.id === info2.id));

step("registers a device token");
const dev = await fetch(`${base}/devices`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ token: "ab".repeat(32), environment: "sandbox" }) });
assert.equal(dev.status, 200);
assert.equal((await fetch(`${base}/devices/${"ab".repeat(32)}`, { method: "DELETE", headers: auth })).status, 204);

ws.close();
console.log("\nAll checks passed.");
