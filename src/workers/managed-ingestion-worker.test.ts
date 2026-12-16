import test from "node:test";
import assert from "node:assert/strict";
import { ManagedIngestionWorker } from "./managed-ingestion-worker.js";
import type { Source } from "../domain/types.js";

const source: Source = {
  id: "sample-source", providerId: "sample", canonicalVideoId: "sample-video",
  url: "https://media.example.test/sample.mp4", protocol: "mp4", enabled: true, priority: 1,
  rights: {
    canStream: true, canDownload: false, canStore: false, reviewedAt: new Date().toISOString(),
    territoryAllowlist: [], status: "approved", evidenceUrl: "https://rights.example.test/evidence",
    rightsHolder: "Test Holder", licenseReference: "TEST-ONLY", expiresAt: null,
    performerAgeVerified: true, performerConsentVerified: true
  }
};

test("does not invoke media pipeline when download/storage rights are absent", async () => {
  let invoked = false;
  const worker = new ManagedIngestionWorker({ async execute() { invoked = true; return { assetId: "asset", checksum: "a".repeat(64) }; } });
  const result = await worker.process({ id: "job-1", source });
  assert.deepEqual(result, { status: "blocked", reason: "DOWNLOAD_RIGHT_NOT_GRANTED" });
  assert.equal(invoked, false);
});
