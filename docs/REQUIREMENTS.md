# REQUIREMENTS — Especificación técnica

Especificación funcional del MVP derivada de las decisiones registradas (`DECISIONS.md`, ADR-0001 a ADR-0079), el modelo de dominio (`DOMAIN_MODEL.md`) y las reglas de negocio (`BUSINESS_RULES.md`).

**Estado:** aprobada (T-002, 2026-09-26).

Convenciones:

- **UC-xxx:** caso de uso. **BR-xxx:** regla de negocio. **E-xx:** error. **P-xx:** decisión pendiente (`PROGRESS.md`).
- Lo que no está decidido se marca como PENDIENTE DE DECISIÓN con su P-xx. Nada de este documento agrega requisitos que no provengan de una decisión registrada.
- Grupos de rutas (ADR-0036): público `/v1/...`, cliente `/v1/me/...`, administración `/v1/admin/{contexto}/...`, webhooks `/v1/webhooks/{proveedor}`. Las rutas concretas se definen en T-005.

---

## 1. Actores

| Actor | Descripción | Autenticación | Fuente |
|---|---|---|---|
| Visitante | Cualquier persona sin sesión | Ninguna | ADR-0036 |
| Cliente invitado | Compra sin cuenta con email de contacto; no verifica email | Ninguna | ADR-0010, ADR-0044 |
| Cliente registrado | Cuenta de tipo cliente; necesita email verificado para comprar | JWT | ADR-0023, ADR-0044 |
| Staff — Superadministrador | Todos los permisos; único que gestiona staff y roles | JWT | ADR-0043 |
| Staff — Administrador | Todos los permisos excepto `staff.manage` | JWT | ADR-0043 |
| Staff — Operador | Catálogo, precios, inventario, envíos; lectura de pedidos y clientes | JWT | ADR-0043 |
| Staff — Vendedor | Coloca pedidos en la tienda física a nombre de un cliente; lectura de pedidos, clientes, catálogo e inventario | JWT | ADR-0161 |
| Proveedor de pago | Envía webhooks (PayPal semiimplementado y no habilitado) | Firma del proveedor | ADR-0040 |
| Sistema | Jobs programados y reacciones a eventos | — | ADR-0029 |
| Operador técnico | Ejecuta el script de creación del primer superadministrador | Acceso al servidor | ADR-0043 |

Reglas transversales: las cuentas son de tipo cliente o staff (BR-USR-08); el staff no compra para sí, pero coloca pedidos a nombre de un cliente en la tienda física (BR-ORD-19); los clientes no tienen roles.

---

## 2. Módulos

| Módulo | Responsabilidad en el MVP | Fuera del MVP |
|---|---|---|
| Identity & Access | Registro, autenticación, verificación de email, cuentas de staff, roles, permisos, direcciones | 2FA (preparado, ADR-0048) |
| Catalog | Productos, variantes, imágenes, categorías, marcas, publicación | Código de barras del fabricante (GTIN) en la versión 1.4 (ADR-0163); carga masiva de productos en la 1.5 (ADR-0164); productos solo en tienda, como los servicios, en la 1.6 (ADR-0165) |
| Pricing | Una lista predeterminada, precios inmediatos y programados | Listas adicionales (modelo preparado, ADR-0039) |
| Inventory | Un almacén, stock, reservas, movimientos | Varios almacenes operando (modelo preparado; versión 1.1, ADR-0160); carga masiva de entradas en la versión 1.5 (ADR-0164) |
| Shopping | Carrito de invitado y de cliente registrado | — |
| Ordering | Checkout, órdenes, consulta de invitado, cancelación | Promociones (versión 1.7, ADR-0168), devoluciones, enlace de acceso al pedido por correo (ADR-0077), pedidos colocados por el staff (versión 1.2, ADR-0161) |
| Payments | Pago manual en tienda, con su método desde la versión 1.2 (ADR-0161); habilitado desde la API en la versión 1.3 (ADR-0162) | PayPal (ADR-0158), Mercado Pago, Stripe, métodos asíncronos |
| Shipping | Envíos manuales (por paquetería o entrega propia), costo fijo con envío gratis por monto | Integración con paqueterías, envíos parciales, recoger en tienda (ADR-0078; entrega en tienda de las ventas de mostrador en la versión 1.2, ADR-0161) |
| Work Orders | — | Órdenes de trabajo: la nota de servicio, con folio, equipo recibido, diagnóstico, estados y las ventas que la cobran (versión 1.6, ADR-0165) |
| Promotions | — | Promociones automáticas y cupones, con porcentaje o monto fijo, para toda la compra o para ciertos productos, categorías o marcas (versión 1.7, ADR-0168) |
| Transversales | Auditoría técnica, notificaciones, jobs | Facturación electrónica (CFDI) |

---

## 3. Entidades y estados

Detalle de atributos en `DOMAIN_MODEL.md` y `DATABASE.md`. Aquí se fijan los ciclos de vida.

### 3.1 Order (ADR-0009, ADR-0012, ADR-0021)

Estados: PendingPayment, Paid, AwaitingManualFulfillment, Shipped, Delivered, Cancelled, Expired, Refunded.

| Desde | Hacia | Disparador | Fuente |
|---|---|---|---|
| — | PendingPayment | UC-ORD-02 colocar orden | ADR-0019 |
| PendingPayment | Paid | Pago capturado con reserva vigente | ADR-0011 |
| PendingPayment | Expired | Vence la reserva (job) | BR-ORD-07 |
| PendingPayment | Cancelled | Cancelación por staff | ADR-0021 |
| Expired | Paid | Pago tardío y hay stock para reservar | ADR-0012 |
| Expired | AwaitingManualFulfillment | Pago tardío sin stock | ADR-0012 |
| Paid | Shipped | Envío marcado como despachado | ADR-0041 |
| Paid | Cancelled | Cancelación por staff; inicia el reembolso total | ADR-0051 |
| Paid | Delivered | El staff entrega en la tienda una venta de mostrador (`IN_STORE`), sin envío | ADR-0161 |
| AwaitingManualFulfillment | Paid | Staff consigue stock y resuelve | ADR-0012 |
| AwaitingManualFulfillment | Cancelled | Cancelación por staff; inicia el reembolso total | ADR-0051 |
| Cancelled (con pago capturado) | Refunded | Reembolso confirmado (proveedor o registro manual) | ADR-0051 |
| Shipped | Delivered | Envío marcado como entregado | ADR-0041 |
| Shipped | Shipped (sin cambio) | Entrega fallida o devolución del envío | ADR-0053 |

Estados terminales: Delivered, Refunded, y Cancelled cuando no hubo pago capturado. Una orden Cancelled con pago capturado espera la confirmación del reembolso. Expired no es terminal (puede recibir un pago tardío).

### 3.2 Payment (ADR-0013, ADR-0040)

Estados: Pending, RequiresAction, Authorized, Captured, Failed, Cancelled, PartiallyRefunded, Refunded. Un Payment por orden; transiciones monótonas (BR-PAY-05). Con el método manual, el registro del staff lleva el Payment a Captured. PartiallyRefunded no se usa en el MVP (reembolsos parciales fuera de alcance, ADR-0018).

### 3.3 Reservation (ADR-0011)

Estados: Active → Committed (pago confirmado) | Released (orden cancelada) | Expired (TTL de 20 minutos).

### 3.4 Shipment (ADR-0041)

Estados (ADR-0050, ADR-0053): Pending → Dispatched → Delivered | DeliveryFailed; DeliveryFailed → Returned (manual, cuando la mercancía regresa). Delivered y Returned son terminales. Despachar lleva la orden a Shipped y entregar la lleva a Delivered (sección 3.1); la entrega fallida y la devolución no cambian el estado de la orden, que permanece en Shipped (ADR-0053). Un envío se despacha por paquetería o como entrega propia (ADR-0078). Los estados de paquetería (guía generada, en tránsito) están previstos pero no se implementan en el MVP.

### 3.5 Otras entidades

| Entidad | Estados | Fuente |
|---|---|---|
| User | Active, Suspended, Anonymized (solo clientes). El email verificado es un dato (`emailVerifiedAt`), no un estado; el cambio de contraseña obligatorio del staff es un indicador | ADR-0038, ADR-0043, ADR-0044, ADR-0067 |
| Product | Draft, Published, Archived | DOMAIN_MODEL |
| ProductVariant | Activa, Descontinuada | ADR-0038 |
| Category, Brand | Activa, Desactivada (o borrada si está vacía) | ADR-0038 |
| Cart | Active, CheckedOut, Merged | DOMAIN_MODEL |
| PriceList | Activa (la predeterminada no se desactiva) | ADR-0039 |
| Warehouse | Activo o Inactivo; puede haber varios activos, con prioridad (ADR-0160) | ADR-0038, ADR-0160 |
| WorkOrder | Recibida → Diagnosticada → En reparación → Lista → Entregada, hacia adelante y saltando pasos; Cancelada, con nota, antes de Entregada | ADR-0165, ADR-0166 |

Reactivación (ADR-0076): User SUSPENDED → ACTIVE; Product ARCHIVED → DRAFT; ProductVariant Descontinuada → Activa; Category y Brand Desactivada → Activa. La anonimización es irreversible.

---

## 4. Permisos

Catálogo y roles de ADR-0043.

| Permiso | Superadministrador | Administrador | Operador | Vendedor (ADR-0161) |
|---|---|---|---|---|
| `catalog.read` | ✓ | ✓ | ✓ | ✓ |
| `catalog.write` | ✓ | ✓ | ✓ | — |
| `pricing.read`, `pricing.write` | ✓ | ✓ | ✓ | — |
| `inventory.read` | ✓ | ✓ | ✓ | ✓ |
| `inventory.write` | ✓ | ✓ | ✓ | — |
| `orders.read` | ✓ | ✓ | ✓ | ✓ |
| `orders.manage` | ✓ | ✓ | — | — |
| `orders.read-blocked` (ADR-0152) | ✓ | ✓ | — | — |
| `work-orders.read-blocked` (ADR-0167) | ✓ | ✓ | — | — |
| `orders.place` (ADR-0161) | ✓ | ✓ | — | ✓ |
| `payments.manage` | ✓ | ✓ | — | — |
| `payments.configure` (ADR-0162) | ✓ | — | — | — |
| `shipping.manage` | ✓ | ✓ | ✓ | — |
| `shipping.configure` | ✓ | ✓ | — | — |
| `customers.read` | ✓ | ✓ | ✓ | ✓ |
| `customers.manage` | ✓ | ✓ | — | — |
| `staff.manage` | ✓ | — | — | — |
| `audit.read` | ✓ | ✓ | — | — |
| `events.manage` (ADR-0150) | ✓ | ✓ | — | — |
| `work-orders.read`, `work-orders.manage` (ADR-0165) | ✓ | ✓ | — | ✓ |
| `promotions.read` (ADR-0168) | ✓ | ✓ | — | ✓ |
| `promotions.manage` (ADR-0168) | ✓ | ✓ | — | — |

`shipping.configure` (ADR-0075) lo tienen solo Superadministrador y Administrador: el Operador gestiona envíos, pero no cambia el costo de envío ni el umbral de envío gratis. `payments.configure` lo tiene solo el Superadministrador, y ningún otro rol puede tenerlo (BR-USR-21, ADR-0162). El Vendedor coloca pedidos en la tienda física, pero no registra su pago (`payments.manage`): quien coloca el pedido no confirma que se pagó (ADR-0161). El Vendedor, que atiende el mostrador, también recibe equipos y lleva sus órdenes de trabajo (ADR-0165).

---

## 5. Casos de uso

