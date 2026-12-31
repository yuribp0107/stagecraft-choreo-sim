import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileJson2,
  Film,
  FlipHorizontal2,
  Grid3x3,
  Layers,
  PersonStanding,
  Redo2,
  RotateCcw,
  Shield,
  Spline,
  Undo2,
  Video,
} from 'lucide-react';
import { useChoreoStore, type OverlayKey } from '../store/useChoreoStore.ts';

export type WorkspaceArm = 'stage' | 'pose-studio';

interface TopToolbarProps {
  activeArm: WorkspaceArm;
  onChangeArm: (arm: WorkspaceArm) => void;
  onOpenJsonDialog: () => void;
  onOpenVideoDialog: () => void;
  onOpenMocapDialog: () => void;
  collisionCount: number;
}

const LAYER_TOGGLES: ReadonlyArray<{
  key: OverlayKey;
  label: string;
  title: string;
  icon: typeof Grid3x3;
}> = [
  { key: 'showGrid', label: 'Grid', title: 'Toggle stage grid', icon: Grid3x3 },
  { key: 'showOnionSkin', label: 'Onion Skin', title: 'Toggle previous/next formation ghosts', icon: Layers },
  { key: 'showSafetyRings', label: 'Safety Rings', title: 'Toggle clearance rings', icon: Shield },
  { key: 'showBezierHandles', label: 'Curves', title: 'Toggle path curve handles', icon: Spline },
];

