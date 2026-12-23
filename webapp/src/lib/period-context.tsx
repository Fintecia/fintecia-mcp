import { createContext, useContext, useState, type ReactNode } from "react";
import { currentMonthKey } from "./period";

/**
 * Estado compartido del periodo fiscal activo (mes/trimestre/año). Vive en un
 * Context para que el selector global (TaxpayerBar) y las pantallas lean el
 * MISMO `periodKey` reactivo. Persiste en localStorage (no reactivo por sí
 * solo, por eso el Context).
 */

const STORAGE_KEY = "fintecia.periodKey";

function readStoredPeriod(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ?? "";
  } catch {
    return "";
  }
}

function writeStoredPeriod(periodKey: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, periodKey);
  } catch {
    // best-effort: la selección sobrevive en el Context aunque falle el storage
  }
}

export interface PeriodContextValue {
  /** periodKey seleccionado (YYYY | YYYY-Qn | YYYY-MM). Default: mes actual. */
  periodKey: string;
  setPeriodKey: (periodKey: string) => void;
}

const PeriodContext = createContext<PeriodContextValue | null>(null);

export function PeriodProvider({ children }: { children: ReactNode }) {
  const [periodKey, setPeriodKeyState] = useState<string>(
    () => readStoredPeriod() || currentMonthKey(),
  );

  const setPeriodKey = (next: string) => {
    setPeriodKeyState(next);
    writeStoredPeriod(next);
  };

  return (
    <PeriodContext.Provider value={{ periodKey, setPeriodKey }}>
      {children}
    </PeriodContext.Provider>
  );
}

export function usePeriod(): PeriodContextValue {
  const ctx = useContext(PeriodContext);
  if (!ctx) throw new Error("usePeriod debe usarse dentro de PeriodProvider");
  return ctx;
}
