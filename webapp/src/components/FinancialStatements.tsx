import { View } from 'react-native';
import { Text } from '@/components/ui/text';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { formatMxn, moneyAmount, type Money } from '@/lib/money';

/**
 * Estados financieros completos (S4) — estado de resultados + balance general.
 *
 * El backend moneyiza profundo (`incomeStatement` / `balanceSheet` vienen con
 * cada monto como `{ currency, amount }`). Acá solo se lee y formatea; la
 * webapp nunca recalcula ni inventa atribución contable.
 */

function num(v: unknown): number {
  return moneyAmount(v as Money | null | undefined);
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <View className="flex-row items-center justify-between py-1">
      <Text variant="muted" className="text-sm">{label}</Text>
      <Text className="text-sm font-medium text-foreground">{formatMxn(value)}</Text>
    </View>
  );
}

function Section({
  title,
  rows,
  footer,
}: {
  title: string;
  rows: { label: string; value: number }[];
  footer?: { label: string; value: number; strong?: boolean };
}) {
  return (
    <Card className="gap-1">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <View className="gap-0 px-5 pb-4">
        {rows.map((r) => (
          <Row key={r.label} label={r.label} value={r.value} />
        ))}
        {footer ? (
          <View className="mt-1 border-t border-border pt-2">
            <View className="flex-row items-center justify-between">
              <Text className="text-sm font-bold text-foreground">{footer.label}</Text>
              <Text className="text-sm font-bold text-foreground">{formatMxn(footer.value)}</Text>
            </View>
          </View>
        ) : null}
      </View>
    </Card>
  );
}

export function FinancialStatements({
  incomeStatement,
  balanceSheet,
}: {
  incomeStatement?: Record<string, unknown>;
  balanceSheet?: Record<string, unknown>;
}) {
  const rev = incomeStatement?.['revenue'] as Record<string, unknown> | undefined;
  const cogs = incomeStatement?.['costOfGoodsSold'] as Record<string, unknown> | undefined;
  const opex = incomeStatement?.['operatingExpenses'] as Record<string, unknown> | undefined;
  const fin = incomeStatement?.['financialExpenses'] as Record<string, unknown> | undefined;
  const tax = incomeStatement?.['incomeTax'] as Record<string, unknown> | undefined;

  const bsAssets = balanceSheet?.['assets'] as Record<string, unknown> | undefined;
  const bsCurrentAssets = bsAssets?.['currentAssets'] as Record<string, unknown> | undefined;
  const bsFixed = bsAssets?.['fixedAssets'] as Record<string, unknown> | undefined;
  const bsLiab = balanceSheet?.['liabilities'] as Record<string, unknown> | undefined;
  const bsCurrentLiab = bsLiab?.['currentLiabilities'] as Record<string, unknown> | undefined;
  const bsLongLiab = bsLiab?.['longTermLiabilities'] as Record<string, unknown> | undefined;
  const bsEquity = balanceSheet?.['equity'] as Record<string, unknown> | undefined;

  const hasIncome = !!incomeStatement;
  const hasBalance = !!balanceSheet;
  if (!hasIncome && !hasBalance) return null;

  return (
    <View className="mt-8 gap-6">
      <Text className="text-sm font-bold text-foreground">Estados financieros</Text>

      {hasIncome ? (
        <Section
          title="Estado de resultados"
          rows={[
            { label: 'Ingresos totales', value: num(rev?.['totalRevenue']) },
            { label: 'Costo de ventas', value: num(cogs?.['totalCogs']) },
            { label: 'Utilidad bruta', value: num(incomeStatement?.['grossProfit']) },
            { label: 'Gastos de operación', value: num(opex?.['totalOperatingExpenses']) },
            { label: 'Gastos financieros', value: num(fin?.['totalFinancialExpenses']) },
            { label: 'ISR / PTU', value: num(tax?.['totalIncomeTax']) },
          ]}
          footer={{ label: 'Resultado neto', value: num(incomeStatement?.['netIncome']), strong: true }}
        />
      ) : null}

      {hasBalance ? (
        <Section
          title="Balance general"
          rows={[
            { label: 'Activo circulante', value: num(bsCurrentAssets?.['totalCurrentAssets']) },
            { label: 'Activo fijo', value: num(bsFixed?.['totalFixedAssets']) },
            { label: 'Activo total', value: num(bsAssets?.['totalAssets']) },
            { label: 'Pasivo circulante', value: num(bsCurrentLiab?.['totalCurrentLiabilities']) },
            { label: 'Pasivo a largo plazo', value: num(bsLongLiab?.['totalLongTermLiabilities']) },
            { label: 'Patrimonio', value: num(bsEquity?.['totalEquity']) },
          ]}
          footer={{
            label: 'Pasivo + patrimonio',
            value: num(balanceSheet?.['totalLiabilitiesAndEquity']),
            strong: true,
          }}
        />
      ) : null}
    </View>
  );
}
