import test from 'node:test';
import assert from 'node:assert/strict';
import { registerArticleDelete, deleteAllowed } from '../dist/catalogoDelete.js';
import { ArkError, ArkClient } from '../dist/arkClient.js';
import { createServer } from 'node:http';

function fixture(){
 const state={id:101,codigo:123,descripcion:'PRUEBA ELIMINACIÓN MCP',observaciones:'ARTÍCULO FICTICIO PARA PRUEBA DE ELIMINACIÓN MCP. NO VENDER.',version:0,controlStock:false,trazabilidad:false,receta:false,tratamientoAntibiotico:false,ultimoPrecioCompra:0,precioMedioCompra:0,tarifa:{version:0,pvp1:0,pvp2:0,pvp3:0},recordatorios:[],tipoConsulta:null,tipoPrueba:null,serieFacturacionOrdinaria:null,serieFacturacionSimplificada:null,serieFacturacionRecapitulativa:null};
 const ctrl={purchases:[],stock:[{idTienda:2,stockMin:0,existencias:0,reservas:0,pedidas:0,roturas:0,numVentasYear:0,numComprasYear:0,numVentasTotal:0,numComprasTotal:0,disponibles:0,fechaUltimaVenta:null,fechaUltimaCompra:null,numeroLote:null,fechaCaducidad:null}],deleted:false,deleteError:null,readAfter:404,keep:false,calls:0};
 let handler;
 const client={async get(path,q){
  if(path==='/terminales/findByTiendaActiva')return [{id:1,tienda:{id:2,nombre:'Centro ficticio'}}];
  if(path==='/articulos/findComprasProveedorArticulo'){assert.equal(q.idArticulo,101);return ctrl.purchases;}
  if(path==='/existenciasArticulos/findExistenciasArticulo'){assert.equal(q.idArticulo,101);return ctrl.stock;}
  if(path==='/articulos/101'){if(ctrl.deleted&&!ctrl.keep)throw new ArkError('synthetic',ctrl.readAfter);return structuredClone(state);}
  throw Error('Unexpected path');
 },async deleteArticle(id){assert.equal(id,101);ctrl.calls++;if(ctrl.deleteError)throw ctrl.deleteError;ctrl.deleted=true;}};
 registerArticleDelete({registerTool(name,config,fn){assert.equal(name,'ark_eliminar_articulo');handler=fn;}},client,{tenant:'test',username:'operator'});
 const call=async a=>JSON.parse((await handler({idArticulo:101,idTerminal:1,confirmar:false,...a})).content[0].text);
 const approve=async()=>{const p=await call({});assert.equal(p.vistaPrevia,true);return {confirmar:true,centroEsperado:p.centro,huellaEsperada:p.huellaEsperada,historialRevisadoSinDependencias:true};};
 return {state,ctrl,call,approve};
}
test('independent delete opt-in and exact tenant, never without catalogue permissions',()=>{
 const keys=['WORK_ENABLE_ARTICLE_DELETE','WORK_ARTICLE_DELETE_ALLOWED_TENANTS'];
 const old=keys.map(k=>process.env[k]);
 try{
  delete process.env[keys[0]];delete process.env[keys[1]];assert.equal(deleteAllowed('test',true),false);
  process.env[keys[0]]='true';process.env[keys[1]]='test, other';
  assert.equal(deleteAllowed('test',true),true);
  assert.equal(deleteAllowed('test',false),false);
  assert.equal(deleteAllowed('TEST',true),false);
  process.env[keys[1]]='';assert.equal(deleteAllowed('test',true),false);
 }finally{keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}
});
test('preview never deletes; exact centre, fingerprint and manual review required; verify 404',async()=>{
 const e=fixture();const a=await e.approve();assert.equal(e.ctrl.calls,0);
 for(const change of [{historialRevisadoSinDependencias:false},{centroEsperado:'wrong'},{huellaEsperada:'0'.repeat(64)}])assert.ok((await e.call({...a,...change})).error);
 assert.equal(e.ctrl.calls,0);
 assert.equal((await e.call(a)).estado,'eliminado_verificado');assert.equal(e.ctrl.calls,1);
 assert.ok((await e.call(a)).error);assert.equal(e.ctrl.calls,1);
});
test('blocks real articles, modified version, nonzero cost, relationships, nonempty or unknown stock/purchases',async()=>{
 for(const patch of [{descripcion:'Real'},{version:1},{ultimoPrecioCompra:1},{receta:true},{tipoConsulta:{id:2}},{controlStock:true},{observaciones:null}]){
  const e=fixture();Object.assign(e.state,patch);assert.ok((await e.call({})).error);assert.equal(e.ctrl.calls,0);
 }
 for(const patch of [{stock:[{}]},{stock:null},{purchases:[{}]},{purchases:{}}]){
  const e=fixture();Object.assign(e.ctrl,patch);assert.ok((await e.call({})).error);assert.equal(e.ctrl.calls,0);
 }
 const e=fixture(),a=await e.approve();e.state.observaciones+=' Cambio';assert.ok((await e.call(a)).error);assert.equal(e.ctrl.calls,0);
});
test('uncertain deletion or readback does not claim success or repeat DELETE',async()=>{
 for(const patch of [{deleteError:new ArkError('network',0)},{readAfter:403},{keep:true}]){
  const e=fixture(),a=await e.approve();Object.assign(e.ctrl,patch);
  assert.equal((await e.call(a)).estado,'resultado_no_verificado');assert.equal(e.ctrl.calls,1);
 }
});
test('HTTP DELETE uses observed path, no body and never retries on network error or 401',async()=>{
 let calls=0,mode=204;
 const upstream=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  if(req.url==='/auth/signin'){res.end(JSON.stringify({accessToken:'fake'}));return;}
  assert.equal(req.method,'DELETE');assert.equal(req.url,'/articulos/101');assert.equal(Buffer.concat(chunks).length,0);calls++;
  if(mode===0){req.socket.destroy();return;}
  res.writeHead(mode);res.end();
 });
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
 try{
  const c=new ArkClient({baseUrl:'http://127.0.0.1:'+upstream.address().port,tenant:'test',username:'test',password:'fake'});
  await c.deleteArticle(101);assert.equal(calls,1);
  mode=401;await assert.rejects(c.deleteArticle(101),e=>e.status===401);assert.equal(calls,2);
  mode=0;await assert.rejects(c.deleteArticle(101));assert.equal(calls,3);
  assert.throws(()=>c.deleteArticle(-1));assert.equal(calls,3);
 }finally{await new Promise(r=>upstream.close(r));}
});

test('real zero-stock DTO: all warehouses, stable ordering, reject nonzero or missing counters',async()=>{
 const e=fixture();e.ctrl.stock.push({...e.ctrl.stock[0],idTienda:1});const a=await e.approve();e.ctrl.stock.reverse();assert.equal((await e.call(a)).estado,'eliminado_verificado');
 for(const field of ['existencias','reservas','pedidas','roturas','numVentasYear','numComprasYear','numVentasTotal','numComprasTotal','disponibles','stockMin']){
 const t=fixture();t.ctrl.stock[0][field]=1;assert.ok((await t.call({})).error);delete t.ctrl.stock[0][field];assert.ok((await t.call({})).error);assert.equal(t.ctrl.calls,0);}
 for(const mutate of [s=>s.splice(0),s=>s.push({...s[0]}),s=>s[0].fechaUltimaVenta='2026-01-01',s=>s[0].idTienda=99]){const t=fixture();mutate(t.ctrl.stock);assert.ok((await t.call({})).error);assert.equal(t.ctrl.calls,0);}
});
