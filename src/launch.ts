import { execFile } from "node:child_process";
import { fstatSync } from "node:fs";

/**
 * Detección del modo de arranque + apertura del browser (webapp-first).
 *
 * El binario es dual: sirve la webapp por HTTP (127.0.0.1:3210) y el protocolo
 * MCP por stdio. stdio no tiene evento de "conexión" (es un pipe que existe
 * desde el spawn), así que la decisión "¿abro el browser?" se toma por el
 * ENTORNO de lanzamiento:
 *   - stdin es TTY            → un humano (doble clic / terminal) → interactivo
 *   - stdin es FIFO (pipe)    → un host MCP nos spawneó por stdio → agente
 *   - stdin es socket         → un host MCP nos spawneó por stdio → agente
 *   - stdin cerrado / /dev/null / otro → doble clic GUI → interactivo
 *
 * Lógica pura (`classifyLaunch`, `shouldOpenBrowser`) separada de los efectos
 * (`detectLaunchMode`, `openBrowser`) para poder testearla sin tocar el proceso.
 */

export type LaunchMode = "agent" | "interactive";

/** Subconjunto mínimo de `fs.Stats` que la clasificación necesita. */
export interface StdinStat {
  isFIFO(): boolean;
  isSocket(): boolean;
}

/**
 * Clasifica el arranque. `stat` es el resultado de `fstatSync(0)` (fd 0 =
 * stdin), o `null` cuando el fd está cerrado/no disponible (doble clic GUI).
 */
export function classifyLaunch(isTTY: boolean, stat: StdinStat | null): LaunchMode {
  if (isTTY) return "interactive";
  // Sin TTY: un FIFO (pipe) o un socket es un host MCP que nos lanzó por stdio
  // (algunos hosts, p. ej. OpenCode, spawnean el MCP con stdio sobre sockets);
  // cualquier otra cosa (cerrado, /dev/null, char device) es un doble clic.
  if (stat?.isFIFO() || stat?.isSocket()) return "agent";
  return "interactive";
}

/** Lee el estado real de stdin y clasifica el arranque. */
export function detectLaunchMode(): LaunchMode {
  let stat: StdinStat | null = null;
  try {
    stat = fstatSync(0);
  } catch {
    stat = null; // fd 0 cerrado/no disponible → no es un pipe
  }
  return classifyLaunch(Boolean(process.stdin.isTTY), stat);
}

/**
 * ¿Abrimos el browser? Solo en modo interactivo (doble clic / terminal), nunca
 * cuando un agente nos lanzó. `FINTECIA_NO_BROWSER=1` lo suprime (headless/CI).
 */
export function shouldOpenBrowser(
  mode: LaunchMode,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.FINTECIA_NO_BROWSER === "1" || env.FINTECIA_NO_BROWSER === "true") return false;
  return mode === "interactive";
}

/**
 * Abre el browser default del SO con la URL de la webapp. Fire-and-forget: un
 * fallo no debe tumbar el MCP ni mantenerlo vivo. `child.unref()` lo desvincula
 * del event loop del proceso.
 *
 * Windows → app-mode (issue #87): abre como ventana de app (sin chrome del
 * navegador) vía Edge (preinstalado en Windows 10/11); si el spawn falla, cae
 * al browser default.
 */
export function openBrowser(url: string): void {
  const platform = process.platform;
  if (platform === "win32") {
    const child = execFile("cmd", ["/c", "start", "", "msedge", `--app=${url}`], (err) => {
      if (err) {
        const fb = execFile("cmd", ["/c", "start", "", url], (e) => {
          if (e) console.error(`Fintecia: no se pudo abrir el browser: ${(e as Error).message}`);
        });
        fb.unref();
      }
    });
    child.unref();
    return;
  }
  const cmd = platform === "darwin" ? "open" : "xdg-open";
  const args = platform === "darwin" ? [url] : [url];
  const child = execFile(cmd, args, (err) => {
    if (err) console.error(`Fintecia: no se pudo abrir el browser: ${(err as Error).message}`);
  });
  child.unref();
}
