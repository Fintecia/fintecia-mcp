/**
 * "Pedir factura" — mensaje pre-escrito con los datos del receptor.
 *
 * El receptor comparte solo la info que el SAT pide (RFC, nombre/razón social,
 * C.P., régimen, uso de CFDI y — opcional — forma de pago) para que el proveedor
 * emita la factura nominativa correcta. El concepto y el monto son para el
 * usuario (identificar el gasto), NO se envían: el proveedor ya los tiene.
 *
 * Función pura (texto a partir de datos), testeable y sin side-effects.
 */

export interface ReceptorPedidoFactura {
  /** RFC del receptor (el contribuyente activo del selector). */
  rfc: string;
  /** Razón social / nombre del receptor. */
  razonSocial: string;
  /** Código postal del domicilio fiscal. */
  codigoPostal: string;
  /** Régimen fiscal del receptor (primario). */
  regimen: string;
  /** Uso de CFDI que el receptor quiere (clave · descripción). */
  usoCfdi: string;
  /** Forma de pago (clave · descripción). Opcional. */
  formaPago?: string;
}

/** Mensaje pre-escrito para pedir la factura de una compra. */
export function buildPedirFacturaMessage(receptor: ReceptorPedidoFactura): string {
  const lines = [
    "Hola, necesito la factura de mi compra.",
    "",
    "Mis datos fiscales:",
    `RFC: ${receptor.rfc}`,
    `Nombre / razón social: ${receptor.razonSocial}`,
    `C.P.: ${receptor.codigoPostal}`,
    `Régimen fiscal: ${receptor.regimen}`,
    `Uso de CFDI: ${receptor.usoCfdi}`,
  ];
  if (receptor.formaPago) lines.push(`Forma de pago: ${receptor.formaPago}`);
  lines.push("", "Gracias.");
  return lines.join("\n");
}
