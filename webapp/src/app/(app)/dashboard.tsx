import { ScrollView, View } from 'react-native';
import { Text } from '@/components/ui/text';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { FinancialStatements } from '@/components/FinancialStatements';
import { useFinancials } from '@/lib/financials';
import { formatMxn, moneyAmount } from '@/lib/money';
import { useTaxpayer } from '@/lib/taxpayer-context';
import { usePeriod } from '@/lib/period-context';
import { useUpdateNotice } from '@/lib/use-update';

/**
 * Dashboard (home) — hub de métricas financieras (Tu dinero / Lo que ganaste /
 * por cobrar / por pagar) del taxpayer activo. El selector de taxpayer y la
 * campanita viven en el `TaxpayerBar` global (Shell). Las acciones de dominio
 * viven en el hub "Facturación".
 */

export default function DashboardScreen() {
  const { effectiveRfc } = useTaxpayer();
  const { periodKey } = usePeriod();
  const { data: financials, loading: finLoading } = useFinancials(effectiveRfc, periodKey);
  const update = useUpdateNotice();

  const balances = financials?.balances;
  const assets = moneyAmount(balances?.assets);
  const liabilities = moneyAmount(balances?.liabilities);
  const tuDinero = assets - liabilities;

  const periodNet = financials?.periodNet;
  const loQueGanaste = moneyAmount(periodNet?.result);

  const rp = financials?.receivablesPayables;
  const porCobrar = moneyAmount(rp?.accountsReceivable);
  const porPagar = moneyAmount(rp?.suppliers) + moneyAmount(rp?.diverseCreditors);

  return (
    <ScrollView className="flex-1 bg-background">
      <View className="mx-auto w-full max-w-5xl px-6 py-8">
        {update ? (
          <View className="mb-6 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3">
            <Text className="text-sm font-semibold text-foreground">
              Hay una versión nueva de Fintecia (v{update.installed} → v{update.latest}).
            </Text>
            <Text variant="muted" className="mt-1 text-xs">
              Descargala en github.com/Fintecia/fintecia-mcp/releases
            </Text>
          </View>
        ) : null}
        {/* Métricas financieras (S5) */}
        <View className="mb-8 gap-3">
          <Text className="text-sm font-bold text-foreground">Tu panorama</Text>
          {finLoading ? (
            <View className="-mx-1.5 flex-row flex-wrap">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} className="w-1/2 p-1.5">
                  <Skeleton className="h-28 w-full rounded-2xl" />
                </View>
              ))}
            </View>
          ) : (
            <View className="-mx-1.5 flex-row flex-wrap">
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Tu dinero (recursos − deudas)</CardDescription>
                    <CardTitle className={tuDinero >= 0 ? 'text-primary' : 'text-destructive'}>
                      {formatMxn(tuDinero)}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </View>
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Lo que ganaste (período)</CardDescription>
                    <CardTitle className={loQueGanaste >= 0 ? 'text-primary' : 'text-destructive'}>
                      {formatMxn(loQueGanaste)}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </View>
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Por cobrar</CardDescription>
                    <CardTitle className="text-foreground">{formatMxn(porCobrar)}</CardTitle>
                  </CardHeader>
                </Card>
              </View>
              <View className="w-1/2 p-1.5">
                <Card className="h-full justify-between">
                  <CardHeader>
                    <CardDescription>Por pagar</CardDescription>
                    <CardTitle className="text-destructive">{formatMxn(porPagar)}</CardTitle>
                  </CardHeader>
                </Card>
              </View>
            </View>
          )}
        </View>

        {/* Estados financieros completos (S4) */}
        {!finLoading ? (
          <FinancialStatements
            incomeStatement={financials?.incomeStatement}
            balanceSheet={financials?.balanceSheet}
          />
        ) : null}
      </View>
    </ScrollView>
  );
}
