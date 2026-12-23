import { Combobox } from '@/components/ui/combobox';
import { usePeriod } from '@/lib/period-context';
import { periodPresets } from '@/lib/period';

/**
 * Selector global de periodo fiscal (mes/trimestre/año), estilo analytics
 * (GA4 / Meta Ads): un trigger que muestra el rango seleccionado y, al abrir,
 * una lista de presets (este mes/trimestre/año + anteriores). Vive en el
 * `TaxpayerBar`, así que toda pantalla del grupo (app) comparte la selección
 * vía `PeriodProvider`.
 */
export function PeriodSelector() {
  const { periodKey, setPeriodKey } = usePeriod();
  const options = periodPresets().map((p) => ({ value: p.value, label: p.label }));

  return (
    <Combobox
      options={options}
      value={periodKey}
      onValueChange={setPeriodKey}
      placeholder="Selecciona el periodo"
      searchPlaceholder="Buscar periodo..."
      triggerClassName="min-h-10"
      mode="popup"
    />
  );
}
