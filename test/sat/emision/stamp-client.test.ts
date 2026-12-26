import { describe, expect, it, jest } from "bun:test";
import { makeStampViaBackend } from "../../../src/sat/emision/stamp-client.js";

const BASE_URL = "https://api.example";
const RFC = "ABC831011XYZ";
const XML_SELLADO = '<?xml version="1.0"?><cfdi:Sello="SELLO"/>';
const XML_TIMBRADO = '<?xml version="1.0"?><cfdi:TimbreFiscalDigital UUID="u"/>';

function okResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe("makeStampViaBackend (S6: timbra vía backend)", () => {
  it("hace POST a /api/v1/mcp/stamp con taxpayerRfc + xmlBase64 del sellado", async () => {
    const fetchFn = jest.fn(async () =>
      okResponse({
        ok: true,
        uuid: "uuid-1",
        xmlBase64: Buffer.from(XML_TIMBRADO, "utf8").toString("base64"),
      }),
    );

    const stamp = makeStampViaBackend({
      baseUrl: BASE_URL,
      taxpayerRfc: RFC,
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const result = await stamp(XML_SELLADO);

    expect(result.uuid).toBe("uuid-1");
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/api/v1/mcp/stamp`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ authorization: "Bearer token" });

    const body = JSON.parse(String(init.body)) as {
      taxpayerRfc: string;
      xmlBase64: string;
    };
    expect(body.taxpayerRfc).toBe(RFC);
    expect(body.xmlBase64).toBe(
      Buffer.from(XML_SELLADO, "utf8").toString("base64"),
    );
  });

  it("decodifica el xmlBase64 del timbrado en la respuesta", async () => {
    const fetchFn = jest.fn(async () =>
      okResponse({
        ok: true,
        uuid: "uuid-2",
        xmlBase64: Buffer.from(XML_TIMBRADO, "utf8").toString("base64"),
      }),
    );

    const stamp = makeStampViaBackend({
      baseUrl: BASE_URL,
      taxpayerRfc: RFC,
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const result = await stamp(XML_SELLADO);

    expect(result.xmlTimbrado).toBe(XML_TIMBRADO);
  });

  it("lanza si falta el idToken (no hace fetch)", async () => {
    const fetchFn = jest.fn();

    const stamp = makeStampViaBackend({
      baseUrl: BASE_URL,
      taxpayerRfc: RFC,
      getAuthToken: async () => null,
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(stamp(XML_SELLADO)).rejects.toThrow(/falta el idToken/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("lanza si la respuesta del backend es !ok (error del backend)", async () => {
    const fetchFn = jest.fn(async () =>
      okResponse({ ok: false, error: "PAC sin saldo" }),
    );

    const stamp = makeStampViaBackend({
      baseUrl: BASE_URL,
      taxpayerRfc: RFC,
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(stamp(XML_SELLADO)).rejects.toThrow(/PAC sin saldo/);
  });

  it("lanza si el fetch no es ok (HTTP error)", async () => {
    const fetchFn = jest.fn(async () => okResponse({}, false, 500));

    const stamp = makeStampViaBackend({
      baseUrl: BASE_URL,
      taxpayerRfc: RFC,
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(stamp(XML_SELLADO)).rejects.toThrow(/HTTP 500/);
  });

  it("surfacea el error del PAC cuando el backend responde 502 con body", async () => {
    const fetchFn = jest.fn(async () =>
      okResponse(
        { ok: false, error: "cefidia rechazó el documento: CFDI40139: El campo Nombre del emisor" },
        false,
        502,
      ),
    );

    const stamp = makeStampViaBackend({
      baseUrl: BASE_URL,
      taxpayerRfc: RFC,
      getAuthToken: async () => "token",
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(stamp(XML_SELLADO)).rejects.toThrow(/CFDI40139/);
    await expect(stamp(XML_SELLADO)).rejects.toThrow(/El campo Nombre del emisor/);
  });
});
