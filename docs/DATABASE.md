# DATABASE — Modelo de datos

**Estado del diseño: APROBADO (ADR-0066, T-004, 2026-09-25).** Implementado en la primera migración, `prisma/migrations/20260927000000_init` (T-110, ADR-0091).

Fuentes: `REQUIREMENTS.md`, `BUSINESS_RULES.md`, `DOMAIN_MODEL.md`, ADR-0001 a ADR-0066 y los ADR que modifican el modelo después de su aprobación (ADR-0076, ADR-0078, ADR-0079, ADR-0081, ADR-0083).

---

## 1. Motor, ORM y convenciones

| Tema | Definición | Fuente |
|---|---|---|
| Motor | PostgreSQL 18, una base de datos y un esquema | ADR-0006, ADR-0025 |
| ORM | Prisma 7; `@prisma/client` solo en Infrastructure; esquema dividido en archivos por contexto en `prisma/schema/` | ADR-0003, ADR-0006, ADR-0091 |
| Nombres | Tablas y columnas en `snake_case` y plural para tablas; los modelos de Prisma usan `camelCase` con `@map` | ADR-0066 |
| Identificadores | `uuid` generado por la aplicación con `newId()` (UUIDv7, ordenable por tiempo) o, donde el identificador funciona como credencial (`carts.id`), con `newCredentialId()` (UUIDv4) | ADR-0059, ADR-0066, ADR-0094 |
| Dinero | `integer` en centavos, siempre con moneda `MXN` (máximo representable: 21,474,836.47 por campo) | ADR-0007, ADR-0066 |
| Tasas | `integer` en puntos base (16% = 1600) | ADR-0027, ADR-0066 |
| Fechas | `timestamptz(3)` en UTC | ADR-0036 |
| Estados | Tipos `enum` de PostgreSQL gestionados por Prisma | ADR-0066 |
| Snapshots y opciones | `jsonb` validado por el dominio (dirección en órdenes y envíos, opciones de variante) | ADR-0066 |
| Timestamps | `created_at` y `updated_at` en toda tabla mutable; solo `created_at` (u `occurred_at`) en tablas append-only | ADR-0066 |
| Bloqueo optimista | Columna `version integer NOT NULL DEFAULT 1` en aggregates editables | ADR-0033 |

### Integridad entre contextos (ADR-0005)

- Llaves foráneas solo **dentro** de cada contexto.
- Entre contextos se guarda el ID sin FK; en los diagramas se marca como referencia lógica.
- Excepción: el catálogo geográfico del INEGI es dato de referencia que nunca se borra (los municipios retirados se marcan inactivos, ADR-0057), así que las tablas que lo usan tienen FK hacia él.

### Extensiones de PostgreSQL

| Extensión | Uso | Fuente |
|---|---|---|
| `unaccent` | Búsqueda del catálogo sin acentos | ADR-0060 |
| `btree_gist` | Restricción de exclusión para impedir periodos de precio superpuestos | ADR-0066 |

---

## 2. Mapa de tablas

| Contexto | Tablas |
|---|---|
| Identity & Access | `users`, `roles`, `user_roles`, `role_permissions`, `customer_addresses`, `refresh_tokens`, `email_verification_tokens`, `password_reset_tokens` |
| Catalog | `brands`, `categories`, `products`, `product_categories`, `product_variants`, `product_images` |
| Pricing | `price_lists`, `variant_prices`, `price_periods` |
| Inventory | `warehouses`, `stock_items`, `stock_movements`, `reservations`, `reservation_lines`, `stock_receipt_imports`, `stock_transfers`, `stock_transfer_lines`, `stock_counts`, `stock_count_lines` |
| Shopping | `carts`, `cart_lines` |
| Ordering | `orders`, `order_lines`, `order_status_history`, `order_access_tokens`, `cash_closings` |
| Payments | `payments`, `payment_attempts`, `refunds`, `processed_webhook_events`, `payment_settings` |
| Shipping | `shipping_methods`, `shipments`, `shipment_items` |
| Work Orders | `work_orders`, `work_order_status_history`, `work_order_sales` |
| Promotions | `promotions`, `promotion_targets` |
| Transversal | `audit_logs`, `idempotency_keys`, `domain_events`, `event_deliveries`, `geo_states`, `geo_municipalities` |

**Correspondencia con los nombres solicitados:**

| Nombre solicitado | Tabla del modelo | Motivo |
|---|---|---|
| users, roles | `users`, `roles`, `user_roles` | — |
| permissions | `role_permissions` | El catálogo de permisos vive en código (ADR-0017, ADR-0043); solo se guardan asignaciones |
| products, categories, product_variants | `products`, `categories`, `product_categories`, `product_variants` | Un producto puede estar en varias categorías |
| inventory | `stock_items`, `reservations`, `reservation_lines` | Existencias y reservas son aggregates distintos (ADR-0011) |
| inventory_movements | `stock_movements` | — |
| carts, cart_items | `carts`, `cart_lines` | — |
| orders, order_items | `orders`, `order_lines`, `order_status_history` | — |
| addresses | `customer_addresses` | Las direcciones de órdenes y envíos son snapshots `jsonb` |
| payments | `payments`, `payment_attempts`, `refunds`, `processed_webhook_events` | — |
| promotions | `promotions`, `promotion_targets` | Desde la versión 1.7 (ADR-0168); `orders.discount_total` existe desde el inicio (ADR-0018) |
| audit_logs | `audit_logs` | — |

---

## 3. Identity & Access

### 3.1 `users`

**Propósito:** cuentas de clientes y staff (ADR-0043).

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK (UUIDv7) |
| type | enum `user_type` (CUSTOMER, STAFF) | No | BR-USR-08 |
| email | text | Sí | Normalizado en minúsculas; `NULL` solo en clientes anonimizados |
| first_names | text | Sí | `NULL` en anonimizados |
| last_names | text | Sí | `NULL` en anonimizados |
| password_hash | text | Sí | Argon2id; `NULL` en anonimizados |
| status | enum `user_status` (ACTIVE, SUSPENDED, ANONYMIZED) | No | Default ACTIVE |
| email_verified_at | timestamptz(3) | Sí | Solo relevante para clientes (ADR-0044) |
| must_change_password | boolean | No | Default false; true al crear o reactivar staff con contraseña temporal (ADR-0076) |
| password_changed_at | timestamptz(3) | Sí | — |
| last_login_at | timestamptz(3) | Sí | — |
| last_active_at | timestamptz(3) | No | Default `now()`. Registrarse, iniciar sesión o renovar la sesión, a lo más una vez al día (ADR-0152) |
| suspended_at, anonymized_at | timestamptz(3) | Sí | — |
| privacy_notice_version | text | Sí | Versión del aviso de privacidad presentada al registrarse (ADR-0067); `NULL` en staff |
| version | integer | No | Bloqueo optimista |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** `UNIQUE (email)` (los `NULL` no chocan, lo que libera el email de un anonimizado, ADR-0038). `CHECK (status = 'ANONYMIZED' OR (email IS NOT NULL AND password_hash IS NOT NULL AND first_names IS NOT NULL AND last_names IS NOT NULL))`. `CHECK (type = 'CUSTOMER' OR status <> 'ANONYMIZED')` (el staff nunca se anonimiza, BR-USR-06).
- **Índices:** único por `email`; `(type, status)` para listados administrativos; `(type, last_active_at)` para las cuentas inactivas (ADR-0152).
- **Integridad:** nunca se borra (ADR-0038). "Clientes sin roles" y "no quitar el último superadministrador" se validan en la aplicación (BR-USR-03, BR-USR-08).
- **Implementado en T-132 (ADR-0145):**
  - la anonimización deja en `NULL` email, nombres, apellidos, `password_hash` y `email_verified_at`, y pone `anonymized_at`, en un `UPDATE … WHERE version = …`;
  - en la misma transacción borra los `refresh_tokens`, `email_verification_tokens`, `password_reset_tokens` y `customer_addresses` del cliente;
  - el checkout lee al cliente con `SELECT … FOR SHARE`, que choca con ese `UPDATE`: la orden y la anonimización del mismo cliente se esperan.
- **Implementado en T-232 parte b (ADR-0152):**
  - la migración `20261004210000_identity_last_active_at` agrega `last_active_at`, la llena con `GREATEST(last_login_at, created_at)` y crea su índice;
  - renovar la sesión la actualiza con `UPDATE … WHERE last_active_at <= ahora - 1 día`, sin cambiar `version`;
  - el job busca hasta 1,000 clientes sin anonimizar con `last_active_at <= corte`, por `last_active_at` y luego `id`, y bloquea cada uno con `SELECT … FOR UPDATE` que repite las condiciones: un cliente activo mientras tanto ya no las cumple.

### 3.2 `roles`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| name | text | No | `UNIQUE` |
| description | text | Sí | — |
| is_superadmin | boolean | No | Default false; marca el rol protegido por BR-USR-03 |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Integridad:** se borra solo sin usuarios asignados (BR-USR-07), garantizado por la FK `RESTRICT` de `user_roles`.

### 3.3 `user_roles`

| Campo | Tipo | Notas |
|---|---|---|
| user_id | uuid | PK compuesta; FK → `users.id` `RESTRICT` |
| role_id | uuid | PK compuesta; FK → `roles.id` `RESTRICT` |
| assigned_at | timestamptz(3) | — |
| assigned_by | uuid | ID del staff (sin FK, dato de auditoría) |

- **Índices:** PK `(user_id, role_id)`; índice por `role_id`.

### 3.4 `role_permissions`

| Campo | Tipo | Notas |
|---|---|---|
| role_id | uuid | PK compuesta; FK → `roles.id` `CASCADE` (al borrar un rol vacío se borran sus asignaciones) |
| permission_code | text | PK compuesta; validado contra el catálogo en código (BR-USR-04) |

### 3.5 `customer_addresses`

**Propósito:** libreta de direcciones del cliente (ADR-0057).

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| user_id | uuid | No | FK → `users.id` `RESTRICT` |
| recipient_name | text | No | Nombre completo de quien recibe |
| phone | char(10) | No | `CHECK (phone ~ '^[0-9]{10}$')` |
| street | text | No | — |
| exterior_number | text | No | Admite "S/N" |
| interior_number | text | Sí | — |
| neighborhood | text | No | Colonia |
| postal_code | char(5) | No | `CHECK (postal_code ~ '^[0-9]{5}$')` |
| state_code | char(2) | No | FK → `geo_states.code` |
| municipality_code | char(5) | No | FK → `geo_municipalities.code` |
| city | text | Sí | — |
| references | text | Sí | Entre calles |
| is_default | boolean | No | Default false |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** índice único parcial `(user_id) WHERE is_default` (una predeterminada por cliente). La pertenencia del municipio al estado y el máximo de 10 direcciones se validan en la aplicación, dentro de una transacción que bloquea la fila del usuario (BR-ADR-02, BR-ADR-04). Los nombres de estado y municipio se obtienen del catálogo geográfico; los snapshots de órdenes y envíos guardan clave y nombre (ADR-0057).
- **Índices:** `(user_id)`.
- **Integridad:** borrado físico (ADR-0038); las órdenes guardan su propio snapshot.

### 3.6 Tokens

| Tabla | Campos principales | Restricciones e índices | Retención |
|---|---|---|---|
| `refresh_tokens` | id, user_id (FK `RESTRICT`), session_id (uuid), token_hash (text), expires_at, revoked_at, replaced_by_id, created_at | `UNIQUE (token_hash)`; índices `(user_id)`, `(session_id)` | Se borran 30 días después de vencer o revocarse (ADR-0029) |
| `email_verification_tokens` | id, user_id (FK), email (al que se envió), token_hash, expires_at, used_at, invalidated_at, created_at | `UNIQUE (token_hash)`; índice `(user_id)` | Se borran al vencer o usarse (limpieza diaria) |
| `password_reset_tokens` | id, user_id (FK), token_hash, expires_at, used_at, invalidated_at, created_at | `UNIQUE (token_hash)`; índice `(user_id)` | Se borran al vencer o usarse (limpieza diaria, ADR-0056) |

Todos guardan solo el hash del token (ADR-0023, ADR-0056). Son append-only salvo las columnas de uso, revocación e invalidación.

`refresh_tokens` (ADR-0114): guarda el SHA-256 del token. Al renovar, el token anterior queda con `revoked_at` y `replaced_by_id`, y el nuevo pertenece a la misma sesión (`session_id`). Una sesión está activa mientras tenga un token sin revocar y sin vencer. La renovación bloquea la fila del token (`SELECT … FOR UPDATE`) para que dos renovaciones simultáneas corran en serie.

