/**
 * Cliente de timbrado vía backend (FEP #220, T6 / S6).
 *
 * El timbre sale del backend (mvp functions), NO del MCP local — mismo
 * principio que el email: la key del PAC es de Fintecia y no se expone en el
 * cliente. El MCP firma local (CSD) y sube el XML SELLADO; el backend timbra
 * (con su key del PAC, server-side) y devuelve el XML TIMBRADO.
 *
 * Contrato (backend):
 *   POST {baseUrl}/api/v1/mcp/stamp
 *   Authorization: Bearer <idToken>
 *   body: { taxpayerRfc, xmlBase64 }          // xmlBase64 = base64 del SELLADO
 *   resp 200: { ok: true, uuid, xmlBase64 }   // xmlBase64 = base64 del TIMBRADO
 *   resp err: { ok: false, error }
 *
 * A diferencia del email (best-effort), el stamp SÍ lanza ante error: sin
 * timbre no hay CFDI, así que el flujo de emisión debe abortar. Dependencias
 * inyectables (`baseUrl`, `getAuthToken`, `fetchFn`) para testear sin red —
 * mismo patrón que `UploadClient` (`sat/upload.ts`).
 */

export interface StampViaBackendDeps {
  /** Backend base URL (FINTECIA_API_URL / API_BASE_URL). */
  baseUrl: string;
  /** RFC del emisor (taxpayer) — lo firma el backend en la autorización. */
  taxpayerRfc: string;
  /** Resuelve el Firebase ID token del usuario autenticado. */
  getAuthToken?: () => Promise<string | null>;
  /** Fetch inyectable (tests). */
  fetchFn?: typeof fetch;
}

/** Resultado del timbre (misma forma que el antiguo `PacTimbreResult`). */
export interface StampResult {
  uuid: string;
  xmlTimbrado: string;
}

const STAMP_PATH = "/api/v1/mcp/stamp";

/**
 * Devuelve la función `stamp` que consume `facturar()`: firma en el cliente,
 * timbra en el backend. `makeStampViaBackend` cierra las deps y el caller
 * recibe `(xmlSellado) => { uuid, xmlTimbrado }`.
 */
export function makeStampViaBackend(deps: StampViaBackendDeps) {
  return async (xmlSellado: string): Promise<StampResult> => {
    const idToken = await (deps.getAuthToken?.() ?? Promise.resolve(null));
    if (!idToken) {
      throw new Error("No autenticado: falta el idToken (fintecia_login)");
    }

    const fetchFn = deps.fetchFn ?? fetch;
    const res = await fetchFn(`${deps.baseUrl}${STAMP_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        taxpayerRfc: deps.taxpayerRfc,
        xmlBase64: Buffer.from(xmlSellado, "utf8").toString("base64"),
      }),
    });

    if (!res.ok) {
      // Lee el body ANTES de lanzar: el backend devuelve el error del PAC en
      // `{ ok:false, error }` con HTTP 502. Sin esto, el mensaje del PAC (ej.
      // CFDI40139) se pierde y el usuario ve un "HTTP 502" genérico.
      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(
        `Timbre falló en el backend: ${data?.error ?? `HTTP ${res.status}`}`,
      );
    }

    const data = (await res.json()) as {
      ok?: boolean;
      uuid?: string;
      xmlBase64?: string;
      error?: string;
    };
    if (!data.ok) {
      throw new Error(
        `Timbre falló en el backend: ${data.error ?? "respuesta inválida"}`,
      );
    }

    return {
      uuid: data.uuid ?? "",
      xmlTimbrado: Buffer.from(data.xmlBase64 ?? "", "base64").toString("utf8"),
    };
  };
}
