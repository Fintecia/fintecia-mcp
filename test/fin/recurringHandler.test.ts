import { describe, expect, it, jest } from "bun:test";
import { createHandlers } from "../../src/handlers.js";

// handlers.ts importa `./fiel/fiel.js` (nodecfdi ESM-only). Lo stubeamos igual
// que cfdi-emitir-handler.test.ts.
jest.mock("../../src/fiel/fiel.js", () => ({
  extractRazonSocial: () => null,
}));

function text(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text;
}

describe("fintecia_facturas_recurrentes handler (backend-backed)", () => {
  const calls: Array<{ url: string; body: unknown }> = [];
  const events: Array<{ event: string; data?: Record<string, unknown> }> = [];

  function makeHandlers(body: unknown = { recurring: [] }) {
    calls.length = 0;
    events.length = 0;
    return createHandlers({
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      emit: (event: string, data?: Record<string, unknown>) => events.push({ event, data }),
      fetchFn: (async (url: unknown, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return {
          ok: true,
          status: 200,
          json: async () => body,
        } as Response;
      }) as unknown as typeof fetch,
    });
  }

  it("list devuelve el body del backend (config sincronizada)", async () => {
    const handlers = makeHandlers({ recurring: [{ id: "r1" }] });
    const res = JSON.parse(
      text(await handlers.get("fintecia_facturas_recurrentes")!({
        action: "list",
        taxpayerRfc: "EKU9003173C9",
      })),
    );
    expect(res).toEqual({ recurring: [{ id: "r1" }] });
    expect(calls[0].body).toEqual({ taxpayerRfc: "EKU9003173C9", action: "list" });
  });

  it("suggest devuelve los borradores detectados", async () => {
    const handlers = makeHandlers({ invoices: [{ counterpartyRfc: "AAA010101AAA" }] });
    const res = JSON.parse(
      text(await handlers.get("fintecia_facturas_recurrentes")!({
        action: "suggest",
        taxpayerRfc: "EKU9003173C9",
      })),
    );
    expect(res.invoices).toEqual([{ counterpartyRfc: "AAA010101AAA" }]);
    expect(calls[0].body).toEqual({ taxpayerRfc: "EKU9003173C9", action: "suggest" });
  });

  it("create arma el payload (frequency desde intervalDays + defaults)", async () => {
    const handlers = makeHandlers({ recurring: { id: "r1" } });
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "create",
      taxpayerRfc: "EKU9003173C9",
      receptorRfc: "AAA010101AAA",
      concepto: "Retainer",
      monto: 1160,
      intervalDays: 30,
      dayOfMonth: 15,
      autoEmit: true,
    });
    expect(calls[0].body).toEqual({
      taxpayerRfc: "EKU9003173C9",
      action: "create",
      receptorRfc: "AAA010101AAA",
      receptorNombre: undefined,
      codigoPostal: undefined,
      regimenFiscalReceptor: undefined,
      usoCfdi: undefined,
      concepto: "Retainer",
      monto: 1160,
      frequency: "mensual",
      dayOfMonth: 15,
      autoEmit: true,
      end: undefined,
      prefill: undefined,
    });
  });

  it("create deriva concepto del prefill cuando no viene explícito", async () => {
    const handlers = makeHandlers({ recurring: { id: "r1" } });
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "create",
      taxpayerRfc: "EKU9003173C9",
      receptorRfc: "AAA010101AAA",
      averageAmount: 500,
      prefill: { conceptos: [{ descripcion: "Del prefill" }] },
    });
    const body = calls[0].body as Record<string, unknown>;
    expect(body.concepto).toBe("Del prefill");
    expect(body.monto).toBe(500);
  });

  it("update manda id + campos editables", async () => {
    const handlers = makeHandlers({ recurring: { id: "r1" } });
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "update",
      taxpayerRfc: "EKU9003173C9",
      id: "r1",
      monto: 2000,
      autoEmit: false,
    });
    expect(calls[0].body).toEqual({
      taxpayerRfc: "EKU9003173C9",
      action: "update",
      id: "r1",
      monto: 2000,
      autoEmit: false,
    });
  });

  it("pause/resume/delete/claim mandan id", async () => {
    for (const action of ["pause", "resume", "delete", "claim"]) {
      const handlers = makeHandlers({ ok: true });
      await handlers.get("fintecia_facturas_recurrentes")!({
        action,
        taxpayerRfc: "EKU9003173C9",
        id: "r1",
      });
      expect(calls[0].body).toEqual({ taxpayerRfc: "EKU9003173C9", action, id: "r1" });
    }
  });

  it("acción desconocida cae al listado", async () => {
    const handlers = makeHandlers({ recurring: [] });
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "LIST",
      taxpayerRfc: "EKU9003173C9",
    });
    expect(calls[0].body).toEqual({ taxpayerRfc: "EKU9003173C9", action: "list" });
  });

  it("create emite recurring_invoice_created (S9 adopción)", async () => {
    const handlers = makeHandlers({ recurring: { id: "r9" } });
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "create",
      taxpayerRfc: "EKU9003173C9",
      receptorRfc: "AAA010101AAA",
      monto: 100,
    });
    expect(events.some((e) => e.event === "recurring_invoice_created" && e.data?.id === "r9")).toBe(true);
  });

  it("pause emite recurring_paused y delete emite recurring_deleted (S9)", async () => {
    const handlers = makeHandlers({ ok: true });
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "pause",
      taxpayerRfc: "EKU9003173C9",
      id: "r1",
    });
    expect(events.some((e) => e.event === "recurring_paused" && e.data?.id === "r1")).toBe(true);

    events.length = 0;
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "delete",
      taxpayerRfc: "EKU9003173C9",
      id: "r1",
    });
    expect(events.some((e) => e.event === "recurring_deleted" && e.data?.id === "r1")).toBe(true);
  });
});
