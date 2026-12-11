# Catálogo y tarifas — fase 1 (11-12-2026)

## Alcance

Cuatro herramientas nuevas de solo lectura/propuesta (52 herramientas con escritura autorizada, 43 sin ella, una vez validado y desplegado):
- `ark_fichas_articulos_por_ean`: hasta 20 códigos por llamada MCP. Usa exclusivamente la ruta ya existente GET /articulos/findArticuloByCodigoEAN. Conserva EAN como texto, distingue fallos de ausencia de datos y detiene la tanda ante 401, 403 o 429. No acredita catálogo completo ni ficha por id. No crea productos.
- `ark_preparar_tarifas`: hasta 100 filas por llamada MCP, sin llamadas a ARK. Aritmética racional en céntimos/puntos básicos, descuentos sucesivos, portes por unidad de compra, conversión compra/venta, base de margen explícita, IVA de venta y políticas independientes para tarifas 1, 2 y 3. Admite no modificar, margen objetivo (histórico si está acreditado), PVP final explícito, coste bruto o neto para personal, variación porcentual y variación fija sobre el PVP final anterior. El redondeo hacia arriba puede aplicarse a BI en modos margen y coste o al PVP final en modos margen_final y variación. Distingue objetivo final del representable con BI de dos decimales y avisa si no alcanza el margen solicitado o si la tarifa de personal supera el 2% sobre la base elegida. No aplica descuentos al coste bruto; los portes deben estar imputados explícitamente a la unidad de compra, o ser cero. Los resultados son propuestas, no escrituras. No redondea coste intermedio; los porcentajes informativos se truncan a dos decimales. No presupone la precisión ni semántica real de los campos ARK.

Ejemplo ficticio: caja 12 EUR sin IVA, descuento 10%, porte imputado 0,30 EUR, tres unidades de venta, IVA 21%. Coste neto por unidad 3,70 EUR; BI1 5,29 EUR para margen 30%; final 6,40 EUR; BI2 3,70 EUR, final 4,48 EUR; tarifa 3 intacta si se elige no modificar.

- `ark_ficha_articulo`: GET /articulos/{idArticulo}, observado con respuesta 200 en cliente autorizado de ARK el 11-12-2026. Proyección explícita de campos de catálogo, versiones, tarifas, impuestos, costes, unidades y prescripción; nunca se devuelven objetos anidados completos, observaciones ni datos de contacto. No se conserva la respuesta real ni identificadores de clínica en este repositorio. La consulta agrupada EAN usa la misma proyección.

- `ark_compras_proveedor_articulo`: GET /articulos/findComprasProveedorArticulo?idArticulo={id}, observado con respuesta 200 en cliente autorizado el 11-12-2026. Devuelve únicamente nombreProveedor, precio, porcentajeDescuento y fecha. Conserva los valores originales, sin aplicar descuento adicional ni afirmar cobertura histórica o semántica bruto/neto. No modifica compras ni precios.

## Contratos de escritura pendientes

No están acreditados en el código actual los métodos/rutas/payload de alta general de artículo, edición, precio de proveedor y tarifas. El alta desde documento de proveedor existente es otra operación y no debe reutilizarse para simular una edición. El cliente web oficial no ha sido accesible durante esta revisión. No inferir rutas REST ni probar operaciones de escritura sobre producción.

Para cada contrato conseguir documentación del proveedor (preferible OpenAPI y entorno de pruebas) o, con autorización, una captura de la petición real de una operación controlada en entorno de pruebas. Registrar método, ruta relativa, parámetros, forma del objeto, campos obligatorios/opcionales, versión/concurrencia, semántica de importes BI/final, compra/venta, proveedor, centro y terminal, y respuesta de guardado y relectura. Eliminar tokens, cookies, credenciales, identificadores reales y datos de clínica antes de incorporar ejemplos sintéticos al repo. No publicar HAR sin sanitizar.

Plan de la siguiente fase:
1. Ficha por id: ruta GET confirmada; consulta de compras por artículo confirmada; falta validar semántica de precio, alcance y contrato de escritura del proveedor.
2. Alta general: identidad, duplicados incluyendo inactivos, fabricante/proveedor, unidades, IVA, stock/trazabilidad, tarifas y prescripción.
3. Edición acotada y tarifas: lista permitida de campos, estado original y huella de la propuesta ligados al centro y a los cambios exactos, autorización de escritura, relectura previa, confirmación explícita, guardado y verificación posterior. No sobrescribir históricos ni atributos ajenos.
4. Tandas: límite y estado por fila, no reintentar escrituras ambiguas, detener ante conflictos o autorización insuficiente. No prometer atomicidad si la API no la garantiza.
5. Albaranes de venta y cobros en un bloque posterior con sus propios contratos.

