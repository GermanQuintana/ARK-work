import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularTarifas } from '../dist/catalogo.js';

const entrada = {
  costeCompraCentimos: 1200, portesCompraCentimos: 30,
  unidadesVentaPorCompra: 3, descuentosBp: [1000],
  baseMargen: 'neto', ivaVentaBp: 2100,
  tarifas: [{modo:'margen', margenBp:3000,pasoBiCentimos:1},
    {modo:'coste_neto',pasoBiCentimos:1},{modo:'no_modificar'}],
};

test('separa coste bruto y neto, unidades, IVA y tarifas independientes', () => {
  const r = calcularTarifas(entrada);
  assert.equal(r.guardado,false);
  assert.equal(r.costeBrutoVentaCentimos,410);
  assert.equal(r.costeNetoVentaCentimos,370);
  assert.equal(r.resultados[0].biCentimos,529);
  assert.equal(r.resultados[0].pvpFinalCentimos,640);
  assert.equal(r.resultados[1].biCentimos,370);
  assert.equal(r.resultados[1].pvpFinalCentimos,448);
  assert.equal(r.resultados[2].modificar,false);
});
test('descuentos sucesivos y coste fraccionario sin redondeo prematuro', () => {
  const r = calcularTarifas({...entrada,costeCompraCentimos:1000,portesCompraCentimos:0,
    unidadesVentaPorCompra:3,descuentosBp:[1000,1000]});
  assert.equal(r.costeNetoVentaCentimos,270);
  assert.equal(r.resultados[0].biCentimos,386);
  const a = calcularTarifas({...entrada,costeCompraCentimos:100,portesCompraCentimos:0,
    descuentosBp:[],unidadesVentaPorCompra:3});
  assert.equal(a.resultados[1].biCentimos,34);
});
test('base de margen bruto elegida por el usuario y paso de redondeo', () => {
  const r = calcularTarifas({...entrada,baseMargen:'bruto',
    tarifas:[{modo:'margen',margenBp:3000,pasoBiCentimos:10},
      {modo:'coste_neto',pasoBiCentimos:10},{modo:'no_modificar'}]});
  assert.equal(r.resultados[0].biCentimos,590);
  assert.equal(r.resultados[1].biCentimos,370);
});
test('respeta PVP final explícito y advierte si no es representable', () => {
  const r = calcularTarifas({...entrada,tarifas:[{modo:'pvp_final',pvpCentimos:999},
    {modo:'pvp_final',pvpCentimos:3},{modo:'no_modificar'}]});
  assert.equal(r.resultados[0].pvpFinalCentimos,999);
  assert.equal(r.resultados[0].incidencias.length,0);
  assert.notEqual(r.resultados[1].pvpFinalCentimos,3);
  assert.equal(r.resultados[1].incidencias.length,1);
});
test('rechaza unidades cero, descuento inválido, margen 100% y coste cero', () => {
  assert.throws(()=>calcularTarifas({...entrada,unidadesVentaPorCompra:0}));
  assert.throws(()=>calcularTarifas({...entrada,descuentosBp:[10001]}));
  assert.throws(()=>calcularTarifas({...entrada,tarifas:[{modo:'margen',margenBp:10000,pasoBiCentimos:1},...entrada.tarifas.slice(1)]}));
  assert.throws(()=>calcularTarifas({...entrada,costeCompraCentimos:0,portesCompraCentimos:0}));
});
test('avisa cuando el redondeo de personal excede margen del 2%', () => {
  const r = calcularTarifas({...entrada,costeCompraCentimos:1,portesCompraCentimos:0,
    descuentosBp:[],unidadesVentaPorCompra:1,tarifas:[{modo:'no_modificar'},
      {modo:'coste_neto',pasoBiCentimos:10},{modo:'no_modificar'}]});
  assert.equal(r.resultados[1].biCentimos,10);
  assert.equal(r.resultados[1].incidencias.length,1);
});

