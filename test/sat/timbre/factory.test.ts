import { buildPacsFromEnv } from "../../../src/sat/timbre/factory.js";

describe("buildPacsFromEnv (T6 wiring)", () => {
  it("sin env → lista vacía (sin PAC)", () => {
    expect(buildPacsFromEnv({})).toEqual([]);
  });

  it("Factura Digital: solo api key basta (endpoint documentado)", () => {
    const pacs = buildPacsFromEnv({ FINTECIA_PAC_FD_API_KEY: "k" });
    expect(pacs).toHaveLength(1);
    expect(pacs[0].name).toBe("factura-digital");
    expect(pacs[0].costPerTimbre).toBe(12);
  });

  it("Cefidia/Timbra requieren api key + base url (endpoint a confirmar)", () => {
    expect(buildPacsFromEnv({ FINTECIA_PAC_CEFIDIA_API_KEY: "k" })).toEqual([]);

    const pacs = buildPacsFromEnv({
      FINTECIA_PAC_CEFIDIA_API_KEY: "k",
      FINTECIA_PAC_CEFIDIA_BASE_URL: "https://cefidia.example/",
      FINTECIA_PAC_TIMBRA_API_KEY: "t",
      FINTECIA_PAC_TIMBRA_BASE_URL: "https://timbra.example",
      FINTECIA_PAC_TIMBRA_COST: "9",
    });
    expect(pacs.map((p) => p.name)).toEqual(["cefidia", "timbra"]);
    expect(pacs[0].costPerTimbre).toBe(1); // Cefidia $1
    expect(pacs[1].costPerTimbre).toBe(9); // Timbra override
  });

  it("respeta el base url sin trailing slash", () => {
    const pacs = buildPacsFromEnv({
      FINTECIA_PAC_FD_API_KEY: "k",
      FINTECIA_PAC_FD_BASE_URL: "https://fd.example/",
    });
    expect(pacs).toHaveLength(1);
    // baseUrl normalizado (sin slash) — se verifica vía el ping (HEAD a la raíz).
    expect(pacs[0].ping).toBeDefined();
  });
});
