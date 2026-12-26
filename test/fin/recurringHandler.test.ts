import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHandlers } from "../../src/handlers.js";
import { FileRecurringStore } from "../../src/fin/recurringStore.js";

// handlers.ts importa `./fiel/fiel.js` (nodecfdi ESM-only). Lo stubeamos igual
// que cfdi-emitir-handler.test.ts.
jest.mock("../../src/fiel/fiel.js", () => ({
  extractRazonSocial: () => null,
}));

function text(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text;
}

describe("fintecia_facturas_recurrentes handler (dispatch tool)", () => {
  let dir: string;
  let store: FileRecurringStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "recurring-handler-"));
    store = new FileRecurringStore(path.join(dir, "recurring.json"));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function makeHandlers(fetchFn?: (url: unknown) => Promise<unknown>) {
    return createHandlers({
      recurringStore: store,
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
      fetchFn: (fetchFn ?? (async () => ({
        ok: true,
        status: 200,
        json: async () => ({ invoices: [] }),
      }))) as unknown as typeof fetch,
    });
  }

  it("confirm persiste el receptor vía recurringAction", async () => {
    const handlers = makeHandlers();
    const res = JSON.parse(
      text(await handlers.get("fintecia_facturas_recurrentes")!({
        action: "confirm",
        receptorRfc: "AAA010101AAA",
        taxpayerRfc: "EKU9003173C9",
        averageAmount: 1000,
      })),
    );
    expect(res.ok).toBe(true);
    expect(res.confirmed.map((c: { receptorRfc: string }) => c.receptorRfc)).toContain(
      "AAA010101AAA",
    );
  });

  it("toggle-autoEmit prende el flag de una confirmada", async () => {
    const handlers = makeHandlers();
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "confirm",
      receptorRfc: "AAA010101AAA",
      taxpayerRfc: "EKU9003173C9",
    });
    const res = JSON.parse(
      text(await handlers.get("fintecia_facturas_recurrentes")!({
        action: "toggle-autoEmit",
        receptorRfc: "AAA010101AAA",
        taxpayerRfc: "EKU9003173C9",
        autoEmit: true,
      })),
    );
    expect(res.confirmed[0].autoEmit).toBe(true);
  });

  it("edit sin averageAmount conserva el promedio existente", async () => {
    const handlers = makeHandlers();
    await handlers.get("fintecia_facturas_recurrentes")!({
      action: "confirm",
      receptorRfc: "AAA010101AAA",
      taxpayerRfc: "EKU9003173C9",
      averageAmount: 1000,
    });
    const res = JSON.parse(
      text(await handlers.get("fintecia_facturas_recurrentes")!({
        action: "edit",
        receptorRfc: "AAA010101AAA",
        taxpayerRfc: "EKU9003173C9",
      })),
    );
    expect(res.confirmed[0].averageAmount).toBe(1000);
  });

  it("acción desconocida cae al listado (fall through, no TypeError)", async () => {
    const listCalls: string[] = [];
    const handlers = makeHandlers(async (url) => {
      listCalls.push(String(url));
      return { ok: true, status: 200, json: async () => ({ invoices: [] }) };
    });
    const res = JSON.parse(
      text(await handlers.get("fintecia_facturas_recurrentes")!({
        action: "LIST", // mayúscula / typo
        taxpayerRfc: "EKU9003173C9",
      })),
    );
    expect(res.invoices).toEqual([]);
    expect(listCalls).toHaveLength(1);
    expect(listCalls[0]).toContain("/api/v1/mcp/recurring-invoices");
  });
});