test('tarifa de personal sobre coste antes de descuentos cuando se elige expresamente', () => {
  const r = calcularTarifas({...entrada,tarifas:[{modo:'no_modificar'},
    {modo:'coste_bruto',pasoBiCentimos:1},{modo:'no_modificar'}]});
  assert.equal(r.resultados[1].biCentimos,410);
  assert.equal(r.resultados[1].pvpFinalCentimos,496);
  assert.equal(r.resultados[1].requiereRevision,false);
});
test('redondeo del PVP final al décimo superior y margen objetivo', () => {
  const r = calcularTarifas({...entrada,tarifas:[{modo:'margen_final',margenBp:3000,pasoFinalCentimos:10},
    {modo:'no_modificar'},{modo:'no_modificar'}]});
  assert.equal(r.resultados[0].objetivoFinalCentimos,640);
  assert.equal(r.resultados[0].pvpFinalCentimos,640);
  assert.equal(r.resultados[0].biCentimos,529);
  assert.equal(r.resultados[0].requiereRevision,false);
});
test('aumentos y reducciones de PVP final anterior con redondeo explícito', () => {
  const r = calcularTarifas({...entrada,tarifas:[
    {modo:'variacion_porcentaje',pvpAnteriorCentimos:1001,variacionBp:500,pasoFinalCentimos:10},
    {modo:'variacion_importe',pvpAnteriorCentimos:1000,incrementoCentimos:-50,pasoFinalCentimos:10},
    {modo:'no_modificar'}]});
  assert.equal(r.resultados[0].objetivoFinalCentimos,1060);
  assert.equal(r.resultados[1].objetivoFinalCentimos,950);
  assert.throws(()=>calcularTarifas({...entrada,tarifas:[{modo:'variacion_importe',pvpAnteriorCentimos:100,incrementoCentimos:-101,pasoFinalCentimos:10},...entrada.tarifas.slice(1)]}));
});
test('distingue el PVP objetivo del representable y obliga a revisar', () => {
  const r = calcularTarifas({...entrada,tarifas:[
    {modo:'pvp_final',pvpCentimos:3},{modo:'no_modificar'},{modo:'no_modificar'}]});
  assert.equal(r.resultados[0].objetivoFinalCentimos,3);
  assert.equal(r.resultados[0].requiereRevision,true);
});

test('consulta agrupada EAN conserva ceros y detiene tanda ante autorización insuficiente', async () => {
  const {registerCatalogoTools} = await import('../dist/catalogoTools.js');
  const {ArkError} = await import('../dist/arkClient.js');
  const tools = new Map(), llamadas = [];
  const server = {registerTool(name, config, handler) { tools.set(name, {config,handler}); }};
  const client = {async get(path, query) {
    llamadas.push({path,query});
    if (query.codigoEAN === '003') throw new ArkError('denegado',403);
    return query.codigoEAN === '001' ? {id:123,codigoEAN:'001'} : null;
  }};
  registerCatalogoTools(server,client);
  const respuesta = await tools.get('ark_fichas_articulos_por_ean').handler({codigosEAN:['001','002','003','004']});
  const data = JSON.parse(respuesta.content[0].text);
  assert.deepEqual(data.consultados.map(x=>x.estado),['respuesta_recibida','sin_datos','error','no_consultado']);
  assert.equal(llamadas.length,3);
  assert.ok(llamadas.every(x=>x.path === '/articulos/findArticuloByCodigoEAN'));
  assert.equal(llamadas[0].query.codigoEAN,'001');
  const duplicado=await tools.get('ark_fichas_articulos_por_ean').handler({codigosEAN:['001','001']});
  assert.equal(duplicado.isError,true);
  assert.equal(llamadas.length,3);
});
test('la propuesta MCP de tarifas no consulta ni escribe en ARK', async () => {
  const {registerCatalogoTools} = await import('../dist/catalogoTools.js');
  const tools = new Map();
  registerCatalogoTools({registerTool(name,config,handler){tools.set(name,{config,handler});}},
    new Proxy({}, {get(){throw new Error('No debe acceder al cliente ARK');}}));
  const handler=tools.get('ark_preparar_tarifas').handler;
  const r=JSON.parse((await handler({filas:[{referencia:'A',...entrada},
    {referencia:'B',...entrada,unidadesVentaPorCompra:0}]})).content[0].text);
  assert.equal(r.guardado,false);
  assert.equal(r.resultados[0].resultados[0].biCentimos,529);
  assert.equal(r.resultados[1].guardado,false);
  assert.ok(r.resultados[1].error);
  assert.equal((await handler({filas:[{referencia:'A',...entrada},{referencia:'A',...entrada}]})).isError,true);
});

test('ficha por ID verificado: conserva precios y versiones, omite datos privados anidados', async () => {
  const {registerCatalogoTools} = await import('../dist/catalogoTools.js');
  const tools = new Map(), llamadas = [];
  const articulo = {
    id: 101, version: 7, codigo: 12345, codigoEAN:'00001',
    descripcion:'Artículo ficticio', descripcionExterna:'Servicio ficticio',
    unidadesVenta:3, ultimoPrecioCompra:30, precioMedioCompra:25,
    tipoGravamenCompra:{id:2,tasaGravamen:0.1},
    tipoGravamenVenta:{id:1,tasaGravamen:0.21},
    tarifa:{id:101,version:4,pvp1:15.73,pvpBI1:13,margen1:0.2308,pvp2:12.1,pvpBI2:10,pvp3:0,pvpBI3:0},
    proveedor:{id:4,nombre:'Proveedor ficticio',observaciones:'SECRETO_SINTETICO',datosContacto:{email:'privado@example.invalid'},saldo:100},
    observaciones:'NOTA_SINTETICA', recordatorios:[{message:'PRIVADO'}],
  };
  registerCatalogoTools({registerTool(name,config,handler){tools.set(name,{config,handler});}},
    {async get(path){llamadas.push(path);return articulo;}});
  const result=await tools.get('ark_ficha_articulo').handler({idArticulo:101});
  const data=JSON.parse(result.content[0].text);
  assert.deepEqual(llamadas,['/articulos/101']);
  assert.equal(data.version,7);
  assert.equal(data.tarifa.version,4);
  assert.equal(data.tarifa.pvpBI1,13);
  assert.equal(data.tipoGravamenCompra.tasaGravamen,0.1);
  assert.equal(data.tipoGravamenVenta.tasaGravamen,0.21);
  assert.deepEqual(data.proveedor,{id:4,nombre:'Proveedor ficticio'});
  assert.ok(!result.content[0].text.includes('SECRETO_SINTETICO'));
  assert.ok(!result.content[0].text.includes('NOTA_SINTETICA'));
  assert.ok(!result.content[0].text.includes('PRIVADO'));
  assert.equal((await tools.get('ark_ficha_articulo').handler({idArticulo:102})).isError,true);
  const ean=await tools.get('ark_fichas_articulos_por_ean').handler({codigosEAN:['00001']});
  assert.ok(!ean.content[0].text.includes('SECRETO_SINTETICO'));
});

