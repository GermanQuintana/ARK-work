import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ArkClient, ArkError, arkErrorMessage } from './arkClient.js';
import { calcularTarifas } from './catalogo.js';

const centimos = z.number().int().min(0).max(1000000000);
const bp = z.number().int().min(0).max(10000);
const paso = z.number().int().min(1).max(100);
const politica = z.discriminatedUnion('modo', [
  z.object({ modo: z.literal('no_modificar') }).strict(),
  z.object({ modo: z.literal('margen'), margenBp: z.number().int().min(-100000).max(9999), pasoBiCentimos: paso }).strict(),
  z.object({ modo: z.literal('pvp_final'), pvpCentimos: centimos }).strict(),
  z.object({ modo: z.literal('coste_neto'), pasoBiCentimos: paso }).strict(),
  z.object({ modo: z.literal('coste_bruto'), pasoBiCentimos: paso }).strict(),
  z.object({ modo: z.literal('margen_final'), margenBp: z.number().int().min(-100000).max(9999), pasoFinalCentimos: paso }).strict(),
  z.object({ modo: z.literal('variacion_porcentaje'), pvpAnteriorCentimos: centimos, variacionBp: z.number().int().min(-10000).max(100000), pasoFinalCentimos: paso }).strict(),
  z.object({ modo: z.literal('variacion_importe'), pvpAnteriorCentimos: centimos, incrementoCentimos: z.number().int().min(-1000000000).max(1000000000), pasoFinalCentimos: paso }).strict(),
]);
const fila = z.object({
  referencia: z.string().trim().min(1).max(100),
  costeCompraCentimos: centimos,
  portesCompraCentimos: centimos,
  unidadesVentaPorCompra: z.number().int().min(1).max(1000000),
  descuentosBp: z.array(bp).max(5),
  baseMargen: z.enum(['bruto','neto']),
  ivaVentaBp: bp,
  tarifas: z.tuple([politica, politica, politica]),
}).strict();
// The Apps SDK import validator does not accept the previous exported tuple/union
// schema. Keep the strict discriminated union and tuple for internal validation,
// but expose a homogeneous array of simple objects on the MCP wire.
const politicaMcp = z.object({
  modo: z.enum(['no_modificar','margen','pvp_final','coste_neto','coste_bruto','margen_final','variacion_porcentaje','variacion_importe']),
  margenBp: z.number().int().optional(),
  pasoBiCentimos: z.number().int().optional(),
  pvpCentimos: z.number().int().optional(),
  pasoFinalCentimos: z.number().int().optional(),
  pvpAnteriorCentimos: z.number().int().optional(),
  variacionBp: z.number().int().optional(),
  incrementoCentimos: z.number().int().optional(),
}).strict();
const filaMcp = fila.extend({ tarifas: z.array(politicaMcp).length(3) });
const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });


