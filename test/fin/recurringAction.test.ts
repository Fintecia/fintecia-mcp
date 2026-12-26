import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FileRecurringStore } from "../../src/fin/recurringStore.js";
import { recurringAction, RecurringNotFoundError } from "../../src/fin/recurringAction.js";

const RFC = "RRR010101RRR";

describe("recurringAction (orquestación compartida)", () => {
  let dir: string;
  let store: FileRecurringStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "recurring-action-"));
    store = new FileRecurringStore(path.join(dir, "recurring.json"));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("confirm persiste el record y normaliza el RFC", async () => {
    const state = await recurringAction(store, {
      action: "confirm",
      receptorRfc: RFC.toLowerCase(),
      emisorRfc: "EKU9003173C9",
      intervalDays: 30,
      averageAmount: 1000,
      lastDate: "2026-12-01",
      autoEmit: true,
    });
    expect(state.confirmed).toHaveLength(1);
    expect(state.confirmed[0].receptorRfc).toBe(RFC);
    expect(state.confirmed[0].autoEmit).toBe(true);
  });

  it("ignore quita del confirmed y agrega a ignored", async () => {
    await recurringAction(store, {
      action: "confirm",
      receptorRfc: RFC,
      emisorRfc: "EKU9003173C9",
    });
    const state = await recurringAction(store, { action: "ignore", receptorRfc: RFC });
    expect(state.confirmed).toHaveLength(0);
    expect(state.ignored).toContain(RFC);
  });

  it("toggle-autoEmit prende el autoEmit de una confirmada", async () => {
    await recurringAction(store, {
      action: "confirm",
      receptorRfc: RFC,
      emisorRfc: "EKU9003173C9",
    });
    const state = await recurringAction(store, {
      action: "toggle-autoEmit",
      receptorRfc: RFC,
      autoEmit: true,
    });
    expect(state.confirmed[0].autoEmit).toBe(true);
  });

  it("edit actualiza el monto promedio conservando el resto", async () => {
    await recurringAction(store, {
      action: "confirm",
      receptorRfc: RFC,
      emisorRfc: "EKU9003173C9",
      intervalDays: 30,
      averageAmount: 1000,
      lastDate: "2026-12-01",
    });
    const state = await recurringAction(store, {
      action: "edit",
      receptorRfc: RFC,
      averageAmount: 2500,
    });
    expect(state.confirmed[0].averageAmount).toBe(2500);
    expect(state.confirmed[0].intervalDays).toBe(30);
  });

  it("edit sin monto (undefined) conserva el promedio existente (no lo pisa a 0)", async () => {
    await recurringAction(store, {
      action: "confirm",
      receptorRfc: RFC,
      emisorRfc: "EKU9003173C9",
      averageAmount: 1000,
    });
    const state = await recurringAction(store, {
      action: "edit",
      receptorRfc: RFC,
      averageAmount: undefined,
    });
    expect(state.confirmed[0].averageAmount).toBe(1000);
  });

  it("edit con monto no numérico lanza (no reporta éxito silencioso)", async () => {
    await recurringAction(store, {
      action: "confirm",
      receptorRfc: RFC,
      emisorRfc: "EKU9003173C9",
      averageAmount: 1000,
    });
    await expect(
      recurringAction(store, {
        action: "edit",
        receptorRfc: RFC,
        // @ts-expect-error string no numérico, a propósito
        averageAmount: "2.500,00",
      }),
    ).rejects.toThrow(/averageAmount inválido/);
  });

  it("edit de una factura no confirmada lanza RecurringNotFoundError", async () => {
    await expect(
      recurringAction(store, { action: "edit", receptorRfc: RFC, averageAmount: 1 }),
    ).rejects.toThrow(RecurringNotFoundError);
  });

  it("una acción desconocida lanza un error tipado (no devuelve undefined)", async () => {
    await expect(
      // @ts-expect-error acción fuera de la unión, a propósito
      recurringAction(store, { action: "borrar", receptorRfc: RFC }),
    ).rejects.toThrow(/acción recurrente no soportada/);
  });
});
