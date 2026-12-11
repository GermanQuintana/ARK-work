import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ArkClient, ArkError, arkErrorMessage } from './arkClient.js';

export const CATALOGO_WRITE_TOOLS = ['ark_referencias_catalogo','ark_actualizar_articulo','ark_actualizar_tarifas','ark_actualizar_articulos_masivo','ark_crear_articulo'];
type Obj = Record<string, unknown>;
const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const centimos = z.number().int().min(0).max(1000000000);
const cambios = z.object({
  permitirFichaIncompleta:z.boolean().optional(),
  idEstado:id.optional(),
  idsRecordatorios:z.array(id).max(100).refine(v=>new Set(v).size===v.length,'Recordatorios duplicados').optional(),

  idTipoConsulta:id.nullable().optional(), idTipoPrueba:id.nullable().optional(),
  idSerieOrdinaria:id.nullable().optional(), idSerieRecapitulativa:id.nullable().optional(), idSerieSimplificada:id.nullable().optional(),

  idFamilia:id.optional(), idSubFamilia:id.nullable().optional(), idTipo:id.optional(),
  codigoEAN:z.string().regex(/^\d{8,13}$/).nullable().optional(),
  controlStock:z.boolean().optional(), trazabilidad:z.boolean().optional(),
  stockMin:z.number().int().min(0).max(1000000).optional(), unidadesVenta:z.number().int().min(1).max(1000000).optional(),
  receta:z.boolean().optional(), principioActivo:z.string().trim().min(1).max(2048).nullable().optional(),
  tipoDispensacion:z.enum(['DISPENSACION','NO_DISPENSACION','BOTIQUIN']).nullable().optional(),
  tipoPrescripcion:z.enum(['ORDINARIA','EXCEPCIONAL']).nullable().optional(),
  codigoNacional:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  tratamientoAntibiotico:z.boolean().optional(),
  tipoTratamiento:z.enum(['PROFILACTICO','METAFILACTICO','TERAPEUTICO']).nullable().optional(),
  viaAdministracion:z.enum(['INTRACARDIACA','INTRAMUSCULAR','INTRANASAL','INTRAVENOSA','OFTALMICA','ORAL','OTICA','RECTAL','SUBCUTANEA','TOPICA','OTRAS']).nullable().optional(),
  caducidadDias:z.number().int().min(0).max(1000000).optional(),
  posologia:z.string().max(4000).nullable().optional(), indicacionClinica:z.string().max(4000).nullable().optional(),
  advertenciasUso:z.string().max(4000).nullable().optional(),
  facturacionInmediata:z.boolean().optional(), bloqueoPVP:z.boolean().optional(), actualizacionAutomaticaTarifa:z.boolean().optional(),

  idProveedor:id.nullable().optional(), idFabricante:id.nullable().optional(),
  idIvaCompra:id.optional(), idIvaVenta:id.optional(),
  codigoProveedor:z.string().trim().min(1).max(20).nullable().optional(),
  observaciones:z.string().max(4000).nullable().optional(),
  descripcion: z.string().trim().min(1).max(128).optional(),
  descripcionExterna: z.string().trim().min(1).max(128).optional(),
  ultimoPrecioCompraCentimos: centimos.optional(),
  pvp1Centimos: centimos.optional(), pvp2Centimos: centimos.optional(), pvp3Centimos: centimos.optional(),
}).strict().refine(v=>Object.keys(v).length>0,'Indica al menos un campo.');
const soloTarifas = z.object({
  ultimoPrecioCompraCentimos: centimos.optional(),
  pvp1Centimos: centimos.optional(), pvp2Centimos: centimos.optional(), pvp3Centimos: centimos.optional(),
}).strict().refine(v=>Object.keys(v).length>0,'Indica al menos un precio.');
type Cambios = z.infer<typeof cambios>;
type Fila = { idArticulo: number; cambios: Cambios };
type Contexto = { idTerminal: number; confirmar: boolean; centroEsperado?: string; huellaEsperada?: string };
const contexto = { idTerminal:id, confirmar:z.boolean().default(false), centroEsperado:z.string().optional(), huellaEsperada:z.string().regex(/^[a-f0-9]{64}$/).optional() };
const ok = (data:unknown) => ({content:[{type:'text' as const,text:JSON.stringify(data)}]});
const fail = (mensaje:string) => ({...ok({error:mensaje,guardado:false}),isError:true});
class ErrorFichaIncompleta extends Error {}
const errorSeguro = (e:unknown) => e instanceof ErrorFichaIncompleta ? e.message : e instanceof ArkError ? arkErrorMessage(e) : 'Operación de catálogo no verificable. Revisar la ficha y el contrato.';
function objeto(v:unknown): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Objeto no válido');
  return v as Obj;
}
function num(v:unknown):number {
  if(typeof v!=='number'||!Number.isFinite(v)) throw new Error('Número no válido');
  return v;
}
function idValido(v:unknown):number {
  const n=num(v);if(!Number.isSafeInteger(n)||n<=0)throw new Error('ID no válido');return n;
}
function versionValida(v:unknown):number {
  const n=num(v);if(!Number.isSafeInteger(n)||n<0)throw new Error('Versión no válida');return n;
}
function ref(v:unknown):Obj|null {
  return v===null ? null : {id:idValido(objeto(v).id)};
}
function stable(v:unknown):string {
  if(Array.isArray(v))return '['+v.map(stable).join(',')+']';
  if(v!==null&&typeof v==='object'){
    const o=v as Obj;return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+stable(o[k])).join(',')+'}';
  }
  return JSON.stringify(v)??'null';
}
function hash(v:unknown):string {return createHash('sha256').update(stable(v)).digest('hex');}
function precios(o:Obj) {
  const t=objeto(o.tarifa);
  return {descripcion:o.descripcion,descripcionExterna:o.descripcionExterna,
    ultimoPrecioCompra:num(o.ultimoPrecioCompra),unidadesVenta:num(o.unidadesVenta),
    ivaVenta:num(objeto(o.tipoGravamenVenta).tasaGravamen),
    pvp1:num(t.pvp1),pvp2:num(t.pvp2),pvp3:num(t.pvp3)};
}
const camposFicha=['codigoEAN','controlStock','trazabilidad','stockMin','receta','principioActivo','tipoDispensacion','tipoPrescripcion','codigoNacional','tratamientoAntibiotico','tipoTratamiento','viaAdministracion','caducidadDias','posologia','indicacionClinica','advertenciasUso','facturacionInmediata','bloqueoPVP','actualizacionAutomaticaTarifa'] as const;
function faltantesReceta(o:Obj):string[]{
  if(o.receta!==true)return [];
  const faltantes=['principioActivo','tipoDispensacion','tipoPrescripcion'].filter(k=>!o[k]);
  if(o.tratamientoAntibiotico)for(const k of ['tipoTratamiento','viaAdministracion','codigoNacional'])if(!o[k])faltantes.push(k);
  return faltantes;
}
function validarReceta(o:Obj,permitirFichaIncompleta=false){
  const faltantes=faltantesReceta(o);
  if(faltantes.length&&!permitirFichaIncompleta)throw new ErrorFichaIncompleta('Ficha farmacológica incompleta: '+faltantes.join(', ')+'. Completar con datos verificados o autorizar expresamente permitirFichaIncompleta.');
  // Guardar una ficha no equivale a emitir una receta. Se permiten datos pendientes.
  if(o.receta===false&&(o.principioActivo||o.tipoDispensacion||o.tipoPrescripcion||o.codigoNacional||o.tratamientoAntibiotico||o.tipoTratamiento||o.viaAdministracion||o.posologia||o.indicacionClinica||o.advertenciasUso))throw new Error('Datos de receta incompatibles');
  if(o.tratamientoAntibiotico&&!o.receta)throw new Error('Antibiótico requiere configuración de receta');
  if(!o.tratamientoAntibiotico&&o.tipoTratamiento)throw new Error('Tipo de tratamiento sin antibiótico');
}
const relacionesClinicas=[
 ['idTipoConsulta','tipoConsulta','/tiposConsultas',null],
 ['idTipoPrueba','tipoPrueba','/tiposPruebas',null],
 ['idSerieOrdinaria','serieFacturacionOrdinaria','/seriesFacturacion/findAllSerieFacturacionDTOActivaNoRectificativaSinCentroByTipoTransaccion','Factura'],
 ['idSerieRecapitulativa','serieFacturacionRecapitulativa','/seriesFacturacion/findAllSerieFacturacionDTOActivaNoRectificativaSinCentroByTipoTransaccion','Factura Albaranes'],
 ['idSerieSimplificada','serieFacturacionSimplificada','/seriesFacturacion/findAllSerieFacturacionDTOActivaNoRectificativaSinCentroByTipoTransaccion','Factura Simplificada']
] as const;
async function resolverRelaciones(client:ArkClient,c:Partial<Cambios>):Promise<Obj>{
  const refs:Obj={};
  for(const [input,key,path,transaccion] of relacionesClinicas){
    const value=c[input];
    if(value===undefined||value===null)continue;
    const raw=transaccion?await client.get(path,{nombreTipoTransaccion:transaccion}):await client.get(path);
    refs[key]=elegir(raw,value);
  }
  if(c.idsRecordatorios!==undefined){
    const lista=c.idsRecordatorios.length?await client.get('/recordatorios/findAllRecordatorioDTO'):[];
    refs.recordatorios=c.idsRecordatorios.map(n=>elegir(lista,n));
  }
  return refs;
}
function aplicarRelaciones(body:Obj,c:Partial<Cambios>,refs:Obj){
  if(c.idsRecordatorios!==undefined){
    if(!Array.isArray(refs.recordatorios)||refs.recordatorios.length!==c.idsRecordatorios.length)throw new Error('Recordatorios no verificados');
    body.recordatorios=c.idsRecordatorios.map(n=>({id:idValido(elegir(refs.recordatorios,n).id)}));
  }
  for(const [input,key,,transaccion] of relacionesClinicas){
    const value=c[input];
    if(value===undefined)continue;
    if(value===null){body[key]=null;continue;}
    const r=objeto(refs[key]);
    if(r.id!==value)throw new Error('Referencia clínica o serie no verificada');
    body[key]=transaccion?{id:value}:r;
  }
}
function camposVerificables(o:Obj){
  return {...precios(o),idEstado:objeto(o.estado).id,recordatorios:Array.isArray(o.recordatorios)?o.recordatorios.map(v=>idValido(objeto(v).id)).sort((a,b)=>a-b):null,...Object.fromEntries(relacionesClinicas.map(([,k])=>[k,o[k]==null?null:objeto(o[k]).id])),...Object.fromEntries(camposFicha.map(k=>[k,k==='actualizacionAutomaticaTarifa'?(o[k]??false):(o[k]??null)])),familia:o.familia==null?null:objeto(o.familia).id,subFamilia:o.subFamilia==null?null:objeto(o.subFamilia).id,tipo:o.tipo==null?null:objeto(o.tipo).id,proveedor:o.proveedor==null?null:objeto(o.proveedor).id,
    fabricante:o.fabricante==null?null:objeto(o.fabricante).id,
    ivaCompra:o.tipoGravamenCompra==null?null:objeto(o.tipoGravamenCompra).id,
    ivaVentaId:o.tipoGravamenVenta==null?null:objeto(o.tipoGravamenVenta).id,
    codigoProveedor:o.codigoProveedor??null,observaciones:o.observaciones??null};
}
function vista(o:Obj) {
  const t=objeto(o.tarifa);
  return {...camposVerificables(o),version:versionValida(o.version),versionTarifa:versionValida(t.version),
    bloqueoPVP:o.bloqueoPVP,actualizacionAutomaticaTarifa:o.actualizacionAutomaticaTarifa,
    pvpBI1:t.pvpBI1,pvpBI2:t.pvpBI2,pvpBI3:t.pvpBI3,margen1:t.margen1,margen2:t.margen2,margen3:t.margen3};
}
export function prepararEdicion(raw:unknown,fila:Fila, referencias:Obj={}) {
  const o=objeto(raw);
  if(idValido(o.id)!==fila.idArticulo)throw new Error('Identidad no coincide');
  const antes=vista(o);
  if(objeto(o.estado).estado!=='Activo'&&!(fila.cambios.idEstado!==undefined&&Object.keys(fila.cambios).length===1))throw new Error('Artículo no activo: solo se admite cambio explícito de estado');
  if(antes.unidadesVenta<1||antes.ivaVenta<0||antes.ivaVenta>1||antes.ultimoPrecioCompra<0)throw new Error('Coste, IVA o unidades no válidos');
  const cambio=cambios.parse(fila.cambios);
  if(cambio.idEstado!==undefined&&Object.keys(cambio).length!==1)throw new Error('Cambiar estado en una operación independiente');
  const tocaPrecio=['ultimoPrecioCompraCentimos','pvp1Centimos','pvp2Centimos','pvp3Centimos','idIvaVenta','unidadesVenta'].some(k=>k in cambio);
  if(tocaPrecio&&o.bloqueoPVP!==false)throw new Error('PVP bloqueado o estado de bloqueo desconocido');
  // El cliente oficial edita el objeto obtenido por GET, reduce las relaciones
  // indicadas a referencias por id y modifica solo tarifa.pvp1/2/3.
  const body:Obj=structuredClone(o);
  for(const key of ['familia','subFamilia','proveedor','serieFacturacionOrdinaria','serieFacturacionSimplificada','serieFacturacionRecapitulativa'])
    body[key]=ref(o[key]);
  if(body.familia===null)throw new Error('Familia no válida');
  if(!Array.isArray(o.recordatorios))throw new Error('Recordatorios no reconocidos');
  body.recordatorios=o.recordatorios.map(ref);
  const tarifa=objeto(body.tarifa);
  if(idValido(tarifa.id)!==fila.idArticulo)throw new Error('Identidad tarifa no verificada');
  if(cambio.descripcion!==undefined)body.descripcion=cambio.descripcion;
  if(cambio.descripcionExterna!==undefined)body.descripcionExterna=cambio.descripcionExterna;
  if(cambio.ultimoPrecioCompraCentimos!==undefined)body.ultimoPrecioCompra=cambio.ultimoPrecioCompraCentimos/100;
  for(const n of [1,2,3] as const){
    const v=cambio[`pvp${n}Centimos`];
    if(v!==undefined)tarifa[`pvp${n}`]=v/100;
  }
  for(const [input,key] of [['idEstado','estado'],['idFamilia','familia'],['idSubFamilia','subFamilia'],['idTipo','tipo'],['idProveedor','proveedor'],['idFabricante','fabricante'],['idIvaCompra','tipoGravamenCompra'],['idIvaVenta','tipoGravamenVenta']] as const){
    const value=cambio[input];
    if(value===undefined)continue;
    if(value===null){body[key]=null;continue;}
    const r=objeto(referencias[key]);
    if(r.id!==value)throw new Error('Referencia no verificada');
    body[key]=['proveedor','familia','subFamilia'].includes(key)?{id:value}:r;
  }
  for(const key of ['codigoProveedor','observaciones'] as const)if(cambio[key]!==undefined)body[key]=cambio[key];
  if(('codigoProveedor' in cambio||'idProveedor' in cambio)&&body.codigoProveedor!=null&&body.proveedor==null)throw new Error('Código proveedor sin proveedor');
  for(const key of camposFicha)if(cambio[key]!==undefined)body[key]=cambio[key];
  if(cambio.unidadesVenta!==undefined)body.unidadesVenta=cambio.unidadesVenta;
  if(['controlStock','trazabilidad','stockMin','unidadesVenta','idTipo','receta'].some(k=>k in cambio)){
    if(body.controlStock===false&&(body.trazabilidad||body.stockMin!==0||body.unidadesVenta!==1))throw new Error('Sin control de stock: trazabilidad falsa, mínimo cero y unidades uno');
    if(objeto(body.tipo).nombre==='Servicio'&&(body.controlStock||body.receta))throw new Error('Servicio con stock o receta no admitido');
  }
  if(['receta','principioActivo','tipoDispensacion','tipoPrescripcion','codigoNacional','tratamientoAntibiotico','tipoTratamiento','viaAdministracion','caducidadDias','posologia','indicacionClinica','advertenciasUso'].some(k=>k in cambio))validarReceta(body,cambio.permitirFichaIncompleta===true);
  aplicarRelaciones(body,cambio,referencias);
  const propuesto=precios(body);
  if (propuesto.ultimoPrecioCompra<0 || [propuesto.pvp1,propuesto.pvp2,propuesto.pvp3].some(v=>v<0)) throw new Error('Precios negativos.');
  const sinCambios=stable(camposVerificables(o))===stable(camposVerificables(body));
  return {body,antes,propuesto:{...propuesto,...camposVerificables(body)},sinCambios};
}

