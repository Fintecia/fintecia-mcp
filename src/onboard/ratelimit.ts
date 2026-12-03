/**
 * Rate limiter en memoria (ventana deslizante) para el server loopback.
 *
 * El loopback ya está aislado (Host + Origin + session), pero las rutas de
 * mutación que cuestan plata (emitir = timbre de PAC) o tocan credenciales
 * (cargar e-firma/CSD) merecen un límite de cadencia como defensa-en-profundidad.
 * En memoria es suficiente: es un proceso local y un restart lo resetea.
 */

export class RateLimiter {
  private readonly hits: number[] = [];

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Registra la request y devuelve true si está dentro del límite; false si
   * excedió `max` en la ventana `windowMs` (y no la registra).
   */
  allow(): boolean {
    const now = this.now();
    const cutoff = now - this.windowMs;
    while (this.hits.length > 0 && this.hits[0] <= cutoff) {
      this.hits.shift();
    }
    if (this.hits.length >= this.max) {
      return false;
    }
    this.hits.push(now);
    return true;
  }
}
