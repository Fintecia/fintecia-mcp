/**
 * Adapter de Cefidia (PAC alternativo, BYO-CSD).
 *
 * Cefidia timbra un XML ya sellado ($1 MXN por timbre, IVA incluido). El
 * endpoint exacto de stampxml y su header de auth deben confirmarse contra su
 * documentación; quedan configurables (`stampPath`, `authHeader`).
 */

import { StampXmlRestAdapter } from "./stampxml-rest.js";

export interface CefidiaConfig {
  baseUrl: string;
  apiKey: string;
  /** Endpoint de timbrado (a confirmar con Cefidia). */
  stampPath: string;
  authHeader?: string;
  fetchImpl?: typeof fetch;
}

export class CefidiaAdapter extends StampXmlRestAdapter {
  constructor(config: CefidiaConfig) {
    super({
      name: "cefidia",
      costPerTimbre: 1, // $1 MXN por timbre
      authHeader: "X-Api-Key",
      ...config,
    });
  }
}