`email_verification_tokens` (ADR-0117): guarda el SHA-256 del token y el email al que se envió el enlace. Un enlace nuevo, o un cambio de email, pone `invalidated_at` en los pendientes de la cuenta; confirmarlo pone `used_at`, con la fila bloqueada.

`password_reset_tokens` (ADR-0118): igual, sin la dirección. Un enlace nuevo o un cambio de email invalida los pendientes; restablecer pone `used_at`, con la fila bloqueada.

---

## 4. Catalog

### 4.1 `brands`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| name | text | No | — |
| slug | text | No | `UNIQUE` |
| status | enum `catalog_status` (ACTIVE, INACTIVE) | No | ADR-0038 |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** índice único sobre `lower(name)`.

### 4.2 `categories`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| parent_id | uuid | Sí | FK → `categories.id` `RESTRICT` |
| name | text | No | — |
| slug | text | No | `UNIQUE` |
| status | enum `catalog_status` | No | — |
| position | integer | No | Orden entre hermanas; default 0 |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** `CHECK (parent_id <> id)`; índice único `(parent_id, lower(name)) NULLS NOT DISTINCT` (PostgreSQL 15 o posterior): sin `NULLS NOT DISTINCT`, dos categorías raíz podrían tener el mismo nombre, porque los `NULL` cuentan como distintos. La ausencia de ciclos se valida en la aplicación al mover (BR-PRD-03), con un bloqueo advisory de transacción que ordena los movimientos simultáneos (ADR-0120). Solo se borra sin productos ni subcategorías (BR-PRD-10), garantizado por las FK `RESTRICT`.
- **Índices:** `(parent_id)`.

### 4.3 `products`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| title | text | No | — |
| slug | text | No | `UNIQUE`; nunca se reutiliza (BR-PRD-09) |
| description | text | Sí | — |
| brand_id | uuid | Sí | FK → `brands.id` `RESTRICT` |
| status | enum `product_status` (DRAFT, PUBLISHED, ARCHIVED) | No | Default DRAFT |
| published_at, archived_at | timestamptz(3) | Sí | `published_at` alimenta el orden "más recientes" (ADR-0060) |
| first_published_at | timestamptz(3) | Sí | Se fija en la primera publicación y no cambia; mientras es `NULL`, SKU y opciones de sus variantes son editables (ADR-0068) |
| store_only | boolean | No | Default `false`. Se vende solo en la tienda física, como un servicio, y nunca en línea (BR-PRD-20, ADR-0165) |
| open_price | boolean | No | Default `false`. Se vende a precio libre en la tienda física (BR-PRD-21, ADR-0171); `CHECK (NOT open_price OR store_only)` (`products_open_price_store_only_check`) |
| count_class | enum `product_count_class` (A, B, C) | Sí | La clase para contarlo (BR-PRD-22, ADR-0173); `NULL` sin clase, que se cuenta como C. Migración `20261108170000_catalog_product_count_class` |
| search_vector | tsvector | Sí | Título (peso A), marca (B) y categorías visibles (C) (ADR-0080); configuración `spanish` sobre el texto sin acentos (`unaccent`); lo recalcula la aplicación en la misma transacción al cambiar esos datos, incluida la visibilidad de sus categorías (ADR-0123) |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Índices:** GIN sobre `search_vector`; `(status, published_at DESC)`; `(brand_id)`.
- **Integridad:** nunca se borra; se archiva (BR-PRD-07).
- **Carga masiva (ADR-0164):** inserta los productos, sus categorías y sus variantes con tres sentencias que reciben arreglos (`unnest`), con las fechas del reloj de la API (ADR-0124).

### 4.4 `product_categories`

| Campo | Tipo | Notas |
|---|---|---|
| product_id | uuid | PK compuesta; FK → `products.id` `CASCADE` |
| category_id | uuid | PK compuesta; FK → `categories.id` `RESTRICT` |

- **Índices:** `(category_id)` para el filtro por categoría.

### 4.5 `product_variants`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| product_id | uuid | No | FK → `products.id` `RESTRICT` |
| sku | text | No | `UNIQUE`; normalizado en mayúsculas; nunca se reutiliza (BR-PRD-09) |
| gtin | varchar(14) | Sí | El código de barras del fabricante, como se capturó (ADR-0163); `CHECK (gtin ~ '^([0-9]{8}\|[0-9]{12,14})$')`. El dígito verificador lo valida la aplicación |
| gtin_key | char(14) | Sí | El GTIN completado con ceros a 14 dígitos, como se comparan; `CHECK (gtin_key IS NOT DISTINCT FROM lpad(gtin, 14, '0'))` |
| options | jsonb | No | Objeto atributo → valor (por ejemplo, talla y color); `{}` si no hay opciones |
| status | enum `variant_status` (ACTIVE, DISCONTINUED) | No | — |
| weight_grams | integer | Sí | `CHECK (weight_grams > 0)` (ADR-0058) |
| length_cm, width_cm, height_cm | numeric(7,1) | Sí | `CHECK (> 0)` cada una |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** índice único parcial `(product_id, options) WHERE status = 'ACTIVE'` (ADR-0076): `jsonb` normaliza el orden de las llaves, así que dos combinaciones iguales entre variantes activas chocan (BR-PRD-02). Las descontinuadas no cuentan, lo que permite corregir una variante descontinuándola y creando otra con las mismas opciones (ADR-0068).
- **GTIN:** índice único parcial `(gtin_key) WHERE status = 'ACTIVE'` (`product_variants_active_gtin_key`, ADR-0163): dos variantes activas de cualquier producto no comparten un GTIN, y una descontinuada deja libre el suyo, como con las opciones (BR-PRD-19). La migración `20261014120000_catalog_variant_gtin` (T-142) agrega las dos columnas, vacías en las variantes que ya existían.
- **Índices:** `(product_id)`.
- **Integridad:** nunca se borra; se descontinúa. SKU y opciones son editables solo mientras el producto no tiene `first_published_at`; GTIN, peso, dimensiones y estado, siempre (ADR-0068, ADR-0163).

### 4.6 `product_images`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| product_id | uuid | No | FK → `products.id` `CASCADE` |
| variant_id | uuid | Sí | FK → `product_variants.id` `SET NULL` |
| storage_key | text | No | `UNIQUE`; ruta relativa (ADR-0024): `products/<productId>/<imageId>.<jpg\|png\|webp>`, elegida por el servidor (ADR-0121) |
| content_type | text | No | `CHECK (content_type IN ('image/jpeg','image/png','image/webp'))` |
| size_bytes | integer | No | `CHECK (size_bytes > 0 AND size_bytes <= 5242880)` |
| alt_text | text | Sí | — |
| position | integer | No | Orden de presentación: consecutivo desde 1; hasta 20 imágenes por producto (ADR-0124) |
| created_at | timestamptz(3) | No | — |

- **Índices:** `(product_id, position)`.
- **Integridad:** borrado físico junto con el archivo (ADR-0038). El límite de tamaño es configurable con `IMAGE_MAX_BYTES`, que solo puede bajarlo: el `CHECK` refleja el máximo, y subirlo exige primero una migración (ADR-0121).

---

## 5. Pricing

### 5.1 `price_lists`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| code | text | No | `UNIQUE` |
| name | text | No | — |
| currency | char(3) | No | `CHECK (currency = 'MXN')` (ADR-0026) |
| priority | integer | No | — |
| is_default | boolean | No | — |
| taxes_included | boolean | No | Default true (ADR-0008) |
| status | enum `catalog_status` | No | — |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** único parcial `(is_default) WHERE is_default` (una sola predeterminada); único parcial `(priority) WHERE status = 'ACTIVE'` (BR-PRC-08); `CHECK (NOT is_default OR status = 'ACTIVE')` (la predeterminada no se desactiva, BR-PRC-06).
- **Lista inicial:** la migración `20260930180000_pricing_default_list` (T-145, ADR-0125) inserta la "Lista general" (`GENERAL`, MXN, IVA incluido, activa y prioridad 0) solo si no existe una predeterminada.

### 5.2 `variant_prices`

**Propósito:** aggregate `VariantPrice`, uno por lista y variante.

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| price_list_id | uuid | FK → `price_lists.id` `RESTRICT` |
| variant_id | uuid | Referencia lógica a Catalog (sin FK) |
| version | integer | Bloqueo optimista |
| created_at, updated_at | timestamptz(3) | — |

- **Restricciones:** `UNIQUE (price_list_id, variant_id)`.
- **Índices:** `(variant_id)`.
- **Uso:** la fila se crea con el primer precio de la variante en la lista. Cada cambio de precios la bloquea (`FOR UPDATE`) e incrementa `version` (ADR-0125). Una carga masiva bloquea las filas de todas sus variantes en una sola consulta, en orden de variante (ADR-0126).

### 5.3 `price_periods`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| variant_price_id | uuid | No | FK → `variant_prices.id` `RESTRICT` |
| amount | integer | No | Centavos, IVA según la lista; `CHECK (amount >= 0)` |
| compare_at_amount | integer | Sí | `CHECK (compare_at_amount IS NULL OR compare_at_amount > amount)` |
| effective_from | timestamptz(3) | No | — |
| effective_to | timestamptz(3) | Sí | `NULL` = sin fin; `CHECK (effective_to IS NULL OR effective_to > effective_from)` |
| created_by | uuid | No | ID del staff (sin FK) |
| created_at | timestamptz(3) | No | — |

- **Restricciones:** `EXCLUDE USING gist (variant_price_id WITH =, tstzrange(effective_from, effective_to, '[)') WITH &&)`: la base de datos impide periodos superpuestos (BR-PRC-01) aunque falle la validación de la aplicación.
- **Índices:** `(variant_price_id, effective_from)`.
- **Integridad:** los periodos iniciados son inmutables salvo su fin (BR-PRC-04). Un precio nuevo cierra el vigente fijando `effective_to`, y cancelar uno programado devuelve su tiempo al anterior (ADR-0125). Los terminados nunca cambian, y los futuros no iniciados se pueden borrar.

---

## 6. Inventory

### 6.1 `warehouses`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| code | text | No | `UNIQUE` |
| name | text | No | — |
| address | jsonb | Sí | Formato de ADR-0057 |
| status | enum `catalog_status` | No | — |
| priority | integer | No | 1 por defecto; 1 es la primera (ADR-0160) |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** `CHECK (priority BETWEEN 1 AND 1000)`. Puede haber varios almacenes activos: cada orden se reserva completa en el primero, por prioridad y luego por código, que la tiene toda (ADR-0160). La migración `20261006120000_inventory_warehouse_priority` quitó el índice único parcial `(status) WHERE status = 'ACTIVE'` de ADR-0081 y dejó con prioridad 1 a los almacenes existentes.
- **Almacén inicial:** la migración `20260930200000_inventory_main_warehouse` (T-160, ADR-0127) inserta "Almacén principal" (`PRINCIPAL`, sin dirección, activo) solo si no existe ningún almacén. `address` guarda los campos de ADR-0057 con los nombres del estado y del municipio.

### 6.2 `stock_items` (inventory)

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| variant_id | uuid | No | Referencia lógica a Catalog |
| warehouse_id | uuid | No | FK → `warehouses.id` `RESTRICT` |
| on_hand | integer | No | Default 0 |
| reserved | integer | No | Default 0 |
| location | varchar(20) | Sí | Dónde está en el almacén (T-165, ADR-0173, BR-INV-18): de 1 a 20 caracteres, sin espacios alrededor; la API la guarda en mayúsculas. Migración `20261108160000_inventory_stock_location` |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** `UNIQUE (variant_id, warehouse_id)`; `CHECK (reserved >= 0 AND reserved <= on_hand)` (BR-INV-01); `stock_items_location_check`: `CHECK (location IS NULL OR (location = btrim(location) AND char_length(location) BETWEEN 1 AND 20))`. El `CHECK` no exige mayúsculas porque algunas letras no pasan igual a mayúsculas en JavaScript y en la base.
- **Índices:** el único cubre la búsqueda por variante; `(warehouse_id, location)`, para las existencias de una ubicación en un almacén.
- **Concurrencia:** sin columna `version`; se actualiza con sentencias condicionales atómicas (sección 12). La fila se crea en el primer cambio de la variante con `INSERT … ON CONFLICT DO NOTHING` (ADR-0127).

### 6.3 `stock_movements` (inventory_movements)

