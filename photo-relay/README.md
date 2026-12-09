# Photo Relay

Send an image from any browser to your iPad's Photos library.

```
 Browser (web/)                 Cloudflare Worker (relay/)                 iPad app (ipad/)
 ─────────────                  ──────────────────────────                 ────────────────
 paste / drop / pick  ──POST /upload──▶  R2 bucket  ──WebSocket /ws "image"──▶  GET /pending
                                         Durable Object (Hub)                    GET /image/:id
                                         cron: purge > 24 h   ◀──DELETE /image/:id── save to Photos
                                         (optional) APNs silent push ─────────▶  wakes in background
```

| Folder   | What                                                                 |
|----------|----------------------------------------------------------------------|
| `relay/` | Cloudflare Worker (TypeScript), R2 storage, Durable Object for the WebSocket |
| `web/`   | Static upload page for Cloudflare Pages (no build step)              |
| `ipad/`  | SwiftUI app, iOS/iPadOS 17+                                          |

## API

Every endpoint except `GET /` needs `Authorization: Bearer <UPLOAD_TOKEN>`.

| Method & path        | Purpose |
|----------------------|---------|
| `POST /upload`       | Raw image body with `Content-Type: image/*` (optional `X-Filename`, URI-encoded), or `multipart/form-data` with a `file` field. Returns `201` with `{id, filename, contentType, size, uploadedAt}`. Max 50 MB by default (`MAX_UPLOAD_BYTES`). |
| `GET /pending`       | `{ "images": [ ...same objects, oldest first ] }` |
| `GET /image/:id`     | The image bytes |
| `DELETE /image/:id`  | Removes it (`204`, idempotent) |
| `GET /ws`            | WebSocket. Sends `{"type":"hello"}` on connect and `{"type":"image","image":{...}}` per upload. Send the text `ping` to get `pong`. Browsers may pass `?token=` instead of the header. |
| `POST /devices`      | `{ "token": "<apns hex>", "environment": "sandbox" \| "production" }` registers an APNs device (optional push) |
| `DELETE /devices/:token` | Unregisters it |

Images older than 24 hours are hidden from `/pending` and purged by a cron trigger every 15 minutes.

---

## 1. Generate the token

Any long random string works. Pick one:

```sh
openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
# or
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Keep it somewhere safe (a password manager). You'll enter it in three places: the Worker secret, the website and the iPad app. Anyone with it can upload to your iPad and read pending images, so don't commit it.

## 2. Deploy the relay (Cloudflare Worker)

Needs Node 18+ and a Cloudflare account (the Free plan is enough: R2, SQLite-backed Durable Objects and cron triggers are all included).

```sh
cd photo-relay/relay
npm install
npx wrangler login

# One-time: create the bucket named in wrangler.toml
npx wrangler r2 bucket create photo-relay-images

# Set the token (paste it at the prompt)
npx wrangler secret put UPLOAD_TOKEN

npx wrangler deploy
```

`deploy` prints your relay URL, e.g. `https://photo-relay.<your-subdomain>.workers.dev`. Check it:

```sh
curl https://photo-relay.<your-subdomain>.workers.dev/
# {"ok":true,"service":"photo-relay"}
curl -H "Authorization: Bearer $TOKEN" https://photo-relay.<your-subdomain>.workers.dev/pending
# {"images":[]}

# Full end-to-end check (uploads, WebSocket, download, delete):
node scripts/smoke.mjs https://photo-relay.<your-subdomain>.workers.dev "$TOKEN"
```

Optional hardening:

- **Lock CORS to your site.** Once the website is deployed, set `ALLOWED_ORIGIN` in `wrangler.toml` to its origin (comma-separate several), then `npx wrangler deploy` again.
- **Belt and braces expiry.** The cron job deletes after 24 h. R2 lifecycle rules work in whole days, but make a good backstop:
  `npx wrangler r2 bucket lifecycle add photo-relay-images expire-1d images/ --expire-days 1`
