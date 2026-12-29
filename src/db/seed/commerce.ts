import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "../schema";
import {
  orderItems,
  orderMessages,
  orders,
  shipmentCheckpoints,
  shipments,
} from "../schema";

type SeedDb = PostgresJsDatabase<typeof schema>;

export interface SeededCommerceIds {
  ord001: {
    orderId: string;
    twsItemId: string;
    powerbankItemId: string;
  };
  ord002: {
    orderId: string;
    shoeItemId: string;
  };
  ord003: {
    orderId: string;
    ballItemId: string;
  };
}

export async function seedCommerce(
  db: SeedDb,
  params: { buyerId: string; sellerId: string }
): Promise<SeededCommerceIds> {
  const { buyerId, sellerId } = params;

  // =========================================================================
  // 1. ORDERS (ORD-001, ORD-002, ORD-003 — selaras dengan skenario AI Agent)
  // =========================================================================
  const [ord1] = await db
    .insert(orders)
    .values({
      orderCode: "ORD-001",
      buyerId,
      sellerId,
      status: "IN_DISPUTE",
      totalAmount: 600000,
      createdAt: new Date("2026-12-20T08:00:00Z"),
    })
    .onConflictDoUpdate({
      target: orders.orderCode,
      set: {
        buyerId,
        sellerId,
        status: "IN_DISPUTE",
        totalAmount: 600000,
        createdAt: new Date("2026-12-20T08:00:00Z"),
      },
    })
    .returning({
      id: orders.id,
      orderCode: orders.orderCode,
      totalAmount: orders.totalAmount,
      status: orders.status,
    });

  const [ord2] = await db
    .insert(orders)
    .values({
      orderCode: "ORD-002",
      buyerId,
      sellerId,
      status: "IN_DISPUTE",
      totalAmount: 400000,
      createdAt: new Date("2026-12-20T08:00:00Z"),
    })
    .onConflictDoUpdate({
      target: orders.orderCode,
      set: {
        buyerId,
        sellerId,
        status: "IN_DISPUTE",
        totalAmount: 400000,
        createdAt: new Date("2026-12-20T08:00:00Z"),
      },
    })
    .returning({
      id: orders.id,
      orderCode: orders.orderCode,
      totalAmount: orders.totalAmount,
      status: orders.status,
    });

  const [ord3] = await db
    .insert(orders)
    .values({
      orderCode: "ORD-003",
      buyerId,
      sellerId,
      status: "IN_DISPUTE",
      totalAmount: 250000,
      createdAt: new Date("2026-12-20T08:00:00Z"),
    })
    .onConflictDoUpdate({
      target: orders.orderCode,
      set: {
        buyerId,
        sellerId,
        status: "IN_DISPUTE",
        totalAmount: 250000,
        createdAt: new Date("2026-12-20T08:00:00Z"),
      },
    })
    .returning({
      id: orders.id,
      orderCode: orders.orderCode,
      totalAmount: orders.totalAmount,
      status: orders.status,
    });

  console.log("\nBerhasil seed 3 pesanan demo (orders):");
  console.table([ord1, ord2, ord3]);

  // =========================================================================
  // 2. ORDER ITEMS + LISTING SNAPSHOT (UUID deterministik agar FK tetap stabil)
  // =========================================================================
  const itemsToSeed = [
    {
      id: "11111111-1111-4111-8111-000000000101",
      orderId: ord1.id,
      productName: "Earbuds Wireless Pro",
      variant: "Hitam",
      qty: 1,
      unitPrice: 350000,
      unitWeightGrams: 250,
      listingSnapshot: {
        listingId: "ITEM-001-A",
        sku: "TWS-01",
        title: "Earbuds Wireless Pro",
        description: "TWS Bluetooth 5.3 warna hitam, garansi resmi.",
        attributes: { warna: "Hitam", garansi: "1 Tahun" },
        imageUrls: ["evidence/ord-001/listing-tws.jpg"],
        capturedAt: "2026-12-20T08:00:00Z",
      },
    },
    {
      id: "11111111-1111-4111-8111-000000000102",
      orderId: ord1.id,
      productName: "Powerbank 10000mAh",
      variant: "Putih",
      qty: 1,
      unitPrice: 250000,
      unitWeightGrams: 350,
      listingSnapshot: {
        listingId: "ITEM-002-A",
        sku: "PB-10K",
        title: "Powerbank 10000mAh",
        description: "Powerbank total daya 10000mAh fast charging.",
        attributes: { warna: "Putih", garansi: "6 Bulan" },
        imageUrls: ["evidence/ord-001/listing-powerbank.jpg"],
        capturedAt: "2026-12-20T08:00:00Z",
      },
    },
    {
      id: "11111111-1111-4111-8111-000000000201",
      orderId: ord2.id,
      productName: "Sepatu Sneakers",
      variant: "Hitam - Ukuran 42",
      qty: 1,
      unitPrice: 400000,
      unitWeightGrams: 600,
      listingSnapshot: {
        listingId: "ITEM-001-B",
        sku: "SHOE-01",
        title: "Sepatu Sneakers",
        description: "Sepatu Sneakers warna hitam ukuran 42.",
        attributes: { warna: "Hitam", ukuran: "42", garansi: "1 Tahun" },
        imageUrls: ["evidence/ord-002/listing-shoe.jpg"],
        capturedAt: "2026-12-20T08:00:00Z",
      },
    },
    {
      id: "11111111-1111-4111-8111-000000000301",
      orderId: ord3.id,
      productName: "Bola Basket",
      variant: "Cokelat - Size 7",
      qty: 1,
      unitPrice: 250000,
      unitWeightGrams: 500,
      listingSnapshot: {
        listingId: "ITEM-001-C",
        sku: "BALL-01",
        title: "Bola Basket",
        description: "Bola Basket Wilson warna cokelat ukuran resmi.",
        attributes: { warna: "Cokelat" },
        imageUrls: ["evidence/ord-003/listing-basketball.jpg"],
        capturedAt: "2026-12-20T08:00:00Z",
      },
    },
  ];

  for (const item of itemsToSeed) {
    await db
      .insert(orderItems)
      .values(item)
      .onConflictDoUpdate({
        target: orderItems.id,
        set: {
          orderId: item.orderId,
          productName: item.productName,
          variant: item.variant,
          qty: item.qty,
          unitPrice: item.unitPrice,
          unitWeightGrams: item.unitWeightGrams,
          listingSnapshot: item.listingSnapshot,
        },
      });
  }

  // =========================================================================
  // 3. ORDER MESSAGES (Riwayat chat pembeli & penjual sebelum komplain dibuka)
  // =========================================================================
  const messagesToSeed = [
    {
      id: "22222222-2222-4222-8222-000000000101",
      orderId: ord1.id,
      senderId: sellerId,
      message:
        "Halo Kak, pesanan Earbuds Wireless Pro + Powerbank 10000mAh sudah kami kemas lengkap 1 paket (total 600 gram) dan diserahkan ke JNE ya.",
      sentAt: new Date("2026-12-20T13:15:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000102",
      orderId: ord1.id,
      senderId: buyerId,
      message:
        "Kak, paketnya baru sampai tapi ringan banget, lakban samping kayak bekas ditempel ulang dan isinya cuma Earbuds tanpa Powerbank!",
      sentAt: new Date("2026-12-21T14:25:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000201",
      orderId: ord2.id,
      senderId: buyerId,
      message:
        "Min pastikan Sepatu Sneakers-nya warna Hitam ukuran 42 sesuai pesanan ya, jangan diganti warna lain.",
      sentAt: new Date("2026-12-20T08:10:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000202",
      orderId: ord2.id,
      senderId: sellerId,
      message: "Siap Kak, Hitam size 42 ready dan langsung kami proses hari ini.",
      sentAt: new Date("2026-12-20T09:00:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000301",
      orderId: ord3.id,
      senderId: buyerId,
      message: "Min bolanya kok kelihatan aneh gini sih, saya minta refund aja.",
      sentAt: new Date("2026-12-21T12:55:00Z"),
    },
  ];

  for (const msg of messagesToSeed) {
    await db
      .insert(orderMessages)
      .values(msg)
      .onConflictDoUpdate({
        target: orderMessages.id,
        set: {
          orderId: msg.orderId,
          senderId: msg.senderId,
          message: msg.message,
          sentAt: msg.sentAt,
        },
      });
  }

  // =========================================================================
  // 4. SHIPMENTS & CHECKPOINTS (Termasuk anomali berat 600g -> 250g di ORD-001)
  // =========================================================================
  const [ship1] = await db
    .insert(shipments)
    .values({
      orderId: ord1.id,
      direction: "OUTBOUND",
      trackingNumber: "JNE001DEMO",
      courierName: "JNE Express",
      packedWeightGrams: 600,
      status: "DELIVERED",
      shippedAt: new Date("2026-12-20T15:00:00Z"),
      deliveredAt: new Date("2026-12-21T14:00:00Z"),
    })
    .onConflictDoUpdate({
      target: shipments.trackingNumber,
      set: {
        orderId: ord1.id,
        direction: "OUTBOUND",
        courierName: "JNE Express",
        packedWeightGrams: 600,
        status: "DELIVERED",
        shippedAt: new Date("2026-12-20T15:00:00Z"),
        deliveredAt: new Date("2026-12-21T14:00:00Z"),
      },
    })
    .returning({
      id: shipments.id,
      trackingNumber: shipments.trackingNumber,
      courierName: shipments.courierName,
      packedWeightGrams: shipments.packedWeightGrams,
    });

  const [ship2] = await db
    .insert(shipments)
    .values({
      orderId: ord2.id,
      direction: "OUTBOUND",
      trackingNumber: "SCP002DEMO",
      courierName: "SiCepat",
      packedWeightGrams: 600,
      status: "DELIVERED",
      shippedAt: new Date("2026-12-20T16:00:00Z"),
      deliveredAt: new Date("2026-12-21T15:00:00Z"),
    })
    .onConflictDoUpdate({
      target: shipments.trackingNumber,
      set: {
        orderId: ord2.id,
        direction: "OUTBOUND",
        courierName: "SiCepat",
        packedWeightGrams: 600,
        status: "DELIVERED",
        shippedAt: new Date("2026-12-20T16:00:00Z"),
        deliveredAt: new Date("2026-12-21T15:00:00Z"),
      },
    })
    .returning({
      id: shipments.id,
      trackingNumber: shipments.trackingNumber,
      courierName: shipments.courierName,
      packedWeightGrams: shipments.packedWeightGrams,
    });

  const [ship3] = await db
    .insert(shipments)
    .values({
      orderId: ord3.id,
      direction: "OUTBOUND",
      trackingNumber: "JNT003DEMO",
      courierName: "J&T Express",
      packedWeightGrams: 500,
      status: "DELIVERED",
      shippedAt: new Date("2026-12-20T17:00:00Z"),
      deliveredAt: new Date("2026-12-21T12:00:00Z"),
    })
    .onConflictDoUpdate({
      target: shipments.trackingNumber,
      set: {
        orderId: ord3.id,
        direction: "OUTBOUND",
        courierName: "J&T Express",
        packedWeightGrams: 500,
        status: "DELIVERED",
        shippedAt: new Date("2026-12-20T17:00:00Z"),
        deliveredAt: new Date("2026-12-21T12:00:00Z"),
      },
    })
    .returning({
      id: shipments.id,
      trackingNumber: shipments.trackingNumber,
      courierName: shipments.courierName,
      packedWeightGrams: shipments.packedWeightGrams,
    });

  const checkpointsToSeed = [
    // ORD-001 (JNE001DEMO): 600g -> menyusut jadi 250g di Hub Transit Bekasi!
    {
      id: "33333333-3333-4333-8333-000000000101",
      shipmentId: ship1.id,
      hubName: "Drop Point Jakarta Selatan",
      status: "PICKED_UP",
      weightGrams: 600,
      recordedAt: new Date("2026-12-20T15:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000102",
      shipmentId: ship1.id,
      hubName: "Hub Transit Bekasi",
      status: "IN_TRANSIT",
      weightGrams: 250,
      recordedAt: new Date("2026-12-21T02:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000103",
      shipmentId: ship1.id,
      hubName: "Alamat Pembeli Depok",
      status: "DELIVERED",
      weightGrams: 250,
      recordedAt: new Date("2026-12-21T14:00:00Z"),
    },

    // ORD-002 (SCP002DEMO): konsisten 600g dari awal sampai akhir
    {
      id: "33333333-3333-4333-8333-000000000201",
      shipmentId: ship2.id,
      hubName: "Drop Point Jakarta Barat",
      status: "PICKED_UP",
      weightGrams: 600,
      recordedAt: new Date("2026-12-20T16:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000202",
      shipmentId: ship2.id,
      hubName: "Hub Transit Tangerang",
      status: "IN_TRANSIT",
      weightGrams: 600,
      recordedAt: new Date("2026-12-21T03:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000203",
      shipmentId: ship2.id,
      hubName: "Alamat Pembeli Bandung",
      status: "DELIVERED",
      weightGrams: 600,
      recordedAt: new Date("2026-12-21T15:00:00Z"),
    },

    // ORD-003 (JNT003DEMO): konsisten 500g
    {
      id: "33333333-3333-4333-8333-000000000301",
      shipmentId: ship3.id,
      hubName: "Drop Point Jakarta Timur",
      status: "PICKED_UP",
      weightGrams: 500,
      recordedAt: new Date("2026-12-20T17:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000302",
      shipmentId: ship3.id,
      hubName: "Alamat Pembeli Bogor",
      status: "DELIVERED",
      weightGrams: 500,
      recordedAt: new Date("2026-12-21T12:00:00Z"),
    },
  ];

  for (const cp of checkpointsToSeed) {
    await db
      .insert(shipmentCheckpoints)
      .values(cp)
      .onConflictDoUpdate({
        target: shipmentCheckpoints.id,
        set: {
          shipmentId: cp.shipmentId,
          hubName: cp.hubName,
          status: cp.status,
          weightGrams: cp.weightGrams,
          recordedAt: cp.recordedAt,
        },
      });
  }

  console.log(
    `Berhasil seed ${itemsToSeed.length} item pesanan, ${messagesToSeed.length} pesan chat, 3 pengiriman, dan ${checkpointsToSeed.length} checkpoint kurir.`
  );

  return {
    ord001: {
      orderId: ord1.id,
      twsItemId: "11111111-1111-4111-8111-000000000101",
      powerbankItemId: "11111111-1111-4111-8111-000000000102",
    },
    ord002: {
      orderId: ord2.id,
      shoeItemId: "11111111-1111-4111-8111-000000000201",
    },
    ord003: {
      orderId: ord3.id,
      ballItemId: "11111111-1111-4111-8111-000000000301",
    },
  };
}
