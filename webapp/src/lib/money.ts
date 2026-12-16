/**
 * Formato de dinero (MXN) para el dashboard financiero (S5).
 *
 * El backend materializa cada monto como `{ currency: "MXN", amount: number }`
 * (signo significativo: un negativo es una contra/anticipo real). Acá solo se
 * formatea para presentación — la webapp nunca recalcula.
 */

export interface Money {
  currency?: string;
  amount?: number;
}

export function moneyAmount(m: Money | null | undefined): number {
  return typeof m?.amount === "number" && Number.isFinite(m.amount) ? m.amount : 0;
}

const mxn = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});

export function formatMxn(amount: number): string {
  return mxn.format(amount);
}
