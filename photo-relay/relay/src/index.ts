import { Hub } from "./hub";
import type { Env, ImageInfo } from "./types";

export { Hub };

const PREFIX = "images/";
const TTL_MS = 24 * 60 * 60 * 1000;
const ID_RE = /^[0-9a-z]{6,12}-[0-9a-f]{16}$/;
const DEVICE_TOKEN_RE = /^[0-9a-fA-F]{32,200}$/;

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = corsHeaders(req, env);
    try {
      const res = await route(req, env, ctx);
      // WebSocket upgrade responses must be returned untouched.
      if (res.status === 101) return res;
      return withHeaders(res, cors);
    } catch (err) {
      console.error("unhandled error", err);
      return withHeaders(json({ error: "internal error" }, 500), cors);
    }
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(purgeExpired(env).then((n) => console.log(`purged ${n} expired image(s)`)));
  },
} satisfies ExportedHandler<Env>;

async function route(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method.toUpperCase();

  if (method === "OPTIONS") return new Response(null, { status: 204 });
  if (path === "/" && method === "GET") return json({ ok: true, service: "photo-relay" });

  if (!env.UPLOAD_TOKEN) return json({ error: "server has no UPLOAD_TOKEN configured" }, 500);

  // Browsers can't set headers on a WebSocket handshake, so /ws also accepts ?token=.
  const allowQueryToken = path === "/ws";
  if (!(await isAuthorized(req, url, env.UPLOAD_TOKEN, allowQueryToken))) {
    return json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
  }

  if (path === "/upload" && method === "POST") return upload(req, env, ctx);
  if (path === "/pending" && method === "GET") return pending(env);

  const imageMatch = path.match(/^\/image\/([^/]+)$/);
  if (imageMatch) {
    const id = imageMatch[1];
    if (!ID_RE.test(id)) return json({ error: "bad id" }, 400);
    if (method === "GET" || method === "HEAD") return download(env, id, method === "HEAD");
    if (method === "DELETE") return remove(env, id);
  }

  if (path === "/ws") {
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "expected a WebSocket upgrade" }, 426);
    }
    return hub(env).fetch(req);
  }

  if (path === "/devices" && method === "POST") return registerDevice(req, env);
  const deviceMatch = path.match(/^\/devices\/([^/]+)$/);
  if (deviceMatch && method === "DELETE") {
    await hub(env).unregisterDevice(deviceMatch[1]);
    return new Response(null, { status: 204 });
  }

  return json({ error: "not found" }, 404);
}

// ---------------------------------------------------------------- handlers

