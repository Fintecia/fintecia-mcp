import { ScrollView, View } from 'react-native';
import { Text } from '@/components/ui/text';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { useFinancials } from '@/lib/financials';
import { formatMxn, moneyAmount } from '@/lib/money';
import { useTaxpayer } from '@/lib/taxpayer-context';

/**
 * Dashboard (home) — hub de métricas financieras (Tu dinero / Lo que ganaste /
 * por cobrar / por pagar) del taxpayer activo. El selector de taxpayer y la
 * campanita viven en el `TaxpayerBar` global (Shell). Las acciones de dominio
 * viven en el hub "Facturación".
 */

export default function DashboardScreen() {
  const { effectiveRfc } = useTaxpayer();
  const { data: financials, loading: finLoading } = useFinancials(effectiveRfc);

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
        {/* Métricas financieras (S5) */}
        <View className="mb-8 gap-3">
          <Text className="text-sm font-bold text-foreground">Tu panorama</Text>
          {finLoading ? (
            <View className="flex-row flex-wrap gap-3">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} className="h-24 w-1/2 max-w-[calc(50%-6px)] flex-1 rounded-2xl border border-border bg-card" />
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
      </View>
    </ScrollView>
  );
}
