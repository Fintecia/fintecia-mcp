import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FileFolioStore, DEFAULT_SERIE, DEFAULT_FOLIO_INICIAL } from "../../src/fin/folioStore.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "folio-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("FileFolioStore", () => {
  test("arranca en los defaults (serie A, folio 1) y avanza consecutivo", async () => {
    const store = new FileFolioStore(path.join(dir, "folio.json"));
    expect(await store.getSerie("XAXX010101000")).toBe(DEFAULT_SERIE);

    const a = await store.nextFolio("XAXX010101000");
    const b = await store.nextFolio("XAXX010101000");
    expect(a).toEqual({ serie: DEFAULT_SERIE, folio: String(DEFAULT_FOLIO_INICIAL) });
    expect(b.folio).toBe(String(DEFAULT_FOLIO_INICIAL + 1));
  });

  test("es global por contribuyente (facturas + REC comparten el consecutivo)", async () => {
    const store = new FileFolioStore(path.join(dir, "folio.json"));
    const f1 = await store.nextFolio("XAXX010101000");
    const f2 = await store.nextFolio("XAXX010101000");
    expect([f1.folio, f2.folio]).toEqual(["1", "2"]);
  });

  test("el consecutivo es independiente por RFC", async () => {
    const store = new FileFolioStore(path.join(dir, "folio.json"));
    await store.nextFolio("RFC111111111");
    await store.nextFolio("RFC111111111");
    const otro = await store.nextFolio("RFC222222222");
    expect(otro.folio).toBe("1");
  });

  test("configure setea serie y folio inicial", async () => {
    const store = new FileFolioStore(path.join(dir, "folio.json"));
    await store.configure("XAXX010101000", { serie: "F", folioInicial: 100 });
    const a = await store.nextFolio("XAXX010101000");
    expect(a).toEqual({ serie: "F", folio: "100" });
    const b = await store.nextFolio("XAXX010101000");
    expect(b.folio).toBe("101");
  });

  test("nextFolio concurrente no repite folio (mutex)", async () => {
    const store = new FileFolioStore(path.join(dir, "folio.json"));
    const results = await Promise.all(
      Array.from({ length: 20 }, () => store.nextFolio("XAXX010101000")),
    );
    const folios = results.map((r) => Number(r.folio));
    expect(new Set(folios).size).toBe(20); // sin duplicados
    expect(Math.max(...folios)).toBe(20);
  });
});
