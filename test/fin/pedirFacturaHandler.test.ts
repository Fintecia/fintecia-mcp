import { describe, expect, it, jest } from "bun:test";
import { createHandlers } from "../../src/handlers.js";

// handlers.ts importa `./fiel/fiel.js` (nodecfdi ESM-only). Lo stubeamos igual
// que recurringHandler.test.ts.
jest.mock("../../src/fiel/fiel.js", () => ({
  extractRazonSocial: () => null,
}));

function text(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text;
}

describe("fintecia_pedir_factura handler (backend-backed)", () => {
  const calls: Array<{ url: string; body: unknown }> = [];

  function makeHandlers(body: unknown = {}) {
    calls.length = 0;
    return createHandlers({
      uploadBaseUrl: "https://api.example",
      getAuthToken: async () => "token",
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

  it("solicitud postea taxpayerRfc + escenario + usoCfdi al endpoint", async () => {
    const handlers = makeHandlers({ escenario: "solicitud", mensaje: "Hola…" });
    const res = JSON.parse(
      text(await handlers.get("fintecia_pedir_factura")!({
        taxpayerRfc: "EKU9003173C9",
        escenario: "solicitud",
        usoCfdi: "G03",
      })),
    );
    expect(res.mensaje).toBe("Hola…");
    expect(calls[0].url).toBe("https://api.example/api/v1/mcp/pedir-factura");
    expect(calls[0].body).toEqual({
      taxpayerRfc: "EKU9003173C9",
      escenario: "solicitud",
      usoCfdi: "G03",
    });
  });

  it("correccion_global pasa el escenario al backend", async () => {
    const handlers = makeHandlers({ mensaje: "motivo 04…" });
    await handlers.get("fintecia_pedir_factura")!({
      taxpayerRfc: "EKU9003173C9",
      escenario: "correccion_global",
      usoCfdi: "G03",
    });
    expect(calls[0].body).toEqual({
      taxpayerRfc: "EKU9003173C9",
      escenario: "correccion_global",
      usoCfdi: "G03",
    });
  });

  it("recurso_negativa no exige usoCfdi y propaga el contexto del gasto", async () => {
    const handlers = makeHandlers({ mensaje: "denuncias@sat.gob.mx…" });
    await handlers.get("fintecia_pedir_factura")!({
      taxpayerRfc: "EKU9003173C9",
      escenario: "recurso_negativa",
      proveedorRfc: "AAA010101AAA",
      proveedorNombre: "Proveedor SA",
      monto: 1160,
      fecha: "2026-12-20",
    });
    expect(calls[0].body).toEqual({
      taxpayerRfc: "EKU9003173C9",
      escenario: "recurso_negativa",
      proveedorRfc: "AAA010101AAA",
      proveedorNombre: "Proveedor SA",
      monto: 1160,
      fecha: "2026-12-20",
    });
  });
});
