import { type ChangeEvent, useId, useRef } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  FileJson2,
  Film,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import { formatSeconds } from '../../engine/timing.ts';
import type { ExtractVideoPoseProgress } from '../../mocap/mediapipeExtractor.ts';
import type { MocapDelegateMode, MocapModelVariant } from '../../types/mocap.ts';
import {
  LARGE_VIDEO_WARN_BYTES,
  LONG_TRIM_WARN_SEC,
  type MocapSourceTab,
  type VideoMetaInfo,
} from './useMocapSession.ts';

interface VideoSourcePanelProps {
  sourceTab: MocapSourceTab;
  onChangeTab: (tab: MocapSourceTab) => void;
  videoMeta: VideoMetaInfo | null;
  trimStartSec: number;
  trimEndSec: number;
  onChangeTrimStart: (val: number) => void;
  onChangeTrimEnd: (val: number) => void;
  onResetTrimFull: () => void;
  fps: 10 | 15 | 20 | 30;
  onChangeFps: (fps: 10 | 15 | 20 | 30) => void;
  model: MocapModelVariant;
  onChangeModel: (model: MocapModelVariant) => void;
  delegate: MocapDelegateMode;
  onChangeDelegate: (delegate: MocapDelegateMode) => void;
  isExtracting: boolean;
  extractProgress: ExtractVideoPoseProgress | null;
  extractError: string | null;
  effectiveDelegate: 'GPU' | 'CPU' | null;
  droppedFrames: number;
  elapsedMs: number | null;
  onSelectVideo: (file: File) => void;
  onStartExtraction: () => void;
  onCancelExtraction: () => void;
  jsonText: string;
  onChangeJsonText: (text: string) => void;
  jsonErrors: string[];
  onLoadJson: (rawOverride?: string) => void;
}

const FPS_OPTIONS: ReadonlyArray<10 | 15 | 20 | 30> = [10, 15, 20, 30];

