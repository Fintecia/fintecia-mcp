/**
 * Métricas financieras (S5) — lee `/api/financials` del MCP (proxy al backend).
 *
 * El backend materializa: balances (assets/liabilities), periodNet (ingresos/
 * gastos/impuestos/resultado), receivablesPayables (cuentas por cobrar y por
 * pagar), cash, iva, ratios y health. Cada monto es `{ currency, amount }`.
 * La webapp solo lee; nunca recalcula.
 */

import { useEffect, useState } from "react";
import { fetchApi } from "./api";
import type { Money } from "./money";

export interface Financials {
  currency: string;
  balances: {
    assets?: Money;
    liabilities?: Money;
    previousTotal?: Money;
  };
  periodNet: {
    result?: Money;
    income?: Money;
    expenses?: Money;
    taxes?: Money;
    isrRetenido?: Money;
    previousResult?: Money;
  };
  receivablesPayables: {
    accountsReceivable?: Money;
    suppliers?: Money;
    diverseCreditors?: Money;
  };
  cash?: { total?: Money };
  iva?: { acreditable?: Money; trasladadoPorPagar?: Money };
  health?: { score?: number; band?: string } | null;
  /** Estado de resultados (NIF B-3), moneyizado profundo por el backend. */
  incomeStatement?: Record<string, unknown>;
  /** Balance general (NIF B-6), moneyizado profundo por el backend. */
  balanceSheet?: Record<string, unknown>;
}

export interface FinancialsState {
  data: Financials | null;
  loading: boolean;
  error: string | null;
}

export function useFinancials(
  rfc: string | null | undefined,
  periodKey?: string,
): FinancialsState {
  const [state, setState] = useState<FinancialsState>({
    data: null,
    loading: !!(rfc ?? "").trim(),
    error: null,
  });

  useEffect(() => {
    const target = (rfc ?? "").trim().toUpperCase();
    if (!target) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchApi("/api/financials", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ taxpayerRfc: target, ...(periodKey ? { periodKey } : {}) }),
        });
        if (!res.ok) throw new Error(`financials falló: ${res.status}`);
        const data = (await res.json()) as Financials;
        if (!cancelled) setState({ data, loading: false, error: null });
      } catch (err) {
        if (!cancelled) setState({ data: null, loading: false, error: String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rfc, periodKey]);

  return state;
}
