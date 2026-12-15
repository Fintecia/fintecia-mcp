import { normalizeAutoDownloadConfig } from "../src/config.js";

describe("normalizeAutoDownloadConfig", () => {
  it("off por defecto (undefined)", () => {
    expect(normalizeAutoDownloadConfig(undefined)).toEqual({
      enabled: false,
      frequencyHours: 24,
    });
  });

  it("se activa con enabled: true", () => {
    expect(normalizeAutoDownloadConfig({ enabled: true }).enabled).toBe(true);
    expect(normalizeAutoDownloadConfig({ enabled: false }).enabled).toBe(false);
  });

  it("lee frequencyHours y usa 24 por defecto", () => {
    expect(normalizeAutoDownloadConfig({ enabled: true }).frequencyHours).toBe(24);
    expect(
      normalizeAutoDownloadConfig({ enabled: true, frequencyHours: 12 }).frequencyHours,
    ).toBe(12);
  });

  it("frecuencia inválida → default 24", () => {
    expect(normalizeAutoDownloadConfig({ frequencyHours: "abc" }).frequencyHours).toBe(24);
    expect(normalizeAutoDownloadConfig({ frequencyHours: 0 }).frequencyHours).toBe(24);
    expect(normalizeAutoDownloadConfig({ frequencyHours: -5 }).frequencyHours).toBe(24);
  });
});