export function VideoSourcePanel({
  sourceTab,
  onChangeTab,
  videoMeta,
  trimStartSec,
  trimEndSec,
  onChangeTrimStart,
  onChangeTrimEnd,
  onResetTrimFull,
  fps,
  onChangeFps,
  model,
  onChangeModel,
  delegate,
  onChangeDelegate,
  isExtracting,
  extractProgress,
  extractError,
  effectiveDelegate,
  droppedFrames,
  elapsedMs,
  onSelectVideo,
  onStartExtraction,
  onCancelExtraction,
  jsonText,
  onChangeJsonText,
  jsonErrors,
  onLoadJson,
}: VideoSourcePanelProps) {
  const videoInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const videoTabId = useId();
  const jsonTabId = useId();
  const videoPanelId = useId();
  const jsonPanelId = useId();

  const trimSpanSec = Math.max(0, trimEndSec - trimStartSec);
  const isLargeFile = Boolean(videoMeta && videoMeta.sizeBytes > LARGE_VIDEO_WARN_BYTES);
  const isLongTrim = trimSpanSec > LONG_TRIM_WARN_SEC;

  const handleVideoFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onSelectVideo(file);
  };

  const handleJsonFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    onChangeJsonText(text);
    onLoadJson(text);
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-[#243042] bg-[#0D131C] p-3">
      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Fuente de captura"
        className="flex gap-1 border-b border-[#243042] pb-2"
      >
        <button
          id={videoTabId}
          type="button"
          role="tab"
          data-testid="mocap-tab-video"
          aria-selected={sourceTab === 'video'}
          aria-controls={videoPanelId}
          onClick={() => onChangeTab('video')}
          className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
            sourceTab === 'video'
              ? 'border-[#22D3EE]/50 bg-[#22D3EE]/12 text-[#67E8F9]'
              : 'border-transparent text-[#94A3B8] hover:text-[#CBD5E1]'
          }`}
        >
          <Film className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Desde Video</span>
        </button>
        <button
          id={jsonTabId}
          type="button"
          role="tab"
          data-testid="mocap-tab-json"
          aria-selected={sourceTab === 'json'}
          aria-controls={jsonPanelId}
          onClick={() => onChangeTab('json')}
          className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
            sourceTab === 'json'
              ? 'border-[#22D3EE]/50 bg-[#22D3EE]/12 text-[#67E8F9]'
              : 'border-transparent text-[#94A3B8] hover:text-[#CBD5E1]'
          }`}
        >
          <FileJson2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Clip JSON</span>
        </button>
      </div>

      {sourceTab === 'video' ? (
        <div id={videoPanelId} role="tabpanel" aria-labelledby={videoTabId} className="space-y-3">
          {/* File picker */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              ref={videoInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              onChange={handleVideoFileChange}
              className="sr-only"
              aria-label="Seleccionar video de bailarín"
            />
            <button
              type="button"
              disabled={isExtracting}
              onClick={() => videoInputRef.current?.click()}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#243042] bg-[#18202C] px-2.5 py-1.5 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-[#22D3EE]/60 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>{videoMeta ? 'Cambiar video' : 'Elegir video (.mp4 / .webm / .mov)'}</span>
            </button>

            {videoMeta && (
              <span className="font-mono-tabular text-[11px] text-[#94A3B8]">
                {videoMeta.fileName} · {formatSeconds(videoMeta.durationSec)} ·{' '}
                {videoMeta.width}×{videoMeta.height} ·{' '}
                {(videoMeta.sizeBytes / (1024 * 1024)).toFixed(1)} MB
              </span>
            )}
          </div>

          {isLargeFile && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1.5 text-[11px] text-[#FDE68A]"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                El archivo supera 200 MB. El análisis funciona en streaming, pero extraer su pista de
                audio puede consumir mucha memoria.
              </span>
            </div>
          )}

          {isLongTrim && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1.5 text-[11px] text-[#FDE68A]"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Tramo seleccionado de {trimSpanSec.toFixed(1)} s (&gt; 30 s). Recortar a un paso o
                coro reduce el tiempo de análisis en navegador.
              </span>
            </div>
          )}

          {/* Trim + extraction settings */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            <label className="flex flex-col gap-1 text-[10.5px] text-[#94A3B8]">
              <span>Inicio (s)</span>
              <input
                type="number"
                min={0}
                max={videoMeta ? videoMeta.durationSec : 600}
                step={0.1}
                disabled={!videoMeta || isExtracting}
                value={trimStartSec}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  onChangeTrimStart(Math.min(val, Math.max(0, trimEndSec - 0.1)));
                }}
                className="font-mono-tabular rounded border border-[#243042] bg-[#0A0D12] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-40"
              />
            </label>

            <label className="flex flex-col gap-1 text-[10.5px] text-[#94A3B8]">
              <span>Fin (s)</span>
              <input
                type="number"
                min={0.1}
                max={videoMeta ? videoMeta.durationSec : 600}
                step={0.1}
                disabled={!videoMeta || isExtracting}
                value={trimEndSec}
                onChange={(e) => {
                  const maxD = videoMeta ? videoMeta.durationSec : 600;
                  const val = Math.min(maxD, Number(e.target.value) || 0);
                  onChangeTrimEnd(Math.max(trimStartSec + 0.1, val));
                }}
                className="font-mono-tabular rounded border border-[#243042] bg-[#0A0D12] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-40"
              />
            </label>

            <label className="flex flex-col gap-1 text-[10.5px] text-[#94A3B8]">
              <span>FPS</span>
              <select
                disabled={isExtracting}
                value={fps}
                onChange={(e) => onChangeFps(Number(e.target.value) as 10 | 15 | 20 | 30)}
                className="rounded border border-[#243042] bg-[#0A0D12] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-40"
              >
                {FPS_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v} fps
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[10.5px] text-[#94A3B8]">
              <span>Modelo</span>
              <select
                disabled={isExtracting}
                value={model}
                onChange={(e) => onChangeModel(e.target.value as MocapModelVariant)}
                className="rounded border border-[#243042] bg-[#0A0D12] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-40"
              >
                <option value="lite">Lite (rápido)</option>
                <option value="full">Full (equilibrado)</option>
                <option value="heavy">Heavy (preciso)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[10.5px] text-[#94A3B8]">
              <span>Procesador</span>
              <select
                disabled={isExtracting}
                value={delegate}
                onChange={(e) => onChangeDelegate(e.target.value as MocapDelegateMode)}
                className="rounded border border-[#243042] bg-[#0A0D12] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-40"
              >
                <option value="auto">Auto (WebGL→CPU)</option>
                <option value="cpu">CPU (WASM)</option>
                <option value="gpu">WebGL (GPU)</option>
              </select>
            </label>

            <div className="flex items-end gap-1">
              <button
                type="button"
                disabled={!videoMeta || isExtracting}
                onClick={onResetTrimFull}
                className="h-7 cursor-pointer rounded border border-[#243042] bg-[#18202C] px-2 text-[10.5px] font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] disabled:opacity-40"
              >
                Todo
              </button>
              {isExtracting ? (
                <button
                  type="button"
                  onClick={onCancelExtraction}
                  className="flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded border border-[#EF4444]/60 bg-[#EF4444]/15 px-2 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#EF4444]/25"
                >
                  <Square className="h-3 w-3" aria-hidden="true" />
                  <span>Cancelar</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="mocap-analyze-btn"
                  disabled={!videoMeta}
                  onClick={onStartExtraction}
                  className="flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded border border-[#22D3EE]/60 bg-[#22D3EE]/15 px-2 text-[11px] font-medium text-[#67E8F9] hover:bg-[#22D3EE]/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>Analizar</span>
                </button>
              )}
            </div>
          </div>

          {/* Native <progress> bar */}
          {extractProgress && (
            <div className="space-y-1">
              <progress
                className="studio-progress"
                aria-label="Progreso del análisis de pose"
                {...(extractProgress.phase === 'loading-model'
                  ? {}
                  : { max: 1, value: extractProgress.progress })}
              />
              <div className="font-mono-tabular flex items-center justify-between text-[10.5px] text-[#94A3B8]">
                <span>{extractProgress.message}</span>
                {extractProgress.phase === 'analyzing' && (
                  <span>{Math.round(extractProgress.progress * 100)}%</span>
                )}
              </div>
            </div>
          )}

          {!isExtracting && effectiveDelegate && elapsedMs !== null && (
            <p className="font-mono-tabular text-[10.5px] text-[#6EE7B7]">
              Análisis completado en {(elapsedMs / 1000).toFixed(1)} s usando {effectiveDelegate}
              {droppedFrames > 0 ? ` · ${droppedFrames} cuadros sin detección` : ''}.
            </p>
          )}

          {extractError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-[#EF4444]/50 bg-[#EF4444]/10 px-2.5 py-2 text-[11px] text-[#FECACA]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{extractError}</span>
            </div>
          )}
        </div>
      ) : (
        <div id={jsonPanelId} role="tabpanel" aria-labelledby={jsonTabId} className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-[#94A3B8]">
              Importa un <code className="text-[#CBD5E1]">MotionCaptureClip</code> v1 (exportado
              desde StageCraft o desde modelos GPU como GVHMR / FlowHMR).
            </p>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleJsonFileChange}
              className="sr-only"
              aria-label="Subir archivo JSON de captura"
            />
            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#243042] bg-[#18202C] px-2.5 py-1 text-xs font-medium text-[#CBD5E1] hover:border-[#22D3EE]/60 hover:text-[#F1F5F9]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Subir .json</span>
            </button>
          </div>

          <textarea
            data-testid="mocap-json-textarea"
            aria-label="Pegar MotionCaptureClip JSON"
            value={jsonText}
            onChange={(e) => onChangeJsonText(e.target.value)}
            placeholder='{"schemaVersion": 1, "coordinateSystem": "y-up-rh-meters", ...}'
            spellCheck={false}
            className="studio-scroll h-24 w-full resize-none rounded-md border border-[#243042] bg-[#0A0D12] p-2 font-mono text-[10.5px] leading-relaxed text-[#F1F5F9] placeholder-[#64748B] focus:border-[#22D3EE] focus:outline-none"
          />

          {jsonErrors.length > 0 && (
            <div
              role="alert"
              data-testid="mocap-json-errors"
              className="rounded-md border border-[#EF4444]/50 bg-[#EF4444]/10 p-2 text-[11px] text-[#FECACA]"
            >
              <div className="mb-0.5 flex items-center gap-1 font-semibold text-[#FCA5A5]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clip inválido ({jsonErrors.length})</span>
              </div>
              <ul className="list-inside list-disc space-y-0.5">
                {jsonErrors.slice(0, 6).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              data-testid="mocap-load-json-btn"
              disabled={jsonText.trim().length === 0}
              onClick={() => onLoadJson()}
              className="cursor-pointer rounded-md border border-[#22D3EE]/60 bg-[#22D3EE]/15 px-3 py-1.5 text-xs font-medium text-[#67E8F9] hover:bg-[#22D3EE]/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Validar y cargar Clip JSON
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
