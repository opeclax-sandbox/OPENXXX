import type { Rights, Source } from "../domain/types.js";

export interface IngestionJob {
  id: string;
  source: Source;
}

export interface ManagedMediaPipeline {
  execute(job: IngestionJob): Promise<{ assetId: string; checksum: string }>;
}

export type IngestionResult =
  | { status: "blocked"; reason: string }
  | { status: "completed"; assetId: string; checksum: string };

export class ManagedIngestionWorker {
  constructor(private readonly pipeline: ManagedMediaPipeline) {}

  async process(job: IngestionJob): Promise<IngestionResult> {
    const { rights } = job.source;
    const gate = this.validateRights(rights);
    if (gate) return { status: "blocked", reason: gate };
    const asset = await this.pipeline.execute(job);
    if (!asset.assetId || !/^[a-f0-9]{64}$/i.test(asset.checksum)) {
      throw new Error("Media pipeline returned invalid asset metadata");
    }
    return { status: "completed", assetId: asset.assetId, checksum: asset.checksum };
  }

  private validateRights(rights: Rights): string | null {
    if (rights.status !== "approved") return "RIGHTS_NOT_APPROVED";
    if (!rights.canDownload) return "DOWNLOAD_RIGHT_NOT_GRANTED";
    if (!rights.canStore) return "STORAGE_RIGHT_NOT_GRANTED";
    if (!rights.evidenceUrl || !rights.licenseReference || !rights.rightsHolder) return "RIGHTS_EVIDENCE_INCOMPLETE";
    if (rights.expiresAt) {\n      const expiry = Date.parse(rights.expiresAt);\n      if (!Number.isFinite(expiry) || expiry <= Date.now()) return "RIGHTS_EXPIRED";\n    }
    if (!rights.performerAgeVerified || !rights.performerConsentVerified) return "PERFORMER_VERIFICATION_INCOMPLETE";
    return null;
  }
}
