import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FileEmitidosStore } from "../../../src/sat/emision/emitidos-store.js";
import {
  makeLoadFacturaPpd,
  makePagosPrevios,
  listFacturasPpd,
  validarPagoRequest,
} from "../../../src/sat/emision/pagarPorts.js";

const FACTURA_UUID = "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE";
const REC_UUID = "11111111-2222-3333-4444-555555555555";

/** Factura PPD (TipoDeComprobante I, MetodoPago PPD) con TFD, total 1160.00. */
const FACTURA_PPD_XML = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Fecha="2026-12-01T10:00:00" FormaPago="99" SubTotal="1000.00" Moneda="MXN" Total="1160.00" TipoDeComprobante="I" MetodoPago="PPD" LugarExpedicion="97000" Exportacion="01">
  <cfdi:Emisor Rfc="EMI951202XXX" Nombre="EMISOR TEST SA DE CV" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="REC950101AAA" Nombre="CLIENTE SA DE CV" DomicilioFiscalReceptor="97000" RegimenFiscalReceptor="601" UsoCFDI="G03"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="84111506" Cantidad="1" ClaveUnidad="E48" Descripcion="Servicio" ValorUnitario="1000.00" Importe="1000.00" ObjetoImp="02"/>
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="160.00">
    <cfdi:Traslados><cfdi:Traslado Base="1000.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="160.00"/></cfdi:Traslados>
  </cfdi:Impuestos>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="${FACTURA_UUID}" FechaTimbrado="2026-12-01T10:00:01" RfcProvCertif="CVD100101TFD" NoCertificadoSAT="00001000000508664968" SelloCFD="c2VsbG8tY2Zk" SelloSAT="c2VsbG8tc2F0"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;

/** REC (TipoDeComprobante P) que paga `impPagado` del DoctoRelacionado. */
function recXml(uuid: string, impPagado: string, numParcialidad: string, idDocumento = FACTURA_UUID): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" xmlns:pago20="http://www.sat.gob.mx/Pagos20" Version="4.0" Fecha="2026-12-15T10:00:00" SubTotal="0" Moneda="XXX" Total="0" TipoDeComprobante="P" Exportacion="01" LugarExpedicion="97000">
  <cfdi:Emisor Rfc="EMI951202XXX" Nombre="EMISOR TEST SA DE CV" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="REC950101AAA" Nombre="CLIENTE SA DE CV" DomicilioFiscalReceptor="97000" RegimenFiscalReceptor="601" UsoCFDI="CP01"/>
  <cfdi:Conceptos><cfdi:Concepto ClaveProdServ="84111506" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago" ValorUnitario="0" Importe="0" ObjetoImp="01"/></cfdi:Conceptos>
  <cfdi:Complemento>
    <pago20:Pagos Version="2.0">
      <pago20:Pago FechaPago="2026-12-10T12:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="${impPagado}">
        <pago20:DoctoRelacionado IdDocumento="${idDocumento}" MonedaDR="MXN" NumParcialidad="${numParcialidad}" ImpSaldoAnt="1160.00" ImpPagado="${impPagado}" ImpSaldoInsoluto="660.00" ObjetoImpDR="02"/>
      </pago20:Pago>
    </pago20:Pagos>
    <tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="${uuid}" FechaTimbrado="2026-12-15T10:00:01" RfcProvCertif="CVD100101TFD" NoCertificadoSAT="00001000000508664968" SelloCFD="c2VsbG8tY2Zk" SelloSAT="c2VsbG8tc2F0"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
}

