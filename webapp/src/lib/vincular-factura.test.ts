import {
  esRecibida,
  puntuarCandidato,
  sugerirCandidatos,
  matchRecibidaQuery,
  deriveProveedores,
  type GastoParaVincular,
} from './vincular-factura';
import type { CfdiEntry } from './cfdi';

function cfdi(overrides: Partial<CfdiEntry> = {}): CfdiEntry {
  return {
    uuid: 'u-1',
    emisorNombre: 'CADENA COMERCIAL OXXO',
    receptorNombre: null,
    emisorRfc: 'CCO8605231N4',
    receptorRfc: 'XAXX010101000',
    serie: null,
    folio: null,
    fecha: '2024-01-15T10:30:00',
    total: 500,
    tipoDeComprobante: 'I',
    metodoPago: 'PUE',
    tipo: 'recibidos',
    requestKey: 'XAXX010101000_2024-01-01_2024-01-31',
    ...overrides,
  };
}

const gasto: GastoParaVincular = {
  monto: 500,
  proveedorNombre: 'Oxxo',
};

describe('esRecibida', () => {
  it('recibidos es recibida; emitidos no', () => {
    expect(esRecibida(cfdi())).toBe(true);
    expect(esRecibida(cfdi({ tipo: 'emitidos' }))).toBe(false);
  });
});

describe('puntuarCandidato', () => {
  it('monto exacto + nombre matchean (3 + 1)', () => {
    expect(puntuarCandidato(gasto, cfdi())).toBe(4);
  });

  it('RFC exacto pesa más que el resto', () => {
    expect(puntuarCandidato({ monto: 500, proveedorRfc: 'CCO8605231N4' }, cfdi())).toBe(8);
  });

  it('monto distinto sin nombre → 0 (no es candidata)', () => {
    expect(puntuarCandidato(gasto, cfdi({ total: 999, emisorNombre: 'OTRO' }))).toBe(0);
  });

  it('emitido nunca puntúa', () => {
    expect(puntuarCandidato(gasto, cfdi({ tipo: 'emitidos' }))).toBe(0);
  });
});

describe('sugerirCandidatos', () => {
  it('ordena por puntaje desc y omite los que no matchean', () => {
    const exacto = cfdi({ uuid: 'exacto', total: 500, emisorNombre: 'OXXO' });
    const soloNombre = cfdi({ uuid: 'nombre', total: 999, emisorNombre: 'Tienda OXXO' });
    const irrelevante = cfdi({ uuid: 'irrel', total: 1, emisorNombre: 'NADA QUE VER', emisorRfc: 'XXX000000000' });
    const result = sugerirCandidatos(
      { monto: 500, proveedorNombre: 'Oxxo' },
      [irrelevante, soloNombre, exacto],
    );
    // exacto (monto 3 + nombre 1) > soloNombre (nombre 1); irrelevante omitido.
    expect(result.map((c) => c.uuid)).toEqual(['exacto', 'nombre']);
  });
});

describe('matchRecibidaQuery', () => {
  it('matchea por nombre de emisor, caso-insensitive', () => {
    expect(matchRecibidaQuery(cfdi(), 'oxxo')).toBe(true);
    expect(matchRecibidaQuery(cfdi(), 'otro')).toBe(false);
  });

  it('query vacío matchea todo', () => {
    expect(matchRecibidaQuery(cfdi(), '')).toBe(true);
  });

  it('matchea por UUID', () => {
    expect(matchRecibidaQuery(cfdi({ uuid: 'abc-123' }), 'abc-123')).toBe(true);
  });
});

describe('deriveProveedores', () => {
  it('deduplica por RFC y conserva el primer nombre no-nulo', () => {
    const result = deriveProveedores([
      cfdi({ emisorRfc: 'AAA010101AAA', emisorNombre: 'Acme SA' }),
      cfdi({ emisorRfc: 'AAA010101AAA', emisorNombre: null }),
      cfdi({ emisorRfc: 'AAA010101AAA', emisorNombre: 'Acme SA de CV' }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ rfc: 'AAA010101AAA', nombre: 'Acme SA' });
  });

  it('ordena por nombre y omite emitidos y RFCs vacíos', () => {
    const result = deriveProveedores([
      cfdi({ emisorRfc: 'BBB010101BBB', emisorNombre: 'Zeta' }),
      cfdi({ emisorRfc: 'AAA010101AAA', emisorNombre: 'Alfa' }),
      cfdi({ emisorRfc: 'CCC010101CCC', emisorNombre: null }),
      cfdi({ emisorRfc: 'DDD010101DDD', emisorNombre: 'Omitido', tipo: 'emitidos' }),
      cfdi({ emisorRfc: '   ', emisorNombre: 'Sin RFC' }),
    ]);
    expect(result.map((p) => p.rfc)).toEqual(['AAA010101AAA', 'CCC010101CCC', 'BBB010101BBB']);
  });
});
