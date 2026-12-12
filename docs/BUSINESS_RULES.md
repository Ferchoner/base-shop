# BUSINESS RULES

Cada regla indica su fuente. Lo no definido se marca como PENDIENTE DE DEFINICIÓN con su decisión pendiente (P-xx, ver `PROGRESS.md`). Los casos de uso que aplican cada regla están en `REQUIREMENTS.md`.

## Usuarios y acceso

- BR-USR-01. El email es único (restricción `UNIQUE` en base de datos como garantía final). Se compara normalizado.
- BR-USR-02. Un usuario suspendido no puede autenticarse.
- BR-USR-03. No se puede quitar el último rol con permisos de superadministrador.
- BR-USR-04. Un rol solo puede contener permisos del catálogo definido en código (ADR-0017).
- BR-USR-05. Un cliente registrado necesita email verificado para colocar una orden; sin verificar puede iniciar sesión y usar el carrito (ADR-0044). Las compras como invitado no requieren verificación; el invitado es responsable del email que usa.
- BR-USR-06. El staff se suspende, nunca se borra. Un cliente que pide eliminar su cuenta se anonimiza; sus órdenes se conservan (ADR-0038).
- BR-USR-07. Un rol solo se borra si no tiene usuarios asignados.
- BR-USR-08. Cada cuenta es de tipo cliente o staff. Las cuentas de staff no compran para sí: colocan pedidos a nombre de un cliente en la tienda física (BR-ORD-19). Los clientes nunca tienen roles (ADR-0043, ADR-0161).
- BR-USR-09. Las cuentas de staff las crea quien tenga `staff.manage`, sin dar roles con permisos que no tiene (BR-USR-20), con contraseña temporal que se cambia obligatoriamente en el primer inicio de sesión (ADR-0116, ADR-0154).
- BR-USR-10. Las contraseñas de todas las cuentas cumplen la política de ADR-0047 (implementada en ADR-0115: `PasswordPolicy`).
- BR-USR-11. El enlace de verificación de email es de un solo uso y vence a las 24 horas (`EMAIL_VERIFICATION_TTL`); cambiar el email obliga a verificarlo de nuevo, y el email anterior recibe un aviso (ADR-0046, ADR-0117).
- BR-USR-12. La respuesta a una solicitud de reenvío de verificación no revela si el email existe (ADR-0046).
- BR-USR-13. Las contraseñas temporales del staff las genera el sistema con al menos 15 caracteres (ADR-0047): 20 caracteres aleatorios en grupos de cuatro (ADR-0116).
- BR-USR-14. Una cuenta suspendida se reactiva con una acción explícita, con motivo y auditada, por el mismo permiso que la suspende. El staff reactivado recibe una contraseña temporal nueva con cambio obligatorio y conserva sus roles; el cliente reactivado conserva su contraseña. Una cuenta anonimizada no se reactiva (ADR-0076).
- BR-USR-15. El registro de cliente pide email, contraseña, nombres y apellidos; el teléfono se pide en cada dirección (ADR-0057).
- BR-USR-16. La contraseña se recupera con un enlace enviado al email, de un solo uso y vigente 30 minutos; la respuesta no revela si el email existe; las cuentas suspendidas no reciben el correo; restablecer revoca todas las sesiones y envía un aviso (ADR-0056). Cambiar el email invalida los enlaces pendientes, y restablecer verifica el email (ADR-0118).
- BR-USR-17. El cambio obligatorio de contraseña del staff pide la contraseña temporal (ADR-0056).
- BR-USR-18. El login responde "credenciales no válidas" sin distinguir email inexistente, contraseña incorrecta o cuenta suspendida. El registro sí indica que un email ya está registrado; el registro tiene rate limiting (ADR-0062).
- BR-USR-19. Cambiar la contraseña desde la cuenta revoca las demás sesiones del usuario, conserva la actual y envía un aviso por correo (ADR-0072).
- BR-USR-20. Nadie da lo que no tiene: un miembro del staff solo asigna roles, o agrega permisos a un rol, si tiene todos esos permisos, y solo un superadministrador asigna el rol superadministrador. Reactivar a un miembro del staff cuenta como asignarle sus roles, porque quien reactiva recibe su contraseña temporal. Quitar roles o permisos y suspender no tienen esta restricción (ADR-0154).
- BR-USR-21. Hay permisos que solo tiene el rol superadministrador, como `payments.configure`: ningún otro rol puede tenerlos, así que ni un superadministrador los delega. El catálogo los marca con `superadminOnly` (ADR-0162).

## Productos

