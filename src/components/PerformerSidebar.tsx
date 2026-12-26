import { useEffect, useState } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { PERFORMER_PALETTE, useChoreoStore } from '../store/useChoreoStore.ts';
import type { FormationPresetType, Performer } from '../types/choreography.ts';

interface PresetOption {
  id: FormationPresetType;
  label: string;
  testId: string;
  dots: ReadonlyArray<{ x: number; y: number }>;
}

const FORMATION_PRESETS: ReadonlyArray<PresetOption> = [
  {
    id: 'v-formation',
    label: 'V-Formation',
    testId: 'preset-v-formation',
    dots: [
      { x: 12, y: 5 },
      { x: 7, y: 10 },
      { x: 17, y: 10 },
      { x: 3, y: 15 },
      { x: 21, y: 15 },
    ],
  },
  {
    id: 'diamond',
    label: 'Diamond',
    testId: 'preset-diamond',
    dots: [
      { x: 12, y: 4 },
      { x: 6, y: 10 },
      { x: 18, y: 10 },
      { x: 12, y: 16 },
    ],
  },
  {
    id: 'staggered-lines',
    label: 'Staggered Lines',
    testId: 'preset-staggered-lines',
    dots: [
      { x: 5, y: 7 },
      { x: 12, y: 7 },
      { x: 19, y: 7 },
      { x: 8.5, y: 14 },
      { x: 15.5, y: 14 },
    ],
  },
  {
    id: 'circle',
    label: 'Circle',
    testId: 'preset-circle',
    dots: [
      { x: 12, y: 4 },
      { x: 18, y: 8 },
      { x: 16, y: 15 },
      { x: 8, y: 15 },
      { x: 6, y: 8 },
    ],
  },
];

interface PerformerEditorProps {
  performer: Performer;
  onUpdate: (id: string, patch: Partial<Omit<Performer, 'id'>>) => void;
}

