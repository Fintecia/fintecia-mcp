import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  FileEmitidosStore,
  monthOf,
} from "../../../src/sat/emision/emitidos-store.js";
import { cifradoBinarioLazy, generateKey } from "../../../src/sat/cifrado.js";

describe("monthOf", () => {
  it("deriva YYYY-MM de una fecha ISO-8601", () => {
    expect(monthOf("2026-12-02T12:00:00")).toBe("2026-12");
    expect(monthOf("2026-01-31T23:59:59")).toBe("2026-01");
  });

  it("acepta solo fecha (sin hora)", () => {
    expect(monthOf("2026-12-02")).toBe("2026-12");
  });

  it("lanza con fecha inválida", () => {
    expect(() => monthOf("no-es-fecha")).toThrow(/fecha inválida/);
  });
});

describe("FileEmitidosStore (por mes)", () => {
  let dir: string;
  let store: FileEmitidosStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "emitidos-"));
    store = new FileEmitidosStore(dir);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("guarda el CFDI por mes y lo lista", async () => {
    const uuid = "6F0C2E1A-9B3D-4C7E-8A51-2D4F6B8C0E13";
    const file = await store.save(uuid, "<cfdi/>", "2026-12-02T12:00:00");

    expect(file).toContain(path.join("2026-12", `${uuid}.xml`));
    // El archivo existe y contiene el XML.
    expect(readFileSync(file, "utf8")).toBe("<cfdi/>");

    expect(await store.list("2026-12")).toEqual([`${uuid}.xml`]);
  });

  it("agrupa por mes: dos meses distintos", async () => {
    await store.save("uuid-a", "<a/>", "2026-12-02T12:00:00");
    await store.save("uuid-b", "<b/>", "2026-11-15T10:00:00");

    expect(await store.list("2026-12")).toEqual(["uuid-a.xml"]);
    expect(await store.list("2026-11")).toEqual(["uuid-b.xml"]);
  });

  it("lista vacío para un mes sin emitidos", async () => {
    expect(await store.list("2026-10")).toEqual([]);
  });

  it("borra un CFDI guardado", async () => {
    await store.save("uuid-a", "<a/>", "2026-12-02T12:00:00");
    await store.remove("uuid-a", "2026-12");
    expect(await store.list("2026-12")).toEqual([]);
  });

  it("lanza con un mes inválido", async () => {
    await expect(store.list("2026/12")).rejects.toThrow(/invalid mes/);
  });

  it("lanza con un uuid inválido (no escapa del baseDir)", async () => {
    await expect(
      store.save("../../etc", "<x/>", "2026-12-02T12:00:00"),
    ).rejects.toThrow(/segment/);
  });
});

describe("FileEmitidosStore con cifrado (issue #230)", () => {
  let dir: string;
  let store: FileEmitidosStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "emitidos-cifrado-"));
    store = new FileEmitidosStore(dir, cifradoBinarioLazy(async () => generateKey()));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("guarda el XML cifrado (no en texto plano) y lo lee descifrado", async () => {
    const uuid = "6F0C2E1A-9B3D-4C7E-8A51-2D4F6B8C0E13";
    const file = await store.save(uuid, "<cfdi:Comprobante Total='2320'/>", "2026-12-02T12:00:00");

    // El archivo en disco NO contiene el XML en claro.
    const raw = readFileSync(file, "utf8");
    expect(raw).not.toContain("Comprobante");
    expect(raw).not.toContain("2320");

    // load devuelve el XML original (descifrado).
    expect(await store.load(uuid, "2026-12")).toBe(
      "<cfdi:Comprobante Total='2320'/>",
    );
  });

  it("devuelve null al leer un emitido inexistente", async () => {
    expect(await store.load("no-existe", "2026-12")).toBeNull();
  });
});
