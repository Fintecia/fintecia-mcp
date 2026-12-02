import { FacturaDigitalAdapter } from "../../../src/sat/timbre/adapters/factura-digital.js";

function fakeFetch(
  handler: (url: string, init: RequestInit) => Promise<Partial<Response>>,
): typeof fetch {
  return handler as unknown as typeof fetch;
}

describe("FacturaDigitalAdapter (stampxml)", () => {
  it("envía el XML en Base64 al endpoint correcto y parsea UUID + XmlBase64", async () => {
    const xmlTimbrado = "<cfdi:Comprobante TimbreFiscalDigital/>";
    const calls: { url: string; init: RequestInit }[] = [];

    const fetchImpl = fakeFetch(async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          cfdi: {
            UUID: "6F0C2E1A-9B3D-4C7E-8A51-2D4F6B8C0E13",
            XmlBase64: Buffer.from(xmlTimbrado, "utf8").toString("base64"),
          },
        }),
        text: async () => "",
      };
    });

    const adapter = new FacturaDigitalAdapter({
      baseUrl: "https://api.facturadigital.com.mx",
      apiKey: "k-secreta",
      fetchImpl,
    });

    const result = await adapter.stamp("<cfdi:Comprobante/>");

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.facturadigital.com.mx/invoice/stampxml");
    expect(calls[0].init.method).toBe("POST");
    expect((calls[0].init.headers as Record<string, string>)["X-Api-Key"]).toBe(
      "k-secreta",
    );
    // El XML va en Base64 dentro del formulario (URL-encoded por URLSearchParams).
    const form = new URLSearchParams(calls[0].init.body as string);
    expect(form.get("xmlbase64")).toBe(
      Buffer.from("<cfdi:Comprobante/>", "utf8").toString("base64"),
    );

    expect(result.uuid).toBe("6F0C2E1A-9B3D-4C7E-8A51-2D4F6B8C0E13");
    expect(result.xmlTimbrado).toBe(xmlTimbrado);
  });

  it("lanza si la respuesta no es 2xx", async () => {
    const fetchImpl = fakeFetch(async () => ({
      ok: false,
      status: 400,
      text: async () => "falta xmlbase64",
      json: async () => ({}),
    }));
    const adapter = new FacturaDigitalAdapter({
      baseUrl: "https://api.facturadigital.com.mx",
      apiKey: "k",
      fetchImpl,
    });
    await expect(adapter.stamp("<x/>")).rejects.toThrow(/400/);
  });

  it("lanza si la respuesta no trae UUID/XmlBase64", async () => {
    const fetchImpl = fakeFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ cfdi: {} }),
      text: async () => "",
    }));
    const adapter = new FacturaDigitalAdapter({
      baseUrl: "https://api.facturadigital.com.mx",
      apiKey: "k",
      fetchImpl,
    });
    await expect(adapter.stamp("<x/>")).rejects.toThrow(/UUID/);
  });

  it("ping mide latencia y salud según el status", async () => {
    const fetchImpl = fakeFetch(async () => ({ ok: true, status: 200 }));
    const adapter = new FacturaDigitalAdapter({
      baseUrl: "https://api.facturadigital.com.mx",
      apiKey: "k",
      fetchImpl,
    });
    const h = await adapter.ping();
    expect(h.healthy).toBe(true);
    expect(h.latencyMs).not.toBeNull();
  });

  it("ping degrada a no-saludable ante un 5xx", async () => {
    const fetchImpl = fakeFetch(async () => ({ ok: false, status: 503 }));
    const adapter = new FacturaDigitalAdapter({
      baseUrl: "https://api.facturadigital.com.mx",
      apiKey: "k",
      fetchImpl,
    });
    const h = await adapter.ping();
    expect(h.healthy).toBe(false);
  });
});
