/**
 * Apertura de PDF de facturas (base64 → viewer de la plataforma).
 *
 * El backend de emisión devuelve el PDF timbrado como `pdfBase64`. Abrirlo con
 * `Linking.openURL('data:application/pdf;base64,…')` no es confiable en React
 * Native (el data-URL no resuelve bien en iOS/Android). Acá:
 * - Nativo: se escribe el PDF al cache y se abre con `File.preview()`
 *   (Quick Look en iOS, `ACTION_VIEW` en Android) — el viewer nativo del SO.
 * - Web: se abre el data-URL en una pestaña (el viewer del browser). En web
 *   `expo-file-system` no está soportado, así que se conserva el data-URL.
 *
 * `react-native` y `expo-file-system` se importan de forma diferida (solo al
 * abrir el PDF) para que los helpers puros de acá sean testeables sin cargar
 * el runtime nativo.
 */

/** Nombre de archivo para el PDF de una factura, con el uuid saneado. */
export function facturaFileName(uuid: string): string {
  const safe = uuid.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `factura-${safe}.pdf`;
}

/** Data-URL `application/pdf` para un PDF en base64 (fallback web). */
export function pdfDataUrl(base64: string): string {
  return `data:application/pdf;base64,${base64}`;
}

/**
 * Abre un PDF (base64) con el viewer de la plataforma.
 * @param base64 Contenido del PDF en base64 (sin el prefijo `data:`).
 * @param filename Nombre del archivo a crear en el cache (solo nativo).
 */
export async function openPdfBase64(base64: string, filename: string): Promise<void> {
  const { Linking, Platform } = await import("react-native");
  if (Platform.OS === "web") {
    return Linking.openURL(pdfDataUrl(base64));
  }
  const { EncodingType, File, Paths } = await import("expo-file-system");
  const file = new File(Paths.cache, filename);
  file.create({ overwrite: true, intermediates: true });
  await file.write(base64, { encoding: EncodingType.Base64 });
  await file.preview({ mimeType: "application/pdf", title: filename });
}
