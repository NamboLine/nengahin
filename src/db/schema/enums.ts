import { pgEnum } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", [
  "BUYER",
  "SELLER",
  "MODERATOR",
]);

export const orderStatusEnum = pgEnum("order_status", [
  "DELIVERED",
  "IN_DISPUTE",
  "RETURN_IN_TRANSIT",
  "REFUNDED",
  "COMPLETED",
]);

export const shipmentDirectionEnum = pgEnum("shipment_direction", [
  "OUTBOUND",
  "RETURN",
]);

export const shipmentStatusEnum = pgEnum("shipment_status", [
  "PENDING",
  "PICKED_UP",
  "IN_TRANSIT",
  "DELIVERED",
  "LOST",
]);