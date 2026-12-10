import { esMontoPositivo, mensajeErrorEmision } from './validar-factura';

describe('esMontoPositivo', () => {
  it.each(['1', '1.5', '0.01', '100', '1000.25'])('acepta %s', (v) => {
    expect(esMontoPositivo(v)).toBe(true);
  });

  it.each(['0', '-1', '-0.5', '', '   ', 'abc', 'NaN', 'Infinity', '1e999'])(
    'rechaza %j',
    (v) => {
      expect(esMontoPositivo(v)).toBe(false);
    },
  );
});

describe('mensajeErrorEmision', () => {
  it('exige un cliente antes que cualquier otro error', () => {
    expect(
      mensajeErrorEmision({
        selected: false,
        descripcion: '',
        cantidad: '-2',
        valorUnitario: '-50',
      }),
    ).toBe('Elige un cliente antes de facturar.');
  });

  it('exige una descripción no vacía (recorta whitespace)', () => {
    expect(
      mensajeErrorEmision({
        selected: true,
        descripcion: '   ',
        cantidad: '1',
        valorUnitario: '100',
      }),
    ).toBe('Completa la descripción del concepto.');
  });

  it('rechaza una cantidad negativa', () => {
    expect(
      mensajeErrorEmision({
        selected: true,
        descripcion: 'Servicio',
        cantidad: '-2',
        valorUnitario: '100',
      }),
    ).toBe('La cantidad y el valor unitario deben ser números mayores a cero.');
  });

  it('rechaza un valor unitario negativo', () => {
    expect(
      mensajeErrorEmision({
        selected: true,
        descripcion: 'Servicio',
        cantidad: '1',
        valorUnitario: '-100',
      }),
    ).toBe('La cantidad y el valor unitario deben ser números mayores a cero.');
  });

  it('rechaza cantidad y valor negativos a la vez (producto positivo, sin sentido)', () => {
    expect(
      mensajeErrorEmision({
        selected: true,
        descripcion: 'Servicio',
        cantidad: '-2',
        valorUnitario: '-50',
      }),
    ).toBe('La cantidad y el valor unitario deben ser números mayores a cero.');
  });

  it('rechaza cero y valores no numéricos', () => {
    expect(
      mensajeErrorEmision({
        selected: true,
        descripcion: 'Servicio',
        cantidad: '0',
        valorUnitario: '100',
      }),
    ).toBe('La cantidad y el valor unitario deben ser números mayores a cero.');
    expect(
      mensajeErrorEmision({
        selected: true,
        descripcion: 'Servicio',
        cantidad: '1',
        valorUnitario: 'abc',
      }),
    ).toBe('La cantidad y el valor unitario deben ser números mayores a cero.');
  });

  it('devuelve null cuando todo es válido', () => {
    expect(
      mensajeErrorEmision({
        selected: true,
        descripcion: 'Servicio de desarrollo',
        cantidad: '1',
        valorUnitario: '100',
      }),
    ).toBeNull();
  });
});
