---
name: ark-crear-productos
description: Da de alta artículos nuevos en ARK a partir de una ficha, tarifa, foto o albarán. Configura nombre interno y externo, EAN, unidades de compra y venta, stock, trazabilidad, fabricante, proveedor, coste, PVP y campos de prescripción.
---

# Alta de productos en ARK

1. Verifica empresa, centro y terminal de trabajo. Localiza el artículo con `ark_articulo_por_ean` y `ark_buscar_articulo`. Comprueba también referencia del proveedor, nombre, presentación, concentración y, si hay dudas, las fichas inactivas en Consulta de artículos. Una búsqueda fallida no equivale a un resultado vacío. Si ya existe, muestra la ficha y usa `precios-proveedores` si se pide editarla.
2. Prepara la ficha con descripción externa comercial, clara para el cliente, y descripción interna. Para medicamentos incluye presentación, año real del alta y la base del PVP acordada («PVP por comprimido», «PVP por blíster» o «PVP por caja»). Añade EAN del envase correspondiente, código del proveedor, sección/familia, IVA de compra y venta, proveedor habitual y fabricante. Busca las fichas maestras existentes. Si falta un fabricante o proveedor y ARK no permite darlo de alta, indícalo y conserva el nombre real en observaciones cuando se pueda. No selecciones un sustituto por parecido.
3. Define qué se compra, qué se vende y el factor de conversión. Para una caja de 30 comprimidos vendidos de uno en uno, una unidad de compra genera 30 unidades de venta. Si se vende por blíster de 10, genera 3. Si se vende por caja, genera 1. Si queda ambigua la unidad de venta, resuélvela con el usuario antes de guardar. En los albaranes de proveedor conserva la cantidad, el precio y el descuento de la unidad impresa y deja la conversión a ARK, según `ark-compras`.
4. Activa stock y trazabilidad para medicamentos. Para tienda, incluidos piensos y snacks, activa stock y deja la trazabilidad desactivada por defecto, salvo que el usuario la solicite o la gestión del producto la requiera. Para fungibles, deja ambos controles desactivados. Una ficha de alta no constituye por sí sola una entrada de mercancía.
5. Registra el coste de compra por su unidad, sin IVA, y el PVP indicado por su unidad de venta. Si falta PVP, consulta productos de la misma marca, familia y presentación y compara coste y PVP sin IVA por unidad de venta, con descuentos de compra aplicados cuando consten. Usa un margen bruto de referencia del 28 al 35 %, dando prioridad a comparables dentro del rango. Calcula PVP sin IVA = coste neto por unidad de venta / (1 − margen). Aplica el IVA de venta y recalcula el margen tras redondear. Expón coste, referencias, PVP final y margen. Si no hay comparables con coste verificable, puedes proponer un 32 % dentro del rango identificado como propuesta pendiente de confirmación.
6. Consulta la política de tarifa 2 de la clínica; si no consta, pregunta si se utiliza y cómo se calcula.
7. Para antibióticos, marca el artículo como sujeto a prescripción y activa el indicador de antibiótico y la opción de receta si corresponden a la ficha. Configura validez de receta de 5 días en el campo específico si ARK lo ofrece. Nunca uses el campo de caducidad del producto ni el de duración del tratamiento para introducir ese plazo. Deja en observaciones «Revisar la edición del tratamiento y la validez de la receta (5 días) al prescribir». Si la validez se configura al editar la receta, deja constancia y señálalo al veterinario. No emitas ninguna receta por dar de alta el artículo. Referencia para España: [RD 666/2023, art. 35.7.a](https://www.boe.es/buscar/act.php?id=BOE-A-2023-16727#a35).

## Vista previa, alta y verificación

- Presenta centro, terminal, ficha completa, conversión, controles, impuestos, PVP BI 1 y PVP BI 2. Cuando se aplique una regla de tarifa de personal, muestra el precio de compra antes de descuentos, el coste neto y el cálculo de PVP BI 2 por unidad de venta. Espera confirmación expresa antes de guardar.
- Para altas procedentes de un documento de proveedor existente, usa `ark_crear_articulos_desde_documento` solo si la vista previa permite verificar los datos requeridos. Para altas generales o campos no expuestos, usa la pantalla Almacén → Edición de artículo de ARK con una sesión autorizada. Si duplicas una ficha comparable, comprueba los valores copiados, en especial EAN, referencia, unidades, tarifa, controles y datos de prescripción.
- Si falta capacidad de escritura o un campo obligatorio, presenta la ficha preparada y señala qué queda pendiente. Verifica después de guardar mediante la ficha y su código/EAN, incluido el PVP BI 2 cuando corresponda. Si la respuesta quedó indeterminada, busca antes de reintentar.

## Alta masiva y recogida de datos faltantes

Admite PDF, Excel, fotografía y listas de texto. Extrae todas las filas con página/fila de origen, referencia, EAN como texto, presentación, precio y unidad; verifica cifras dudosas visualmente. Agrupa las preguntas por familia o proveedor y pregunta solo lo que no consta ni puede verificarse en ARK. Permite reglas comunes para toda la tanda y excepciones por fila.

Antes de confirmar, cada ficha debe resolver:
- Tipo de artículo: producto físico, servicio, prueba diagnóstica u otra categoría real disponible en ARK. No deducir stock del tipo: un servicio puede consumir reactivos y tener control de existencias si así lo configura la clínica.
- Nombre interno y externo, familia, fabricante, distribuidor habitual y referencia del distribuidor; distinguir fabricante de proveedor.
- IVA de compra e IVA de venta por separado; no asumir que coinciden. Verificar clasificación fiscal y consultar al usuario ante dudas.
- Unidad de compra, unidad de venta, factor de conversión positivo, coste por ambas unidades sin IVA, portes imputables si proceden, descuentos separados y base de coste elegida para margen.
- Stock y trazabilidad como decisiones independientes; lote/caducidad cuando corresponda. No crear movimientos de stock por dar de alta una ficha.
- PVP 1, 2 y 3: para cada tarifa indicar si se usa, importe BI o final explícito, margen objetivo o regla de cálculo. Si no se conoce la política, preguntar; no copiar tarifa 1 a 3 ni inventar cero. Mostrar los tres PVP BI y finales y márgenes cuando sean calculables. No escribir una tarifa no utilizada sin verificar cómo la representa ARK.
- Confirmar criterio de redondeo, fecha de vigencia y si se incorpora el año al nombre interno. Los valores propuestos por defecto no se consideran datos confirmados.

Para servicios sin coste directo acreditado no inventar margen; pedir PVP o criterio de coste. Para kits distinguir coste por caja y coste por determinación, incluyendo portes o consumibles solo si la política lo exige y sin duplicarlos.

La política de compra y tarifa 2 explícita del usuario prevalece sobre propuestas genéricas. Distinguir coste bruto sin descuentos (campo de compra si corresponde) de coste neto para análisis de rentabilidad. No cambiar el significado de campos de ARK.

Entrega tabla con una fila por artículo y todos los campos anteriores, agrupando reglas comunes; separar altas nuevas, existentes (derivar a precios-proveedores), duplicados, pendientes e ilegibles. Mostrar número de filas y centro/alcance del catálogo. Confirmación única para la tanda exacta; si cambia materialmente una fila, reconfirmar solo esa fila. En MCP usar confirmar=false y después confirmar=true únicamente si la herramienta realmente expone esos parámetros. Releer por identificador/EAN y verificar las tres tarifas, tipo, impuestos, distribuidor, unidades y controles. No afirmar alta completa si faltan campos o no existe vía autorizada.
