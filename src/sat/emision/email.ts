/**
 * Email post-timbrado (FEP #220, T12 / S12).
 *
 * Tras timbrar un CFDI, el MCP sube XML + PDF transitoriamente al backend
 * (mvp functions), que tiene la key de Resend SERVER-SIDE y envía el correo al
 * receptor. El MCP NUNCA manda el email directo ni lleva una key de Resend
 * embebida (riesgo de impersonación: una key compartida en el cliente se
 * puede extraer).
 *
 * BEST-EFFORT por diseño: el CFDI YA está timbrado, así que `sendFacturaEmail`
 * NUNCA lanza — un retry re-timbraría un segundo CFDI. Reporta el estado
 * (`sent` | `skipped` | `failed`) sin romper el flujo de emisión.
 *
 * Contrato (backend):
 *   POST {uploadBaseUrl}/api/v1/mcp/send-invoice-email
 *   Authorization: Bearer <idToken>
 *   body: { taxpayerRfc, receptorRfc, subject, xmlBase64, pdfBase64 }
 *   resp 200: { ok: true, sent: boolean }   // sent=false si no hay cliente/emails
 *   resp err: { ok: false, error }
 *
 * Dependencias inyectables (`uploadBaseUrl`, `getAuthToken`, `fetchFn`) para
 * testear sin red — mismo patrón que `UploadClient` (`sat/upload.ts`).
 */

export type EmailStatus = "sent" | "skipped" | "failed";

export interface EmailResult {
  emailStatus: EmailStatus;
  emailError: string | null;
}

/** Dependencias inyectables. `fetchFn` default: el `fetch` global. */
export interface SendEmailDeps {
  /** Backend base URL (FINTECIA_API_URL / API_BASE_URL). Sin ella → skipped. */
  uploadBaseUrl?: string;
  /** Resuelve el Firebase ID token del usuario autenticado. */
  getAuthToken?: () => Promise<string | null>;
  /** Fetch inyectable (tests). */
  fetchFn?: typeof fetch;
}

export interface SendFacturaEmailInput {
  /** RFC del emisor (taxpayer) — lo firma el backend en la autorización. */
  taxpayerRfc: string;
  /** RFC del receptor: el backend resuelve sus emails desde el catálogo de clientes. */
  receptorRfc: string;
  uuid: string;
  /** XML timbrado completo. */
  xmlTimbrado: string;
  /** Buffer del PDF (representación impresa). */
  pdf: Buffer;
  serie?: string;
  folio?: string;
}

const SEND_INVOICE_EMAIL_PATH = "/api/v1/mcp/send-invoice-email";

/** Subject del correo: `Factura {serie}-{folio} · {uuid}`. */
export function facturaSubject(serie: string, folio: string, uuid: string): string {
  return `Factura ${serie}-${folio} · ${uuid}`;
}

export async function sendFacturaEmail(
  input: SendFacturaEmailInput,
  deps: SendEmailDeps = {},
): Promise<EmailResult> {
  const baseUrl = deps.uploadBaseUrl?.trim().replace(/\/+$/, "");
  if (!baseUrl) {
    return { emailStatus: "skipped", emailError: null };
  }

  const idToken = await (deps.getAuthToken?.() ?? Promise.resolve(null));
  if (!idToken) {
    return {
      emailStatus: "skipped",
      emailError: "No autenticado: falta el idToken (fintecia_login)",
    };
  }

  const fetchFn = deps.fetchFn ?? fetch;
  const serie = input.serie ?? "";
  const folio = input.folio ?? "";

  const body = {
    taxpayerRfc: input.taxpayerRfc,
    receptorRfc: input.receptorRfc,
    subject: facturaSubject(serie, folio, input.uuid),
    xmlBase64: Buffer.from(input.xmlTimbrado, "utf8").toString("base64"),
    pdfBase64: input.pdf.toString("base64"),
  };

  try {
    const res = await fetchFn(`${baseUrl}${SEND_INVOICE_EMAIL_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return {
        emailStatus: "failed",
        emailError: `send-invoice-email falló: ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      sent?: boolean;
      error?: string;
    };
    if (data.ok === true && data.sent === true) {
      return { emailStatus: "sent", emailError: null };
    }
    if (data.ok === true && data.sent === false) {
      return { emailStatus: "skipped", emailError: null };
    }
    // { ok: false } (o shape inesperado) → failed; reporta el error del backend si viene.
    return {
      emailStatus: "failed",
      emailError:
        typeof data.error === "string" && data.error
          ? data.error
          : "send-invoice-email respondió sin ok/sent",
    };
  } catch (err) {
    return {
      emailStatus: "failed",
      emailError: err instanceof Error ? err.message : String(err),
    };
  }
}