- **Rotate the token:** `npx wrangler secret put UPLOAD_TOKEN` again, then update the website and the app.

### Local development

```sh
cp .dev.vars.example .dev.vars    # UPLOAD_TOKEN=dev-token
npm run dev                       # http://localhost:8787, with local R2 + Durable Objects
node scripts/smoke.mjs http://localhost:8787 dev-token
npm run typecheck
```

Trigger the cleanup locally with `npx wrangler dev --test-scheduled` and then `curl "http://localhost:8787/__scheduled?cron=*/15+*+*+*+*"`.

## 3. Deploy the website (Cloudflare Pages)

The site is plain HTML/CSS/JS in `web/`, with no build step.

**From the CLI** (reuses the wrangler you installed above):

```sh
cd photo-relay/relay
npx wrangler pages deploy ../web --project-name photo-relay-web
```

**Or from the dashboard:** Workers & Pages → Create → Pages → connect this Git repo, then set
*Framework preset* `None`, *Build command* empty, *Build output directory* `photo-relay/web`.

Open the site, click **Settings**, enter the relay URL and token (saved in `localStorage` in that browser only), then **Test connection**. Now paste (⌘V / Ctrl+V), drop or click to pick images. Each one shows *Sending…*, then *✓ Sent* or *✗ Failed* with a **Retry** button.

To try it locally: `python3 -m http.server 8080 -d photo-relay/web` and open http://localhost:8080.

`web/_headers` sets a strict Content-Security-Policy on Pages. It allows the page to call any `https:` relay URL (plus `localhost` for development).

## 4. Run the iPad app (Xcode)

Needs a Mac with Xcode 15 or newer, and an iPad on iPadOS 17+. It also runs on iPhone, and in the Simulator, which has a Photos app.

```sh
brew install xcodegen
cd photo-relay/ipad
xcodegen            # writes PhotoRelay.xcodeproj from project.yml
open PhotoRelay.xcodeproj
```

In Xcode:

1. Select the **PhotoRelay** target → **Signing & Capabilities**. Choose your **Team** (a free Personal Team is fine) and change the **Bundle Identifier** from `com.example.photorelay` to something unique, e.g. `com.yourname.photorelay`. To avoid repeating this after each `xcodegen`, set `DEVELOPMENT_TEAM` and `PRODUCT_BUNDLE_IDENTIFIER` in `project.yml`.
2. Plug in the iPad (or pair it over Wi‑Fi). On first run, enable **Settings → Privacy & Security → Developer Mode** on the iPad, and trust your developer certificate under **Settings → General → VPN & Device Management**.
3. Pick the iPad as the run destination and press **⌘R**.
4. In the app, tap the gear, enter the relay URL and token, **Test connection**, then **Save**. Allow **Add Photos Only** when asked.

Apps signed with a free Personal Team expire after 7 days. Re-run from Xcode to renew.

**Without XcodeGen:** create a new iOS App project in Xcode (SwiftUI, Swift) named `PhotoRelay`, with iOS 17.0 as the minimum. Delete the generated `ContentView.swift` and `PhotoRelayApp.swift`, then drag in everything from `ipad/PhotoRelay/Sources`. Under the target's **Info** tab add:
- `Privacy - Photo Library Additions Usage Description` (`NSPhotoLibraryAddUsageDescription`)
- `Required background modes` → `App downloads content in response to push notifications` (only needed for push)

### How the app syncs

- **While open:** it keeps a WebSocket to `/ws`, with a ping every 25 s and reconnect with backoff up to 60 s. Each `image` message triggers a sync.
- **On launch and every return to the foreground:** it calls `GET /pending`.
- **A sync** downloads each pending image and saves it with PhotoKit (`PHAssetCreationRequest`, original bytes, *add-only* permission). Formats Photos rejects are re-encoded to JPEG. Only after a successful save does it call `DELETE /image/:id`. The IDs of saved images whose DELETE hasn't succeeded are persisted, so a network drop between save and delete never produces a duplicate photo.
- The token lives in the Keychain (readable after first unlock, so background syncs work while the iPad is locked). The server URL lives in UserDefaults.
- **When backgrounded:** the socket is closed, because iOS would suspend it anyway.

