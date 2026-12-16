import {
  buildPedirFacturaMessage,
  type ReceptorPedidoFactura,
} from "./pedir-factura";

const receptor: ReceptorPedidoFactura = {
  rfc: "XAXX010101000",
  razonSocial: "Juan Pérez",
  codigoPostal: "06600",
  regimen: "612 · Personas Físicas con Actividades Empresariales",
  usoCfdi: "G03 · Gastos en general",
};

describe("buildPedirFacturaMessage", () => {
  it("incluye los datos fiscales del receptor", () => {
    const msg = buildPedirFacturaMessage(receptor);
    expect(msg).toContain("RFC: XAXX010101000");
    expect(msg).toContain("Nombre / razón social: Juan Pérez");
    expect(msg).toContain("C.P.: 06600");
    expect(msg).toContain("Régimen fiscal: 612 · Personas Físicas con Actividades Empresariales");
    expect(msg).toContain("Uso de CFDI: G03 · Gastos en general");
  });

  it("NO incluye concepto ni monto (son para el usuario, no el proveedor)", () => {
    const msg = buildPedirFacturaMessage(receptor);
    expect(msg).not.toContain("Concepto");
    expect(msg).not.toContain("Monto");
  });

  it("incluye forma de pago solo cuando está presente", () => {
    const sinForma = buildPedirFacturaMessage(receptor);
    expect(sinForma).not.toContain("Forma de pago");

    const conForma = buildPedirFacturaMessage({
      ...receptor,
      formaPago: "03 · Transferencia electrónica de fondos",
    });
    expect(conForma).toContain("Forma de pago: 03 · Transferencia electrónica de fondos");
  });
});