test('compras por artículo: conserva precio y descuento sin recalcular y excluye otros campos', async () => {
  const {registerCatalogoTools} = await import('../dist/catalogoTools.js');
  const tools = new Map(), llamadas = [];
  let respuesta = [{nombreProveedor:'Proveedor ficticio',precio:18.1234,porcentajeDescuento:0.35,
    fecha:'2026-01-02T10:00:00Z',observaciones:'SECRETO_SINTETICO'}];
  registerCatalogoTools({registerTool(name,config,handler){tools.set(name,{config,handler});}},
    {async get(path,query){llamadas.push({path,query});return respuesta;}});
  const tool=tools.get('ark_compras_proveedor_articulo').handler;
  const r=await tool({idArticulo:101});
  assert.deepEqual(llamadas,[{path:'/articulos/findComprasProveedorArticulo',query:{idArticulo:101}}]);
  const data=JSON.parse(r.content[0].text);
  assert.equal(data.total,1);
  assert.deepEqual(data.registros,[{nombreProveedor:'Proveedor ficticio',precio:18.1234,
    porcentajeDescuento:0.35,fecha:'2026-01-02T10:00:00Z'}]);
  assert.ok(!r.content[0].text.includes('SECRETO_SINTETICO'));
  respuesta=[];
  assert.equal(JSON.parse((await tool({idArticulo:101})).content[0].text).total,0);
  respuesta={error:'inesperado'};
  assert.equal((await tool({idArticulo:101})).isError,true);
});

test('MCP publica tarifas como array homogéneo y valida internamente cada modo', async () => {
  const {McpServer}=await import('@modelcontextprotocol/sdk/server/mcp.js');
  const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');
  const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');
  const {registerCatalogoTools}=await import('../dist/catalogoTools.js');
  const server=new McpServer({name:'catalogo-test',version:'1'});
  registerCatalogoTools(server,new Proxy({}, {get(){throw new Error('No debe acceder a ARK');}}));
  const [a,b]=InMemoryTransport.createLinkedPair();
  const client=new Client({name:'schema-test',version:'1'});
  await server.connect(a);await client.connect(b);
  try {
    const {tools}=await client.listTools();
    const schema=tools.find(t=>t.name==='ark_preparar_tarifas').inputSchema;
    const tarifas=schema.properties.filas.items.properties.tarifas;
    assert.equal(tarifas.type,'array');
    assert.equal(tarifas.items.type,'object');
    assert.equal(tarifas.minItems,3);
    assert.equal(tarifas.maxItems,3);
    function comprobar(x){
      if(x===null||typeof x!=='object')return;
      for(const [k,v] of Object.entries(x)){
        assert.ok(!['oneOf','anyOf','allOf','prefixItems','discriminator'].includes(k),'Esquema complejo: '+k);
        comprobar(v);
      }
    }
    comprobar(schema);
    const call=async tarifas=>JSON.parse((await client.callTool({name:'ark_preparar_tarifas',arguments:{filas:[{referencia:'A',...entrada,tarifas}]}})).content[0].text);
    const result=await call(entrada.tarifas);
    assert.equal(result.resultados[0].resultados[0].biCentimos,529);
    assert.equal(result.guardado,false);
    for(const invalid of [
      [{modo:'margen',pasoBiCentimos:1},...entrada.tarifas.slice(1)],
      [{modo:'margen',margenBp:10000,pasoBiCentimos:1},...entrada.tarifas.slice(1)],
      [{modo:'no_modificar',pvpCentimos:100},...entrada.tarifas.slice(1)]
    ]) {
      const r=await call(invalid);
      assert.ok(r.resultados[0].error);
      assert.equal(r.resultados[0].guardado,false);
    }
  }finally{await client.close();await server.close();}
});
