/**
 * Client for the Fintecia upload endpoint. The MCP uploads the accounting
 * EXTRACTO batch (S3), NOT the raw ZIP: the local MCP parses the CFDI XML and
 * derives the extracto, so the signature fields (`selloCFD`/`selloSAT`/
 * `noCertificadoSAT`/`rfcProvCertif`/`fechaTimbrado`) never leave the machine.
 *
 *   POST /api/v1/mcp/cfdi/upload
 *   Authorization: Bearer <idToken>
 *   body: { taxpayerRfc, cfdis:[extracto, ...] }
 *   response: { accepted, rejected:[{folioFiscal,reason}], totalFiles, duplicates, ignored }
 */

export interface UploadRejection {
  folioFiscal: string | null;
  reason: string;
}

export interface UploadResponse {
  accepted: number;
  rejected: UploadRejection[];
  totalFiles?: number;
  duplicates?: number;
  ignored?: number;
}

/** Lote de extractos contables (S3) que el backend ingiere vía `cfdiToEntry`. */
export interface UploadExtractos {
  taxpayerRfc: string;
  cfdis: unknown[];
}

export interface UploadClientConfig {
  /** Fintecia backend base URL (no trailing slash). */
  baseUrl: string;
  /** Firebase ID token for the authenticated user. */
  idToken: string;
  /** Injectable fetch for tests. */
  fetchFn?: typeof fetch;
}

export class UploadClient {
  constructor(private readonly config: UploadClientConfig) {}

  private fetch(input: string, init?: RequestInit): Promise<Response> {
    const fn = this.config.fetchFn ?? fetch;
    return fn(input, init);
  }

  /**
   * Sube un lote de extractos contables (S3). El backend espera
   * `{taxpayerRfc, cfdis:[extractos]}` — el XML y los campos de firma no salen
   * de la máquina. El backend ingiere cada extracto vía `cfdiToEntry`.
   */
  async uploadExtractos(body: UploadExtractos): Promise<UploadResponse> {
    const res = await this.fetch(
      `${this.config.baseUrl}/api/v1/mcp/cfdi/upload`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.idToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) {
      throw new Error(`upload failed: ${res.status}`);
    }
    return parseUploadResponse(await res.json());
  }
}

/** Validate + normalize the upload response shape. */
export function parseUploadResponse(body: unknown): UploadResponse {
  if (typeof body !== "object" || body === null) {
    throw new Error("respuesta de upload inválida");
  }
  const { accepted, rejected } = body as { accepted?: unknown; rejected?: unknown };

  if (typeof accepted !== "number" || !Number.isInteger(accepted) || accepted < 0) {
    throw new Error("respuesta de upload: accepted debe ser un entero >= 0");
  }
  if (!Array.isArray(rejected)) {
    throw new Error("respuesta de upload: rejected debe ser un array");
  }

  const items: UploadRejection[] = rejected.map((item, i) => {
    if (typeof item !== "object" || item === null) {
      throw new Error(`respuesta de upload: rejected[${i}] inválido`);
    }
    const { folioFiscal, reason } = item as { folioFiscal?: unknown; reason?: unknown };
    if (typeof reason !== "string") {
      throw new Error(`respuesta de upload: rejected[${i}].reason inválido`);
    }
    return { folioFiscal: folioFiscal == null ? null : String(folioFiscal), reason };
  });

  const { totalFiles, duplicates, ignored } = body as {
    totalFiles?: unknown;
    duplicates?: unknown;
    ignored?: unknown;
  };

  return {
    accepted,
    rejected: items,
    ...(typeof totalFiles === "number" ? { totalFiles } : {}),
    ...(typeof duplicates === "number" ? { duplicates } : {}),
    ...(typeof ignored === "number" ? { ignored } : {}),
  };
}
