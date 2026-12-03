/**
 * Representación impresa (PDF) del CFDI emitido (FEP #220, T11 / S11).
 *
 * Genera un PDF legible del XML timbrado: emisor/receptor, conceptos con IVA
 * desglosado, totales, UUID + QR (la "expresión impresa" que el SAT verifica).
 * Se genera LOCALMENTE desde el XML timbrado (que nunca sale de la máquina) y
 * es lo que se manda por email (S12).
 *
 * Dependencias: `pdf-lib` (PDF) + `qrcode` (QR PNG) — ambas TS puro, sin
 * binarios nativos (seguro para distribuir en el MCP desktop).
 */

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { buildExpresionImpresa } from "../../public/verify.js";
import { parseCfdiXml } from "../cfdi/parser.js";
import type { CfdiData } from "../cfdi/types.js";

const SAT_VERIFY_URL =
  "https://verificacfdi.facturaelectronica.sat.gob.mx/default.aspx";

/** URL completa del QR (expresión impresa) que el SAT usa para verificar. */
export function qrContent(cfdi: CfdiData): string {
  return (
    SAT_VERIFY_URL +
    buildExpresionImpresa({
      emisorRfc: cfdi.emisorRfc,
      receptorRfc: cfdi.receptorRfc,
      total: cfdi.total,
      uuid: cfdi.uuid,
    })
  );
}

/** Formatea un monto a 2 decimales fijos. */
function mxn(n: number | null | undefined): string {
  return (n ?? 0).toFixed(2);
}

/** Trunca descripciones largas para que no se desborden de la celda. */
function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 48;

/** Personalización de la representación impresa (logo + color de marca). */
export interface PdfBranding {
  /** Color de marca en hex (ej. "#0B57D0"). Default: azul corporativo. */
  brandColor?: string;
  /** Logo en base64 (PNG o JPG). Opcional. */
  logoBase64?: string;
  /** MIME del logo para elegir el embed correcto. Default: image/png. */
  logoMime?: "image/png" | "image/jpeg";
}

/** Hex → componentes RGB 0..1 (para pdf-lib). Fallback al azul corporativo. */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace(/^#/, "");
  const full =
    clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n) || full.length !== 6) {
    return { r: 0x0b / 255, g: 0x57 / 255, b: 0xd0 / 255 }; // #0B57D0
  }
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

