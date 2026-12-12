/**
 * Copiar al portapapeles (web). En el browser usa `navigator.clipboard` con
 * fallback a un `textarea` temporal + `document.execCommand` (Safari y contexts
 * sin permiso). En nativo (iOS/Android) `navigator.clipboard` no existe — se
 * omite silenciosamente (follow-up: expo-clipboard).
 */

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // cae al fallback
  }
  try {
    if (typeof document === "undefined") return false;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