## Validación antes de integrar

Ejecutar `npm ci`, `npm test` (incluye tests/catalogo.test.mjs) y verificar registro MCP y recuentos en modo lectura/escritura con API simulada. Comprobar si existen pruebas previas con recuentos fijos y actualizarlas. Revisar resultados/errores y confirmar la compatibilidad con las skills. El cálculo no modifica las políticas de cada clínica. La escritura permanece pendiente; no se ha realizado ninguna operación de producción.

No desplegar desde esta rama. Tras revisión y pruebas, integrar, actualizar versión y documentación, desplegar en VPS preservando configuración y volumen, refrescar herramientas de ChatGPT. Portar los cambios a los repositorios locales solo después de validar la implementación común.

## Contratos de escritura identificados (11-12-2026)

Revisión local de los archivos JavaScript del cliente oficial `main-GR4XOOZL.js` y `chunk-S1Uqwbzx.js`, aportados por el usuario. No se redistribuyen los archivos ni datos reales. El servicio usa POST /articulos para alta y PUT /articulos/{id} para edición. La pantalla edita el objeto obtenido por GET; conserva identidad/versiones, reduce familia, subfamilia, proveedor, series y recordatorios a referencias por ID y envía los tres PVP finales en tarifa.pvp1/2/3. La UI calcula BI con redondeo half-up de 2 decimales y margen a partir de ultimoPrecioCompra/unidadesVenta; muestra cero si BI no supera coste. La semántica y recálculo del backend todavía necesitan pruebas autorizadas.

Se añaden tres herramientas experimentales: ark_actualizar_articulo (descripciones, último coste y PVP finales), ark_actualizar_tarifas y ark_actualizar_articulos_masivo (hasta 20 IDs). Vista previa, huella vinculada a identidad, centro, versiones, estado y cambios; relectura, confirmación y verificación; sin reintentos ante resultado incierto. El catálogo puede ser compartido entre tiendas. No actualizan compras históricas, atributos de prescripción, stock, proveedor ni precio de proveedor individual. El opt-in WORK_ENABLE_CATALOG_WRITES=true es adicional a WORK_ENABLE_WRITES y OAuth ark:write; por defecto no se registran las cuatro herramientas nuevas, incluso con permisos de escritura. No habilitar en VPS hasta validar el contrato en entorno autorizado. La confirmación MCP no reemplaza permisos ARK ni garantiza atomicidad.

Alta general: modelos Articulo y Tarifa confirmados mediante el archivo chunk-BWUnv_bI.js aportado el 11-12-2026. Identidad, UID y versión nuevos son null; código inicial 0; tarifa nueva sin identidad, bases y márgenes iniciales cero; los PVP finales se pasan en el objeto tarifa. Se añade ark_crear_articulo, experimental y protegido por el mismo opt-in que las demás escrituras. Valida referencias del catálogo y comprueba coincidencias por nombre y EAN incluyendo inactivos; no garantiza detectar variantes ni evita por sí solo carreras de alta simultánea. No crea compras ni existencias iniciales, no admite series de facturación especiales, recordatorios ni tipos de consulta/prueba. Los medicamentos requieren datos de prescripción expresos; no inventarlos. Las pruebas son simuladas y no acreditan el comportamiento del backend. No se han ejecutado escrituras de producción.

Recuento previsto: 52 herramientas con los permisos de escritura anteriores y sin el nuevo opt-in; 56 con el nuevo opt-in y los permisos de escritura. Sin escritura: 43. El alta no modifica precios históricos de proveedor. Los importes de entrada de la primera fase se limitan a céntimos; no representan costes de proveedor de cuatro decimales sin redondeo explícito. No activar ni desplegar escrituras antes de pruebas autorizadas de integración, incluyendo relectura de BI, márgenes y campos no modificados, y verificación de permisos y conflictos.

## Corrección 0.3.1

ChatGPT devolvió HTTP 400, `mcp_validation`, `Invalid MCP tool schema for tool 'ark_preparar_tarifas'` al refrescar herramientas. Se sustituye el esquema MCP externo de tupla/unión por un array homogéneo de exactamente tres objetos con enum de modo y campos opcionales, conservando el contrato de argumentos existente y validando internamente la tupla y unión discriminada estrictas por fila. No cambia el motor de cálculo ni activa las escrituras. Se añade una prueba real de tools/list y tools/call mediante SDK en memoria, sin ARK; la aceptación de ChatGPT debe comprobarse después de desplegar.
