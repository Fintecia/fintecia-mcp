/**
 * Adapter de Timbra (PAC alternativo, BYO-CSD).
 *
 * El endpoint exacto de stampxml y su header de auth deben confirmarse contra
 * su documentación; quedan configurables (`stampPath`, `authHeader`).
 */

import { StampXmlRestAdapter } from "./stampxml-rest.js";

export interface TimbraConfig {
  baseUrl: string;
  apiKey: string;
  /** Endpoint de timbrado (a confirmar con Timbra). */
  stampPath: string;
  authHeader?: string;
  costPerTimbre?: number;
  fetchImpl?: typeof fetch;
}

export class TimbraAdapter extends StampXmlRestAdapter {
  constructor(config: TimbraConfig) {
    super({
      name: "timbra",
      costPerTimbre: config.costPerTimbre ?? 15, // a confirmar
      authHeader: "X-Api-Key",
      ...config,
    });
  }
}
