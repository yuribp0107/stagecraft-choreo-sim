import { useEffect, useId, useRef } from 'react';
import { Film, X } from 'lucide-react';
import { ApplyMocapPanel } from './ApplyMocapPanel.tsx';
import { MocapPreviewPanel } from './MocapPreviewPanel.tsx';
import { RetargetControlsPanel } from './RetargetControlsPanel.tsx';
import { LARGE_VIDEO_WARN_BYTES, useMocapSession } from './useMocapSession.ts';
import { VideoSourcePanel } from './VideoSourcePanel.tsx';

interface VideoPoseImportDialogProps {
  open: boolean;
  onClose: () => void;
}

export function VideoPoseImportDialog({ open, onClose }: VideoPoseImportDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const session = useMocapSession(open, onClose);

  const onCloseRef = useRef(onClose);
  const cancelExtractionRef = useRef(session.cancelExtraction);
  useEffect(() => {
    onCloseRef.current = onClose;
    cancelExtractionRef.current = session.cancelExtraction;
  }, [onClose, session.cancelExtraction]);

  // Attach native close reset and Safari outside-click fallback once
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      cancelExtractionRef.current();
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);

    const needsLightDismissFallback = !('closedBy' in HTMLDialogElement.prototype);
    let pressedOutside = false;

    const isOutsideDialog = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutsideDialog(e);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutsideDialog(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    if (needsLightDismissFallback) {
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (needsLightDismissFallback) {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      }
    };
  }, []);

  // Sync open prop with showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
        closeButtonRef.current?.focus();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      data-testid="video-pose-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-auto w-[min(72rem,calc(100vw-2rem))] rounded-xl border border-[#243042] bg-[#11161F] p-0 text-[#F1F5F9] shadow-2xl"
    >
      <div className="flex max-h-[90vh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#243042] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-[#38BDF8]/40 bg-[#38BDF8]/10 text-[#38BDF8]">
              <Film className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h1 id={titleId} className="text-sm font-semibold text-[#F1F5F9]">
                Video → Pose (Captura en Navegador)
              </h1>
              <p className="text-[11px] text-[#94A3B8]">
                Analiza un bailarín con MediaPipe (o importa un Clip JSON v1) y transfiere sus
                poses 3D a StageCraft sin modificar trayectorias 2D.
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            autoFocus
            aria-label="Cerrar diálogo Video a Pose"
            onClick={() => dialogRef.current?.close()}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="studio-scroll flex-1 space-y-3 overflow-y-auto p-4">
          <VideoSourcePanel
            sourceTab={session.sourceTab}
            onChangeTab={session.setSourceTab}
            videoMeta={session.videoMeta}
            trimStartSec={session.trimStartSec}
            trimEndSec={session.trimEndSec}
            onChangeTrimStart={session.setTrimStartSec}
            onChangeTrimEnd={session.setTrimEndSec}
            onResetTrimFull={session.resetTrimFull}
            fps={session.fps}
            onChangeFps={session.setFps}
            model={session.model}
            onChangeModel={session.setModel}
            delegate={session.delegate}
            onChangeDelegate={session.setDelegate}
            isExtracting={session.isExtracting}
            extractProgress={session.extractProgress}
            extractError={session.extractError}
            effectiveDelegate={session.effectiveDelegate}
            droppedFrames={session.droppedFrames}
            elapsedMs={session.elapsedMs}
            onSelectVideo={session.selectVideoFile}
            onStartExtraction={session.startExtraction}
            onCancelExtraction={session.cancelExtraction}
            jsonText={session.jsonText}
            onChangeJsonText={session.setJsonText}
            jsonErrors={session.jsonErrors}
            onLoadJson={session.loadClipFromJson}
          />

          <MocapPreviewPanel
            videoUrl={session.videoUrl}
            videoWidth={session.videoMeta?.width}
            videoHeight={session.videoMeta?.height}
            trimStartSec={session.trimStartSec}
            clip={session.clip}
            retargetResult={session.retargetResult}
            targetPerformer={session.targetPerformer}
            mirror={session.mirror}
            previewTimeSec={session.previewTimeSec}
            previewDurationSec={session.previewDurationSec}
            previewPlaying={session.previewPlaying}
            cameraYawDeg={session.previewCameraYawDeg}
            onChangeTimeSec={session.setPreviewTimeSec}
            onTogglePlaying={() => session.setPreviewPlaying((p) => !p)}
            onChangeCameraYawDeg={session.setPreviewCameraYawDeg}
          />

          <RetargetControlsPanel
            hasClip={Boolean(session.clip)}
            bpm={session.project.audio.bpm}
            smoothing={session.smoothing}
            onChangeSmoothing={session.setSmoothing}
            density={session.density}
            onChangeDensity={session.setDensity}
            mirror={session.mirror}
            onChangeMirror={session.setMirror}
            yawReference={session.yawReference}
            onChangeYawReference={session.setYawReference}
            enableJumpLift={session.enableJumpLift}
            onChangeEnableJumpLift={session.setEnableJumpLift}
            quantizeEnabled={session.quantizeEnabled}
            onChangeQuantizeEnabled={session.setQuantizeEnabled}
            quantizeDivision={session.quantizeDivision}
            onChangeQuantizeDivision={session.setQuantizeDivision}
            onExportClipJson={session.exportClipJson}
          />

          <ApplyMocapPanel
            performers={session.project.performers}
            targetPerformerId={session.targetPerformerId}
            onChangeTargetPerformerId={session.setTargetPerformerId}
            applyToAll={session.applyToAll}
            onChangeApplyToAll={session.setApplyToAll}
            startTimeSec={session.startTimeSec}
            onChangeStartTimeSec={session.setStartTimeSec}
            extendDuration={session.extendDuration}
            onChangeExtendDuration={session.setExtendDuration}
            hasVideoFile={Boolean(session.videoFile)}
            isLargeVideo={Boolean(
              session.videoMeta && session.videoMeta.sizeBytes > LARGE_VIDEO_WARN_BYTES,
            )}
            useVideoAudio={session.useVideoAudio}
            onChangeUseVideoAudio={session.setUseVideoAudio}
            canApply={Boolean(session.retargetResult && session.retargetResult.keyframes.length > 0)}
            isApplying={session.isApplying}
            applyError={session.applyError}
            onCancel={() => dialogRef.current?.close()}
            onApply={session.applyToProject}
          />
        </div>
      </div>
    </dialog>
  );
}
