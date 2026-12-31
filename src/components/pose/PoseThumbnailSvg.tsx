import { useMemo } from 'react';
import { solveSkeletonJoints } from '../../engine/index.ts';
import type { BodyPose } from '../../types/choreography.ts';

interface PoseThumbnailSvgProps {
  pose: BodyPose;
  accentColor?: string;
  className?: string;
}

/**
 * Miniature 2D frontal stick-figure preview driven directly by `solveSkeletonJoints`.
 */
export function PoseThumbnailSvg({
  pose,
  accentColor = '#22D3EE',
  className = 'h-14 w-12',
}: PoseThumbnailSvgProps) {
  const j = useMemo(() => solveSkeletonJoints(pose), [pose]);

  const mapX = (x: number) => 28 + x * 24;
  const mapY = (y: number) => 56 - y * 24;

  const line = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    color: string,
    width = 2.4,
  ) => (
    <line
      x1={mapX(a.x)}
      y1={mapY(a.y)}
      x2={mapX(b.x)}
      y2={mapY(b.y)}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
    />
  );

  return (
    <svg
      viewBox="0 0 56 64"
      className={className}
      aria-hidden="true"
      fill="none"
    >
      {/* Floor line */}
      <line x1={6} y1={56} x2={50} y2={56} stroke="#334155" strokeWidth={1.2} />

      {/* Legs */}
      {line(j.hipL, j.kneeL, '#CBD5E1', 2.4)}
      {line(j.kneeL, j.footL, '#CBD5E1', 2.1)}
      {line(j.hipR, j.kneeR, '#CBD5E1', 2.4)}
      {line(j.kneeR, j.footR, '#CBD5E1', 2.1)}

      {/* Pelvis, spine & shoulders */}
      {line(j.hipL, j.hipR, '#64748B', 2.4)}
      {line(j.pelvis, j.chest, '#94A3B8', 3.2)}
      {line(j.shoulderL, j.shoulderR, '#94A3B8', 2.6)}
      {line(j.chest, j.head, '#94A3B8', 2)}

      {/* Arms highlighted with performer accent */}
      {line(j.shoulderL, j.elbowL, accentColor, 2.5)}
      {line(j.elbowL, j.handL, accentColor, 2.1)}
      {line(j.shoulderR, j.elbowR, accentColor, 2.5)}
      {line(j.elbowR, j.handR, accentColor, 2.1)}

      {/* Head */}
      <circle
        cx={mapX(j.head.x)}
        cy={mapY(j.head.y)}
        r={4.2}
        fill="#18202C"
        stroke={accentColor}
        strokeWidth={1.8}
      />

      {/* Hand endpoints */}
      <circle cx={mapX(j.handL.x)} cy={mapY(j.handL.y)} r={1.8} fill={accentColor} />
      <circle cx={mapX(j.handR.x)} cy={mapY(j.handR.y)} r={1.8} fill={accentColor} />
    </svg>
  );
}