**Propósito:** libro append-only de cambios en `on_hand` (BR-INV-05).

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| stock_item_id | uuid | No | FK → `stock_items.id` `RESTRICT` |
| type | enum `stock_movement_type` (RECEIPT, ADJUSTMENT, SALE, RESTOCK, TRANSFER) | No | SALE al confirmar reserva; RESTOCK al reintegrar (ADR-0052); TRANSFER en cada almacén de un traslado (ADR-0172) |
| quantity | integer | No | Con signo; `CHECK (quantity <> 0)` |
| on_hand_after | integer | No | `CHECK (on_hand_after >= 0)`; facilita la conciliación |
| reason_code | enum `stock_movement_reason` (PHYSICAL_COUNT, DAMAGED, LOSS_OR_THEFT, INTERNAL_USE, DATA_ENTRY_ERROR, OTHER, ORDER_CANCELLED, SHIPMENT_RETURNED, WAREHOUSE_TRANSFER) | Sí | Obligatorio en ADJUSTMENT y RESTOCK; `NULL` en RECEIPT y SALE (ADR-0069) |
| note | text | Sí | Opcional; obligatoria con OTHER |
| order_id | uuid | Sí | Referencia lógica a Ordering (SALE, RESTOCK) |
| order_line_id | uuid | Sí | Referencia lógica a Ordering (RESTOCK) |
| transfer_id | uuid | Sí | FK → `stock_transfers.id` `RESTRICT`; solo en TRANSFER (ADR-0172) |
| count_id | uuid | Sí | FK → `stock_counts.id` `RESTRICT`; el ajuste PHYSICAL_COUNT que aplicó una hoja de conteo (ADR-0173) |
| actor_id | uuid | Sí | Staff o `NULL` si es el sistema |
| created_at | timestamptz(3) | No | — |

- **Restricciones:** `CHECK ((type IN ('ADJUSTMENT','RESTOCK')) = (reason_code IS NOT NULL))`; `CHECK (type <> 'ADJUSTMENT' OR reason_code IN ('PHYSICAL_COUNT','DAMAGED','LOSS_OR_THEFT','INTERNAL_USE','DATA_ENTRY_ERROR','OTHER','WAREHOUSE_TRANSFER'))` (`WAREHOUSE_TRANSFER` desde las migraciones `20261006130000` y `20261006130100`, ADR-0160); `CHECK (type <> 'RESTOCK' OR reason_code IN ('ORDER_CANCELLED','SHIPMENT_RETURNED'))`; `CHECK (reason_code NOT IN ('DAMAGED','LOSS_OR_THEFT','INTERNAL_USE') OR quantity < 0)`; `CHECK (reason_code <> 'OTHER' OR note IS NOT NULL)`; `CHECK (type <> 'RECEIPT' OR quantity > 0)`; `CHECK (type <> 'SALE' OR quantity < 0)`; `CHECK (type <> 'RESTOCK' OR (quantity > 0 AND order_id IS NOT NULL AND order_line_id IS NOT NULL))`; `stock_movements_transfer_check`: `CHECK ((type = 'TRANSFER') = (transfer_id IS NOT NULL) AND (type <> 'TRANSFER' OR quantity <> 0))` (ADR-0172). El valor `TRANSFER` llegó en la migración `20261108140000`, aparte de la que lo usa. `stock_movements_count_check`: `CHECK (count_id IS NULL OR (type = 'ADJUSTMENT' AND reason_code = 'PHYSICAL_COUNT'))` (ADR-0173).
- **Índices:** `(stock_item_id, created_at)`; `(order_line_id) WHERE type = 'RESTOCK'` (tope de reintegro, sección 12); `(transfer_id)`, para los movimientos de un traslado; `(count_id)`, para los de una hoja de conteo.
- **Integridad:** nunca se modifica ni se borra (ADR-0038).
- **Implementado en T-161 (ADR-0142):** un reintegro escribe un RESTOCK por línea con motivo, orden, línea, nota y actor. Antes suma los RESTOCK de cada `order_line_id`, con el índice parcial, y lo vendido cuenta solo si la orden tiene una reserva COMMITTED. Sin migración.

### 6.4 `reservations`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| order_id | uuid | No | Referencia lógica a Ordering |
| status | enum `reservation_status` (ACTIVE, COMMITTED, RELEASED, EXPIRED) | No | BR-INV-03 |
| expires_at | timestamptz(3) | No | Colocación + TTL (`RESERVATION_TTL`, 20 minutos por defecto; ADR-0128) |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** único parcial `(order_id) WHERE status = 'ACTIVE'` (BR-INV-04). La reserva se abre con `INSERT … ON CONFLICT (order_id) WHERE status = 'ACTIVE' DO NOTHING`, así que dos reservas de una orden a la vez abren una sola (ADR-0128).
- **Índices:** ninguno además de la llave primaria y el único parcial por orden. El índice `(expires_at) WHERE status = 'ACTIVE'`, pensado para un job de Inventory, se quitó en el paso 0 del Sprint 5 (migración `20261002120000_inventory_drop_reservation_expiry_index`): el job de vencimiento busca las órdenes por `orders.payment_due_at` y vence la reserva de cada una (ADR-0136).

### 6.5 `reservation_lines`

| Campo | Tipo | Notas |
|---|---|---|
| reservation_id | uuid | PK compuesta; FK → `reservations.id` `CASCADE` |
| stock_item_id | uuid | PK compuesta; FK → `stock_items.id` `RESTRICT` |
| quantity | integer | `CHECK (quantity > 0)` |

### 6.6 `stock_receipt_imports`

Cada archivo de entradas cargado con `POST /v1/admin/inventory/receipt-imports`, para no cargarlo dos veces (T-146 parte b, ADR-0164, BR-INV-15).

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| file_sha256 | char(64) | No | Huella SHA-256 de los bytes del archivo, en hexadecimal en minúsculas; `UNIQUE`; `CHECK (file_sha256 ~ '^[0-9a-f]{64}$')` |
| rows | integer | No | Filas del archivo; `CHECK (rows > 0)` |
| units | integer | No | Unidades recibidas; `CHECK (units > 0)` |
| created_by | uuid | No | Quién lo cargó; referencia lógica a `users` |
| created_at | timestamptz(3) | No | Lo escribe el reloj de la API (ADR-0124) |

- **Uso:** la carga inserta su fila antes que nada en su transacción. Si llega el mismo archivo a la vez, la segunda espera en el índice único y falla cuando la primera confirma; una carga con `dryRun` la deshace.
- **Escrituras de la carga:** crea las existencias que faltan con `INSERT … ON CONFLICT DO NOTHING`, las bloquea en orden ascendente de ID (BR-INV-14), y escribe su `on_hand` y los movimientos con sentencias que reciben arreglos (`unnest`).

### 6.7 `stock_transfers`

Cada traslado de existencias entre dos almacenes (T-163, ADR-0172, BR-INV-16), y cada préstamo para mostrar (T-164, BR-INV-17). Migraciones `20261108140100_inventory_stock_transfers` y, para los préstamos, `20261108150000_inventory_loan_enum_values` (los valores nuevos de los enums, aparte de la que los usa) y `20261108150100_inventory_stock_loans`.

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| number | bigserial | No | `UNIQUE`; el número del folio `T-000123`, o `P-000123` en un préstamo, consecutivo; una transacción que falla deja un hueco |
| kind | enum `stock_transfer_kind` (TRANSFER, LOAN) | No | TRANSFER por defecto |
| from_warehouse_id | uuid | No | FK → `warehouses.id` `RESTRICT`; el origen, en cualquier estado |
| to_warehouse_id | uuid | No | FK → `warehouses.id` `RESTRICT`; el destino, activo al registrarse |
| reason | enum `stock_transfer_reason` (SALE, RESTOCK, OTHER, SHOW, LOAN_RETURN) | No | SHOW en un préstamo; LOAN_RETURN en el regreso de uno |
| note | text | Sí | De 1 a 500 caracteres; obligatoria con OTHER |
| status | enum `stock_transfer_status` (COMPLETED, CANCELLED, OPEN, CLOSED) | No | COMPLETED al registrar un traslado; OPEN al registrar un préstamo, y CLOSED al cerrarlo |
| created_by | uuid | No | Referencia lógica a `users` |
| created_at | timestamptz(3) | No | Lo escribe el reloj de la API (ADR-0124); la cancelación se permite hasta 10 minutos después |
| cancelled_by | uuid | Sí | Referencia lógica a `users` |
| cancelled_at | timestamptz(3) | Sí | — |
| return_by | timestamptz(3) | Sí | Cuándo debe regresar un préstamo |
| closed_by | uuid | Sí | Quién cerró el préstamo; referencia lógica a `users` |
| closed_at | timestamptz(3) | Sí | — |
| loan_id | uuid | Sí | `UNIQUE`; FK → `stock_transfers.id` `RESTRICT`; en el regreso de un préstamo, el préstamo |
| version | integer | No | 1 al registrarse; sube al cancelar o cerrar |
| updated_at | timestamptz(3) | No | — |

- **Restricciones:** `stock_transfers_warehouses_check`: `CHECK (from_warehouse_id <> to_warehouse_id)`; `stock_transfers_note_check`: `CHECK ((note IS NULL OR char_length(note) BETWEEN 1 AND 500) AND (reason <> 'OTHER' OR note IS NOT NULL))`; `stock_transfers_cancelled_check`: `CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL) AND (cancelled_at IS NULL) = (cancelled_by IS NULL))`; `stock_transfers_version_check`: `CHECK (version >= 1)`; `stock_transfers_kind_check`: un préstamo, y solo él, tiene `return_by` y el motivo SHOW, de 5 minutos a 24 horas después de `created_at`, y los estados OPEN, CLOSED o CANCELLED, y un traslado COMPLETED o CANCELLED; `loan_id` va exactamente con LOAN_RETURN; `stock_transfers_closed_check`: `CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL) AND (closed_at IS NULL) = (closed_by IS NULL))`.
- **Índices:** `(created_at)` para el listado; `(from_warehouse_id, created_at)` y `(to_warehouse_id, created_at)` para el filtro por almacén; `(kind, status, return_by)` para los préstamos abiertos y vencidos.
- **Integridad:** nunca se borra. La cancelación y el cierre bloquean la fila (`FOR UPDATE`) y la guardan solo sobre la versión leída; los movimientos contrarios de la cancelación y los del regreso se suman a los del traslado, que no se tocan (BR-INV-13).

### 6.8 `stock_transfer_lines`

| Campo | Tipo | Notas |
|---|---|---|
| transfer_id | uuid | PK compuesta; FK → `stock_transfers.id` `CASCADE` |
| variant_id | uuid | PK compuesta; referencia lógica a Catalog; una variante una vez por traslado |
| quantity | integer | `CHECK (quantity BETWEEN 1 AND 100000)` |
| returned | integer | Lo que regresó de una línea de un préstamo al cerrarlo; `NULL` hasta entonces y en un traslado; `CHECK (returned IS NULL OR returned BETWEEN 0 AND quantity)` |

- **Índices:** `(variant_id)`, para el filtro por variante.

### 6.9 `stock_counts`

Cada hoja de conteo de un almacén (T-166, ADR-0173, BR-INV-19). Migración `20261108170100_inventory_stock_counts`, que crea también `stock_count_lines` y `stock_movements.count_id`.

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| number | bigserial | No | `UNIQUE`; el número del folio `C-000123`, consecutivo; una transacción que falla deja un hueco |
| warehouse_id | uuid | No | FK → `warehouses.id` `RESTRICT`; cualquier almacén, también inactivo |
| filter | jsonb | No | Con lo que se abrió: `location`, `categoryId`, `countClass` o `variantIds` |
| note | text | Sí | De 1 a 500 caracteres |
| status | enum `stock_count_status` (OPEN, APPLIED, CANCELLED) | No | OPEN al abrirse |
| created_by | uuid | No | Referencia lógica a `users` |
| created_at | timestamptz(3) | No | Lo escribe el reloj de la API |
| closed_by | uuid | Sí | Quién la aplicó o la canceló; referencia lógica a `users` |
| closed_at | timestamptz(3) | Sí | — |
| version | integer | No | 1 al abrirse; sube con cada captura, recuento pedido, al aplicar y al cancelar |
| updated_at | timestamptz(3) | No | — |

- **Restricciones:** `stock_counts_note_check`: `CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500)`; `stock_counts_closed_check`: `CHECK ((status = 'OPEN') = (closed_by IS NULL) AND (closed_by IS NULL) = (closed_at IS NULL))`; `stock_counts_version_check`: `CHECK (version >= 1)`.
- **Índices:** `(status, created_at)` y `(warehouse_id, created_at)`, para el listado y sus filtros.
- **Integridad:** nunca se borra. Cada cambio bloquea la fila (`FOR UPDATE`) antes de tocar sus líneas, y las acciones del staff la guardan solo sobre la versión leída.