Columna **Acceso**: Público, Cliente (registrado autenticado), Staff (`permiso`), Sistema.

### 5.1 Identity & Access

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-IAM-01 | Registrar cliente | Público | BR-USR-01, BR-USR-10, BR-USR-15 |
| UC-IAM-02 | Verificar email con enlace | Público | BR-USR-11, ADR-0046 |
| UC-IAM-03 | Reenviar verificación | Público | ADR-0046; respuesta no revela si el email existe |
| UC-IAM-04 | Iniciar sesión | Público | BR-USR-02, ADR-0023, ADR-0048 |
| UC-IAM-05 | Renovar sesión | Público (refresh token) | ADR-0023 |
| UC-IAM-06 | Cerrar sesión | Cliente o Staff | ADR-0023 |
| UC-IAM-07 | Solicitar recuperación de contraseña | Público | BR-USR-16, ADR-0056 |
| UC-IAM-08 | Restablecer contraseña | Público (token) | BR-USR-10, BR-USR-16, ADR-0056 |
| UC-IAM-09 | Cambiar contraseña (incluido el cambio obligatorio del staff) | Cliente o Staff | BR-USR-09, BR-USR-10 |
| UC-IAM-10 | Cambiar email | Cliente | BR-USR-11 |
| UC-IAM-11 | Gestionar direcciones | Cliente | BR-ADR-01 a BR-ADR-04, ADR-0057 |
| UC-IAM-12 | Solicitar eliminación de cuenta u otro derecho ARCO | Canal externo (sin API); lo ejecuta el staff | BR-USR-06, ADR-0067 |
| UC-IAM-13 | Crear cuenta de staff con contraseña temporal | Staff (`staff.manage`) | BR-USR-09 |
| UC-IAM-14 | Asignar roles a staff | Staff (`staff.manage`) | BR-USR-03 |
| UC-IAM-15 | Crear, editar y borrar roles | Staff (`staff.manage`) | BR-USR-04, BR-USR-07 |
| UC-IAM-16 | Suspender y reactivar staff | Staff (`staff.manage`) | BR-USR-03, BR-USR-06, BR-USR-14 |
| UC-IAM-17 | Consultar clientes | Staff (`customers.read`) | — |
| UC-IAM-18 | Suspender y reactivar cliente | Staff (`customers.manage`) | BR-USR-02, BR-USR-14 |
| UC-IAM-19 | Anonimizar cliente o comprador invitado | Staff (`customers.manage`) | BR-USR-06, BR-PRIV-03, ADR-0067 |
| UC-IAM-20 | Crear el primer superadministrador | Operador técnico (script, sin API) | ADR-0043 |
| UC-IAM-21 | Cargar o actualizar el catálogo de estados y municipios | Operador técnico (script, sin API) | BR-ADR-03, ADR-0057 |
| UC-IAM-22 | Consultar estados y municipios | Público | ADR-0057 |
| UC-IAM-23 | Consultar la política de conservación vigente | Público | ADR-0149, ADR-0152 |

Criterios de aceptación:

- **UC-IAM-01:** pide email, contraseña, nombres, apellidos y la versión del aviso de privacidad presentada; se rechaza una contraseña fuera de 15–64 caracteres o presente en la lista de contraseñas comunes; se rechaza un email ya registrado; la cuenta queda de tipo cliente y sin verificar; se envía el enlace de verificación. Si el email ya está registrado, la respuesta lo indica para que el usuario inicie sesión o recupere su cuenta (ADR-0062); el registro tiene rate limiting.
- **UC-IAM-02:** el enlace usa la URL base del frontend configurada (ADR-0056); un enlace válido marca el email como verificado; un enlace usado, vencido o invalidado por un reenvío se rechaza.
- **UC-IAM-03:** la respuesta es idéntica exista o no el email; el reenvío invalida el enlace anterior; aplica límite de frecuencia.
- **UC-IAM-04:** credenciales válidas devuelven token de acceso y refresh token en un objeto con campos nombrados; un usuario suspendido no obtiene tokens; un staff con contraseña temporal recibe el desenlace "cambio de contraseña obligatorio"; los intentos fallidos se auditan y tienen rate limiting. Email inexistente, contraseña incorrecta y cuenta suspendida producen la misma respuesta de credenciales no válidas (ADR-0062).
- **UC-IAM-05:** cada renovación rota el refresh token; presentar uno ya rotado revoca toda la sesión; un refresh token vencido (7 días) o revocado se rechaza.
- **UC-IAM-06:** el refresh token queda revocado, y los tokens de acceso de esa sesión dejan de servir en la siguiente solicitud (ADR-0114; antes se aceptaba que siguieran válidos hasta vencer).
- **UC-IAM-07:** respuesta idéntica exista o no el email; no envía correo a cuentas suspendidas; límite de frecuencia por email y por IP; el nuevo enlace invalida los anteriores; el enlace usa la URL base del frontend configurada.
- **UC-IAM-08:** token de un solo uso, vigente 30 minutos; la nueva contraseña cumple ADR-0047; revoca todas las sesiones del usuario; envía un correo avisando del cambio; se audita.
- **UC-IAM-09:** exige la contraseña actual (la temporal, en el cambio obligatorio del staff); aplica la política de ADR-0047; se audita. Revoca las demás sesiones del usuario, conserva la actual y envía un aviso por correo (ADR-0072).
- **UC-IAM-10:** el nuevo email queda sin verificar y el cliente no puede comprar hasta verificarlo.
- **UC-IAM-11:** valida el formato de dirección de ADR-0057 (código postal de 5 dígitos, teléfono de 10 dígitos, estado y municipio de la lista cerrada y municipio perteneciente al estado); máximo 10 direcciones; solo municipios activos para direcciones nuevas.
- **UC-IAM-13:** solo `staff.manage`; la contraseña temporal la genera el sistema con al menos 15 caracteres; la cuenta exige cambio de contraseña en el primer inicio de sesión; se audita.
- **UC-IAM-14 / 16:** no se puede dejar al sistema sin superadministrador; se audita.
- **UC-IAM-15:** solo permisos del catálogo en código; no se borra un rol con usuarios.
- **UC-IAM-16 / 18 (reactivación):** solo desde SUSPENDED; exige motivo y `version`; se audita como evento de seguridad; el staff reactivado recibe una contraseña temporal nueva, mostrada solo en la respuesta, y debe cambiarla en el siguiente inicio de sesión; el cliente reactivado conserva su contraseña y su verificación de email; una cuenta anonimizada no se reactiva.
- **UC-IAM-18:** el cliente suspendido no puede iniciar sesión ni renovar tokens.
- **UC-IAM-19:** si hay órdenes sin concluir, no se ejecuta hasta que terminen; vacía email, nombres, apellidos y hash de contraseña (estado ANONYMIZED, email liberado); revoca y borra tokens; borra direcciones y carritos; elimina email de contacto y datos de identificación de las direcciones de órdenes y envíos, conservando estado, municipio y código postal; se audita sin valores personales.
- **UC-IAM-20:** crea un superadministrador con datos de variables de entorno; no existe ningún usuario predeterminado en el repositorio ni en migraciones.
- **UC-IAM-21:** importa el catálogo del INEGI desde un archivo descargado; es idempotente; los municipios que ya no aparecen se marcan inactivos, sin borrarse.
- **UC-IAM-23 (ADR-0152):** responde los plazos vigentes que conservan o borran datos personales, como los configuró el operador, para el aviso de privacidad; no pide sesión y se puede guardar en cache una hora.

### 5.2 Catalog

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-CAT-01 | Listar y buscar productos de la tienda | Público | BR-PRD-06, BR-PRD-15, ADR-0028, ADR-0036, ADR-0060 |
| UC-CAT-02 | Ver detalle de producto por slug | Público | BR-PRD-06, ADR-0028 |
| UC-CAT-03 | Consultar árbol de categorías | Público | ADR-0028, BR-PRD-17 |
| UC-CAT-04 | Crear producto (borrador) | Staff (`catalog.write`) | BR-PRD-09 |
| UC-CAT-05 | Editar datos del producto | Staff (`catalog.write`) | — |
| UC-CAT-06 | Agregar variante | Staff (`catalog.write`) | BR-PRD-01, BR-PRD-02, BR-PRD-14 |
| UC-CAT-07 | Editar variante | Staff (`catalog.write`) | BR-PRD-12, ADR-0068 |
| UC-CAT-08 | Descontinuar y reactivar variante | Staff (`catalog.write`) | BR-PRD-02, BR-PRD-07, BR-PRD-13 |
| UC-CAT-09 | Publicar producto | Staff (`catalog.write`) | BR-PRD-04, BR-PRD-05 |
| UC-CAT-10 | Archivar y reactivar producto | Staff (`catalog.write`) | BR-PRD-07, BR-PRD-09, BR-PRD-13 |
| UC-CAT-11 | Subir, reordenar y borrar imágenes | Staff (`catalog.write`) | BR-PRD-08, ADR-0024, ADR-0038 |
| UC-CAT-12 | Gestionar categorías | Staff (`catalog.write`) | BR-PRD-03, BR-PRD-10, BR-PRD-13 |
| UC-CAT-13 | Gestionar marcas | Staff (`catalog.write`) | BR-PRD-10, BR-PRD-13 |
| UC-CAT-14 | Listado administrativo del catálogo | Staff (`catalog.read`) | ADR-0016 |
| UC-CAT-15 | Buscar una variante por su código (SKU o GTIN) | Staff (`catalog.read`) | BR-PRD-19, ADR-0163 |
| UC-CAT-16 | Carga masiva de productos con sus variantes | Staff (`catalog.write`) | BR-PRD-02, BR-PRD-09, BR-PRD-19, ADR-0164 |
| UC-CAT-17 | Vender un producto solo en la tienda física | Staff (`catalog.write`) | BR-PRD-20, ADR-0165 |
| UC-CAT-18 | Pedir a la IA un borrador de título y descripción de un producto | Staff (`catalog.write`) | ADR-0170 |
| UC-CAT-19 | Dar a cada producto su clase para contarlo (A, B o C) | Staff (`catalog.write`) | BR-PRD-22, ADR-0173 |

Criterios de aceptación:

