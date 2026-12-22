import { generateRecXml } from "../../../src/sat/emision/pago-generator.js";
import type { RecInput } from "../../../src/sat/emision/types.js";

const input: RecInput = {
  serie: "P",
  folio: "1",
  fecha: "2026-12-22T10:00:00",
  exportacion: "01",
  lugarExpedicion: "97000",
  emisor: {
    rfc: "XAXX010101000",
    nombre: "FINTECIA SA DE CV",
    regimenFiscal: "601",
  },
  receptor: {
    rfc: "AAA010101AAA",
    nombre: "CLIENTE SA DE CV",
    codigoPostal: "97000",
    regimenFiscalReceptor: "601",
    usoCfdi: "G03",
  },
  pagos: [
    {
      fechaPago: "2026-12-22T10:00:00",
      formaDePagoP: "03",
      monedaP: "MXN",
      monto: 5000,
      doctosRelacionados: [
        {
          idDocumento: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE",
          monedaDR: "MXN",
          numParcialidad: 1,
          impSaldoAnt: 10000,
          impPagado: 5000,
          impSaldoInsoluto: 5000,
          objetoImpDR: "02",
        },
      ],
    },
  ],
  noCertificado: "00001000000000000001",
  certificado: "-----BEGIN CERTIFICATE-----\nMIIBkTCB+w==\n-----END CERTIFICATE-----",
};

describe("generateRecXml (REC, TipoDeComprobante P)", () => {
  const xml = generateRecXml(input);

  it("genera un comprobante P 4.0 con SubTotal/Total 0 y Moneda XXX", () => {
    expect(xml).toContain('TipoDeComprobante="P"');
    expect(xml).toContain('Version="4.0"');
    expect(xml).toContain('Sello=""');
    expect(xml).toContain('SubTotal="0"');
    expect(xml).toContain('Total="0"');
    expect(xml).toContain('Moneda="XXX"');
    expect(xml).toContain('xmlns:cfdi="http://www.sat.gob.mx/cfd/4"');
    expect(xml).toContain('xmlns:pago20="http://www.sat.gob.mx/Pagos20"');
  });

  it("NO lleva FormaPago ni MetodoPago en el Comprobante (van en el Pago)", () => {
    expect(xml).not.toContain('FormaPago=');
    expect(xml).not.toContain('MetodoPago=');
  });

  it("emite el concepto Pago obligatorio (84111506 / ACT / ObjetoImp 01)", () => {
    expect(xml).toContain(
      '<cfdi:Concepto ClaveProdServ="84111506" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago" ValorUnitario="0" Importe="0" ObjetoImp="01"/>',
    );
    expect(xml).not.toContain('<cfdi:Impuestos');
  });

  it("emite el complemento pago20:Pagos Version 2.0 con el Pago", () => {
    expect(xml).toContain('<pago20:Pagos Version="2.0">');
    expect(xml).toContain(
      '<pago20:Pago FechaPago="2026-12-22T10:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="5000.00">',
    );
  });

  it("emite el DoctoRelacionado con los importes derivados y NumParcialidad entero", () => {
    expect(xml).toContain(
      '<pago20:DoctoRelacionado IdDocumento="AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE" MonedaDR="MXN" NumParcialidad="1" ImpSaldoAnt="10000.00" ImpPagado="5000.00" ImpSaldoInsoluto="5000.00" ObjetoImpDR="02"/>',
    );
  });

  it("normaliza el Certificado a base64 sin cabeceras", () => {
    expect(xml).toContain('Certificado="MIIBkTCB+w=="');
    expect(xml).not.toContain("BEGIN CERTIFICATE");
  });

  it("incluye Emisor/Receptor del Anexo 20", () => {
    expect(xml).toContain('Rfc="XAXX010101000"');
    expect(xml).toContain('DomicilioFiscalReceptor="97000"');
    expect(xml).toContain('UsoCFDI="G03"');
  });

  it("omite TipoCambioP y EquivalenciaDR cuando no vienen", () => {
    expect(xml).not.toContain("TipoCambioP");
    expect(xml).not.toContain("EquivalenciaDR");
  });

  it("emite TipoCambioP y EquivalenciaDR cuando vienen (Pago en moneda distinta)", () => {
    const con: RecInput = {
      ...input,
      pagos: [
        {
          fechaPago: "2026-12-22T10:00:00",
          formaDePagoP: "03",
          monedaP: "USD",
          tipoCambioP: 20.5,
          monto: 5000,
          doctosRelacionados: [
            {
              idDocumento: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE",
              monedaDR: "MXN",
              equivalenciaDR: 20.5,
              numParcialidad: 1,
              impSaldoAnt: 10000,
              impPagado: 5000,
              impSaldoInsoluto: 5000,
              objetoImpDR: "02",
            },
          ],
        },
      ],
    };
    const out = generateRecXml(con);
    expect(out).toContain('MonedaP="USD" TipoCambioP="20.50"');
    expect(out).toContain('MonedaDR="MXN" EquivalenciaDR="20.50"');
  });

  it("soporta múltiples pagos en un solo REC", () => {
    const con: RecInput = {
      ...input,
      pagos: [
        input.pagos[0],
        {
          fechaPago: "2026-12-22T11:00:00",
          formaDePagoP: "03",
          monedaP: "MXN",
          monto: 2000,
          doctosRelacionados: [
            {
              idDocumento: "BBBBBBBB-CCCC-DDDD-EEEE-FFFFFFFFFFFF",
              monedaDR: "MXN",
              numParcialidad: 1,
              impSaldoAnt: 2000,
              impPagado: 2000,
              impSaldoInsoluto: 0,
              objetoImpDR: "02",
            },
          ],
        },
      ],
    };
    const out = generateRecXml(con);
    expect(out.match(/<pago20:Pago /g)).toHaveLength(2);
    expect(out).toContain('Monto="2000.00"');
  });
});
