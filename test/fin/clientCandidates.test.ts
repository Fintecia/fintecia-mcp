import { deriveClientCandidates, filterCandidates, derivarCandidatos } from "../../src/fin/clientCandidates.js";
import type { CfdiIndexEntry } from "../../src/fin/cfdiIndex.js";

function entry(overrides: Partial<CfdiIndexEntry>): CfdiIndexEntry {
  return {
    uuid: "u",
    emisorNombre: "EMISOR",
    receptorNombre: "CLIENTE",
    emisorRfc: "XAXX010101000",
    receptorRfc: "BBB010101BBB",
    serie: null,
    folio: null,
    fecha: "2026-01-01",
    total: 100,
    tipoDeComprobante: "I",
    metodoPago: null,
    tipo: "emitidos",
    requestKey: "k",
    zipFile: "z",
    entryName: "e",
    ...overrides,
  };
}

describe("deriveClientCandidates", () => {
  it("deriva RFCs distintos de los emitidos e ignora los recibidos", () => {
    const candidates = deriveClientCandidates([
      entry({ receptorRfc: "AAA010101AAA", receptorNombre: "Cliente A" }),
      entry({ receptorRfc: "AAA010101AAA", receptorNombre: "Cliente A" }), // dup
      entry({ receptorRfc: "BBB010101BBB", receptorNombre: null }),
      entry({ tipo: "recibidos", receptorRfc: "CCC010101CCC", receptorNombre: "Proveedor" }),
    ]);
    expect(candidates).toEqual([
      { rfc: "AAA010101AAA", nombre: "Cliente A" },
      { rfc: "BBB010101BBB", nombre: null },
    ]);
  });

  it("rellena el nombre si una entrada posterior lo trae", () => {
    const candidates = deriveClientCandidates([
      entry({ receptorRfc: "AAA010101AAA", receptorNombre: null }),
      entry({ receptorRfc: "AAA010101AAA", receptorNombre: "Cliente A" }),
    ]);
    expect(candidates).toEqual([{ rfc: "AAA010101AAA", nombre: "Cliente A" }]);
  });

  it("la razón social más reciente no-nula gana", () => {
    const candidates = deriveClientCandidates([
      entry({ receptorRfc: "AAA010101AAA", receptorNombre: "Nombre Viejo" }),
      entry({ receptorRfc: "AAA010101AAA", receptorNombre: "Nombre Nuevo" }),
    ]);
    expect(candidates).toEqual([{ rfc: "AAA010101AAA", nombre: "Nombre Nuevo" }]);
  });

  it("devuelve vacío si no hay emitidos", () => {
    expect(deriveClientCandidates([])).toEqual([]);
  });

  it("ordena por RFC", () => {
    const candidates = deriveClientCandidates([
      entry({ receptorRfc: "BBB010101BBB" }),
      entry({ receptorRfc: "AAA010101AAA" }),
    ]);
    expect(candidates.map((c) => c.rfc)).toEqual(["AAA010101AAA", "BBB010101BBB"]);
  });
});

describe("filterCandidates", () => {
  it("filtra por RFC normalizado upper (case-insensitive)", () => {
    const candidates = [
      { rfc: "AAA010101AAA", nombre: "Cliente A" },
      { rfc: "BBB010101BBB", nombre: "Cliente B" },
      { rfc: "CCC010101CCC", nombre: "Cliente C" },
    ];
    const result = filterCandidates(
      candidates,
      new Set(["aaa010101aaa", "CCC010101CCC"]),
    );
    expect(result).toEqual([{ rfc: "BBB010101BBB", nombre: "Cliente B" }]);
  });

  it("devuelve todos si el set de exclusión está vacío", () => {
    const candidates = [{ rfc: "AAA010101AAA", nombre: "Cliente A" }];
    expect(filterCandidates(candidates, new Set())).toEqual(candidates);
  });

  it("devuelve vacío si todos están excluidos", () => {
    const candidates = [{ rfc: "AAA010101AAA", nombre: "Cliente A" }];
    expect(filterCandidates(candidates, new Set(["AAA010101AAA"]))).toEqual([]);
  });
});

describe("derivarCandidatos (deriva + dedupe en una fuente)", () => {
  it("deriva y excluye los RFCs ignorados (case-insensitive)", () => {
    const result = derivarCandidatos(
      [
        entry({ receptorRfc: "AAA010101AAA", receptorNombre: "Cliente A" }),
        entry({ receptorRfc: "BBB010101BBB", receptorNombre: "Cliente B" }),
      ],
      new Set(["aaa010101aaa"]),
    );
    expect(result).toEqual([{ rfc: "BBB010101BBB", nombre: "Cliente B" }]);
  });

  it("sin exclusiones devuelve todos los candidatos", () => {
    const result = derivarCandidatos(
      [entry({ receptorRfc: "AAA010101AAA", receptorNombre: "Cliente A" })],
      new Set(),
    );
    expect(result).toEqual([{ rfc: "AAA010101AAA", nombre: "Cliente A" }]);
  });
});
