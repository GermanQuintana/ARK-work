import test from 'node:test';
import assert from 'node:assert/strict';
import {registerCatalogoWriteTools,prepararEdicion} from '../dist/catalogoWrite.js';

function ficha(id=101) {
  return {id,version:7,descripcion:'Artículo ficticio',descripcionExterna:'Servicio ficticio',estado:{id:1,estado:'Activo'},tipo:{id:1,nombre:'Producto'},
    familia:{id:2,nombre:'Familia ficticia'},subFamilia:null,proveedor:{id:4,observaciones:'SECRETO_SINTETICO'},
    serieFacturacionOrdinaria:null,serieFacturacionSimplificada:null,serieFacturacionRecapitulativa:null,
    recordatorios:[{id:8,tipoRecordatorio:{id:9}}],unidadesVenta:3,controlStock:true,trazabilidad:true,receta:false,
    bloqueoPVP:false,actualizacionAutomaticaTarifa:false,precioMedioCompra:25,ultimoPrecioCompra:30,
    tipoGravamenVenta:{id:1,tasaGravamen:0.21},tarifa:{id,version:4,pvp1:15.73,pvp2:12.1,pvp3:0,pvpBI1:13,pvpBI2:10,pvpBI3:0,margen1:0.2308,margen2:0,margen3:0}};
}
function entorno(){
  const tools=new Map(),escrituras=[],estado=new Map([[101,ficha()],[102,ficha(102)]]);
  const control={fallar:false};
  const client={async get(path){
    if(path==='/terminales/findByTiendaActiva')return [{id:1,tienda:{id:2,nombre:'Centro ficticio'}}];
    return structuredClone(estado.get(Number(path.split('/').pop())));
  },async put(path,body){
    escrituras.push({path,body:structuredClone(body)});
    if(control.fallar)throw Error('Conexión interrumpida');
    const data=structuredClone(body);data.version++;
    data.tarifa.version++;estado.set(data.id,data);
    return data;
  }};
  registerCatalogoWriteTools({registerTool(name,config,handler){tools.set(name,handler);}},client,{tenant:'ficticio',username:'prueba'});
  const call=async(name,args)=>{const r=await tools.get(name)(args);return JSON.parse(r.content[0].text);};
  return {call,estado,escrituras,control};
}
const nombre='ark_actualizar_tarifas';
const args={idArticulo:101,cambios:{pvp1Centimos:1600},idTerminal:1,confirmar:false};
test('payload acotado: PVP final, identidad, versiones y referencias sin notas del proveedor',()=>{
  const p=prepararEdicion(ficha(),args);
  assert.equal(p.body.tarifa.pvp1,16);
  assert.equal(p.body.tarifa.pvpBI1,13);
  assert.equal(p.body.tarifa.pvp2,12.1);
  assert.equal(p.body.version,7);
  assert.equal(p.body.tarifa.version,4);
  assert.deepEqual(p.body.proveedor,{id:4});
  assert.deepEqual(p.body.recordatorios,[{id:8}]);
  assert.equal(p.body.precioMedioCompra,25);
  assert.equal(p.body.controlStock,true);
  assert.throws(()=>prepararEdicion({...ficha(),bloqueoPVP:true},args));
  assert.throws(()=>prepararEdicion(ficha(),{...args,cambios:{controlStock:false}}));
});
test('vista previa no escribe; centro, huella y contenido exactos son obligatorios',async()=>{
  const e=entorno();const p=await e.call(nombre,args);
  assert.equal(p.vistaPrevia,true);
  assert.equal(e.escrituras.length,0);
  assert.ok(!JSON.stringify(p).includes('SECRETO_SINTETICO'));
  const conf={...args,confirmar:true,centroEsperado:p.centro,huellaEsperada:p.huellaEsperada};
  assert.ok((await e.call(nombre,{...conf,centroEsperado:'Otro'})).error);
  assert.ok((await e.call(nombre,{...conf,cambios:{pvp1Centimos:1700}})).error);
  assert.equal(e.escrituras.length,0);
  const r=await e.call(nombre,conf);
  assert.equal(r.resultados[0].estado,'guardado_verificado');
  assert.equal(e.escrituras.length,1);
  assert.ok((await e.call(nombre,conf)).error);
});
test('rechaza versión modificada y se detiene ante resultado incierto en tanda',async()=>{
  const e=entorno();const p=await e.call(nombre,args);
  e.estado.get(101).version++;
  assert.ok((await e.call(nombre,{...args,confirmar:true,centroEsperado:p.centro,huellaEsperada:p.huellaEsperada})).error);
  assert.equal(e.escrituras.length,0);
  const batch={filas:[{idArticulo:101,cambios:{pvp1Centimos:1600}},{idArticulo:102,cambios:{pvp1Centimos:1700}}],idTerminal:1,confirmar:false};
  const b=await e.call('ark_actualizar_articulos_masivo',batch);
  e.control.fallar=true;
  const r=await e.call('ark_actualizar_articulos_masivo',{...batch,confirmar:true,centroEsperado:b.centro,huellaEsperada:b.huellaEsperada});
  assert.equal(r.completo,false);
  assert.deepEqual(r.resultados.map(x=>x.estado),['resultado_no_verificado','no_ejecutado']);
  assert.equal(e.escrituras.length,1);
});

