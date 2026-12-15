import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { PlaybackProtocol } from "../../domain/types.js";

export interface R2DeliveryConfig {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  ttlSeconds?: number;
}

export interface SignedDelivery {
  url: string;
  expiresAt: string;
  protocol: PlaybackProtocol;
}

export interface ObjectUrlSigner {
  signGet(bucket: string, key: string, ttlSeconds: number, contentType: string): Promise<string>;
}

function validateObjectKey(key: string): void {
  if (!key || key.length > 1024 || key.startsWith("/") || key.includes("\\") ||
      key.split("/").some((part) => !part || part === "." || part === "..") ||
      /[?#\s]/.test(key)) {
    throw new Error("MANAGED_OBJECT_KEY_INVALID");
  }
}

export class R2PresignedDeliveryAdapter {
  private readonly ttlSeconds: number;

  constructor(
    private readonly config: R2DeliveryConfig,
    private readonly signer: ObjectUrlSigner
  ) {
    if (!/^[a-f0-9]{32}$/i.test(config.accountId) || !config.bucket ||
        !config.accessKeyId || !config.secretAccessKey) {
      throw new Error("R2_DELIVERY_CONFIGURATION_INVALID");
    }
    this.ttlSeconds = config.ttlSeconds ?? 300;
    if (!Number.isInteger(this.ttlSeconds) || this.ttlSeconds < 30 || this.ttlSeconds > 900) {
      throw new Error("R2_DELIVERY_TTL_INVALID");
    }
  }

  async createPlaybackUrl(input: {
    objectKey: string;
    protocol: PlaybackProtocol;
    contentType: string;
  }): Promise<SignedDelivery> {
    validateObjectKey(input.objectKey);
    if (input.protocol !== "mp4" || input.contentType !== "video/mp4") {
      throw new Error("HLS_MANIFEST_REWRITE_REQUIRED");
    }
    const url = await this.signer.signGet(this.config.bucket, input.objectKey, this.ttlSeconds, input.contentType);
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== `${this.config.bucket}.${this.config.accountId}.r2.cloudflarestorage.com`) {
      throw new Error("R2_SIGNER_RETURNED_UNTRUSTED_URL");
    }
    return {
      url: parsed.toString(),
      expiresAt: new Date(Date.now() + this.ttlSeconds * 1000).toISOString(),
      protocol: input.protocol
    };
  }
}

export function createR2PresignedDeliveryAdapter(config: R2DeliveryConfig): R2PresignedDeliveryAdapter {
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
  });
  const signer: ObjectUrlSigner = {
    async signGet(bucket, key, ttlSeconds, contentType) {
      return getSignedUrl(client, new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentType: contentType,
        ResponseContentDisposition: "inline"
      }), { expiresIn: ttlSeconds });
    }
  };
  return new R2PresignedDeliveryAdapter(config, signer);
}
