/**
 * Validación pura de la emisión "facturar en un clic" (FEP #220).
 *
 * Extraída de `src/app/emitir.tsx` para ser testeable sin React: el guard de
 * monto y los mensajes de error viven acá, con la misma semántica que el
 * componente. Sin dependencias de React Native.
 */

/**
 * Un monto de emisión (cantidad o valor unitario) es válido si es un número
 * finito y estrictamente positivo. Rechaza cero, negativos, NaN, Infinity y
 * cadenas no numéricas. El producto `cantidad × valor` no basta como guard:
 * `-2 × -50` da positivo y sería un monto sin sentido.
 */
export function esMontoPositivo(valor: string): boolean {
  const num = Number(valor);
  return Number.isFinite(num) && num > 0;
}

/**
 * Mensaje de error del guard de emisión, o `null` si todo es válido. El orden
 * importa: cliente → descripción → monto (coincide con la UI original).
 */
export function mensajeErrorEmision(params: {
  selected: boolean;
  descripcion: string;
  cantidad: string;
  valorUnitario: string;
}): string | null {
  if (!params.selected) {
    return 'Elige un cliente antes de facturar.';
  }
  if (!params.descripcion.trim()) {
    return 'Completa la descripción del concepto.';
  }
  if (
    !esMontoPositivo(params.cantidad) ||
    !esMontoPositivo(params.valorUnitario)
  ) {
    return 'La cantidad y el valor unitario deben ser números mayores a cero.';
  }
  return null;
}