- BR-PRD-01. El SKU es único a nivel global.
- BR-PRD-02. No puede haber dos variantes activas de un producto con la misma combinación de opciones; las descontinuadas no cuentan (ADR-0076).
- BR-PRD-03. Mover una categoría no puede crear ciclos en el árbol.
- BR-PRD-04. Solo se publica un producto con al menos una variante activa.
- BR-PRD-05. Publicar no exige precio vigente ni imagen (ADR-0016).
- BR-PRD-06. La tienda oculta variantes sin precio vigente, y el producto completo si ninguna tiene precio.
- BR-PRD-07. Productos y variantes referenciados por órdenes nunca se borran físicamente; se archivan o descontinúan.
- BR-PRD-08. Las imágenes de producto aceptan JPEG, PNG y WebP, con un máximo de 5 MB por imagen (configurable).
- BR-PRD-09. Un SKU nunca se reutiliza, aunque su variante esté descontinuada. El slug de un producto archivado sigue reservado (ADR-0038).
- BR-PRD-10. Una categoría o marca solo se borra si no tiene productos ni subcategorías; si no, se desactiva.
- BR-PRD-11. Una variante es vendible si su producto está publicado, la variante está activa y tiene precio vigente en la lista predeterminada (deriva de BR-PRD-06 y ADR-0016). El carrito y el checkout rechazan variantes no vendibles.
- BR-PRD-12. SKU y opciones de una variante solo se editan mientras su producto nunca se ha publicado; el SKU anterior se libera en ese caso. Después quedan fijos, y no se agregan dimensiones de opciones a un producto publicado. Peso, dimensiones y estado se editan siempre (ADR-0068). El GTIN no queda fijo: se corrige siempre (ADR-0163).
- BR-PRD-13. Un producto archivado se reactiva a DRAFT y se publica con el flujo normal; una variante descontinuada se reactiva solo si ninguna variante activa del producto tiene su combinación de opciones; una categoría se reactiva solo si su padre está activa o es raíz, sin reactivar subcategorías; una marca se reactiva sin condiciones. Todas con `catalog.write` (ADR-0076).
- BR-PRD-14. Peso (gramos) y dimensiones (centímetros) de una variante son opcionales (ADR-0058).
- BR-PRD-15. En el catálogo público, el precio de un producto para filtrar y ordenar es el más bajo entre sus variantes vendibles, con IVA incluido (ADR-0060).
- BR-PRD-16. El slug de una categoría o marca se puede cambiar; el anterior deja de funcionar y queda libre. Riesgo aceptado: los enlaces que usaban el slug anterior se rompen (ADR-0072).
- BR-PRD-17. Una categoría es visible si está activa y todos sus ancestros también; desactivarla oculta sus subcategorías. Los productos de una categoría oculta o de una marca inactiva siguen visibles en la tienda, pero no como parte de esa categoría; no se puede filtrar por categorías ocultas ni por marcas inactivas (ADR-0080).
- BR-PRD-18. La imagen en posición 1 de la galería es la principal del producto, y la primera imagen de una variante es la suya; el staff las elige reordenando la galería (ADR-0124, ADR-0131).
- BR-PRD-19. El GTIN de una variante es el código de barras de su fabricante, un EAN o un UPC: opcional, de 8, 12, 13 o 14 dígitos y con su dígito verificador. Dos variantes activas, de cualquier producto, no tienen el mismo; se comparan completados con ceros a 14 dígitos, así que un UPC y el mismo código como EAN-13 con un 0 al frente son uno. Una variante descontinuada deja libre el suyo (ADR-0163).
- BR-PRD-20. Un producto marcado como solo de tienda (`storeOnly`), como un servicio, nunca se vende en línea: la tienda pública no lo muestra, y el carrito, el checkout en línea y la recompra no lo aceptan. En la tienda física se vende como cualquier otro: en la venta de mostrador y en los pedidos del staff (ADR-0165).
- BR-PRD-21. Solo un producto que se vende solo en la tienda física puede venderse a precio libre (`openPrice`), y no deja de venderse solo ahí mientras lo tenga. Sirve para cobrar en el mostrador lo que aún no está en el catálogo (ADR-0171).
- BR-PRD-22. Cada producto tiene a lo sumo una clase para contarlo: `A`, `B` o `C`, y uno sin clase se cuenta como `C`. La pone el staff con `catalog.write`, a mano o desde la clase que sugieren las ventas de los últimos 90 días (A, el primer 80 % del importe; B, el siguiente 15 %; C, el resto y lo que no se vendió); la sugerencia nunca cambia la clase sola (ADR-0173).

## Precios

- BR-PRC-01. No hay periodos de precio superpuestos para la misma variante en la misma lista.
- BR-PRC-02. La moneda del precio coincide con la de su lista.
- BR-PRC-03. El monto es mayor o igual a cero. El precio de comparación, si existe, es mayor que el monto.
- BR-PRC-04. Los periodos pasados son inmutables. Un periodo iniciado no se cancela; se cierra.
- BR-PRC-05. Cambiar un precio cierra el periodo vigente y abre uno nuevo; programar es crear un periodo futuro.
- BR-PRC-06. En el MVP existe una sola lista general, marcada como predeterminada y no desactivable (ADR-0039).
- BR-PRC-07. Si una lista más específica no tiene precio para una variante, se usa el de la predeterminada.
- BR-PRC-08. La prioridad es única entre listas activas; nunca se elige automáticamente el precio más bajo.
- BR-PRC-09. Todos los precios están en MXN (ADR-0026, ADR-0039).
- BR-PRC-10. BR-PRC-07 y BR-PRC-08 aplican cuando existan listas adicionales; en el MVP solo existe la predeterminada.
- BR-PRC-11. La base de datos impide periodos de precio superpuestos para la misma variante y lista mediante una restricción de exclusión, además de la validación del dominio (ADR-0066).

## Inventario

