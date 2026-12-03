import {
  sendFacturaEmail,
  facturaSubject,
} from "../../../src/sat/emision/email.js";

const UUID = "6128396f-c09b-4ec6-8697-43d6e6ec1e51";
const XML = "<cfdi:Comprobante xmlns:cfdi=\"http://www.sat.gob.mx/cfd/4\">x</cfdi:Comprobante>";
const PDF = Buffer.from("%PDF-1.4 fake pdf");
const BASE_URL = "https://app.fintecia.com.mx";

function okFetch(): jest.Mock {
  return jest.fn(async () => ({ ok: true, status: 200 })) as unknown as jest.Mock;
}

const baseDeps = {
  uploadBaseUrl: BASE_URL,
  getAuthToken: async () => "id-token",
};

describe("facturaSubject (T12)", () => {
  it("arma el subject con serie, folio y uuid", () => {
    expect(facturaSubject("A", "100", UUID)).toBe(`Factura A-100 · ${UUID}`);
  });

  it("tolera serie/folio vacíos (mantiene el separador literal)", () => {
    expect(facturaSubject("", "", UUID)).toBe(`Factura - · ${UUID}`);
  });
});

describe("sendFacturaEmail (T12)", () => {
  it("hace POST al backend con body y header correctos", async () => {
    const fetchFn = okFetch();
    const result = await sendFacturaEmail(
      {
        taxpayerRfc: "ABC831011XYZ",
        uuid: UUID,
        xmlTimbrado: XML,
        pdf: PDF,
        emails: ["contador@cliente.com", "admin@cliente.com"],
        serie: "A",
        folio: "100",
      },
      { ...baseDeps, fetchFn: fetchFn as unknown as typeof fetch },
    );

    expect(result.emailStatus).toBe("sent");
    expect(result.emailError).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/api/v1/mcp/send-invoice-email`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer id-token");
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");

    const body = JSON.parse(String(init.body));
    expect(body.taxpayerRfc).toBe("ABC831011XYZ");
    expect(body.to).toEqual(["contador@cliente.com", "admin@cliente.com"]);
    expect(body.subject).toBe(`Factura A-100 · ${UUID}`);
    expect(body.xmlBase64).toBe(Buffer.from(XML, "utf8").toString("base64"));
    expect(body.pdfBase64).toBe(PDF.toString("base64"));
  });

  it("sin uploadBaseUrl → skipped (no lanza, no llama a fetch)", async () => {
    const fetchFn = okFetch();
    const result = await sendFacturaEmail(
      {
        taxpayerRfc: "ABC831011XYZ",
        uuid: UUID,
        xmlTimbrado: XML,
        pdf: PDF,
        emails: ["a@b.com"],
        serie: "A",
        folio: "1",
      },
      { getAuthToken: async () => "id-token", fetchFn: fetchFn as unknown as typeof fetch },
    );

    expect(result.emailStatus).toBe("skipped");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("sin emails → skipped (no lanza, no llama a fetch)", async () => {
    const fetchFn = okFetch();
    const result = await sendFacturaEmail(
      {
        taxpayerRfc: "ABC831011XYZ",
        uuid: UUID,
        xmlTimbrado: XML,
        pdf: PDF,
        emails: [],
        serie: "A",
        folio: "1",
      },
      { ...baseDeps, fetchFn: fetchFn as unknown as typeof fetch },
    );

    expect(result.emailStatus).toBe("skipped");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("sin idToken → skipped (no lanza, no llama a fetch)", async () => {
    const fetchFn = okFetch();
    const result = await sendFacturaEmail(
      {
        taxpayerRfc: "ABC831011XYZ",
        uuid: UUID,
        xmlTimbrado: XML,
        pdf: PDF,
        emails: ["a@b.com"],
        serie: "A",
        folio: "1",
      },
      {
        uploadBaseUrl: BASE_URL,
        getAuthToken: async () => null,
        fetchFn: fetchFn as unknown as typeof fetch,
      },
    );

    expect(result.emailStatus).toBe("skipped");
    expect(result.emailError).toBe("No autenticado: falta el idToken (fintecia_login)");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("error de fetch → failed (no lanza)", async () => {
    const fetchFn = jest.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const result = await sendFacturaEmail(
      {
        taxpayerRfc: "ABC831011XYZ",
        uuid: UUID,
        xmlTimbrado: XML,
        pdf: PDF,
        emails: ["a@b.com"],
        serie: "A",
        folio: "1",
      },
      { ...baseDeps, fetchFn: fetchFn as unknown as typeof fetch },
    );

    expect(result.emailStatus).toBe("failed");
    expect(result.emailError).toBe("ECONNREFUSED");
  });

  it("respuesta no-ok → failed (no lanza)", async () => {
    const fetchFn = jest.fn(async () => ({ ok: false, status: 422 }));
    const result = await sendFacturaEmail(
      {
        taxpayerRfc: "ABC831011XYZ",
        uuid: UUID,
        xmlTimbrado: XML,
        pdf: PDF,
        emails: ["a@b.com"],
        serie: "A",
        folio: "1",
      },
      { ...baseDeps, fetchFn: fetchFn as unknown as typeof fetch },
    );

    expect(result.emailStatus).toBe("failed");
    expect(result.emailError).toContain("422");
  });
});
