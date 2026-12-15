import { normalizeAutoDownloadSettings } from "../src/config.js";

describe("normalizeAutoDownloadSettings", () => {
  it("defaults (undefined)", () => {
    expect(normalizeAutoDownloadSettings(undefined)).toEqual({
      frequencyHours: 24,
      enabledRfcs: [],
    });
  });

  it("lee frequencyHours y usa 24 por defecto", () => {
    expect(normalizeAutoDownloadSettings({ frequencyHours: 12 }).frequencyHours).toBe(12);
    expect(normalizeAutoDownloadSettings({}).frequencyHours).toBe(24);
  });

  it("frecuencia inválida → default 24", () => {
    expect(normalizeAutoDownloadSettings({ frequencyHours: "abc" }).frequencyHours).toBe(24);
    expect(normalizeAutoDownloadSettings({ frequencyHours: 0 }).frequencyHours).toBe(24);
    expect(normalizeAutoDownloadSettings({ frequencyHours: -5 }).frequencyHours).toBe(24);
  });

  it("normaliza enabledRfcs a mayúsculas y filtra vacíos", () => {
    expect(
      normalizeAutoDownloadSettings({ enabledRfcs: ["xaxx010101000", "  ", "ABC123"] }).enabledRfcs,
    ).toEqual(["XAXX010101000", "ABC123"]);
  });

  it("enabledRfcs no-array → []", () => {
    expect(normalizeAutoDownloadSettings({ enabledRfcs: "nope" }).enabledRfcs).toEqual([]);
  });
});
