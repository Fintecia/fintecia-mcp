/**
 * Breakpoints responsivos (S9) — port del modelo M3 de Flutter
 * (`ResponsiveBreakpoints` en `responsive_body.dart`): compact < 600dp,
 * medium 600–839, expanded 840–1199, large 1200–1599, extraLarge 1600+.
 *
 * La webapp usa el viewport del browser (web-first). En nativo el hook se
 * actualiza con `useWindowDimensions`; acá se usa un listener de resize del
 * DOM para reflejar el ancho real sin remount.
 */

import { useEffect, useState } from "react";

export type WindowSizeClass = "compact" | "medium" | "expanded" | "large" | "extraLarge";

/** Límites M3 (mismos valores que `ResponsiveBreakpoints` de Flutter). */
export const BREAKPOINTS = {
  compact: 600,
  medium: 840,
  large: 1200,
  extraLarge: 1600,
} as const;

export function classifyWidth(width: number): WindowSizeClass {
  if (width < BREAKPOINTS.compact) return "compact";
  if (width < BREAKPOINTS.medium) return "medium";
  if (width < BREAKPOINTS.large) return "expanded";
  if (width < BREAKPOINTS.extraLarge) return "large";
  return "extraLarge";
}

/** Ancho actual del viewport (reactivo). Default 0 hasta el primer frame. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 0,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return width;
}

export function useWindowSizeClass(): WindowSizeClass {
  return classifyWidth(useWindowWidth());
}