export function TopToolbar({
  activeArm,
  onChangeArm,
  onOpenJsonDialog,
  onOpenVideoDialog,
  onOpenMocapDialog,
  collisionCount,
}: TopToolbarProps) {
  const projectName = useChoreoStore((s) => s.project.name);
  const pastLength = useChoreoStore((s) => s.past.length);
  const futureLength = useChoreoStore((s) => s.future.length);
  const viewMode = useChoreoStore((s) => s.viewMode);
  const showGrid = useChoreoStore((s) => s.showGrid);
  const showOnionSkin = useChoreoStore((s) => s.showOnionSkin);
  const showSafetyRings = useChoreoStore((s) => s.showSafetyRings);
  const showBezierHandles = useChoreoStore((s) => s.showBezierHandles);

  const updateProjectName = useChoreoStore((s) => s.updateProjectName);
  const toggleViewMode = useChoreoStore((s) => s.toggleViewMode);
  const toggleOverlay = useChoreoStore((s) => s.toggleOverlay);
  const undo = useChoreoStore((s) => s.undo);
  const redo = useChoreoStore((s) => s.redo);
  const resetToDemo = useChoreoStore((s) => s.resetToDemo);

  const [draftName, setDraftName] = useState(projectName);

  useEffect(() => {
    setDraftName(projectName);
  }, [projectName]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setDraftName(projectName);
      return;
    }
    if (trimmed !== projectName) {
      updateProjectName(trimmed);
    }
  };

  const overlayState: Record<OverlayKey, boolean> = {
    showGrid,
    showOnionSkin,
    showSafetyRings,
    showBezierHandles,
    metronomeEnabled: false,
  };

  const isMirror = viewMode === 'mirror';

  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-[#243042] bg-[#11161F] px-3 text-[#F1F5F9]">
      {/* Brand mark & editable project title */}
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-[#22D3EE]/40 bg-[#22D3EE]/10 text-[#22D3EE]"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 3l8 9-8 9-8-9 8-9z" />
              <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <span className="text-sm font-semibold tracking-tight text-[#F1F5F9]">StageCraft</span>
        </div>

        <span aria-hidden="true" className="h-4 w-px bg-[#243042]" />

        <div
          role="group"
          aria-label="Workspace arm"
          className="flex shrink-0 items-center rounded-md border border-[#243042] bg-[#0D131C] p-0.5"
        >
          <button
            type="button"
            data-testid="arm-stage-btn"
            aria-pressed={activeArm === 'stage'}
            onClick={() => onChangeArm('stage')}
            className={`cursor-pointer rounded px-2 py-1 text-xs font-medium transition-colors ${
              activeArm === 'stage'
                ? 'bg-[#18202C] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            Stage 2D
          </button>
          <button
            type="button"
            data-testid="arm-pose-studio-btn"
            aria-pressed={activeArm === 'pose-studio'}
            onClick={() => onChangeArm('pose-studio')}
            className={`flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
              activeArm === 'pose-studio'
                ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                : 'text-[#94A3B8] hover:text-[#67E8F9]'
            }`}
          >
            <PersonStanding className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>Estudio de Poses</span>
          </button>
        </div>

        <input
          type="text"
          aria-label="Project title"
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setDraftName(projectName);
              e.currentTarget.blur();
            }
          }}
          className="hidden w-36 min-w-0 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#243042] hover:bg-[#18202C] focus:border-[#22D3EE] focus:bg-[#18202C] focus:text-[#F1F5F9] focus:outline-none md:block 2xl:w-44"
        />

        {activeArm === 'stage' && (
          <span
            className={`hidden shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium 2xl:inline-flex ${
              collisionCount > 0
                ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                : 'border-[#10B981]/35 bg-[#10B981]/10 text-[#6EE7B7]'
            }`}
          >
            {collisionCount > 0 ? (
              <>
                <AlertTriangle className="h-3 w-3 text-[#EF4444]" aria-hidden="true" />
                <span className="font-mono-tabular">
                  {collisionCount} {collisionCount === 1 ? 'Collision' : 'Collisions'}
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
                <span>Stage Clear</span>
              </>
            )}
          </span>
        )}
      </div>

      {/* View mode & stage layer toggles (Stage 2D arm only) */}
      {activeArm === 'stage' && (
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="mirror-view-toggle"
            aria-pressed={isMirror}
            onClick={toggleViewMode}
            title={isMirror ? 'Switch to Audience View' : 'Switch to Mirror (Rehearsal) View'}
            className={`flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
              isMirror
                ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#FDE68A]'
                : 'border-[#243042] bg-[#18202C] text-[#CBD5E1] hover:border-[#334155] hover:text-[#F1F5F9]'
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isMirror ? 'Mirror' : 'Audience'}</span>
          </button>

          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-[#243042]" />

          <div role="group" aria-label="Stage layers" className="flex shrink-0 items-center gap-1">
            {LAYER_TOGGLES.map(({ key, label, title, icon: Icon }) => {
              const active = overlayState[key];
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  title={title}
                  onClick={() => toggleOverlay(key)}
                  className={`flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
                    active
                      ? 'border-[#22D3EE]/50 bg-[#22D3EE]/12 text-[#67E8F9]'
                      : 'border-[#243042] bg-[#0D131C] text-[#94A3B8] hover:border-[#334155] hover:text-[#CBD5E1]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden lg:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* History & project actions */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div role="group" aria-label="Edit history" className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Undo"
            title="Undo"
            disabled={pastLength === 0}
            onClick={undo}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Redo"
            title="Redo"
            disabled={futureLength === 0}
            onClick={redo}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <span aria-hidden="true" className="h-4 w-px bg-[#243042]" />

        <button
          type="button"
          data-testid="open-mocap-dialog-btn"
          onClick={onOpenMocapDialog}
          title="Importar poses desde video o Clip JSON"
          className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#38BDF8]/50 bg-[#38BDF8]/12 px-2.5 py-1.5 text-xs font-medium text-[#7DD3FC] transition-colors hover:border-[#38BDF8]/80 hover:bg-[#38BDF8]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
        >
          <Film className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Video → Pose</span>
        </button>

        <button
          type="button"
          data-testid="export-video-btn"
          onClick={onOpenVideoDialog}
          title="Export choreography video"
          className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#10B981]/50 bg-[#10B981]/12 px-2.5 py-1.5 text-xs font-medium text-[#6EE7B7] transition-colors hover:border-[#10B981]/80 hover:bg-[#10B981]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
        >
          <Video className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export Video</span>
        </button>

        <button
          type="button"
          data-testid="json-dialog-btn"
          onClick={onOpenJsonDialog}
          className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2.5 py-1.5 text-xs font-medium text-[#67E8F9] transition-colors hover:border-[#22D3EE]/70 hover:bg-[#22D3EE]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
        >
          <FileJson2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>JSON</span>
        </button>

        <button
          type="button"
          data-testid="reset-demo-btn"
          onClick={resetToDemo}
          title="Reset to preloaded demo choreography"
          className="flex cursor-pointer items-center gap-1 rounded-md border border-[#243042] bg-[#18202C] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Demo</span>
        </button>
      </div>
    </header>
  );
}