### 6.10 `stock_count_lines`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| count_id | uuid | No | PK compuesta; FK → `stock_counts.id` `CASCADE` |
| variant_id | uuid | No | PK compuesta; referencia lógica a Catalog |
| warehouse_id | uuid | No | El almacén de su hoja, para el índice único parcial |
| open | boolean | No | Default `true`; `false` cuando su hoja se aplica o se cancela |
| position | integer | No | Su orden en la hoja; `CHECK (position >= 1)` |
| location | varchar(20) | Sí | La ubicación de la existencia al tomar la línea; `CHECK` como `stock_items.location` |
| counted | integer | Sí | Lo contado; `CHECK (counted IS NULL OR counted BETWEEN 0 AND 100000)` |
| expected | integer | Sí | Las físicas al contarla; `CHECK (expected IS NULL OR expected >= 0)` |
| counted_by | uuid | Sí | Referencia lógica a `users` |
| counted_at | timestamptz(3) | Sí | — |
| recount | boolean | No | Default `false`; se pidió volver a contarla |
| outcome | enum `stock_count_outcome` (ADJUSTED, NO_DIFFERENCE, NOT_COUNTED, SKIPPED_RESERVED) | Sí | Lo que hizo aplicar la hoja; `NULL` mientras está abierta |
| movement_id | uuid | Sí | `UNIQUE`; el ajuste de una línea ADJUSTED |

- **Restricciones:** `stock_count_lines_capture_check`: `counted`, `expected`, `counted_by` y `counted_at` van juntos o ninguno; `stock_count_lines_outcome_check`: `CHECK (NOT open OR outcome IS NULL)`; `stock_count_lines_movement_check`: `CHECK ((outcome IS NOT DISTINCT FROM 'ADJUSTED') = (movement_id IS NOT NULL))`; además `counted_check`, `expected_check`, `location_check` y `position_check`.
- **Índices:** `stock_count_lines_open_variant_key`: `UNIQUE (warehouse_id, variant_id) WHERE open`, una variante en una sola hoja abierta por almacén (BR-INV-19). La API agrega las líneas con `ON CONFLICT … DO NOTHING` sobre él, en orden de variante, así que dos hojas que se abren a la vez con la misma variante dejan una y la otra informa cuál la tiene.

---

## 7. Shopping

### 7.1 `carts`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK; **UUIDv4** porque es la credencial del carrito de invitado (ADR-0059) |
| owner_user_id | uuid | Sí | Referencia lógica a Identity; `NULL` = carrito de invitado |
| status | enum `cart_status` (ACTIVE, CHECKED_OUT, MERGED) | No | — |
| merged_into_cart_id | uuid | Sí | FK → `carts.id` `CASCADE` (al borrar un carrito se borran los carritos fusionados en él, ADR-0091); permite la fusión idempotente (ADR-0059) |
| last_activity_at | timestamptz(3) | No | Base de la limpieza de 30 días (BR-CRT-06) |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** único parcial `(owner_user_id) WHERE status = 'ACTIVE' AND owner_user_id IS NOT NULL` (un carrito activo por cliente, BR-CRT-03); `CHECK (status <> 'MERGED' OR merged_into_cart_id IS NOT NULL)`.
- **Índices:** `(last_activity_at) WHERE owner_user_id IS NULL` (limpieza de invitados).
- **Limpieza (T-231, ADR-0144):** los carritos de invitado sin actividad en 30 días se borran por lotes, los más antiguos primero, con sus líneas por cascada; el `DELETE` vuelve a revisar el dueño y la actividad.
- **Anonimización (T-132, ADR-0145):** se borran los carritos del cliente en cualquier estado, con sus líneas y los carritos de invitado fusionados en ellos por cascada, después de tomar el bloqueo advisory del cliente.

### 7.2 `cart_lines` (cart_items)

| Campo | Tipo | Notas |
|---|---|---|
| cart_id | uuid | PK compuesta; FK → `carts.id` `CASCADE` |
| variant_id | uuid | PK compuesta; referencia lógica a Catalog (una línea por variante, BR-CRT-01) |
| quantity | integer | `CHECK (quantity BETWEEN 1 AND 30)` (BR-CRT-02) |
| created_at, updated_at | timestamptz(3) | — |

- No guarda precios (BR-CRT-04).
- **Implementado en T-170 (ADR-0131):** cada cambio bloquea la fila de `carts` (`SELECT … FOR UPDATE`). Al carrito de un cliente se llega antes con `pg_advisory_xact_lock` de la clase `CART` (`0x43415254`) y el `hashtext` del cliente. `created_at` y `updated_at` de las líneas los pone la aplicación, y la vista ordena por `created_at`.
- **Implementado en T-181 parte a (ADR-0137):** el carrito de una orden vencida vuelve a `ACTIVE`, o pasa a `MERGED` con `merged_into_cart_id` en el carrito activo del cliente que recibe sus líneas; antes se toma el bloqueo del cliente y se bloquea su carrito activo, y después el de la orden.

---

## 8. Ordering

### 8.1 `orders`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| order_number | bigint | No | `UNIQUE`; autoincremental (`BIGSERIAL`, secuencia creada por Prisma, ADR-0091); interno (ADR-0049) |
| public_code | char(8) | No | `UNIQUE`; Base32 Crockford en mayúsculas, sin guion (el guion es de presentación) |
| customer_id | uuid | Sí | Referencia lógica a Identity; `NULL` = invitado |
| contact_email | text | Sí | Normalizado en minúsculas; `NULL` solo en órdenes anonimizadas (ADR-0067) |
| status | enum `order_status` (PENDING_PAYMENT, PAID, AWAITING_MANUAL_FULFILLMENT, SHIPPED, DELIVERED, CANCELLED, EXPIRED, REFUNDED) | No | ADR-0009, ADR-0051 |
| currency | char(3) | No | `CHECK (currency = 'MXN')` |
| subtotal | integer | No | Suma de líneas, IVA incluido |
| tax_total | integer | No | IVA contenido en el subtotal y en el costo de envío (informativo, ADR-0079) |
| shipping_cost | integer | No | Snapshot, IVA incluido (ADR-0042, ADR-0079) |
| shipping_tax_amount | integer | No | IVA contenido en `shipping_cost`; 0 con envío gratis (ADR-0079) |
| shipping_tax_rate_bp | integer | No | Tasa aplicada al envío, en puntos base (ADR-0079) |
| delivery_min_business_days, delivery_max_business_days | integer | Sí | Snapshot del plazo de entrega estimado, en días hábiles desde la confirmación del pago (ADR-0083); `NULL` en una orden `IN_STORE` |
| discount_total | integer | No | Default 0 (ADR-0018); la suma de los `discount_amount` de sus líneas (ADR-0168) |
| grand_total | integer | No | — |
| promotion_id | uuid | Sí | La promoción del descuento; referencia lógica a `promotions` (ADR-0168) |
| promotion_name | text | Sí | Su nombre al colocar la orden, el que vio el cliente |
| promotion_code | text | Sí | El código del cupón, en mayúsculas; `NULL` con una promoción automática (ADR-0168) |
| fulfillment | enum `order_fulfillment` (SHIPPING, IN_STORE) | No | Default `SHIPPING`; `IN_STORE` es la venta de mostrador, que se entrega en la tienda (ADR-0161) |
| shipping_address | jsonb | Sí | Snapshot con el formato de ADR-0057; `NULL` en una orden `IN_STORE` |
| reservation_id | uuid | Sí | Referencia lógica a Inventory |
| channel | enum `order_channel` (ONLINE, STORE) | No | Default `ONLINE`: la tienda en línea, desde un carrito; `STORE`, la tienda física, donde la coloca el staff (ADR-0161) |
| source_cart_id | uuid | Sí | Referencia lógica a Shopping (restauración, ADR-0054); `NULL` en una orden `STORE`, que no sale de un carrito (ADR-0161) |
| placed_by | uuid | Sí | Referencia lógica a Identity: la cuenta de staff que colocó una orden `STORE` (ADR-0161) |
| warehouse_id | uuid | Sí | Referencia lógica a Inventory: el almacén que eligió el staff para una orden `STORE`, del único que sale su stock (ADR-0161) |
| privacy_notice_version | text | Sí | Versión del aviso presentada en el checkout de invitado (ADR-0067) |
| anonymized_at | timestamptz(3) | Sí | Marca de anonimización (ADR-0067) |
| concluded_at | timestamptz(3) | Sí | Cuándo concluyó la orden, desde cuando se cuentan sus plazos de conservación; `NULL` mientras puede cambiar (ADR-0151) |
| blocked_at | timestamptz(3) | Sí | Bloqueo de los datos personales: ocultos en la API (ADR-0070, ADR-0151) |
| placed_at | timestamptz(3) | No | — |
| payment_due_at | timestamptz(3) | No | Copia del `expires_at` de la reserva al colocar la orden: la orden vence entonces si no se paga (BR-ORD-07, ADR-0132). Una venta que se suelta después de apartarla recibe un plazo nuevo (ADR-0174) |
| held_at | timestamptz(3) | Sí | Desde cuándo una orden de trabajo abierta, o desde T-198 un abono, aparta esta venta de mostrador sin pagar, que no vence mientras tanto; `NULL` sin apartar (ADR-0174) |
| paid_at, shipped_at, delivered_at, cancelled_at, expired_at, refunded_at | timestamptz(3) | Sí | — |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** `CHECK (subtotal >= 0 AND tax_total >= 0 AND tax_total <= subtotal + shipping_cost AND shipping_cost >= 0 AND discount_total >= 0)`; `CHECK (shipping_tax_amount >= 0 AND shipping_tax_amount <= shipping_cost AND shipping_tax_amount <= tax_total AND shipping_tax_rate_bp >= 0)` (ADR-0079); `CHECK (grand_total = subtotal + shipping_cost - discount_total)`; `CHECK (delivery_min_business_days > 0 AND delivery_max_business_days >= delivery_min_business_days)` (ADR-0083); `CHECK (public_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$')`; `CHECK (anonymized_at IS NOT NULL OR contact_email IS NOT NULL)`; `CHECK (customer_id IS NOT NULL OR anonymized_at IS NOT NULL OR privacy_notice_version IS NOT NULL)` (un invitado siempre registra la versión del aviso); `CHECK (blocked_at IS NULL OR concluded_at IS NOT NULL)` (solo se bloquea una orden que concluyó, ADR-0151); `orders_channel_check`: una orden `ONLINE` tiene `source_cart_id` y no tiene `placed_by` ni `warehouse_id`, y una `STORE` tiene `placed_by` y `warehouse_id` y no tiene `source_cart_id` (ADR-0161); `orders_fulfillment_check`: una orden `SHIPPING` tiene dirección y días de entrega, y una `IN_STORE` es `STORE`, sin dirección, sin días de entrega y sin costo de envío. `orders_contact_email_check` y `orders_guest_privacy_notice_check` admiten una orden `IN_STORE` sin cliente, email ni aviso (ADR-0161).
- **Índices:** únicos de `order_number` y `public_code`; `(customer_id, placed_at DESC)`; `(status, placed_at DESC)`; `(contact_email)` (consulta de invitado); `orders_retention_idx` sobre `(concluded_at) WHERE anonymized_at IS NULL` (ciclo de conservación, ADR-0151); `(placed_by, placed_at DESC) WHERE placed_by IS NOT NULL` (órdenes de una cuenta de staff, ADR-0161); `orders_promotion_contact_idx` sobre `(promotion_id, contact_email) WHERE promotion_id IS NOT NULL` (los usos de un cupón por cliente, ADR-0168).
- **Integridad:** nunca se borra. Que las transiciones de estado sean válidas lo garantiza el aggregate; cada cambio se registra en `order_status_history`.
- **Implementado en T-180 parte a (ADR-0132):**
  - la orden se escribe con `INSERT … ON CONFLICT (public_code) DO NOTHING`: un código repetido no aborta la transacción, y la aplicación sortea otro;
  - `payment_due_at` llegó con la migración `20261001120000_ordering_payment_due_at`, `NOT NULL` y sin valor predeterminado, porque la tabla estaba vacía;
  - las fechas las pone la aplicación;
  - la primera entrada de `order_status_history` lleva como actor al cliente, o `NULL` para un invitado.
