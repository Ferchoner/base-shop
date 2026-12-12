import type { RouteSecurity } from '../support/route-inventory.js';

/**
 * Every route of the API and how it is protected (T-310, ADR-0153): who may call it, its specific rate limits and
 * whose `Idempotency-Key` it requires. `route-matrix.e2e-spec.ts` compares it with the decorators of the running
 * application, so a new route, or a change in how one is protected, fails until it is reviewed and written here.
 */
export const ROUTE_MATRIX: Record<string, RouteSecurity> = {
  // Authentication (API_SPEC.md §9). Login is limited by its failed attempts, per email and per IP, not by a
  // decorator (ADR-0102).
  'POST /v1/auth/email-verification/confirm': { access: 'public' },
  'POST /v1/auth/email-verification/resend': {
    access: 'public',
    limits: ['email-verification'],
  },
  'POST /v1/auth/login': { access: 'public' },
  'POST /v1/auth/logout': { access: 'account, also with a temporary password' },
  'POST /v1/auth/password-reset/confirm': { access: 'public' },
  'POST /v1/auth/password-reset/request': {
    access: 'public',
    limits: ['password-reset-email', 'password-reset-ip'],
  },
  'POST /v1/auth/refresh': { access: 'public' },
  'POST /v1/auth/register': { access: 'public', limits: ['register'] },

  // The account of the caller, from the token (ADR-0036). Staff cannot buy: the use cases answer 403 `staff-
  // cannot-purchase` (ADR-0055).
  'GET /v1/me': { access: 'account, also with a temporary password' },
  'PATCH /v1/me': { access: 'customer' },
  'GET /v1/me/addresses': { access: 'customer' },
  'POST /v1/me/addresses': { access: 'customer' },
  'DELETE /v1/me/addresses/:addressId': { access: 'customer' },
  'PATCH /v1/me/addresses/:addressId': { access: 'customer' },
  'GET /v1/me/cart': { access: 'account' },
  'POST /v1/me/cart/lines': { access: 'account' },
  'DELETE /v1/me/cart/lines/:variantId': { access: 'account' },
  'PATCH /v1/me/cart/lines/:variantId': { access: 'account' },
  'POST /v1/me/cart/merge': { access: 'account' },
  'POST /v1/me/checkout/quote': { access: 'account' },
  'POST /v1/me/email': { access: 'customer', limits: ['email-verification'] },
  'GET /v1/me/orders': { access: 'customer' },
  'POST /v1/me/orders': {
    access: 'account',
    limits: ['place-order'],
    idempotent: 'user',
  },
  'GET /v1/me/orders/:publicCode': { access: 'customer' },
  'POST /v1/me/orders/:publicCode/payments': {
    access: 'account',
    idempotent: 'user',
  },
  'POST /v1/me/orders/:publicCode/reorder': { access: 'account' },
  'POST /v1/me/password': { access: 'account, also with a temporary password' },

  // Guest carts: the random `cartId` is their only credential, and a cart with an owner answers 404 (ADR-0059).
  'POST /v1/carts': { access: 'public' },
  'GET /v1/carts/:cartId': { access: 'public' },
  'POST /v1/carts/:cartId/lines': { access: 'public' },
  'DELETE /v1/carts/:cartId/lines/:variantId': { access: 'public' },
  'PATCH /v1/carts/:cartId/lines/:variantId': { access: 'public' },

  // Public catalog (API_SPEC.md §11).
  'GET /v1/catalog/brands': { access: 'public' },
  'GET /v1/catalog/categories': { access: 'public' },
  'GET /v1/catalog/products': { access: 'public' },
  'GET /v1/catalog/products/:slug': { access: 'public' },

  // Guest checkout (API_SPEC.md §15).
  'POST /v1/checkout/quote': { access: 'public' },

  // Geographic catalog (API_SPEC.md §10).
  'GET /v1/geo/states': { access: 'public' },
  'GET /v1/geo/states/:stateCode/municipalities': { access: 'public' },

  // Guest orders: the email and the public code travel in the body (ADR-0071), and the payment needs the cart of
  // origin.
  'POST /v1/orders': {
    access: 'public',
    limits: ['place-order', 'place-order-email'],
    idempotent: 'cart',
  },
  'POST /v1/orders/:publicCode/payments': {
    access: 'public',
    idempotent: 'cart',
  },
  'POST /v1/orders/access': { access: 'public', limits: ['guest-order'] },
  'POST /v1/orders/access-links': {
    access: 'public',
    limits: ['order-access-email', 'order-access-ip'],
  },
  'POST /v1/orders/lookup': { access: 'public', limits: ['guest-order'] },
  'POST /v1/orders/reorder': { access: 'public', limits: ['guest-order'] },

  // Retention policy (ADR-0152).
  'GET /v1/privacy/retention-policy': { access: 'public' },

  // Staff: audit, with the permissions of the catalog in code (ADR-0111).
  'GET /v1/admin/audit': { access: ['audit.read'] },

  // Staff: catalog, with the permissions of the catalog in code (ADR-0111).
  'GET /v1/admin/catalog/brands': { access: ['catalog.read'] },
  'POST /v1/admin/catalog/brands': { access: ['catalog.write'] },
  'DELETE /v1/admin/catalog/brands/:brandId': { access: ['catalog.write'] },
  'PATCH /v1/admin/catalog/brands/:brandId': { access: ['catalog.write'] },
  'POST /v1/admin/catalog/brands/:brandId/deactivate': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/brands/:brandId/reactivate': {
    access: ['catalog.write'],
  },
  'GET /v1/admin/catalog/categories': { access: ['catalog.read'] },
  'POST /v1/admin/catalog/categories': { access: ['catalog.write'] },
  'DELETE /v1/admin/catalog/categories/:categoryId': {
    access: ['catalog.write'],
  },
  'PATCH /v1/admin/catalog/categories/:categoryId': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/categories/:categoryId/deactivate': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/categories/:categoryId/reactivate': {
    access: ['catalog.write'],
  },
  'GET /v1/admin/catalog/variants/lookup': { access: ['catalog.read'] },
  'POST /v1/admin/catalog/product-imports': { access: ['catalog.write'] },
  // The count class of several products at once, as the sales suggest it (ADR-0173).
  'PUT /v1/admin/catalog/count-classes': { access: ['catalog.write'] },
  'GET /v1/admin/catalog/products': { access: ['catalog.read'] },
  'POST /v1/admin/catalog/products': { access: ['catalog.write'] },
  'GET /v1/admin/catalog/products/:productId': { access: ['catalog.read'] },
  'PATCH /v1/admin/catalog/products/:productId': { access: ['catalog.write'] },
  // Each draft is a paid call to the Claude API, limited per staff member (ADR-0170).
  'POST /v1/admin/catalog/products/:productId/description-draft': {
    access: ['catalog.write'],
    limits: ['ai-description-draft'],
  },
  'POST /v1/admin/catalog/products/:productId/archive': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/products/:productId/images': {
    access: ['catalog.write'],
  },
  'DELETE /v1/admin/catalog/products/:productId/images/:imageId': {
    access: ['catalog.write'],
  },
  'PATCH /v1/admin/catalog/products/:productId/images/:imageId': {
    access: ['catalog.write'],
  },
  'PUT /v1/admin/catalog/products/:productId/images/order': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/products/:productId/publish': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/products/:productId/reactivate': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/products/:productId/variants': {
    access: ['catalog.write'],
  },
  'PATCH /v1/admin/catalog/products/:productId/variants/:variantId': {
    access: ['catalog.write'],
  },
  'POST /v1/admin/catalog/products/:productId/variants/:variantId/discontinue':
    { access: ['catalog.write'] },
  'POST /v1/admin/catalog/products/:productId/variants/:variantId/reactivate': {
    access: ['catalog.write'],
  },

  // Staff: event-deliveries, with the permissions of the catalog in code (ADR-0111).
  'GET /v1/admin/event-deliveries': { access: ['events.manage'] },
  'POST /v1/admin/event-deliveries/:deliveryId/retry': {
    access: ['events.manage'],
  },
  'POST /v1/admin/event-deliveries/retry': { access: ['events.manage'] },

  // Staff: identity, with the permissions of the catalog in code (ADR-0111).
  'GET /v1/admin/identity/customers': { access: ['customers.read'] },
  'GET /v1/admin/identity/customers/:userId': { access: ['customers.read'] },
  'POST /v1/admin/identity/customers/:userId/anonymize': {
    access: ['customers.manage'],
  },
  'POST /v1/admin/identity/customers/:userId/reactivate': {
    access: ['customers.manage'],
  },
  'POST /v1/admin/identity/customers/:userId/suspend': {
    access: ['customers.manage'],
  },
  'POST /v1/admin/identity/guest-anonymizations': {
    access: ['customers.manage'],
  },
  'GET /v1/admin/identity/permissions': { access: ['staff.manage'] },
  'GET /v1/admin/identity/roles': { access: ['staff.manage'] },
  'POST /v1/admin/identity/roles': { access: ['staff.manage'] },
  'DELETE /v1/admin/identity/roles/:roleId': { access: ['staff.manage'] },
  'GET /v1/admin/identity/roles/:roleId': { access: ['staff.manage'] },
  'PATCH /v1/admin/identity/roles/:roleId': { access: ['staff.manage'] },
  'GET /v1/admin/identity/staff': { access: ['staff.manage'] },
  'POST /v1/admin/identity/staff': { access: ['staff.manage'] },
  'GET /v1/admin/identity/staff/:userId': { access: ['staff.manage'] },
  'POST /v1/admin/identity/staff/:userId/reactivate': {
    access: ['staff.manage'],
  },
  'PUT /v1/admin/identity/staff/:userId/roles': { access: ['staff.manage'] },
  'POST /v1/admin/identity/staff/:userId/suspend': { access: ['staff.manage'] },

  // Staff: inventory, with the permissions of the catalog in code (ADR-0111).
  'POST /v1/admin/inventory/receipt-imports': {
    access: ['inventory.write'],
  },
  'POST /v1/admin/inventory/adjustments': { access: ['inventory.write'] },
  'POST /v1/admin/inventory/receipts': { access: ['inventory.write'] },
  'GET /v1/admin/inventory/stock-items': { access: ['inventory.read'] },
  // Where each product is in a warehouse, set by those who put it on the shelves and count it (ADR-0173).
  'PUT /v1/admin/inventory/locations': { access: ['inventory.count'] },
  'GET /v1/admin/inventory/stock-items/:stockItemId/movements': {
    access: ['inventory.read'],
  },
  // Transfers between warehouses, in one step and cancellable in their first 10 minutes, and loans to show the units,
  // closed with what came back (ADR-0172).
  'GET /v1/admin/inventory/transfers': { access: ['inventory.read'] },
  'POST /v1/admin/inventory/transfers': {
    access: ['inventory.transfer'],
    idempotent: 'user',
  },
  'GET /v1/admin/inventory/transfers/:transferId': {
    access: ['inventory.read'],
  },
  'POST /v1/admin/inventory/transfers/:transferId/cancel': {
    access: ['inventory.transfer'],
  },
  'POST /v1/admin/inventory/transfers/:transferId/close': {
    access: ['inventory.transfer'],
  },
  // Count sheets: opened, reviewed and applied by those who manage the stock, counted blind by those who count it
  // (ADR-0173).
  'GET /v1/admin/inventory/counts': { access: ['inventory.read'] },
  'POST /v1/admin/inventory/counts': { access: ['inventory.write'] },
  'GET /v1/admin/inventory/counts/:countId': { access: ['inventory.read'] },
  'PUT /v1/admin/inventory/counts/:countId/lines/:variantId': {
    access: ['inventory.count'],
  },
  'POST /v1/admin/inventory/counts/:countId/lines/:variantId/recount': {
    access: ['inventory.write'],
  },
  'POST /v1/admin/inventory/counts/:countId/apply': {
    access: ['inventory.write'],
    idempotent: 'user',
  },
  'POST /v1/admin/inventory/counts/:countId/cancel': {
    access: ['inventory.write'],
  },
  'GET /v1/admin/inventory/warehouses': { access: ['inventory.read'] },
  'POST /v1/admin/inventory/warehouses': { access: ['inventory.write'] },
  'PATCH /v1/admin/inventory/warehouses/:warehouseId': {
    access: ['inventory.write'],
  },
  'POST /v1/admin/inventory/warehouses/:warehouseId/deactivate': {
    access: ['inventory.write'],
  },

  // Staff: orders, with the permissions of the catalog in code (ADR-0111). In the physical store, the staff places
  // orders on behalf of a customer, limited per staff member (ADR-0161).
  // The cash closing of each store (ADR-0171).
  'GET /v1/admin/cash-closings': { access: ['cash-closings.read'] },
  'POST /v1/admin/cash-closings': { access: ['cash-closings.manage'] },
  'GET /v1/admin/cash-closings/summary': { access: ['cash-closings.read'] },
  'GET /v1/admin/cash-closings/:closingId': { access: ['cash-closings.read'] },
  'GET /v1/admin/orders': { access: ['orders.read'] },
  // The lines sold at an open price, to know what to add to the catalog (ADR-0171).
  // The count class of each product by its sales of the last 90 days (ADR-0173).
  'GET /v1/admin/orders/count-class-suggestions': { access: ['orders.read'] },
  'GET /v1/admin/orders/open-price-lines': { access: ['orders.read'] },
  'POST /v1/admin/orders': {
    access: ['orders.place'],
    limits: ['admin-place-order'],
    idempotent: 'user',
  },
  'POST /v1/admin/orders/quote': { access: ['orders.place'] },
  'GET /v1/admin/orders/:orderId': { access: ['orders.read'] },
  'POST /v1/admin/orders/:orderId/blocked-data': {
    access: ['orders.read-blocked'],
  },
  'POST /v1/admin/orders/:orderId/cancel': { access: ['orders.manage'] },
  'POST /v1/admin/orders/:orderId/hand-over': { access: ['orders.place'] },
  'POST /v1/admin/orders/:orderId/manual-capture': {
    access: ['payments.manage'],
  },
  'POST /v1/admin/orders/:orderId/partial-payments': {
    access: ['payments.manage'],
    idempotent: 'user',
  },
  'POST /v1/admin/orders/:orderId/reorder': { access: ['orders.manage'] },
  'POST /v1/admin/orders/:orderId/restocks': {
    access: ['inventory.write'],
    idempotent: 'user',
  },
  'POST /v1/admin/orders/:orderId/retry-fulfillment': {
    access: ['orders.manage'],
  },

  // Staff: payments, with the permissions of the catalog in code (ADR-0111).
  // Staff: the data of the store for the ticket of an order (ADR-0163).
  'GET /v1/admin/store-profile': { access: ['orders.read'] },

  'GET /v1/admin/payments': { access: ['orders.read'] },
  'GET /v1/admin/payments/:paymentId': { access: ['orders.read'] },
  'POST /v1/admin/payments/:paymentId/refunds/manual': {
    access: ['payments.manage'],
  },

  // Staff: the settings of payments; changing them is reserved to the superadmin role (ADR-0162).
  'GET /v1/admin/payment-settings': { access: ['orders.read'] },
  'PUT /v1/admin/payment-settings': { access: ['payments.configure'] },

  // Staff: pricing, with the permissions of the catalog in code (ADR-0111).
  'GET /v1/admin/pricing/price-lists': { access: ['pricing.read'] },
  'POST /v1/admin/pricing/price-lists/:priceListId/imports': {
    access: ['pricing.write'],
  },
  'GET /v1/admin/pricing/price-lists/:priceListId/variants/:variantId/periods':
    { access: ['pricing.read'] },
  'POST /v1/admin/pricing/price-lists/:priceListId/variants/:variantId/periods':
    { access: ['pricing.write'] },
  'DELETE /v1/admin/pricing/price-lists/:priceListId/variants/:variantId/periods/:periodId':
    { access: ['pricing.write'] },

  // Staff: shipping, with the permissions of the catalog in code (ADR-0111).
  'GET /v1/admin/shipping/method': { access: ['shipping.manage'] },
  'PUT /v1/admin/shipping/method': { access: ['shipping.configure'] },
  'GET /v1/admin/shipping/shipments': { access: ['shipping.manage'] },
  'GET /v1/admin/shipping/shipments/:shipmentId': {
    access: ['shipping.manage'],
  },
  'PATCH /v1/admin/shipping/shipments/:shipmentId': {
    access: ['shipping.manage'],
  },
  'POST /v1/admin/shipping/shipments/:shipmentId/deliver': {
    access: ['shipping.manage'],
  },
  'POST /v1/admin/shipping/shipments/:shipmentId/delivery-failure': {
    access: ['shipping.manage'],
  },
  'POST /v1/admin/shipping/shipments/:shipmentId/dispatch': {
    access: ['shipping.manage'],
  },
  'POST /v1/admin/shipping/shipments/:shipmentId/return': {
    access: ['shipping.manage'],
  },

  // Staff: work orders, the service notes of the physical store (ADR-0165, ADR-0166). Receiving equipment asks for
  // an idempotency key, so a repeated request never prints two folios.
  'GET /v1/admin/work-orders': { access: ['work-orders.read'] },
  'POST /v1/admin/work-orders': {
    access: ['work-orders.manage'],
    idempotent: 'user',
  },
  'GET /v1/admin/work-orders/:workOrderId': { access: ['work-orders.read'] },
  'PATCH /v1/admin/work-orders/:workOrderId': {
    access: ['work-orders.manage'],
  },
  'POST /v1/admin/work-orders/:workOrderId/status': {
    access: ['work-orders.manage'],
  },
  // The counter sales that pay for a work order, and the data of its service note (ADR-0167).
  'POST /v1/admin/work-orders/:workOrderId/sales': {
    access: ['work-orders.manage'],
  },
  'DELETE /v1/admin/work-orders/:workOrderId/sales/:orderId': {
    access: ['work-orders.manage'],
  },
  // Collecting what a work order still owes takes both permissions (ADR-0174).
  'POST /v1/admin/work-orders/:workOrderId/sales/payment': {
    access: ['work-orders.manage', 'payments.manage'],
  },
  'GET /v1/admin/work-orders/:workOrderId/service-note': {
    access: ['work-orders.read'],
  },
  // The personal data of a work order: reading it once blocked, and anonymizing a work order of a customer without
  // an account (ADR-0167).
  'POST /v1/admin/work-orders/:workOrderId/blocked-data': {
    access: ['work-orders.read-blocked'],
  },
  'POST /v1/admin/work-orders/:workOrderId/anonymize': {
    access: ['customers.manage'],
  },

  // Staff: promotions (ADR-0168). The Vendedor role reads them, to know what to offer; only the Administrador role
  // manages them.
  'GET /v1/admin/promotions': { access: ['promotions.read'] },
  'POST /v1/admin/promotions': { access: ['promotions.manage'] },
  'GET /v1/admin/promotions/:promotionId': { access: ['promotions.read'] },
  'PATCH /v1/admin/promotions/:promotionId': {
    access: ['promotions.manage'],
  },
  'POST /v1/admin/promotions/:promotionId/end': {
    access: ['promotions.manage'],
  },
};
