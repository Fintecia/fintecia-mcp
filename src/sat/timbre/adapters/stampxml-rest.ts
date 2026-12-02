/**
 * Adapter REST genérico de timbrado "stampxml" (BYO-CSD).
 *
 * Los PAC que timbran un XML ya sellado suelen exponer el mismo patrón: un POST
 * con el XML en Base64 y un header de API key, y responden JSON con el UUID y
 * el XML timbrado en Base64. Factura Digital, Cefidia y Timbra derivan de acá;
 * cada uno fija su endpoint, header de auth y costo.
 */

import { Buffer } from "node:buffer";
import type { PacHealth, PacTimbrePort, PacTimbreResult } from "../types.js";

export interface StampXmlRestConfig {
  name: string;
  baseUrl: string;
  apiKey: string;
  /** Ruta del endpoint de timbrado (p. ej. "/invoice/stampxml"). */
  stampPath: string;
  costPerTimbre: number;
  /** Header de auth (default "X-Api-Key"). */
  authHeader?: string;
  fetchImpl?: typeof fetch;
}

/** Respuesta JSON esperada (forma de Factura Digital; los PAC la comparten). */
interface StampXmlResponse {
  cfdi?: {
    UUID?: string;
    XmlBase64?: string;
  };
}

export class StampXmlRestAdapter implements PacTimbrePort {
  readonly name: string;
  readonly costPerTimbre: number;

  constructor(private readonly config: StampXmlRestConfig) {
    this.name = config.name;
    this.costPerTimbre = config.costPerTimbre;
  }

  private get fetch(): typeof fetch {
    return this.config.fetchImpl ?? fetch;
  }

  private get authHeader(): string {
    return this.config.authHeader ?? "X-Api-Key";
  }

  async ping(): Promise<PacHealth> {
    const started = Date.now();
    try {
      const res = await this.fetch(this.config.baseUrl, { method: "HEAD" });
      return {
        healthy: res.status < 500,
        latencyMs: Date.now() - started,
        checkedAt: new Date(),
      };
    } catch {
      return { healthy: false, latencyMs: null, checkedAt: new Date() };
    }
  }

  async stamp(xmlSellado: string): Promise<PacTimbreResult> {
    const xmlBase64 = Buffer.from(xmlSellado, "utf8").toString("base64");
    const body = new URLSearchParams({ xmlbase64: xmlBase64 });

    const res = await this.fetch(`${this.config.baseUrl}${this.config.stampPath}`, {
      method: "POST",
      headers: {
        [this.authHeader]: this.config.apiKey,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`${this.name} respondió ${res.status}: ${text.slice(0, 200)}`);
    }

    const data = (await res.json()) as StampXmlResponse;
    const uuid = data.cfdi?.UUID;
    const xmlBase64Resp = data.cfdi?.XmlBase64;
    if (!uuid || !xmlBase64Resp) {
      throw new Error(`${this.name} no devolvió UUID/XmlBase64 en la respuesta`);
    }
    return {
      uuid,
      xmlTimbrado: Buffer.from(xmlBase64Resp, "base64").toString("utf8"),
    };
  }
}