- **UC-CAT-01 / 02:** solo productos publicados y variantes activas con precio vigente; un producto sin variantes con precio no aparece; imágenes siempre como arreglo (vacío si no hay) con URL absoluta; paginación, `sort` y filtros no declarados se rechazan; listados sin texto de búsqueda cacheados con TTL de 120 s e invalidada por `ProductPublished`, `ProductArchived` y `VariantDiscontinued`. Cada variante se muestra como disponible o agotada, sin cantidades (ADR-0061).
- **UC-CAT-01 (búsqueda y filtros):** búsqueda por texto en español, sin acentos y por prefijo, sobre título, marca y categorías; filtros por categoría (con subcategorías), marcas, rango de precio y solo disponibles; órdenes por relevancia, más recientes, precio y nombre; el precio de un producto es el más bajo entre sus variantes vendibles; los totales de paginación son exactos porque el filtrado ocurre en la base.
- **UC-CAT-01 / 03 (categorías y marcas inactivas):** el árbol público muestra solo categorías visibles (activas y con todos sus ancestros activos); filtrar por una categoría oculta o una marca inactiva responde 400; los productos de categorías ocultas o marcas inactivas siguen visibles, pero no como parte de esa categoría (ADR-0080).
- **UC-CAT-06:** SKU duplicado o reutilizado se rechaza; combinación de opciones repetida en el producto se rechaza. Peso (gramos) y dimensiones (centímetros) son opcionales y, si se capturan, deben ser positivos. El GTIN es opcional, con su dígito verificador, y no se repite entre variantes activas (BR-PRD-19).
- **UC-CAT-07:** SKU y opciones solo se editan si el producto nunca se ha publicado (el SKU anterior se libera); después se rechazan; no se agregan dimensiones de opciones a productos publicados; peso, dimensiones y estado se editan siempre. El GTIN se cambia o se quita siempre, también después de publicar (ADR-0163).
- **UC-CAT-09:** se rechaza sin al menos una variante activa; se permite sin precio y sin imagen.
- **UC-CAT-08 (reactivación):** solo desde descontinuada; se rechaza si otra variante activa del producto tiene la misma combinación de opciones; SKU y opciones no cambian.
- **UC-CAT-10:** el slug sigue reservado; el producto deja de mostrarse en la tienda. Reactivar lo lleva de ARCHIVED a DRAFT, conserva slug y `firstPublishedAt`, y no lo muestra en la tienda hasta que se publique.
- **UC-CAT-11:** se aceptan JPEG, PNG y WebP validados por contenido, de hasta 5 MB; el nombre en disco lo genera el servidor; borrar una imagen borra registro y archivo.
- **UC-CAT-12 / 13:** mover una categoría no crea ciclos; una categoría o marca con productos o subcategorías se desactiva en lugar de borrarse. Una categoría inactiva se reactiva solo si su padre está activa o es raíz, sin reactivar sus subcategorías; una marca inactiva se reactiva sin condiciones.
- **UC-CAT-14:** indica qué productos publicados no son visibles por falta de precio vigente (`storeVisibility`, ADR-0129).
- **UC-CAT-15 (ADR-0163):** encuentra la variante por su SKU exacto, sin distinguir mayúsculas, o por su GTIN, aunque se lea con otros ceros a la izquierda; responde todas las coincidencias, las activas primero, con su producto y si coincidieron por SKU o por GTIN; sin coincidencias, una lista vacía.
- **UC-CAT-17 (implementación, ADR-0165):** `storeOnly` en el alta, la edición, la vista, el filtro del listado y la carga masiva; un producto publicado que lo cambia sale de la tienda pública o vuelve a ella en ese momento, porque se vacía su cache; `storeVisibility` dice `STORE_ONLY`; una línea que ya estaba en un carrito queda fuera del subtotal; la venta de mostrador lo cotiza y lo coloca.
- **UC-CAT-17 (ADR-0165, versión 1.6):** un producto con `storeOnly` no aparece en la tienda pública, el carrito y el checkout en línea lo rechazan y la recompra lo omite; la venta de mostrador y los pedidos del staff lo aceptan; la marca se cambia en cualquier momento.
- **UC-CAT-16 (implementación, ADR-0164):** cada error lleva su código en su celda, también los de las filas de un producto entre sí (`differsFromProduct`, `optionNames`), los del archivo (`repeated`) y los del catálogo (`taken`); un slug, SKU o GTIN que otro cambio toma entre la revisión y el guardado responde 409 sin guardar nada; 5,000 productos de 10 categorías caben en una transacción; las plantillas de `docs/templates/` se importan sin errores.
- **UC-CAT-16 (ADR-0164, versión 1.5):** un CSV de hasta 5,000 filas, una por variante, crea productos nuevos en borrador con sus variantes, con la marca y las categorías por su slug; todo o nada, con los errores por línea y columna, y una simulación con `dryRun`; un slug que ya existe o un SKU ya usado es un error de su fila, así que repetir el archivo no cambia nada.
- **UC-CAT-19 (ADR-0173, versión 1.12):** una clase opcional por producto, `A`, `B` o `C`, en el alta, la edición, el listado (con filtros por clase y por tener o no clase) y la carga masiva; se cambia en cualquier estado del producto; una ruta la cambia en hasta 500 productos a la vez, todo o nada, para aplicar la clase sugerida por las ventas (UC-ORD-18); cada cambio se audita.
- **UC-CAT-01 / 02 (implementación, ADR-0129):** filtrar por una categoría o marca que no existe, o que está oculta o inactiva, responde 400 con el mismo código. Las imágenes de variantes que no se venden no se muestran.

### 5.3 Pricing

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-PRC-01 | Consultar precios y periodos | Staff (`pricing.read`) | — |
| UC-PRC-02 | Establecer precio inmediato | Staff (`pricing.write`) | BR-PRC-01 a BR-PRC-05 |
| UC-PRC-03 | Programar precio futuro | Staff (`pricing.write`) | BR-PRC-01, BR-PRC-05 |
| UC-PRC-04 | Cancelar precio programado no iniciado | Staff (`pricing.write`) | BR-PRC-04, ADR-0038 |
| UC-PRC-05 | Carga masiva de precios | Staff (`pricing.write`) | BR-PRC-01 a BR-PRC-05, ADR-0126 |
| UC-PRC-06 | Resolver precio vigente | Sistema (API pública del módulo) | ADR-0039 |

Criterios de aceptación:

- **UC-PRC-02:** cierra el periodo vigente y abre uno nuevo; el monto es ≥ 0; el precio de comparación, si existe, es mayor que el monto; todo en MXN.
- **UC-PRC-03:** se rechaza un periodo que empieza en el mismo instante que otro de la misma variante. Uno que cae dentro de otro lo cierra en su inicio y termina donde empieza el siguiente (ADR-0125).
- **UC-PRC-04:** un periodo ya iniciado no se puede cancelar. Al cancelar uno programado, el periodo anterior vuelve a durar hasta el siguiente (ADR-0125).
- **UC-PRC-05:** un CSV de hasta 5,000 filas; cada fila se aplica como UC-PRC-02 o UC-PRC-03, todo o nada, con los errores por línea; repetir el archivo no cambia nada (ADR-0126).
- **UC-PRC-06:** devuelve el precio de la lista predeterminada vigente en el instante indicado.

### 5.4 Inventory

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-INV-01 | Consultar y editar los almacenes | Staff (`inventory.read` / `inventory.write`) | BR-INV-08, ADR-0160 |
| UC-INV-02 | Registrar entrada de stock | Staff (`inventory.write`) | BR-INV-05 |
| UC-INV-03 | Ajustar stock con motivo | Staff (`inventory.write`) | BR-INV-01, BR-INV-05, BR-INV-11, ADR-0069 |
| UC-INV-04 | Consultar stock y movimientos | Staff (`inventory.read`) | — |
| UC-INV-05 | Reservar stock | Sistema (checkout) | BR-INV-01 a BR-INV-04, BR-INV-07 |
| UC-INV-06 | Confirmar reserva | Sistema (pago confirmado) | BR-INV-06 |
| UC-INV-07 | Liberar reserva | Sistema (cancelación) | BR-INV-03 |
| UC-INV-08 | Expirar reservas | Sistema (job cada minuto) | BR-INV-07, ADR-0029 |
| UC-INV-09 | Reintegrar stock de una orden cancelada o con envío devuelto | Staff (`inventory.write`) | BR-INV-10, ADR-0052, ADR-0053 |
| UC-INV-10 | Crear un almacén | Staff (`inventory.write`) | BR-INV-08, ADR-0160 |
| UC-INV-11 | Desactivar un almacén | Staff (`inventory.write`) | BR-INV-08, ADR-0076, ADR-0160 |
| UC-INV-12 | Carga masiva de entradas de mercancía | Staff (`inventory.write`) | BR-INV-08, BR-INV-13, BR-INV-15, ADR-0164 |
| UC-INV-13 | Trasladar existencias entre almacenes | Staff (`inventory.transfer`; consultar con `inventory.read`) | BR-INV-01, BR-INV-13, BR-INV-14, BR-INV-16, ADR-0172 |
| UC-INV-14 | Cancelar un traslado en sus primeros 10 minutos | Staff (`inventory.transfer`) | BR-INV-13, BR-INV-16, ADR-0172 |
| UC-INV-15 | Prestar existencias a otro almacén para mostrarlas | Staff (`inventory.transfer`; consultar con `inventory.read`) | BR-INV-16, BR-INV-17, ADR-0172 |
| UC-INV-16 | Cerrar un préstamo con lo que regresó | Staff (`inventory.transfer`) | BR-INV-13, BR-INV-17, ADR-0172 |
| UC-INV-17 | Registrar dónde está cada producto en cada almacén | Staff (`inventory.count`; consultar con `inventory.read`) | BR-INV-18, ADR-0173 |
| UC-INV-18 | Abrir una hoja de conteo de un almacén | Staff (`inventory.write`; consultar con `inventory.read`) | BR-INV-19, ADR-0173 |
| UC-INV-19 | Contar a ciegas las líneas de una hoja | Staff (`inventory.count`) | BR-INV-19, BR-INV-20, ADR-0173 |
| UC-INV-20 | Revisar, aplicar o cancelar una hoja de conteo | Staff (`inventory.write`) | BR-INV-01, BR-INV-13, BR-INV-20, ADR-0173 |

Criterios de aceptación:

