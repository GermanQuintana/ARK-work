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