function PerformerEditor({ performer, onUpdate }: PerformerEditorProps) {
  const [nameDraft, setNameDraft] = useState(performer.name);
  const [labelDraft, setLabelDraft] = useState(performer.label);
  const [radiusDraft, setRadiusDraft] = useState(performer.radiusMeters.toFixed(2));

  useEffect(() => {
    setNameDraft(performer.name);
  }, [performer.name]);

  useEffect(() => {
    setLabelDraft(performer.label);
  }, [performer.label]);

  useEffect(() => {
    setRadiusDraft(performer.radiusMeters.toFixed(2));
  }, [performer.radiusMeters]);

  const commitName = () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameDraft(performer.name);
      return;
    }
    if (trimmed !== performer.name) {
      onUpdate(performer.id, { name: trimmed });
    }
  };

  const commitLabel = () => {
    const trimmed = labelDraft.trim().slice(0, 3);
    if (!trimmed) {
      setLabelDraft(performer.label);
      return;
    }
    if (trimmed !== performer.label) {
      onUpdate(performer.id, { label: trimmed });
    }
  };

  const commitRadius = (raw: string) => {
    setRadiusDraft(raw);
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed >= 0.2 && parsed <= 2.0) {
      onUpdate(performer.id, { radiusMeters: Number(parsed.toFixed(2)) });
    }
  };

  const clampRadiusOnBlur = () => {
    const parsed = Number.parseFloat(radiusDraft);
    if (!Number.isFinite(parsed)) {
      setRadiusDraft(performer.radiusMeters.toFixed(2));
      return;
    }
    const clamped = Math.max(0.2, Math.min(2.0, parsed));
    const rounded = Number(clamped.toFixed(2));
    setRadiusDraft(rounded.toFixed(2));
    if (rounded !== performer.radiusMeters) {
      onUpdate(performer.id, { radiusMeters: rounded });
    }
  };

  return (
    <div className="mt-2 space-y-2 border-t border-[#243042] pt-2">
      <div className="grid grid-cols-[1fr_3.5rem] gap-1.5">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
            Name
          </span>
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            className="w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
            Tag
          </span>
          <input
            type="text"
            maxLength={3}
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onBlur={commitLabel}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            className="w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1 text-center font-mono text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
          />
        </label>
      </div>

      <div>
        <span className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
          Color
        </span>
        <div className="flex flex-wrap gap-1.5">
          {PERFORMER_PALETTE.map((hex) => {
            const active = performer.color.toUpperCase() === hex.toUpperCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Set color ${hex}`}
                aria-pressed={active}
                onClick={() => onUpdate(performer.id, { color: hex })}
                className={`h-5 w-5 cursor-pointer rounded-full border transition-transform focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
                  active
                    ? 'scale-110 border-[#F1F5F9] ring-2 ring-[#22D3EE]/50'
                    : 'border-[#0A0D12] hover:scale-105'
                }`}
                style={{ backgroundColor: hex }}
              />
            );
          })}
        </div>
      </div>

      <label className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
          Safety Radius (m)
        </span>
        <input
          type="number"
          min={0.2}
          max={2.0}
          step={0.05}
          value={radiusDraft}
          onChange={(e) => commitRadius(e.target.value)}
          onBlur={clampRadiusOnBlur}
          className="font-mono-tabular w-20 rounded border border-[#243042] bg-[#0D131C] px-2 py-1 text-right text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
        />
      </label>
    </div>
  );
}

export function PerformerSidebar() {
  const performers = useChoreoStore((s) => s.project.performers);
  const keyframes = useChoreoStore((s) => s.project.keyframes);
  const selectedKeyframeId = useChoreoStore((s) => s.selectedKeyframeId);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);

  const selectPerformer = useChoreoStore((s) => s.selectPerformer);
  const addPerformer = useChoreoStore((s) => s.addPerformer);
  const updatePerformer = useChoreoStore((s) => s.updatePerformer);
  const removePerformer = useChoreoStore((s) => s.removePerformer);
  const applyFormationPreset = useChoreoStore((s) => s.applyFormationPreset);

  const activeKeyframe = keyframes.find((k) => k.id === selectedKeyframeId);
  const canRemove = performers.length > 1;

  return (
    <aside className="studio-scroll flex min-h-0 w-64 shrink-0 flex-col gap-3 overflow-y-auto border-r border-[#243042] bg-[#11161F] p-3">
      {/* Formation Presets Card */}
      <section className="rounded-lg border border-[#243042] bg-[#18202C]/70 p-2.5">
        <div className="mb-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Formation Presets
            </h2>
          </div>
          {activeKeyframe && (
            <div className="truncate rounded bg-[#0D131C] px-1.5 py-0.5 text-[10px] text-[#22D3EE]">
              Target: {activeKeyframe.name}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {FORMATION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={preset.testId}
              onClick={() => applyFormationPreset(preset.id)}
              className="flex cursor-pointer flex-col items-center gap-1 rounded-md border border-[#243042] bg-[#0D131C] px-2 py-2 text-center text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#22D3EE]/60 hover:bg-[#22D3EE]/10 hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
            >
              <svg
                viewBox="0 0 24 20"
                className="h-4 w-5 text-[#22D3EE]"
                fill="currentColor"
                aria-hidden="true"
              >
                {preset.dots.map((dot, idx) => (
                  <circle key={idx} cx={dot.x} cy={dot.y} r="1.8" />
                ))}
              </svg>
              <span className="leading-tight">{preset.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Performers List Card */}
      <section className="flex min-h-0 flex-1 flex-col rounded-lg border border-[#243042] bg-[#18202C]/70 p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Performers
            </h2>
            <span className="font-mono-tabular rounded-full bg-[#0D131C] px-1.5 py-0.5 text-[10px] text-[#CBD5E1]">
              {performers.length}
            </span>
          </div>

          <button
            type="button"
            data-testid="add-performer-btn"
            onClick={addPerformer}
            className="flex cursor-pointer items-center gap-1 rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2 py-0.5 text-[11px] font-medium text-[#67E8F9] transition-colors hover:border-[#22D3EE]/70 hover:bg-[#22D3EE]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        <ul className="space-y-1.5">
          {performers.map((performer) => {
            const isSelected = performer.id === selectedPerformerId;
            return (
              <li
                key={performer.id}
                className={`rounded-md border p-2 transition-colors ${
                  isSelected
                    ? 'border-[#22D3EE]/60 bg-[#0D131C]'
                    : 'border-[#243042] bg-[#11161F]/80 hover:border-[#334155]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectPerformer(performer.id)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-[#0A0D12]"
                      style={{ backgroundColor: performer.color }}
                    >
                      {performer.label}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-[#F1F5F9]">
                        {performer.name}
                      </span>
                      <span className="font-mono-tabular block text-[10px] text-[#94A3B8]">
                        r = {performer.radiusMeters.toFixed(2)} m
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label={`Remove ${performer.name}`}
                    title={canRemove ? `Remove ${performer.name}` : 'At least one performer is required'}
                    disabled={!canRemove}
                    onClick={() => removePerformer(performer.id)}
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-[#94A3B8] transition-colors hover:bg-[#EF4444]/15 hover:text-[#FCA5A5] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {isSelected && (
                  <PerformerEditor performer={performer} onUpdate={updatePerformer} />
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </aside>
  );
}