- BR-INV-01. En todo momento, 0 ≤ reserved ≤ onHand. Disponible = onHand − reserved.
- BR-INV-02. Una reserva es todo o nada.
- BR-INV-03. Transiciones de reserva: Active → Committed | Released | Expired.
- BR-INV-04. Hay a lo sumo una reserva activa por referencia.
- BR-INV-05. Todo ajuste de stock requiere motivo y genera un movimiento.
- BR-INV-06. `onHand` disminuye al confirmarse el pago (ADR-0011).
- BR-INV-07. La reserva tiene un TTL fijo configurable; valor inicial de 20 minutos.
- BR-INV-08. Puede haber varios almacenes activos, cada uno con una prioridad de 1 a 1000 (1 es la primera; si empatan, por código). Cada orden se reserva completa en el primer almacén activo que la tiene toda, y su envío sale de él; no se dividen pedidos. Las entradas van a un almacén activo, y los ajustes a cualquiera. El staff crea almacenes y los desactiva para siempre, si no tienen unidades reservadas y no son el último activo; uno inactivo no vende, no reserva y no recibe mercancía. El primero lo crea una migración (ADR-0011, ADR-0076, ADR-0160).
- BR-INV-09. Cancelar una orden en PendingPayment libera su reserva (DOMAIN_MODEL, flujo Ordering → Inventory).
- BR-INV-10. El reintegro de stock de una orden cancelada o con envío devuelto es independiente: una entrada con motivo y referencia a la orden, total o parcial. Además, como opción, el staff con `inventory.write` puede reintegrar todas las líneas completas al cancelar una orden en Paid. La suma reintegrada por línea no supera lo vendido, y una orden cuyo stock nunca se confirmó no vendió nada (ADR-0052, ADR-0142). El registro del reembolso ya no reintegra (ADR-0142). Las unidades vuelven al almacén del que salieron, aunque esté inactivo, o al almacén activo que indique el staff (ADR-0160).
- BR-INV-11. Ajustes y reintegros llevan un motivo obligatorio de una lista cerrada y una nota opcional (obligatoria con "Otro"); las entradas solo llevan nota opcional. Los motivos Dañado, Pérdida o robo y Uso interno solo restan stock; los reintegros solo suman. Transferencia entre almacenes (`WAREHOUSE_TRANSFER`) suma o resta: un ajuste en cada almacén (ADR-0069, ADR-0160); desde la versión 1.11 queda para corregir datos viejos, porque los traslados siguen BR-INV-16 (ADR-0172).
- BR-INV-12. El público solo ve si una variante está disponible o agotada, nunca cantidades: disponible si algún almacén activo tiene una unidad libre. El carrito indica por línea si algún almacén puede surtir la cantidad pedida; la cotización, si la línea cabe en el pedido junto con las demás, según el almacén más cercano (ADR-0061, ADR-0160).
- BR-INV-13. Los movimientos de stock son append-only: nunca se modifican ni se borran. Todo cambio de `onHand` escribe su movimiento en la misma transacción, y la suma de movimientos de un stock item debe igualar su `onHand` (ADR-0011, ADR-0066).
- BR-INV-14. Las reservas actualizan cada stock item en orden ascendente de identificador, para evitar bloqueos mutuos entre transacciones concurrentes (ADR-0066).
- BR-INV-15. Un archivo de entradas de mercancía se carga una sola vez: otro con los mismos bytes se rechaza, porque sumaría dos veces sus unidades (ADR-0164).
- BR-INV-16. Un traslado entre almacenes mueve unidades disponibles de un almacén a otro activo y distinto en un solo paso: resta en el origen y suma en el destino en la misma transacción, o no pasa nada. Lleva un folio consecutivo y un motivo (vender, surtir u otro con nota). Se cancela solo en sus primeros 10 minutos, y la cancelación regresa las unidades con movimientos contrarios; después, un traslado no cambia y un error se corrige con otro traslado (ADR-0172).
- BR-INV-17. Un préstamo para mostrar es un traslado con una hora de regreso, de 5 minutos a 24 horas después de registrarlo, que queda abierto hasta que se cierra. Al cerrarlo, el staff dice cuántas unidades de cada línea regresaron: esas vuelven al origen con un traslado de regreso, que no se cancela, y las demás se quedan donde están. Un préstamo abierto pasada su hora está vencido, sin cambiar la existencia (ADR-0172).
- BR-INV-18. Cada existencia, una variante en un almacén, tiene a lo sumo una ubicación, un texto libre de 1 a 20 caracteres que se guarda en mayúsculas, sin catálogo de ubicaciones. Se registra antes de que lleguen unidades, no es un movimiento de existencias y un traslado no la cambia. La cambia el staff con `inventory.count` y cada cambio se audita (ADR-0173).
- BR-INV-19. Una variante está en una sola hoja de conteo abierta por almacén, que tiene de 1 a 1,000 líneas; puede haber varias hojas abiertas en el mismo almacén. Una hoja aplicada o cancelada ya no cambia (ADR-0173).
- BR-INV-20. Al contar una línea se guardan las físicas de ese momento, y la diferencia es lo contado menos ese número, así que lo vendido antes o después no sale como faltante. Quien no tiene `inventory.write` cuenta a ciegas. Aplicar la hoja ajusta con `PHYSICAL_COUNT` cada línea contada con diferencia, nunca lo no contado, y no aplica la que dejaría menos físicas que las apartadas (BR-INV-01, ADR-0173).

## Datos personales