// Proyección explícita: nunca devolver objetos anidados completos (el proveedor
// puede contener credenciales, contactos, datos bancarios o notas privadas).
type Obj = Record<string, unknown>;
function objeto(v: unknown): Obj | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null;
}
function campos(v: unknown, keys: readonly string[]): Obj | null {
  const o = objeto(v);
  if (!o) return null;
  const r: Obj = {};
  for (const key of keys) {
    const x = o[key];
    if (x === null || typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) r[key] = x;
  }
  return r;
}
export function proyectarArticulo(v: unknown): Obj {
  const o = objeto(v);
  if (!o || !Number.isSafeInteger(o.id) || Number(o.id) <= 0) throw new Error('Respuesta de artículo no reconocida.');
  const familia = objeto(o.familia);
  return {
    ...campos(o, ['id','version','codigo','codigoProveedor','codigoEAN','descripcion','descripcionExterna','fechaAlta','fechaBaja','fechaUltimaModificacion','especial','controlStock','stockMin','unidadesVenta','trazabilidad','facturacionInmediata','bloqueoPVP','precioMedioCompra','ultimoPrecioCompra','actualizacionAutomaticaTarifa','receta','principioActivo','tipoDispensacion','tipoPrescripcion','codigoNacional','tratamientoAntibiotico','tipoTratamiento','viaAdministracion','caducidadDias','posologia','indicacionClinica','advertenciasUso']),
    familia: campos(o.familia,['id','nombre','version']),
    seccion: campos(familia?.seccion,['id','nombre','version']),
    subFamilia: campos(o.subFamilia,['id','nombre','version']),
    proveedor: campos(o.proveedor,['id','nombre','nombreCompleto','version']),
    fabricante: campos(o.fabricante,['id','nombre','version']),
    estado: campos(o.estado,['id','estado']),
    tipo: campos(o.tipo,['id','nombre']),
    tipoGravamenCompra: campos(o.tipoGravamenCompra,['id','tipo','tasaGravamen','recargoEquivalencia']),
    tipoGravamenVenta: campos(o.tipoGravamenVenta,['id','tipo','tasaGravamen','recargoEquivalencia']),
    tipoConsulta: campos(o.tipoConsulta,['id','nombre','version']),
    tipoPrueba: campos(o.tipoPrueba,['id','nombre','version']),
    recordatorios: Array.isArray(o.recordatorios)?o.recordatorios.map(v=>campos(v,['id','nombre','version'])).filter(v=>v!==null):null,
    serieFacturacionOrdinaria: campos(o.serieFacturacionOrdinaria,['id','nombre']),
    serieFacturacionRecapitulativa: campos(o.serieFacturacionRecapitulativa,['id','nombre']),
    serieFacturacionSimplificada: campos(o.serieFacturacionSimplificada,['id','nombre']),
    tarifa: campos(o.tarifa,['id','version','pvp1','pvp2','pvp3','pvpBI1','pvpBI2','pvpBI3','margen1','margen2','margen3']),
  };
}

