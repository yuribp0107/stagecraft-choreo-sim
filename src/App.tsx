import { useEffect, useMemo, useState } from 'react';
import { computeAllSegmentTrajectories, evaluateChoreographyAtTime } from './engine/index.ts';
import { analyzeChoreography } from './validator/index.ts';
import { useChoreoStore } from './store/useChoreoStore.ts';
import { StageCanvas } from './canvas/StageCanvas.tsx';
import { TimelineDock } from './timeline/TimelineDock.tsx';
import { TopToolbar, type WorkspaceArm } from './components/TopToolbar.tsx';
import { PerformerSidebar } from './components/PerformerSidebar.tsx';
import { InspectorDiagnosticsPanel } from './components/InspectorDiagnosticsPanel.tsx';
import { JsonProjectDialog } from './components/JsonProjectDialog.tsx';
import { AudioTimingDialog } from './components/AudioTimingDialog.tsx';
import { VideoExportDialog } from './components/VideoExportDialog.tsx';
import { VideoPoseImportDialog } from './components/mocap/VideoPoseImportDialog.tsx';
import { PoseStudioWorkspace } from './components/pose/PoseStudioWorkspace.tsx';

export default function App() {
  const project = useChoreoStore((s) => s.project);
  const currentTimeSec = useChoreoStore((s) => s.currentTimeSec);
  const selectedKeyframeId = useChoreoStore((s) => s.selectedKeyframeId);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);
  const viewMode = useChoreoStore((s) => s.viewMode);
  const showGrid = useChoreoStore((s) => s.showGrid);
  const showOnionSkin = useChoreoStore((s) => s.showOnionSkin);
  const showSafetyRings = useChoreoStore((s) => s.showSafetyRings);
  const showBezierHandles = useChoreoStore((s) => s.showBezierHandles);

  const [activeArm, setActiveArm] = useState<WorkspaceArm>('stage');
  const [jsonDialogOpen, setJsonDialogOpen] = useState(false);
  const [audioDialogOpen, setAudioDialogOpen] = useState(false);
  const [videoDialogOpen, setVideoDialogOpen] = useState(false);
  const [mocapDialogOpen, setMocapDialogOpen] = useState(false);
  const anyDialogOpen = jsonDialogOpen || audioDialogOpen || videoDialogOpen || mocapDialogOpen;

  // Pure engine & validator evaluations — zero interpolation or collision math in React
  const snapshot = useMemo(
    () => evaluateChoreographyAtTime(project, currentTimeSec),
    [project, currentTimeSec],
  );
  const trajectories = useMemo(
    () => computeAllSegmentTrajectories(project, 48),
    [project],
  );
  const diagnostics = useMemo(() => analyzeChoreography(project), [project]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (anyDialogOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        const st = useChoreoStore.getState();
        st.setIsPlaying(!st.isPlaying);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        const st = useChoreoStore.getState();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }

      if (activeArm !== 'stage') return;

      if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        useChoreoStore.getState().toggleViewMode();
        return;
      }

      if (e.key.toLowerCase() === 'g' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        useChoreoStore.getState().toggleOverlay('showGrid');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyDialogOpen, activeArm]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0A0D12] text-[#F1F5F9]">
      <TopToolbar
        activeArm={activeArm}
        onChangeArm={setActiveArm}
        onOpenJsonDialog={() => setJsonDialogOpen(true)}
        onOpenVideoDialog={() => setVideoDialogOpen(true)}
        onOpenMocapDialog={() => setMocapDialogOpen(true)}
        collisionCount={diagnostics.collisions.length}
      />

      {activeArm === 'pose-studio' ? (
        <PoseStudioWorkspace
          snapshot={snapshot}
          onOpenMocapDialog={() => setMocapDialogOpen(true)}
        />
      ) : (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          <PerformerSidebar />

          <section
            aria-label="Interactive stage viewport"
            className="relative flex min-w-0 flex-1 flex-col bg-[#0A0D12]"
          >
            <StageCanvas
              project={project}
              snapshot={snapshot}
              trajectories={trajectories}
              diagnostics={diagnostics}
              selectedPerformerId={selectedPerformerId}
              selectedKeyframeId={selectedKeyframeId}
              viewMode={viewMode}
              showGrid={showGrid}
              showOnionSkin={showOnionSkin}
              showSafetyRings={showSafetyRings}
              showBezierHandles={showBezierHandles}
            />
          </section>

          <InspectorDiagnosticsPanel snapshot={snapshot} diagnostics={diagnostics} />
        </main>
      )}

      <TimelineDock
        diagnostics={diagnostics}
        snapshot={snapshot}
        onOpenAudioDialog={() => setAudioDialogOpen(true)}
      />

      <JsonProjectDialog open={jsonDialogOpen} onClose={() => setJsonDialogOpen(false)} />
      <AudioTimingDialog open={audioDialogOpen} onClose={() => setAudioDialogOpen(false)} />
      <VideoExportDialog
        open={videoDialogOpen}
        activeArm={activeArm}
        onClose={() => setVideoDialogOpen(false)}
      />
      <VideoPoseImportDialog open={mocapDialogOpen} onClose={() => setMocapDialogOpen(false)} />
    </div>
  );
}