- BR-PRIV-01. El registro y el checkout de invitado guardan la versión del aviso de privacidad presentada (ADR-0067).
- BR-PRIV-02. Las solicitudes de derechos ARCO, incluida la eliminación de cuenta, se reciben por un canal externo publicado en el aviso de privacidad, y el staff las ejecuta en el sistema.
- BR-PRIV-03. Anonimizar a un cliente vacía sus datos de cuenta, borra tokens, direcciones y carritos, y elimina los identificadores directos de sus órdenes y envíos, conservando estado, municipio y código postal. Si tiene órdenes sin concluir, espera a que terminen. Los compradores invitados también pueden solicitarla.
- BR-PRIV-04. La auditoría registra que un campo personal cambió, sin su valor.
- BR-PRIV-05. Los datos personales de órdenes y envíos pasan por tres fases: operativa, bloqueo (ocultos, consulta solo con permiso específico y auditada) y anonimización. Los plazos de cada fase son configurables, contados desde que la orden concluye, con valores por defecto de 12 meses de fase operativa y 60 de bloqueo; cada operador los valida antes de operar (ADR-0070, ADR-0149). Desde T-232 parte a (ADR-0151), un job diario bloquea y anonimiza: una orden bloqueada desaparece de las vistas de su comprador, y el staff la ve sin su email ni su dirección exacta. Los datos bloqueados solo los consulta quien tiene `orders.read-blocked`, con un motivo, y cada consulta se audita (ADR-0152).
- BR-PRIV-06. Si el operador configura `INACTIVE_CUSTOMER_ANONYMIZATION_MONTHS`, la cuenta de un cliente sin actividad (registrarse, iniciar sesión o renovar la sesión) durante ese plazo se anonimiza; sus órdenes siguen BR-PRIV-05, y un cliente con una orden sin concluir espera. Por defecto no se anonimiza ninguna cuenta por inactividad (ADR-0149, ADR-0152).

## Direcciones

- BR-ADR-01. Una dirección tiene nombre de quien recibe, teléfono de 10 dígitos, calle, número exterior, colonia, código postal de 5 dígitos, municipio o alcaldía y estado como campos obligatorios; número interior, ciudad o localidad y referencias son opcionales; el país es México (ADR-0057). El nombre de quien recibe es un solo campo con el nombre completo, informativo para la paquetería.
- BR-ADR-02. Estado y municipio se eligen de una lista cerrada, y el municipio debe pertenecer al estado.
- BR-ADR-03. El catálogo de estados y municipios proviene del INEGI y se actualiza con un script manual; un municipio retirado se marca inactivo y no se usa en direcciones nuevas, pero se conserva en las existentes.
- BR-ADR-04. Un cliente tiene como máximo 10 direcciones (configurable con `MAX_ADDRESSES_PER_CUSTOMER`, ADR-0113).
- BR-ADR-05. El código postal solo se valida por formato en el MVP.

## Carrito

- BR-CRT-01. Una línea por variante.
- BR-CRT-02. Cantidad por línea mayor que cero y como máximo 30.
- BR-CRT-03. Solo un carrito activo es modificable. Un carrito activo por usuario.
- BR-CRT-04. El carrito no guarda precios como verdad ni reserva stock.
- BR-CRT-05. Al iniciar sesión, el carrito de invitado se fusiona sumando cantidades, con tope de 30 por línea y sin aviso.
- BR-CRT-06. Los carritos de invitado sin actividad durante 30 días se eliminan. Los carritos de usuarios registrados se conservan.
- BR-CRT-07. El carrito de invitado se identifica con un `cartId` opaco, aleatorio y no adivinable; la API no usa cookies (ADR-0010, ADR-0059).
- BR-CRT-08. Las cuentas de staff no tienen carrito (BR-USR-08).
- BR-CRT-09. La fusión se dispara con un endpoint explícito después de iniciar sesión; es idempotente; si el cliente no tiene carrito activo, el de invitado pasa a su cuenta; el carrito fusionado ya no se puede modificar; solo se fusionan carritos sin dueño (ADR-0059).
- BR-CRT-10. Al expirar una orden, sus líneas se suman al carrito activo del cliente registrado o reactivan el carrito original; tope de 30 por línea sin aviso (ADR-0054). Una vez restaurado, el carrito de la orden ya no vuelve a restaurarse (ADR-0137).
- BR-CRT-11. Las líneas de una orden Cancelled o Refunded pueden copiarse a un carrito para volver a comprarlas, con precios y disponibilidad actuales; la orden no cambia. Puede hacerlo el cliente dueño o, como apoyo, el staff con `orders.manage`, siempre hacia el carrito del cliente (ADR-0055). Si la orden es de un invitado y su carrito original ya no existe, la recompra del staff no se realiza (ADR-0082). El staff copia la orden de un cliente a su carrito activo o a uno nuevo, y la de un invitado a su carrito original (ADR-0139).
- BR-CRT-12. Un carrito tiene como máximo 100 variantes distintas; una fusión puede pasar ese límite, pero el carrito no acepta variantes nuevas mientras lo pase (ADR-0131).

## Pedidos