- **Implementado en T-180 parte b (ADR-0133):** cada cambio lee la orden con `SELECT … FOR UPDATE` y guarda con `UPDATE … WHERE version = …`, más una entrada de `order_status_history` por cambio de estado, con el staff y el motivo, o `NULL` cuando es el sistema. Un pago tardío cambia `reservation_id` a la reserva nueva.
- **Implementado en T-230 (ADR-0136):** el job lee hasta 100 órdenes con `status = 'PENDING_PAYMENT' AND payment_due_at <= ahora`, por `payment_due_at` y luego `id`, con el índice `(status, placed_at)`; cada una se vence después con `SELECT … FOR UPDATE`. Desde T-184, también con `held_at IS NULL` (ADR-0174).
- **Implementado en T-184 (ADR-0174):** `held_at` llegó con la migración `20261212040000_ordering_held_sales`, sin valor predeterminado; la misma migración aparta las ventas sin pagar de las órdenes de trabajo abiertas. Apartar y soltar bloquean cada venta con `SELECT … FOR UPDATE`, en el orden de sus `id`.
- **Implementado en T-132 (ADR-0145):**
  - anonimizar bloquea las órdenes del comprador con `SELECT … FOR UPDATE`, ordenadas por `id`: las del cliente sin `anonymized_at`, o las de invitado con ese `contact_email`, con su índice;
  - cada orden queda con `contact_email` en `NULL` y `anonymized_at`, y en `shipping_address` solo estado, municipio, código postal y país, con los demás campos en `null`; suma una versión;
  - sin migración: las columnas y `CHECK (anonymized_at IS NOT NULL OR contact_email IS NOT NULL)` ya existían.
- **Implementado en T-232 parte a (ADR-0151):**
  - la migración `20261004120000_ordering_retention` agrega `concluded_at`, `blocked_at`, su restricción y el índice parcial, y llena `concluded_at` de las órdenes que ya concluyeron. Para una SHIPPED con su envío devuelto toma `shipments.returned_at`, una lectura de otra tabla que solo hace la migración;
  - el job busca hasta 1,000 órdenes con `concluded_at <= corte` y sin `anonymized_at` (y sin `blocked_at`, para bloquear), por `concluded_at` y luego `id`; cada una se procesa después con `SELECT … FOR UPDATE`;
  - las vistas del comprador filtran `blocked_at IS NULL`, y la búsqueda del staff por email también.
- **Implementado en T-187 parte a (ADR-0161):**
  - la migración `20261006150100_ordering_store_orders` crea `order_channel` y agrega `channel`, con `ONLINE` para las órdenes existentes, que salieron todas de un carrito; deja `source_cart_id` opcional y agrega `placed_by`, `warehouse_id`, `orders_channel_check` y el índice parcial;
  - la primera entrada de `order_status_history` lleva como actor a la cuenta de staff en una orden `STORE`.
- **Implementado en T-200 parte b (ADR-0168):** la migración `20261017120000_ordering_promotions` agrega `promotion_id`, `promotion_name` y `order_lines.discount_amount`, con 0 y sin promoción para las órdenes existentes. `orders_amounts_check` limita ahora el IVA al total con el descuento, y el descuento al subtotal; `orders_discount_minimum_check` exige que con un descuento los productos sumen al menos $1 (`subtotal - discount_total >= 100`); `orders_promotion_check` exige la promoción con su nombre si y solo si hay descuento.
- **Implementado en T-200 parte c (ADR-0168):** la migración `20261017150000_ordering_coupons` agrega `promotion_code`, con `orders_promotion_code_check`: el código solo con una promoción, y el índice parcial `orders_promotion_contact_idx`, con el que una orden cuenta si su email de contacto ya usó un cupón de una vez por cliente, entre sus órdenes que no están en `EXPIRED`, `CANCELLED` ni `REFUNDED`.
- **Implementado en T-182 (ADR-0171):** la migración `20261107130000_ordering_order_line_note` agrega `order_lines.note`, en `NULL` para las órdenes existentes, con `order_lines_note_length_check`; la de Catalog, `20261107120000_catalog_product_open_price`, agrega `products.open_price` en `false` con `products_open_price_store_only_check`, y `20261107140000_identity_open_price_permission` da `orders.open-price` al Administrador y al Vendedor.
- **Implementado en T-187 parte b (ADR-0161):** la migración `20261006170000_ordering_in_store_delivery` crea `order_fulfillment`, agrega `fulfillment` con `SHIPPING` para las órdenes existentes, deja opcionales la dirección y los días de entrega, agrega `orders_fulfillment_check` y reemplaza las restricciones del email y del aviso de privacidad.

### 8.2 `order_lines` (order_items)

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| order_id | uuid | FK → `orders.id` `RESTRICT` |
| line_number | integer | `UNIQUE (order_id, line_number)` |
| variant_id | uuid | Referencia lógica a Catalog |
| sku | text | Snapshot |
| product_name | text | Snapshot |
| variant_options | jsonb | Snapshot |
| unit_price | integer | Snapshot, IVA incluido; `CHECK (unit_price >= 0)` |
| quantity | integer | `CHECK (quantity BETWEEN 1 AND 30)` |
| tax_rate_bp | integer | Snapshot en puntos base (1600); `CHECK (tax_rate_bp >= 0)` |
| tax_amount | integer | IVA contenido en la línea menos su descuento, redondeado por línea (ADR-0008, ADR-0168); `CHECK (tax_amount BETWEEN 0 AND line_total - discount_amount)` |
| line_total | integer | `CHECK (line_total = unit_price * quantity)`; antes del descuento |
| discount_amount | integer | Default 0; lo que la promoción quita a la línea (ADR-0168); `CHECK (discount_amount BETWEEN 0 AND line_total)` |
| note | text | Nullable. Qué se vendió en una línea de precio libre (BR-ORD-22, ADR-0171); `NULL` en las demás; `CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 200)` (`order_lines_note_length_check`) |

- **Integridad:** inmutables tras colocar la orden (BR-ORD-03); `grand_total` y `subtotal` se validan contra la suma de líneas en la aplicación (sin trigger, para no duplicar la lógica del aggregate).

### 8.3 `order_status_history`

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| order_id | uuid | FK → `orders.id` `RESTRICT` |
| from_status | enum `order_status` | `NULL` en la creación |
| to_status | enum `order_status` | — |
| actor_id | uuid | Staff, cliente o `NULL` para el sistema |
| reason | text | Motivo de cancelación u otra nota |
| occurred_at | timestamptz(3) | — |

- **Índices:** `(order_id, occurred_at)`. Append-only.

### 8.4 `order_access_tokens`

Enlaces de acceso a las órdenes de invitado de un email (UC-ORD-05, ADR-0148).

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| contact_email | text | Normalizado, como `orders.contact_email`; sin FK, porque el email no es una entidad |
| token_hash | text | SHA-256 del token; nunca el token |
| expires_at | timestamptz(3) | `ORDER_ACCESS_LINK_TTL` después de emitirlo |
| used_at | timestamptz(3) | Al abrirlo, con la fila bloqueada |
| invalidated_at | timestamptz(3) | Cuando un enlace nuevo del email lo reemplaza |
| created_at | timestamptz(3) | — |

- **Índices:** `UNIQUE (token_hash)`; `(contact_email)`.
- **Concurrencia:** emitir un enlace y anonimizar al invitado toman primero `pg_advisory_xact_lock` de la clase `ORDA` (`0x4F524441`) con el `hashtext` del email.
- **Retención:** la limpieza diaria borra los vencidos, usados o reemplazados; la anonimización del invitado borra los de su email.

### 8.5 `cash_closings`

El cierre de caja de un almacén en un día de la Ciudad de México (UC-ORD-17, BR-ORD-23, ADR-0171). Se inserta una vez y nunca se actualiza ni se borra.

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| warehouse_id | uuid | No | Referencia lógica a Inventory |
| business_date | date | No | El día que cierra |
| expected_cash | integer | No | Centavos: lo cobrado en efectivo menos lo reembolsado de pagos en efectivo; puede ser negativo |
| counted_cash | integer | No | Centavos; `CHECK (counted_cash >= 0)` (`cash_closings_counted_cash_check`) |
| difference | integer | No | `CHECK (difference = counted_cash - expected_cash)` (`cash_closings_difference_check`) |
| note | text | Sí | De 1 a 500 caracteres, obligatoria si `difference` no es 0 (`cash_closings_note_check`) |
| summary | jsonb | No | Las cifras del día al cerrar, como las responde `CashClosing.summary` en centavos |
| closed_by | uuid | No | Cuenta de staff; sin FK |
| closed_at | timestamptz(3) | No | — |

- **Índices:** `UNIQUE (warehouse_id, business_date)`; `(business_date)`.
- **Concurrencia:** el cierre se inserta con `ON CONFLICT (warehouse_id, business_date) DO NOTHING`; si no inserta, el día ya estaba cerrado y responde 409.
- **Implementado en T-183 (ADR-0171):** la migración `20261108120000_ordering_cash_closings` crea la tabla con sus `CHECK`, y `20261108130000_identity_cash_closings_permissions` da `cash-closings.read` y `cash-closings.manage` al Administrador y al Vendedor. Las cifras del día se calculan al consultar, de `orders`, `order_lines` y de los pagos y reembolsos que da la fachada de Payments.

---

## 9. Payments

### 9.1 `payments`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| order_id | uuid | No | Referencia lógica a Ordering; `UNIQUE` (BR-PAY-01) |
| order_code | char(8) | No | Código público de la orden, sin guion, para mostrarlo sin leer a Ordering (ADR-0134) |
| provider | enum `payment_provider` (MANUAL, PAYPAL) | No | ADR-0040 |
| status | enum `payment_status` (PENDING, REQUIRES_ACTION, AUTHORIZED, CAPTURED, FAILED, CANCELLED, PARTIALLY_REFUNDED, REFUNDED) | No | ADR-0013 |
| amount | integer | No | Total de la orden; `CHECK (amount > 0)` |
| captured_amount | integer | No | Default 0 |
| refunded_amount | integer | No | Default 0 |
| currency | char(3) | No | `CHECK (currency = 'MXN')` |
| provider_payment_id | text | Sí | — |
| captured_at | timestamptz(3) | Sí | — |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** `CHECK (captured_amount BETWEEN 0 AND amount)`; `CHECK (refunded_amount BETWEEN 0 AND captured_amount)` (BR-PAY-04); único parcial `(provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL`.
- **Índices:** `(status, updated_at)` (conciliación, ADR-0029).
- **Implementado en T-190 parte a (ADR-0134):** `order_code` llegó con la migración `20261001200000_payments_order_code`, `NOT NULL` sin valor predeterminado, porque la tabla estaba vacía. Cada cambio compara `version`; las fechas las pone la aplicación. Ordering bloquea la orden antes de tocar su pago.

### 9.2 `payment_attempts`

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| payment_id | uuid | FK → `payments.id` `RESTRICT` |
| status | enum `payment_status` | Resultado del intento |
| amount | integer | Centavos que cobró un intento CAPTURED: el total, o un abono (ADR-0174); nulo en los demás. `payment_attempts_amount_check`: mayor que cero en un intento CAPTURED y nulo en los demás |
| provider_reference | text | — |
| method | enum `payment_method` (CASH, CARD_TERMINAL, TRANSFER) | Cómo cobró la tienda un pago manual; nulo en los demás intentos, en los anteriores a ADR-0161 y cuando el staff no lo dijo. `payment_attempts_method_check`: solo en un intento CAPTURED |
| failure_code | text | — |
| registered_by | uuid | Staff que registró un pago manual (sin FK) |
| note | text | La nota del staff en un pago manual (ADR-0163); `CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500)` |
| created_at | timestamptz(3) | Append-only |

- **Implementado en T-187 parte a (ADR-0161):** la migración `20261006160000_payments_in_store_method` crea `payment_method` y agrega `method`, nulo en los intentos existentes, con su restricción.
- **Implementado en T-198 (ADR-0174):** la migración `20261212050000_payments_partial_payments` agrega `amount`, copia en cada intento CAPTURED anterior el monto de su pago, que entonces se capturaba de una vez, y crea el índice `payment_attempts_created_at_idx` (`created_at`): el corte de caja lee los cobros del día por intento, para contar cada abono el día en que entró. `payments.captured_amount` suma los abonos mientras el pago sigue PENDING, y un pago CANCELLED con abonos conserva lo que cobró.
- **Implementado en T-197 (ADR-0163):** la migración `20261014130000_payments_notes` agrega `note` aquí y en `refunds`, y copia las notas anteriores desde el motivo de la auditoría (`payments.manual-capture` y `payments.manual-refund`); los registros ya archivados fuera de la base no se copian. La anonimización conserva las notas.

### 9.3 `refunds`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| payment_id | uuid | No | FK → `payments.id` `RESTRICT` |
| amount | integer | No | `CHECK (amount > 0)` |
| status | enum `refund_status` (PENDING, COMPLETED, FAILED) | No | ADR-0051 |
| provider_refund_id | text | Sí | — |
| registered_by | uuid | Sí | Staff en reembolsos manuales |
| note | text | Sí | La nota del staff en un reembolso manual (ADR-0163); `CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500)` |
| created_at, updated_at | timestamptz(3) | No | — |
| completed_at | timestamptz(3) | Sí | — |