- **UC-INV-03:** un ajuste que deje `onHand` por debajo de `reserved` o de cero se rechaza; todo ajuste registra movimiento y motivo, y se audita. El motivo se elige del catálogo de ADR-0069 y su dirección se valida (por ejemplo, Dañado solo resta); con "Otro", la nota es obligatoria.
- **UC-INV-05:** todo o nada, en un solo almacén: el primero por prioridad que tiene todo el pedido, y el siguiente si otra orden se llevó las unidades antes (ADR-0160); con N solicitudes concurrentes sobre el mismo stock nunca se reserva más que lo disponible (prueba de concurrencia contra PostgreSQL real); a lo sumo una reserva activa por orden.
- **UC-INV-06:** `onHand` y `reserved` disminuyen en la cantidad reservada; la reserva pasa a Committed. Confirmar dos veces no repite nada, y una reserva activa se confirma aunque haya pasado su `expiresAt`, mientras el job no la venza (ADR-0128).
- **UC-INV-07:** `reserved` vuelve a disminuir y la reserva pasa a Released, una sola vez (ADR-0128).
- **UC-INV-08:** las reservas vencidas se liberan en el minuto siguiente a su vencimiento, por lotes e idempotente.
- **UC-INV-09:** solo para órdenes canceladas cuyo stock se había confirmado o con envío en Returned; admite cantidades parciales; la suma reintegrada por línea no supera lo vendido; genera movimiento con motivo y referencia a la orden; se audita. El motivo es Orden cancelada o Envío devuelto, según el caso. Se pide desde Ordering, que le pasa a Inventory las líneas y lo vendido de cada una (P-73, ADR-0132).
- **UC-INV-09 (implementación, ADR-0142):** exige `Idempotency-Key`; lo vendido cuenta solo si el stock de la orden se confirmó; un reintegro que pasaría de lo vendido en alguna línea no reintegra nada; la orden se bloquea, así que dos reintegros de la misma orden se esperan.
- **UC-INV-10:** el almacén nace activo, con un código único de 2 a 20 mayúsculas, dígitos y guiones, y una prioridad de 1 a 1000; desde entonces recibe mercancía y reserva pedidos por su prioridad (ADR-0160).
- **UC-INV-11:** para siempre (ADR-0076); se rechaza si el almacén tiene unidades reservadas o es el último activo. Conserva su stock, que los ajustes pueden mover. Una reserva o una entrada en curso en el almacén termina antes de la desactivación, y dos desactivaciones a la vez nunca dejan ninguno activo (ADR-0160).
- **UC-INV-12 (implementación, ADR-0164):** cada fila deja su movimiento `RECEIPT`, en el orden del archivo, aunque el SKU se repita; un almacén desactivado mientras la carga espera, o una existencia que pasaría de 2,147,483,647 unidades, es un error de su fila; la carga suma sobre lo que dejó un cambio que terminó antes; el mismo archivo enviado dos veces a la vez se guarda una sola vez; 5,000 filas caben en una transacción; la plantilla `docs/templates/stock.csv` se importa sin errores después de la de productos.
- **UC-INV-12 (ADR-0164, versión 1.5):** un CSV de hasta 5,000 filas, cada una una entrada de mercancía (UC-INV-02) por SKU y código de almacén activo; todo o nada, con los errores por línea y columna, y una simulación con `dryRun`; un archivo idéntico a uno ya cargado se rechaza, con la fecha de la carga anterior.
- **UC-INV-13 (ADR-0172, versión 1.11):** una o más variantes salen de un almacén y entran a otro activo y distinto en una sola transacción, o no se mueve nada; solo se mueven unidades disponibles, nunca reservadas; cada línea deja un movimiento `TRANSFER` en cada almacén, ligado al traslado; el traslado lleva un folio `T-` consecutivo, un motivo (vender, surtir u otro con nota) y quién lo registró; un reintento con la misma `Idempotency-Key` no mueve dos veces; dos traslados de las últimas unidades a la vez dejan pasar uno, y dos en sentidos contrarios no se bloquean; se audita.
- **UC-INV-15 (ADR-0172, versión 1.11):** un traslado de tipo préstamo, con folio `P-`, motivo `SHOW` y una hora de regreso de 5 minutos a 24 horas después; las unidades pasan al otro almacén al registrarlo, así que una venta ahí sale de ellas sin otro paso; queda abierto hasta que se cierra; un préstamo abierto pasada su hora sale vencido en el listado, sin cambiar la existencia; se cancela como un traslado, en sus primeros 10 minutos y mientras siga abierto.
- **UC-INV-16 (ADR-0172, versión 1.11):** con la versión leída y lo que regresó de cada línea del préstamo, todas una vez, de 0 a lo prestado; lo que regresó vuelve al origen con un traslado de regreso ligado al préstamo, que no se cancela, aunque el origen esté inactivo; lo demás se queda; se rechaza si el destino ya no tiene disponible lo que regresó; dos cierres a la vez dejan uno; lo cierra cualquiera con `inventory.transfer`; se audita.
- **UC-INV-14 (ADR-0172, versión 1.11):** solo en los 10 minutos que siguen al registro y una vez; regresa las unidades al origen con movimientos contrarios, sin borrar los del traslado; se rechaza si el destino ya no tiene las unidades disponibles; exige la versión leída; lo cancela cualquiera con `inventory.transfer`; se audita.
- **UC-INV-17 (ADR-0173, versión 1.12):** una ubicación opcional por variante y almacén, de 1 a 20 caracteres, en mayúsculas; se registra aunque la variante no tenga unidades ahí, y se quita; el listado de existencias filtra por ubicación exacta, por prefijo y por tener o no ubicación; un traslado no la cambia; cada cambio se audita.
- **UC-INV-18 (ADR-0173, versión 1.12):** se abre para un almacén con una ubicación o un prefijo, una categoría, una clase (la C incluye a los productos sin clase), o con una lista de variantes; toma de 1 a 1,000 variantes, con existencia o con ubicación en ese almacén, ordenadas por ubicación y SKU; folio `C-` consecutivo; una variante que ya está en otra hoja abierta del almacén se rechaza y no se abre nada; se audita.
- **UC-INV-19 (ADR-0173, versión 1.12):** de 0 a 100,000 por línea; guarda las físicas de ese momento para comparar; una variante que no estaba se agrega al final; quien no tiene `inventory.write` no ve lo esperado ni la diferencia; varias personas cuentan la misma hoja a la vez; no se audita.
- **UC-INV-20 (ADR-0173, versión 1.12):** con la versión leída; recontar quita lo contado de una línea; aplicar exige `Idempotency-Key` y crea un ajuste `PHYSICAL_COUNT` ligado a la hoja por cada línea contada con diferencia, sobre las físicas de ahora; lo no contado no se toca; una línea que dejaría menos físicas que las apartadas no se aplica y se informa, y las demás sí; cancelar no ajusta nada; una hoja aplicada o cancelada ya no cambia; se audita.

### 5.5 Shopping

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-CRT-01 | Crear carrito | Público o Cliente | ADR-0010 |
| UC-CRT-02 | Agregar ítem | Público o Cliente | BR-CRT-01, BR-CRT-02 |
| UC-CRT-03 | Cambiar cantidad | Público o Cliente | BR-CRT-02 |
| UC-CRT-04 | Quitar ítem | Público o Cliente | — |
| UC-CRT-05 | Ver carrito con precios y disponibilidad | Público o Cliente | BR-CRT-04 |
| UC-CRT-06 | Fusionar carrito de invitado después de iniciar sesión | Cliente | BR-CRT-05, BR-CRT-09, ADR-0059 |
| UC-CRT-07 | Eliminar carritos de invitado inactivos | Sistema (job diario) | BR-CRT-06 |
| UC-CRT-08 | Restaurar el carrito al expirar una orden | Sistema (`OrderExpired`) | BR-CRT-10, ADR-0054 |
| UC-CRT-09 | Copiar una orden cancelada a un carrito | Cliente o invitado dueño de la orden; Staff (`orders.manage`) como apoyo | BR-CRT-11, ADR-0055 |

Criterios de aceptación:

- **UC-CRT-01:** el carrito de invitado se identifica con un `cartId` opaco, aleatorio y no adivinable devuelto por la API, sin cookies; un cliente registrado tiene a lo sumo un carrito activo; una cuenta de staff no puede tener carrito (BR-USR-08).
- **UC-CRT-02 / 03:** cantidad entre 1 y 30; agregar una variante existente suma a su línea; se rechaza una variante inexistente o no vendible.
- **UC-CRT-05:** precios calculados al leer desde Pricing; nunca se toman del carrito. Cada línea indica si la cantidad pedida puede surtirse, sin revelar la cantidad disponible (ADR-0061).
- **UC-CRT-01 a 05 (implementación, ADR-0131):** cada cambio bloquea el carrito, así que dos cambios simultáneos nunca dejan una línea con más de 30 unidades. Un carrito tiene como máximo 100 variantes distintas. Cada línea muestra la imagen principal de su variante o, si no tiene, la del producto.
- **UC-CRT-06:** endpoint explícito que recibe el `cartId` del invitado; suma cantidades y limita cada línea a 30 sin aviso; si el cliente no tiene carrito activo, el carrito de invitado pasa a su cuenta; el carrito fusionado queda en Merged y ya no se puede modificar; repetir la fusión no vuelve a sumar; se rechaza un carrito con dueño o una cuenta de staff.
- **UC-CRT-08:** las líneas de la orden expirada se suman al carrito activo del cliente registrado o reactivan el carrito original (invitados, o registrados sin carrito activo); tope de 30 por línea sin aviso; idempotente ante eventos duplicados.
- **UC-CRT-08 (implementación, ADR-0137):** como en la fusión, el carrito puede pasar de 100 líneas y conserva las que dejaron de venderse; el carrito de origen que da sus líneas a otro queda Merged; solo se restaura un carrito de origen que siga CheckedOut sin cambios desde el vencimiento. UC-CRT-09 llega en la parte b de T-181, después de T-185.
- **UC-CRT-09 (implementación, ADR-0139):** las rutas responden el `cartId` del carrito que recibió las líneas, que se lee con las rutas del carrito; el staff copia la orden de un cliente a su carrito activo o a uno nuevo, y la de un invitado a su carrito original, que vuelve a Active solo con lo que se sigue vendiendo; como en la fusión, el carrito puede pasar de 100 líneas.
- **UC-CRT-09:** solo para órdenes Cancelled o Refunded; la orden no cambia; las líneas se suman al carrito con tope de 30; precios y disponibilidad son los actuales; variantes no vendibles se omiten; cuando lo hace el staff, las líneas van al carrito del cliente y la acción se audita; si la orden es de un invitado y su carrito original ya no existe, la recompra del staff se rechaza sin crear otro carrito (ADR-0082).

### 5.6 Ordering

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-ORD-01 | Cotizar checkout | Público o Cliente | ADR-0019, BR-SHP-06, BR-TAX-02 |
| UC-ORD-02 | Colocar orden | Público o Cliente | BR-ORD-01 a BR-ORD-06, BR-USR-05, BR-USR-08 |
| UC-ORD-03 | Consultar mis pedidos | Cliente | ADR-0036 |
| UC-ORD-04 | Consultar pedido de invitado | Público | BR-ORD-10, ADR-0020 |
| UC-ORD-05 | Acceder a los pedidos de invitado con enlace por correo | Público | ADR-0020, ADR-0077, ADR-0148 |
| UC-ORD-06 | Listar y ver pedidos | Staff (`orders.read`) | — |
| UC-ORD-07 | Cancelar pedido | Staff (`orders.manage`) | BR-CAN-01 a BR-CAN-03, ADR-0051 |
| UC-ORD-08 | Resolver pedido en AwaitingManualFulfillment | Staff (`orders.manage`) | ADR-0012 |
| UC-ORD-09 | Marcar orden pagada | Sistema (`PaymentCaptured`) | BR-ORD-08, BR-ORD-09 |
| UC-ORD-10 | Expirar órdenes impagas | Sistema (job cada minuto) | BR-ORD-07 |
| UC-ORD-11 | Consultar los datos bloqueados de un pedido | Staff (`orders.read-blocked`) | BR-PRIV-05, ADR-0070, ADR-0152 |
| UC-ORD-12 | Cotizar un pedido en la tienda física | Staff (`orders.place`) | BR-ORD-19, BR-ORD-22, ADR-0161, ADR-0171 |
| UC-ORD-13 | Colocar un pedido en la tienda física a nombre de un cliente | Staff (`orders.place`) | BR-ORD-01 a BR-ORD-06, BR-ORD-19, BR-ORD-20, BR-ORD-22, BR-USR-05, ADR-0161, ADR-0171 |
| UC-ORD-14 | Entregar en la tienda una venta de mostrador | Staff (`orders.place`) | BR-ORD-20, ADR-0161 |
| UC-ORD-15 | Consultar los datos de la tienda para el ticket | Staff (`orders.read`) | BR-ORD-21, ADR-0163 |
| UC-ORD-16 | Consultar el corte de caja de un local en un día | Staff (`cash-closings.read`) | BR-ORD-23, ADR-0171 |
| UC-ORD-17 | Cerrar la caja de un local con el efectivo contado | Staff (`cash-closings.manage`) | BR-ORD-23, ADR-0171 |
| UC-ORD-18 | Consultar la clase sugerida de cada producto por lo vendido en 90 días | Staff (`orders.read`) | BR-PRD-22, ADR-0173 |

Criterios de aceptación:

- **UC-ORD-01:** sin efectos secundarios; devuelve subtotal, IVA por línea, costo de envío con su IVA (0 si se alcanza el umbral, ADR-0079), total, plazo de entrega estimado (ADR-0083) y disponibilidad; no usa cache.
- **UC-ORD-02:**
  - Exige el encabezado `Idempotency-Key` (ADR-0063): sin él responde 400; un reintento con la misma llave y el mismo contenido devuelve la misma respuesta sin crear otra orden; con contenido distinto responde 422; si la solicitud original sigue en proceso responde 409.
  - Recalcula todo sin cache; si el total difiere de `expectedTotal` responde 409 y no crea la orden.
  - Rechaza la orden de un cliente registrado sin email verificado, de una cuenta de staff, o con variantes no vendibles.
  - Reserva todo el stock o falla sin reservar nada.
  - En una sola transacción: reserva, crea la orden en PendingPayment con snapshots (SKU, nombre, opciones, precio, tasa e importe de IVA, dirección, costo de envío con su IVA y tasa, plazo de entrega estimado, descuento en 0) y marca el carrito como CheckedOut.
  - Un invitado debe indicar email de contacto, una dirección con el formato de ADR-0057 y la versión del aviso de privacidad presentada (ADR-0067).
  - La orden recibe un número interno consecutivo y un código público aleatorio único; la respuesta al cliente incluye solo el código público (ADR-0049).
