/**
 * Servidor estático del build web de Expo (FEP "gateway dual").
 *
 * El MCP sirve el build de la webapp Expo (`webapp/dist`, export estático) en
 * el mismo loopback (127.0.0.1) que ya usa el onboarding, así la webapp queda
 * same-origin con los endpoints `/auth`, `/fiel`, etc. (sin CORS).
 *
 * Rutas: `/` → index.html, `/login` → login.html, `/_expo/static/*` → assets.
 * Para rutas sin HTML propio (client-side) cae a index.html (SPA fallback).
 */

import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import type { ServerResponse } from "node:http";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Mapea una URL path a la ruta del archivo en `dist/`. Rechaza paths que
 * intenten salir del directorio (traversal) — el Host loopback ya es la primera
 * barrera; esto es defensa en profundidad.
 */
export function resolveDistFile(urlPath: string): string | null {
  const pathname = (urlPath ?? "/").split("?")[0];
  if (pathname.includes("..") || pathname.includes("\0")) {
    return null;
  }
  if (pathname === "/") return "index.html";
  const clean = pathname.replace(/^\/+/, "");
  if (clean === "") return "index.html";
  // Las rutas /api/* (GET) son endpoints del MCP, no archivos estáticos: no
  // deben caer al fallback SPA (index.html), que rompería el JSON.parse del
  // cliente con HTML. Devolver null deja que el handler de ruta responda.
  if (clean.startsWith("api/")) return null;
  // Con extensión → archivo tal cual (_expo/static/...); sin extensión → .html
  // (rutas del router: /login → login.html).
  return extname(clean) ? clean : `${clean}.html`;
}

/**
 * Sirve el archivo del build si existe. Devuelve `true` si ya respondió.
 *   - Archivo con extensión que no existe → no responde (404 afuera).
 *   - Ruta sin HTML propio (client-side) → fallback a index.html (SPA).
 */
export async function tryServeStatic(
  distDir: string,
  urlPath: string,
  res: ServerResponse,
): Promise<boolean> {
  const file = resolveDistFile(urlPath);
  if (!file) return false;

  // ¿La URL era una ruta (sin extensión) o un asset (con extensión)? Las rutas
  // sin HTML propio caen al index.html (SPA); los assets inexistentes → 404.
  const cleanPath = (urlPath ?? "/").split("?")[0].replace(/^\/+/, "");
  const isRoute = cleanPath === "" || extname(cleanPath) === "";

  const read = async (candidate: string): Promise<Buffer | null> => {
    try {
      return await readFile(`${distDir}/${candidate}`);
    } catch {
      return null;
    }
  };

  let body = await read(file);

  // Fallback SPA: ruta sin HTML propio → index.html.
  if (body === null && isRoute) {
    body = await read("index.html");
  }

  if (body === null) {
    return false;
  }

  const ext = extname(file);
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
  });
  res.end(body);
  return true;
}