- BR-ORD-01. Una orden tiene al menos una línea.
- BR-ORD-02. Los totales los calcula el dominio; nunca se aceptan del cliente.
- BR-ORD-03. Las líneas guardan snapshot de SKU, nombre, opciones y precio, y son inmutables tras la colocación.
- BR-ORD-04. Se permite compra como invitado con email de contacto (ADR-0010).
- BR-ORD-05. Estados (ADR-0009): PendingPayment, Paid, AwaitingManualFulfillment, Shipped, Delivered, Cancelled, Expired, Refunded. Solo se permiten las transiciones de la tabla de `REQUIREMENTS.md` (sección 3.1).
- BR-ORD-06. Si el total recalculado en PlaceOrder no coincide con `expectedTotal`, la orden no se crea (ADR-0019).
- BR-ORD-07. Una orden en PendingPayment expira cuando vence su reserva. Un job vence la orden y su reserva juntas, a más tardar un minuto después (ADR-0136). Una venta de mostrador que aparta una orden de trabajo abierta no vence mientras tanto; al soltarla, espera su pago el tiempo de una reserva nueva (ADR-0174). Tampoco vence una con abonos (BR-PAY-15), y soltarla de la orden de trabajo no la suelta.
- BR-ORD-08. Solo se marca pagada si el monto capturado es igual al total.
- BR-ORD-09. Si llega un pago para una orden expirada, se intenta reservar; si no hay stock, la orden pasa a AwaitingManualFulfillment (ADR-0012).
- BR-ORD-10. Un invitado consulta su pedido con email de contacto y el código público de la orden. Si perdió el código, pide con su email un enlace de acceso: llega a ese buzón solo si el email tiene órdenes de invitado, sirve una vez y muestra sus órdenes (ADR-0020, ADR-0148).
- BR-ORD-11. La consulta de invitado responde con el mismo error si la orden no existe o el email no coincide, y tiene rate limiting obligatorio (ADR-0020). El mismo error vale para un código que no puede existir y para una orden de cliente (ADR-0138).
- BR-ORD-12. Cada orden tiene un número interno consecutivo, visible solo para el staff, y un código público aleatorio (`XXXX-XXXX`, Base32 Crockford) que es el único que ven los clientes (ADR-0049).
- BR-ORD-13. Una orden guarda como snapshot la dirección de envío, el costo de envío con su IVA y tasa, el plazo de entrega estimado (ADR-0083), el descuento con la promoción que lo dio (ADR-0168) y, por línea, SKU, nombre, opciones, precio, descuento, tasa e importe de IVA (ADR-0018, ADR-0019, ADR-0027, ADR-0042, ADR-0079).
- BR-ORD-14. Cuando una orden expira, sus líneas regresan al carrito del que salió (ADR-0054); las de una orden que el staff colocó en la tienda física no regresan a ninguno, porque no salió de un carrito (ADR-0161). Una orden cancelada nunca se reactiva (ADR-0055).
- BR-ORD-15. Colocar orden e iniciar pago exigen `Idempotency-Key`, ligada a quien la envía y al endpoint; un reintento con la misma llave y el mismo contenido no repite la operación (ADR-0063).
- BR-ORD-16. El total de la orden es subtotal + costo de envío − descuento; el IVA está contenido en el subtotal y en el costo de envío (precios y envío con IVA incluido, ADR-0008, ADR-0079). La base de datos verifica esta igualdad (ADR-0066).
- BR-ORD-17. Un cliente con sesión puede colocar una orden de invitado con un carrito de invitado: la orden queda como de invitado, con el email de contacto que indique y la versión del aviso de privacidad (ADR-0132).
- BR-ORD-18. Un pago capturado de una orden cancelada no la reactiva: la orden sigue cancelada, con el pago registrado, a la espera de su reembolso (ADR-0051, ADR-0133).
- BR-ORD-19. El staff con `orders.place` coloca órdenes a nombre de un cliente presente en la tienda física: de un cliente registrado con el email verificado, o de un invitado con su email y la versión del aviso de privacidad que el staff le presentó. La orden queda en el canal `STORE`, con la cuenta de staff que la colocó y el almacén que eligió, del único que sale su stock, también cuando se reserva otra vez (ADR-0161).
- BR-ORD-20. Una venta de mostrador (`fulfillment` `IN_STORE`) se entrega en la tienda física: la coloca el staff, sin dirección, sin costo de envío y sin plazo de entrega, y no crea envío al pagarse. El staff con `orders.place` la entrega una vez pagada, y pasa de Paid a Delivered. Su comprador puede no dar datos: entonces no tiene email ni aviso de privacidad, no recibe correos ni la consulta como invitado (ADR-0161).
- BR-ORD-21. El ticket de una orden lo imprime el cliente de la API, con los datos de la tienda, iguales para todas, y el almacén del que salieron los productos. No es un comprobante fiscal, y su leyenda lo dice siempre (ADR-0163).
- BR-ORD-22. En la tienda física, una línea de una variante de precio libre (BR-PRD-21) lleva el precio con IVA que escribe el staff, de $0.01 a $100,000.00, y qué se vendió, de 1 a 200 caracteres; las demás líneas no los llevan. La línea guarda la nota, no recibe promociones ni cupones, y no cuenta para su compra mínima. Venderla exige el permiso `orders.open-price` (ADR-0171).
- BR-ORD-23. Cada local cierra su caja una vez al día, el de la Ciudad de México: el corte junta las órdenes de la tienda física de su almacén, lo cobrado y reembolsado ese día por método y por quien lo registró, y las líneas de precio libre. El efectivo esperado es lo cobrado en efectivo menos lo reembolsado de pagos en efectivo. El cierre guarda el efectivo contado y la diferencia; con diferencia exige una nota. No se edita ni se borra, y lo que llega después sale en el corte del día como posterior al cierre. Consultarlo exige `cash-closings.read` y cerrarlo `cash-closings.manage` (ADR-0171).