export function registerCatalogoTools(server: McpServer, client: ArkClient) {
  server.registerTool('ark_ficha_articulo', {
    title: 'Ficha de catálogo por ID',
    description: 'Consulta por ID interno, no código comercial. Devuelve campos de catálogo, coste, IVA, unidades, stock, prescripción y tres tarifas con sus versiones. Incluye posología, indicación, advertencias y referencias clínicas y de facturación por ID/nombre. Omite observaciones libres, contactos y otros datos anidados innecesarios. No modifica nada; un precio medio o último de compra no acredita por sí solo el coste efectivo ni el margen histórico.',
    inputSchema: { idArticulo: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) },
  }, async ({ idArticulo }) => {
    try {
      const articulo = proyectarArticulo(await client.get('/articulos/' + idArticulo));
      if (articulo.id !== idArticulo) throw new Error('ID de respuesta no coincide.');
      return ok(articulo);
    } catch (e) {
      return { ...ok({ error: e instanceof ArkError ? arkErrorMessage(e) : 'Ficha no disponible o identidad no verificada.' }), isError: true };
    }
  });


  server.registerTool('ark_compras_proveedor_articulo', {
    title: 'Precios de compra registrados por artículo y proveedor',
    description: 'Consulta por ID interno los registros que ARK devuelve de compras de un artículo: proveedor, precio, descuento como fracción y fecha. No presupone que el precio sea bruto o neto ni que el listado sea el histórico completo. No aplica descuentos, no actualiza precios y no crea compras. Contrastar la semántica con una línea de compra antes de calcular márgenes.',
    inputSchema: { idArticulo: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) },
  }, async ({ idArticulo }) => {
    try {
      const respuesta = await client.get('/articulos/findComprasProveedorArticulo', { idArticulo });
      if (!Array.isArray(respuesta)) throw new Error('Respuesta no reconocida.');
      const registros = respuesta.map(v => {
        const r = campos(v,['nombreProveedor','precio','porcentajeDescuento','fecha']);
        if (!r || typeof r.nombreProveedor !== 'string' || typeof r.precio !== 'number' ||
            (r.porcentajeDescuento !== null && typeof r.porcentajeDescuento !== 'number') ||
            (r.fecha !== null && typeof r.fecha !== 'string'))
          throw new Error('Registro no reconocido.');
        return r;
      });
      return ok({ idArticulo, registros, total: registros.length,
        nota: 'Precio y descuento originales sin transformar; base bruto/neto y cobertura histórica no verificadas.' });
    } catch (e) {
      return { ...ok({ error: e instanceof ArkError ? arkErrorMessage(e) : 'Respuesta de compras por proveedor no disponible o no reconocida.' }), isError: true };
    }
  });

  server.registerTool('ark_fichas_articulos_por_ean', {
    title: 'Consultar artículos por varios EAN',
    description: 'Consulta hasta 20 EAN usando el endpoint ya disponible de búsqueda exacta por código de barras. Preserva ceros iniciales. Devuelve campos de catálogo seleccionados por cada EAN y distingue errores de respuestas vacías; omite notas libres y datos privados de proveedor. No garantiza una ficha completa ni exhaustividad del catálogo.',
    inputSchema: { codigosEAN: z.array(z.string().trim().min(1).max(64)).min(1).max(20) },
  }, async ({ codigosEAN }) => {
    if (new Set(codigosEAN).size !== codigosEAN.length)
      return { ...ok({ error: 'Hay códigos repetidos; elimina duplicados antes de consultar.' }), isError: true };
    const filas: unknown[] = [];
    // Secuencial: evita múltiples logins del cliente y respeta el backend sin keep-alive.
    for (const codigoEAN of codigosEAN) {
      try {
        const articulo = await client.get('/articulos/findArticuloByCodigoEAN', { codigoEAN });
        const sinDatos = articulo == null || articulo === '' || (Array.isArray(articulo) && articulo.length === 0);
        filas.push({ codigoEAN, estado: sinDatos ? 'sin_datos' : 'respuesta_recibida', articulo: sinDatos ? null : proyectarArticulo(articulo) });
      } catch (e) {
        filas.push({ codigoEAN, estado: 'error', error: e instanceof ArkError ? arkErrorMessage(e) : 'Error interno de consulta.' });
        if (e instanceof ArkError && [401,403,429].includes(e.status)) {
          const pendientes = codigosEAN.slice(filas.length);
          for (const pendiente of pendientes) filas.push({ codigoEAN: pendiente, estado: 'no_consultado' });
          break;
        }
      }
    }
    return ok({ consultados: filas, nota: 'Una respuesta vacía o un error no autorizan un alta automática. Verificar identidad, presentación y posibles inactivos.' });
  });

  server.registerTool('ark_preparar_tarifas', {
    title: 'Calcular propuesta de tarifas de catálogo',
    description: 'Calcula hasta 100 filas sin escribir ni consultar ARK. Importes enteros en céntimos, porcentajes en puntos básicos (21% = 2100), coste bruto o neto explícito, descuentos sucesivos y portes imputados por unidad de compra. tarifas: array de exactamente tres objetos en orden 1/2/3. Cada objeto contiene modo y solo sus campos pertinentes: no_modificar sin extras; margen requiere margenBp y pasoBiCentimos; pvp_final requiere pvpCentimos; coste_neto/bruto requiere pasoBiCentimos; margen_final requiere margenBp y pasoFinalCentimos; variacion_porcentaje requiere pvpAnteriorCentimos, variacionBp y pasoFinalCentimos; variacion_importe requiere pvpAnteriorCentimos, incrementoCentimos y pasoFinalCentimos. Tres tarifas independientes: no modificar, margen sobre venta (indicar margen histórico si fiable) con redondeo de BI o PVP final, PVP final explícito, coste bruto o neto para personal, variación porcentual o fija sobre PVP final anterior. Coste bruto incluye portes imputados y no aplica descuentos; indicar cero portes si no corresponden. Distingue objetivo final del representable con BI de dos decimales y señala incidencias. No adivina IVA, unidades, descuentos, histórico ni campo de ARK; suministrarlos verificados.',
    inputSchema: { filas: z.array(filaMcp).min(1).max(100) },
  }, async ({ filas }) => {
    if (new Set(filas.map(f => f.referencia)).size !== filas.length)
      return { ...ok({ error: 'Referencias duplicadas: usa un identificador inequívoco por fila.' }), isError: true };
    const resultados = filas.map(({ referencia, ...datos }) => {
      try { const validada = fila.parse({ referencia, ...datos }); return { referencia, ...calcularTarifas(validada) }; }
      catch (e) { return { referencia, error: e instanceof Error ? e.message : 'Error de cálculo', guardado: false }; }
    });
    return ok({ propuesta: true, guardado: false, resultados });
  });
}
