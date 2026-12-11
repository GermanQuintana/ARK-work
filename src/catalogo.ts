// Cálculo de catálogo sin acceso a ARK. Importes de entrada en céntimos,
// porcentajes en puntos básicos (100 = 1 %). Aritmética racional exacta.
export type PoliticaTarifa =
  | { modo: 'no_modificar' }
  | { modo: 'margen'; margenBp: number; pasoBiCentimos: number }
  | { modo: 'pvp_final'; pvpCentimos: number }
  | { modo: 'coste_neto' | 'coste_bruto'; pasoBiCentimos: number }
  | { modo: 'margen_final'; margenBp: number; pasoFinalCentimos: number }
  | { modo: 'variacion_porcentaje'; pvpAnteriorCentimos: number; variacionBp: number; pasoFinalCentimos: number }
  | { modo: 'variacion_importe'; pvpAnteriorCentimos: number; incrementoCentimos: number; pasoFinalCentimos: number };

export interface EntradaTarifas {
  costeCompraCentimos: number;
  portesCompraCentimos: number;
  unidadesVentaPorCompra: number;
  descuentosBp: number[];
  baseMargen: 'bruto' | 'neto';
  ivaVentaBp: number;
  tarifas: [PoliticaTarifa, PoliticaTarifa, PoliticaTarifa];
}

const BP = 10000n;
function entero(n: number, min: number, max: number, campo: string): bigint {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error('Valor no válido: ' + campo);
  return BigInt(n);
}
function techo(n: bigint, d: bigint): bigint {
  if (n < 0n || d <= 0n) throw new Error('División no válida.');
  return (n + d - 1n) / d;
}
function cercano(n: bigint, d: bigint): bigint {
  if (n < 0n || d <= 0n) throw new Error('División no válida.');
  return (2n * n + d) / (2n * d);
}
function seguro(n: bigint): number {
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < 0n) throw new Error('Importe fuera de rango.');
  return Number(n);
}

