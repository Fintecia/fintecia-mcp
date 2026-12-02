/**
 * Puerto driven de timbrado PAC (FEP #220, T6 / S6).
 *
 * `PacTimbrePort` es el contrato hexagonal: cada PAC (Cefidia, Factura Digital,
 * Timbra) lo implementa. El router (`router.ts`) ordena por `(salud, costo)` y
 * hace failover; los adapters son clientes HTTP delgados a cada proveedor.
 */

/** Resultado de un timbrado exitoso. */
export interface PacTimbreResult {
  /** UUID del TimbreFiscalDigital (identificador del CFDI timbrado). */
  uuid: string;
  /** XML completo ya timbrado (con el nodo TimbreFiscalDigital). */
  xmlTimbrado: string;
}

/** Estado de salud de un PAC (up/down + latencia). */
export interface PacHealth {
  healthy: boolean;
  /** Latencia en ms, o null si no respondió. */
  latencyMs: number | null;
  checkedAt: Date;
}

/** Contrato hexagonal para timbrar un CFDI ya sellado (BYO-CSD, stampxml). */
export interface PacTimbrePort {
  /** Nombre estable del PAC (para logs y orden estable). */
  readonly name: string;
  /** Costo por timbre en MXN (criterio de desempate del router). */
  readonly costPerTimbre: number;
  /** Health check: up/down + latencia. Nunca lanza; degrada a `healthy:false`. */
  ping(): Promise<PacHealth>;
  /** Timbra el XML sellado y devuelve el UUID + el XML timbrado. */
  stamp(xmlSellado: string): Promise<PacTimbreResult>;
}