## 5. Optional: silent push (APNs)

> **Setup note.** This is off by default and the app works fully without it. Without push, images arrive instantly while the app is open, and otherwise the next time you open it. Push only adds background wake-ups, and it needs:
> - a **paid Apple Developer Program** membership (Personal Teams can't use push);
> - the Push Notifications entitlement on the app;
> - an APNs auth key (.p8) stored as Worker secrets.
>
> Silent (`content-available`) pushes are best-effort. iOS throttles them, may delay or coalesce them, and never delivers them to an app the user has force-quit from the app switcher. Low Power Mode also suppresses them.
>
> **Caveat about Workers and HTTP/2:** APNs only accepts HTTP/2. Cloudflare Workers' outbound `fetch()` has historically used HTTP/1.1 for subrequests. If that is still true on your account, every push fails, and `npx wrangler tail` will show `APNs push failed: …` lines. Uploads, the WebSocket and foreground sync are unaffected. In that case, send pushes from an HTTP/2-capable service instead, e.g. a small function the Worker calls, or a provider like Firebase Cloud Messaging.

Steps:

1. **App entitlement.** In `ipad/project.yml`, uncomment `CODE_SIGN_ENTITLEMENTS: PhotoRelay/PhotoRelay.entitlements` and re-run `xcodegen`. (Without XcodeGen: target → Signing & Capabilities → **+ Capability** → *Push Notifications* and *Background Modes → Remote notifications*.) `UIBackgroundModes: remote-notification` is already in `Info.plist`.
2. **APNs key.** At developer.apple.com → Certificates, Identifiers & Profiles → **Keys** → **+**, enable *Apple Push Notifications service (APNs)*, and download `AuthKey_XXXXXXXXXX.p8`. You can only download it once. Note the **Key ID** and your **Team ID** (top-right of the developer site, or Membership details).
3. **Worker secrets:**
   ```sh
   cd photo-relay/relay
   npx wrangler secret put APNS_KEY < ~/Downloads/AuthKey_XXXXXXXXXX.p8
   npx wrangler secret put APNS_KEY_ID      # e.g. ABC123DEFG
   npx wrangler secret put APNS_TEAM_ID     # e.g. 9XYZ8W7V6U
   npx wrangler secret put APNS_BUNDLE_ID   # the app's bundle identifier
   ```
   No redeploy is needed. Secrets apply immediately.
4. **In the app:** Settings → turn on **Silent push**. The app registers with APNs and sends its device token to `POST /devices`. Debug builds register as `sandbox` and release builds as `production`. If that guess is wrong, the relay retries the other APNs gateway once and remembers whichever works.
5. **Test:** send the app to the background (don't swipe it away), upload an image, and watch `npx wrangler tail`. The image should appear in Photos within a few seconds to minutes, as iOS allows.

The relay drops device tokens that Apple reports as `Unregistered`/`BadDeviceToken` in both environments.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Website: *Relay unreachable* | Check the URL (no trailing path). If you set `ALLOWED_ORIGIN`, it must include the site's exact origin. |
| *Bad token* / 401 | The token differs from the `UPLOAD_TOKEN` secret. Watch for stray spaces. |
| App shows *Offline: retrying* | URL or token wrong, or no network. **Test connection** in Settings shows the exact error. |
| App can't save | iOS Settings → Privacy & Security → Photos → Photo Relay → *Add Photos Only*. |
| HTTP 413 | The image exceeds `MAX_UPLOAD_BYTES` (50 MB). Workers' own request limit is 100 MB on Free/Pro plans. |
| Images vanish without reaching the iPad | They expire after 24 h. Open the app at least once a day, or set up push. |