const alta={descripcion:'Producto ficticio nuevo',descripcionExterna:'Producto ficticio',
  codigoEAN:'0000000012345',codigoProveedor:null,idFamilia:2,idSubFamilia:null,idProveedor:null,idFabricante:null,
  idEstado:1,idTipo:1,idIvaCompra:1,idIvaVenta:1,controlStock:true,trazabilidad:true,stockMin:2,unidadesVenta:3,
  ultimoPrecioCompraCentimos:3000,pvp1Centimos:1600,pvp2Centimos:1210,pvp3Centimos:0,
  facturacionInmediata:false,bloqueoPVP:false,actualizacionAutomaticaTarifa:false,receta:false,principioActivo:null,
  tipoDispensacion:null,tipoPrescripcion:null,codigoNacional:0,tratamientoAntibiotico:false,tipoTratamiento:null,
  viaAdministracion:null,caducidadDias:0};
function entornoAlta(){
  const tools=new Map(),posts=[];
  let creado=null,duplicado=false;
  const iva={id:1,tipo:'Normal',tasaGravamen:0.21,recargoEquivalencia:0};
  const client={async get(path,q){
    if(path==='/terminales/findByTiendaActiva')return [{id:1,tienda:{id:2,nombre:'Centro ficticio'}}];
    if(path==='/familias/2')return {id:2,version:1,nombre:'Familia ficticia'};
    if(path==='/estadosArticulo')return [{id:1,estado:'Activo'}];
    if(path==='/tiposArticulo')return [{id:1,nombre:'Producto'}];
    if(path==='/tiposGravamen')return [iva];
    if(path==='/articulos/findArticuloByCodigoEAN')return creado||null;
    if(path==='/articulos/findAllArticuloDTONoEspecialContainingSearchText')return duplicado?[{id:800}]:[];
    if(path==='/articulos/999')return creado;
    throw Error('Ruta inesperada '+path);
  },async post(path,body){
    posts.push({path,body:structuredClone(body)});
    creado=structuredClone(body);creado.id=999;creado.version=0;creado.codigo=123;
    creado.tarifa.id=999;creado.tarifa.version=0;return creado;
  }};
  registerCatalogoWriteTools({registerTool(name,config,handler){tools.set(name,handler);}},client,{tenant:'ficticio',username:'prueba'});
  const call=async a=>JSON.parse((await tools.get('ark_crear_articulo')(a)).content[0].text);
  return {call,posts,duplicar(){duplicado=true;}};
}
test('alta: vista previa, IDs nuevos, confirmación y relectura, sin crear compras ni stock',async()=>{
  const e=entornoAlta(),a={articulo:alta,idTerminal:1,confirmar:false};
  const p=await e.call(a);
  assert.equal(p.vistaPrevia,true);
  assert.equal(e.posts.length,0);
  assert.ok((await e.call({...a,confirmar:true,centroEsperado:p.centro,huellaEsperada:'0'.repeat(64)})).error);
  assert.equal(e.posts.length,0);
  const r=await e.call({...a,confirmar:true,centroEsperado:p.centro,huellaEsperada:p.huellaEsperada});
  assert.equal(r.estado,'guardado_verificado');
  assert.equal(e.posts.length,1);
  assert.equal(e.posts[0].path,'/articulos');
  assert.equal(e.posts[0].body.id,null);
  assert.equal(e.posts[0].body.uid,null);
  assert.equal(e.posts[0].body.version,null);
  assert.equal(e.posts[0].body.tarifa.id,null);
  assert.equal(e.posts[0].body.tarifa.pvp1,16);
  assert.equal(e.posts[0].body.precioMedioCompra,0);
  assert.equal(e.posts[0].body.codigoEAN,'0000000012345');
  assert.ok((await e.call(a)).error);
});
test('alta: bloquea coincidencias de artículos incluso inactivos antes de guardar',async()=>{
  const e=entornoAlta();e.duplicar();
  assert.ok((await e.call({articulo:alta,idTerminal:1,confirmar:false})).error);
  assert.equal(e.posts.length,0);
});