- **UC-ORD-04:** requiere email y código público de la orden (ADR-0049); acepta el código sin distinguir mayúsculas y minúsculas; el error es idéntico si la orden no existe o el email no coincide; tiene rate limiting obligatorio.
- **UC-ORD-04 (implementación, ADR-0138):** una sola consulta por código, email normalizado y orden de invitado, así que todo fallo responde igual y tarda igual; el staff puede consultar.
- **UC-ORD-05 (ADR-0148):** el invitado que perdió su código pide el enlace con su email de contacto. La respuesta es la misma, y llega antes de emitir el enlace, tenga o no órdenes de invitado el email; solo se envía si las tiene. El enlace sirve una vez, dentro de su vigencia (30 minutos por defecto) y mientras no se pida otro, y muestra las 50 órdenes de invitado más recientes del email; el detalle se consulta con UC-ORD-04. Tiene límite por email y por IP.
- **UC-ORD-07:** rechazada desde Shipped o posterior; en PendingPayment pasa a Cancelled (terminal) y libera la reserva; en Paid o AwaitingManualFulfillment pasa a Cancelled e inicia el reembolso total (UC-PAY-03); en Paid, el staff con `inventory.write` puede elegir reintegrar el stock completo en la misma operación (ADR-0052); se audita.
- **UC-ORD-08:** si hay stock, reserva, confirma y pasa a Paid; si se decide no surtir, se cancela según UC-ORD-07.
- **UC-ORD-09:** con reserva vigente, la confirma y pasa a Paid; si la orden está Expired, aplica BR-ORD-09; idempotente ante eventos duplicados.
- **UC-ORD-10:** una orden en PendingPayment pasa a Expired junto con su reserva, y sus líneas regresan al carrito del cliente (UC-CRT-08); las de una orden de la tienda física no regresan a ninguno (ADR-0161).
- **UC-ORD-11 (ADR-0152):** exige un motivo, la reclamación o el requerimiento que se atiende; responde el email, la dirección y el destino del envío de una orden bloqueada, como se guardaron; rechaza una orden que no está bloqueada o que se anonimizó; cada consulta se audita con su motivo y sin los datos, y sin auditoría no hay respuesta.
- **UC-ORD-12 y 13 (ADR-0161):**
  - las líneas vienen en la solicitud, sin carrito: de 1 a 100, cada variante una vez, con 1 a 30 unidades;
  - la cotización y la orden usan solo el stock del almacén que eligió el staff, que debe estar activo;
  - la orden es de un cliente registrado con el email verificado, con una de sus direcciones o una escrita, o de un invitado con su email y la versión del aviso de privacidad que el staff le presentó;
  - colocarla revisa, en este orden, al comprador, el almacén, la dirección, que todo sea vendible, el total y el stock, y exige `Idempotency-Key`;
  - la orden queda en el canal `STORE`, con la cuenta de staff que la colocó y su almacén; se audita como `orders.place`, y la primera fila del historial lleva al staff;
  - una venta de mostrador (`IN_STORE`) no tiene dirección, costo de envío ni plazo, y su comprador puede no dar datos;
  - desde T-182 (ADR-0171), una línea de una variante de precio libre lleva el precio y la nota que escribe el staff, con `orders.open-price`, y no recibe promociones ni cupones; `GET /v1/admin/orders/open-price-lines` lista esas líneas por almacén y fechas (BR-PRD-21, BR-ORD-22).
- **UC-ORD-14 (ADR-0161):** solo una orden `IN_STORE` en Paid; pasa a Delivered sin envío, con el staff en el historial; se audita como `orders.hand-over`; exige `version`.
- **UC-ORD-15 (ADR-0163):** responde el nombre, la dirección, el RFC, el teléfono y la leyenda de la tienda, de su configuración; los opcionales sin valor salen `null`, y la leyenda nunca falta. El detalle de la orden del staff dice de qué almacén salieron sus productos.
- **UC-ORD-16 (ADR-0171):** para un almacén y un día de la Ciudad de México, responde las órdenes de la tienda física colocadas y canceladas, lo cobrado por método, los reembolsos, el efectivo esperado, el desglose por quien registró cada movimiento y las líneas de precio libre; un cobro o reembolso cuenta el día en que se registró. Con el cierre del día si lo tiene, y lo que llegó después de él.
- **UC-ORD-17 (ADR-0171):** hoy o un día anterior, una vez por almacén y día; guarda las cifras de ese momento, el efectivo contado, el esperado y la diferencia; con diferencia exige una nota; el cierre no se edita ni se borra; se audita como `cash-closings.close` sin la nota. Los cierres se listan por almacén y días.
- **UC-ORD-18 (ADR-0173, versión 1.12):** suma por producto lo vendido en los últimos 90 días, en línea y en la tienda, de las órdenes pagadas que no se cancelaron, vencieron ni reembolsaron, por el total de cada línea menos su descuento; `A` hasta el primer 80 % del importe, `B` el siguiente 15 % y `C` el resto; los productos sin ventas no aparecen y son `C`; responde también la clase actual de cada producto, para aplicarla con UC-CAT-19.
- **UC-ORD-01 a 03 (implementación, ADR-0132):**
  - la cotización marca las líneas que no se pueden vender y suma solo las demás;
  - colocar la orden bloquea el carrito y revisa, en este orden, al comprador, el carrito, la dirección, que todo sea vendible, el total y el stock;
  - la orden guarda el vencimiento de su reserva (`paymentDueAt`);
  - un cliente con sesión puede colocar una orden de invitado con un carrito de invitado.
- **UC-ORD-06 a 09 (implementación, ADR-0133):**
  - la cancelación con reembolso de órdenes pagadas llega con T-190, y el reintegro al cancelar con T-161: por ahora solo se cancelan órdenes en PendingPayment;
  - un pago tardío sin stock deja la orden en AwaitingManualFulfillment sin apartar nada;
  - un pago de una orden cancelada la deja cancelada, a la espera de su reembolso;
  - un monto distinto del total no cambia la orden.
- **UC-ORD-10 y UC-INV-08 (implementación, ADR-0136):**
  - un solo job de Ordering, cada minuto, vence la orden y su reserva en la misma transacción, por lotes de 100;
  - publica `OrderExpired` con las líneas, el cliente y el carrito de origen; las líneas vuelven al carrito con T-181;
  - el pago iniciado de la orden se conserva, para un pago tardío.

### 5.7 Payments

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-PAY-01 | Iniciar pago | Público o Cliente | BR-PAY-01, BR-PAY-02, BR-PAY-12 |
| UC-PAY-02 | Registrar pago manual | Staff (`payments.manage`) | BR-PAY-09, BR-PAY-10, BR-PAY-12 |
| UC-PAY-03 | Iniciar reembolso total al cancelar | Sistema (cancelación de orden pagada) | BR-PAY-04, BR-CAN-02, ADR-0051 |
| UC-PAY-06 | Registrar reembolso manual | Staff (`payments.manage`) | BR-PAY-11, ADR-0051 |
| UC-PAY-07 | Reintentar reembolso fallido | Staff (`payments.manage`) | ADR-0051 |
| UC-PAY-08 | Consultar y cambiar si el pago manual está habilitado | Staff (`orders.read` para consultar; `payments.configure`, solo el superadministrador, para cambiar) | BR-PAY-09, BR-USR-21, ADR-0162 |
| UC-PAY-09 | Registrar un abono de una venta de mostrador | Staff (`payments.manage`) | BR-PAY-15, BR-PAY-16, ADR-0174 |
| UC-PAY-04 | Procesar webhook de PayPal | Proveedor de pago | BR-PAY-05, BR-PAY-06; no habilitado (ADR-0040) |
| UC-PAY-05 | Conciliar pagos | Sistema (job cada 5 minutos) | ADR-0014, ADR-0029 |

Criterios de aceptación:

- **UC-PAY-01:** el monto se toma de la orden; exige `Idempotency-Key` con el mismo comportamiento que UC-ORD-02 (ADR-0063); devuelve una "acción requerida" genérica. Con el método manual, la acción requerida indica pago en tienda con el código público y el total (ADR-0055).
- **UC-PAY-02:** disponible solo con el pago manual habilitado (UC-PAY-08); produce `PaymentCaptured` y sigue el mismo flujo que un pago de proveedor; se audita. Solo sobre órdenes en PendingPayment o Expired; en cualquier otro estado se rechaza (ADR-0055); guarda el comprobante, quién lo registró y, opcional, cómo se cobró: efectivo, terminal o transferencia (ADR-0161). La nota del staff se guarda con el pago y se muestra con él (ADR-0163).
- **UC-PAY-09 (ADR-0174):** solo con el pago manual habilitado y sobre una venta de mostrador en PendingPayment; exige `Idempotency-Key`; el monto va de un centavo al saldo; el pago sigue pendiente hasta que los abonos suman el total, y el que lo completa produce `PaymentCaptured`; la venta con abonos no vence; cada abono se audita y cuenta en el corte del día en que entró; al cancelar la venta, el staff con `payments.manage` elige devolver o conservar lo abonado.
- **UC-PAY-04:** firma inválida se rechaza; un evento repetido no produce efectos; un evento tardío no revierte un estado posterior.
- **UC-PAY-03 / 06 / 07:** el reembolso es por el total capturado; al confirmarse (webhook, conciliación o registro manual) la orden pasa a Refunded y el Payment a Refunded; si falla, la orden permanece en Cancelled y el staff puede reintentarlo; el registro manual solo está disponible con el pago manual habilitado y se audita; no existen reembolsos sin cancelación. El stock se reintegra aparte, con UC-INV-09 (ADR-0142). La nota del reembolso manual se guarda con él y se muestra con el pago (ADR-0163).
- **UC-PAY-05:** reejecuta la confirmación de pagos capturados cuya orden sigue en PendingPayment con más de 10 minutos.
- **UC-PAY-08 (ADR-0162):**
  - el staff con `orders.read` consulta si el pago manual está habilitado, y solo el superadministrador lo cambia, con la versión leída; otra versión se rechaza;
  - cada cambio se audita con el valor anterior y el nuevo, y sin cambios no se guarda ni se audita;
  - vale desde la siguiente operación, en todas las instancias, sin reiniciar: el registro del pago y del reembolso manual, el inicio de un pago `MANUAL` y el correo de orden recibida lo leen al ocurrir;
  - la base tiene una sola configuración, que empieza deshabilitada.
- **UC-PAY-01 y 02 (implementación, ADR-0134):**
  - Ordering atiende el inicio del pago y el registro del pago manual, porque Payments nunca lee órdenes; el pago manual se registra en `POST /v1/admin/orders/{orderId}/manual-capture`;
  - la variable `MANUAL_PAYMENTS_ENABLED` lo habilitaba; desde T-194, la configuración de Payments (UC-PAY-08, ADR-0162);
  - UC-PAY-03 y 06 llegan en la parte b de T-190, y UC-PAY-07 pasa a T-192, porque solo un proveedor puede fallar un reembolso.
