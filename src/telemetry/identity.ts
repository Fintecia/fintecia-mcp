/**
 * Identidad del funnel para el link de taxpayer (#197): cierra
 * `installId ↔ uid ↔ channel`. El backend persiste ambos en el taxpayer; con
 * eso los eventos autenticados (`uid`) se unen a la adquisición (`channel`,
 * el REF/`client_id` GA4 de la landing) y a la instalación (`installId`).
 *
 * `channel` se OMITE (no va `null`) cuando no hay REF — adquisición directa o
 * desconocida. Función pura: el caller aporta `installId` y `channel` (los lee
 * `installId.ts` / `installRef.ts`), así el contrato es testeable sin estado.
 */
export function linkIdentityPayload(
  installId: string,
  channel: string | null,
): { installId: string; channel?: string } {
  return { installId, ...(channel ? { channel } : {}) };
}