test('edición comercial: referencias obligatorias, IVA separado y conservación de PVP',()=>{
  const original={...ficha(),fabricante:null,tipoGravamenCompra:{id:1,tasaGravamen:0.21}};
  const cambios={idProveedor:22,idFabricante:33,idIvaCompra:2};
  const refs={proveedor:{id:22},fabricante:{id:33,nombre:'Fabricante ficticio'},tipoGravamenCompra:{id:2,tasaGravamen:0.1}};
  assert.throws(()=>prepararEdicion(original,{idArticulo:101,cambios}));
  const p=prepararEdicion(original,{idArticulo:101,cambios},refs);
  assert.equal(p.sinCambios,false);
  assert.equal(p.propuesto.proveedor,22);
  assert.equal(p.propuesto.fabricante,33);
  assert.equal(p.propuesto.ivaCompra,2);
  assert.equal(p.body.tipoGravamenCompra.tasaGravamen,0.1);
  assert.equal(p.body.tipoGravamenVenta.tasaGravamen,0.21);
  assert.deepEqual(p.body.tarifa,original.tarifa);
  assert.equal(original.proveedor.id,4);
});
test('receta: exige datos salvo autorización explícita de ficha incompleta',()=>{
  assert.throws(()=>prepararEdicion(ficha(),{idArticulo:101,cambios:{receta:true}}),/principioActivo/);
  const parcial=prepararEdicion(ficha(),{idArticulo:101,cambios:{receta:true,tipoDispensacion:'DISPENSACION',tipoPrescripcion:'ORDINARIA',permitirFichaIncompleta:true}});
  assert.equal(parcial.body.tipoPrescripcion,'ORDINARIA');
  const cambios={receta:true,principioActivo:'Principio ficticio',tipoDispensacion:'DISPENSACION',tipoPrescripcion:'ORDINARIA',tratamientoAntibiotico:true,tipoTratamiento:'TERAPEUTICO',viaAdministracion:'ORAL',codigoNacional:123,caducidadDias:5,posologia:'Texto de prueba',indicacionClinica:'Texto ficticio',advertenciasUso:'Texto ficticio'};
  const p=prepararEdicion(ficha(),{idArticulo:101,cambios});
  for(const [k,v] of Object.entries(cambios))assert.equal(p.body[k],v);
  assert.equal(p.sinCambios,false);
});
test('edición masiva de metadatos: verifica cambios y conserva precios',async()=>{
  const e=entorno();const a={filas:[{idArticulo:101,cambios:{observaciones:'Texto A'}},{idArticulo:102,cambios:{descripcion:'Texto B'}}],idTerminal:1,confirmar:false};
  const p=await e.call('ark_actualizar_articulos_masivo',a);
  assert.equal(p.vistaPrevia,true);
  assert.equal(e.escrituras.length,0);
  const r=await e.call('ark_actualizar_articulos_masivo',{...a,confirmar:true,centroEsperado:p.centro,huellaEsperada:p.huellaEsperada});
  assert.equal(r.completo,true);
  assert.equal(e.estado.get(101).observaciones,'Texto A');
  assert.equal(e.estado.get(102).descripcion,'Texto B');
  assert.equal(e.estado.get(101).tarifa.pvp1,15.73);
});

