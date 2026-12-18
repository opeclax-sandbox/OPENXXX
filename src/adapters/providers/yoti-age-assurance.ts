import {
  constants,
  verify as cryptoVerify,
} from "node:crypto";
import type { AgeAssuranceEvent } from "./signed-webhook.js";

export interface YotiNotification {
  method: string;
  age?: number;
  session_key: string;
  reference_id: string;
  id: string;
  timestamp: number;
  evidence_id?: string;
  state: "FAIL" | "COMPLETE" | "ERROR" | "CANCELLED" | string;
  sequence_number: number;
  signature: string;
}

export interface YotiSessionContext {
  providerSessionId: string;
  referenceId: string;
  viewerId: string;
  countryCode: string;
  verificationType: "OVER";
  threshold: number;
  providerExpiresAt: string;
}

export function verifyYotiNotification(
  payload: unknown,
  publicKeyPem: string
): payload is YotiNotification {
  if (!payload || typeof payload !== "object" || !publicKeyPem.trim()) return false;
  const value = payload as Record<string, unknown>;
  if (typeof value.signature !== "string" || typeof value.sequence_number !== "number" ||
      !Number.isInteger(value.sequence_number) || value.sequence_number < 1) return false;
  if (typeof value.session_key !== "string" || typeof value.reference_id !== "string" ||
      typeof value.id !== "string" || typeof value.timestamp !== "number" ||
      !Number.isInteger(value.timestamp) || typeof value.state !== "string") return false;

  const { signature, sequence_number: _sequence, ...signedFields } = value;
  let signatureBytes: Buffer;
  try { signatureBytes = Buffer.from(signature, "base64"); } catch { return false; }
  if (signatureBytes.length < 128) return false;
  const canonical = JSON.stringify(signedFields).replace(/\s/g, "");
  try {
    return cryptoVerify(
      "sha256",
      Buffer.from(canonical, "utf8"),
      {
        key: publicKeyPem,
        padding: constants.RSA_PKCS1_PSS_PADDING,
        saltLength: constants.RSA_PSS_SALTLEN_AUTO
      },
      signatureBytes
    );
  } catch {
    return false;
  }
}

export function normalizeYotiNotification(
  notification: YotiNotification,
  session: YotiSessionContext,
  validityDays: number,
  now = new Date()
): AgeAssuranceEvent | null {
  if (notification.session_key !== session.providerSessionId ||
      notification.reference_id !== session.referenceId ||
      !/^[0-9a-f-]{36}$/i.test(session.viewerId) ||
      !/^[A-Z]{2}$/.test(session.countryCode) ||
      session.verificationType !== "OVER" || session.threshold !== 18 ||
      !Number.isFinite(Date.parse(session.providerExpiresAt)) || Date.parse(session.providerExpiresAt) <= now.getTime() ||
      !Number.isInteger(validityDays) || validityDays < 1 || validityDays > 365) return null;

  const occurredAt = new Date(notification.timestamp * 1000);
  if (!Number.isFinite(occurredAt.getTime()) || occurredAt.getTime() > now.getTime() + 300_000) return null;
  const verified = notification.state === "COMPLETE";
  const evidenceId = notification.evidence_id;
  if (verified && (typeof evidenceId !== "string" || !evidenceId.trim())) return null;
  const status: AgeAssuranceEvent["status"] = verified ? "verified" : "rejected";
  const verifiedAt = verified ? occurredAt.toISOString() : null;
  const expiresAt = verified
    ? new Date(occurredAt.getTime() + validityDays * 86_400_000).toISOString()
    : null;

  return {
    eventId: `yoti:${notification.id}:${notification.sequence_number}`,
    viewerId: session.viewerId,
    status,
    countryCode: session.countryCode,
    proofReference: verified ? evidenceId ?? null : null,
    verifiedAt,
    expiresAt,
    revokedAt: null,
    occurredAt: occurredAt.toISOString()
  };
}
