import { useEffect, useMemo, useState } from 'react';
import { computeAllSegmentTrajectories, evaluateChoreographyAtTime } from './engine/index.ts';
import { analyzeChoreography } from './validator/index.ts';
import { useChoreoStore } from './store/useChoreoStore.ts';
import { StageCanvas } from './canvas/StageCanvas.tsx';
import { TimelineDock } from './timeline/TimelineDock.tsx';
import { TopToolbar } from './components/TopToolbar.tsx';
import { PerformerSidebar } from './components/PerformerSidebar.tsx';
import { InspectorDiagnosticsPanel } from './components/InspectorDiagnosticsPanel.tsx';
import { JsonProjectDialog } from './components/JsonProjectDialog.tsx';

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

  const [jsonDialogOpen, setJsonDialogOpen] = useState(false);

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
      if (jsonDialogOpen) return;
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
  }, [jsonDialogOpen]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0A0D12] text-[#F1F5F9]">
      <TopToolbar
        onOpenJsonDialog={() => setJsonDialogOpen(true)}
        collisionCount={diagnostics.collisions.length}
      />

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

      <TimelineDock diagnostics={diagnostics} snapshot={snapshot} />

      <JsonProjectDialog open={jsonDialogOpen} onClose={() => setJsonDialogOpen(false)} />
    </div>
  );
}
