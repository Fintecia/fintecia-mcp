import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useProfileList, type TaxpayerProfile } from "./profile";
import { readStoredRfc, writeStoredRfc } from "./active-rfc";

/**
 * Estado compartido del taxpayer activo (selector del header global). Vive en
 * un Context para que el selector (TaxpayerBar) y todas las pantallas lean el
 * MISMO RFC reactivo (localStorage no es reactivo, así que no alcanza).
 */

export interface TaxpayerContextValue {
  /** RFC seleccionado (state del selector). */
  activeRfc: string;
  setActiveRfc: (rfc: string) => void;
  /** Taxpayers vinculados del backend. */
  taxpayers: TaxpayerProfile[];
  /** RFC efectivo: el seleccionado si sigue vigente, si no el primer taxpayer. */
  effectiveRfc: string;
}

const TaxpayerContext = createContext<TaxpayerContextValue | null>(null);

export function TaxpayerProvider({ children }: { children: ReactNode }) {
  const { taxpayers } = useProfileList();
  const [activeRfc, setActiveRfc] = useState<string>(readStoredRfc() ?? "");

  const effectiveRfc =
    activeRfc && taxpayers.some((t) => t.rfc === activeRfc)
      ? activeRfc
      : taxpayers[0]?.rfc ?? "";

  useEffect(() => {
    if (effectiveRfc) writeStoredRfc(effectiveRfc);
  }, [effectiveRfc]);

  return (
    <TaxpayerContext.Provider value={{ activeRfc, setActiveRfc, taxpayers, effectiveRfc }}>
      {children}
    </TaxpayerContext.Provider>
  );
}

export function useTaxpayer(): TaxpayerContextValue {
  const ctx = useContext(TaxpayerContext);
  if (!ctx) throw new Error("useTaxpayer debe usarse dentro de TaxpayerProvider");
  return ctx;
}