const altaSchema = z.object({
  permitirFichaIncompleta:z.boolean().optional(),
  idsRecordatorios:z.array(id).max(100).refine(v=>new Set(v).size===v.length,'Recordatorios duplicados').optional(),

  idTipoConsulta:id.nullable().optional(), idTipoPrueba:id.nullable().optional(),
  idSerieOrdinaria:id.nullable().optional(), idSerieRecapitulativa:id.nullable().optional(), idSerieSimplificada:id.nullable().optional(),

  posologia:z.string().max(4000).nullable().optional(), indicacionClinica:z.string().max(4000).nullable().optional(), advertenciasUso:z.string().max(4000).nullable().optional(), observaciones:z.string().max(4000).nullable().optional(),
  descripcion:z.string().trim().min(1).max(128),
  descripcionExterna:z.string().trim().min(1).max(128),
  codigoEAN:z.string().regex(/^\d{8,13}$/).nullable(),
  codigoProveedor:z.string().trim().min(1).max(20).nullable(),
  idFamilia:id,idSubFamilia:id.nullable(),idProveedor:id.nullable(),idFabricante:id.nullable(),
  idEstado:id,idTipo:id,idIvaCompra:id,idIvaVenta:id,
  controlStock:z.boolean(),trazabilidad:z.boolean(),stockMin:z.number().int().min(0).max(1000000),
  unidadesVenta:z.number().int().min(1).max(1000000),
  ultimoPrecioCompraCentimos:centimos,pvp1Centimos:centimos,pvp2Centimos:centimos,pvp3Centimos:centimos,
  facturacionInmediata:z.boolean(),bloqueoPVP:z.boolean(),actualizacionAutomaticaTarifa:z.boolean(),
  receta:z.boolean(),principioActivo:z.string().trim().min(1).max(2048).nullable(),
  tipoDispensacion:z.enum(['DISPENSACION','NO_DISPENSACION','BOTIQUIN']).nullable(),
  tipoPrescripcion:z.enum(['ORDINARIA','EXCEPCIONAL']).nullable(),
  codigoNacional:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  tratamientoAntibiotico:z.boolean(),
  tipoTratamiento:z.enum(['PROFILACTICO','METAFILACTICO','TERAPEUTICO']).nullable(),
  viaAdministracion:z.enum(['INTRACARDIACA','INTRAMUSCULAR','INTRANASAL','INTRAVENOSA','OFTALMICA','ORAL','OTICA','RECTAL','SUBCUTANEA','TOPICA','OTRAS']).nullable(),
  caducidadDias:z.number().int().min(0).max(1000000)
}).strict().superRefine((a,ctx)=>{
  const error=(message:string)=>ctx.addIssue({code:'custom',message});
  if(!a.controlStock&&(a.trazabilidad||a.stockMin!==0||a.unidadesVenta!==1))error('Sin control de stock, trazabilidad falsa, mínimo cero y unidades uno.');
  if(a.codigoProveedor!==null&&a.idProveedor===null)error('Código proveedor sin proveedor.');
  if(a.receta&&(!a.principioActivo||!a.tipoDispensacion||!a.tipoPrescripcion))error('Completa los datos de receta.');
  if(!a.receta&&(a.principioActivo||a.tipoDispensacion||a.tipoPrescripcion||a.codigoNacional||a.tratamientoAntibiotico||a.tipoTratamiento||a.viaAdministracion))error('Datos de receta incompatibles.');
  if(a.tratamientoAntibiotico&&(!a.receta||!a.tipoTratamiento||!a.viaAdministracion||!a.codigoNacional))error('Antibiótico: requiere datos de receta, código nacional, tratamiento y vía.');
  if(!a.tratamientoAntibiotico&&a.tipoTratamiento)error('Tipo de tratamiento sin antibiótico.');
});
type Alta=z.infer<typeof altaSchema>;
function elegir(v:unknown,identificador:number):Obj {
  if(!Array.isArray(v))throw new Error('Catálogo no reconocido');
  const matches=v.filter(x=>x&&x.id===identificador);
  if(matches.length!==1)throw new Error('Referencia no encontrada o ambigua');
  return objeto(matches[0]);
}
function baseNueva(){return {id:null,uid:null,version:null};}
function referenciaNueva(n:number|null){return n===null?null:{...baseNueva(),id:n};}
export function construirAlta(a:Alta,refs:{estado:Obj;tipo:Obj;compra:Obj;venta:Obj;fabricante:Obj|null; relaciones?:Obj},fecha:string){
  a=altaSchema.parse(a);
  if(refs.estado.id!==a.idEstado||refs.estado.estado!=='Activo'||refs.tipo.id!==a.idTipo||
     refs.compra.id!==a.idIvaCompra||refs.venta.id!==a.idIvaVenta||
     (refs.fabricante?.id??null)!==a.idFabricante)throw new Error('Referencias de alta no verificadas');
  const tipo=refs.tipo.nombre;
  if(tipo!=='Producto'&&tipo!=='Servicio')throw new Error('Tipo no admitido en alta inicial.');
  if(tipo==='Servicio'&&(a.controlStock||a.receta))throw new Error('Servicio con stock o receta no admitido.');
  for(const iva of [refs.compra,refs.venta])if(num(iva.tasaGravamen)<0||num(iva.tasaGravamen)>1)throw new Error('IVA no válido.');
  validarReceta(a,a.permitirFichaIncompleta===true);
  const body={...baseNueva(),codigo:0,codigoProveedor:a.codigoProveedor,codigoEAN:a.codigoEAN,
    descripcion:a.descripcion,descripcionExterna:a.descripcionExterna,
    familia:referenciaNueva(a.idFamilia),subFamilia:referenciaNueva(a.idSubFamilia),
    tipoGravamenCompra:refs.compra,tipoGravamenVenta:refs.venta,proveedor:referenciaNueva(a.idProveedor),fabricante:refs.fabricante,
    estado:refs.estado,tipo:refs.tipo,fechaAlta:fecha,fechaBaja:null,fechaUltimaModificacion:fecha,
    especial:false,controlStock:a.controlStock,stockMin:a.stockMin,unidadesVenta:a.unidadesVenta,
    trazabilidad:a.trazabilidad,facturacionInmediata:a.facturacionInmediata,bloqueoPVP:a.bloqueoPVP,
    tarifa:{...baseNueva(),articulo:null,pvpBI1:0,pvpBI2:0,pvpBI3:0,margen1:0,margen2:0,margen3:0,
      pvp1:a.pvp1Centimos/100,pvp2:a.pvp2Centimos/100,pvp3:a.pvp3Centimos/100},
    precioMedioCompra:0,ultimoPrecioCompra:a.ultimoPrecioCompraCentimos/100,observaciones:a.observaciones??null,
    actualizacionAutomaticaTarifa:a.actualizacionAutomaticaTarifa,tipoPrueba:null,recordatorios:[],tipoConsulta:null,
    serieFacturacionOrdinaria:null,serieFacturacionSimplificada:null,serieFacturacionRecapitulativa:null,
    receta:a.receta,principioActivo:a.principioActivo,tipoDispensacion:a.tipoDispensacion,tipoPrescripcion:a.tipoPrescripcion,
    codigoNacional:a.codigoNacional,tratamientoAntibiotico:a.tratamientoAntibiotico,tipoTratamiento:a.tipoTratamiento,
    viaAdministracion:a.viaAdministracion,posologia:a.posologia??null,indicacionClinica:a.indicacionClinica??null,advertenciasUso:a.advertenciasUso??null,caducidadDias:a.caducidadDias};
  aplicarRelaciones(body,a,refs.relaciones??{});
  return body;
}
function normalizar(s:string){return s.normalize('NFKC').trim().toLocaleLowerCase('es');}