## Pagos

- BR-PAY-01. Un Payment por orden.
- BR-PAY-02. El monto se obtiene de la orden, nunca del cliente.
- BR-PAY-03. Captura inmediata (ADR-0013). Desde la versión 1.13, el pago manual de una venta de mostrador también se cobra en abonos (BR-PAY-15, ADR-0174).
- BR-PAY-04. Los reembolsos suman como máximo lo capturado.
- BR-PAY-05. Las transiciones son monótonas: un evento tardío o duplicado del proveedor no revierte un estado posterior.
- BR-PAY-06. Los webhooks se deduplican por ID de evento del proveedor.
- BR-PAY-07. No se ofrecen métodos de pago asíncronos en el lanzamiento.
- BR-PAY-08. Nunca se almacenan datos de tarjeta.
- BR-PAY-09. El pago manual es el cobro de la tienda física: se hace en la tienda y lo registra el staff con `payments.manage`, con su comprobante y, opcional, cómo se cobró (efectivo, terminal o transferencia). Está desactivado por defecto, y un superadministrador lo habilita o lo deshabilita desde la API cuando la tienda cobra; vale desde la siguiente operación (ADR-0040, ADR-0161, ADR-0162). Hasta la versión 1.3 lo habilitaba la variable `MANUAL_PAYMENTS_ENABLED`. La nota que el staff escribe al registrar un pago o un reembolso manual se guarda con él y la ve quien consulta el pago; la anonimización la conserva, así que no lleva datos sensibles (ADR-0163).
- BR-PAY-10. Registrar un pago manual produce el mismo efecto que un pago capturado por un proveedor.
- BR-PAY-11. En el MVP solo hay reembolsos totales al cancelar una orden pagada; no hay reembolsos independientes ni parciales. El reembolso de un pago manual se hace fuera del sistema y lo registra un administrador con `payments.manage` (ADR-0018, ADR-0051).
- BR-PAY-12. El pago manual se hace físicamente en la tienda; la API indica pago en tienda con el código público y el total. Solo se registra sobre órdenes en PendingPayment o Expired (ADR-0055).
- BR-PAY-13. El adaptador de PayPal no se habilita hasta verificarse en sandbox (ADR-0040).
- BR-PAY-14. Un pago tiene como máximo un reembolso activo (pendiente o completado); lo garantiza un índice único parcial (ADR-0051, ADR-0066). El reembolso se inicia con la orden bloqueada, así que dos inicios a la vez se esperan (ADR-0135).
- BR-PAY-15. Abonos (ADR-0174): el pago manual de una venta de mostrador (`IN_STORE`) que espera su pago se cobra en partes, un anticipo y el resto o varios abonos, sin mínimo y cada uno hasta el saldo. Cada abono guarda su monto, comprobante, método y quién lo registró. El pago sigue pendiente hasta que suman el total, y el que lo completa lo captura con el mismo efecto que BR-PAY-10. Con el primer abono la venta queda apartada y no vence (BR-ORD-07). El corte de caja cuenta cada abono el día en que entró.
- BR-PAY-16. Al cancelar una venta con abonos, quien tiene `payments.manage` decide si la tienda los conserva o los devuelve; no hay valor por defecto. Devueltos, se reembolsa todo lo abonado como un pago capturado (BR-PAY-11) y la orden pasa a Refunded; conservados, el pago queda cancelado con lo abonado y la orden concluye (ADR-0174).

## Cancelaciones y devoluciones

- BR-CAN-01. No se cancela una orden en Shipped o posterior, ni una orden en Paid cuyo envío ya salió. Se puede cancelar en PendingPayment, Paid y AwaitingManualFulfillment. Cancelar una orden sin pagar cancela también su pago pendiente (ADR-0135), y con abonos el staff decide si se devuelven (BR-PAY-16); cancelar una orden en Paid cancela también su envío (ADR-0140).
- BR-CAN-02. Cancelar una orden pagada (Paid o AwaitingManualFulfillment) la lleva a Cancelled e inicia el reembolso total; al confirmarse el reembolso pasa a Refunded. Si el reembolso falla, permanece en Cancelled y se puede reintentar (ADR-0051).
- BR-CAN-03. Solo el personal con permiso `orders.manage` (Administrador y Superadministrador, ADR-0043) puede cancelar. El cliente no cancela desde la API (ADR-0021).
- BR-CAN-04. Devoluciones: fuera del MVP (ADR-0018).

## Promociones

Fuera del MVP (ADR-0018). La orden incluye un campo de descuento desde el inicio. Se construyen en la versión 1.7 (ADR-0168, T-200), y sus reglas se agregan con cada parte.

