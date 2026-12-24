import { inspectCsd } from "../src/fiel/fiel.js";
import { readFileSync } from "node:fs";
import path from "node:path";

// CSD de prueba del SAT (CACX7605101P8) y FIEL de test (ABC831011XYZ).
const CSD_CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/csd-ascii.cer"),
  "utf8",
);
const CSD_KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/csd-ascii.key"),
  "utf8",
);
const FIEL_CER = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.cer"),
  "utf8",
);
const FIEL_KEY = readFileSync(
  path.resolve(process.cwd(), "test/fixtures/fiel.key"),
  "utf8",
);

describe("inspectCsd", () => {
  test("valida un CSD y extrae RFC/razón social", () => {
    const info = inspectCsd(CSD_CER, CSD_KEY, "12345678a");
    expect(info.isValid).toBe(true);
    expect(info.rfc).toBe("CACX7605101P8");
    expect(info.razonSocial).toBe("XOCHILT CASAS CHAVEZ");
    expect(info.validTo).not.toBeNull();
  });

  test("rechaza una e-firma (no es un CSD)", () => {
    expect(() => inspectCsd(FIEL_CER, FIEL_KEY, "test-password")).toThrow(/CSD/);
  });
});
