import { facturaFileName, pdfDataUrl } from "./pdf";

describe("facturaFileName", () => {
  it("usa el uuid como sufijo del archivo PDF", () => {
    expect(facturaFileName("a1b2c3d4-0000-0000-0000-000000000000")).toBe(
      "factura-a1b2c3d4-0000-0000-0000-000000000000.pdf",
    );
  });

  it("sanea caracteres no seguros para el filesystem", () => {
    expect(facturaFileName("../evil/../../x")).toBe("factura-.._evil_.._.._x.pdf");
  });
});

describe("pdfDataUrl", () => {
  it("arma el data-URL application/pdf base64", () => {
    expect(pdfDataUrl("QUJD")).toBe("data:application/pdf;base64,QUJD");
  });
});
