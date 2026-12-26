import { readFileSync } from "node:fs";
import path from "node:path";
import { buildCredential, emisorFromCredential } from "../../../src/sat/emision/csd.js";

// CSD de prueba del SAT (CACX7605101P8, XOCHILT CASAS CHAVEZ). El SAT guarda el
// NoCertificado como texto ASCII dentro del INTEGER del serial, no como entero
// binario — es el caso que ejercita este test (a diferencia del fiel.cer binario).
const CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/csd-ascii.cer"),
  "utf8",
);
const KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/csd-ascii.key"),
  "utf8",
);
const PASSWORD = "12345678a";

describe("emisorFromCredential (serial ASCII del SAT)", () => {
  it("deriva el NoCertificado correcto (bytes ASCII, no decimal)", () => {
    const credential = buildCredential({ cer: CER, key: KEY, password: PASSWORD });
    const { emisor, noCertificado } = emisorFromCredential(credential, "621");

    expect(noCertificado).toBe("30001000000500003316");
    expect(emisor.rfc).toBe("CACX7605101P8");
    expect(emisor.nombre).toBe("XOCHILT CASAS CHAVEZ");
    expect(emisor.regimenFiscal).toBe("621");
  });

  it("usa el nombreOverride (perfil fiscal) en vez del CN", () => {
    const credential = buildCredential({ cer: CER, key: KEY, password: PASSWORD });
    const { emisor } = emisorFromCredential(credential, "621", "XOCHILT CASAS CHÁVEZ (CSF)");

    expect(emisor.rfc).toBe("CACX7605101P8");
    expect(emisor.nombre).toBe("XOCHILT CASAS CHÁVEZ (CSF)");
  });

  it("cae al CN cuando el nombreOverride es null/vacío", () => {
    const credential = buildCredential({ cer: CER, key: KEY, password: PASSWORD });
    expect(emisorFromCredential(credential, "621", "   ").emisor.nombre).toBe(
      "XOCHILT CASAS CHAVEZ",
    );
    expect(emisorFromCredential(credential, "621").emisor.nombre).toBe(
      "XOCHILT CASAS CHAVEZ",
    );
  });
});
