import {
  buildExpresionImpresa,
  consultarEstadoSat,
  mapDocumentStatus,
} from "../../src/sat/estado-sat.js";
import type { DocumentoStatusLike } from "../../src/sat/estado-sat.js";

const INPUT = {
  uuid: "6128396f-c09b-4ec6-8697-43d6e6ec1e51",
  emisorRfc: "XAXX010101000",
  receptorRfc: "AAA010101AAA",
  total: "2171.20",
};

function doc(estado: "vigente" | "cancelado" | "no_encontrado"): DocumentoStatusLike {
  return {
    isActive: () => estado === "vigente",
    isCancelled: () => estado === "cancelado",
    isNotFound: () => estado === "no_encontrado",
  };
}

describe("buildExpresionImpresa", () => {
  it("arma el QR string en el orden re/rr/tt/id", () => {
    expect(buildExpresionImpresa(INPUT)).toBe(
      "?re=XAXX010101000&rr=AAA010101AAA&tt=2171.20&id=6128396f-c09b-4ec6-8697-43d6e6ec1e51",
    );
  });
});

describe("mapDocumentStatus", () => {
  it("mapea Active→vigente, Cancelled→cancelado, NotFound→no_encontrado", () => {
    expect(mapDocumentStatus(doc("vigente"))).toBe("vigente");
    expect(mapDocumentStatus(doc("cancelado"))).toBe("cancelado");
    expect(mapDocumentStatus(doc("no_encontrado"))).toBe("no_encontrado");
  });
});

describe("consultarEstadoSat (mapeo)", () => {
  it("devuelve vigente + esCancelable", async () => {
    const r = await consultarEstadoSat(INPUT, async () => ({
      document: doc("vigente"),
      cancellable: { isNotCancellable: () => false },
    }));
    expect(r).toEqual({ estado: "vigente", esCancelable: true });
  });

  it("devuelve cancelado", async () => {
    const r = await consultarEstadoSat(INPUT, async () => ({
      document: doc("cancelado"),
      cancellable: { isNotCancellable: () => true },
    }));
    expect(r).toEqual({ estado: "cancelado", esCancelable: false });
  });

  it("devuelve no_encontrado", async () => {
    const r = await consultarEstadoSat(INPUT, async () => ({
      document: doc("no_encontrado"),
      cancellable: { isNotCancellable: () => true },
    }));
    expect(r.estado).toBe("no_encontrado");
  });
});
