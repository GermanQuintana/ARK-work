# ARK Work — compatibilidad y mantenimiento de la API

Registro técnico de cambios en el cliente de integración (sin comunicaciones privadas ni datos de clínicas).

## 0.2.2 — 10 de diciembre de 2026

- Diferencia los errores HTTP 400, 401, 403, 404, 409 y 429 con indicaciones para resolverlos. No muestra el cuerpo de error de ARK.
- En la autenticación, conserva la cabecera Retry-After válida y distingue una falta de permisos de credenciales incorrectas. No reintenta automáticamente un inicio de sesión con resultado de red ambiguo.
- Las notificaciones por email se limitan a 50 filas por solicitud. Las tandas se revisan y confirman por separado; no hay división ni reenvío automático. El envío se trata como escritura y no se reintenta ante una desconexión. La respuesta distingue solicitudes aceptadas de entregas efectivamente realizadas.
- Las altas de pedidos rechazan identificadores/versiones ya asignados.
- Actualiza dos dependencias transitivas tras auditoría (cross-spawn y Hono).
- Mantiene las restricciones de consentimiento, centro y terminal, y las confirmaciones de escritura. Ante un conflicto, consultar el estado actualizado y solicitar una nueva confirmación; ante un resultado desconocido, comprobar si se guardó antes de repetir.

### Validación y despliegue

Las pruebas de regresión usan una API ARK simulada; no certifican el contrato de producción. Antes de desplegar, ejecutar `npm ci`, `npm test` y la auditoría de dependencias; observar las respuestas de salud antes y después y seguir el runbook del alojamiento. No alterar los datos persistentes ni la clave de cifrado. Los cambios de contratos de escritura que no estén documentados requieren confirmación del proveedor y pruebas en un entorno autorizado no productivo.

## Protocolo para futuras revisiones

1. Registrar fecha, fuente, versión de ARK, contratos afectados, alcance de las herramientas y prioridad.
2. Contrastar con el código que consume la API; separar comportamiento confirmado de hipótesis.
3. Aplicar correcciones acotadas con pruebas de regresión y mantener una nota de versión.
4. Si el contrato es incierto, solicitar un esquema o ejemplos sintéticos al proveedor; no experimentar con operaciones reales.
5. Tras validar, desplegar de forma reversible preservando configuración y datos; verificar versión y autenticación/lecturas. Registrar el commit, pruebas, despliegue y pendientes.
6. Si se introduce una API de integración oficial, evaluar sus contratos y autenticación antes de migrar; no cambiar rutas a ciegas.
