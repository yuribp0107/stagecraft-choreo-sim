import { AlertCircle } from 'lucide-react';
import type { Performer } from '../../types/choreography.ts';

interface ApplyMocapPanelProps {
  performers: Performer[];
  targetPerformerId: string;
  onChangeTargetPerformerId: (id: string) => void;
  applyToAll: boolean;
  onChangeApplyToAll: (v: boolean) => void;
  startTimeSec: number;
  onChangeStartTimeSec: (t: number) => void;
  extendDuration: boolean;
  onChangeExtendDuration: (v: boolean) => void;
  hasVideoFile: boolean;
  isLargeVideo: boolean;
  useVideoAudio: boolean;
  onChangeUseVideoAudio: (v: boolean) => void;
  canApply: boolean;
  isApplying: boolean;
  applyError: string | null;
  onCancel: () => void;
  onApply: () => void;
}

export function ApplyMocapPanel({
  performers,
  targetPerformerId,
  onChangeTargetPerformerId,
  applyToAll,
  onChangeApplyToAll,
  startTimeSec,
  onChangeStartTimeSec,
  extendDuration,
  onChangeExtendDuration,
  hasVideoFile,
  isLargeVideo,
  useVideoAudio,
  onChangeUseVideoAudio,
  canApply,
  isApplying,
  applyError,
  onCancel,
  onApply,
}: ApplyMocapPanelProps) {
  return (
    <section className="space-y-3 rounded-lg border border-[#243042] bg-[#0D131C] p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-[11px] text-[#94A3B8]">
          <span>Bailarín destino</span>
          <select
            disabled={applyToAll}
            value={targetPerformerId}
            onChange={(e) => onChangeTargetPerformerId(e.target.value)}
            className="rounded border border-[#243042] bg-[#0A0D12] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-40"
          >
            {performers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} — {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-[#94A3B8]">
          <span>Insertar desde (s)</span>
          <input
            type="number"
            min={0}
            step={0.1}
            value={startTimeSec}
            onChange={(e) => onChangeStartTimeSec(Math.max(0, Number(e.target.value) || 0))}
            className="font-mono-tabular rounded border border-[#243042] bg-[#0A0D12] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
          />
        </label>

        <div className="flex flex-col justify-center gap-1.5 text-xs text-[#CBD5E1]">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={applyToAll}
              onChange={(e) => onChangeApplyToAll(e.target.checked)}
            />
            <span>Aplicar a todos los bailarines</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={extendDuration}
              onChange={(e) => onChangeExtendDuration(e.target.checked)}
            />
            <span>Extender duración si excede</span>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#243042] pt-2.5">
        <label
          className={`flex items-center gap-1.5 text-xs ${
            hasVideoFile ? 'cursor-pointer text-[#CBD5E1]' : 'cursor-not-allowed text-[#64748B]'
          }`}
        >
          <input
            type="checkbox"
            disabled={!hasVideoFile}
            checked={useVideoAudio && hasVideoFile}
            onChange={(e) => onChangeUseVideoAudio(e.target.checked)}
          />
          <span>
            Usar audio del video (no cambia el BPM)
            {isLargeVideo && hasVideoFile ? ' · archivo grande' : ''}
          </span>
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-md border border-[#243042] bg-[#18202C] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:border-[#334155] hover:text-[#F1F5F9]"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="mocap-apply-btn"
            disabled={!canApply || isApplying}
            onClick={onApply}
            className="cursor-pointer rounded-md border border-[#22D3EE]/70 bg-[#22D3EE]/20 px-3.5 py-1.5 text-xs font-semibold text-[#67E8F9] hover:bg-[#22D3EE]/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isApplying ? 'Aplicando...' : 'Aplicar a la coreografía'}
          </button>
        </div>
      </div>

      {applyError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-[#EF4444]/50 bg-[#EF4444]/10 px-2.5 py-1.5 text-[11px] text-[#FECACA]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{applyError}</span>
        </div>
      )}
    </section>
  );
}
