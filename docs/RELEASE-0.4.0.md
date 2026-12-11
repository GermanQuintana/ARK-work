# ARK Work 0.4.0 — gestión integral del catálogo

Candidata a publicación, pendiente de CI del commit final y piloto autorizado. La versión 0.3.1 sigue en producción.

## Cambios
- Edición individual y tandas de hasta 20: identificación, clasificación, configuración de almacén, proveedor/fabricante, IVA independiente, precios, receta, posología, indicación, advertencias, series y relaciones clínicas. Estados en operación individual. Alta ampliada con relaciones y textos clínicos. Consulta de ficha con proyección explícita de relaciones, sin objetos privados completos de proveedores.
- `ark_referencias_catalogo`: fabricantes, IVA, tipos, estados, proveedores, familia/subfamilia por ID, recordatorios, consultas/pruebas y tres clases de series. Herramienta de lectura actualmente registrada solo dentro del grupo autorizado de catálogo. Objetivo 57 herramientas en configuración completa.
- Permisos por empresa, consentimiento de escritura, vista previa, centro, huella y relectura. Lotes secuenciales no atómicos. No reintentar resultados inciertos. No eliminar físicamente artículos ni alterar histórico de compras.

## Límites
- Pruebas simuladas no equivalen a validación real de campos nuevos. Solo tarifas, último coste y alta simple fueron verificados en producción en 0.3.1.
- Servicio con stock o receta, fecha de baja y transiciones reales pendientes de comprobar. Alta restringida a producto/servicio y estado activo. No presupone caducidad normativa automática de recetas. Las observaciones de artículo son editables, pero no se deben guardar secretos en ellas. No es una auditoría global de privacidad.
- Las referencias clínicas y fiscales se consultan en cada empresa; no se codifican IDs específicos. Verificar que la vista previa conserva valores no solicitados y que las bases y márgenes son correctos tras guardado. No mezclar cambios de estado con otros cambios.

## Aceptación y despliegue
1. Revisar CI del commit final y cambios de esquema MCP antes de fusionar PR. No activar las nuevas operaciones para terceros sin piloto.
2. Copia de seguridad de configuración, SQLite OAuth y etiqueta de imagen; comprobar rollback. SQLite no respalda datos de ARK.
3. Desplegar desde script VPS con permisos persistentes y verificar healthz 0.4.0 y herramienta de referencias. Refrescar herramientas del complemento web; comprobar esquema importable y permisos. Si falla, rollback a imagen anterior.
4. Piloto en artículo de prueba autorizado: referencias comerciales, IVA, campos farmacológicos y clínicos, series, recordatorios, preservación de PVP, estado y reactivación; verificar por lectura independiente. No emitir receta ni facturar artículo de prueba. Retirar manualmente artículo al finalizar. Validar también edición masiva y alta de servicio con datos autorizados.
5. Tras aceptación, sincronizar repositorios locales y skills web, registrar versión publicada y completar manual PDF y guía rápida. No afirmar despliegue ni publicación hasta verificarlos.