async function upload(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const maxBytes = Number(env.MAX_UPLOAD_BYTES) || 50 * 1024 * 1024;
  const declared = Number(req.headers.get("Content-Length") ?? "0");
  if (declared > maxBytes) return json({ error: `image larger than ${maxBytes} bytes` }, 413);

  const contentType = (req.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
  let data: ArrayBuffer;
  let type: string;
  let filename: string;

  if (contentType === "multipart/form-data") {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") return json({ error: "form field 'file' missing" }, 400);
    data = await file.arrayBuffer();
    type = (file.type || "").toLowerCase();
    filename = file.name;
  } else {
    data = await req.arrayBuffer();
    type = contentType;
    filename = decodeHeader(req.headers.get("X-Filename"));
  }

  if (!type.startsWith("image/")) return json({ error: `not an image (${type || "no content type"})` }, 415);
  if (data.byteLength === 0) return json({ error: "empty body" }, 400);
  if (data.byteLength > maxBytes) return json({ error: `image larger than ${maxBytes} bytes` }, 413);

  const id = newId();
  const uploadedAt = new Date().toISOString();
  filename = sanitizeFilename(filename) || `image-${id}.${extensionFor(type)}`;

  const obj = await env.BUCKET.put(PREFIX + id, data, {
    httpMetadata: { contentType: type },
    customMetadata: { filename, uploadedAt },
  });

  const info: ImageInfo = { id, filename, contentType: type, size: obj.size, uploadedAt };
  // Tell the iPad (WebSocket + optional APNs) without delaying the response.
  ctx.waitUntil(hub(env).notify(info).catch((e) => console.error("notify failed", e)));
  return json(info, 201);
}

async function pending(env: Env): Promise<Response> {
  const cutoff = Date.now() - TTL_MS;
  const images: ImageInfo[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.BUCKET.list({
      prefix: PREFIX,
      cursor,
      include: ["httpMetadata", "customMetadata"],
    });
    for (const obj of page.objects) {
      if (obj.uploaded.getTime() < cutoff) continue; // expired, awaiting the purge
      images.push(toInfo(obj));
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  images.sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
  return json({ images });
}

async function download(env: Env, id: string, headOnly: boolean): Promise<Response> {
  const obj = headOnly ? await env.BUCKET.head(PREFIX + id) : await env.BUCKET.get(PREFIX + id);
  if (!obj) return json({ error: "not found" }, 404);
  const info = toInfo(obj);
  const headers = new Headers({
    "Content-Type": info.contentType,
    "Content-Length": String(obj.size),
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(info.filename)}`,
    "Cache-Control": "no-store",
    ETag: obj.httpEtag,
    "X-Image-Id": id,
    "X-Uploaded-At": info.uploadedAt,
  });
  const body = headOnly ? null : (obj as R2ObjectBody).body;
  return new Response(body, { headers });
}

async function remove(env: Env, id: string): Promise<Response> {
  // R2 delete is idempotent; a second DELETE from a retrying client is fine.
  await env.BUCKET.delete(PREFIX + id);
  return new Response(null, { status: 204 });
}

async function registerDevice(req: Request, env: Env): Promise<Response> {
  let body: { token?: unknown; environment?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "expected JSON" }, 400);
  }
  const token = typeof body.token === "string" ? body.token : "";
  if (!DEVICE_TOKEN_RE.test(token)) return json({ error: "bad device token" }, 400);
  const environment = body.environment === "production" ? "production" : "sandbox";
  await hub(env).registerDevice(token.toLowerCase(), environment);
  return json({ ok: true, pushConfigured: Boolean(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_BUNDLE_ID) });
}

// ---------------------------------------------------------------- cleanup

export async function purgeExpired(env: Env, now = Date.now()): Promise<number> {
  const cutoff = now - TTL_MS;
  let cursor: string | undefined;
  let purged = 0;
  do {
    const page = await env.BUCKET.list({ prefix: PREFIX, cursor });
    const expired = page.objects.filter((o) => o.uploaded.getTime() < cutoff).map((o) => o.key);
    if (expired.length) {
      await env.BUCKET.delete(expired); // up to 1000 keys per call; list pages are ≤1000
      purged += expired.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return purged;
}

// ---------------------------------------------------------------- helpers

function hub(env: Env) {
  return env.HUB.get(env.HUB.idFromName("default"));
}

async function isAuthorized(req: Request, url: URL, expected: string, allowQuery: boolean): Promise<boolean> {
  let supplied = "";
  const header = req.headers.get("Authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) supplied = header.slice(7).trim();
  else if (allowQuery) supplied = url.searchParams.get("token") ?? "";
  if (!supplied) return false;
  // Hash both sides so the comparison is constant-time regardless of length.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(supplied)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function toInfo(obj: R2Object): ImageInfo {
  const id = obj.key.slice(PREFIX.length);
  return {
    id,
    filename: obj.customMetadata?.filename || id,
    contentType: obj.httpMetadata?.contentType || "application/octet-stream",
    size: obj.size,
    uploadedAt: obj.customMetadata?.uploadedAt || obj.uploaded.toISOString(),
  };
}

/** Time-ordered id: base36 milliseconds + 64 random bits. */
function newId(): string {
  const rand = new Uint8Array(8);
  crypto.getRandomValues(rand);
  const hex = [...rand].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${Date.now().toString(36).padStart(9, "0")}-${hex}`;
}

function decodeHeader(v: string | null): string {
  if (!v) return "";
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[\u0000-\u001f\u007f/\\]/g, "_")
    .trim()
    .slice(0, 200);
}

function extensionFor(type: string): string {
  const map: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
    "image/avif": "avif",
    "image/tiff": "tiff",
    "image/bmp": "bmp",
  };
  return map[type] ?? "img";
}

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGIN ?? "*").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("Origin");
  let allow = "";
  if (allowed.includes("*")) allow = "*";
  else if (origin && allowed.includes(origin)) allow = origin;
  if (!allow) return {};
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Filename",
    "Access-Control-Expose-Headers": "X-Image-Id, X-Uploaded-At",
    "Access-Control-Max-Age": "86400",
    ...(allow === "*" ? {} : { Vary: "Origin" }),
  };
}

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  return out;
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}
