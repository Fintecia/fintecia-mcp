// Orquestación compartida "generar la solicitud de CSD" (T1).
//
// Une el store de Identidad Fiscal (que guarda la e-firma como PEM + contraseña
// en el keychain) con el motor `generarCSD` (que espera los bytes DER). Todo
// corre local: la e-firma nunca sale de la máquina y el resultado (.key/.sdg/.req)
// se produce en memoria para que el caller decida qué persistir/exponer.

import { generarCSD, type ArchivosCSD } from "./generar.js";
import { pemToDer } from "./pem.js";

/** Material de la e-firma en el formato del store (PEM + contraseña del keychain). */
export interface EfirmaMaterial {
  cer: string;
  key: string;
  password: string;
}

export interface SolicitudCsdInput {
  rfc: string;
  sucursal: string;
  contrasena: string;
}

export interface SolicitudCsdDeps {
  /** Carga la e-firma local (PEM + contraseña del keychain). Devuelve null si no hay. */
  loadFiel: (rfc: string, tipo?: "fiel" | "csd") => Promise<EfirmaMaterial | null>;
  /** Motor de generación (por defecto `generarCSD`; inyectable en tests). */
  generar?: (input: {
    sucursal: string;
    contrasena: string;
    efirmaCer: Uint8Array;
    efirmaKey: Uint8Array;
    efirmaContrasena: string;
  }) => Promise<ArchivosCSD>;
}

/** No hay e-firma local para ese RFC. */
export class SinEfirmaError extends Error {
  constructor(rfc: string) {
    super(
      `No hay e-firma local para el RFC ${rfc}. Conéctala primero en el onboarding (Identidad fiscal).`,
    );
    this.name = "SinEfirmaError";
  }
}

/**
 * Genera la solicitud de CSD (.key + .sdg + .req) desde la e-firma local del RFC.
 * Carga el material (PEM), lo convierte a DER y delega en el motor.
 */
export async function solicitudCsd(
  input: SolicitudCsdInput,
  deps: SolicitudCsdDeps,
): Promise<ArchivosCSD> {
  const rfc = input.rfc.trim().toUpperCase();
  const material = await deps.loadFiel(rfc, "fiel");
  if (!material) {
    throw new SinEfirmaError(rfc);
  }

  const generar = deps.generar ?? generarCSD;
  return generar({
    sucursal: input.sucursal,
    contrasena: input.contrasena,
    efirmaCer: pemToDer(material.cer),
    efirmaKey: pemToDer(material.key),
    efirmaContrasena: material.password,
  });
}
