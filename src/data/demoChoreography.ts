import type { ChoreographyProject } from '../types/choreography.ts';

/**
 * Returns a fresh deep copy of the preloaded 120 BPM demo choreography.
 *
 * Includes:
 * - Intentional direct crossover collision between Maya (p1) and Liam (p2)
 *   during Keyframe 1 -> Keyframe 2 at (0.0m, 3.2m), t = 2.0s.
 * - Intentional brisk wing sprint for Zara (p5) during Keyframe 2 -> Keyframe 3
 *   using easeInOutCubic so peak speed exceeds 3.5 m/s without colliding.
 */
export function createDemoChoreography(): ChoreographyProject {
  return {
    schemaVersion: 1,
    id: 'demo-stagecraft-showcase',
    name: 'Showcase Crossover (120 BPM)',
    stage: {
      widthMeters: 12,
      depthMeters: 8,
      gridStepMeters: 1,
      maxSafeSpeedMs: 3.5,
      defaultPerformerRadiusM: 0.45,
    },
    audio: {
      bpm: 120,
      offsetSec: 0,
      countsPerPhrase: 8,
      loopEnabled: false,
      loopStartSec: 0,
      loopEndSec: 12,
    },
    performers: [
      { id: 'p1', name: 'Maya', label: 'M', color: '#22D3EE', radiusMeters: 0.45 },
      { id: 'p2', name: 'Liam', label: 'L', color: '#F59E0B', radiusMeters: 0.45 },
      { id: 'p3', name: 'Aria', label: 'A', color: '#10B981', radiusMeters: 0.45 },
      { id: 'p4', name: 'Noah', label: 'N', color: '#FB7185', radiusMeters: 0.45 },
      { id: 'p5', name: 'Zara', label: 'Z', color: '#38BDF8', radiusMeters: 0.45 },
      { id: 'p6', name: 'Kai', label: 'K', color: '#A3E635', radiusMeters: 0.45 },
    ],
    keyframes: [
      {
        id: 'kf-1',
        name: 'Opening V',
        timeSec: 0,
        easing: 'easeInOutQuad',
        poses: {
          p1: { x: -3.0, y: 2.2, facingDeg: 0 },
          p2: { x: 3.0, y: 2.2, facingDeg: 0 },
          p3: { x: 0.0, y: 1.3, facingDeg: 0 },
          p4: { x: -4.4, y: 4.6, facingDeg: 15 },
          p5: { x: 4.4, y: 4.6, facingDeg: 345 },
          p6: { x: 0.0, y: 6.2, facingDeg: 0 },
        },
      },
      {
        id: 'kf-2',
        name: 'Center Crossover',
        timeSec: 4,
        easing: 'easeInOutCubic',
        poses: {
          p1: { x: 3.0, y: 4.2, facingDeg: 0 },
          p2: { x: -3.0, y: 4.2, facingDeg: 0 },
          p3: { x: 0.0, y: 1.5, facingDeg: 0 },
          p4: { x: -4.5, y: 6.2, facingDeg: 0 },
          p5: { x: 4.5, y: 6.2, facingDeg: 0 },
          p6: { x: 0.0, y: 6.9, facingDeg: 180 },
        },
      },
      {
        id: 'kf-3',
        name: 'Diamond Spread',
        timeSec: 8,
        easing: 'linear',
        poses: {
          p1: { x: 3.0, y: 5.4, facingDeg: 330 },
          p2: { x: -3.0, y: 5.4, facingDeg: 30 },
          p3: { x: 0.0, y: 1.6, facingDeg: 0 },
          p4: { x: -4.5, y: 2.2, facingDeg: 0 },
          p5: { x: 4.6, y: 0.95, facingDeg: 0 },
          p6: { x: 0.0, y: 6.4, facingDeg: 0 },
        },
      },
      {
        id: 'kf-4',
        name: 'Finale Line',
        timeSec: 12,
        easing: 'linear',
        poses: {
          p1: { x: 2.7, y: 2.4, facingDeg: 0 },
          p2: { x: -2.7, y: 2.4, facingDeg: 0 },
          p3: { x: -0.9, y: 2.0, facingDeg: 0 },
          p4: { x: -4.5, y: 2.2, facingDeg: 0 },
          p5: { x: 4.5, y: 2.2, facingDeg: 0 },
          p6: { x: 0.9, y: 2.6, facingDeg: 0 },
        },
      },
    ],
  };
}
