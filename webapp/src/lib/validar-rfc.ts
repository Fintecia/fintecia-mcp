/**
 * Validación del RFC (Registro Federal de Contribuyentes) — pura, testeable.
 *
 * Formato SAT: 3 letras (persona moral) o 4 (persona física), seguidas de 6
 * dígitos (fecha) y una homoclave de 3 caracteres alfanuméricos. Se normaliza a
 * mayúsculas antes de validar (el RFC siempre se escribe en mayúsculas).
 */

const RFC_RE = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/;

/** True si el RFC tiene un formato válido (12 PM / 13 PF). */
export function esRfcValido(rfc: string): boolean {
  return RFC_RE.test((rfc ?? '').trim().toUpperCase());
}
