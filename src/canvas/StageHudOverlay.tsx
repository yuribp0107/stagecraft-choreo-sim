import { AlertTriangle, CheckCircle2, Eye, FlipHorizontal2, Sparkles, Zap } from 'lucide-react';
import type {
  ChoreographyProject,
  FrameSnapshot,
  SpatialDiagnostics,
  StageViewMode,
  Vec2Meters,
} from '../types/choreography.ts';

export interface StageHudOverlayProps {
  project: ChoreographyProject;
  snapshot: FrameSnapshot;
  diagnostics: SpatialDiagnostics;
  viewMode: StageViewMode;
  selectedKeyframeName: string;
  cursorMeters: Vec2Meters | null;
  onAutoResolve: () => void;
  onJumpToCollision?: (timeSec: number) => void;
}

function formatSignedMeters(value: number): string {
  const fixed = value.toFixed(2);
  if (fixed === '-0.00') return '+0.00m';
  return `${value >= 0 ? '+' : ''}${fixed}m`;
}

function formatMeters(value: number): string {
  return `${value.toFixed(2)}m`;
}

export function StageHudOverlay({
  project,
  snapshot,
  diagnostics,
  viewMode,
  selectedKeyframeName,
  cursorMeters,
  onAutoResolve,
  onJumpToCollision,
}: StageHudOverlayProps) {
  const collisionCount = diagnostics.collisions.length;
  const speedWarningCount = diagnostics.speedWarnings.length;
  const firstCollision = diagnostics.collisions[0];
  const firstWarning = diagnostics.speedWarnings[0];

  const isMirror = viewMode === 'mirror';

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between px-2.5 pt-2 pb-1.5 sm:px-3">
      {/* Top HUD row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* Top-left: View mode, active keyframe, live cursor coordinates */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-slate-700/70 bg-[#0A0D12]/88 px-2.5 py-1.5 backdrop-blur-md shadow-lg">
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase ${
              isMirror
                ? 'border-cyan-400/60 bg-cyan-950/60 text-cyan-300'
                : 'border-slate-600/80 bg-slate-800/80 text-slate-200'
            }`}
          >
            {isMirror ? <FlipHorizontal2 className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {isMirror ? 'MIRROR / REHEARSAL VIEW' : 'AUDIENCE VIEW'}
          </span>

          <span className="h-3.5 w-px bg-slate-700/80" aria-hidden="true" />

          <span className="max-w-[160px] truncate text-[11px] font-semibold text-slate-100">
            {selectedKeyframeName}
          </span>

          <span className="h-3.5 w-px bg-slate-700/80" aria-hidden="true" />

          <span
            className="font-mono-tabular text-[11px] text-slate-300"
            aria-label="Cursor stage coordinates"
          >
            {cursorMeters ? (
              <>
                <span className="text-slate-500">X:</span> {formatSignedMeters(cursorMeters.x)}{' '}
                <span className="text-slate-600">·</span>{' '}
                <span className="text-slate-500">Y:</span> {formatMeters(cursorMeters.y)}
              </>
            ) : (
              <span className="text-slate-500">
                {project.stage.widthMeters}m × {project.stage.depthMeters}m · {snapshot.eightCountLabel}
              </span>
            )}
          </span>
        </div>

        {/* Top-right: Diagnostics pills & one-click Auto-Resolve */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          {collisionCount > 0 ? (
            <button
              type="button"
              data-testid="hud-collision-pill"
              onClick={() => firstCollision && onJumpToCollision?.(firstCollision.timeSec)}
              title="Jump playhead to first collision"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-red-500/70 bg-red-950/90 px-2.5 py-1.5 text-[11px] font-semibold text-red-200 backdrop-blur-md transition hover:bg-red-900/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-red-400" />
              <span className="font-mono-tabular">
                {collisionCount} {collisionCount === 1 ? 'Collision' : 'Collisions'}
              </span>
            </button>
          ) : (
            <div
              data-testid="hud-collision-pill"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/55 bg-emerald-950/80 px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-emerald-300 backdrop-blur-md"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              CLEAR
            </div>
          )}

          {speedWarningCount > 0 && (
            <button
              type="button"
              data-testid="hud-speed-pill"
              onClick={() => firstWarning && onJumpToCollision?.(firstWarning.peakTimeSec)}
              title="Jump playhead to first speed alert"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-amber-500/65 bg-amber-950/90 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 backdrop-blur-md transition hover:bg-amber-900/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-mono-tabular">
                {speedWarningCount} {speedWarningCount === 1 ? 'Speed Alert' : 'Speed Alerts'}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="auto-resolve-btn"
            disabled={collisionCount === 0}
            onClick={onAutoResolve}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[11px] font-bold tracking-tight transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
              collisionCount > 0
                ? 'cursor-pointer border-cyan-300/80 bg-cyan-400 text-[#071018] shadow-[0_0_16px_rgba(34,211,238,0.28)] hover:bg-cyan-300 active:bg-cyan-500'
                : 'cursor-not-allowed border-slate-700/65 bg-[#0F151E]/80 text-slate-500 backdrop-blur-md'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Auto-Resolve Collisions
          </button>
        </div>
      </div>

      {/* Bottom-left subtle legend & interaction tip */}
      <div className="flex items-end justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-800/85 bg-[#0A0D12]/80 px-2.5 py-1 text-[10px] text-slate-400 backdrop-blur-sm">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-cyan-400/80"
              aria-hidden="true"
            />
            Safety Ring
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-1 w-3 rounded-full bg-amber-500"
              aria-hidden="true"
            />
            Speed Warning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border border-red-500 bg-red-500/30"
              aria-hidden="true"
            />
            Collision Zone
          </span>
          <span className="hidden text-slate-600 md:inline" aria-hidden="true">
            |
          </span>
          <span className="hidden text-slate-400/90 md:inline">
            Drag performers or end ghosts · Shift snaps 0.25m · Double-click curve to reset
          </span>
        </div>
      </div>
    </div>
  );
}
