import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { procesarCfdiEmitido } from "../../../src/sat/emision/emitir.js";
import { FileEmitidosStore } from "../../../src/sat/emision/emitidos-store.js";

const xml = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/cfdi-ingreso-40.xml"),
  "utf8",
);

describe("procesarCfdiEmitido (T7)", () => {
  let dir: string;
  let store: FileEmitidosStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "emitir-"));
    store = new FileEmitidosStore(dir);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("parsea el CFDI timbrado, deriva el extracto y lo guarda por mes", async () => {
    const result = await procesarCfdiEmitido(xml, store);

    // UUID del TimbreFiscalDigital del fixture.
    expect(result.uuid).toBe("6128396f-c09b-4ec6-8697-43d6e6ec1e51");
    // El extracto conserva los campos contables (y NO los de firma).
    expect(result.extracto.emisorRfc).toBe("XAXX010101000");
    expect(result.extracto.total).toBe(2171.2);
    expect("selloSAT" in result.extracto).toBe(false);

    // Guardado por mes (fecha del CFDI = 2024-01-15).
    expect(result.path).toContain(path.join("2024-01", `${result.uuid}.xml`));
    expect(await store.list("2024-01")).toEqual([`${result.uuid}.xml`]);
  });
});
