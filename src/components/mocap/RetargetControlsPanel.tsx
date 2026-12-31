import type { CSSProperties } from 'react';
import { Download } from 'lucide-react';
import type { MocapKeyframeDensity, MocapYawReference } from '../../types/mocap.ts';

interface RetargetControlsPanelProps {
  hasClip: boolean;
  bpm: number;
  smoothing: number;
  onChangeSmoothing: (v: number) => void;
  density: MocapKeyframeDensity;
  onChangeDensity: (d: MocapKeyframeDensity) => void;
  mirror: boolean;
  onChangeMirror: (m: boolean) => void;
  yawReference: MocapYawReference;
  onChangeYawReference: (ref: MocapYawReference) => void;
  enableJumpLift: boolean;
  onChangeEnableJumpLift: (v: boolean) => void;
  quantizeEnabled: boolean;
  onChangeQuantizeEnabled: (v: boolean) => void;
  quantizeDivision: 1 | 2 | 4;
  onChangeQuantizeDivision: (div: 1 | 2 | 4) => void;
  onExportClipJson: () => void;
}

const DENSITY_OPTIONS: ReadonlyArray<{ id: MocapKeyframeDensity; label: string }> = [
  { id: 'compact', label: 'Compacta' },
  { id: 'balanced', label: 'Equilibrada' },
  { id: 'high', label: 'Alta' },
];

export function RetargetControlsPanel({
  hasClip,
  bpm,
  smoothing,
  onChangeSmoothing,
  density,
  onChangeDensity,
  mirror,
  onChangeMirror,
  yawReference,
  onChangeYawReference,
  enableJumpLift,
  onChangeEnableJumpLift,
  quantizeEnabled,
  onChangeQuantizeEnabled,
  quantizeDivision,
  onChangeQuantizeDivision,
  onExportClipJson,
}: RetargetControlsPanelProps) {
  const sliderStyle = {
    '--attr-min': 0,
    '--attr-max': 1,
    '--control-value': smoothing,
  } as CSSProperties;

  return (
    <section className="space-y-3 rounded-lg border border-[#243042] bg-[#0D131C] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          Ajustes de conversión
        </h2>
        <button
          type="button"
          data-testid="mocap-export-json-btn"
          disabled={!hasClip}
          onClick={onExportClipJson}
          className="flex cursor-pointer items-center gap-1 rounded-md border border-[#243042] bg-[#18202C] px-2 py-1 text-[11px] font-medium text-[#CBD5E1] hover:border-[#22D3EE]/60 hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-3 w-3" aria-hidden="true" />
          <span>Exportar Clip JSON</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {/* Smoothing */}
        <label className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#CBD5E1]">Suavizado (One-Euro)</span>
            <span className="font-mono-tabular text-[#67E8F9]">{Math.round(smoothing * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            disabled={!hasClip}
            value={smoothing}
            style={sliderStyle}
            onChange={(e) => onChangeSmoothing(Number(e.target.value))}
            className="studio-slider !h-5 disabled:opacity-40"
          />
        </label>

        {/* Density */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-[#CBD5E1]">Densidad de keyframes</span>
          <div className="grid grid-cols-3 gap-1 rounded-md border border-[#243042] bg-[#0A0D12] p-0.5">
            {DENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={!hasClip}
                aria-pressed={density === opt.id}
                onClick={() => onChangeDensity(opt.id)}
                className={`cursor-pointer rounded px-1.5 py-1 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
                  density === opt.id
                    ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                    : 'text-[#94A3B8] hover:text-[#CBD5E1]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Yaw reference */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-[#CBD5E1]">Referencia de giro (yaw)</span>
          <div className="grid grid-cols-2 gap-1 rounded-md border border-[#243042] bg-[#0A0D12] p-0.5">
            <button
              type="button"
              disabled={!hasClip}
              aria-pressed={yawReference === 'first-frame'}
              onClick={() => onChangeYawReference('first-frame')}
              className={`cursor-pointer rounded px-1.5 py-1 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
                yawReference === 'first-frame'
                  ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                  : 'text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              Primer frame
            </button>
            <button
              type="button"
              disabled={!hasClip}
              aria-pressed={yawReference === 'camera'}
              onClick={() => onChangeYawReference('camera')}
              className={`cursor-pointer rounded px-1.5 py-1 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
                yawReference === 'camera'
                  ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                  : 'text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              Cámara
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#CBD5E1]">
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            data-testid="mocap-mirror-checkbox"
            disabled={!hasClip}
            checked={mirror}
            onChange={(e) => onChangeMirror(e.target.checked)}
          />
          <span>Espejar (Izq ↔ Der)</span>
        </label>

        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            disabled={!hasClip}
            checked={enableJumpLift}
            onChange={(e) => onChangeEnableJumpLift(e.target.checked)}
          />
          <span>Estimar saltos (cámara fija)</span>
        </label>

        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              disabled={!hasClip}
              checked={quantizeEnabled}
              onChange={(e) => onChangeQuantizeEnabled(e.target.checked)}
            />
            <span>Cuantizar al BPM ({bpm})</span>
          </label>
          {quantizeEnabled && (
            <select
              aria-label="División de cuantización"
              value={quantizeDivision}
              onChange={(e) => onChangeQuantizeDivision(Number(e.target.value) as 1 | 2 | 4)}
              className="rounded border border-[#243042] bg-[#0A0D12] px-1.5 py-0.5 text-[11px] text-[#F1F5F9]"
            >
              <option value={1}>1 beat</option>
              <option value={2}>1/2 beat</option>
              <option value={4}>1/4 beat</option>
            </select>
          )}
        </div>
      </div>
    </section>
  );
}
