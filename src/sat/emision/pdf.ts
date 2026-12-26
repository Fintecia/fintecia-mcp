/**
 * Representación impresa (PDF) del CFDI emitido (FEP #220, T11 / S11).
 *
 * Genera un PDF legible del XML timbrado: emisor/receptor, conceptos con IVA
 * desglosado, totales (incl. importe con letra), bloque de timbrado (sellos +
 * nº de certificado), leyenda de representación impresa, UUID + QR (la
 * "expresión impresa" que el SAT verifica). Se genera LOCALMENTE desde el XML
 * timbrado (que nunca sale de la máquina) y es lo que se manda por email (S12).
 *
 * Los campos PDF-only (ej. `NoCertificado` del emisor) se extraen acá desde el
 * XML crudo SIN tocar `parseCfdiXml`/`CfdiData`, para preservar la invariante
 * A1 (byte-equivalencia con el backend). La cadena original del complemento de
 * certificación digital del SAT NO se muestra: requiere la transformación XSLT
 * en línea (Saxon-B + red), indisponible offline (ver `src/sat/cfdi/seal.ts`).
 *
 * Dependencias: `pdf-lib` (PDF) + `qrcode` (QR PNG) — ambas TS puro, sin
 * binarios nativos (seguro para distribuir en el MCP desktop).
 */

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { XMLParser } from "fast-xml-parser";
import { buildExpresionImpresa } from "../../public/verify.js";
import { parseCfdiXml } from "../cfdi/parser.js";
import type { CfdiData } from "../cfdi/types.js";
import { montoEnLetra } from "./monto-en-letra.js";

const SAT_VERIFY_URL =
  "https://verificacfdi.facturaelectronica.sat.gob.mx/default.aspx";

/** Leyenda exigida por RMF 2.7.1.7 en toda representación impresa. */
export const LEYENDA_REPRESENTACION_IMPRESA =
  "Este documento es una representación impresa de un CFDI";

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

/** Parte un texto largo en líneas de a lo sumo `maxChars`. */
function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let remaining = text;
  while (remaining.length > maxChars) {
    lines.push(remaining.slice(0, maxChars));
    remaining = remaining.slice(maxChars);
  }
  if (remaining.length > 0) lines.push(remaining);
  return lines;
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 48;

/**
 * Catálogos SAT (subconjunto de códigos frecuentes). La representación impresa
 * muestra el código + etiqueta legible; si el código no está mapeado, se
 * muestra solo el código. Fuente: catálogos c_RegimenFiscal, c_UsoCFDI,
 * c_FormaPago, c_MetodoPago, c_Moneda (SAT).
 */
export const REGIMEN_FISCAL: Record<string, string> = {
  "601": "General de Ley Personas Morales",
  "603": "Personas Morales con Fines no Lucrativos",
  "605": "Sueldos y Salarios e Ingresos Asimilados a Salarios",
  "606": "Arrendamiento",
  "607": "Régimen de Enajenación o Adquisición de Bienes",
  "608": "Demás ingresos",
  "610": "Residentes en el Extranjero sin Establecimiento Permanente en México",
  "611": "Ingresos por Dividendos (socios y accionistas)",
  "612": "Personas Físicas con Actividades Empresariales y Profesionales",
  "614": "Ingresos por intereses",
  "616": "Sin obligaciones fiscales",
  "621": "Incorporación Fiscal",
  "625": "Régimen de las Actividades Empresariales con ingresos a través de Plataformas Tecnológicas",
  "626": "Régimen Simplificado de Confianza",
};

export const USO_CFDI: Record<string, string> = {
  "G01": "Adquisición de mercancías",
  "G02": "Devoluciones, descuentos o bonificaciones",
  "G03": "Gastos en general",
  "I01": "Construcciones",
  "I02": "Mobiliario y equipo de oficina por inversiones",
  "I03": "Equipo de transporte",
  "I04": "Equipo de cómputo y accesorios",
  "I06": "Comunicaciones telefónicas",
  "I08": "Otra maquinaria y equipo",
  "D01": "Honorarios médicos, dentales y gastos hospitalarios",
  "D04": "Donativos",
  "D07": "Primas por seguros de gastos médicos",
  "D10": "Pagos por servicios educativos (colegiaturas)",
  "S01": "Sin efectos fiscales",
  "CP01": "Pagos",
  "CN01": "Nómina",
};