- **UC-PAY-03 y 06, UC-ORD-07 (implementación, ADR-0135):**
  - cancelar una orden pagada inicia su reembolso en la misma transacción, y cancelar una sin pagar cancela su pago pendiente;
  - el pago que llega después de cancelar también inicia el reembolso;
  - el reembolso manual se registra en Payments y lleva la orden a REFUNDED en segundo plano con `RefundCompleted`;
  - las opciones de reintegro respondían 409 `restock-not-allowed` con `reason: "unavailable"` hasta T-161; desde ADR-0142, la de la cancelación reintegra y la del reembolso ya no existe.

### 5.8 Shipping

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-SHI-01 | Calcular costo de envío | Sistema (checkout) | BR-SHP-06, BR-SHP-07, BR-SHP-12, ADR-0079 |
| UC-SHI-02 | Configurar costo fijo y umbral de envío gratis | Staff (`shipping.configure`) | ADR-0042, ADR-0075 |
| UC-SHI-03 | Crear envío en Pending | Sistema (orden pagada, ADR-0140) | BR-SHP-01, BR-SHP-02 |
| UC-SHI-04 | Registrar paquetería y guía | Staff (`shipping.manage`) | BR-SHP-04, ADR-0078 |
| UC-SHI-05 | Marcar despachado | Staff (`shipping.manage`) | BR-SHP-04 |
| UC-SHI-06 | Marcar entregado | Staff (`shipping.manage`) | BR-SHP-03 |
| UC-SHI-07 | Marcar entrega fallida | Staff (`shipping.manage`) | ADR-0053 |
| UC-SHI-09 | Marcar envío como devuelto | Staff (`shipping.manage`) | ADR-0053 |
| UC-SHI-08 | Listar envíos pendientes | Staff (`shipping.manage`) | — |

Criterios de aceptación:

- **UC-SHI-01:** el costo es el fijo configurado, con IVA incluido, o 0 si el subtotal con IVA menos el descuento es mayor o igual al umbral; el IVA contenido en el envío se calcula con la tasa configurada y se redondea como una línea; costo, IVA y tasa quedan como snapshot en la orden.
- **UC-SHI-02:** el costo fijo, el umbral y el plazo de entrega estimado (rango en días hábiles, mínimo ≥ 1 y máximo ≥ mínimo) solo los cambia quien tiene `shipping.configure`; los cambios no afectan órdenes colocadas (ADR-0042, ADR-0075, ADR-0083).
- **UC-SHI-03:** un solo envío por orden, creado de forma idempotente en la misma operación en que la orden pasa a Paid (ADR-0140).
- **UC-SHI-05:** se despacha con paquetería y guía, o como entrega propia marcada explícitamente y sin paquetería ni guía; cualquier otra combinación se rechaza; la orden pasa a Shipped.
- **UC-SHI-06:** la orden pasa a Delivered; el envío queda en estado terminal.
- **UC-SHI-07 / 09:** solo desde Dispatched (fallida) y desde DeliveryFailed (devuelto); la orden permanece en Shipped; sin reintento, cancelación ni reembolso automáticos; el stock que regresa se reintegra con UC-INV-09.
- **UC-SHI-03, 04 y 08 (implementación, ADR-0140):**
  - Ordering crea el envío al pasar la orden a Paid, también con el pago tardío y al reintentar el surtido, con el almacén de su reserva confirmada (ADR-0160), la dirección y las líneas de la orden; el envío guarda el código de la orden y el SKU y el nombre de cada artículo;
  - cancelar una orden en Paid cancela su envío (Cancelled); si el envío ya salió, la orden no se cancela;
  - la paquetería y la guía se capturan en Pending, o en Dispatched por paquetería, con `version`, y se auditan;
  - la lista muestra por defecto los envíos en Pending, del más antiguo al más reciente;
  - UC-SHI-05 a 07 y 09 llegan en la parte b de T-195.
- **UC-SHI-04 a 07 y 09 (implementación, ADR-0141):**
  - el despacho por paquetería exige paquetería y guía, y la entrega propia que no tenga ninguna (400); la paquetería y la guía capturadas por error se quitan mientras el envío está en Pending;
  - la entrega fallida y la devolución llevan una nota opcional del staff, que el envío muestra;
  - la orden pasa a Shipped y a Delivered en segundo plano, con las fechas del envío; si la entrega llega antes que el despacho, pasa por Shipped primero;
  - cada cambio se audita.

### 5.9 Transversales

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-AUD-01 | Registrar evento de auditoría | Sistema | ADR-0037 |
| UC-AUD-02 | Consultar auditoría (últimos 3 meses) | Staff (`audit.read`) | ADR-0037 |
| UC-AUD-03 | Exportar y depurar auditoría | Sistema (job diario) | ADR-0037 |
| UC-NTF-01 | Enviar notificaciones por correo | Sistema | ADR-0045, ADR-0074, BR-NTF-01 a 04 |
| UC-SYS-01 | Limpieza diaria | Sistema (3:00, hora de México) | ADR-0029 |
| UC-SYS-02 | Ciclo de conservación de datos personales | Sistema (3:00, hora de México) | ADR-0070, ADR-0149, ADR-0151, BR-PRIV-05 |
| UC-SYS-03 | Anonimizar cuentas de clientes inactivos | Sistema (3:00, hora de México; apagado por defecto) | ADR-0149, ADR-0152, BR-PRIV-06 |

Criterios de aceptación:

- **UC-AUD-01:** toda modificación del staff y todo evento de seguridad genera un registro en la misma transacción que el cambio; los valores de campos sensibles nunca se guardan.
- **UC-AUD-02:** paginación por cursor; ningún endpoint modifica ni borra registros.
- **UC-AUD-03:** los registros con más de 3 meses se exportan a JSON Lines con gzip (un archivo por día) y solo se borran si la exportación se verificó; los archivos con más de 2 años se borran.
- **UC-NTF-01:** se envía un correo al email de contacto de la orden por orden recibida, pago confirmado, orden enviada (con paquetería y guía, si existen), orden cancelada (indicando si el reembolso está en proceso) y reembolso completado; no se envía por expiración, entrega, entrega fallida, devolución, pago tardío sin stock ni pago fallido; las órdenes anonimizadas no reciben correo; solo se muestra el código público; un fallo de envío se registra en logs sin el email y no revierte ni bloquea la operación que lo originó. El correo de orden recibida incluye el plazo de entrega estimado (ADR-0083).
- **UC-NTF-01 (implementación, ADR-0143):** un módulo de notificaciones escucha los eventos de la orden, su envío y su reembolso, y lee la orden con la fachada de Ordering; los correos son de texto plano; las instrucciones de pago en tienda van solo con el pago manual habilitado; ningún correo lleva el ID ni el número interno de la orden.
- **UC-SYS-01:** borra refresh tokens vencidos o revocados (30 días), tokens de verificación de email y de recuperación de contraseña vencidos o usados (ADR-0056), llaves de idempotencia (24 horas), eventos de webhooks (30 días) y carritos de invitado inactivos (30 días).
- **UC-SYS-01 y UC-CRT-07 (implementación, ADR-0144):** un job por dueño de cada tabla, a las 3:00, hora de México; borra por lotes de 1,000 filas, hasta 100 lotes por día; un carrito usado mientras corre la limpieza no se borra; los carritos de clientes se conservan.
- **UC-SYS-01 (plazos, ADR-0151):** los 30 días de los refresh tokens, los carritos de invitado y los eventos de webhooks son configurables con `SPENT_REFRESH_TOKEN_RETENTION_DAYS`, `INACTIVE_GUEST_CART_RETENTION_DAYS` y `PROCESSED_WEBHOOK_EVENT_RETENTION_DAYS`.
- **UC-SYS-02 (ADR-0151):** cada día bloquea los datos personales de las órdenes que concluyeron hace 12 meses o más, con sus envíos, y anonimiza los de las que concluyeron hace 72 meses o más (plazos configurables); hasta 1,000 de cada uno por corrida, de la orden más antigua a la más nueva; cada orden en su propia transacción, auditada como sistema y sin valores; una orden que falla no detiene a las demás. Una orden bloqueada desaparece de las vistas del comprador, y el staff la ve sin el email ni la dirección exacta.
- **UC-SYS-03 (ADR-0152):** con `INACTIVE_CUSTOMER_ANONYMIZATION_MONTHS` configurada, cada día anonimiza la cuenta de los clientes sin actividad (registrarse, iniciar sesión o renovar la sesión) durante ese plazo, como UC-IAM-19 pero sin sus órdenes, que siguen UC-SYS-02; hasta 1,000 por corrida; omite a quien tenga una orden sin concluir o haya vuelto a tener actividad; se audita como sistema y sin valores.

### 5.10 Work Orders

Desde la versión 1.6 (ADR-0165, T-189). Una orden de trabajo es la nota de servicio: el equipo que un cliente deja en la tienda, lo que se le hace y las ventas que lo cobran.

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-WRK-01 | Recibir un equipo: crear la orden de trabajo | Staff (`work-orders.manage`) | BR-WRK-01, 02, ADR-0165, ADR-0166 |
| UC-WRK-02 | Consultar y buscar órdenes de trabajo | Staff (`work-orders.read`) | ADR-0165, ADR-0166 |
| UC-WRK-03 | Registrar el diagnóstico y el trabajo, y corregir los datos | Staff (`work-orders.manage`) | BR-WRK-02, 04, ADR-0165, ADR-0166 |
| UC-WRK-04 | Cambiar el estado de una orden de trabajo | Staff (`work-orders.manage`) | BR-WRK-03, 05, ADR-0165, ADR-0166 |
| UC-WRK-05 | Ligar ventas de mostrador a una orden de trabajo | Staff (`work-orders.manage`) | BR-WRK-06, 07, ADR-0161, ADR-0165, ADR-0167 |
| UC-WRK-06 | Consultar los datos para imprimir la nota de servicio | Staff (`work-orders.read`) | ADR-0163, ADR-0165, ADR-0167 |
| UC-WRK-07 | Cobrar lo que debe una orden de trabajo al entregarla | Staff (`work-orders.manage` y `payments.manage`) | BR-WRK-09, 10, ADR-0174 |

Criterios de aceptación:

- **UC-WRK-01:** recibe un folio consecutivo y único; exige el nombre y el teléfono del cliente, aunque se ligue un cliente registrado (ADR-0166), el tipo de equipo y la falla reportada; nace Recibida, en la tienda donde se recibe y a nombre de quien la recibe.
- **UC-WRK-02:** busca por folio, nombre o teléfono del cliente, número de serie y estado.
- **UC-WRK-03:** corrige los datos y registra el diagnóstico y el trabajo, con `version`, hasta que la orden se entrega o se cancela (ADR-0166).
- **UC-WRK-04:** sigue Recibida → Diagnosticada → En reparación → Lista → Entregada, hacia adelante y saltando pasos si hace falta, nunca hacia atrás, y Cancelada desde cualquiera antes de Entregada; cada cambio guarda quién, cuándo y una nota, obligatoria al cancelar, y se audita.
- **UC-WRK-01 a 04 (implementación, ADR-0166):** el alta exige `Idempotency-Key`, y un doble envío devuelve la misma orden; un almacén inactivo, un cliente que no está activo o un técnico que no es staff activo responden 404; la búsqueda acepta el folio como `OT-000123`, `ot-123` o `123`, y el teléfono con espacios o guiones; una versión vieja responde 409 `version-conflict`, y un estado que no está adelante o una orden cerrada, 409 `invalid-state-transition`.
- **UC-WRK-05:** liga una o varias ventas de mostrador y muestra si están pagadas; entregar no exige pago.
- **UC-WRK-06:** da los datos de la orden de trabajo y de la tienda, con las condiciones de `WORK_ORDER_FOOTER`; el cliente imprime la nota con su línea de firma.
- **UC-WRK-07 (ADR-0174):** registra el pago en tienda de todas las ventas ligadas que esperan su pago, todas o ninguna, con la versión de la orden de trabajo; el backoffice entrega después las ventas y la orden de trabajo.
- **UC-WRK-05 y 06 (implementación, ADR-0167):** ligar y desligar llevan la versión de la orden de trabajo y solo se permiten mientras está abierta; una venta que no es de la tienda física, o que no existe, responde 404; una vencida, cancelada o reembolsada, 409 `sale-not-linkable`; una ya ligada, a esta o a otra, 409 `duplicate-value`. La orden de trabajo muestra cada venta con su estado al momento, si está pagada, y los totales de lo pagado y de lo que espera su pago. La nota trae la orden de trabajo con sus ventas, los datos del ticket y las condiciones, vacías hasta que el negocio las defina.
- **Datos personales:** los del cliente se bloquean y se anonimizan con los plazos de las órdenes (ADR-0151), contados desde que se entregó o se canceló.
- **Datos personales (implementación, ADR-0167, BR-WRK-08):** un job diario bloquea y anonimiza; bloqueada, la orden de trabajo muestra los datos como anonimizados, la búsqueda solo la encuentra por su folio, y los datos se consultan con `work-orders.read-blocked`, con motivo y auditados; anonimizar la cuenta de un cliente anonimiza sus órdenes de trabajo, o responde 409 `active-orders-exist` si tiene una abierta; una orden de trabajo de un cliente sin cuenta se anonimiza sola, con `customers.manage`, una vez cerrada.

