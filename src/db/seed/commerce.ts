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
  allOrderIds: string[];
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
  ord004: {
    orderId: string;
    keyboardItemId: string;
  };
  ord005: {
    orderId: string;
    jacketItemId: string;
  };
}

export async function seedCommerce(
  db: SeedDb,
  params: { buyerId: string; sellerId: string }
): Promise<SeededCommerceIds> {
  const { buyerId, sellerId } = params;

  // =========================================================================
  // 1. ORDERS
  // - ORD-001..003: 3 skenario demo sengketa aktif
  // - ORD-004 (DELIVERED, tanpa kasus): siap dipakai Pembeli demo "Buka Komplain Baru"
  // - ORD-005 (RETURN_IN_TRANSIT, tanpa kasus): siap dipakai Penjual demo "Sengketa Retur"
  // =========================================================================
  const orderConfigs = [
    {
      orderCode: "ORD-001",
      status: "IN_DISPUTE" as const,
      totalAmount: 600000,
      createdAt: new Date("2026-12-20T08:00:00Z"),
    },
    {
      orderCode: "ORD-002",
      status: "IN_DISPUTE" as const,
      totalAmount: 400000,
      createdAt: new Date("2026-12-20T08:00:00Z"),
    },
    {
      orderCode: "ORD-003",
      status: "IN_DISPUTE" as const,
      totalAmount: 250000,
      createdAt: new Date("2026-12-20T08:00:00Z"),
    },
    {
      orderCode: "ORD-004",
      status: "DELIVERED" as const,
      totalAmount: 550000,
      createdAt: new Date("2026-12-22T09:00:00Z"),
    },
    {
      orderCode: "ORD-005",
      status: "RETURN_IN_TRANSIT" as const,
      totalAmount: 320000,
      createdAt: new Date("2026-12-19T10:00:00Z"),
    },
  ];

  const seededOrders = [];
  for (const cfg of orderConfigs) {
    const [ord] = await db
      .insert(orders)
      .values({
        orderCode: cfg.orderCode,
        buyerId,
        sellerId,
        status: cfg.status,
        totalAmount: cfg.totalAmount,
        createdAt: cfg.createdAt,
      })
      .onConflictDoUpdate({
        target: orders.orderCode,
        set: {
          buyerId,
          sellerId,
          status: cfg.status,
          totalAmount: cfg.totalAmount,
          createdAt: cfg.createdAt,
        },
      })
      .returning({
        id: orders.id,
        orderCode: orders.orderCode,
        totalAmount: orders.totalAmount,
        status: orders.status,
      });

    seededOrders.push(ord);
  }

  const [ord1, ord2, ord3, ord4, ord5] = seededOrders;

  console.log("\nBerhasil seed 5 pesanan demo (3 berkasus + 2 bebas kasus):");
  console.table(seededOrders);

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
        imageUrls: ["evidence/ord-001/packing-weight-600g.png"],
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
        imageUrls: ["evidence/ord-001/packing-weight-600g.png"],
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
        imageUrls: ["evidence/ord-002/packing-box-sealed.png"],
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
        imageUrls: ["evidence/ord-003/buyer-blurry-dark.png"],
        capturedAt: "2026-12-20T08:00:00Z",
      },
    },
    {
      id: "11111111-1111-4111-8111-000000000401",
      orderId: ord4.id,
      productName: "Mechanical Keyboard Wireless K68",
      variant: "Putih - Brown Switch",
      qty: 1,
      unitPrice: 550000,
      unitWeightGrams: 750,
      listingSnapshot: {
        listingId: "ITEM-004-A",
        sku: "KB-K68",
        title: "Mechanical Keyboard Wireless K68",
        description:
          "Keyboard mekanikal wireless 68-key warna putih, tactile brown switch, termasuk dongle 2.4GHz & kabel USB-C.",
        attributes: { warna: "Putih", switch: "Brown Switch", garansi: "1 Tahun" },
        imageUrls: ["evidence/ord-004/packing-keyboard-750g.png"],
        capturedAt: "2026-12-22T09:00:00Z",
      },
    },
    {
      id: "11111111-1111-4111-8111-000000000501",
      orderId: ord5.id,
      productName: "Jaket Windbreaker Outdoor",
      variant: "Navy - Ukuran L",
      qty: 1,
      unitPrice: 320000,
      unitWeightGrams: 450,
      listingSnapshot: {
        listingId: "ITEM-005-A",
        sku: "JKT-NV-L",
        title: "Jaket Windbreaker Outdoor",
        description:
          "Jaket windbreaker tahan angin & cipratan air warna Navy ukuran L, lengkap dengan tag resmi.",
        attributes: { warna: "Navy", ukuran: "L", kondisi: "Baru dengan Tag" },
        imageUrls: [],
        capturedAt: "2026-12-19T10:00:00Z",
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
  // 3. ORDER MESSAGES (Riwayat chat pembeli & penjual)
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
      message:
        "Siap Kak, Hitam size 42 ready dan langsung kami proses hari ini.",
      sentAt: new Date("2026-12-20T09:00:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000301",
      orderId: ord3.id,
      senderId: buyerId,
      message:
        "Min bolanya kok kelihatan aneh gini sih, saya minta refund aja.",
      sentAt: new Date("2026-12-21T12:55:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000401",
      orderId: ord4.id,
      senderId: sellerId,
      message:
        "Halo Kak, Mechanical Keyboard Wireless K68 warna Putih (Brown Switch) sudah dikirim via AnterAja resi ANT004DEMO ya.",
      sentAt: new Date("2026-12-22T14:10:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000501",
      orderId: ord5.id,
      senderId: buyerId,
      message:
        "Min ukuran L ternyata agak kebesaran di saya, saya kirim balik paket returnya lewat J&T resi RET005DEMO ya.",
      sentAt: new Date("2026-12-21T11:00:00Z"),
    },
    {
      id: "22222222-2222-4222-8222-000000000502",
      orderId: ord5.id,
      senderId: sellerId,
      message:
        "Kak paket retur RET005DEMO baru sampai di gudang kami tapi kok ringan sekali (cuma 180g) dan isinya kaos bekas, bukan jaket windbreaker kami!",
      sentAt: new Date("2026-12-23T10:20:00Z"),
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
  // 4. SHIPMENTS & CHECKPOINTS (OUTBOUND + RETURN pada ORD-005)
  // =========================================================================
  const shipmentConfigs = [
    {
      orderId: ord1.id,
      direction: "OUTBOUND" as const,
      trackingNumber: "JNE001DEMO",
      courierName: "JNE Express",
      packedWeightGrams: 600,
      status: "DELIVERED" as const,
      shippedAt: new Date("2026-12-20T15:00:00Z"),
      deliveredAt: new Date("2026-12-21T14:00:00Z"),
    },
    {
      orderId: ord2.id,
      direction: "OUTBOUND" as const,
      trackingNumber: "SCP002DEMO",
      courierName: "SiCepat",
      packedWeightGrams: 600,
      status: "DELIVERED" as const,
      shippedAt: new Date("2026-12-20T16:00:00Z"),
      deliveredAt: new Date("2026-12-21T15:00:00Z"),
    },
    {
      orderId: ord3.id,
      direction: "OUTBOUND" as const,
      trackingNumber: "JNT003DEMO",
      courierName: "J&T Express",
      packedWeightGrams: 500,
      status: "DELIVERED" as const,
      shippedAt: new Date("2026-12-20T17:00:00Z"),
      deliveredAt: new Date("2026-12-21T12:00:00Z"),
    },
    {
      orderId: ord4.id,
      direction: "OUTBOUND" as const,
      trackingNumber: "ANT004DEMO",
      courierName: "AnterAja",
      packedWeightGrams: 750,
      status: "DELIVERED" as const,
      shippedAt: new Date("2026-12-22T14:00:00Z"),
      deliveredAt: new Date("2026-12-23T13:30:00Z"),
    },
    {
      orderId: ord5.id,
      direction: "OUTBOUND" as const,
      trackingNumber: "JNE005DEMO",
      courierName: "JNE Express",
      packedWeightGrams: 450,
      status: "DELIVERED" as const,
      shippedAt: new Date("2026-12-19T15:00:00Z"),
      deliveredAt: new Date("2026-12-20T16:00:00Z"),
    },
    {
      orderId: ord5.id,
      direction: "RETURN" as const,
      trackingNumber: "RET005DEMO",
      courierName: "J&T Express",
      packedWeightGrams: 180,
      status: "DELIVERED" as const,
      shippedAt: new Date("2026-12-21T13:00:00Z"),
      deliveredAt: new Date("2026-12-23T09:45:00Z"),
    },
  ];

  const seededShipments = [];
  for (const sc of shipmentConfigs) {
    const [sh] = await db
      .insert(shipments)
      .values(sc)
      .onConflictDoUpdate({
        target: shipments.trackingNumber,
        set: {
          orderId: sc.orderId,
          direction: sc.direction,
          courierName: sc.courierName,
          packedWeightGrams: sc.packedWeightGrams,
          status: sc.status,
          shippedAt: sc.shippedAt,
          deliveredAt: sc.deliveredAt,
        },
      })
      .returning({
        id: shipments.id,
        trackingNumber: shipments.trackingNumber,
      });

    seededShipments.push(sh);
  }

  const [ship1, ship2, ship3, ship4, ship5Out, ship5Ret] = seededShipments;

  const checkpointsToSeed = [
    // ORD-001 (JNE001DEMO): 600g -> menyusut jadi 250g di Hub Transit Bekasi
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

    // ORD-002 (SCP002DEMO): konsisten 600g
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

    // ORD-004 (ANT004DEMO): konsisten 750g
    {
      id: "33333333-3333-4333-8333-000000000401",
      shipmentId: ship4.id,
      hubName: "Drop Point Jakarta Pusat",
      status: "PICKED_UP",
      weightGrams: 750,
      recordedAt: new Date("2026-12-22T14:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000402",
      shipmentId: ship4.id,
      hubName: "Alamat Pembeli Tangerang Selatan",
      status: "DELIVERED",
      weightGrams: 750,
      recordedAt: new Date("2026-12-23T13:30:00Z"),
    },

    // ORD-005 OUTBOUND (JNE005DEMO): 450g utuh sampai pembeli
    {
      id: "33333333-3333-4333-8333-000000000501",
      shipmentId: ship5Out.id,
      hubName: "Drop Point Bandung",
      status: "PICKED_UP",
      weightGrams: 450,
      recordedAt: new Date("2026-12-19T15:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000502",
      shipmentId: ship5Out.id,
      hubName: "Alamat Pembeli Jakarta",
      status: "DELIVERED",
      weightGrams: 450,
      recordedAt: new Date("2026-12-20T16:00:00Z"),
    },

    // ORD-005 RETURN (RET005DEMO): pembeli kirim balik cuma seberat 180g!
    {
      id: "33333333-3333-4333-8333-000000000503",
      shipmentId: ship5Ret.id,
      hubName: "Drop Point Jakarta (Retur Pembeli)",
      status: "PICKED_UP",
      weightGrams: 180,
      recordedAt: new Date("2026-12-21T13:00:00Z"),
    },
    {
      id: "33333333-3333-4333-8333-000000000504",
      shipmentId: ship5Ret.id,
      hubName: "Gudang Penjual Bandung",
      status: "DELIVERED",
      weightGrams: 180,
      recordedAt: new Date("2026-12-23T09:45:00Z"),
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
    `Berhasil seed ${itemsToSeed.length} item pesanan, ${messagesToSeed.length} pesan chat, ${seededShipments.length} pengiriman, dan ${checkpointsToSeed.length} checkpoint kurir.`
  );

  return {
    allOrderIds: seededOrders.map((o) => o.id),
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
    ord004: {
      orderId: ord4.id,
      keyboardItemId: "11111111-1111-4111-8111-000000000401",
    },
    ord005: {
      orderId: ord5.id,
      jacketItemId: "11111111-1111-4111-8111-000000000501",
    },
  };
}