- BR-PRM-01. Una promoción descuenta un porcentaje entero, de 1 a 100, de las líneas a las que aplica, o un monto fijo una vez por orden (ADR-0168).
- BR-PRM-02. Aplica a toda la compra, o a ciertos productos, categorías, con sus subcategorías, y marcas, hasta 100 y mezclados. Al agregarlos deben existir y estar en uso: un producto no archivado, o una categoría o marca activa; los que ya tenía se quedan aunque dejen de estarlo.
- BR-PRM-03. Aplica en línea, en la tienda física o en los dos, por defecto en los dos, con una compra mínima opcional sobre el subtotal con IVA de la orden.
- BR-PRM-04. Está programada antes de su inicio, vigente desde él hasta su fin, que no se incluye, y terminada desde entonces o desde que se termina a mano. Un inicio que no es posterior al momento de crearla, o de editarla programada, es ese momento.
- BR-PRM-05. Programada, se edita todo; vigente, solo su nombre y su fin, que debe ser posterior al momento actual; terminada, nada. Nunca se borra: las órdenes guardan cuál recibieron.
- BR-PRM-06. Una cotización o una orden recibe una sola promoción: entre las automáticas vigentes en su canal cuya compra mínima alcanza el subtotal antes del descuento, la que más quita; a igual descuento, la que empezó antes, y luego la primera por ID. Una que no quita nada no aplica.
- BR-PRM-07. Una promoción de productos, categorías o marcas aplica a las líneas cuyo producto nombra, cuya marca nombra, o cuyo producto está en una categoría que nombra o debajo de ella, aunque esté inactiva.
- BR-PRM-08. El porcentaje se calcula por línea y se redondea como el IVA; el monto fijo, sin pasar de lo que suman sus líneas, se reparte en proporción a su importe, y los centavos del redondeo van a las líneas de mayor importe, la primera si empatan.
- BR-PRM-09. Con un descuento, los productos pagan al menos un peso: si no, el descuento se reduce, primero en la línea con más descuento.
- BR-PRM-10. Una promoción con código es un cupón: nunca se aplica sola, sino a quien da su código, sin distinguir mayúsculas, y reemplaza a la automática aunque descuente menos. Si no aplica, la cotización o la orden se rechaza, sin otra promoción; un código que nadie tiene y uno que no está vigente responden igual. El código, de 4 a 30 letras, números o guiones, es único entre todas las promociones, también las terminadas.
- BR-PRM-11. Un cupón puede limitar sus usos en total y a uno por cliente. Una vez por cliente se cuenta por el email de contacto de sus órdenes con el cupón que no vencieron, no se cancelaron ni se reembolsaron; una venta de mostrador sin datos del comprador no puede usarlo.
- BR-PRM-12. Un uso cuenta al colocar la orden, sin que dos órdenes tomen el último, y se devuelve cuando la orden vence o se cancela; un pago tardío de una orden vencida lo vuelve a contar, aunque pase el límite. El límite cambia en cualquier momento, nunca por debajo de los usos; el código y una vez por cliente, solo antes del inicio. La recompra y la restauración del carrito no llevan el cupón.

## Impuestos

- BR-TAX-01. Cada lista de precios indica si sus precios incluyen impuesto; por defecto, incluido (ADR-0008).
- BR-TAX-02. El impuesto se calcula y redondea por línea, al centavo y con las mitades hacia arriba (ADR-0094); con un descuento, sobre el importe de la línea menos su descuento (ADR-0168).
- BR-TAX-03. El país de operación es México. Todos los productos llevan IVA del 16%; la tasa es configurable (ADR-0026, ADR-0027).
- BR-TAX-04. Cada línea de orden guarda la tasa aplicada y el monto de impuesto como snapshot.
- BR-TAX-05. No se emiten facturas electrónicas (CFDI) por ahora (ADR-0027).
- BR-TAX-06. El costo de envío lleva IVA con la misma tasa, incluido en su monto; el IVA total de la orden suma el de las líneas y el del envío (ADR-0079).

## Envíos

- BR-SHP-01. No se crea un envío para una orden no pagada.
- BR-SHP-02. Una orden genera un solo envío en el MVP.
- BR-SHP-03. Delivered es un estado terminal.
- BR-SHP-04. Un envío se despacha por paquetería, con paquetería y número de guía, o como entrega propia de la tienda, marcada explícitamente y sin paquetería ni guía; la base de datos lo garantiza (ADR-0078).
- BR-SHP-05. Los envíos se gestionan manualmente: el envío se crea en Pending en la misma operación en que se paga la orden (ADR-0140), salvo en una orden que se entrega en la tienda (BR-ORD-20), y el staff con `shipping.manage` captura paquetería y guía y marca despachado, entregado o fallido (ADR-0041, ADR-0043).
- BR-SHP-06. El costo de envío es fijo por orden y es gratis cuando el subtotal con IVA menos el descuento alcanza un monto mínimo; ambos valores los configura el administrador (ADR-0042, ADR-0079). Valores iniciales provisionales: costo fijo de $99.00 y envío gratis desde $1,500.00 (ADR-0092).
- BR-SHP-07. El costo de envío se calcula al cotizar y queda como snapshot en la orden.
- BR-SHP-08. El plazo de entrega se informa como estimado: un rango en días hábiles contado desde la confirmación del pago, configurable en el método de envío (valor inicial: 3 a 7). Se muestra en la cotización y en el correo de orden recibida, y queda como snapshot en la orden. Un retraso no dispara acciones automáticas, y en el MVP no hay plazo interno de despacho (ADR-0083).
- BR-SHP-09. Estados del envío: Pending → Dispatched → Delivered | DeliveryFailed; DeliveryFailed → Returned (ADR-0050, ADR-0053); Pending → Cancelled, solo al cancelar su orden (ADR-0140).
- BR-SHP-10. Una entrega fallida o una devolución no cambia el estado de la orden (Shipped) ni dispara reintentos, cancelaciones o reembolsos. Si la mercancía regresa, el staff marca el envío como Returned y reintegra el stock (ADR-0053). Cada una lleva una nota opcional del staff (ADR-0141).
- BR-SHP-11. Se permite la entrega propia de la tienda, con el mismo costo de envío, la misma dirección y los mismos estados que un envío por paquetería. Una venta de mostrador se entrega en la tienda física, sin envío (BR-ORD-20); recoger en tienda los pedidos en línea sigue fuera (ADR-0078, ADR-0161).
- BR-SHP-12. El costo de envío configurado incluye IVA. El IVA contenido se calcula con la tasa configurada, se redondea como una línea y queda como snapshot en la orden; con envío gratis es 0. El costo de envío no cuenta para alcanzar el umbral (ADR-0079).
- BR-SHP-13. Solo Superadministrador y Administrador configuran el costo de envío y el umbral de envío gratis, con el permiso `shipping.configure`; el Operador no lo tiene (ADR-0075).

