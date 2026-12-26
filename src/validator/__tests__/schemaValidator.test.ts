import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import { validateChoreographyProject } from '../schemaValidator.ts';

describe('schema validator', () => {
  it('accepts valid ChoreographyProject round-trip via JSON serialization', () => {
    const demo = createDemoChoreography();
    const raw = JSON.stringify(demo);
    const parsed = JSON.parse(raw) as unknown;
    const res = validateChoreographyProject(parsed);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.project).toEqual(demo);
    }
  });

  it('rejects unsupported schemaVersion and missing required fields', () => {
    const res = validateChoreographyProject({ schemaVersion: 99 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes('schemaVersion'))).toBe(true);
      expect(res.errors.some((e) => e.includes('stage'))).toBe(true);
    }
  });

  it('rejects duplicate performer IDs, invalid easing, and unsorted keyframes', () => {
    const demo = createDemoChoreography();
    demo.performers.push({ ...demo.performers[0] });
    demo.keyframes[0].timeSec = 10;
    (demo.keyframes[1] as { easing: string }).easing = 'bounce';

    const res = validateChoreographyProject(demo);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes('Duplicate performer id'))).toBe(true);
      expect(res.errors.some((e) => e.includes('sorted ascending'))).toBe(true);
      expect(res.errors.some((e) => e.includes('easing'))).toBe(true);
    }
  });
});