### 5.11 Promotions

Desde la versión 1.7 (ADR-0168, T-200). Una promoción descuenta un porcentaje o un monto de toda la compra, o de ciertos productos, categorías o marcas, sola o con un cupón.

| ID | Caso de uso | Acceso | Reglas |
|---|---|---|---|
| UC-PRM-01 | Crear una promoción | Staff (`promotions.manage`) | ADR-0168 |
| UC-PRM-02 | Consultar y listar las promociones | Staff (`promotions.read`) | ADR-0168 |
| UC-PRM-03 | Editar o terminar una promoción | Staff (`promotions.manage`) | BR-PRC-04, ADR-0168 |
| UC-PRM-04 | Aplicar una promoción a una cotización y a una orden | Invitado, cliente o staff (`orders.place`) | BR-ORD-06, BR-ORD-16, ADR-0168 |
| UC-PRM-05 | Usar un cupón | Invitado, cliente o staff (`orders.place`) | ADR-0168 |

Criterios de aceptación:

- **UC-PRM-01:** un porcentaje de 1% a 100% o un monto fijo; para toda la compra, o para ciertos productos, categorías, con sus subcategorías, o marcas; con inicio y un fin opcional; en línea, en la tienda física o en ambos, por defecto ambos; con una compra mínima opcional; automática o con cupón. Se audita.
- **UC-PRM-03:** antes de su inicio se edita todo; ya iniciada, solo el nombre y el fin, o se termina. Se audita.
- **UC-PRM-04 (implementación, T-200 parte b):** las tres cotizaciones y las órdenes que colocan, en línea y en la tienda física, muestran `promotion` y el `discountAmount` de cada línea; el correo de la orden recibida nombra la promoción; una venta de mostrador al 100% cobra $1; el envío gratis compara el subtotal menos el descuento (BR-PRM-06 a 09, BR-TAX-02).
- **UC-PRM-01 a 03 (implementación, T-200 parte a):** exactamente uno de `percentage` y `amountOff`; cada producto, categoría o marca que no existe o no está en uso es un error de su lugar en `targets`; el estado se calcula al consultar; terminar una promoción guarda quién y cuándo, y ya iniciada, los demás términos pueden llegar con el valor que tienen (BR-PRM-01 a 05).
- **UC-PRM-04:** una sola promoción por orden: la del cupón, si se da, o la automática que más descuente. El descuento se reparte en centavos entre las líneas a las que aplica; el IVA de cada línea se calcula sobre su importe con descuento; la orden paga al menos $1. La orden guarda el descuento de cada línea, `discountTotal` y la promoción, y `expectedTotal` incluye el descuento.
- **UC-PRM-05:** el código es único y no distingue mayúsculas; los límites de usos totales y de una vez por cliente son opcionales; un uso cuenta al colocar la orden y se devuelve si la orden vence o se cancela; un código que no existe y uno que no está vigente responden igual.
- **UC-PRM-05 (implementación, T-200 parte c):** `couponCode`, opcional, en las tres cotizaciones y las tres rutas que colocan órdenes; el cupón reemplaza a la automática aunque descuente menos, y si no aplica responde 409 `coupon-not-applicable` con su motivo, sin otra promoción (E-38); la orden cuenta su uso en su transacción, con la fila del cupón bloqueada; una vez por cliente se cuenta por el email de contacto de sus órdenes; 10 códigos que nadie tiene por IP en 15 minutos (BR-PRM-10 a 12).

---

## 6. Flujos principales

### 6.1 Compra con pago en tienda

1. El cliente cotiza (UC-ORD-01) y coloca la orden (UC-ORD-02): reserva de 20 minutos, orden en PendingPayment.
2. El cliente recibe la indicación de pagar en tienda, con el código público y el total, y paga físicamente en la tienda (ADR-0055).
3. Un administrador registra el pago (UC-PAY-02) → `PaymentCaptured`.
4. Si la reserva sigue vigente: se confirma y la orden pasa a Paid. Si ya expiró: aplica ADR-0012 (reservar de nuevo o AwaitingManualFulfillment).
5. En la misma operación nace el envío en Pending (UC-SHI-03, ADR-0140).
6. El staff registra paquetería y guía, o marca el envío como entrega propia, lo despacha y lo marca entregado (UC-SHI-04 a 06, ADR-0078).

### 6.2 Compra con PayPal (futuro, no habilitado)

Igual que 6.1, pero el paso 2 lo inicia UC-PAY-01 y el paso 3 lo produce el webhook (UC-PAY-04) o la conciliación (UC-PAY-05).

### 6.3 Expiración

Cada minuto, las reservas vencidas pasan a Expired y sus órdenes en PendingPayment también (UC-INV-08, UC-ORD-10). Las líneas de la orden regresan al carrito del cliente (UC-CRT-08). Una orden cancelada nunca se reactiva; solo puede copiarse a un carrito (UC-CRT-09).

### 6.4 Cancelación

El staff con `orders.manage` cancela (UC-ORD-07). En PendingPayment la orden pasa a Cancelled y se libera la reserva. En Paid o AwaitingManualFulfillment pasa a Cancelled y se inicia el reembolso total; en Paid se cancela también su envío, y si el envío ya salió la orden no se cancela (ADR-0140); cuando se confirma (proveedor o registro manual, UC-PAY-06), la orden pasa a Refunded (ADR-0051). El stock se reintegra de forma opcional al cancelar una orden en Paid, o después con el proceso independiente de Inventory (UC-INV-09, ADR-0052).

### 6.5 Registro y verificación

Registro (UC-IAM-01) → correo con enlace de 24 horas → verificación (UC-IAM-02). Sin verificar, el cliente usa el carrito pero no coloca órdenes.

### 6.6 Alta de staff

Script para el primer superadministrador (UC-IAM-20) → el superadministrador crea cuentas con contraseña temporal (UC-IAM-13) → cambio obligatorio en el primer inicio de sesión (UC-IAM-09).

---

## 7. Catálogo de errores

Todas las respuestas de error usan RFC 9457 con `application/problem+json` (ADR-0035). Códigos según el criterio de ADR-0064; cada tipo de error tiene un `type` estable (URI relativa, por ejemplo `/problems/insufficient-stock`) cuyo slug está en `API_SPEC.md` (sección 6.2). Todas incluyen `correlationId`; los errores de validación incluyen `errors` y el de stock insuficiente, `lines`.

| ID | Condición | HTTP | Casos de uso |
|---|---|---|---|
| E-01 | Entrada inválida (campos, `pageSize` > 100, `sort` o filtro no permitido) | 400 | Todos |
| E-02 | No autenticado o token vencido | 401 | Rutas `/v1/me` y `/v1/admin` |
| E-03 | Sin permiso para la acción | 403 | Rutas `/v1/admin` |
| E-04 | Recurso inexistente (incluida la consulta de invitado con datos que no coinciden) | 404 | Varios |
| E-05 | Conflicto de versión (bloqueo optimista) | 409 | Edición de aggregates |
| E-06 | Total recalculado distinto de `expectedTotal` | 409 (ADR-0019) | UC-ORD-02 |
| E-07 | Stock insuficiente al reservar | 409, con extensión `lines` | UC-ORD-02, UC-ORD-08 |
| E-08 | Email no verificado al colocar orden | 403 | UC-ORD-02 |
| E-09 | Cuenta de staff intenta comprar | 403 | UC-CRT-01, UC-ORD-02 |
| E-10 | Variante no vendible (no publicada, descontinuada o sin precio) | 409 | UC-CRT-02, UC-ORD-02 |
| E-11 | Cantidad fuera de 1–30 | 400 | UC-CRT-02, UC-CRT-03 |
| E-12 | Transición de estado inválida (por ejemplo, cancelar una orden enviada) | 409 | UC-ORD-07, 08, UC-SHI-04 a 07, 09, UC-IAM-16, 18, 19, UC-CAT-08 a 10, 12, 13, UC-PAY-02, 06, 07, UC-CRT-09 |
| E-13 | Valor único duplicado (email en el registro, SKU, slug) | 409 | UC-IAM-01, UC-CAT-04, UC-CAT-06 |
| E-14 | Borrado de entidad con referencias (rol con usuarios, categoría con productos) | 409 | UC-IAM-15, UC-CAT-12 |
| E-15 | Periodo de precio superpuesto o ya iniciado | 409 | UC-PRC-02 a 04 |
| E-16 | Credenciales inválidas | 401 | UC-IAM-04 |
| E-17 | Cuenta suspendida al renovar sesión | 401, igual que E-19 (en el login se responde como E-16, ADR-0062) | UC-IAM-05 |
| E-18 | Cambio de contraseña obligatorio | 403 | UC-IAM-04 |
| E-19 | Refresh token inválido, vencido o reutilizado | 401 | UC-IAM-05 |
| E-20 | Enlace de verificación, de recuperación o de acceso a los pedidos usado, vencido o invalidado | 400 | UC-IAM-02, UC-IAM-08, UC-ORD-05 |
| E-21 | Contraseña fuera de política o común | 400 | UC-IAM-01, 08, 09 |
| E-22 | Imagen con formato o tamaño no permitido | 413 (tamaño) / 415 (formato) | UC-CAT-11 |
| E-23 | Pago manual deshabilitado | 403 | UC-PAY-02 |
| E-24 | Firma de webhook inválida | 401 | UC-PAY-04 |
| E-25 | `Idempotency-Key` ausente (400), reutilizada con otro contenido (422) o con la solicitud original en proceso (409) | 400, 422, 409 (ADR-0063) | UC-ORD-02, UC-PAY-01 |
| E-26 | Límite de frecuencia excedido | 429, con `Retry-After` (ADR-0065) | UC-IAM-03, 04, UC-ORD-04 y otros |
| E-27 | Modificar un carrito que ya no está activo (CHECKED_OUT o MERGED) | 409 (ADR-0071) | UC-CRT-02 a 04, UC-CRT-06, UC-ORD-01, 02 |
| E-28 | Más de 10 direcciones (BR-ADR-04) | 409 (ADR-0071) | UC-IAM-11 |
| E-29 | Dejar el sistema sin superadministrador (BR-USR-03) | 409 (ADR-0071) | UC-IAM-14 a 16 |
| E-30 | Reintegro que supera lo vendido o con reintegro previo (ADR-0052) | 409 (ADR-0071) | UC-INV-09, UC-ORD-07, UC-PAY-06, 07 |
| E-31 | Anonimizar con órdenes sin concluir (ADR-0067) | 409 (ADR-0071) | UC-IAM-19 |
| E-32 | Editar SKU, opciones o slug después de la primera publicación (ADR-0068) | 409 (ADR-0071) | UC-CAT-05, 07 |
| E-33 | Cotizar o colocar orden con carrito vacío (BR-ORD-01) | 409 (ADR-0071) | UC-ORD-01, 02 |
| E-34 | Recompra del staff para un invitado cuyo carrito original ya no existe | 409 (ADR-0082) | UC-CRT-09 |
| E-35 | Más de 20 imágenes en un producto (ADR-0124) | 409 | UC-CAT-11 |
| E-36 | Más de 100 variantes distintas en un carrito (ADR-0131) | 409 | UC-CRT-02 |
| E-37 | Ligar a una orden de trabajo una venta vencida, cancelada o reembolsada (ADR-0167) | 409 | UC-WRK-05 |
| E-38 | Un cupón que no aplica: nadie tiene su código o no está vigente en el canal, no alcanza su compra mínima, no quita nada, no le quedan usos, el comprador ya lo usó, o es de una vez por cliente en una venta sin datos del comprador (ADR-0168) | 409 | UC-PRM-05 |
| E-39 | El asistente de IA no está configurado o no respondió al pedir un borrador de descripción (ADR-0170) | 503 | UC-CAT-18 |
| E-40 | Una variante que ya está en otra hoja de conteo abierta del mismo almacén, al abrir una hoja o al agregarle una variante (ADR-0173) | 409 | UC-INV-18, UC-INV-19 |

