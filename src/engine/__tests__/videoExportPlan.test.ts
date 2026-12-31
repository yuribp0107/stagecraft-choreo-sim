import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import {
  buildVideoExportPlan,
  selectVideoMimeType,
  slugifyExportFilename,
} from '../videoExportPlan.ts';
import type { VideoExportOptions } from '../../types/choreography.ts';

const baseOpts: VideoExportOptions = {
  resolution: '720p',
  fps: 30,
  format: 'auto',
  range: 'full',
  viewMode: 'audience',
  showGrid: true,
  showOnionSkin: true,
  showSafetyRings: true,
  showBezierHandles: false,
  showHudOverlay: true,
  includeAudio: true,
  includeMetronome: false,
  playbackRate: 1,
};

describe('videoExportPlan', () => {
  it('computes full and loop export plans accurately including playbackRate scaling', () => {
    const demo = createDemoChoreography();
    const full = buildVideoExportPlan(demo, baseOpts);
    expect(full.startSec).toBe(0);
    expect(full.endSec).toBe(12);
    expect(full.width).toBe(1280);
    expect(full.height).toBe(720);
    expect(full.estimatedFrames).toBe(360);

    demo.audio.loopStartSec = 2;
    demo.audio.loopEndSec = 6;
    const loop1080 = buildVideoExportPlan(demo, {
      ...baseOpts,
      resolution: '1080p',
      fps: 60,
      range: 'loop',
      playbackRate: 0.5,
    });
    expect(loop1080.startSec).toBe(2);
    expect(loop1080.endSec).toBe(6);
    expect(loop1080.durationSec).toBe(4);
    expect(loop1080.wallDurationSec).toBe(8);
    expect(loop1080.width).toBe(1920);
    expect(loop1080.height).toBe(1080);
    expect(loop1080.estimatedFrames).toBe(480);
  });

  it('selects preferred codec MIME type and falls back gracefully', () => {
    const webmOnly = (mime: string) => mime.startsWith('video/webm;codecs=vp8');
    const chosenAuto = selectVideoMimeType('auto', webmOnly);
    expect(chosenAuto?.extension).toBe('webm');
    expect(chosenAuto?.mimeType).toContain('vp8');

    const fallbackFromMp4 = selectVideoMimeType('mp4', webmOnly);
    expect(fallbackFromMp4?.extension).toBe('webm');

    const mp4Avail = (mime: string) => mime.startsWith('video/mp4');
    const chosenMp4 = selectVideoMimeType('mp4', mp4Avail);
    expect(chosenMp4?.extension).toBe('mp4');

    expect(selectVideoMimeType('auto', () => false)).toBeNull();
  });

  it('sanitizes project names into clean export filenames', () => {
    expect(slugifyExportFilename('Coreografía Final (120 BPM)!', 'webm')).toBe(
      'coreografia-final-120-bpm.webm',
    );
    expect(slugifyExportFilename('!!!', 'mp4')).toBe('stagecraft-choreography.mp4');
  });

  it('builds export plans cleanly when exportSource is pose-studio', () => {
    const demo = createDemoChoreography();
    const plan = buildVideoExportPlan(demo, {
      ...baseOpts,
      exportSource: 'pose-studio',
      poseStudioScope: 'group',
      poseStudioCameraYawDeg: 35,
      resolution: '1080p',
      fps: 60,
    });
    expect(plan.width).toBe(1920);
    expect(plan.height).toBe(1080);
    expect(plan.durationSec).toBe(12);
    expect(plan.estimatedFrames).toBe(720);
  });
});
