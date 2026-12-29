import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "../schema";
import { policyChunks } from "../schema";

type SeedDb = PostgresJsDatabase<typeof schema>;

const POLICY_VERSION = "1.0";

const RETURN_POLICIES = [
  {
    clauseCode: "POL-001",
    title: "Selisih Berat atau Barang Hilang Saat Pengiriman",
    category: "MISSING_ITEM",
    content:
      "Jika bukti pengepakan penjual lengkap (berat timbangan awal sesuai total berat pesanan) dan tercatat penurunan berat signifikan (>= 20 gram atau setara unit barang) pada checkpoint hub transit kurir sebelum paket diterima pembeli, maka tanggung jawab berada pada pihak ekspedisi (COURIER_TRANSIT). Rekomendasi: klaim ganti rugi kurir (file_courier_claim = true) dan refund pembeli tanpa memotong saldo penjual.",
  },
  {
    clauseCode: "POL-002",
    title: "Salah Kirim Varian, Ukuran, atau Produk oleh Penjual",
    category: "WRONG_ITEM",
    content:
      "Jika berat pengiriman konsisten dari pickup hingga diterima tanpa anomali kurir, namun foto barang yang diterima pembeli tidak sesuai dengan snapshot listing saat transaksi (warna, ukuran, varian, atau model berbeda) serta tidak ada kesepakatan perubahan di chat pesanan, maka titik masalah berada pada pengepakan penjual (SELLER_PACKING). Rekomendasi: retur/kirim ulang barang yang sesuai atau refund penuh kepada pembeli.",
  },
  {
    clauseCode: "POL-003",
    title: "Standar Bukti Minimum untuk Keputusan Sengketa",
    category: "OTHER",
    content:
      "Pembeli wajib melampirkan foto/video jelas yang memperlihatkan label resi terbaca dan kondisi isi paket. Jika foto bukti buram/gelap, tidak menampilkan label resi, atau tidak tersedia bukti pembanding memadai dari tahap pengepakan maupun penerimaan, penyelidik DILARANG menebak pihak yang salah. Status kasus wajib ditetapkan sebagai BELUM_BISA_DIPASTIKAN dan harus meminta bukti tambahan spesifik (REQUEST_MORE_EVIDENCE) kepada pihak terkait.",
  },
  {
    clauseCode: "POL-004",
    title: "Kerusakan Barang Akibat Standar Kemasan atau Penanganan Kurir",
    category: "DAMAGED_ITEM",
    content:
      "Produk elektronik, cairan, atau barang rentan benturan wajib dikemas menggunakan pelindung (bubble wrap dan dus). Jika barang rusak saat diterima dan bukti packing penjual menunjukkan kemasan standar serta utuh saat serah terima, klaim diarahkan ke kurir; sebaliknya jika kemasan penjual tidak memenuhi standar pelindung, tanggung jawab berada pada SELLER_PACKING.",
  },
  {
    clauseCode: "POL-005",
    title: "Batas Pengajuan Komplain, Konfirmasi Fakta (Gate 1), dan Keputusan Moderator (Gate 2)",
    category: "GOVERNANCE",
    content:
      "Komplain wajib diajukan maksimal 2x24 jam setelah status pengiriman DELIVERED. Seluruh fakta yang diekstrak agen ditampilkan secara transparan kepada pembeli dan penjual di Gate 1 untuk dikonfirmasi atau dibantah. Agen AI tidak berwenang mengeksekusi pencairan dana atau klaim kurir secara otonom; seluruh eksekusi finansial terkunci di Gate 2 oleh Moderator, dan setiap penyimpangan dari rekomendasi agen wajib disertai alasan tertulis (override_reason) pada log audit.",
  },
];

export async function seedPolicies(db: SeedDb) {
  const seeded = [];

  for (const policy of RETURN_POLICIES) {
    const [row] = await db
      .insert(policyChunks)
      .values({
        clauseCode: policy.clauseCode,
        title: policy.title,
        category: policy.category,
        content: policy.content,
        policyVersion: POLICY_VERSION,
      })
      .onConflictDoUpdate({
        target: [policyChunks.clauseCode, policyChunks.policyVersion],
        set: {
          title: policy.title,
          category: policy.category,
          content: policy.content,
        },
      })
      .returning({
        id: policyChunks.id,
        clauseCode: policyChunks.clauseCode,
        category: policyChunks.category,
        title: policyChunks.title,
      });

    seeded.push(row);
  }

  console.log(`\nBerhasil seed ${seeded.length} klausa SOP retur (policy_chunks):`);
  console.table(seeded);
  return seeded;
}
