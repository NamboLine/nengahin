import type {
  AgentDataProvider,
  AuditLogEntry,
  DisputeCategory,
  ListingSnapshot,
  OrderRecord,
  PackingEvidence,
  ReturnPolicyChunk,
  ShipmentTracking,
} from "./types";

const MOCK_ORDERS: Record<string, OrderRecord> = {
  "ORD-001": {
    orderId: "ORD-001",
    buyerId: "buyer-demo-1",
    sellerId: "seller-demo-1",
    items: [
      {
        sku: "TWS-01",
        name: "Earbuds Wireless Pro",
        quantity: 1,
        unitPrice: 350000,
        expectedWeightGrams: 250,
      },
      {
        sku: "PB-10K",
        name: "Powerbank 10000mAh",
        quantity: 1,
        unitPrice: 250000,
        expectedWeightGrams: 350,
      },
    ],
    totalAmount: 600000,
    totalExpectedWeightGrams: 600,
    status: "IN_DISPUTE",
    orderedAt: "2026-12-20T08:00:00Z",
  },
  "ORD-002": {
    orderId: "ORD-002",
    buyerId: "buyer-demo-2",
    sellerId: "seller-demo-2",
    items: [
      {
        sku: "SHOE-01",
        name: "Sepatu Sneakers",
        quantity: 1,
        unitPrice: 400000,
        expectedWeightGrams: 600,
      },
    ],
    totalAmount: 400000,
    totalExpectedWeightGrams: 600,
    status: "IN_DISPUTE",
    orderedAt: "2026-12-20T08:00:00Z",
  },
  "ORD-003": {
    orderId: "ORD-003",
    buyerId: "buyer-demo-3",
    sellerId: "seller-demo-3",
    items: [
      {
        sku: "BALL-01",
        name: "Bola Basket",
        quantity: 1,
        unitPrice: 250000,
        expectedWeightGrams: 500,
      },
    ],
    totalAmount: 250000,
    totalExpectedWeightGrams: 500,
    status: "IN_DISPUTE",
    orderedAt: "2026-12-20T08:00:00Z",
  },
};

const MOCK_LISTING_SNAPSHOTS: Record<string, ListingSnapshot[]> = {
  "ORD-001": [
    {
      listingId: "ITEM-001-A",
      title: "Earbuds Wireless Pro",
      description: "TWS Bluetooth 5.3 warna hitam, garansi resmi.",
      attributes: { warna: "Hitam", garansi: "1 Tahun" },
      imageUrls: ["evidence/ord-001/listing-tws.jpg"],
      capturedAt: "2026-12-20T08:00:00Z",
    },
    {
      listingId: "ITEM-002-A",
      title: "Powerbank 10000mAh",
      description: "Powerbank total daya 10000mAh",
      attributes: { warna: "Putih", garansi: "6 Bulan" },
      imageUrls: ["evidence/ord-001/listing-powerbank.jpg"],
      capturedAt: "2026-12-20T08:00:00Z",
    },
  ],
  "ORD-002": [
    {
      listingId: "ITEM-001-B",
      title: "Sepatu Sneakers",
      description: "Sepatu Sneakers warna hitam ukuran 42.",
      attributes: { warna: "Hitam", ukuran: "42", garansi: "1 Tahun" },
      imageUrls: ["evidence/ord-002/listing-shoe.jpg"],
      capturedAt: "2026-12-20T08:00:00Z",
    },
  ],
  "ORD-003": [
    {
      listingId: "ITEM-001-C",
      title: "Bola Basket",
      description: "Bola Basket Wilson",
      attributes: { warna: "Cokelat"},
      imageUrls: ["evidence/ord-003/listing-basketball.jpg"],
      capturedAt: "2026-12-20T08:00:00Z",
    },
  ],
};

const MOCK_PACKING_EVIDENCE: Record<string, PackingEvidence> = {
  "ORD-001": {
    orderId: "ORD-001",
    sellerNotes: "TWS dan Powerbank sudah dicek lengkap dan dibungkus bubble wrap.",
    recordedWeightGrams: 600,
    attachments: [
      {
        id: "EV-001-PACK-1",
        stage: "PACKING",
        mediaType: "WEIGHT_PHOTO",
        storagePath: "evidence/ord-001/packing-weight-600g.jpg",
        mimeType: "image/jpeg",
        caption: "Timbangan paket menunjukkan 600 gram sebelum serah terima kurir.",
        uploadedBy: "SELLER",
        uploadedAt: "2026-12-20T13:00:00Z",
      },
    ],
    packedAt: "2026-12-20T13:00:00Z",
  },
  "ORD-002": {
    orderId: "ORD-002",
    sellerNotes: "Sepatu Sneakers sudah dikemas dalam dus original.",
    recordedWeightGrams: 600,
    attachments: [
      {
        id: "EV-002-PACK-1",
        stage: "PACKING",
        mediaType: "PHOTO",
        storagePath: "evidence/ord-002/packing-box-sealed.jpg",
        mimeType: "image/jpeg",
        caption: "Dus sepatu sudah dilakban dan ditempel resi (isi sepatu tidak difoto sebelum ditutup).",
        uploadedBy: "SELLER",
        uploadedAt: "2026-12-20T14:00:00Z",
      },
    ],
    packedAt: "2026-12-20T14:00:00Z",
  },
  "ORD-003": {
    orderId: "ORD-003",
    sellerNotes: "Bola basket sudah dikirim.",
    recordedWeightGrams: 500,
    attachments: [],
    packedAt: "2026-12-20T15:00:00Z",
  },
};