export function registerCatalogoWriteTools(server:McpServer,client:ArkClient,identidad:{tenant:string;username:string}) {
  async function preparar(f:Fila){
    const c=f.cambios, refs:Obj=await resolverRelaciones(client,c);
    const original=objeto(await client.get('/articulos/'+f.idArticulo));
    if(c.idEstado!==undefined){
      if(Object.keys(c).length!==1)throw new Error('Cambiar estado en una operación independiente');
      refs.estado=elegir(await client.get('/estadosArticulo'),c.idEstado);
    }
    if(c.idFamilia!==undefined){
      refs.familia=objeto(await client.get('/familias/'+c.idFamilia));
    }
    if(c.idFamilia!==undefined||c.idSubFamilia!==undefined){
      const familia=c.idFamilia??idValido(objeto(original.familia).id);
      const sub=c.idSubFamilia===undefined?(original.subFamilia==null?null:idValido(objeto(original.subFamilia).id)):c.idSubFamilia;
      if(sub!==null){
        const r=objeto(await client.get('/subFamilias/'+sub));
        if(r.id!==sub||objeto(r.familia).id!==familia)throw new Error('Subfamilia incompatible');
        refs.subFamilia=r;
      }
    }
    if(c.idTipo!==undefined){
      refs.tipo=elegir(await client.get('/tiposArticulo'),c.idTipo);
      if(!['Producto','Servicio'].includes(String(objeto(refs.tipo).nombre)))throw new Error('Tipo no admitido');
    }
    if(c.codigoEAN!=null&&c.codigoEAN!==original.codigoEAN){
      const exacto=await client.get('/articulos/findArticuloByCodigoEAN',{codigoEAN:c.codigoEAN});
      if(exacto!==null&&exacto!==undefined&&exacto!==''&&!(Array.isArray(exacto)&&exacto.length===0))throw new Error('EAN existente o no verificable');
    }
    if(c.idProveedor!=null)refs.proveedor=elegir(await client.get('/proveedores/findAllProveedorDTO'),c.idProveedor);
    if(c.idFabricante!=null)refs.fabricante=elegir(await client.get('/fabricantes'),c.idFabricante);
    if(c.idIvaCompra!==undefined||c.idIvaVenta!==undefined){
      const ivas=await client.get('/tiposGravamen');
      if(c.idIvaCompra!==undefined)refs.tipoGravamenCompra=elegir(ivas,c.idIvaCompra);
      if(c.idIvaVenta!==undefined)refs.tipoGravamenVenta=elegir(ivas,c.idIvaVenta);
    }
    return prepararEdicion(original,f,refs);
  }
  async function operar(filas:Fila[],a:Contexto) {
    // Solo se autorizan tandas completas con IDs únicos. Ninguna escritura hasta
    // tener la vista previa de todas las filas y su huella exacta.
    if(!filas.length||filas.length>20||new Set(filas.map(f=>f.idArticulo)).size!==filas.length)
      return fail('Tanda vacía, repetida o demasiado grande (máximo 20).');
    if(filas.length>1&&filas.some(f=>f.cambios.idEstado!==undefined))return fail('Los cambios de estado requieren operación individual.');
    const eans=filas.map(f=>f.cambios.codigoEAN).filter(v=>v!=null);
    if(new Set(eans).size!==eans.length)return fail('EAN repetido en la tanda.');
    let preparados:ReturnType<typeof prepararEdicion>[],centro:string,tienda:number;
    try {
      const terminales=await client.get('/terminales/findByTiendaActiva');
      if(!Array.isArray(terminales))return fail('No se pudieron consultar terminales.');
      const terminal=terminales.find(t=>t&&t.id===a.idTerminal);
      const t=objeto(terminal?.tienda);
      tienda=idValido(t.id);
      if(typeof t.nombre!=='string'||!t.nombre.trim())return fail('Centro no identificado.');
      centro=t.nombre;
      preparados=[];
      for(const f of filas) preparados.push(await preparar(f));
    } catch(e) {return fail(errorSeguro(e));}
    const h=hash({identidad,tienda,idTerminal:a.idTerminal,filas:filas.map((f,i)=>({id:f.idArticulo,cambio:f.cambios,antes:preparados[i].antes,body:preparados[i].body}))});
    const resumen=filas.map((f,i)=>{
      const p=preparados[i], v=p.propuesto;
      const costeUnidad=v.ultimoPrecioCompra/v.unidadesVenta;
      const tarifas=[v.pvp1,v.pvp2,v.pvp3].map((pvp,j)=>{
        const bi=Math.round((pvp/(1+v.ivaVenta)+Number.EPSILON)*100)/100;
        const margen=bi>0 ? (bi-costeUnidad)/bi : null;
        return {tarifa:j+1,pvp,biEstimada:bi,margenMatematico:margen,
          margenInterfazEstimado:margen===null ? 0 : Math.max(0,Math.round(margen*10000)/10000)};
      });
      return {idArticulo:f.idArticulo,antes:p.antes,propuesto:v,tarifasEstimadas:tarifas,sinCambios:p.sinCambios,camposFarmacologicosPendientes:faltantesReceta(p.body),advertencia:faltantesReceta(p.body).length?'Ficha incompleta: no utilizar para emitir recetas hasta completar y verificar.':undefined};
    });
    if(!a.confirmar)return ok({vistaPrevia:true,guardado:false,centro,alcance:'Catálogo compartido de la empresa; el centro identifica la sesión, no limita necesariamente la modificación a una tienda.',huellaEsperada:h,resumen,nota:'Confirmar cambios y centro. El cliente oficial envía los PVP finales y estima bases y márgenes; se releerán los valores guardados. No se modifican compras históricas ni precios de proveedor por esta vía.'});
    if(a.centroEsperado!==centro||a.huellaEsperada!==h)return fail('Centro o huella no coinciden. Volver a obtener y confirmar la vista previa.');
    const resultados:Obj[]=[];
    for(let i=0;i<filas.length;i++){
      const f=filas[i],p=preparados[i];
      if(p.sinCambios){resultados.push({idArticulo:f.idArticulo,estado:'sin_cambios'});continue;}
      let intento=false;
      try{
        const actual=await preparar(f);
        if(hash({body:actual.body,antes:actual.antes})!==hash({body:p.body,antes:p.antes})){
          resultados.push({idArticulo:f.idArticulo,estado:'conflicto_previo'});break;
        }
        intento=true;
        await client.put('/articulos/'+f.idArticulo,p.body);
        const despues=objeto(await client.get('/articulos/'+f.idArticulo));
        if(despues.id!==f.idArticulo||stable(camposVerificables(despues))!==stable(p.propuesto)){
          resultados.push({idArticulo:f.idArticulo,estado:'resultado_no_verificado'});break;
        }
        resultados.push({idArticulo:f.idArticulo,estado:'guardado_verificado',despues:vista(despues)});
      }catch(e){
        resultados.push({idArticulo:f.idArticulo,estado:intento?'resultado_no_verificado':'error_previo',error:errorSeguro(e)});break;
      }
    }
    for(let i=resultados.length;i<filas.length;i++)resultados.push({idArticulo:filas[i].idArticulo,estado:'no_ejecutado'});
    const completo=resultados.every(r=>['guardado_verificado','sin_cambios'].includes(String(r.estado)));
    return ok({completo,centro,resultados,nota:'No reintentar una escritura de resultado incierto: releer y revisar. La tanda no es atómica; una operación previa puede haber sido guardada.'});
  }

  server.registerTool('ark_referencias_catalogo',{
    title:'Consultar referencias verificadas de catálogo',
    description:'Consulta fabricantes, tipos de IVA, tipos y estados de artículo, proveedores, familia/subfamilia por ID, recordatorios, tipos de consulta y prueba, y series de facturación por clase. No modifica datos.',
    inputSchema:{catalogo:z.enum(['fabricantes','iva','tipos','estados','proveedores','familia','subfamilia','recordatorios','serieOrdinaria','serieRecapitulativa','serieSimplificada','tiposConsultas','tiposPruebas']),idReferencia:id.optional(),buscar:z.string().trim().min(1).max(128).optional()}
  },async a=>{
    try{
      const rutas={fabricantes:'/fabricantes',iva:'/tiposGravamen',tipos:'/tiposArticulo',estados:'/estadosArticulo',proveedores:'/proveedores/findAllProveedorDTO',familia:'/familias/',subfamilia:'/subFamilias/',recordatorios:'/recordatorios/findAllRecordatorioDTO',tiposConsultas:'/tiposConsultas',tiposPruebas:'/tiposPruebas',serieOrdinaria:'/seriesFacturacion/findAllSerieFacturacionDTOActivaNoRectificativaSinCentroByTipoTransaccion',serieRecapitulativa:'/seriesFacturacion/findAllSerieFacturacionDTOActivaNoRectificativaSinCentroByTipoTransaccion',serieSimplificada:'/seriesFacturacion/findAllSerieFacturacionDTOActivaNoRectificativaSinCentroByTipoTransaccion'};
      const detalle=a.catalogo==='familia'||a.catalogo==='subfamilia';
      if(detalle&&a.idReferencia===undefined)return fail('Indica ID de referencia.');
      const transaccion=a.catalogo==='serieOrdinaria'?'Factura':a.catalogo==='serieRecapitulativa'?'Factura Albaranes':a.catalogo==='serieSimplificada'?'Factura Simplificada':undefined;
      const ruta=rutas[a.catalogo]+(detalle?String(a.idReferencia):'');
      const raw=transaccion?await client.get(ruta,{nombreTipoTransaccion:transaccion}):await client.get(ruta);
      const filas=detalle?[objeto(raw)]:Array.isArray(raw)?raw.map(objeto):null;
      if(!filas)return fail('Respuesta de referencias no reconocida.');
      const datos=filas.map(o=>({id:o.id,nombre:o.nombre??o.nombreCompleto??o.tipo??o.estado,tasaGravamen:o.tasaGravamen,familia:o.familia==null?undefined:objeto(o.familia).id}));
      const filtrado=datos.filter(o=>(a.idReferencia===undefined||o.id===a.idReferencia)&&(!a.buscar||normalizar(String(o.nombre??'')).includes(normalizar(a.buscar))));
      return ok({total:filtrado.length,referencias:filtrado.slice(0,100),truncado:filtrado.length>100});
    }catch(e){return fail(errorSeguro(e));}
  });
  server.registerTool('ark_crear_articulo',{
    title:'Alta de un artículo nuevo',
    description:'Alta experimental de producto o servicio simple. Requiere referencias de catálogo verificadas y todos los datos explícitos, vista previa, centro y huella. Busca posibles duplicados activos e inactivos; no crea stock ni compras ni modifica artículos existentes. Admite series, recordatorios y tipos de consulta/prueba mediante referencias verificadas. Escritura desactivada por defecto hasta validación autorizada.',
    inputSchema:{articulo:altaSchema,...contexto}
  },async a=>{
    let body:ReturnType<typeof construirAlta>,centro:string,h:string;
    const dato=altaSchema.parse(a.articulo);
    try {
      const terminales=await client.get('/terminales/findByTiendaActiva');
      const terminal=elegir(terminales,a.idTerminal);
      const tienda=objeto(terminal.tienda);
      const tiendaId=idValido(tienda.id);
      if(typeof tienda.nombre!=='string'||!tienda.nombre.trim())return fail('Centro no identificado.');
      centro=tienda.nombre;
      const familia=objeto(await client.get('/familias/'+dato.idFamilia));
      if(familia.id!==dato.idFamilia)throw new Error('Familia no verificada');
      let subFamilia:Obj|null=null;
      if(dato.idSubFamilia!==null){
        subFamilia=objeto(await client.get('/subFamilias/'+dato.idSubFamilia));
        if(subFamilia.id!==dato.idSubFamilia||objeto(subFamilia.familia).id!==dato.idFamilia)throw new Error('Subfamilia incompatible');
      }
      let proveedor:Obj|null=null;
      if(dato.idProveedor!==null)proveedor=elegir(await client.get('/proveedores/findAllProveedorDTO'),dato.idProveedor);
      const estado=elegir(await client.get('/estadosArticulo'),dato.idEstado);
      const tipo=elegir(await client.get('/tiposArticulo'),dato.idTipo);
      const ivas=await client.get('/tiposGravamen');
      const compra=elegir(ivas,dato.idIvaCompra),venta=elegir(ivas,dato.idIvaVenta);
      const fabricante=dato.idFabricante===null?null:elegir(await client.get('/fabricantes'),dato.idFabricante);
      // Consultar EAN y búsquedas incluyendo inactivos. Cualquier coincidencia
      // se considera candidata y bloquea el alta; sin prueba de ausencia no escribir.
      if(dato.codigoEAN!==null){
        const exacto=await client.get('/articulos/findArticuloByCodigoEAN',{codigoEAN:dato.codigoEAN});
        if(exacto!==null&&exacto!==undefined&&exacto!==''&&!(Array.isArray(exacto)&&exacto.length===0))
          return fail('El EAN ya existe o la respuesta no acredita ausencia.');
      }
      for(const searchText of [dato.descripcion,...(dato.codigoEAN?[dato.codigoEAN]:[])]){
        const lista=await client.get('/articulos/findAllArticuloDTONoEspecialContainingSearchText',{searchText,page:0,size:100});
        if(!Array.isArray(lista)||lista.length>0)return fail('Coincidencias posibles o búsqueda no verificable. Revisar duplicados activos/inactivos.');
      }
      body=construirAlta(dato,{estado,tipo,compra,venta,fabricante,relaciones:await resolverRelaciones(client,dato)},new Date().toISOString());
      // Fechas generadas al ejecutar: no forman parte del contenido aprobado.
      const {fechaAlta,fechaUltimaModificacion,...estable}=body;
      h=hash({identidad,tiendaId,idTerminal:a.idTerminal,permitirFichaIncompleta:dato.permitirFichaIncompleta===true,body:estable,familiaVersion:familia.version,subFamiliaVersion:subFamilia?.version,proveedorId:proveedor?.id});
      const resumen={...dato,camposFarmacologicosPendientes:faltantesReceta(body),advertencia:faltantesReceta(body).length?'Ficha incompleta: no utilizar para emitir recetas hasta completar y verificar.':undefined,familia:familia.nombre,subFamilia:subFamilia?.nombre,proveedor:proveedor?.nombreCompleto??proveedor?.nombre,
        fabricante:fabricante?.nombre,tipo:tipo.nombre,ivaCompra:compra.tasaGravamen,ivaVenta:venta.tasaGravamen};
      if(!a.confirmar)return ok({vistaPrevia:true,guardado:false,centro,huellaEsperada:h,resumen,
        nota:'Alta de catálogo compartido, sin compra ni existencias iniciales. Sin coincidencias en las búsquedas realizadas; no garantiza ausencia de variantes con distinto nombre o EAN.'});
      if(a.centroEsperado!==centro||a.huellaEsperada!==h)return fail('Centro o huella no coinciden. Volver a revisar.');
    }catch(e){return fail(errorSeguro(e));}
    try {
      const creado=objeto(await client.post('/articulos',body));
      const nuevoId=idValido(creado.id);
      const despues=objeto(await client.get('/articulos/'+nuevoId));
      if(despues.id!==nuevoId||despues.codigoEAN!==dato.codigoEAN||stable(camposVerificables(despues))!==stable(camposVerificables(body))||
         despues.controlStock!==dato.controlStock||despues.trazabilidad!==dato.trazabilidad||despues.receta!==dato.receta||
         objeto(despues.familia).id!==dato.idFamilia)
        return ok({estado:'resultado_no_verificado',idArticulo:nuevoId,nota:'Releer antes de cualquier reintento.'});
      return ok({estado:'guardado_verificado',idArticulo:nuevoId,codigo:despues.codigo,centro,despues:vista(despues)});
    }catch(e){return ok({estado:'resultado_no_verificado',error:errorSeguro(e),nota:'No repetir alta sin comprobar catálogo; podría haberse guardado.'});}
  });

  server.registerTool('ark_actualizar_articulo',{
    title:'Modificar campos de catálogo de un artículo',
    description:'Edición de campos de identificación, clasificación, configuración de stock, receta, relaciones clínicas, facturación, proveedor, fabricante, IVA, coste y PVP. No altera movimientos ni históricos. Estado en operación independiente. Para receta, completar datos verificados; usar permitirFichaIncompleta solo si el usuario lo autoriza expresamente. No emite recetas. Vista previa y confirmación de centro y huella obligatorias. API de escritura observada en cliente; activar solo tras pruebas autorizadas.',
    inputSchema:{idArticulo:id,cambios,...contexto}
  },async a=>operar([{idArticulo:a.idArticulo,cambios:a.cambios}],a));
  server.registerTool('ark_actualizar_tarifas',{
    title:'Actualizar tarifas de un artículo',
    description:'Actualiza únicamente último precio de compra por unidad de compra y PVP finales 1/2/3 indicados, en céntimos. Mantiene otros campos. No modifica precio de proveedor histórico ni compras. Requiere vista previa y confirmación exactas.',
    inputSchema:{idArticulo:id,cambios:soloTarifas,...contexto}
  },async a=>operar([{idArticulo:a.idArticulo,cambios:a.cambios}],a));
  server.registerTool('ark_actualizar_articulos_masivo',{
    title:'Actualizar catálogo por tandas',
    description:'Hasta 20 IDs distintos con cambios de catálogo, referencias clínicas y tarifas; los cambios de estado deben ser individuales por ficha. Previsualiza toda la tanda; aplica secuencialmente y verifica. Se detiene ante conflicto o resultado incierto. No es atómico. No reintentar sin releer.',
    inputSchema:{filas:z.array(z.object({idArticulo:id,cambios}).strict()).min(1).max(20),...contexto}
  },async a=>operar(a.filas,a));
}
