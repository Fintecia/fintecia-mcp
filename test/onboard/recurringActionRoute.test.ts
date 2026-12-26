import { describe, expect, it, jest } from "bun:test";
import { recurringActionRoute } from "../../src/onboard/routes.js";
import {
  RecurringInvalidAmountError,
  RecurringNotFoundError,
} from "../../src/fin/recurringAction.js";

describe("recurringActionRoute — contrato HTTP (/api/recurring-action)", () => {
  it("acción inválida → 400 (no llama a run)", async () => {
    const run = jest.fn();
    const result = await recurringActionRoute({
      readBody: async () => JSON.stringify({ action: "borrar" }),
      run: run as never,
    });
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ ok: false, error: "invalid action" });
    expect(run).not.toHaveBeenCalled();
  });

  it("body malformado → 400", async () => {
    const result = await recurringActionRoute({
      readBody: async () => "no-json",
      run: async () => ({ confirmed: [], ignored: [], emitted: [] }),
    });
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ ok: false, error: "invalid body" });
  });

  it("confirm → 200 con confirmed", async () => {
    const result = await recurringActionRoute({
      readBody: async () => JSON.stringify({ action: "confirm", receptorRfc: "AAA" }),
      run: async () => ({
        confirmed: [{ receptorRfc: "AAA" } as never],
        ignored: [],
        emitted: [],
      }),
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true, confirmed: [{ receptorRfc: "AAA" }] });
  });

  it("ignore → 200 con ignored", async () => {
    const result = await recurringActionRoute({
      readBody: async () => JSON.stringify({ action: "ignore", receptorRfc: "AAA" }),
      run: async () => ({ confirmed: [], ignored: ["AAA"], emitted: [] }),
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true, ignored: ["AAA"] });
  });

  it("edit de no confirmada → 404", async () => {
    const result = await recurringActionRoute({
      readBody: async () => JSON.stringify({ action: "edit", receptorRfc: "AAA" }),
      run: async () => {
        throw new RecurringNotFoundError();
      },
    });
    expect(result.status).toBe(404);
    expect(result.body).toEqual({ ok: false, error: "factura no confirmada" });
  });

  it("edit con monto no numérico → 400", async () => {
    const result = await recurringActionRoute({
      readBody: async () =>
        JSON.stringify({ action: "edit", receptorRfc: "AAA", averageAmount: "abc" }),
      run: async () => {
        throw new RecurringInvalidAmountError("abc");
      },
    });
    expect(result.status).toBe(400);
    expect((result.body as { error: string }).error).toContain("averageAmount inválido");
  });
});
