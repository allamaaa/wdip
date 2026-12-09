import type { Hub } from "./hub";

export interface Env {
  BUCKET: R2Bucket;
  HUB: DurableObjectNamespace<Hub>;
  UPLOAD_TOKEN: string;
  ALLOWED_ORIGIN?: string;
  MAX_UPLOAD_BYTES?: string;
  // Optional APNs silent push (see README → "Optional: silent push").
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_BUNDLE_ID?: string;
}

export interface ImageInfo {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  uploadedAt: string;
}

export type ApnsEnvironment = "sandbox" | "production";
