import { Type, type FunctionDeclaration } from "@google/genai";

/**
 * Deklarasi Function Calling (Tool Calling) resmi untuk Gemini API.
 *
 * Seluruh 8 tool penyelidikan Nengahin didaftarkan di sini agar model LLM
 * dapat memilih sendiri tool yang relevan secara dinamis di setiap iterasi,
 * serta melakukan adaptive replanning saat menemukan kontradiksi data atau
 * kekurangan bukti.
 */
export const AGENT_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "parse_complaint",
    description:
      "Menganalisis teks komplain pembeli secara terstruktur untuk mengekstrak kategori sengketa, ringkasan, isu yang diklaim, dan daftar barang yang disebut. Panggil di awal investigasi.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        complaintText: {
          type: Type.STRING,
          description: "Teks komplain dari pembeli.",
        },
        categoryHint: {
          type: Type.STRING,
          enum: [
            "MISSING_ITEM",
            "WRONG_ITEM",
            "DAMAGED_ITEM",
            "NOT_AS_DESCRIBED",
            "OTHER",
          ],
          description: "Petunjuk kategori awal dari sistem (opsional).",
        },
      },
      required: ["complaintText"],
    },
  },
  {
    name: "query_order_db",
    description:
      "Mengambil data pesanan dari database (daftar item, jumlah, harga, berat ekspektasi total, dan status pesanan).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: "Kode atau UUID pesanan (mis. ORD-001).",
        },
      },
      required: ["orderId"],
    },
  },
  {
    name: "get_listing_snapshot",
    description:
      "Mengambil snapshot halaman produk saat pesanan dibuat (judul, deskripsi, atribut warna/ukuran/varian, dan URL foto listing).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: "Kode atau UUID pesanan.",
        },
      },
      required: ["orderId"],
    },
  },
  {
    name: "get_packing_evidence",
    description:
      "Mengambil bukti pengepakan dari penjual (catatan penjual, berat tercatat saat packing, dan lampiran foto/video/timbangan).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: "Kode atau UUID pesanan.",
        },
      },
      required: ["orderId"],
    },
  },
  {
    name: "track_shipment_api",
    description:
      "Melacak riwayat pengiriman kurir dan mendeteksi anomali selisih berat antar checkpoint secara deterministik.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: "Kode atau UUID pesanan.",
        },
      },
      required: ["orderId"],
    },
  },
  {
    name: "check_return_policy_rag",
    description:
      "Mencari klausul kebijakan retur dan penyelesaian sengketa marketplace yang relevan menggunakan Hybrid RAG (pgvector + keyword).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            "Kata kunci atau deskripsi situasi sengketa untuk dicari di basis kebijakan (mis. 'selisih berat hilang di transit kurir' atau 'salah kirim warna ukuran').",
        },
        category: {
          type: Type.STRING,
          enum: [
            "MISSING_ITEM",
            "WRONG_ITEM",
            "DAMAGED_ITEM",
            "NOT_AS_DESCRIBED",
            "OTHER",
          ],
          description: "Kategori sengketa untuk meningkatkan akurasi pencarian kebijakan.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "compare_evidence",
    description:
      "Membandingkan seluruh bukti lintas titik (order, listing snapshot, bukti packing, tracking kurir, dan foto/bukti pembeli — termasuk inspeksi visual multimodal bila tersedia) untuk mendeteksi ketidaksesuaian, kontradiksi, dan kecukupan bukti. Panggil setelah data order, listing, packing, dan pengiriman terkumpul.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        focusAreas: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            "Aspek khusus yang ingin difokuskan saat perbandingan (opsional, mis. ['selisih berat', 'warna dan ukuran']).",
        },
      },
    },
  },
  {
    name: "request_evidence",
    description:
      "Menyusun permintaan bukti tambahan yang spesifik dan sopan kepada BUYER, SELLER, atau COURIER apabila bukti yang ada belum memadai, buram, atau order tidak ditemukan. Panggil tool ini HANYA jika bukti belum cukup untuk menarik kesimpulan.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        missingOrUnclearDetails: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            "Daftar kekurangan atau ketidakjelasan bukti yang masih diperlukan.",
        },
      },
    },
  },
];
