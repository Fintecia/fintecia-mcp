import { X509Certificate } from "node:crypto";
import { Fiel } from "@nodecfdi/sat-ws-descarga-masiva";
import { Credential } from "@nodecfdi/credentials/node";

/**
 * FIEL inspection — thin wrapper over nodecfdi's `Fiel` (the same library the
 * Fintecia backend uses in `functions/src/sat/ws-auth.ts`).
 *
 * The RFC lives in the X.509 `x500UniqueIdentifier` (OID 2.5.4.45), NOT the CN.
 * nodecfdi's `Fiel.create(...).getRfc()` extracts it consistently with Fintecia,
 * so we do NOT re-implement certificate parsing here.
 *
 * The private key (`keyPem`) and password are never logged, never persisted
 * (the password is re-entered per signing session), and never leave the machine.
 */

export interface FielInfo {
  rfc: string;
  serial: string;
  pem: string;
  /** Legal name (razón social / nombre) from the certificate's CN, if present. */
  razonSocial: string | null;
  isValid: boolean;
  /** Fecha de vencimiento del certificado (ISO-8601), si parseable. */
  validTo: string | null;
}

/**
 * Extrae la fecha de vencimiento del certificado X.509 (notAfter) como
 * ISO-8601. Se usa para notificar la expiración de la e-firma/CSD sin abrir
 * la llave privada (el `.cer` es público). Null cuando el cert no la expone.
 */
export function extractValidTo(certPem: string): string | null {
  try {
    const cert = new X509Certificate(certPem);
    const raw = cert.validTo;
    if (!raw) return null;
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  } catch {
    return null;
  }
}

export interface InspectedFiel {
  fiel: Fiel;
  info: FielInfo;
}

/**
 * Build a nodecfdi Fiel from cert + key + passPhrase and extract its public
 * identity (RFC, serial). Throws when the FIEL is invalid or expired.
 */
/**
 * Extract the holder's legal name (razón social / nombre) from the subject's
 * CN. The RFC lives in `x500UniqueIdentifier` (OID 2.5.4.45), NOT the CN —
 * the CN carries the name. Returns null when the CN is absent.
 */
export function extractRazonSocial(certPem: string): string | null {
  try {
    const subject = new X509Certificate(certPem).subject;
    const m = subject.match(/^CN=([^\n]+)/m);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

export function inspectFiel(
  certPem: string,
  keyPem: string,
  passPhrase: string,
): InspectedFiel {
  const fiel = Fiel.create(certPem, keyPem, passPhrase);

  if (!fiel.isValid()) {
    throw new Error("FIEL inválida o vencida");
  }

  const pem = fiel.getCertificatePemContents();

  return {
    fiel,
    info: {
      rfc: fiel.getRfc(),
      serial: fiel.getCertificateSerial(),
      pem,
      razonSocial: extractRazonSocial(pem),
      isValid: true,
      validTo: extractValidTo(pem),
    },
  };
}

/**
 * CSD inspection — the FIEL path (`inspectFiel`) uses nodecfdi's `Fiel`, whose
 * `isValid()` rejects non-FIEL certificates. A CSD (con `OU` = sucursal) must
 * be validated with `Credential` + `isCsd()` instead.
 */
export function inspectCsd(
  certPem: string,
  keyPem: string,
  passPhrase: string,
): FielInfo {
  const credential = Credential.create(certPem, keyPem, passPhrase);

  if (!credential.isCsd()) {
    throw new Error("No es un Certificado de Sello Digital (CSD)");
  }

  const certificate = credential.certificate();
  if (!certificate.validOn()) {
    throw new Error("CSD vencido o no vigente");
  }

  const pem = certificate.pem();

  return {
    rfc: credential.rfc(),
    serial: certificate.serialNumber().decimal(),
    pem,
    razonSocial: extractRazonSocial(pem),
    isValid: true,
    validTo: extractValidTo(pem),
  };
}
