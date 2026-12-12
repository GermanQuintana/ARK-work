import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ArkClient, ArkError, arkErrorMessage } from './arkClient.js';

type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>{
  if(!x||typeof x!=='object'||Array.isArray(x))throw new Error('Respuesta no verificable.');
  return x as Obj;
};
const id=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const ok=(x:unknown)=>({content:[{type:'text' as const,text:JSON.stringify(x)}]});
const fail=(s:string)=>({...ok({error:s}),isError:true});
const safe=(e:unknown)=>e instanceof ArkError?arkErrorMessage(e):'No se pudo verificar la operación.';

export function deleteAllowed(tenant:string,catalogueAllowed:boolean):boolean {
  return catalogueAllowed && process.env.WORK_ENABLE_ARTICLE_DELETE==='true' &&
    (process.env.WORK_ARTICLE_DELETE_ALLOWED_TENANTS??'').split(',').map(s=>s.trim()).filter(Boolean).includes(tenant);
}

export function registerArticleDelete(server:McpServer,client:ArkClient,identity:{tenant:string;username:string}) {
  server.registerTool('ark_eliminar_articulo',{
    title:'Eliminar definitivamente un artículo individual',
    description:'Operación destructiva. Solo artículos ficticios de prueba sin stock ni compras observadas, sin receta ni relaciones clínicas, coste y PVP cero, versión inicial. La revisión de historial completo sigue siendo manual: ausencia de compras observadas no acredita ausencia de facturas o movimientos. No usar para artículos reales; desactivar en su lugar. Vista previa y confirmación explícita de centro, huella y revisión manual obligatorias. No reintentar si el resultado es incierto.',
    inputSchema:{idArticulo:id,idTerminal:id,confirmar:z.boolean().default(false),centroEsperado:z.string().optional(),huellaEsperada:z.string().regex(/^[a-f0-9]{64}$/).optional(),historialRevisadoSinDependencias:z.boolean().default(false)}
  },async a=>{
    async function inspect(){
      const terminals=await client.get('/terminales/findByTiendaActiva');
      if(!Array.isArray(terminals))throw new Error('Terminales no verificables');
      const terminal=obj(terminals.find(t=>t&&t.id===a.idTerminal));
      const tienda=obj(terminal.tienda);
      if(typeof tienda.nombre!=='string'||!tienda.nombre.trim()||!Number.isSafeInteger(tienda.id))throw new Error('Centro no verificable');
      const raw=obj(await client.get('/articulos/'+a.idArticulo));
      const tarifa=obj(raw.tarifa);
      if(raw.id!==a.idArticulo||typeof raw.descripcion!=='string')throw new Error('Identidad no verificable');
      // Deliberately restrictive first release. No claim that these fields prove
      // absence of all historical references. The operator must verify that separately.
      const checks=raw.descripcion.startsWith('PRUEBA ELIMINACIÓN MCP')&&
        typeof raw.observaciones==='string'&&raw.observaciones.startsWith('ARTÍCULO FICTICIO PARA PRUEBA DE ELIMINACIÓN MCP.')&&
        raw.version===0&&tarifa.version===0&&raw.controlStock===false&&raw.trazabilidad===false&&
        raw.receta===false&&raw.tratamientoAntibiotico===false&&raw.ultimoPrecioCompra===0&&raw.precioMedioCompra===0&&
        [tarifa.pvp1,tarifa.pvp2,tarifa.pvp3].every(v=>v===0)&&
        Array.isArray(raw.recordatorios)&&raw.recordatorios.length===0&&
        ['tipoConsulta','tipoPrueba','serieFacturacionOrdinaria','serieFacturacionSimplificada','serieFacturacionRecapitulativa'].every(k=>raw[k]===null);
      if(!checks)throw new Error('Artículo fuera del alcance seguro de prueba');
      const purchases=await client.get('/articulos/findComprasProveedorArticulo',{idArticulo:a.idArticulo});
      const stock=await client.get('/existenciasArticulos/findExistenciasArticulo',{idArticulo:a.idArticulo});
      // Observed in ARK: even an unused article has a zero-valued row per store.
      // Require every observed quantity and historical counter explicitly zero.
      const zeroFields=['stockMin','existencias','reservas','pedidas','roturas','numVentasYear','numComprasYear','numVentasTotal','numComprasTotal','disponibles'];
      if(!Array.isArray(purchases)||purchases.length!==0||!Array.isArray(stock)||stock.length===0)
        throw new Error('Existencias o compras no verificables');
      const stores=new Set<number>();
      const stockVerified=stock.map(value=>{
        const row=obj(value);
        if(typeof row.idTienda!=='number'||!Number.isSafeInteger(row.idTienda)||row.idTienda<=0||stores.has(row.idTienda)||
          !zeroFields.every(k=>row[k]===0)||row.fechaUltimaVenta!==null||row.fechaUltimaCompra!==null||
          row.numeroLote!==null||row.fechaCaducidad!==null)
          throw new Error('Historial, existencias o formato de almacén no verificable');
        stores.add(row.idTienda);
        return {idTienda:row.idTienda,...Object.fromEntries(zeroFields.map(k=>[k,row[k]])),fechaUltimaVenta:row.fechaUltimaVenta,fechaUltimaCompra:row.fechaUltimaCompra};
      }).sort((a,b)=>a.idTienda-b.idTienda);
      if(!stores.has(tienda.id as number))throw new Error('No figura el almacén del centro seleccionado');
      const snapshot={identity,tiendaId:tienda.id,terminal:a.idTerminal,id:raw.id,codigo:raw.codigo,descripcion:raw.descripcion,version:raw.version,versionTarifa:tarifa.version,observaciones:raw.observaciones,stock:stockVerified,purchases};
      return {centro:tienda.nombre,huella:createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),articulo:{id:raw.id,codigo:raw.codigo,descripcion:raw.descripcion,version:raw.version}};
    }
    let p:Awaited<ReturnType<typeof inspect>>;
    try{p=await inspect();}catch(e){return fail(e instanceof ArkError?safe(e):'El artículo no cumple los requisitos restrictivos o las consultas no acreditan un estado seguro. No se ha eliminado nada.');}
    if(!a.confirmar)return ok({vistaPrevia:true,eliminado:false,centro:p.centro,huellaEsperada:p.huella,articulo:p.articulo,alcance:'Catálogo compartido de empresa',advertencia:'Compras consultadas vacías; todos los registros de almacén devuelven cantidades y contadores de compras/ventas cero. El historial completo no está acreditado. Revisar manualmente facturación, movimientos y otras dependencias antes de confirmar.'});
    if(a.centroEsperado!==p.centro||a.huellaEsperada!==p.huella||a.historialRevisadoSinDependencias!==true)return fail('Requiere vista previa vigente, centro, huella y confirmación expresa de revisión manual del historial.');
    try{
      await client.deleteArticle(a.idArticulo);
    }catch(e){return ok({estado:'resultado_no_verificado',idArticulo:a.idArticulo,error:safe(e),nota:'No repetir DELETE; consultar ficha y revisar estado.'});}
    try{
      await client.get('/articulos/'+a.idArticulo);
      return ok({estado:'resultado_no_verificado',idArticulo:a.idArticulo,nota:'ARK todavía devuelve una ficha. No repetir automáticamente.'});
    }catch(e){
      if(e instanceof ArkError&&e.status===404)return ok({estado:'eliminado_verificado',idArticulo:a.idArticulo,centro:p.centro,nota:'DELETE aceptado y consulta posterior de ficha devuelve 404.'});
      return ok({estado:'resultado_no_verificado',idArticulo:a.idArticulo,error:safe(e),nota:'No repetir DELETE.'});
    }
  });
}