- **Restricciones:** único parcial `(payment_id) WHERE status IN ('PENDING','COMPLETED')` (un solo reembolso total en curso o completado; los fallidos quedan como historial de reintentos, ADR-0051).
- **Implementado en T-190 parte b (ADR-0135):** un reembolso se crea al iniciarse y se actualiza al completarse, siempre con el pago que lo contiene, que compara su `version`. Registrar el reembolso manual bloquea antes la fila del pago. Se leen del más antiguo al más reciente.

### 9.4 `processed_webhook_events`

| Campo | Tipo | Notas |
|---|---|---|
| provider | enum `payment_provider` | PK compuesta |
| event_id | text | PK compuesta (BR-PAY-06) |
| processed_at | timestamptz(3) | Retención 30 días (ADR-0029) |

### 9.5 `payment_settings`

La configuración de Payments (ADR-0162): una sola fila.

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK; siempre `01a11302-41ef-7d33-9e36-93a5239b19ba` |
| manual_payments_enabled | boolean | No | `false` por defecto: si la tienda registra pagos y reembolsos manuales, y si el cliente puede elegir pagar en la tienda |
| version | integer | No | Bloqueo optimista |
| updated_at | timestamptz(3) | No | — |

- **Restricciones:** `payment_settings_single_row_check` exige la clave fija, así que no cabe otra fila.
- **Fila inicial:** la migración `20261006180000_payments_settings` (T-194) la crea deshabilitada. Un superadministrador la cambia con `PUT /v1/admin/payment-settings`; hasta la versión 1.3 lo decidía la variable `MANUAL_PAYMENTS_ENABLED`.

---

## 10. Shipping

### 10.1 `shipping_methods`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| name | text | No | — |
| flat_fee | integer | No | `CHECK (flat_fee >= 0)`; IVA incluido (ADR-0042, ADR-0079) |
| free_shipping_threshold | integer | Sí | `CHECK (free_shipping_threshold IS NULL OR free_shipping_threshold > 0)` |
| delivery_min_business_days, delivery_max_business_days | integer | No | Plazo de entrega estimado en días hábiles desde la confirmación del pago; `CHECK (delivery_min_business_days > 0 AND delivery_max_business_days >= delivery_min_business_days)` (ADR-0083) |
| is_active | boolean | No | — |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** único parcial `(is_active) WHERE is_active` (un solo método activo en el MVP). El umbral se compara con el subtotal con IVA menos el descuento (ADR-0079). La aplicación limita el plazo a 30 días hábiles (ADR-0122).
- **Método inicial:** la migración `20260930120000_shipping_initial_method` (T-196, ADR-0122) inserta "Envío Estándar" con los valores de ADR-0092 solo si la tabla está vacía.

### 10.2 `shipments`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| order_id | uuid | No | Referencia lógica a Ordering; `UNIQUE` en el MVP (una orden, un envío; se retira al habilitar envíos parciales) |
| order_code | char(8) | No | Snapshot del código público de la orden, sin guion (ADR-0140) |
| warehouse_id | uuid | No | Referencia lógica a Inventory |
| status | enum `shipment_status` (PENDING, DISPATCHED, DELIVERED, DELIVERY_FAILED, RETURNED, CANCELLED) | No | ADR-0050, ADR-0053, ADR-0140 |
| destination | jsonb | No | Snapshot de dirección; al anonimizar se conservan solo estado, municipio y código postal (ADR-0067) |
| anonymized_at | timestamptz(3) | Sí | Marca de anonimización (ADR-0067) |
| blocked_at | timestamptz(3) | Sí | Bloqueo con su orden: `destination` se muestra como anonimizado (ADR-0151) |
| carrier_name | text | Sí | — |
| tracking_number | text | Sí | — |
| own_delivery | boolean | No | Default `false`; entrega propia de la tienda, sin paquetería ni guía (ADR-0078) |
| dispatched_at, delivered_at, failed_at, returned_at | timestamptz(3) | Sí | — |
| cancelled_at | timestamptz(3) | Sí | Al cancelarse con su orden (ADR-0140) |
| failure_note, return_note | text | Sí | Notas del staff en la entrega fallida y en la devolución, de hasta 500 caracteres (ADR-0141) |
| version | integer | No | — |
| created_at, updated_at | timestamptz(3) | No | — |

- **Restricciones:** `CHECK (status IN ('PENDING', 'CANCELLED') OR dispatched_at IS NOT NULL)`; `CHECK (status IN ('PENDING', 'CANCELLED') OR own_delivery OR (carrier_name IS NOT NULL AND tracking_number IS NOT NULL))` (un envío despachado tiene paquetería y guía o es entrega propia, BR-SHP-04); `CHECK (NOT own_delivery OR (carrier_name IS NULL AND tracking_number IS NULL))` (ADR-0078); `CHECK (status <> 'CANCELLED' OR cancelled_at IS NOT NULL)` (ADR-0140); `CHECK (status <> 'DELIVERED' OR delivered_at IS NOT NULL)`, `CHECK (status NOT IN ('DELIVERY_FAILED', 'RETURNED') OR failed_at IS NOT NULL)` y `CHECK (status <> 'RETURNED' OR returned_at IS NOT NULL)` (ADR-0141).
- **Índices:** `(status, created_at)` (lista de trabajo del staff).
- **Implementado en T-195 parte a (ADR-0140):**
  - la migración `20261002200000_shipping_cancelled_status` agrega CANCELLED al enum, sola, porque un valor nuevo no se puede usar en la transacción que lo agrega;
  - `20261002200100_shipping_order_snapshot` agrega `order_code`, `cancelled_at`, `sku` y `product_name`, las columnas obligatorias sin valor predeterminado porque las tablas estaban vacías, y rehace las dos primeras restricciones para admitir CANCELLED;
  - el envío se crea con `ON CONFLICT DO NOTHING` sobre el único de `order_id`; cada cambio bloquea el envío y compara `version`.
- **Implementado en T-195 parte b (ADR-0141):** la migración `20261002220000_shipping_delivery_notes` agrega las notas y las restricciones de las fechas de DELIVERED, DELIVERY_FAILED y RETURNED. Las fechas de despacho y de entrega pasan a `orders.shipped_at` y `orders.delivered_at` en segundo plano.
- **Implementado en T-132 (ADR-0145):** el envío de una orden anonimizada se bloquea, reduce su `destination` como la orden y pone `anonymized_at`; las notas no cambian.
- **Implementado en T-232 parte a (ADR-0151):** `blocked_at` llega en la migración de Ordering, `20261004120000_ordering_retention`; Ordering pide a Shipping, con su fachada, bloquear los envíos de las órdenes que bloquea.

### 10.3 `shipment_items`

| Campo | Tipo | Notas |
|---|---|---|
| shipment_id | uuid | PK compuesta; FK → `shipments.id` `CASCADE` |
| order_line_id | uuid | PK compuesta; referencia lógica a Ordering |
| sku | text | Snapshot de la línea de la orden (ADR-0140) |
| product_name | text | Snapshot de la línea de la orden (ADR-0140) |
| quantity | integer | `CHECK (quantity > 0)` |

---

## 11. Transversales

### 11.1 `audit_logs`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK (UUIDv7) |
| occurred_at | timestamptz(3) | No | — |
| actor_type | enum `actor_type` (USER, SYSTEM, ANONYMOUS) | No | Anónimo en intentos de login fallidos |
| actor_id | uuid | Sí | Sin FK |
| action | text | No | Código estable (por ejemplo, `orders.cancel`) |
| resource_type | text | Sí | — |
| resource_id | text | Sí | — |
| result | enum `audit_result` (SUCCESS, DENIED, FAILED) | No | — |
| correlation_id | text | Sí | ADR-0033 |
| ip | inet | Sí | — |
| user_agent | text | Sí | — |
| changes | jsonb | Sí | Solo campos modificados; sin valores de campos sensibles ni personales (ADR-0037, ADR-0067) |
| reason | text | Sí | Motivo que dio el staff, cuando la acción lo pide (suspender, reactivar…); `CHECK` de 1 a 500 caracteres (ADR-0112). Texto libre: nunca se piden datos personales en él |

- **Índices:** `(occurred_at, id)` (paginación por cursor y exportación diaria); `(resource_type, resource_id)`; `(actor_id, occurred_at)`.
- **Integridad:** trigger que rechaza `UPDATE`; solo el job de retención borra registros (ADR-0037).
- **Uso (ADR-0100):** `changes` guarda `{ "campo": { "from", "to" } }` para cada campo modificado, o `{ "campo": { "changed": true } }` si es personal o sensible. Actor: el indicado por quien registra; si no, el usuario autenticado de la solicitud; ANONYMOUS en una solicitud sin usuario; SYSTEM fuera de una solicitud. `action` sigue el formato `<área>.<acción>` en minúsculas.
- **Implementado en T-220 (ADR-0146):**
  - la consulta del staff recorre `(occurred_at, id)` hacia atrás, con el cursor en `occurred_at` e `id`;
  - el job `audit.archive` lee cada día UTC hacia adelante con el mismo índice, por lotes de 1,000;
  - borra el día con un solo `DELETE … RETURNING id` en una transacción, que se revierte si los IDs no son los del archivo. El trigger solo rechaza `UPDATE`;
  - sin migración.

### 11.2 `idempotency_keys`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| scope_type | enum `idempotency_scope` (USER, CART) | No | PK compuesta (ADR-0063) |
| scope_id | uuid | No | PK compuesta |
| endpoint | text | No | PK compuesta |
| key | text | No | PK compuesta; `CHECK (char_length(key) BETWEEN 1 AND 255)` |
| request_hash | text | No | Huella del contenido |
| status | enum `idempotency_status` (IN_PROGRESS, COMPLETED) | No | — |
| response_status | integer | Sí | — |
| response_body | jsonb | Sí | — |
| created_at | timestamptz(3) | No | — |
| expires_at | timestamptz(3) | No | +24 horas |

- **Índices:** `(expires_at)` para la limpieza, que borra las llaves vencidas cada día por lotes (ADR-0144).
- **Anonimización (T-132, ADR-0145):** se borran las llaves COMPLETED del cliente (`USER`) o del carrito de cada orden de invitado (`CART`), porque su `response_body` repite el email y la dirección de la orden. La de una orden `STORE` está en el alcance de la cuenta de staff, junto con sus demás respuestas, así que se borra solo la de `POST /v1/admin/orders` cuyo `response_body` es de esa orden (ADR-0161).
- **Uso (ADR-0099):** `created_at` marca el inicio del intento actual; una fila IN_PROGRESS con más de 60 segundos se considera abandonada y la toma la siguiente solicitud con la misma huella. Una fila vencida (`expires_at` pasado) se reutiliza como nueva. `response_body` guarda `{ "kind": "success", "status", "body", "location" }` o, para un error de negocio, `{ "kind": "problem", "code", "extensions" }`.

### 11.3 `geo_states` y `geo_municipalities`

| Tabla | Campos | Restricciones |
|---|---|---|
| `geo_states` | code char(2) PK, name text, updated_at | `CHECK (code ~ '^[0-9]{2}$')` |
| `geo_municipalities` | code char(5) PK (clave de entidad y municipio del INEGI), state_code char(2) FK → `geo_states`, name text, is_active boolean, updated_at | `CHECK (left(code, 2) = state_code)`; índice `(state_code, name)` |

Se cargan con el script de UC-IAM-21 (`npm run geo:import`, ADR-0109) a partir del catálogo versionado en `data/inegi/`; nunca se borran (ADR-0057).

### 11.4 `domain_events` y `event_deliveries`

El outbox de los eventos de dominio (ADR-0150): cada evento se guarda en la transacción del cambio que lo publica, con una entrega por handler.

| Tabla | Campos | Restricciones e índices |
|---|---|---|
| `domain_events` | id (el `eventId`), event_type, payload jsonb (el evento completo, con las fechas marcadas como `{"$date": …}`), occurred_at, created_at | PK `id` |
| `event_deliveries` | id, event_id (FK `CASCADE`), handler (`Clase.método`), status (enum `event_delivery_status`: PENDING, DELIVERED, FAILED), attempts, next_attempt_at, locked_until, last_error, delivered_at, created_at | `UNIQUE (event_id, handler)`; índice parcial `(next_attempt_at) WHERE status = 'PENDING'`; `CHECK (status <> 'DELIVERED' OR delivered_at IS NOT NULL)`; `CHECK (attempts >= 0)` |

