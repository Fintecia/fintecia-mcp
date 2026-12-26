import { FileFielStore } from "../src/fiel/store.js";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.cer"),
  "utf8",
);
const KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.key"),
  "utf8",
);

describe("FileFielStore (multi-taxpayer)", () => {
  let dir: string;
  let store: FileFielStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fiel-store-"));
    store = new FileFielStore(dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("round-trips a FIEL keyed by RFC", async () => {
    await store.store({ tipo: "fiel", rfc: "ABC831011XYZ", certPem: CER, keyPem: KEY });

    const loaded = await store.load("ABC831011XYZ");
    expect(loaded).not.toBeNull();
    expect(loaded!.certPem).toBe(CER);
    expect(loaded!.keyPem).toBe(KEY);
  });

  test("lists multiple taxpayers", async () => {
    await store.store({ tipo: "fiel", rfc: "AAA010101AAA", certPem: CER, keyPem: KEY });
    await store.store({ tipo: "fiel", rfc: "XYZ010101000", certPem: CER, keyPem: KEY });
    expect(await store.list()).toEqual(["AAA010101AAA", "XYZ010101000"]);
  });

  test("remove deletes a taxpayer", async () => {
    await store.store({ tipo: "fiel", rfc: "AAA010101AAA", certPem: CER, keyPem: KEY });
    await store.remove("AAA010101AAA");
    expect(await store.load("AAA010101AAA")).toBeNull();
    expect(await store.list()).toEqual([]);
  });

  test("rejects invalid RFC (path traversal guard)", async () => {
    await expect(
      store.store({ tipo: "fiel", rfc: "../../etc", certPem: CER, keyPem: KEY }),
    ).rejects.toThrow(/invalid RFC/);
  });

  test("writes the private key owner-only (0600)", async () => {
    await store.store({ tipo: "fiel", rfc: "ABC831011XYZ", certPem: CER, keyPem: KEY });
    const { stat } = await import("node:fs/promises");
    const keyPath = path.join(dir, "ABC831011XYZ", "private.key");
    const mode = (await stat(keyPath)).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  test("CSD y e-firma conviven en archivos separados (mismo RFC)", async () => {
    await store.store({ tipo: "fiel", rfc: "ABC831011XYZ", certPem: CER, keyPem: KEY });
    await store.store({ tipo: "csd", rfc: "ABC831011XYZ", certPem: "CSD-CER", keyPem: "CSD-KEY" });

    const fiel = await store.load("ABC831011XYZ", "fiel");
    const csd = await store.load("ABC831011XYZ", "csd");
    expect(fiel!.certPem).toBe(CER);
    expect(csd!.certPem).toBe("CSD-CER");
    expect(csd!.keyPem).toBe("CSD-KEY");
    expect(csd!.tipo).toBe("csd");
  });

  test("remove solo borra el tipo indicado", async () => {
    await store.store({ tipo: "fiel", rfc: "ABC831011XYZ", certPem: CER, keyPem: KEY });
    await store.store({ tipo: "csd", rfc: "ABC831011XYZ", certPem: "CSD-CER", keyPem: "CSD-KEY" });

    await store.remove("ABC831011XYZ", "csd");
    expect(await store.load("ABC831011XYZ", "csd")).toBeNull();
    expect(await store.load("ABC831011XYZ", "fiel")).not.toBeNull();
  });

  test("storeCsdKey guarda la .key pendiente (sin .cer todavía)", async () => {
    await store.storeCsdKey("ABC831011XYZ", "PENDING-KEY");
    expect(await store.hasPendingCsd("ABC831011XYZ")).toBe(true);
    // Sin .cer, no es un CSD completo: load("csd") es null.
    expect(await store.load("ABC831011XYZ", "csd")).toBeNull();
  });

  test("hasPendingCsd es false cuando no hay .key", async () => {
    expect(await store.hasPendingCsd("ABC831011XYZ")).toBe(false);
  });

  test("completeCsd escribe el .cer y deja el CSD completo", async () => {
    await store.storeCsdKey("ABC831011XYZ", "PENDING-KEY");
    await store.completeCsd("ABC831011XYZ", "CSD-CER");

    expect(await store.hasPendingCsd("ABC831011XYZ")).toBe(false);
    const csd = await store.load("ABC831011XYZ", "csd");
    expect(csd!.certPem).toBe("CSD-CER");
    expect(csd!.keyPem).toBe("PENDING-KEY");
  });

  test("un CSD completo (store) no se reporta como pendiente", async () => {
    await store.store({ tipo: "csd", rfc: "ABC831011XYZ", certPem: "CSD-CER", keyPem: "CSD-KEY" });
    expect(await store.hasPendingCsd("ABC831011XYZ")).toBe(false);
  });

  test("loadCsdKey devuelve la .key pendiente y null sin ella", async () => {
    expect(await store.loadCsdKey("ABC831011XYZ")).toBeNull();
    await store.storeCsdKey("ABC831011XYZ", "PENDING-KEY");
    expect(await store.loadCsdKey("ABC831011XYZ")).toBe("PENDING-KEY");
  });

  test("listPendingCsd lista solo RFCs con .key pendiente (sin .cer)", async () => {
    await store.storeCsdKey("AAA010101AAA", "K1");
    await store.storeCsdKey("XYZ010101000", "K2");
    // CSD completo: no debe aparecer como pendiente.
    await store.store({ tipo: "csd", rfc: "BBB010101BBB", certPem: "C", keyPem: "K" });
    // e-firma (no CSD): tampoco.
    await store.store({ tipo: "fiel", rfc: "CCC010101CCC", certPem: CER, keyPem: KEY });

    expect(await store.listPendingCsd()).toEqual(["AAA010101AAA", "XYZ010101000"]);
  });
});
