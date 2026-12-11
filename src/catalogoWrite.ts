import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ArkClient, ArkError, arkErrorMessage } from './arkClient.js';

export const CATALOGO_WRITE_TOOLS = ['ark_actualizar_articulo','ark_actualizar_tarifas','ark_actualizar_articulos_masivo'];
type Obj = Record<string, unknown>;
const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const centimos = z.number().int().min(0).max(1000000000);
const cambios = z.object({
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
const errorSeguro = (e:unknown) => e instanceof ArkError ? arkErrorMessage(e) : 'Operación de catálogo no verificable. Revisar la ficha y el contrato.';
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
function vista(o:Obj) {
  const p=precios(o);
  const t=objeto(o.tarifa);
  return {...p,version:versionValida(o.version),versionTarifa:versionValida(t.version),
    bloqueoPVP:o.bloqueoPVP,actualizacionAutomaticaTarifa:o.actualizacionAutomaticaTarifa,
    pvpBI1:t.pvpBI1,pvpBI2:t.pvpBI2,pvpBI3:t.pvpBI3,margen1:t.margen1,margen2:t.margen2,margen3:t.margen3};
}
export function prepararEdicion(raw:unknown,fila:Fila) {
  const o=objeto(raw);
  if(idValido(o.id)!==fila.idArticulo)throw new Error('Identidad no coincide');
  const antes=vista(o);
  if(objeto(o.estado).estado!=='Activo')throw new Error('Artículo no activo');
  if(antes.unidadesVenta<1||antes.ivaVenta<0||antes.ivaVenta>1||antes.ultimoPrecioCompra<0)throw new Error('Coste, IVA o unidades no válidos');
  const cambio=cambios.parse(fila.cambios);
  const tocaPrecio=['ultimoPrecioCompraCentimos','pvp1Centimos','pvp2Centimos','pvp3Centimos'].some(k=>k in cambio);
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
  const propuesto=precios(body);
  if (propuesto.ultimoPrecioCompra<0 || [propuesto.pvp1,propuesto.pvp2,propuesto.pvp3].some(v=>v<0)) throw new Error('Precios negativos.');
  const sinCambios=stable(precios(o))===stable(propuesto);
  return {body,antes,propuesto,sinCambios};
}
export function registerCatalogoWriteTools(server:McpServer,client:ArkClient,identidad:{tenant:string;username:string}) {
  async function operar(filas:Fila[],a:Contexto) {
    // Solo se autorizan tandas completas con IDs únicos. Ninguna escritura hasta
    // tener la vista previa de todas las filas y su huella exacta.
    if(!filas.length||filas.length>20||new Set(filas.map(f=>f.idArticulo)).size!==filas.length)
      return fail('Tanda vacía, repetida o demasiado grande (máximo 20).');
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
      for(const f of filas) preparados.push(prepararEdicion(await client.get('/articulos/'+f.idArticulo),f));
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
      return {idArticulo:f.idArticulo,antes:p.antes,propuesto:v,tarifasEstimadas:tarifas,sinCambios:p.sinCambios};
    });
    if(!a.confirmar)return ok({vistaPrevia:true,guardado:false,centro,alcance:'Catálogo compartido de la empresa; el centro identifica la sesión, no limita necesariamente la modificación a una tienda.',huellaEsperada:h,resumen,nota:'Confirmar cambios y centro. El cliente oficial envía los PVP finales y estima bases y márgenes; se releerán los valores guardados. No se modifican compras históricas ni precios de proveedor por esta vía.'});
    if(a.centroEsperado!==centro||a.huellaEsperada!==h)return fail('Centro o huella no coinciden. Volver a obtener y confirmar la vista previa.');
    const resultados:Obj[]=[];
    for(let i=0;i<filas.length;i++){
      const f=filas[i],p=preparados[i];
      if(p.sinCambios){resultados.push({idArticulo:f.idArticulo,estado:'sin_cambios'});continue;}
      let intento=false;
      try{
        const actual=prepararEdicion(await client.get('/articulos/'+f.idArticulo),f);
        if(hash({body:actual.body,antes:actual.antes})!==hash({body:p.body,antes:p.antes})){
          resultados.push({idArticulo:f.idArticulo,estado:'conflicto_previo'});break;
        }
        intento=true;
        await client.put('/articulos/'+f.idArticulo,p.body);
        const despues=objeto(await client.get('/articulos/'+f.idArticulo));
        if(despues.id!==f.idArticulo||stable(precios(despues))!==stable(p.propuesto)){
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
  server.registerTool('ark_actualizar_articulo',{
    title:'Modificar campos de catálogo de un artículo',
    description:'Edición acotada de descripciones, último coste por unidad de compra y PVP finales. No cambia unidades, IVA, stock, proveedor, receta ni histórico. Vista previa y confirmación de centro y huella obligatorias. API de escritura observada en cliente; activar solo tras pruebas autorizadas.',
    inputSchema:{idArticulo:id,cambios,...contexto}
  },async a=>operar([{idArticulo:a.idArticulo,cambios:a.cambios}],a));
  server.registerTool('ark_actualizar_tarifas',{
    title:'Actualizar tarifas de un artículo',
    description:'Actualiza únicamente último precio de compra por unidad de compra y PVP finales 1/2/3 indicados, en céntimos. Mantiene otros campos. No modifica precio de proveedor histórico ni compras. Requiere vista previa y confirmación exactas.',
    inputSchema:{idArticulo:id,cambios:soloTarifas,...contexto}
  },async a=>operar([{idArticulo:a.idArticulo,cambios:a.cambios}],a));
  server.registerTool('ark_actualizar_articulos_masivo',{
    title:'Actualizar catálogo por tandas',
    description:'Hasta 20 IDs distintos con cambios acotados de nombres, último coste y PVP finales. Previsualiza toda la tanda; aplica secuencialmente y verifica. Se detiene ante conflicto o resultado incierto. No es atómico. No reintentar sin releer.',
    inputSchema:{filas:z.array(z.object({idArticulo:id,cambios}).strict()).min(1).max(20),...contexto}
  },async a=>operar(a.filas,a));
}