export async function buildFacturaPdf(
  xmlTimbrado: string,
  branding: PdfBranding = {},
): Promise<Buffer> {
  const cfdi = parseCfdiXml(xmlTimbrado);
  const brand = hexToRgb(branding.brandColor ?? "#0B57D0");

  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const dark = rgb(0.1, 0.1, 0.1);
  const gray = rgb(0.35, 0.35, 0.35);
  const brandColor = rgb(brand.r, brand.g, brand.b);

  let y = PAGE_H - 60;

  const label = (text: string, x: number, size = 8) => {
    page.drawText(text, { x, y, size, font: bold, color: gray });
  };
  const value = (text: string, x: number, size = 10) => {
    page.drawText(text, { x, y, size, font, color: dark });
  };

  // ── Encabezado ──────────────────────────────────────────────────────────
  if (branding.logoBase64) {
    const img =
      branding.logoMime === "image/jpeg"
        ? await doc.embedJpg(Buffer.from(branding.logoBase64, "base64"))
        : await doc.embedPng(Buffer.from(branding.logoBase64, "base64"));
    page.drawImage(img, { x: MARGIN, y: y - 14, width: 42, height: 42 });
    page.drawText("FACTURA", {
      x: MARGIN + 54,
      y,
      size: 22,
      font: bold,
      color: brandColor,
    });
  } else {
    page.drawText("FACTURA", { x: MARGIN, y, size: 22, font: bold, color: brandColor });
  }
  const folio = [cfdi.serie, cfdi.folio].filter(Boolean).join(" ") || "—";
  page.drawText(`Folio: ${folio}`, {
    x: PAGE_W - MARGIN - 180,
    y: y + 6,
    size: 12,
    font: bold,
    color: dark,
  });
  page.drawText(`Fecha: ${cfdi.fecha}`, {
    x: PAGE_W - MARGIN - 180,
    y: y - 10,
    size: 9,
    font,
    color: gray,
  });
  y -= 48;

  // ── Emisor / Receptor ───────────────────────────────────────────────────
  page.drawText("EMISOR", { x: MARGIN, y, size: 8, font: bold, color: gray });
  y -= 14;
  page.drawText(cfdi.emisorNombre ?? cfdi.emisorRfc, {
    x: MARGIN,
    y,
    size: 11,
    font: bold,
    color: dark,
  });
  y -= 14;
  page.drawText(`RFC: ${cfdi.emisorRfc} · Régimen: ${cfdi.emisorRegimenFiscal}`, {
    x: MARGIN,
    y,
    size: 9,
    font,
    color: dark,
  });
  y -= 30;

  page.drawText("RECEPTOR", { x: MARGIN, y, size: 8, font: bold, color: gray });
  y -= 14;
  page.drawText(cfdi.receptorNombre ?? cfdi.receptorRfc, {
    x: MARGIN,
    y,
    size: 11,
    font: bold,
    color: dark,
  });
  y -= 14;
  const receptorMeta = [
    `RFC: ${cfdi.receptorRfc}`,
    cfdi.receptorUsoCFDI ? `Uso CFDI: ${cfdi.receptorUsoCFDI}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  page.drawText(receptorMeta, { x: MARGIN, y, size: 9, font, color: dark });
  y -= 30;

  // ── Datos de la factura ─────────────────────────────────────────────────
  const datos = [
    ["Forma de pago", cfdi.formaPago ?? "—"],
    ["Método de pago", cfdi.metodoPago ?? "—"],
    ["Moneda", cfdi.moneda],
    ["Lugar de expedición", cfdi.lugarExpedicion ?? "—"],
  ];
  for (const [k, v] of datos) {
    label(k, MARGIN);
    value(v, MARGIN + 130);
    y -= 14;
  }
  y -= 16;

  // ── Tabla de conceptos ──────────────────────────────────────────────────
  const colClave = MARGIN;
  const colDesc = MARGIN + 90;
  const colCant = MARGIN + 300;
  const colVU = MARGIN + 360;
  const colImp = MARGIN + 440;

  page.drawText("Clave", { x: colClave, y, size: 8, font: bold, color: gray });
  page.drawText("Descripción", { x: colDesc, y, size: 8, font: bold, color: gray });
  page.drawText("Cant.", { x: colCant, y, size: 8, font: bold, color: gray });
  page.drawText("P. unit.", { x: colVU, y, size: 8, font: bold, color: gray });
  page.drawText("Importe", { x: colImp, y, size: 8, font: bold, color: gray });
  y -= 4;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_W - MARGIN, y },
    thickness: 1,
    color: gray,
  });
  y -= 16;

  for (const c of cfdi.conceptos) {
    page.drawText(c.claveProdServ, { x: colClave, y, size: 8, font, color: dark });
    page.drawText(truncate(c.descripcion, 40), {
      x: colDesc,
      y,
      size: 8,
      font,
      color: dark,
    });
    page.drawText(String(c.cantidad), { x: colCant, y, size: 8, font, color: dark });
    page.drawText(mxn(c.valorUnitario), { x: colVU, y, size: 8, font, color: dark });
    page.drawText(mxn(c.importe), { x: colImp, y, size: 8, font, color: dark });
    y -= 14;
  }
  y -= 6;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_W - MARGIN, y },
    thickness: 1,
    color: gray,
  });
  y -= 20;

  // ── Totales ─────────────────────────────────────────────────────────────
  const totalX = PAGE_W - MARGIN - 180;
  const totalLine = (k: string, v: string, useBold = false) => {
    page.drawText(k, { x: totalX, y, size: 10, font: useBold ? bold : font, color: dark });
    page.drawText(v, {
      x: totalX + 120,
      y,
      size: 10,
      font: useBold ? bold : font,
      color: dark,
    });
    y -= 16;
  };
  totalLine("Subtotal", `$ ${mxn(cfdi.subtotal)}`);
  if (cfdi.totalImpuestosTrasladados != null && cfdi.totalImpuestosTrasladados > 0) {
    totalLine("IVA trasladado", `$ ${mxn(cfdi.totalImpuestosTrasladados)}`);
  }
  if (cfdi.totalImpuestosRetenidos != null && cfdi.totalImpuestosRetenidos > 0) {
    totalLine("ISR retenido", `$ ${mxn(cfdi.totalImpuestosRetenidos)}`);
  }
  totalLine("TOTAL", `$ ${mxn(cfdi.total)}`, true);
  y -= 16;

  // ── UUID + timbrado ─────────────────────────────────────────────────────
  page.drawText("Folio fiscal (UUID)", {
    x: MARGIN,
    y,
    size: 8,
    font: bold,
    color: gray,
  });
  y -= 14;
  page.drawText(cfdi.uuid, { x: MARGIN, y, size: 10, font, color: dark });
  y -= 16;
  page.drawText(`Timbrado: ${cfdi.fechaTimbrado}`, {
    x: MARGIN,
    y,
    size: 9,
    font,
    color: gray,
  });

  // ── QR (expresión impresa) ──────────────────────────────────────────────
  const qrPng = await QRCode.toBuffer(qrContent(cfdi), {
    type: "png",
    width: 128,
    margin: 1,
    errorCorrectionLevel: "M",
  });
  const qrImage = await doc.embedPng(qrPng);
  const qrSize = 110;
  page.drawImage(qrImage, {
    x: PAGE_W - MARGIN - qrSize,
    y: PAGE_H - 60 - qrSize,
    width: qrSize,
    height: qrSize,
  });
  page.drawText("Verificación SAT", {
    x: PAGE_W - MARGIN - qrSize,
    y: PAGE_H - 60 - qrSize - 12,
    size: 7,
    font,
    color: gray,
  });

  return Buffer.from(await doc.save());
}
