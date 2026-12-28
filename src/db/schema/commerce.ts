import {
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import {
  orderStatusEnum,
  shipmentDirectionEnum,
  shipmentStatusEnum,
  userRoleEnum,
} from "./enums";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: userRoleEnum("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  storeName: text("store_name"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderCode: text("order_code").notNull().unique(),
  buyerId: uuid("buyer_id")
    .notNull()
    .references(() => users.id),
  sellerId: uuid("seller_id")
    .notNull()
    .references(() => users.id),
  status: orderStatusEnum("status").notNull().default("DELIVERED"),
  totalAmount: integer("total_amount").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const orderItems = pgTable("order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productName: text("product_name").notNull(),
  variant: text("variant"),
  qty: integer("qty").notNull(),
  unitPrice: integer("unit_price").notNull(),
  unitWeightGrams: integer("unit_weight_grams").notNull(),
  listingSnapshot: jsonb("listing_snapshot")
    .$type<Record<string, unknown>>()
    .notNull(),
});

export const orderMessages = pgTable("order_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  senderId: uuid("sender_id")
    .notNull()
    .references(() => users.id),
  message: text("message").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
});

export const shipments = pgTable("shipments", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  direction: shipmentDirectionEnum("direction").notNull(),
  trackingNumber: text("tracking_number").notNull().unique(),
  courierName: text("courier_name").notNull(),
  packedWeightGrams: integer("packed_weight_grams"),
  status: shipmentStatusEnum("status").notNull().default("PENDING"),
  shippedAt: timestamp("shipped_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
});

export const shipmentCheckpoints = pgTable("shipment_checkpoints", {
  id: uuid("id").defaultRandom().primaryKey(),
  shipmentId: uuid("shipment_id")
    .notNull()
    .references(() => shipments.id, { onDelete: "cascade" }),
  hubName: text("hub_name").notNull(),
  status: text("status").notNull(),
  weightGrams: integer("weight_grams"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
});