# ARK Work 0.5.0 — eliminación experimental

- Endpoint observado el 12/12/2026: DELETE /articulos/{id}, 204 sin contenido, seguido de GET 404 para artículo de prueba. No prueba ausencia de dependencias de otros artículos.
- `ark_eliminar_articulo`: individual, restringido a fichas ficticias nuevas con marca de prueba, versión inicial, sin stock, compras observadas, receta, relaciones clínicas, coste o PVP. No modificar una ficha real para hacerla elegible.
- Requiere consentimiento OAuth de escritura, permisos generales y de catálogo, y además `WORK_ENABLE_ARTICLE_DELETE=true` y lista exacta `WORK_ARTICLE_DELETE_ALLOWED_TENANTS`. Por defecto deshabilitada. El centro identifica sesión; catálogo compartido por empresa.
- Vista previa sin escritura; mostrar ID, centro y advertencia de historial. El operador debe revisar dependencias históricas en ARK y confirmarlo expresamente. Repetir con `confirmar=true`, centro, huella exacta y `historialRevisadoSinDependencias=true`. No inventar esa confirmación.
- Stock y compras deben devolver arrays explícitamente vacíos; si el DTO real tiene otra forma, bloquear hasta validar. No se acredita historial completo mediante estas consultas. Desactivar artículos reales en lugar de eliminarlos.
- No reintentar DELETE automáticamente, ni ante 401. Verificar GET posterior: 404 tras respuesta exitosa; cualquier otro resultado exige revisión manual. Existe ventana de concurrencia entre consulta y DELETE, no se ha observado soporte de escritura condicional en ARK.
- Pruebas automatizadas con datos simulados; falta piloto autorizado de la herramienta en producción. No habilitar para uso general. 57 herramientas habituales con catálogo, 58 si se habilita eliminación para la empresa autorizada.
