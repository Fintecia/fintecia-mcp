/**
 * Router de timbrado PAC (FEP #220, T6 / S6).
 *
 * Ordena los PAC por `(salud, costo)`: primero los saludables, y entre ellos el
 * de menor `costPerTimbre`. Ante fallo de un PAC hace failover al siguiente
 * (circuit breaker implícito: el que lanza se salta en este intento).
 */

import type { PacHealth, PacTimbrePort, PacTimbreResult } from "./types.js";

export class PacTimbreRouter {
  constructor(private readonly pacs: PacTimbrePort[]) {
    if (pacs.length === 0) {
      throw new Error("PacTimbreRouter requiere al menos un PAC");
    }
  }

  /**
   * Timbra el XML sellado en el PAC saludable más barato; ante fallo, prueba el
   * siguiente. Lanza solo si TODOS los PAC fallan.
   */
  async stamp(xmlSellado: string): Promise<PacTimbreResult> {
    const ordered = await this.orderBySaludCosto();
    const errors: string[] = [];
    for (const pac of ordered) {
      try {
        return await pac.stamp(xmlSellado);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`${pac.name}: ${msg}`);
      }
    }
    throw new Error(`Timbre falló en todos los PAC: ${errors.join("; ")}`);
  }

  /** Ordena por salud (healthy primero) y, entre sanos, por menor costo. */
  private async orderBySaludCosto(): Promise<PacTimbrePort[]> {
    const withHealth = await Promise.all(
      this.pacs.map(async (pac) => ({ pac, health: await this.pingSafely(pac) })),
    );
    return withHealth
      .sort((a, b) => {
        if (a.health.healthy !== b.health.healthy) {
          return a.health.healthy ? -1 : 1;
        }
        return a.pac.costPerTimbre - b.pac.costPerTimbre;
      })
      .map((x) => x.pac);
  }

  /** Un `ping()` que lanza se degrada a `healthy:false` (nunca rompe el orden). */
  private async pingSafely(pac: PacTimbrePort): Promise<PacHealth> {
    try {
      return await pac.ping();
    } catch {
      return { healthy: false, latencyMs: null, checkedAt: new Date() };
    }
  }
}