## Órdenes de trabajo

- BR-WRK-01. Cada orden de trabajo tiene un folio consecutivo y único, `OT-` y al menos seis dígitos, de una secuencia de la base de datos; puede saltarse un número si falla la transacción que lo tomó (ADR-0166).
- BR-WRK-02. Una orden de trabajo exige el nombre y el teléfono del cliente, de 10 dígitos, el tipo de equipo y la falla reportada, aunque se ligue a un cliente registrado. Un cliente ligado debe estar activo, y el técnico, ser una cuenta de staff activa; la tienda es un almacén activo (ADR-0166).
- BR-WRK-03. Estados: Recibida → Diagnosticada → En reparación → Lista → Entregada, hacia adelante y saltando pasos si hace falta, nunca hacia atrás; Cancelada, con nota, desde cualquiera antes de Entregada. Entregada y Cancelada son finales (ADR-0166).
- BR-WRK-04. Una orden de trabajo entregada o cancelada ya no se edita: la nota se imprimió y se firmó (ADR-0166).
- BR-WRK-05. La orden de trabajo no cobra: su costo estimado es informativo, y entregarla no exige pago, por garantías o revisiones sin costo (ADR-0165).
- BR-WRK-06. A una orden de trabajo abierta se le ligan una o varias ventas de mostrador que la cobran, como un anticipo y la liquidación; una venta cobra una sola orden de trabajo. Solo se ligan ventas de la tienda física que no vencieron, ni se cancelaron, ni se reembolsaron (ADR-0167).
- BR-WRK-07. Una venta ligada está pagada si la tienda tiene su dinero: pagada, por surtir, enviada o entregada. La orden de trabajo suma lo pagado y lo que espera su pago; lo vencido, cancelado o reembolsado no cuenta (ADR-0167).
- BR-WRK-09. Una venta ligada que espera su pago no vence mientras su orden de trabajo está abierta. Al desligarla, o al entregar o cancelar la orden de trabajo, vuelve a esperar su pago el tiempo de una reserva nueva (ADR-0174).
- BR-WRK-10. Lo que una orden de trabajo abierta debe se cobra en un solo paso: el pago en tienda de cada venta que espera su pago, por su total o su saldo tras abonos, con un comprobante y un método, todas o ninguna. Exige `work-orders.manage` y `payments.manage` (ADR-0174).
- BR-WRK-08. Los datos del cliente de una orden de trabajo siguen las fases de BR-PRIV-05, contadas desde que se entregó o se canceló. Anonimizarla borra el nombre, el teléfono, el email, el número de serie y los textos que pueden citar al cliente, y conserva el folio, los estados, el equipo, el costo estimado y las ventas. Anonimizar la cuenta de un cliente anonimiza sus órdenes de trabajo, y no procede si tiene una sin entregar ni cancelar (ADR-0167).

## Notificaciones

- BR-NTF-01. El cliente recibe un correo por orden recibida, pago confirmado, orden enviada, orden cancelada y reembolso completado (ADR-0074).
- BR-NTF-02. No se envía correo por orden expirada, orden entregada, entrega fallida, devolución, pago tardío sin stock ni pago fallido, y no hay notificaciones al staff (ADR-0074).
- BR-NTF-03. El destinatario es el email de contacto de la orden; las órdenes anonimizadas no reciben correo (ADR-0067, ADR-0074).
- BR-NTF-04. Los correos muestran solo el código público de la orden (ADR-0049), sin datos de pago ni tokens, y son transaccionales, sin contenido promocional. Un correo que no se pudo enviar no afecta a la operación que lo originó, y se reintenta con la entrega de su evento: hasta 8 intentos en unas 22 horas. En un caso raro puede llegar dos veces (ADR-0150). El de orden recibida indica cómo pagar en la tienda solo si el pago manual está habilitado (ADR-0143); el de una orden que el staff colocó en la tienda física no lo indica, ni hasta cuándo se apartan los productos, porque el cliente está ahí (ADR-0161). Los de una venta de mostrador dicen que se entrega en la tienda, sin plazo de entrega.
