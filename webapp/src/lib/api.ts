/**
 * Fetch same-origin con manejo de sesión (401 → re-login).
 *
 * Las rutas autenticadas del MCP responden 401 cuando no hay sesión o el
 * refresh token ya no es válido. En vez de tragar el error y mostrar "vacío"
 * (la UX que confunde), redirigimos a /login para re-autenticar.
 */

const LOGIN_PATH = "/login";

/** True si el status es 401 (sin sesión / sesión expirada). */
export function isUnauthorized(status: number): boolean {
  return status === 401;
}

/**
 * Fetch con redirección a /login ante 401. Misma firma que `fetch`, así que se
 * puede sustituir 1:1 en los hooks que pegan a endpoints autenticados.
 */
export async function fetchApi(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (isUnauthorized(res.status)) {
    redirectToLogin();
  }
  return res;
}

function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  // Evita loops de redirección si ya estás en /login.
  if (window.location.pathname.endsWith(LOGIN_PATH)) return;
  window.location.replace(LOGIN_PATH);
}