---

## 8. Dependencias externas

| Dependencia | Uso | Estado | Fuente |
|---|---|---|---|
| PostgreSQL 18 | Persistencia | Definida | ADR-0025 |
| Disco del servidor | Imágenes y archivos de auditoría | Implementada | ADR-0024, ADR-0037, ADR-0121, ADR-0146 |
| Capturador de correos local (por ejemplo, Mailpit) | Correos en desarrollo | Definida | ADR-0045 |
| Proveedor de correo real | Correos en producción, con TLS obligatorio y autenticación SMTP | PENDIENTE (P-24) | ADR-0154 |
| PayPal | Pagos | Fuera del MVP, sin construir; verificación PENDIENTE (P-31) | ADR-0040, ADR-0158 |
| Mercado Pago, Stripe | Pagos | Pospuestos | ADR-0040 |
| Paqueterías | Envíos | Sin integración | ADR-0041 |
| GitHub Actions, Dependabot | CI y dependencias | Definida | ADR-0030, ADR-0105, ADR-0106 |
| gitleaks | Detección de secretos antes de cada commit y en la CI | Definida | ADR-0105, ADR-0119, ADR-0156 |
| Hosting | Despliegue | Solo local; PENDIENTE (P-06) | ADR-0031 |

---

## 9. Requisitos no funcionales

### 9.1 Parámetros definidos

| Área | Requisito | Fuente |
|---|---|---|
| Consistencia | Sin sobreventa; reservas con actualización condicional y `CHECK` en base de datos; pruebas de concurrencia contra PostgreSQL real | ADR-0011, ADR-0033 |
| Idempotencia | `Idempotency-Key` en colocar orden e iniciar pago (retención 24 horas); webhooks deduplicados (30 días); jobs y handlers idempotentes, porque un handler puede correr dos veces | ADR-0029, ADR-0150 |
| Seguridad de autenticación | Token de acceso 15 minutos; refresh token 7 días con rotación y detección de reutilización; Argon2id; contraseñas de 15 a 64 caracteres con lista de comunes | ADR-0023, ADR-0047 |
| Rate limiting | Límites por endpoint de ADR-0065, configurables; 429 con `Retry-After`; sin bloqueo de cuentas | ADR-0065 |
| Autorización | RBAC contexto.acción; ID del cliente tomado del token en `/v1/me` | ADR-0017, ADR-0036, ADR-0043 |
| Rendimiento del catálogo | Cache en memoria de lecturas públicas con TTL de 120 s | ADR-0028 |
| Listados | Paginación por página, 20 por defecto, máximo 100 | ADR-0036 |
| Tiempos de negocio | Reserva de 20 minutos; expiración cada minuto; conciliación cada 5 minutos | ADR-0011, ADR-0029 |
| Retención | Auditoría 3 meses en base y 2 años en archivos; carritos de invitado 30 días; refresh tokens 30 días tras vencer; tokens de verificación y recuperación hasta vencer o usarse | ADR-0029, ADR-0037, ADR-0056 |
| Datos personales | Aviso de privacidad versionado; derechos ARCO por canal externo; anonimización implementada; auditoría sin valores personales | ADR-0067, ADR-0145 |
| Archivos | Imágenes JPEG, PNG, WebP de hasta 5 MB | ADR-0024 |
| Mantenibilidad | Monolito modular con límites verificados en CI | ADR-0003, ADR-0005, ADR-0030 |
| Testabilidad | Dominio sin dependencias de framework; reloj inyectable | ADR-0003 |
| Observabilidad | Logs en consola con nivel configurable e identificador de correlación | ADR-0032, ADR-0033 |
| Consistencia | Los efectos entre contextos ocurren en segundo plano después del commit, y se reintentan hasta entregarse; el cliente advierte la posible demora (`API_SPEC.md`, sección 2.5) | ADR-0098, ADR-0150 |
| Compatibilidad | Solo cambios compatibles dentro de `v1` | ADR-0034 |
| Independencia del frontend | Sin cookies ni supuestos de cliente | ADR-0010, ADR-0023 |
| CORS | Orígenes exactos en variable de entorno, vacía por defecto; sin comodín ni credenciales | ADR-0085 |
| Encabezados de seguridad | `nosniff`, CSP restrictiva, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, sin `X-Powered-By`; HSTS a cargo de quien termine HTTPS | ADR-0086 |
| Escalado | Una sola instancia (disco local, cache y jobs en proceso) | ADR-0024, ADR-0028, ADR-0029 |

### 9.2 Pendientes

- Disponibilidad, tiempos de respuesta y volumen esperado: PENDIENTE DE DECISIÓN (P-14).
- Métricas, trazas y seguimiento de errores: PENDIENTE DE DECISIÓN (P-07).
- Ciclo de conservación de datos personales en órdenes y envíos (operativa, bloqueo, anonimización): diseñado en ADR-0070, con plazos configurables y valores por defecto (ADR-0149). Implementado completo: el bloqueo y la anonimización automáticos (UC-SYS-02, ADR-0151), la consulta auditada de los datos bloqueados (UC-ORD-11), las cuentas inactivas (UC-SYS-03) y la política pública (UC-IAM-23, ADR-0152). Cada operador valida los plazos antes de operar.

---

## 10. Contradicciones y ambigüedades detectadas

Cada punto está registrado en `PROGRESS.md` con lo que bloquea.

### Contradicciones

| ID | Descripción |
|---|---|
| ~~P-34~~ | Resuelta en ADR-0050: estados Pending, Dispatched, Delivered y DeliveryFailed; estados de paquetería previstos sin implementar |
| ~~P-35~~ | Resuelta en ADR-0049: número interno consecutivo y código público aleatorio |
| ~~P-36~~ | Resuelta en ADR-0051: Cancelled y, al confirmarse el reembolso, Refunded |
| ~~P-37~~ | Resuelta en ADR-0051: sin reembolsos independientes; el reembolso manual lo registra `payments.manage` |

### Ambigüedades

| ID | Descripción |
|---|---|
| ~~P-38~~ | Resuelta en ADR-0052: reintegro independiente, con opción de reintegro completo al cancelar |
| ~~P-39~~ | Resuelta en ADR-0053: la orden sigue en Shipped; devolución manual del envío y reintegro independiente |
| ~~P-40~~ | Resuelta en ADR-0054: las líneas regresan al carrito, sumando con tope de 30 |
| ~~P-41~~ | Resuelta en ADR-0055: pago físico en tienda; solo en PendingPayment o Expired; las órdenes canceladas no se reactivan |
| ~~P-42~~ | Resuelta en ADR-0056: enlace por correo de 30 minutos; URL base del frontend configurable; el cambio obligatorio del staff pide la contraseña temporal |
| ~~P-43~~ | Resuelta en ADR-0057: nombres y apellidos; formato de dirección con estado y municipio de lista cerrada del INEGI |
| ~~P-44~~ | Resuelta en ADR-0059: endpoint explícito después del login; `cartId` aleatorio |
| ~~P-45~~ | Resuelta en ADR-0074: correo por orden recibida, pagada, enviada, cancelada y reembolsada; sin correo por entrega ni expiración |
| ~~P-46~~ | Resuelta en ADR-0061: disponible o agotado, sin cantidades |
| ~~P-47~~ | Resuelta en ADR-0060: búsqueda de texto completo, filtros y órdenes; excepción de solo lectura para el catálogo público |
| ~~P-48~~ | Resuelta en ADR-0075: permiso `shipping.configure`, solo Superadministrador y Administrador |
| ~~P-49~~ | Resuelta en ADR-0076: reactivación explícita con el mismo permiso; staff con contraseña temporal nueva; producto a DRAFT; unicidad de opciones solo entre variantes activas |
| ~~P-50~~ | Resuelta en ADR-0068: SKU y opciones editables solo antes de la primera publicación |
| ~~P-51~~ | Resuelta en ADR-0069: lista cerrada en código, con nota opcional (obligatoria con "Otro") |
| ~~P-52~~ | Resuelta en ADR-0063: obligatoria en colocar orden e iniciar pago; 400, 422 y 409 |
| ~~P-53~~ | Resuelta en ADR-0064 (códigos, `type` y extensiones) y ADR-0065 (rate limiting) |
| ~~P-54~~ | Resuelta en ADR-0062: el login solo indica credenciales no válidas |
| ~~P-55~~ | Resuelta en ADR-0062: el registro indica que el email ya existe |
| ~~P-56~~ | Resuelta en ADR-0077: no se implementa en el MVP; el contrato provisional duplicaba la consulta con email y código. Implementada después con el diseño previsto (ADR-0148) |
| ~~P-57~~ | Resuelta en ADR-0078: entrega propia en el MVP, marcada explícitamente al despachar; recoger en tienda fuera del MVP |
| ~~P-58~~ | Resuelta en ADR-0079: el costo de envío incluye IVA; el umbral se compara con el subtotal con IVA menos el descuento |
| ~~P-59~~ | Resuelta en ADR-0058: opcionales, en gramos y centímetros |
| ~~P-60~~ | Resuelta en ADR-0067: solicitud por canal externo, ejecutada por el staff |
| ~~P-62~~ | Resuelta en ADR-0072: se revocan las demás sesiones y se conserva la actual |
| ~~P-63~~ | Resuelta en ADR-0072: se permite, con riesgo aceptado de romper enlaces anteriores |
| ~~P-66~~ | Resuelta en ADR-0080: una categoría desactivada oculta sus subcategorías; sus productos siguen visibles fuera de ella; no se filtra por marcas inactivas |
| ~~P-67~~ | Resuelta en ADR-0081: exactamente un almacén en el MVP, creado por el seed; la API solo lo consulta y edita |
| ~~P-68~~ | Resuelta en ADR-0082: si el carrito original del invitado ya no existe, la recompra del staff se rechaza |