const MOCK_SHIPMENTS: Record<string, ShipmentTracking> = {
  "ORD-001": {
    orderId: "ORD-001",
    courierName: "JNE Express",
    trackingNumber: "JNE001DEMO",
    initialWeightGrams: 600,
    deliveredWeightGrams: 250,
    checkpoints: [
      {
        timestamp: "2026-12-20T15:00:00Z",
        location: "Drop Point Jakarta Selatan",
        status: "PICKED_UP",
        description: "Paket diterima kurir.",
        measuredWeightGrams: 600,
      },
      {
        timestamp: "2026-12-21T02:00:00Z",
        location: "Hub Transit Bekasi",
        status: "IN_TRANSIT",
        description: "Paket dipindai di hub transit.",
        measuredWeightGrams: 250, // <-- anomali selisih berat!
      },
      {
        timestamp: "2026-12-21T14:00:00Z",
        location: "Alamat Pembeli Depok",
        status: "DELIVERED",
        description: "Paket diterima pembeli.",
        measuredWeightGrams: 250,
      },
    ],
  },
  "ORD-002": {
    orderId: "ORD-002",
    courierName: "SiCepat",
    trackingNumber: "SCP002DEMO",
    initialWeightGrams: 600,
    deliveredWeightGrams: 600,
    checkpoints: [
      {
        timestamp: "2026-12-20T16:00:00Z",
        location: "Drop Point Jakarta Barat",
        status: "PICKED_UP",
        description: "Paket diterima kurir.",
        measuredWeightGrams: 600,
      },
      {
        timestamp: "2026-12-21T03:00:00Z",
        location: "Hub Transit Tangerang",
        status: "IN_TRANSIT",
        description: "Paket dipindai di hub transit.",
        measuredWeightGrams: 600,
      },
      {
        timestamp: "2026-12-21T15:00:00Z",
        location: "Alamat Pembeli Bandung",
        status: "DELIVERED",
        description: "Paket diterima pembeli.",
        measuredWeightGrams: 600,
      },
    ],
  },
  "ORD-003": {
    orderId: "ORD-003",
    courierName: "J&T Express",
    trackingNumber: "JNT003DEMO",
    initialWeightGrams: 500,
    deliveredWeightGrams: 500,
    checkpoints: [
      {
        timestamp: "2026-12-20T17:00:00Z",
        location: "Drop Point Jakarta Timur",
        status: "PICKED_UP",
        description: "Paket diterima kurir.",
        measuredWeightGrams: 500,
      },
      {
        timestamp: "2026-12-21T12:00:00Z",
        location: "Alamat Pembeli Bogor",
        status: "DELIVERED",
        description: "Paket diterima pembeli.",
        measuredWeightGrams: 500,
      },
    ],
  },
};

const MOCK_POLICIES: ReturnPolicyChunk[] = [
  {
    id: "policy-1",
    clauseCode: "POL-001",
    title: "Selisih Berat atau Barang Hilang Saat Pengiriman",
    category: "MISSING_ITEM",
    policyVersion: "1.0",
    content:
      "Jika bukti pengepakan penjual lengkap dan terdapat selisih berat signifikan di checkpoint kurir, tanggung jawab berada pada pihak ekspedisi. Rekomendasi: klaim kurir dan refund pembeli.",
  },
  {
    id: "policy-2",
    clauseCode: "POL-002",
    title: "Salah Kirim Varian, Ukuran, atau Produk oleh Penjual",
    category: "WRONG_ITEM",
    policyVersion: "1.0",
    content:
      "Jika berat pengiriman konsisten tanpa anomali kurir namun foto barang yang diterima pembeli tidak sesuai dengan snapshot listing (warna, ukuran, atau model berbeda), titik masalah berada pada pengepakan penjual. Rekomendasi: retur barang dan refund pembeli.",
  },
  {
    id: "policy-3",
    clauseCode: "POL-003",
    title: "Standar Bukti Minimum untuk Keputusan Sengketa",
    category: "OTHER",
    policyVersion: "1.0",
    content:
      "Jika foto bukti buram, tidak menampilkan label resi, atau tidak ada bukti pembanding dari tahap pengepakan maupun penerimaan, agen tidak boleh menebak. Status kasus wajib ditetapkan sebagai BELUM_BISA_DIPASTIKAN dan harus meminta bukti tambahan spesifik kepada pihak terkait.",
  },
];

export class MockAgentDataProvider implements AgentDataProvider {
  private auditLogs: AuditLogEntry[] = [];

  async getOrder(orderId: string): Promise<OrderRecord | null> {
    return MOCK_ORDERS[orderId] ?? null;
  }

  async getListingSnapshots(orderId: string): Promise<ListingSnapshot[]> {
    return MOCK_LISTING_SNAPSHOTS[orderId] ?? [];
  }

  async getPackingEvidence(orderId: string): Promise<PackingEvidence | null> {
    return MOCK_PACKING_EVIDENCE[orderId] ?? null;
  }

  async getShipmentTracking(orderId: string): Promise<ShipmentTracking | null> {
    return MOCK_SHIPMENTS[orderId] ?? null;
  }

  async searchReturnPolicy(
    query: string,
    category?: DisputeCategory
  ): Promise<ReturnPolicyChunk[]> {
    const keywords = query
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word.length > 2);

    const scored = MOCK_POLICIES.map((policy) => {
      const haystack = `${policy.title} ${policy.content}`.toLowerCase();
      let score = 0;

      if (category && policy.category === category) {
        score += 3;
      }
      for (const word of keywords) {
        if (haystack.includes(word)) {
          score += 1;
        }
      }

      return { ...policy, relevanceScore: score };
    });

    return scored
      .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
      .slice(0, 3);
  }

  async appendAuditLog(entry: AuditLogEntry): Promise<void> {
    this.auditLogs.push({ ...entry });
  }

  getAuditLogs(): AuditLogEntry[] {
    return [...this.auditLogs];
  }
}