import { matchesFacturaDirection, type CfdiEntry } from './cfdi';

function entry(overrides: Partial<CfdiEntry> = {}): CfdiEntry {
  return {
    uuid: 'u-1',
    emisorNombre: null,
    receptorNombre: null,
    emisorRfc: 'AAA010101AAA',
    receptorRfc: 'XAXX010101000',
    serie: null,
    folio: null,
    fecha: '2024-01-15T10:30:00',
    total: 100,
    tipoDeComprobante: 'I',
    tipo: 'emitidos',
    metodoPago: null,
    requestKey: 'AAA010101AAA_2024-01-01_2024-01-31',
    ...overrides,
  };
}

describe('matchesFacturaDirection', () => {
  it('todas: matchea cualquier factura', () => {
    expect(matchesFacturaDirection(entry(), 'todas')).toBe(true);
    expect(matchesFacturaDirection(entry({ tipo: 'recibidos' }), 'todas')).toBe(true);
  });

  it('recibidas: excluye las emitidas', () => {
    expect(matchesFacturaDirection(entry({ tipo: 'recibidos' }), 'recibidas')).toBe(true);
    expect(matchesFacturaDirection(entry({ tipo: 'emitidos' }), 'recibidas')).toBe(false);
  });

  it('emitidas: solo las emitidas', () => {
    expect(matchesFacturaDirection(entry({ tipo: 'emitidos' }), 'emitidas')).toBe(true);
    expect(matchesFacturaDirection(entry({ tipo: 'recibidos' }), 'emitidas')).toBe(false);
  });

  it('pendientes: solo emitidas PPD (excluye PUE y recibidas)', () => {
    expect(
      matchesFacturaDirection(entry({ tipo: 'emitidos', metodoPago: 'PPD' }), 'pendientes'),
    ).toBe(true);
    expect(
      matchesFacturaDirection(entry({ tipo: 'emitidos', metodoPago: 'PUE' }), 'pendientes'),
    ).toBe(false);
    expect(
      matchesFacturaDirection(entry({ tipo: 'recibidos', metodoPago: 'PPD' }), 'pendientes'),
    ).toBe(false);
  });
});