export const FORMA_PAGO: Record<string, string> = {
  "01": "Efectivo",
  "02": "Cheque nominativo",
  "03": "Transferencia electrónica de fondos",
  "04": "Tarjeta de crédito",
  "05": "Monedero electrónico",
  "06": "Dinero electrónico",
  "08": "Vales de despensa",
  "28": "Tarjeta de débito",
  "29": "Tarjeta de servicios",
  "30": "Aplicación de anticipos",
  "99": "Por definir",
};

export const METODO_PAGO: Record<string, string> = {
  PUE: "Pago en una sola exhibición",
  PPD: "Pago en parcialidades o diferido",
};

export const MONEDA: Record<string, string> = {
  MXN: "Peso Mexicano",
  USD: "Dólar americano",
  XXX: "Moneda no aplicable (PUE)",
};

/**
 * Código + etiqueta legible ("601 · General de Ley Personas Morales") o solo el
 * código si no está en el catálogo; "—" para null/undefined.
 */
export function withLabel(
  codigo: string | null | undefined,
  catalogo: Record<string, string>,
): string {
  if (!codigo) return "—";
  const label = catalogo[codigo];
  return label ? `${codigo} · ${label}` : codigo;
}

/** ISO (YYYY-MM-DDTHH:MM:SS) → "DD/MM/YYYY HH:MM:SS" (representación impresa). */
export function formatFecha(fecha: string): string {
  const m = fecha.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return fecha;
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}:${m[6]}`;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
});

/**
 * Extrae `NoCertificado` (nº de serie del CSD del emisor) del Comprobante, sin
 * tocar `parseCfdiXml`/`CfdiData`. Devuelve null si el atributo no está presente.
 */
export function extractNoCertificado(xml: string): string | null {
  const parsed = xmlParser.parse(xml);
  const comprobante = parsed["cfdi:Comprobante"] || parsed["Comprobante"];
  return comprobante?.["@_NoCertificado"] || null;
}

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
  const noCertificado = extractNoCertificado(xmlTimbrado);
  const brand = hexToRgb(branding.brandColor ?? "#0B57D0");

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const dark = rgb(0.1, 0.1, 0.1);
  const gray = rgb(0.35, 0.35, 0.35);
  const brandColor = rgb(brand.r, brand.g, brand.b);

  let page = doc.addPage([PAGE_W, PAGE_H]);
  const firstPage = page; // el QR vive arriba a la derecha de la página 1.
  let y = PAGE_H - 60;

  // Añade página si el contenido siguiente no cabe (evita cortar el timbrado).
  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    }
  };

  const label = (text: string, x: number, size = 8) => {
    page.drawText(text, { x, y, size, font: bold, color: gray });
  };
  const value = (text: string, x: number, size = 10) => {
    page.drawText(text, { x, y, size, font, color: dark });
  };
  const drawWrapped = (text: string, x: number, size: number, maxChars: number) => {
    for (const line of wrapText(text, maxChars)) {
      ensureSpace(size + 4);
      page.drawText(line, { x, y, size, font, color: dark });
      y -= size + 4;
    }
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
  page.drawText(`Fecha: ${formatFecha(cfdi.fecha)}`, {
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
  page.drawText(
    `RFC: ${cfdi.emisorRfc} · Régimen: ${withLabel(cfdi.emisorRegimenFiscal, REGIMEN_FISCAL)}`,
    { x: MARGIN, y, size: 9, font, color: dark },
  );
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
  page.drawText(`RFC: ${cfdi.receptorRfc}`, { x: MARGIN, y, size: 9, font, color: dark });
  y -= 13;
  const receptorMeta = [
    cfdi.receptorDomicilioFiscalReceptor
      ? `CP: ${cfdi.receptorDomicilioFiscalReceptor}`
      : "",
    cfdi.receptorUsoCFDI ? `Uso CFDI: ${withLabel(cfdi.receptorUsoCFDI, USO_CFDI)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  page.drawText(receptorMeta, { x: MARGIN, y, size: 9, font, color: dark });
  y -= 13;
  if (cfdi.receptorRegimenFiscalReceptor) {
    page.drawText(
      `Régimen fiscal: ${withLabel(cfdi.receptorRegimenFiscalReceptor, REGIMEN_FISCAL)}`,
      { x: MARGIN, y, size: 9, font, color: dark },
    );
    y -= 13;
  }
  y -= 17;

  // ── Datos de la factura ─────────────────────────────────────────────────
  const datos: Array<[string, string]> = [
    ["Forma de pago", withLabel(cfdi.formaPago, FORMA_PAGO)],
    ["Método de pago", withLabel(cfdi.metodoPago, METODO_PAGO)],
    ["Moneda", withLabel(cfdi.moneda, MONEDA)],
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
  const colUnidad = MARGIN + 84;
  const colDesc = MARGIN + 128;
  const colCant = MARGIN + 292;
  const colVU = MARGIN + 352;
  const colImp = MARGIN + 432;

  page.drawText("Clave", { x: colClave, y, size: 8, font: bold, color: gray });
  page.drawText("Unidad", { x: colUnidad, y, size: 8, font: bold, color: gray });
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
    ensureSpace(14);
    page.drawText(c.claveProdServ, { x: colClave, y, size: 8, font, color: dark });
    page.drawText(c.claveUnidad, { x: colUnidad, y, size: 8, font, color: dark });
    page.drawText(truncate(c.descripcion, 36), {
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

  // ── Totales + importe con letra ─────────────────────────────────────────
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
  y -= 8;
  page.drawText(montoEnLetra(cfdi.total), {
    x: MARGIN,
    y,
    size: 8,
    font: bold,
    color: dark,
  });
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
  page.drawText(`Timbrado: ${formatFecha(cfdi.fechaTimbrado)}`, {
    x: MARGIN,
    y,
    size: 9,
    font,
    color: gray,
  });
  y -= 20;

  // ── Bloque TIMBRADO (RMF 2.7.1.7) ───────────────────────────────────────
  ensureSpace(150);
  page.drawText("TIMBRADO", { x: MARGIN, y, size: 8, font: bold, color: gray });
  y -= 14;
  label("Sello digital del emisor:", MARGIN, 7);
  y -= 11;
  drawWrapped(cfdi.selloCFD ?? "—", MARGIN, 7, 100);
  y -= 6;
  label("Sello digital del SAT:", MARGIN, 7);
  y -= 11;
  drawWrapped(cfdi.selloSAT ?? "—", MARGIN, 7, 100);
  y -= 6;
  page.drawText(
    "Cadena original del complemento de certificación digital del SAT: no incluida (requiere transformación XSLT en línea)",
    { x: MARGIN, y, size: 7, font, color: gray },
  );
  y -= 12;
  page.drawText(
    `Nº de serie del certificado del emisor: ${noCertificado ?? "—"}`,
    { x: MARGIN, y, size: 8, font, color: dark },
  );
  y -= 12;
  page.drawText(
    `Nº de serie del certificado del SAT: ${cfdi.noCertificadoSAT ?? "—"}`,
    { x: MARGIN, y, size: 8, font, color: dark },
  );
  y -= 16;

  // ── Leyenda ─────────────────────────────────────────────────────────────
  ensureSpace(12);
  page.drawText(LEYENDA_REPRESENTACION_IMPRESA, {
    x: MARGIN,
    y,
    size: 7,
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
  firstPage.drawImage(qrImage, {
    x: PAGE_W - MARGIN - qrSize,
    y: PAGE_H - 60 - qrSize,
    width: qrSize,
    height: qrSize,
  });
  firstPage.drawText("Verificación SAT", {
    x: PAGE_W - MARGIN - qrSize,
    y: PAGE_H - 60 - qrSize - 12,
    size: 7,
    font,
    color: gray,
  });

  return Buffer.from(await doc.save());
}