test('relaciones clínicas y facturación: referencias verificadas y conservación de tarifas',()=>{
  const cambios={idTipoConsulta:41,idTipoPrueba:42,idSerieOrdinaria:51,idSerieRecapitulativa:52,idSerieSimplificada:53,idsRecordatorios:[61,62]};
  const refs={tipoConsulta:{id:41,nombre:'Consulta ficticia'},tipoPrueba:{id:42,nombre:'Prueba ficticia'},serieFacturacionOrdinaria:{id:51,nombre:'Ficticia'},serieFacturacionRecapitulativa:{id:52},serieFacturacionSimplificada:{id:53},recordatorios:[{id:61,nombre:'Recordatorio ficticio'},{id:62}]};
  assert.throws(()=>prepararEdicion(ficha(),{idArticulo:101,cambios}));
  const p=prepararEdicion(ficha(),{idArticulo:101,cambios},refs);
  assert.deepEqual(p.body.tipoConsulta,refs.tipoConsulta);
  assert.deepEqual(p.body.tipoPrueba,refs.tipoPrueba);
  assert.deepEqual(p.body.serieFacturacionOrdinaria,{id:51});
  assert.deepEqual(p.body.serieFacturacionRecapitulativa,{id:52});
  assert.deepEqual(p.body.serieFacturacionSimplificada,{id:53});
  assert.deepEqual(p.body.recordatorios,[{id:61},{id:62}]);
  assert.deepEqual(p.propuesto.recordatorios,[61,62]);
  assert.equal(p.propuesto.tipoConsulta,41);
  assert.equal(p.sinCambios,false);
  assert.deepEqual(p.body.tarifa,ficha().tarifa);
});
test('relaciones: omisión conserva y lista vacía retira recordatorios',()=>{
  const a=prepararEdicion(ficha(),{idArticulo:101,cambios:{descripcion:'Otro nombre'}});
  assert.deepEqual(a.body.recordatorios,[{id:8}]);
  const b=prepararEdicion(ficha(),{idArticulo:101,cambios:{idsRecordatorios:[],idTipoConsulta:null}},{recordatorios:[]});
  assert.deepEqual(b.body.recordatorios,[]);
  assert.equal(b.body.tipoConsulta,null);
  assert.equal(b.sinCambios,false);
  assert.throws(()=>prepararEdicion(ficha(),{idArticulo:101,cambios:{idsRecordatorios:[8,8]}},{recordatorios:[{id:8},{id:8}]}));
});

test('estado: transición explícita, reactivación y protección de otros campos',()=>{
  const activo=ficha(), baja={id:2,estado:'Inactivo'};
  const p=prepararEdicion(activo,{idArticulo:101,cambios:{idEstado:2}},{estado:baja});
  assert.equal(p.propuesto.idEstado,2);
  assert.equal(p.sinCambios,false);
  assert.deepEqual(p.body.tarifa,activo.tarifa);
  assert.throws(()=>prepararEdicion(activo,{idArticulo:101,cambios:{idEstado:2}}));
  assert.throws(()=>prepararEdicion(activo,{idArticulo:101,cambios:{idEstado:2,pvp1Centimos:100}},{estado:baja}));
  const inactivo={...activo,estado:baja};
  assert.throws(()=>prepararEdicion(inactivo,{idArticulo:101,cambios:{descripcion:'Otro'}}));
  const q=prepararEdicion(inactivo,{idArticulo:101,cambios:{idEstado:1}},{estado:activo.estado});
  assert.equal(q.propuesto.idEstado,1);
});
