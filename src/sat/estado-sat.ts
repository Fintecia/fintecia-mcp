/**
 * Validación SAT post-timbrado (FEP #220, T9 / S9).
 *
 * Consulta el estado del CFDI en el SAT (ConsultaCFDIService, SOAP) para
 * confirmar que quedó VIGENTE tras timbrar. Reusa `@nodecfdi/sat-estado-cfdi`
 * vía import dinámico (el paquete arrastra imports `#src/` que rompen Jest en
 * import estático); las partes puras (`buildExpresionImpresa` y
 * `mapDocumentStatus`) son testeables offline sin el paquete.
 */

export type EstadoSat = "vigente" | "cancelado" | "no_encontrado";

export interface ConsultaEstadoSatInput {
  uuid: string;
  emisorRfc: string;
  receptorRfc: string;
  /** Total exacto del CFDI, a 2 decimales (como el atributo Total). */
  total: string;
}

export interface ConsultaEstadoSatResult {
  estado: EstadoSat;
  esCancelable: boolean;
}

/** Mínimo estructural que `mapDocumentStatus` necesita (sin acoplar al paquete). */
export interface DocumentoStatusLike {
  isActive(): boolean;
  isCancelled(): boolean;
  isNotFound(): boolean;
}

interface EstadoSatResponse {
  document: DocumentoStatusLike;
  cancellable: { isNotCancellable(): boolean };
}

/** Contenido del QR que el SAT espera en `expresionImpresa`. */
export function buildExpresionImpresa(input: ConsultaEstadoSatInput): string {
  return `?re=${input.emisorRfc}&rr=${input.receptorRfc}&tt=${input.total}&id=${input.uuid}`;
}

/** Mapea el estado del documento (SAT) a un enum propio. */
export function mapDocumentStatus(document: DocumentoStatusLike): EstadoSat {
  if (document.isActive()) return "vigente";
  if (document.isCancelled()) return "cancelado";
  return "no_encontrado";
}

/**
 * Consulta el estado del CFDI en el SAT. `execute` es inyectable para tests; por
 * defecto usa el Consumer real (FetchConsumerClient → SOAP del SAT).
 */
export async function consultarEstadoSat(
  input: ConsultaEstadoSatInput,
  execute: (expression: string) => Promise<EstadoSatResponse> = defaultExecute,
): Promise<ConsultaEstadoSatResult> {
  const status = await execute(buildExpresionImpresa(input));
  return {
    estado: mapDocumentStatus(status.document),
    esCancelable: !status.cancellable.isNotCancellable(),
  };
}

async function defaultExecute(expression: string): Promise<EstadoSatResponse> {
  const { Consumer } = await import("@nodecfdi/sat-estado-cfdi");
  const { FetchConsumerClient } = await import(
    "@nodecfdi/sat-estado-cfdi/clients/fetch"
  );
  return new Consumer(new FetchConsumerClient()).execute(expression);
}
