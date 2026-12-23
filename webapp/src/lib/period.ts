/**
 * Periodo fiscal (mes / trimestre / año) — helpers puros.
 *
 * El backend ya materializa estados financieros por `periodKey` en tres
 * granularidades (`YYYY`, `YYYY-Qn`, `YYYY-MM`) y `loadDashboardSummary`
 * acepta ese `periodKey`. Acá solo se DERIVA el periodKey a pedir y su label
 * humano. Sin I/O.
 *
 * Fuso: America/Mexico_City (mismo criterio que el backend `resolvePeriodKey`).
 */

const TIME_ZONE = 'America/Mexico_City';

export type PeriodGranularity = 'month' | 'quarter' | 'year';

export interface PeriodOption {
  value: string; // periodKey: YYYY | YYYY-Qn | YYYY-MM
  label: string;
}

/** Mes local (1-12) en Mexico City para el instante dado. */
function localMonth(now: Date): number {
  const m = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    month: 'numeric',
  }).format(now);
  return Number(m);
}

/** Año local en Mexico City para el instante dado. */
function localYear(now: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric' }).format(now),
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** periodKey del mes actual `YYYY-MM`. */
export function currentMonthKey(now: Date = new Date()): string {
  return `${localYear(now)}-${pad2(localMonth(now))}`;
}

/** periodKey del trimestre actual `YYYY-Qn`. */
export function currentQuarterKey(now: Date = new Date()): string {
  const q = Math.floor((localMonth(now) - 1) / 3) + 1;
  return `${localYear(now)}-Q${q}`;
}

/** periodKey del año actual `YYYY`. */
export function currentYearKey(now: Date = new Date()): string {
  return `${localYear(now)}`;
}

/** Periodo anterior de un `periodKey` (mes / trimestre / año). */
export function previousPeriodKey(periodKey: string): string {
  const month = /^(\d{4})-(\d{2})$/.exec(periodKey);
  if (month) {
    let y = Number(month[1]);
    let m = Number(month[2]);
    if (m === 1) {
      y -= 1;
      m = 12;
    } else {
      m -= 1;
    }
    return `${y}-${pad2(m)}`;
  }
  const quarter = /^(\d{4})-Q([1-4])$/.exec(periodKey);
  if (quarter) {
    let y = Number(quarter[1]);
    let q = Number(quarter[2]);
    if (q === 1) {
      y -= 1;
      q = 4;
    } else {
      q -= 1;
    }
    return `${y}-Q${q}`;
  }
  if (/^\d{4}$/.test(periodKey)) {
    return `${Number(periodKey) - 1}`;
  }
  throw new Error(`unsupported_period_key: ${periodKey}`);
}

/** Granularidad de un `periodKey`. */
export function periodGranularity(periodKey: string): PeriodGranularity {
  if (/^\d{4}-\d{2}$/.test(periodKey)) return 'month';
  if (/^\d{4}-Q[1-4]$/.test(periodKey)) return 'quarter';
  if (/^\d{4}$/.test(periodKey)) return 'year';
  throw new Error(`unsupported_period_key: ${periodKey}`);
}

const MONTH_NAMES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
] as const;

const QUARTER_NAMES: Record<string, string> = {
  Q1: 'T1', Q2: 'T2', Q3: 'T3', Q4: 'T4',
};

/** Label humano de un `periodKey` (p. ej. "diciembre 2026", "T4 2026", "2026"). */
export function periodLabel(periodKey: string): string {
  const month = /^(\d{4})-(\d{2})$/.exec(periodKey);
  if (month) return `${MONTH_NAMES[Number(month[2]) - 1]} ${month[1]}`;
  const quarter = /^(\d{4})-Q([1-4])$/.exec(periodKey);
  if (quarter) return `${QUARTER_NAMES[`Q${quarter[2]}`]} ${quarter[1]}`;
  if (/^\d{4}$/.test(periodKey)) return periodKey;
  return periodKey;
}

/** Presets del selector (estilo analytics): mes/trimestre/año + anteriores. */
export function periodPresets(now: Date = new Date()): PeriodOption[] {
  const month = currentMonthKey(now);
  const quarter = currentQuarterKey(now);
  const year = currentYearKey(now);
  return [
    { value: month, label: `Este mes (${periodLabel(month)})` },
    { value: quarter, label: `Este trimestre (${periodLabel(quarter)})` },
    { value: year, label: `Este año (${year})` },
    { value: previousPeriodKey(month), label: `Mes anterior (${periodLabel(previousPeriodKey(month))})` },
    { value: previousPeriodKey(quarter), label: `Trimestre anterior (${periodLabel(previousPeriodKey(quarter))})` },
    { value: previousPeriodKey(year), label: `Año anterior (${previousPeriodKey(year)})` },
  ];
}

/** Label compacto para el trigger (p. ej. "diciembre 2026"). */
export function periodTriggerLabel(periodKey: string): string {
  return periodLabel(periodKey);
}
