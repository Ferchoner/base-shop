import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../../platform/config/environment.js';
import { parseDuration } from '../../platform/config/duration.js';
import { CatalogModule } from '../catalog/index.js';
import { GeoModule } from '../geo/index.js';
import { IdentityAccessModule } from '../identity-access/index.js';
import { InventoryModule } from '../inventory/index.js';
import { PaymentsModule } from '../payments/index.js';
import { PricingModule } from '../pricing/index.js';
import { PromotionsModule } from '../promotions/index.js';
import { ShippingModule } from '../shipping/index.js';
import { ShoppingModule } from '../shopping/index.js';
import {
  CheckoutCarts,
  CheckoutCatalog,
  CheckoutCustomers,
  CheckoutPrices,
  CheckoutPromotions,
  OrderCoupons,
  CheckoutShipping,
  OrderStock,
  ShippingLocations,
} from './application/checkout-ports.js';
import { Checkout } from './application/checkout.use-case.js';
import { StaffCheckout } from './application/staff-checkout.use-case.js';
import {
  AccessTokenCleanup,
  SpentAccessTokens,
} from './application/access-token-cleanup.js';
import {
  ORDER_ACCESS_LINK_TTL_SECONDS,
  OrderAccessLinks,
} from './application/order-access-links.js';
import { OrderAnonymizations } from './application/order-anonymizations.use-case.js';
import {
  PERSONAL_DATA_RETENTION,
  PersonalDataRetention,
} from './application/personal-data-retention.js';
import { BlockedOrderData } from './application/blocked-order-data.js';
import { OrderExpiry } from './application/order-expiry.use-case.js';
import { OrderLifecycle } from './application/order-lifecycle.use-case.js';
import { OrderPaymentRequests } from './application/order-payment-requests.use-case.js';
import { OrderReader } from './application/order-reader.js';
import { OrderReorders } from './application/order-reorders.use-case.js';
import { OrderRestocks } from './application/order-restocks.use-case.js';
import { OrderingFacade } from './application/ordering.facade.js';
import {
  SALE_RELEASE_WINDOW_SECONDS,
  StoreSaleHolds,
} from './application/store-sale-holds.use-case.js';
import { OrderingQueries } from './application/ordering.queries.js';
import { OrderPayments } from './application/payment-ports.js';
import { ReorderCarts } from './application/reorder-ports.js';
import { PlacementResponses } from './application/placement-responses.js';
import { OrderShipments } from './application/shipment-ports.js';
import { OrderWarehouses } from './application/warehouse-ports.js';
import {
  STORE_PROFILE,
  type StoreProfile,
} from './application/store-profile.js';
import { VAT_RATE_BP } from './application/vat-rate.js';
import { OrderAccessTokenRepository } from './domain/order-access-token.js';
import { OrderRepository } from './domain/order.repository.js';
import {
  CatalogFacadeCheckoutCatalog,
  CatalogFacadeSalesCatalog,
  GeoShippingLocations,
  IdentityFacadeCheckoutCustomers,
  InventoryFacadeOrderStock,
  InventoryFacadeOrderWarehouses,
  PaymentsFacadeOrderPayments,
  PricingFacadeCheckoutPrices,
  PromotionsFacadeCheckoutPromotions,
  PromotionsFacadeOrderCoupons,
  ShippingFacadeCheckoutShipping,
  ShippingFacadeOrderShipments,
  ShoppingFacadeCheckoutCarts,
  ShoppingFacadeReorderCarts,
} from './infrastructure/facade-adapters.js';
import { AccessTokenCleanupJob } from './infrastructure/access-token-cleanup.job.js';
import { IdempotencyPlacementResponses } from './infrastructure/idempotency-placement-responses.js';
import { OrderAccessRequestedHandler } from './infrastructure/order-access-requested.event-handler.js';
import { OrderExpiryJob } from './infrastructure/order-expiry.job.js';
import { PaymentCapturedHandler } from './infrastructure/payment-captured.event-handler.js';
import { PersonalDataRetentionJob } from './infrastructure/personal-data-retention.job.js';
import { PrismaOrderAccessTokenRepository } from './infrastructure/prisma-order-access-token.repository.js';
import { PrismaOrderRepository } from './infrastructure/prisma-order.repository.js';
import { PrismaSpentAccessTokens } from './infrastructure/prisma-spent-access-tokens.js';
import { RefundCompletedHandler } from './infrastructure/refund-completed.event-handler.js';
import { ShipmentDeliveredHandler } from './infrastructure/shipment-delivered.event-handler.js';
import { ShipmentDispatchedHandler } from './infrastructure/shipment-dispatched.event-handler.js';
import { ShipmentReturnedHandler } from './infrastructure/shipment-returned.event-handler.js';
import { PrismaOrderingQueries } from './infrastructure/prisma-ordering.queries.js';
import { CashClosings } from './application/cash-closings.use-case.js';
import {
  CountClassSuggester,
  SalesCatalog,
} from './application/count-class-suggestions.js';
import { CashClosingRepository } from './domain/cash-closing.repository.js';
import { PrismaCashClosingRepository } from './infrastructure/prisma-cash-closing.repository.js';
import { AdminOrdersController } from './presentation/admin-orders.controller.js';
import { AdminStoreProfileController } from './presentation/admin-store-profile.controller.js';
import { AdminCashClosingsController } from './presentation/admin-cash-closings.controller.js';
import { CheckoutController } from './presentation/checkout.controller.js';
import { MeCheckoutController } from './presentation/me-checkout.controller.js';
import { MeOrdersController } from './presentation/me-orders.controller.js';
import { OrdersController } from './presentation/orders.controller.js';