- **Sin datos personales:** los eventos que llevan uno se publican como volátiles y no se guardan (`OrderAccessRequested`, `PasswordResetRequested` y `EmailVerificationRequested`).
- **Entrega:** quien toma una entrega suma un intento y la reserva 5 minutos (`locked_until`); el job toma las vencidas con `FOR UPDATE SKIP LOCKED`. Una entrega nueva espera un minuto, para dejarla al despacho inmediato.
- **Errores:** `last_error` guarda clase y mensaje, redactados como los logs, hasta 500 caracteres.
- **Reintento del staff:** una entrega FAILED vuelve a PENDING con `attempts = 0` y `next_attempt_at` en el momento (T-109 parte b).
- **Limpieza:** cada día se borran por lotes los eventos cuyas entregas están todas en DELIVERED desde hace `DELIVERED_EVENT_RETENTION_DAYS` (7 días por defecto); las entregas se borran en cascada.

---

## 12. Integridad de inventario y concurrencia

| Riesgo | Protección en la aplicación | Protección en la base |
|---|---|---|
| Sobreventa | Reserva todo o nada en una transacción; cada línea con `UPDATE stock_items SET reserved = reserved + q WHERE id = $1 AND on_hand - reserved >= q`; si alguna afecta 0 filas, se revierte todo | `CHECK (reserved >= 0 AND reserved <= on_hand)` |
| Deadlocks | Las líneas se actualizan en orden ascendente de `stock_item_id` | — |
| Doble reserva de una orden | Reserva idempotente por orden | Único parcial en `reservations (order_id) WHERE status = 'ACTIVE'` |
| Confirmación doble | Transición Active → Committed una sola vez; `UPDATE ... SET on_hand = on_hand - q, reserved = reserved - q` | `CHECK` de `stock_items`; `version` de `reservations` |
| Reintegro doble | Antes de reintegrar, se suma lo reintegrado por `order_line_id` en `stock_movements` y se compara con lo vendido. Ordering bloquea la orden (`FOR UPDATE`), así que dos reintegros de la misma orden se esperan y el segundo ve lo que escribió el primero (ADR-0142) | Índice parcial de RESTOCK por `order_line_id` |
| Ajuste por debajo de lo reservado | Validación en el aggregate | `CHECK` de `stock_items` |
| Traslado a medias o de lo reservado | Cada lado de cada línea en la misma transacción, en orden ascendente de `stock_item_id`; el lado que resta, con `UPDATE … WHERE on_hand - reserved >= q`; si alguno afecta 0 filas, se revierte todo. Comparte el bloqueo de los dos almacenes (ADR-0172) | `CHECK` de `stock_items`; `stock_movements_transfer_check` |
| Cancelación o cierre doble de un traslado o un préstamo | Bloquea el traslado (`FOR UPDATE`) y lo guarda solo sobre la versión leída (ADR-0172) | `version` y `stock_transfers_cancelled_check` |
| Descuadre del libro | Cada cambio de `on_hand` escribe un movimiento en la misma transacción con `on_hand_after` | Conciliación verificable: la suma de movimientos por `stock_item` debe igualar `on_hand` (consulta de verificación en los tests de integración) |

**Otras reglas de concurrencia:**

- Bloqueo optimista con `version` en `users`, `roles`, `products`, `price_lists`, `variant_prices`, `reservations`, `carts`, `orders`, `payments`, `shipping_methods`, `shipments` y `stock_transfers`; un conflicto responde 409 (ADR-0064).
- Transacciones propagadas con `nestjs-cls` (ADR-0033, ADR-0093); aislamiento Read Committed; ninguna llamada externa dentro de una transacción; una transacción que dura más de 5 s se revierte.
- Checkout en una transacción (ADR-0019): reserva, orden, líneas, historial y cambio de estado del carrito. Empieza bloqueando el carrito como sus cambios (ADR-0131, ADR-0132).
- Auditoría en la misma transacción que el cambio (ADR-0037).

---

## 13. Estrategia de migraciones

- **Herramienta:** Prisma Migrate (ADR-0033), con el esquema dividido en archivos por contexto en `prisma/schema/` y las migraciones en `prisma/migrations/` (ADR-0091).
- **En el esquema de Prisma:** tablas, enums, llaves foráneas, índices (incluidos el GIN de búsqueda y los únicos parciales, con la función en vista previa `partialIndexes`) y la secuencia de `order_number`.
- **SQL manual dentro de las migraciones** para lo que el esquema de Prisma no expresa: extensiones (`unaccent`, `btree_gist`), `CHECK`, restricción de exclusión de `price_periods`, índices únicos de expresión (`lower(name)`) y trigger de `audit_logs`. Prisma no los genera ni los borra: cambiarlos o quitarlos también requiere SQL manual. Flujo: generar la migración sin aplicarla, agregar el SQL, revisarla y aplicarla (`DEVELOPMENT_GUIDE.md`).
- **Riesgo validado en T-110:** Prisma no detecta los objetos manuales como diferencias ni intenta eliminarlos: `prisma migrate diff` entre la base migrada y el esquema responde "No difference detected". Lo comprueban un test de integración y `npm run db:diff` (ADR-0091).
- **Sin migraciones de reversión:** Prisma solo avanza. Un error se corrige con una migración nueva; antes de aplicar migraciones con datos reales se toma un respaldo.
- **Cambios incompatibles:** en dos pasos (primero agregar, migrar datos y actualizar el código; después retirar lo viejo). Toda migración destructiva requiere aprobación humana (`TEAM_GUIDE.md`).
- **Migraciones en el despliegue: PENDIENTE DE DECISIÓN (P-05)**, se decide junto con el hosting (P-06). Análisis previo (2026-09-27):
  - **Candidata:** ejecutar `prisma migrate deploy` como paso único antes de arrancar la nueva versión de la API. Desde el paso 3 del Sprint 6 (ADR-0147) lo hace la imagen `migrate` del `Dockerfile`, con `prisma/`, `prisma.config.ts` y el CLI; la imagen de producción ya no trae el CLI.
    - Ejemplo en un VPS: `docker run --rm -e DATABASE_URL=… base-shop-migrate`, o el comando previo al despliegue que ofrezca el hosting.
    - La CI la prueba en cada corrida: migra un PostgreSQL 18 vacío y arranca la imagen de producción contra él.
  - **Aviso de OpenSSL en la imagen (paso 0 del Sprint 2, 2026-09-28):** la imagen base `node:24-bookworm-slim` no trae OpenSSL. Prisma avisa que no detecta su versión y usa el motor de migraciones para OpenSSL 1.1 (`schema-engine-debian-openssl-1.1.x`).
    - Se probó `prisma migrate deploy` desde la imagen, montando `prisma/` y `prisma.config.ts`, contra un PostgreSQL 18 sin TLS: aplicó la migración sin errores.
    - No se probó con conexiones TLS, las habituales en bases administradas.
    - Al decidir P-05 hay que probarlo con TLS. Si falla, se instala `openssl` en la imagen `migrate`, y además se descarga al construirla el motor para OpenSSL 3: con `openssl` instalado, Prisma lo busca al ejecutarse y falla por permisos (comprobado en ADR-0147).
    - La API no se ve afectada: las consultas usan el adaptador `pg`, no ese motor.
  - **Seguridad recomendada:** dos usuarios de PostgreSQL. Uno con permisos para cambiar el esquema, usado solo por el paso de migración, y otro para la API, que solo lee y escribe datos. Cada uno con su propio `DATABASE_URL`. Así, una vulnerabilidad en la API no puede borrar ni alterar tablas.
  - **Descartadas por ahora:**
    - Migrar desde el pipeline de CD: la base tendría que ser accesible desde GitHub Actions, o habría que abrir un túnel.
    - Migrar al arrancar la API: la API necesitaría permisos para cambiar el esquema, su arranque dependería de la migración y varias réplicas intentarían migrar a la vez.
    - Migrar a mano con un túnel SSH: aceptable solo al inicio, porque no es reproducible.
  - **Reversión de un despliegue:** no se revierte la migración. Gracias a los cambios en dos pasos, la versión anterior de la API sigue funcionando con el esquema nuevo.
- **Motivo en la auditoría:** la migración `20260928140000_audit_reason` (T-130, ADR-0112) agrega `audit_logs.reason`.
- **Permisos de las órdenes de trabajo:** la migración `20261015150000_identity_work_orders_permissions` (T-189 parte b, ADR-0165) da `work-orders.read` y `work-orders.manage` a los roles Administrador y Vendedor, por su ID; `20261016130000_identity_work_orders_read_blocked_permission` (T-189 parte c2, ADR-0167) da `work-orders.read-blocked` al Administrador.
- **Permisos de las promociones:** la migración `20261016150000_identity_promotions_permissions` (T-200 parte a, ADR-0168) da `promotions.read` y `promotions.manage` al Administrador, y `promotions.read` al Vendedor, por su ID.
- **Permiso de los traslados:** la migración `20261108140200_identity_transfer_permission` (T-163, ADR-0172) da `inventory.transfer` al Administrador y al Vendedor, por su ID.
- **Permiso de las ubicaciones y los conteos:** la migración `20261108160100_identity_count_permission` (T-165, ADR-0173) da `inventory.count` al Administrador y al Vendedor, por su ID.
- **Roles iniciales:** la migración `20260928120000_identity_initial_roles` (T-130, ADR-0111) crea Superadministrador (permisos implícitos, sin filas en `role_permissions`), Administrador y Operador con los permisos de ADR-0043. La migración `20261006150000_identity_orders_place_permission` (T-187, ADR-0161) da `orders.place` al Administrador y crea el rol Vendedor, sin tocar un rol con ese nombre que ya exista.
- **Datos iniciales (seed):** roles iniciales con sus permisos (ADR-0043), lista de precios predeterminada, almacén predeterminado y método de envío "Envío Estándar" (costo fijo de $99.00 con IVA incluido, envío gratis desde $1,500.00 y plazo estimado de 3 a 7 días hábiles; ADR-0083, ADR-0092). El seed crea el método solo si no existe, así que nunca sobrescribe los valores que configure el administrador. Sin usuarios: el primer superadministrador se crea con su script (ADR-0043) y el catálogo geográfico con el suyo (ADR-0057).
- **Primera migración:** `20260927000000_init` (T-110): el modelo completo, 38 tablas, con los cambios de ADR-0076, ADR-0078, ADR-0079, ADR-0081 y ADR-0083. No incluye datos iniciales: cada tarea crea los suyos (roles en T-130, lista de precios en T-145, almacén en T-160 y método de envío en T-196).

---

## 14. Auditoría y retenciones

- **Historia de negocio en cada contexto:** `order_status_history`, `stock_movements` y `price_periods`.
- **Auditoría técnica** (ADR-0037): `audit_logs` guarda 3 meses; después, el job diario exporta a archivos comprimidos y borra (sección 11.1).

| Tabla | Retención | Fuente |
|---|---|---|
| `audit_logs` | 3 meses en base; 2 años en archivos, por día UTC (configurables) | ADR-0037, ADR-0146 |
| `refresh_tokens` | 30 días tras vencer o revocarse (`SPENT_REFRESH_TOKEN_RETENTION_DAYS`) | ADR-0029, ADR-0151 |
| `email_verification_tokens`, `password_reset_tokens` | Hasta vencer o usarse | ADR-0056 |
| `order_access_tokens` | Hasta vencer, usarse o reemplazarse; los de un invitado anonimizado se borran al anonimizarlo | ADR-0148 |
| `idempotency_keys` | 24 horas | ADR-0063 |
| `domain_events`, `event_deliveries` | 7 días después de la última entrega (`DELIVERED_EVENT_RETENTION_DAYS`); con una entrega pendiente o fallida, hasta entregarse | ADR-0150 |
| `processed_webhook_events` | 30 días (`PROCESSED_WEBHOOK_EVENT_RETENTION_DAYS`) | ADR-0029, ADR-0151 |
| `carts` de invitado inactivos | 30 días (`INACTIVE_GUEST_CART_RETENTION_DAYS`) | ADR-0029, ADR-0151 |
| Órdenes, pagos, envíos, movimientos | Nunca se borran | ADR-0038 |
| Datos personales en órdenes y envíos | Fases operativa, bloqueo y anonimización con plazos configurables: 12 y 60 meses por defecto, desde `orders.concluded_at`. El job `ordering.retention` pone `blocked_at` en `orders` y `shipments`, y después anonimiza | ADR-0067, ADR-0070, ADR-0149, ADR-0151 |
| Datos personales en órdenes de trabajo | Las mismas fases y plazos, desde `work_orders.closed_at`. El job `work-orders.retention` pone `blocked_at` y después anonimiza (§17.1) | ADR-0167 |
| Cuentas de clientes inactivos (`users`) | Se anonimizan tras `INACTIVE_CUSTOMER_ANONYMIZATION_MONTHS` sin actividad (`last_active_at`); por defecto, nunca | ADR-0149, ADR-0152 |

---

## 15. Eliminación lógica

