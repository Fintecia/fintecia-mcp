# Seguridad

Fintecia es un MCP **local**: corre en tu máquina y maneja tu e-firma y tus CFDI. Este documento describe nuestro modelo de seguridad y cómo reportar vulnerabilidades.

## Modelo de seguridad

### Tu e-firma nunca sale de tu máquina

- El `.cer` y el `.key` se guardan **localmente**, con permisos `0600` (solo tu usuario puede leerlos).
- El `.key` está **cifrado con tu contraseña**; la contraseña vive solo en el **llavero del sistema operativo** (Keychain en macOS, DPAPI en Windows, libsecret en Linux).
- Al firmar o descargar, el proceso usa tu e-firma **sin enviársela a ningún servidor** — ni al modelo de IA ni a Fintecia.

### Qué se sube (y qué no)

- El MCP **parsea tus CFDI localmente** y sube **solo el extracto contable** (RFCs, importes, UUID).
- **Nunca** se sube el XML original ni los sellos digitales (`selloCFD` / `selloSAT`).

### Telemetría (opt-out)

- Enviamos telemetría mínima y **anónima**: qué herramienta se usó, el resultado y la duración.
- **No** recopilamos RFCs, contraseñas, conversaciones ni material de tu e-firma.
- Puedes desactivarla con `FINTECIA_TELEMETRY=off`.

### Autenticación

- El login es **OAuth local** (loopback en `127.0.0.1`): los tokens viven solo en memoria y no se persisten en disco.

### Actualizaciones over-the-air (OTA) de la webapp

La webapp local puede actualizarse sin reinstalar el binario: el MCP descarga un tarball publicado en el site independiente `fintecia-webapp`. Integridad no negociable (la webapp maneja tu e-firma):

- El manifest se sirve por **HTTPS** y declara el **`sha256`** del tarball.
- El cliente **verifica el `sha256`** antes de servir la webapp descargada. Si no coincide (o falla la descarga/extracción), se descarta y se sirve la **seed empaquetada** en el binario (fallback seguro).
- El chequeo es **fire-and-forget** (nunca bloquea el arranque) y se repite a lo sumo una vez por día.
- Se puede desactivar con `FINTECIA_OTA=off`.

### Auto-actualización del binario

El binario standalone también se auto-actualiza (a lo sumo una vez por día). Integridad no negociable:

- La versión y el asset se leen del release de GitHub por **HTTPS**.
- El `sha256` del binario descargado se verifica contra el **`digest`** que GitHub publica por asset. Si no coincide, se descarta y queda el binario actual.
- El reemplazo deja un respaldo `.old` retenido: el binario actual se renombra a `.old` y, si el renombrado del nuevo falla, se restaura. En éxito el `.old` se conserva para recuperación manual (si un release roto no arrancara, podés restaurar la versión anterior renombrando `.old` a mano).
- **No se reinicia solo**: aplicás la actualización al reiniciar el proceso (un restart cortaría la conexión stdio del agente).
- Se desactiva con `FINTECIA_UPDATE_CHECK=off`.

## Reportar una vulnerabilidad

Si encuentras un problema de seguridad, **no abras un issue público**. Escríbenos a **security@evoluciondigital.mx** con los detalles. Te respondemos y coordinamos la divulgación responsable.

---

*Este documento cubre la versión actual del MCP y se actualiza cuando cambia el modelo de seguridad.*
