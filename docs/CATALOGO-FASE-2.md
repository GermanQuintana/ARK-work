# Gestión integral del catálogo — fase 2

Estado: desarrollo, no desplegar hasta CI y validación de API. Mantener fase 1 operativa.

Contrato observado en src/catalogoWrite.ts: GET/PUT /articulos/{id}, POST /articulos; referencias verificables mediante /familias/{id}, /subFamilias/{id}, /proveedores/findAllProveedorDTO, /estadosArticulo, /tiposArticulo, /tiposGravamen, /fabricantes. El cuerpo existente ya contiene posologia, indicacionClinica, advertenciasUso, observaciones, tipoConsulta, tipoPrueba, recordatorios y tres series de facturación, inicialmente nulos/vacíos. No presupone formato de valores no nulos ni endpoints de referencias clínicas.

Objetivo: ampliar alta y edición, incluidas tandas, con campos comerciales, fiscales, farmacológicos, almacén y relaciones clínicas. Validar referencias por ID y relación familia/subfamilia. Distinguir omisión de null explícito. Preservar campos no solicitados, recalcular y verificar bases/márgenes al cambiar IVA, unidades o costes. Verificar todos los campos solicitados tras guardar, no solo precios. Mantener huella, centro, permisos por tenant, control de versión y parada ante incertidumbre. No modificar precio medio ni existencias/históricos. No aplicar caducidad de receta por defecto sin validar significado y normativa. No inventar endpoints para series o acción clínica.

Pruebas: preservar comportamiento fase 1; referencias inexistentes/incompatibles; receta y antibióticos; IVA compra/venta independiente; null y omisión; cambios sin precio; concurrencia; verificación de cada campo; alta y edición reales autorizadas; lotes no atómicos. Separar nuevas capacidades experimentales de las ya validadas. Sincronizar complementos y documentar despliegue y rollback después de validar.
