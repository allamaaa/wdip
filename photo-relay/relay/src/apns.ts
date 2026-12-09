import type { ApnsEnvironment, Env } from "./types";

type ApnsEnv = Required<Pick<Env, "APNS_KEY" | "APNS_KEY_ID" | "APNS_TEAM_ID" | "APNS_BUNDLE_ID">>;

export function apnsConfigured(env: Env): env is Env & ApnsEnv {
  return Boolean(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_BUNDLE_ID);
}

export interface PushResult {
  ok: boolean;
  status: number;
  reason?: string;
  /** True when Apple says the token is dead and should be forgotten. */
  unregister: boolean;
}

const HOSTS: Record<ApnsEnvironment, string> = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
};

/** Sends background ("content-available") pushes using token-based (.p8) auth. */
export class ApnsClient {
  private key?: CryptoKey;
  private jwt?: { token: string; issuedAt: number };

  constructor(private env: ApnsEnv) {}

  async sendSilent(deviceToken: string, environment: ApnsEnvironment, extra: Record<string, unknown>): Promise<PushResult> {
    const res = await fetch(`${HOSTS[environment]}/3/device/${deviceToken}`, {
      method: "POST",
      headers: {
        authorization: `bearer ${await this.token()}`,
        "apns-topic": this.env.APNS_BUNDLE_ID,
        "apns-push-type": "background",
        "apns-priority": "5", // required for background pushes
        "apns-expiration": String(Math.floor(Date.now() / 1000) + 24 * 3600),
        "content-type": "application/json",
      },
      body: JSON.stringify({ aps: { "content-available": 1 }, ...extra }),
    });
    if (res.ok) return { ok: true, status: res.status, unregister: false };

    let reason = "";
    try {
      reason = ((await res.json()) as { reason?: string }).reason ?? "";
    } catch {
      /* no body */
    }
    if (reason === "ExpiredProviderToken" || reason === "InvalidProviderToken") this.jwt = undefined;
    const unregister = res.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered";
    return { ok: false, status: res.status, reason, unregister };
  }

  /** Provider JWT; Apple wants it refreshed between 20 and 60 minutes. */
  private async token(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (this.jwt && now - this.jwt.issuedAt < 45 * 60) return this.jwt.token;

    this.key ??= await crypto.subtle.importKey(
      "pkcs8",
      pemToDer(this.env.APNS_KEY),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const header = b64url(JSON.stringify({ alg: "ES256", kid: this.env.APNS_KEY_ID }));
    const claims = b64url(JSON.stringify({ iss: this.env.APNS_TEAM_ID, iat: now }));
    const signingInput = `${header}.${claims}`;
    // WebCrypto returns the raw r||s signature, which is exactly what JWS ES256 expects.
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.key, new TextEncoder().encode(signingInput));
    const token = `${signingInput}.${b64url(sig)}`;
    this.jwt = { token, issuedAt: now };
    return token;
  }
}

function pemToDer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function b64url(input: string | ArrayBuffer): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
