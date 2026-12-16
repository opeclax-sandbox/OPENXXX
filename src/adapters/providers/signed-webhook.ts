import { createHmac, timingSafeEqual } from "node:crypto";

export type AgeAssuranceEvent = {
  eventId: string;
  viewerId: string;
  status: "verified" | "expired" | "revoked" | "rejected";
  countryCode: string | null;
  proofReference: string | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  occurredAt: string;
};

export type EntitlementEvent = {
  eventId: string;
  viewerId: string;
  contentId: string;
  entitlementCode: string;
  status: "active" | "expired" | "revoked";
  externalReference: string | null;
  startsAt: string;
  endsAt: string | null;
  occurredAt: string;
};

function validDate(value: unknown, nullable = false): value is string | null {
  return (nullable && value === null) || (typeof value === "string" && Number.isFinite(Date.parse(value)));
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 512;
}

export function verifyProviderSignature(
  rawBody: string,
  eventId: string | null,
  timestamp: string | null,
  signature: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  if (!secret || !eventId || !timestamp || !signature || !/^\d{10}$/.test(timestamp)) return false;
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(nowSeconds - sentAt) > 300) return false;
  const supplied = signature.match(/^sha256=([a-f0-9]{64})$/i)?.[1];
  if (!supplied) return false;
  const expected = createHmac("sha256", secret).update(`${eventId}.${timestamp}.${rawBody}`, "utf8").digest();
  const actual = Buffer.from(supplied, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function normalizeAgeAssuranceEvent(value: unknown, headerEventId: string): AgeAssuranceEvent | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const statuses = ["verified", "expired", "revoked", "rejected"];
  if (v.eventId !== headerEventId || !nonEmpty(v.viewerId) || !statuses.includes(String(v.status))) return null;
  if (v.countryCode !== null && !(typeof v.countryCode === "string" && /^[A-Z]{2}$/.test(v.countryCode))) return null;
  if (!validDate(v.occurredAt) || !validDate(v.verifiedAt, true) || !validDate(v.expiresAt, true) || !validDate(v.revokedAt, true)) return null;
  if (v.status === "verified" && (!nonEmpty(v.proofReference) || !v.countryCode || !v.verifiedAt || !v.expiresAt || Date.parse(v.expiresAt) <= Date.parse(v.verifiedAt))) return null;
  return {
    eventId: headerEventId, viewerId: v.viewerId, status: v.status as AgeAssuranceEvent["status"],
    countryCode: v.countryCode as string | null, proofReference: typeof v.proofReference === "string" ? v.proofReference : null,
    verifiedAt: v.verifiedAt as string | null, expiresAt: v.expiresAt as string | null,
    revokedAt: v.revokedAt as string | null, occurredAt: v.occurredAt as string
  };
}

export function normalizeEntitlementEvent(value: unknown, headerEventId: string): EntitlementEvent | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const statuses = ["active", "expired", "revoked"];
  if (v.eventId !== headerEventId || !nonEmpty(v.viewerId) || !nonEmpty(v.contentId) ||
      !nonEmpty(v.entitlementCode) || !statuses.includes(String(v.status))) return null;
  if (!validDate(v.occurredAt) || !validDate(v.startsAt) || !validDate(v.endsAt, true)) return null;
  if (v.endsAt && Date.parse(v.endsAt as string) <= Date.parse(v.startsAt as string)) return null;
  return {
    eventId: headerEventId, viewerId: v.viewerId, contentId: v.contentId, entitlementCode: v.entitlementCode,
    status: v.status as EntitlementEvent["status"], externalReference: typeof v.externalReference === "string" ? v.externalReference : null,
    startsAt: v.startsAt as string, endsAt: v.endsAt as string | null, occurredAt: v.occurredAt as string
  };
}
