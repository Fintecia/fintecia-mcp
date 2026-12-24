import {
  currentMonthKey,
  currentQuarterKey,
  currentYearKey,
  previousPeriodKey,
  periodGranularity,
  periodLabel,
  periodPresets,
  periodTriggerLabel,
  periodRange,
  inRange,
} from './period';

describe('current keys', () => {
  // Fija el instante en Mexico City: usa Date.UTC con el offset MX (-6).
  // 2026-12-23T12:00:00Z = 2026-12-23 06:00 MX.
  const now = new Date('2026-12-23T18:00:00Z'); // 12:00 MX

  it('currentMonthKey = YYYY-MM', () => {
    expect(currentMonthKey(now)).toBe('2026-12');
  });

  it('currentQuarterKey = YYYY-Qn', () => {
    expect(currentQuarterKey(now)).toBe('2026-Q4');
  });

  it('currentYearKey = YYYY', () => {
    expect(currentYearKey(now)).toBe('2026');
  });
});

describe('previousPeriodKey', () => {
  it('mes → mes anterior, con rollover de año', () => {
    expect(previousPeriodKey('2026-12')).toBe('2026-11');
    expect(previousPeriodKey('2026-01')).toBe('2025-12');
  });

  it('trimestre → trimestre anterior, con rollover de año', () => {
    expect(previousPeriodKey('2026-Q4')).toBe('2026-Q3');
    expect(previousPeriodKey('2026-Q1')).toBe('2025-Q4');
  });

  it('año → año anterior', () => {
    expect(previousPeriodKey('2026')).toBe('2025');
  });

  it('rechaza periodKey inválido', () => {
    expect(() => previousPeriodKey('foo')).toThrow(/unsupported_period_key/);
  });
});

describe('periodGranularity', () => {
  it('clasifica mes/trimestre/año', () => {
    expect(periodGranularity('2026-12')).toBe('month');
    expect(periodGranularity('2026-Q4')).toBe('quarter');
    expect(periodGranularity('2026')).toBe('year');
  });

  it('rechaza inválido', () => {
    expect(() => periodGranularity('x')).toThrow(/unsupported_period_key/);
  });
});

describe('periodLabel', () => {
  it('mes', () => {
    expect(periodLabel('2026-12')).toBe('diciembre 2026');
    expect(periodLabel('2026-01')).toBe('enero 2026');
  });

  it('trimestre', () => {
    expect(periodLabel('2026-Q4')).toBe('T4 2026');
  });

  it('año', () => {
    expect(periodLabel('2026')).toBe('2026');
  });
});

describe('periodPresets', () => {
  it('devuelve 6 presets: mes/trimestre/año + anteriores', () => {
    const now = new Date('2026-12-23T18:00:00Z');
    const presets = periodPresets(now);
    expect(presets).toHaveLength(6);
    expect(presets.map((p) => p.value)).toEqual([
      '2026-12',
      '2026-Q4',
      '2026',
      '2026-11',
      '2026-Q3',
      '2025',
    ]);
  });
});

describe('periodTriggerLabel', () => {
  it('usa periodLabel', () => {
    expect(periodTriggerLabel('2026-Q4')).toBe('T4 2026');
  });
});

describe('periodRange', () => {
  it('mes: día 1 a último día (feb 2024 bisiesto = 29)', () => {
    expect(periodRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodRange('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(periodRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('2026-04')).toEqual({ from: '2026-04-01', to: '2026-04-30' });
  });

  it('trimestre: primer día del primer mes a último día del último mes', () => {
    expect(periodRange('2026-Q4')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(periodRange('2026-Q1')).toEqual({ from: '2026-01-01', to: '2026-03-31' });
  });

  it('año: 1-ene a 31-dic', () => {
    expect(periodRange('2026')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('rechaza periodKey inválido', () => {
    expect(() => periodRange('foo')).toThrow(/unsupported_period_key/);
  });
});

describe('inRange', () => {
  const feb2026 = { from: '2026-02-01', to: '2026-02-28' };

  it('fecha dentro del rango', () => {
    expect(inRange('2026-02-15T10:30:00', feb2026)).toBe(true);
    expect(inRange('2026-02-01', feb2026)).toBe(true);
    expect(inRange('2026-02-28', feb2026)).toBe(true);
  });

  it('fecha fuera del rango', () => {
    expect(inRange('2026-01-31', feb2026)).toBe(false);
    expect(inRange('2026-03-01', feb2026)).toBe(false);
  });

  it('fecha vacía/malformada nunca matchea', () => {
    expect(inRange(null, feb2026)).toBe(false);
    expect(inRange('', feb2026)).toBe(false);
    expect(inRange('no-es-fecha', feb2026)).toBe(false);
  });
});
