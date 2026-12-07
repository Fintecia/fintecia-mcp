/**
 * Lógica pura del build de binarios (FEP #220, asset OTA Fase 1).
 *
 * Extraída de `build-binary.ts` para ser testeable sin ejecutar `Bun.build`.
 * El script reusa estas funciones; los tests las cubren sin efectos.
 */

/**
 * Decide si el build de binarios debe fallar por falta de seed. En release
 * (`FINTECIA_REQUIRE_SEED === "1"`) la webapp debe estar embebida; si el build
 * web no dejó `webapp/dist/index.html`, se aborta para no publicar un binario
 * sin seed. El build local (sin la var o con otro valor) conserva el fallback
 * del login HTML.
 */
export function failFastMissingSeed(
  requireSeed: string | undefined,
  seedIndexExists: boolean,
): boolean {
  return requireSeed === "1" && !seedIndexExists;
}
