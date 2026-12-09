import { DurableObject } from "cloudflare:workers";
import { ApnsClient, apnsConfigured } from "./apns";
import type { ApnsEnvironment, Env, ImageInfo } from "./types";

interface DeviceRecord {
  environment: ApnsEnvironment;
  registeredAt: string;
}

/**
 * A single Durable Object instance ("default") that:
 *  - holds the iPad's WebSocket connection(s) using the hibernation API, so an
 *    idle connection costs nothing while the object sleeps;
 *  - stores APNs device tokens and sends silent pushes when configured.
 */
export class Hub extends DurableObject<Env> {
  private apns?: ApnsClient;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer application-level keep-alives without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(_req: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "hello", connected: this.ctx.getWebSockets().length }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer): Promise<void> {
    // Clients don't need to send anything; "ping" is handled by the auto-response.
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, "error");
    } catch {
      /* already closed */
    }
  }

  /** Called by the Worker after an upload lands in R2. */
  async notify(info: ImageInfo): Promise<{ sockets: number; pushes: number }> {
    const message = JSON.stringify({ type: "image", image: info });
    let sockets = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message);
        sockets++;
      } catch {
        /* socket went away; the runtime will clean it up */
      }
    }
    const pushes = await this.push(info);
    return { sockets, pushes };
  }

  async registerDevice(token: string, environment: ApnsEnvironment): Promise<void> {
    const record: DeviceRecord = { environment, registeredAt: new Date().toISOString() };
    await this.ctx.storage.put(`device:${token}`, record);
  }

  async unregisterDevice(token: string): Promise<void> {
    await this.ctx.storage.delete(`device:${token.toLowerCase()}`);
  }

  private async push(info: ImageInfo): Promise<number> {
    if (!apnsConfigured(this.env)) return 0;
    const devices = await this.ctx.storage.list<DeviceRecord>({ prefix: "device:" });
    if (devices.size === 0) return 0;
    this.apns ??= new ApnsClient(this.env);

    let sent = 0;
    for (const [key, record] of devices) {
      const token = key.slice("device:".length);
      let result = await this.apns.sendSilent(token, record.environment, { imageId: info.id });
      if (!result.ok && result.reason === "BadDeviceToken") {
        // Debug builds get sandbox tokens, TestFlight/App Store builds production
        // ones; the app's guess can be wrong, so try the other gateway once.
        const other: ApnsEnvironment = record.environment === "sandbox" ? "production" : "sandbox";
        const retry = await this.apns.sendSilent(token, other, { imageId: info.id });
        if (retry.ok) await this.ctx.storage.put(key, { ...record, environment: other });
        result = retry;
      }
      if (result.ok) sent++;
      else if (result.unregister) {
        console.log(`APNs rejected ${token.slice(0, 8)}… (${result.reason}); removing it`);
        await this.ctx.storage.delete(key);
      } else {
        console.warn(`APNs push failed: ${result.status} ${result.reason}`);
      }
    }
    return sent;
  }
}
