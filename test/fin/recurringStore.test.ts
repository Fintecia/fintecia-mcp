import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FileRecurringStore } from "../../src/fin/recurringStore";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "rec-store-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const PREFILL = {
  receptorNombre: "ACME SA de CV",
  receptorCodigoPostal: "01234",
  receptorRegimenFiscalReceptor: "601",
  receptorUsoCFDI: "G03",
  formaPago: "99",
  metodoPago: "PPD",
  moneda: "MXN",
  lugarExpedicion: "01000",
  conceptos: [
    {
      claveProdServ: "84111506",
      cantidad: 1,
      claveUnidad: "E48",
      descripcion: "Suscripción mensual",
      valorUnitario: 1000,
      objetoImp: "01",
      traslados: [{ impuesto: "002", importe: 160 }],
      retenciones: [],
    },
  ],
};

test("confirm persiste el prefill completo (FEP #251 S1)", async () => {
  const store = new FileRecurringStore(path.join(dir, "recurring.json"));
  await store.confirm({
    receptorRfc: "XAXX010101000",
    intervalDays: 30,
    averageAmount: 1000,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
    prefill: PREFILL,
  });

  const state = await store.load();
  expect(state.confirmed).toHaveLength(1);
  const c = state.confirmed[0];
  expect(c.prefill?.receptorNombre).toBe("ACME SA de CV");
  expect(c.prefill?.conceptos).toHaveLength(1);
  expect(c.prefill?.conceptos?.[0].traslados).toEqual([{ impuesto: "002", importe: 160 }]);
});

test("autoEmit default OFF cuando no se pasa (FEP #251 S2)", async () => {
  const store = new FileRecurringStore(path.join(dir, "recurring.json"));
  await store.confirm({
    receptorRfc: "XAXX010101000",
    intervalDays: 30,
    averageAmount: 1000,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
  });
  const c = (await store.load()).confirmed[0];
  expect(c.autoEmit).toBe(false);
});

test("autoEmit true se persiste cuando se pasa explícito", async () => {
  const store = new FileRecurringStore(path.join(dir, "recurring.json"));
  await store.confirm({
    receptorRfc: "XAXX010101000",
    intervalDays: 30,
    averageAmount: 1000,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
    autoEmit: true,
  });
  const c = (await store.load()).confirmed[0];
  expect(c.autoEmit).toBe(true);
});

test("lastEmittedDate se persiste (idempotencia del auto-emit)", async () => {
  const store = new FileRecurringStore(path.join(dir, "recurring.json"));
  await store.confirm({
    receptorRfc: "XAXX010101000",
    intervalDays: 30,
    averageAmount: 1000,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
    lastEmittedDate: "2026-12-01",
  });
  const c = (await store.load()).confirmed[0];
  expect(c.lastEmittedDate).toBe("2026-12-01");
});

test("setAutoEmit cambia el flag de un record confirmado (FEP #251 T3)", async () => {
  const store = new FileRecurringStore(path.join(dir, "recurring.json"));
  await store.confirm({
    receptorRfc: "XAXX010101000",
    intervalDays: 30,
    averageAmount: 1000,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
  });
  expect((await store.load()).confirmed[0].autoEmit).toBe(false);

  await store.setAutoEmit("XAXX010101000", true);
  expect((await store.load()).confirmed[0].autoEmit).toBe(true);

  await store.setAutoEmit("XAXX010101000", false);
  expect((await store.load()).confirmed[0].autoEmit).toBe(false);
});

test("setAutoEmit no toca records de otro RFC", async () => {
  const store = new FileRecurringStore(path.join(dir, "recurring.json"));
  await store.confirm({
    receptorRfc: "AAA010101AAA",
    intervalDays: 30,
    averageAmount: 1000,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
  });
  await store.confirm({
    receptorRfc: "BBB010101BBB",
    intervalDays: 30,
    averageAmount: 1000,
    lastDate: "2026-12-01",
    confirmedAt: "2026-12-22T00:00:00Z",
  });
  await store.setAutoEmit("AAA010101AAA", true);
  const state = await store.load();
  expect(state.confirmed.find((c) => c.receptorRfc === "AAA010101AAA")?.autoEmit).toBe(true);
  expect(state.confirmed.find((c) => c.receptorRfc === "BBB010101BBB")?.autoEmit).toBe(false);
});

test("load() sobre archivo corrupto devuelve objetos independientes (no constante compartida)", async () => {
  // Archivo corrupto → load() cae al catch y devuelve estado fresco cada vez.
  await import("node:fs/promises").then((fs) =>
    fs.writeFile(path.join(dir, "recurring.json"), "{corrupto"),
  );
  const store = new FileRecurringStore(path.join(dir, "recurring.json"));

  const a = await store.load();
  const b = await store.load();
  // Mutar `a` no debe contaminar `b` (el bug previo devolvía una constante).
  a.confirmed.push({ receptorRfc: "AAA010101AAA" } as never);
  expect(b.confirmed).toHaveLength(0);
});
