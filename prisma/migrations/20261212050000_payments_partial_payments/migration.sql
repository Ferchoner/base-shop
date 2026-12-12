-- A manual payment can be collected in parts (T-198, ADR-0174): each partial payment is a CAPTURED attempt with
-- what it collected, and the payment stays PENDING until they add up to its amount.
ALTER TABLE "payment_attempts" ADD COLUMN "amount" INTEGER;

-- Before, a payment was captured at once (BR-PAY-03): its only CAPTURED attempt collected all of it.
UPDATE "payment_attempts" AS a
SET "amount" = p."amount"
FROM "payments" AS p
WHERE a."payment_id" = p."id" AND a."status" = 'CAPTURED';

-- Only a captured attempt collects money, and always some.
ALTER TABLE "payment_attempts"
  ADD CONSTRAINT "payment_attempts_amount_check" CHECK (
    CASE WHEN "status" = 'CAPTURED' THEN "amount" IS NOT NULL AND "amount" > 0 ELSE "amount" IS NULL END
  );

-- The cash closing counts each partial payment on the day it came in.
CREATE INDEX "payment_attempts_created_at_idx" ON "payment_attempts"("created_at");
