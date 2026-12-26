/**
 * Puente CSD → Credential (FEP #220, T10 / S10).
 *
 * El descarga usa `Fiel` (nodecfdi sat-ws-descarga-masiva); la EMISIÓN firma con
 * un `Credential` (`@nodecfdi/credentials`). Ambos se construyen desde el mismo
 * material (`.cer` + `.key` + password): acá se crea el `Credential` y se
 * derivan los datos del emisor que exige el `FacturaInput` (rfc, nombre,
 * `NoCertificado`, `Certificado`).
 *
 * El `.key` y el password NUNCA se loguean ni salen de la máquina.
 */

import { Credential } from "@nodecfdi/credentials/node";
import { X509Certificate } from "node:crypto";
import type { FielMaterial } from "../fielProvider.js";
import type { EmisorInput } from "./types.js";

/**
 * Extrae la razón social del CN del subject del certificado. Inline (node:crypto)
 * para NO arrastrar `@nodecfdi/sat-ws-descarga-masiva` al path de emisión (ese
 * paquete usa imports ESM que rompen Jest; ver gotcha en `fiel/fiel.ts`).
 */
function razonSocialFromCert(certPem: string): string | null {
  try {
    const subject = new X509Certificate(certPem).subject;
    const m = subject.match(/^CN=([^\n]+)/m);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

/**
 * Construye el `Credential` de firma desde el material del CSD/FIEL. Lanza si
 * el password no abre el `.key` o el cert no corresponde a la llave (nodecfdi).
 */
export function buildCredential(material: FielMaterial): Credential {
  return Credential.create(material.cer, material.key, material.password);
}

/** Datos del emisor que salen del CSD + el régimen fiscal (que NO está en el cert). */
export interface EmisorCsd {
  emisor: EmisorInput;
  /** Número de serie del CSD (decimal), para el atributo `NoCertificado`. */
  noCertificado: string;
  /** Certificado en PEM (el generador lo normaliza a base64). */
  certificado: string;
}

/**
 * Deriva rfc / nombre / NoCertificado / Certificado desde el `Credential`.
 * El `regimenFiscal` es un dato del contribuyente (no vive en el CSD) y se
 * recibe por parámetro. El `nombreOverride` (razón social EXACTA capturada en
 * "Perfil fiscal") gana sobre el CN cuando viene no-vacío: el CN del cert no
 * siempre coincide carácter por carácter con la razón social registrada ante el
 * SAT (el PAC la valida estricta y rechaza con CFDI40139).
 */
export function emisorFromCredential(
  credential: Credential,
  regimenFiscal: string,
  nombreOverride?: string,
): EmisorCsd {
  const certificate = credential.certificate();
  const pem = certificate.pem();
  // `|| undefined` (no `??`): un override vacío/espacios también debe caer al CN.
  const override = nombreOverride?.trim() || undefined;
  return {
    emisor: {
      rfc: credential.rfc(),
      // Preferencia: la razón social del perfil fiscal (exacta del SAT); si no,
      // el CN del cert. `razonSocialFromCert` (node:crypto) lo lee de forma
      // robusta; `credential.legalName()` como fallback (nodecfdi puede devolver
      // undefined según la estructura del subject).
      nombre: override ?? razonSocialFromCert(pem) ?? credential.legalName() ?? "",
      regimenFiscal,
    },
    // El SAT guarda el NoCertificado como los BYTES ASCII del serial (20 dígitos),
    // no como entero binario. Si los bytes son imprimibles, ese texto ES el
    // NoCertificado; si no (certificados no-SAT con serial binario), se usa el
    // decimal. Usar `.decimal()` a secas da 42 dígitos y el PAC rechaza el CFDI.
    noCertificado: certificate.serialNumber().bytesArePrintable()
      ? certificate.serialNumber().bytes()
      : certificate.serialNumber().decimal(),
    certificado: pem,
  };
}