ADR-0038: sin columna `deleted_at` genérica. Estados de negocio para entidades con valor histórico y borrado físico donde nada las referencia.

- Archivar o desactivar: productos, variantes (descontinuar), almacenes (fuera del MVP, ADR-0081), listas de precios; categorías y marcas con productos o subcategorías.
- Suspender: staff (nunca se borra) y clientes. Un cliente que pide eliminar su cuenta se anonimiza (ADR-0067): se vacían sus datos en `users`, se borran tokens, direcciones y carritos, y se eliminan los identificadores directos de sus órdenes y envíos, conservando estado, municipio y código postal.
- Borrado físico: imágenes (registro y archivo), direcciones del cliente, periodos de precio futuros no iniciados, roles sin usuarios, categorías y marcas vacías.
- Nunca se borran: órdenes, pagos, envíos, movimientos de stock, periodos de precio iniciados.
- Un SKU nunca se reutiliza; el slug de un producto archivado sigue reservado; el email de un cliente anonimizado se libera.

---

## 16. Diagrama ER

Líneas continuas: FK dentro del contexto. Líneas punteadas: referencias lógicas entre contextos, sin FK.

```mermaid
erDiagram
    users ||--o{ user_roles : tiene
    roles ||--o{ user_roles : asigna
    roles ||--o{ role_permissions : concede
    users ||--o{ customer_addresses : guarda
    users ||--o{ refresh_tokens : sesiones
    geo_states ||--o{ geo_municipalities : contiene
    geo_municipalities ||--o{ customer_addresses : ubica

    brands ||--o{ products : marca
    categories ||--o{ categories : padre
    products ||--o{ product_categories : clasifica
    categories ||--o{ product_categories : agrupa
    products ||--o{ product_variants : tiene
    products ||--o{ product_images : muestra

    price_lists ||--o{ variant_prices : contiene
    variant_prices ||--o{ price_periods : vigencia
    product_variants ||..o{ variant_prices : "precio de"

    warehouses ||--o{ stock_items : almacena
    stock_items ||--o{ stock_movements : registra
    warehouses ||--o{ stock_transfers : "origen y destino"
    stock_transfers ||--o{ stock_transfer_lines : traslada
    stock_transfers ||--o{ stock_movements : mueve
    stock_transfers |o--o| stock_transfers : "regreso de"
    product_variants ||..o{ stock_transfer_lines : "variante de"
    warehouses ||--o{ stock_counts : cuenta
    stock_counts ||--o{ stock_count_lines : lista
    stock_counts ||--o{ stock_movements : ajusta
    product_variants ||..o{ stock_count_lines : "variante de"
    reservations ||--o{ reservation_lines : reserva
    stock_items ||--o{ reservation_lines : aparta
    product_variants ||..o{ stock_items : "stock de"

    carts ||--o{ cart_lines : contiene
    users ||..o| carts : "carrito de"

    orders ||--o{ order_lines : contiene
    orders ||--o{ order_status_history : historial
    users ||..o{ orders : "compra"
    reservations ||..|| orders : "reserva de"

    orders ||..o| payments : "cobro de"
    payments ||--o{ payment_attempts : intentos
    payments ||--o{ refunds : reembolsos

    orders ||..o| shipments : "envío de"
    shipments ||--o{ shipment_items : incluye

    work_orders ||--o{ work_order_status_history : registra
    warehouses ||..o{ work_orders : "recibe"
    users ||..o{ work_orders : "cliente de"
    work_orders ||--o{ work_order_sales : "la cobran"
    orders ||..o| work_order_sales : "cobra"

    promotions ||--o{ promotion_targets : "se limita a"
    products ||..o{ promotion_targets : "producto"
    categories ||..o{ promotion_targets : "categoría"
    brands ||..o{ promotion_targets : "marca"
```

---

## 17. Work Orders

Desde T-189 parte b (ADR-0165, ADR-0166), migración `20261015140000_work_orders`. Las referencias a Identity e Inventory son lógicas, sin FK.

### 17.1 `work_orders`

La nota de servicio del equipo que un cliente deja en la tienda física.

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| number | bigserial | No | `UNIQUE`; de una secuencia, se muestra como el folio `OT-000123` (BR-WRK-01) |
| status | enum `work_order_status` | No | `RECEIVED`, `DIAGNOSED`, `IN_REPAIR`, `READY`, `DELIVERED`, `CANCELLED` (BR-WRK-03) |
| customer_id | uuid | Sí | El cliente registrado ligado; referencia lógica a `users` |
| customer_name | text | Sí | Hasta 120 caracteres (la aplicación lo valida); `NULL` solo una vez anonimizada |
| customer_phone | char(10) | Sí | `CHECK (customer_phone ~ '^[0-9]{10}$')`; `NULL` solo una vez anonimizada |
| customer_email | text | Sí | Sin espacios y en minúsculas |
| equipment_type | text | No | Hasta 60 caracteres |
| equipment_brand, equipment_model, serial_number | text | Sí | Hasta 60 caracteres cada uno |
| accessories | text | Sí | Hasta 500 caracteres |
| equipment_condition | text | Sí | Cómo se recibió; hasta 1,000 caracteres |
| reported_fault | text | Sí | Hasta 2,000 caracteres; `NULL` solo una vez anonimizada |
| diagnosis, work_performed | text | Sí | Hasta 4,000 caracteres cada uno |
| estimated_cost | integer | Sí | Centavos de MXN, informativo (BR-WRK-05); `CHECK (estimated_cost >= 0)` |
| warehouse_id | uuid | No | El almacén de la tienda que lo recibió; referencia lógica a `warehouses` |
| received_by | uuid | No | Quién lo recibió; referencia lógica a `users` |
| technician_id | uuid | Sí | El técnico asignado; referencia lógica a `users` |
| received_at | timestamptz(3) | No | Lo escribe el reloj de la API (ADR-0124) |
| closed_at | timestamptz(3) | Sí | Al entregarla o cancelarla; los plazos de conservación cuentan desde aquí (ADR-0167) |
| blocked_at | timestamptz(3) | Sí | Cuándo se bloquearon los datos del cliente; `CHECK (blocked_at IS NULL OR closed_at IS NOT NULL)` |
| anonymized_at | timestamptz(3) | Sí | Cuándo se anonimizaron; `CHECK (anonymized_at IS NULL OR closed_at IS NOT NULL)` |
| version | integer | No | Default 1; bloqueo optimista |
| created_at, updated_at | timestamptz(3) | No | Los escribe el reloj de la API |

- **Índices:** `(status, received_at DESC)`, `(received_at DESC)`, `(customer_id)` y `work_orders_retention_idx` sobre `(closed_at)` mientras `anonymized_at IS NULL`, para el job de conservación (ADR-0167). La búsqueda por nombre, teléfono o número de serie usa `ILIKE` sin índice, como los demás listados administrativos.
- **Escrituras:** un cambio guarda solo sobre la versión que leyó (`UPDATE … WHERE version = …`). Los cambios del staff llevan su versión; bloquear y anonimizar no la llevan, así que bloquean la fila primero (`SELECT … FOR UPDATE`, ADR-0167).
- **Datos del cliente:** `CHECK (anonymized_at IS NOT NULL OR (customer_name IS NOT NULL AND customer_phone IS NOT NULL AND reported_fault IS NOT NULL))`: solo una orden de trabajo anonimizada queda sin ellos (migración `20261016120000_work_orders_retention`).

### 17.2 `work_order_status_history`

| Campo | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| work_order_id | uuid | FK → `work_orders.id` `RESTRICT` |
| from_status | enum `work_order_status` | `NULL` al recibir el equipo |
| to_status | enum `work_order_status` | — |
| actor_id | uuid | La cuenta de staff que hizo el cambio |
| note | text | Nota del cambio; obligatoria al cancelar, hasta 500 caracteres |
| occurred_at | timestamptz(3) | — |

- **Índices:** `(work_order_id, occurred_at)`. Append-only.

### 17.3 `work_order_sales`

Las ventas de mostrador que cobran una orden de trabajo (T-189 parte c, ADR-0167, BR-WRK-06), migración `20261015160000_work_order_sales`.

| Campo | Tipo | Notas |
|---|---|---|
| work_order_id | uuid | FK → `work_orders.id` `RESTRICT` |
| order_id | uuid | La venta; referencia lógica a `orders`. `UNIQUE`: una venta cobra una sola orden de trabajo |
| linked_by | uuid | Quién la ligó; referencia lógica a `users` |
| linked_at | timestamptz(3) | Lo escribe el reloj de la API |

- **PK:** `(work_order_id, order_id)`. Desligar borra la fila; la venta queda libre para otra orden de trabajo.
- **Escrituras:** al guardar la orden de trabajo sobre su versión (§17.1); si otra la ligó a la vez, el índice único responde con `duplicate-value`.

## 18. Promotions

Desde T-200 parte a (ADR-0168), migración `20261016140000_promotions`; los cupones, desde la parte c, con `20261017140000_promotions_coupons`. Las referencias a Catalog e Identity son lógicas, sin FK.

### 18.1 `promotions`

| Campo | Tipo | Nulo | Notas |
|---|---|---|---|
| id | uuid | No | PK |
| name | text | No | Hasta 120 caracteres (la aplicación lo valida); lo ve el cliente |
| percentage | integer | Sí | `CHECK (percentage BETWEEN 1 AND 100)` |
| amount_off | integer | Sí | Centavos de MXN, una vez por orden; `CHECK (amount_off > 0)` |
| online, in_store | boolean | No | Los canales donde aplica; `CHECK (online OR in_store)` |
| minimum_subtotal | integer | Sí | Centavos de MXN, sobre el subtotal con IVA; `CHECK (minimum_subtotal > 0)` |
| starts_at | timestamptz(3) | No | — |
| ends_at | timestamptz(3) | Sí | No se incluye; `CHECK (ends_at > starts_at)` |
| ended_at | timestamptz(3) | Sí | Cuándo se terminó a mano |
| ended_by | uuid | Sí | Quién la terminó; referencia lógica a `users`. `CHECK ((ended_at IS NULL) = (ended_by IS NULL))` |
| created_by | uuid | No | Quién la creó; referencia lógica a `users` |
| code | text | Sí | El código de un cupón, en mayúsculas; `NULL` en una automática. Único; `CHECK (code ~ '^[A-Z0-9-]{4,30}$')` |
| usage_limit | integer | Sí | Usos en total del cupón; `NULL` sin límite. `CHECK (usage_limit >= 1)` |
| once_per_customer | boolean | No | Default `false`; cada cliente usa el cupón una vez |
| uses | integer | No | Default 0; las órdenes que cuentan un uso. `CHECK (uses >= 0)`; puede pasar `usage_limit` con un pago tardío |
| version | integer | No | Default 1; bloqueo optimista |
| created_at, updated_at | timestamptz(3) | No | Los escribe el reloj de la API (ADR-0124) |

- **Descuento:** `CHECK ((percentage IS NULL) <> (amount_off IS NULL))`: exactamente uno de los dos (BR-PRM-01).
- **Estado:** no se guarda; sale de `starts_at`, `ends_at` y `ended_at` al consultar (BR-PRM-04).
- **Cupón:** `promotions_coupon_check`: sin `code`, ni `usage_limit`, ni `once_per_customer`, y `uses` en 0 (BR-PRM-10 y 11).
- **Índices:** `(starts_at DESC)`, el orden por defecto del listado; único de `code`, `promotions_code_key`.
- **Escrituras:** un cambio guarda solo sobre la versión que leyó (`UPDATE … WHERE version = …`), sin escribir `uses`. Los usos cambian con `UPDATE promotions SET uses = uses + 1 WHERE id = … AND (usage_limit IS NULL OR uses < usage_limit)`, en la transacción de la orden, que bloquea la fila hasta que termina: una segunda orden espera y vuelve a evaluar el límite (BR-PRM-12). Devolver un uso nunca baja de 0. Nunca se borra (BR-PRM-05).

### 18.2 `promotion_targets`

Los productos, categorías y marcas a los que se limita una promoción; ninguno, toda la compra.

| Campo | Tipo | Notas |
|---|---|---|
| promotion_id | uuid | FK → `promotions.id` `RESTRICT` |
| target_type | enum `promotion_target_type` | `PRODUCT`, `CATEGORY` o `BRAND` |
| target_id | uuid | Referencia lógica a `products`, `categories` o `brands`, según `target_type` |

- **PK:** `(promotion_id, target_type, target_id)`: cada uno una vez por promoción.
- **Índices:** `(target_type, target_id)`, para encontrar las promociones de un producto, una categoría o una marca (parte b).
- **Escrituras:** al guardar la promoción sobre su versión; si cambiaron, se reemplazan todas.
