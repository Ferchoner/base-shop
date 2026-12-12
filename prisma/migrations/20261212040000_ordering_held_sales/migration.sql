-- Held sales (T-184, ADR-0174): an unpaid sale of the store that a work order that is open holds waits for its payment
-- with no deadline, so the expiration job leaves it alone. Releasing it gives it a new deadline.
-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "held_at" TIMESTAMPTZ(3);

-- The unpaid sales that a work order that is open already has are held from now on.
UPDATE "orders" AS o
   SET "held_at" = now()
  FROM "work_order_sales" AS s
  JOIN "work_orders" AS w ON w."id" = s."work_order_id"
 WHERE s."order_id" = o."id"
   AND o."status" = 'PENDING_PAYMENT'
   AND o."fulfillment" = 'IN_STORE'
   AND w."status" NOT IN ('DELIVERED', 'CANCELLED');
