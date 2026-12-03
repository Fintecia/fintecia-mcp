/**
 * Guards del server loopback (anti-CSRF / anti-DNS-rebinding).
 *
 * Anti-CSRF: un Origin presente debe ser loopback. Sin Origin (cliente
 * no-navegador, p.ej. el propio MCP) se permite; un Origin externo o
 * inparseable se rechaza. Esto cierra el hueco que dejaba el Host check: un
 * navegador en una página maliciosa POSTea a 127.0.0.1 con Host loopback pero
 * Origin=http://evil.com, y dispararía emisión/mutación si no se filtra.
 */
export function isLoopbackOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname;
    return (
      host === "127.0.0.1" ||
      host === "localhost" ||
      host === "[::1]" ||
      host === "::1"
    );
  } catch {
    return false;
  }
}
