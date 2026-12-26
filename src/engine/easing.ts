import type { EasingType } from '../types/choreography.ts';

export function clamp01(u: number): number {
  if (!Number.isFinite(u)) return 0;
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return u;
}

export function evaluateEasing(easing: EasingType, u: number): number {
  const t = clamp01(u);
  switch (easing) {
    case 'linear':
      return t;
    case 'easeInOutQuad':
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case 'easeInOutCubic':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

export function evaluateEasingDerivative(easing: EasingType, u: number): number {
  const t = clamp01(u);
  switch (easing) {
    case 'linear':
      return 1;
    case 'easeInOutQuad':
      return t < 0.5 ? 4 * t : 4 * (1 - t);
    case 'easeInOutCubic':
      return t < 0.5 ? 12 * t * t : 12 * (1 - t) * (1 - t);
  }
}