export function calcularTarifas(a: EntradaTarifas) {
  const coste = entero(a.costeCompraCentimos, 0, 1000000000, 'costeCompraCentimos');
  const portes = entero(a.portesCompraCentimos, 0, 1000000000, 'portesCompraCentimos');
  const unidades = entero(a.unidadesVentaPorCompra, 1, 1000000, 'unidadesVentaPorCompra');
  const iva = entero(a.ivaVentaBp, 0, 10000, 'ivaVentaBp');
  if (a.descuentosBp.length > 5 || a.tarifas.length !== 3 ||
      !['bruto', 'neto'].includes(a.baseMargen)) throw new Error('Política de cálculo no válida.');
  // El porte imputado a la unidad de compra no se descuenta.
  let netoN = coste, netoD = 1n;
  for (const descuento of a.descuentosBp) {
    netoN *= BP - entero(descuento, 0, 10000, 'descuento');
    netoD *= BP;
  }
  netoN += portes * netoD;
  netoD *= unidades;
  const brutoN = coste + portes, brutoD = unidades;
  const [cN, cD] = a.baseMargen === 'neto' ? [netoN, netoD] : [brutoN, brutoD];
  // Los importes de coste pueden tener fracciones de céntimo; no se redondean
  // antes de calcular el PVP. El cociente se devuelve también como aproximación.
  const margen = (bi: bigint, n: bigint, d: bigint) =>
    bi === 0n ? null : Number(((bi * d - n) * 10000n) / (bi * d)) / 100;
  const resultados = a.tarifas.map((p, i) => {
    const tarifa = i + 1;
    if (p.modo === 'no_modificar') return { tarifa, modo: p.modo, modificar: false };
    let bi: bigint;
    let objetivoFinal: bigint | null = null;
    if (p.modo === 'pvp_final') {
      objetivoFinal = entero(p.pvpCentimos, 0, 1000000000, 'pvpCentimos');
      bi = cercano(objetivoFinal * BP, BP + iva);
    } else if (p.modo === 'margen_final' || p.modo === 'variacion_porcentaje' || p.modo === 'variacion_importe') {
      const paso = entero(p.pasoFinalCentimos, 1, 100, 'pasoFinalCentimos');
      if (p.modo === 'margen_final') {
        const m = entero(p.margenBp, -100000, 9999, 'margenBp');
        if (cN === 0n) throw new Error('Coste cero: no se puede conservar un margen fiable.');
        objetivoFinal = techo(cN * (BP + iva), cD * (BP - m) * paso) * paso;
      } else {
        const anterior = entero(p.pvpAnteriorCentimos, 0, 1000000000, 'pvpAnteriorCentimos');
        if (p.modo === 'variacion_porcentaje') {
          const cambio = entero(p.variacionBp, -10000, 100000, 'variacionBp');
          objetivoFinal = techo(anterior * (BP + cambio), BP * paso) * paso;
        } else {
          const cambio = entero(p.incrementoCentimos, -1000000000, 1000000000, 'incrementoCentimos');
          objetivoFinal = techo(anterior + cambio, paso) * paso;
        }
      }
      bi = cercano(objetivoFinal * BP, BP + iva);
    } else {
      const paso = entero(p.pasoBiCentimos, 1, 100, 'pasoBiCentimos');
      if (p.modo === 'coste_neto') {
        bi = techo(netoN, netoD * paso) * paso;
      } else if (p.modo === 'coste_bruto') {
        bi = techo(brutoN, brutoD * paso) * paso;
      } else if (p.modo === 'margen') {
        const m = entero(p.margenBp, -100000, 9999, 'margenBp');
        if (cN === 0n) throw new Error('Coste cero: no se puede conservar un margen fiable.');
        bi = techo(cN * BP, cD * (BP - m) * paso) * paso;
      } else {
        throw new Error('Modo de tarifa no válido.');
      }
    }
    const final = cercano(bi * (BP + iva), BP);
    const incidencias: string[] = [];
    if (objetivoFinal !== null && final !== objetivoFinal)
      incidencias.push('El PVP final solicitado no es representable exactamente con BI de dos decimales; revisar antes de aplicar.');
    if (cN === 0n) incidencias.push('Coste cero: revisar el origen; margen no fiable.');
    const margenNeto = margen(bi, netoN, netoD);
    if (p.modo === 'coste_neto' || p.modo === 'coste_bruto') {
      const [n,d] = p.modo === 'coste_neto' ? [netoN,netoD] : [brutoN,brutoD];
      if (bi === 0n || (bi*d-n)*BP > 200n*bi*d)
        incidencias.push('Tarifa a coste: margen indefinido o superior al 2 % sobre la base elegida tras redondeo.');
    }
    if (p.modo === 'margen_final' && (bi === 0n || (bi*cD-cN)*BP < BigInt(p.margenBp)*bi*cD))
      incidencias.push('La BI redondeada no alcanza el margen solicitado; revisar antes de aplicar.');
    return { tarifa, modo: p.modo, modificar: true, biCentimos: seguro(bi),
      pvpFinalCentimos: seguro(final), objetivoFinalCentimos: objetivoFinal === null ? null : seguro(objetivoFinal),
      requiereRevision: incidencias.length > 0, margenBrutoSobreVentaPct: cN === 0n ? null : margen(bi,cN,cD),
      margenSobreVentaConCosteNetoPct: netoN === 0n ? null : margenNeto,
      incidencias };
  });
  return { propuesta: true, guardado: false, baseMargen: a.baseMargen,
    costeCompraCentimos: a.costeCompraCentimos, portesCompraCentimos: a.portesCompraCentimos,
    costeBrutoVentaCentimos: Number(brutoN) / Number(brutoD),
    costeNetoVentaCentimos: Number(netoN) / Number(netoD),
    resultados, nota: 'Cálculo sin escritura. Confirmar unidades, IVA, coste y precisión de ARK antes de aplicar.' };
}