/**
 * Ordering bounded context (ADR-0004). Wires its layers; see docs/ARCHITECTURE.md. It uses Shopping, Catalog,
 * Pricing, Promotions, Inventory, Shipping, Identity & Access, Geo and Payments through their facades, and none of
 * them uses Ordering, so they never form a cycle (ADR-0132, ADR-0134, ADR-0168). Its own facade is for Notifications, which only reads
 * the order for its emails (ADR-0143), and for Privacy, which anonymizes the orders of a buyer (ADR-0145).
 */
@Module({
  imports: [
    ShoppingModule,
    CatalogModule,
    PricingModule,
    InventoryModule,
    ShippingModule,
    IdentityAccessModule,
    GeoModule,
    PaymentsModule,
    PromotionsModule,
  ],
  controllers: [
    CheckoutController,
    MeCheckoutController,
    OrdersController,
    MeOrdersController,
    AdminOrdersController,
    AdminStoreProfileController,
    AdminCashClosingsController,
  ],
  providers: [
    {
      provide: VAT_RATE_BP,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        config.get('VAT_RATE_BP', { infer: true }),
    },
    {
      provide: STORE_PROFILE,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<EnvironmentVariables, true>,
      ): StoreProfile => ({
        name: config.get('STORE_NAME', { infer: true }),
        address: config.get('STORE_ADDRESS', { infer: true }) ?? null,
        taxId: config.get('STORE_TAX_ID', { infer: true }) ?? null,
        phone: config.get('STORE_PHONE', { infer: true }) ?? null,
        ticketFooter: config.get('TICKET_FOOTER', { infer: true }),
      }),
    },
    {
      provide: PERSONAL_DATA_RETENTION,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => ({
        enabled: config.get('PERSONAL_DATA_RETENTION_ENABLED', { infer: true }),
        operationalMonths: config.get('PERSONAL_DATA_OPERATIONAL_MONTHS', {
          infer: true,
        }),
        blockedMonths: config.get('PERSONAL_DATA_BLOCKED_MONTHS', {
          infer: true,
        }),
      }),
    },
    {
      provide: SALE_RELEASE_WINDOW_SECONDS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        parseDuration(config.get('RESERVATION_TTL', { infer: true })),
    },
    StoreSaleHolds,
    {
      provide: ORDER_ACCESS_LINK_TTL_SECONDS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        parseDuration(config.get('ORDER_ACCESS_LINK_TTL', { infer: true })),
    },
    Checkout,
    StaffCheckout,
    OrderLifecycle,
    OrderExpiry,
    OrderExpiryJob,
    OrderPaymentRequests,
    OrderReader,
    CashClosings,
    CountClassSuggester,
    OrderReorders,
    OrderRestocks,
    BlockedOrderData,
    OrderAnonymizations,
    OrderAccessLinks,
    OrderAccessRequestedHandler,
    AccessTokenCleanup,
    AccessTokenCleanupJob,
    OrderingFacade,
    PaymentCapturedHandler,
    RefundCompletedHandler,
    ShipmentDispatchedHandler,
    ShipmentDeliveredHandler,
    ShipmentReturnedHandler,
    PersonalDataRetention,
    PersonalDataRetentionJob,
    { provide: OrderRepository, useClass: PrismaOrderRepository },
    { provide: CashClosingRepository, useClass: PrismaCashClosingRepository },
    {
      provide: OrderAccessTokenRepository,
      useClass: PrismaOrderAccessTokenRepository,
    },
    { provide: SpentAccessTokens, useClass: PrismaSpentAccessTokens },
    { provide: OrderingQueries, useClass: PrismaOrderingQueries },
    { provide: CheckoutCarts, useClass: ShoppingFacadeCheckoutCarts },
    { provide: CheckoutCatalog, useClass: CatalogFacadeCheckoutCatalog },
    { provide: SalesCatalog, useClass: CatalogFacadeSalesCatalog },
    { provide: CheckoutPrices, useClass: PricingFacadeCheckoutPrices },
    {
      provide: CheckoutPromotions,
      useClass: PromotionsFacadeCheckoutPromotions,
    },
    { provide: OrderCoupons, useClass: PromotionsFacadeOrderCoupons },
    { provide: OrderStock, useClass: InventoryFacadeOrderStock },
    { provide: CheckoutShipping, useClass: ShippingFacadeCheckoutShipping },
    { provide: CheckoutCustomers, useClass: IdentityFacadeCheckoutCustomers },
    { provide: ShippingLocations, useClass: GeoShippingLocations },
    { provide: OrderPayments, useClass: PaymentsFacadeOrderPayments },
    { provide: ReorderCarts, useClass: ShoppingFacadeReorderCarts },
    { provide: OrderShipments, useClass: ShippingFacadeOrderShipments },
    { provide: OrderWarehouses, useClass: InventoryFacadeOrderWarehouses },
    { provide: PlacementResponses, useClass: IdempotencyPlacementResponses },
  ],
  exports: [OrderingFacade],
})
export class OrderingModule {}
