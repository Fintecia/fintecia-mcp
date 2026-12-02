/**
 * Adapter de Factura Digital (PAC recomendado).
 *
 * API v5 REST: POST `/invoice/stampxml` con el XML sellado en Base64 (campo de
 * formulario `xmlbase64`) y header `X-Api-Key`. Responde `{cfdi:{UUID,
 * XmlBase64}}`. BYO-CSD: el XML llega ya sellado y la API solo lo timbra.
 *
 * Ref: https://facturadigital.com.mx/docs/timbrar-xml
 */

import { StampXmlRestAdapter } from "./stampxml-rest.js";

export interface FacturaDigitalConfig {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export class FacturaDigitalAdapter extends StampXmlRestAdapter {
  constructor(config: FacturaDigitalConfig) {
    super({
      name: "factura-digital",
      stampPath: "/invoice/stampxml",
      costPerTimbre: 12, // $120 por 10 folios ≈ $12/folio
      authHeader: "X-Api-Key",
      ...config,
    });
  }
}