describe("pagarPorts (loadFacturaPpd / pagosPrevios)", () => {
  let dir: string;
  let store: FileEmitidosStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "pagar-ports-"));
    store = new FileEmitidosStore(dir);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("loadFacturaPpd devuelve null si la factura no existe", async () => {
    const load = makeLoadFacturaPpd(store);
    await expect(load(FACTURA_UUID)).resolves.toBeNull();
  });

  it("loadFacturaPpd devuelve total + receptor + objetoImpDR de la factura PPD", async () => {
    await store.save(FACTURA_UUID, FACTURA_PPD_XML, "2026-12-01T10:00:00");
    const load = makeLoadFacturaPpd(store);
    const info = await load(FACTURA_UUID);

    expect(info).not.toBeNull();
    expect(info?.total).toBe(1160);
    expect(info?.objetoImpDR).toBe("02");
    expect(info?.monedaDR).toBe("MXN");
    expect(info?.receptor.rfc).toBe("REC950101AAA");
    expect(info?.receptor.nombre).toBe("CLIENTE SA DE CV");
    expect(info?.receptor.codigoPostal).toBe("97000");
    expect(info?.receptor.regimenFiscalReceptor).toBe("601");
    expect(info?.receptor.usoCfdi).toBe("G03");
  });

  it("loadFacturaPpd devuelve null si el uuid corresponde a un REC (TipoDeComprobante P)", async () => {
    await store.save(REC_UUID, recXml(REC_UUID, "500.00", "1"), "2026-12-15T10:00:00");
    const load = makeLoadFacturaPpd(store);
    await expect(load(REC_UUID)).resolves.toBeNull();
  });

  it("pagosPrevios devuelve [] cuando no hay RECs para la factura", async () => {
    const previos = makePagosPrevios(store);
    await expect(previos(FACTURA_UUID)).resolves.toEqual([]);
  });

  it("pagosPrevios lista los impPagado de los RECs que referencian la factura", async () => {
    await store.save(REC_UUID, recXml(REC_UUID, "500.00", "1"), "2026-12-15T10:00:00");
    await store.save("22222222-3333-4444-5555-666666666666", recXml("22222222-3333-4444-5555-666666666666", "300.00", "2"), "2026-12-16T10:00:00");

    const previos = makePagosPrevios(store);
    await expect(previos(FACTURA_UUID)).resolves.toEqual([500, 300]);
  });

  it("pagosPrevios ignora RECs que referencian otra factura", async () => {
    const otra = "99999999-8888-7777-6666-555555555555";
    await store.save(REC_UUID, recXml(REC_UUID, "500.00", "1", otra), "2026-12-15T10:00:00");

    const previos = makePagosPrevios(store);
    await expect(previos(FACTURA_UUID)).resolves.toEqual([]);
    await expect(previos(otra)).resolves.toEqual([500]);
  });

  it("listFacturasPpd devuelve las facturas PPD con su saldo insoluto", async () => {
    await store.save(FACTURA_UUID, FACTURA_PPD_XML, "2026-12-01T10:00:00");
    await store.save(REC_UUID, recXml(REC_UUID, "500.00", "1"), "2026-12-15T10:00:00");

    const list = await listFacturasPpd(store);
    expect(list).toHaveLength(1);
    expect(list[0].uuid).toBe(FACTURA_UUID);
    expect(list[0].total).toBe(1160);
    expect(list[0].saldoInsoluto).toBe(660);
    expect(list[0].receptorRfc).toBe("REC950101AAA");
    expect(list[0].emisorRfc).toBe("EMI951202XXX");
  });
});

describe("validarPagoRequest (validación del monto)", () => {
  const base = {
    facturaUuid: FACTURA_UUID,
    fechaPago: "2026-12-22T10:00:00",
    formaDePagoP: "03",
  };

  it("acepta un monto válido dentro del saldo", () => {
    const out = validarPagoRequest({ ...base, monto: 500 }, 660);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.value.monto).toBe(500);
  });

  it("acepta centavos (hasta 2 decimales)", () => {
    const out = validarPagoRequest({ ...base, monto: 500.5 }, 660);
    expect(out.ok).toBe(true);
  });

  it("rechaza monto <= 0", () => {
    for (const monto of [0, -1]) {
      const out = validarPagoRequest({ ...base, monto }, 660);
      expect(out.ok).toBe(false);
    }
  });

  it("rechaza monto con más de 2 decimales", () => {
    const out = validarPagoRequest({ ...base, monto: 500.999 }, 660);
    expect(out.ok).toBe(false);
  });

  it("rechaza monto no numérico", () => {
    const out = validarPagoRequest({ ...base, monto: "500" }, 660);
    expect(out.ok).toBe(false);
  });

  it("rechaza sobrepago (monto > saldo insoluto)", () => {
    const out = validarPagoRequest({ ...base, monto: 700 }, 660);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toMatch(/sobrepago|saldo/i);
  });

  it("acepta el pago exacto del saldo restante", () => {
    const out = validarPagoRequest({ ...base, monto: 660 }, 660);
    expect(out.ok).toBe(true);
  });

  it("rechaza facturaUuid vacío", () => {
    const out = validarPagoRequest({ ...base, facturaUuid: "", monto: 500 }, 660);
    expect(out.ok).toBe(false);
  });

  it("rechaza formaDePagoP vacío", () => {
    const out = validarPagoRequest({ ...base, formaDePagoP: "", monto: 500 }, 660);
    expect(out.ok).toBe(false);
  });
});
