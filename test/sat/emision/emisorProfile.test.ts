import {
  findTaxpayer,
  razonSocialFromProfile,
  resolverRazonSocial,
} from "../../../src/sat/emision/emisorProfile.js";

const PROFILE = {
  uid: "u1",
  taxpayers: [
    { rfc: "EVO2305091E7", razonSocial: "EVOLUGITAL S.A.S. DE C.V.", regimenFiscal: "601" },
    { rfc: "CACX7605101P8", razonSocial: null, regimenFiscal: "621" },
    { rfc: "AAA010101AAA", regimenFiscal: "612" },
  ],
};

describe("emisorProfile (razón social del perfil fiscal)", () => {
  it("resuelve la razón social del taxpayer por RFC (case-insensitive)", () => {
    expect(razonSocialFromProfile(PROFILE, "evo2305091e7")).toBe(
      "EVOLUGITAL S.A.S. DE C.V.",
    );
    expect(findTaxpayer(PROFILE, "EVO2305091E7")?.razonSocial).toBe(
      "EVOLUGITAL S.A.S. DE C.V.",
    );
  });

  it("devuelve null si el taxpayer no tiene razón social", () => {
    expect(razonSocialFromProfile(PROFILE, "CACX7605101P8")).toBeNull();
    expect(razonSocialFromProfile(PROFILE, "AAA010101AAA")).toBeNull();
  });

  it("devuelve null si el RFC no está en el perfil o el payload es inválido", () => {
    expect(razonSocialFromProfile(PROFILE, "ZZZ999999ZZZ")).toBeNull();
    expect(razonSocialFromProfile(null, "EVO2305091E7")).toBeNull();
    expect(razonSocialFromProfile({ taxpayers: null }, "EVO2305091E7")).toBeNull();
  });

  it("resolverRazonSocial lee el perfil vía readRaw y no lanza ante fallo", async () => {
    const rs = await resolverRazonSocial(async () => PROFILE, "EVO2305091E7");
    expect(rs).toBe("EVOLUGITAL S.A.S. DE C.V.");

    const fallback = await resolverRazonSocial(async () => {
      throw new Error("sin red");
    }, "EVO2305091E7");
    expect(fallback).toBeNull();
  });
});
