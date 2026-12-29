import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Foto bukti demo. Seluruh gambar adalah gambar SINTETIS buatan AI, bukan foto
 * transaksi nyata. Nama berkas sengaja netral karena `storagePath` ikut terkirim
 * ke agen dan tidak boleh membocorkan jawaban kasus.
 */
const ASSET_DIR = join(process.cwd(), "src", "db", "seed", "assets");

const DEMO_EVIDENCE_FILES = [
  { key: "EV-001-PACK-1", order: "ord-001", name: "packing-scale" },
  { key: "EV-001-BUYER-1", order: "ord-001", name: "unboxing" },
  { key: "EV-001-BUYER-2", order: "ord-001", name: "parcel-label" },
  { key: "EV-002-PACK-1", order: "ord-002", name: "packing-box" },
  { key: "EV-002-BUYER-1", order: "ord-002", name: "received-item" },
  { key: "EV-002-BUYER-2", order: "ord-002", name: "parcel-label" },
  { key: "EV-003-BUYER-1", order: "ord-003", name: "received-item" },
  { key: "EV-004-PACK-1", order: "ord-004", name: "packing-scale" },
] as const;

export interface GeneratedEvidenceAsset {
  key: string;
  storagePath: string;
  mimeType: "image/jpeg";
  buffer: Buffer;
  sizeBytes: number;
  sha256: string;
}

export function buildDemoEvidenceAssets(): Record<
  string,
  GeneratedEvidenceAsset
> {
  const assets: Record<string, GeneratedEvidenceAsset> = {};

  for (const { key, order, name } of DEMO_EVIDENCE_FILES) {
    const buffer = readFileSync(join(ASSET_DIR, `${order}-${name}.jpg`));
    assets[key] = {
      key,
      storagePath: `evidence/${order}/${name}.jpg`,
      mimeType: "image/jpeg",
      buffer,
      sizeBytes: buffer.length,
      sha256: createHash("sha256").update(buffer).digest("hex"),
    };
  }

  return assets;
}

export async function uploadDemoEvidenceAssets(
  supabaseAdmin: SupabaseClient,
  bucketName: string,
  assets: Record<string, GeneratedEvidenceAsset>
): Promise<void> {
  const entries = Object.values(assets);
  for (const asset of entries) {
    const { error } = await supabaseAdmin.storage
      .from(bucketName)
      .upload(asset.storagePath, asset.buffer, {
        contentType: asset.mimeType,
        upsert: true,
      });

    if (error) {
      throw new Error(
        `Gagal mengunggah aset bukti ${asset.storagePath} ke Supabase Storage: ${error.message}`
      );
    }
  }

  console.log(
    `\nBerhasil mengunggah ${entries.length} foto bukti sintetis ke bucket Supabase Storage "${bucketName}".`
  );
}
