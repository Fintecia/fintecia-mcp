/**
 * recurringClient.ts — FEP #268: cliente HTTP del endpoint recurrente del
 * backend (`POST /api/v1/mcp/recurring-invoices`).
 *
 * UN solo punto de acceso a la config de recurrentes sincronizada en el
 * backend (multi-máquina). El tool `fintecia_facturas_recurrentes` y la webapp
 * pasan por acá en vez de escribir el store local. Errores tipados (no string)
 * para que los entry points mapeen 404/409 sin re-implementar el fetch.
 */

export interface RecurringClientConfig {
  baseUrl: string;
  getAuthToken: () => Promise<string | null>;
  fetchFn?: typeof fetch;
}

/** Shape de wire de una recurrente devuelta por el backend (list/create/claim). */
export interface RecurringInvoiceWire {
  id: string;
  taxpayerId: string;
  emisorRfc: string;
  receptorRfc: string;
  receptorNombre: string;
  codigoPostal?: string;
  regimenFiscalReceptor?: string;
  usoCfdi?: string;
  monto: number;
  concepto: string;
  frequency: string;
  dayOfMonth: number;
  autoEmit: boolean;
  paused: boolean;
  estado: 'due' | 'emitted';
  nextDueDate?: string;
  end?: unknown;
  prefill?: import("./recurringStore.js").RecurringInvoicePrefill;
  createdAt: string;
  updatedAt: string;
}

/** Error tipado para un 404 (recurrente inexistente). */
export class RecurringNotFoundError extends Error {
  constructor() {
    super("recurrente no encontrada");
    this.name = "RecurringNotFoundError";
  }
}

/** Error tipado para un 409 (claim en conflicto). */
export class RecurringConflictError extends Error {
  constructor() {
    super("recurrente en conflicto");
    this.name = "RecurringConflictError";
  }
}

/** Error tipado para falta de sesión (sin idToken). */
export class RecurringUnauthenticatedError extends Error {
  constructor() {
    super("no autenticado (fintecia_login)");
    this.name = "RecurringUnauthenticatedError";
  }
}

export class RecurringClient {
  constructor(private readonly config: RecurringClientConfig) {}

  private fetch(input: string, init?: RequestInit): Promise<Response> {
    const fn = this.config.fetchFn ?? fetch;
    return fn(input, init);
  }

  /** POST del endpoint con `{ taxpayerRfc, action, ...extra }` + Bearer. */
  async request(
    action: string,
    taxpayerRfc: string,
    extra: Record<string, unknown> = {},
  ): Promise<unknown> {
    const idToken = await this.config.getAuthToken();
    if (!idToken) {
      throw new RecurringUnauthenticatedError();
    }
    const res = await this.fetch(`${this.config.baseUrl}/api/v1/mcp/recurring-invoices`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ taxpayerRfc, action, ...extra }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 404) throw new RecurringNotFoundError();
    if (res.status === 409) throw new RecurringConflictError();
    if (!res.ok) {
      throw new Error(`recurring ${action} failed: ${res.status}`);
    }
    return body;
  }

  list(taxpayerRfc: string): Promise<unknown> {
    return this.request("list", taxpayerRfc);
  }

  suggest(taxpayerRfc: string): Promise<unknown> {
    return this.request("suggest", taxpayerRfc);
  }

  create(taxpayerRfc: string, payload: Record<string, unknown>): Promise<unknown> {
    return this.request("create", taxpayerRfc, payload);
  }

  update(
    taxpayerRfc: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<unknown> {
    return this.request("update", taxpayerRfc, { id, ...patch });
  }

  pause(taxpayerRfc: string, id: string): Promise<unknown> {
    return this.request("pause", taxpayerRfc, { id });
  }

  resume(taxpayerRfc: string, id: string): Promise<unknown> {
    return this.request("resume", taxpayerRfc, { id });
  }

  delete(taxpayerRfc: string, id: string): Promise<unknown> {
    return this.request("delete", taxpayerRfc, { id });
  }

  claim(taxpayerRfc: string, id: string): Promise<unknown> {
    return this.request("claim", taxpayerRfc, { id });
  }
}
