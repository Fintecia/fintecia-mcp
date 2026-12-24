// Orquestación: de la e.firma + sucursal + contraseña a los archivos del CSD (.key/.req/.sdg).
// Sin DOM. El nombre/RFC/CURP del sello no se escriben: salen de la e.firma (como Certifica).

import { crearRequerimiento } from "./csr.js";
import { abrirEfirma, ErrorEfirma, type Titular } from "./efirma.js";
import { ensobretar } from "./sobre.js";
import { crearZip } from "./zip.js";
import { exportarPkcs8, generarLlaves } from "./llaves.js";
import { cifrarLlavePrivada, validarContrasena } from "./pkcs8.js";
import { armarSubject } from "./subject.js";
import { nombreArchivo, nombreEnZip } from "./nombres.js";

export type Solicitud = {
  /** Nombre de la sucursal o unidad (máx. 64). */
  sucursal: string;
  /** Contraseña de la llave privada del CSD a generar (8–256, ASCII). */
  contrasena: string;
  /** .cer de la e.firma (DER). */
  efirmaCer: Uint8Array;
  /** .key de la e.firma (PKCS#8 cifrado, DER). */
  efirmaKey: Uint8Array;
  /** Contraseña de la e.firma. */
  efirmaContrasena: string;
};

export type Campo = "sucursal" | "contrasena" | "efirma";

/** Error ligado a un campo de la solicitud. */
export class ErrorCampo extends Error {
  constructor(
    readonly campo: Campo,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorCampo";
  }
}

export type ArchivosCSD = {
  /** Llave privada del CSD cifrada (PKCS#8 EncryptedPrivateKeyInfo, DER). */
  key: Uint8Array;
  /** Lo que se sube a CertiSAT Web: el .req en un ZIP, firmado con la e.firma. */
  sdg: Uint8Array;
  /** El requerimiento suelto (PKCS#10 DER), solo para pruebas. */
  req: Uint8Array;
  nombreKey: string;
  nombreSdg: string;
  titular: Titular;
};

export async function generarCSD(s: Solicitud, ahora = new Date()): Promise<ArchivosCSD> {
  if (!s.sucursal.trim()) throw new ErrorCampo("sucursal", "Falta el nombre de la sucursal o unidad.");
  const v = validarContrasena(s.contrasena);
  if (!v.ok) throw new ErrorCampo("contrasena", v.error);

  let efirma;
  try {
    efirma = await abrirEfirma(s.efirmaCer, s.efirmaKey, s.efirmaContrasena, ahora);
  } catch (e) {
    if (e instanceof ErrorEfirma) throw new ErrorCampo("efirma", e.message);
    throw e;
  }
  const t = efirma.titular;

  const subject = armarSubject({
    rfc: t.rfc,
    curp: t.curp || undefined,
    rfcRepresentante: t.rfcRepresentante,
    curpRepresentante: t.curpRepresentante,
    nombre: t.nombre,
    sucursal: s.sucursal,
  });

  const llaves = await generarLlaves();
  const pkcs8 = await exportarPkcs8(llaves);
  try {
    const key = await cifrarLlavePrivada(pkcs8, s.contrasena);
    const req = await crearRequerimiento(subject, llaves);
    const zip = await crearZip([{ nombre: nombreEnZip(t.rfc, s.sucursal, ahora), datos: req, fecha: ahora }]);
    const sdg = await ensobretar(zip, efirma.certificado, efirma.llave, { fecha: ahora });
    const base = nombreArchivo(t.rfc, s.sucursal);
    return { key, sdg, req, nombreKey: `${base}.key`, nombreSdg: `${base}.sdg`, titular: t };
  } finally {
    pkcs8.fill(0);
  }
}
