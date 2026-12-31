import { describe, expect, it } from 'vitest';
import {
  computeStagingCanvasSize,
  formatMediaPipeError,
  formatZeroDimensionsVideoError,
} from '../mediapipeExtractor.ts';

describe('computeStagingCanvasSize', () => {
  it('scales landscape 1080p video down to 960×540', () => {
    expect(computeStagingCanvasSize(1920, 1080)).toEqual({ width: 960, height: 540 });
  });

  it('scales portrait 9:16 vertical short down to 540×960', () => {
    expect(computeStagingCanvasSize(1080, 1920)).toEqual({ width: 540, height: 960 });
  });

  it('scales 4K video down to 960×540', () => {
    expect(computeStagingCanvasSize(3840, 2160)).toEqual({ width: 960, height: 540 });
  });

  it('preserves smaller videos without upscaling', () => {
    expect(computeStagingCanvasSize(640, 360)).toEqual({ width: 640, height: 360 });
  });

  it('clamps extreme aspect ratios to at least 2px even dimensions', () => {
    expect(computeStagingCanvasSize(1000, 1)).toEqual({ width: 960, height: 2 });
  });

  it('rejects zero, negative, and non-finite dimensions', () => {
    expect(() => computeStagingCanvasSize(0, 0)).toThrow();
    expect(() => computeStagingCanvasSize(0, 1080)).toThrow();
    expect(() => computeStagingCanvasSize(1920, 0)).toThrow();
    expect(() => computeStagingCanvasSize(-10, 100)).toThrow();
    expect(() => computeStagingCanvasSize(Number.NaN, 100)).toThrow();
    expect(() => computeStagingCanvasSize(640, 360, 1)).toThrow();
  });
});

describe('formatMediaPipeError', () => {
  it('translates MediaPipe ImageToTensorCalculator ROI 0×0 crash into Spanish codec guidance', () => {
    const raw =
      'INTERNAL: CalculatorGraph::Run() failed: Calculator::Process() for node "ImageToTensorCalculator" failed: RET_CHECK failure (third_party/mediapipe/calculators/tensor/image_to_tensor_utils.cc:67) roi->width > 0 && roi->height > 0 ROI width and height must be > 0.; WaitUntilIdle failed';
    const formatted = formatMediaPipeError(new Error(raw), 'baile_iphone.mov');
    expect(formatted.message).toContain('baile_iphone.mov');
    expect(formatted.message).toContain('HEVC/H.265');
    expect(formatted.message).toContain('0×0');
    expect(formatted.message).toBe(formatZeroDimensionsVideoError('baile_iphone.mov'));
  });

  it('translates WebGL/GPU errors to suggest CPU (WASM)', () => {
    const formatted = formatMediaPipeError(new Error('WebGL context lost while binding texture'));
    expect(formatted.message).toContain('CPU (WASM)');
  });

  it('translates network/WASM fetch errors into Spanish network guidance', () => {
    const formatted = formatMediaPipeError(new Error('Failed to fetch pose_landmarker_full.task'));
    expect(formatted.message).toContain('conexión');
  });

  it('preserves unknown Error instances unchanged', () => {
    const err = new Error('Custom unexpected failure');
    expect(formatMediaPipeError(err)).toBe(err);
  });

  it('preserves AbortError DOMException unchanged', () => {
    const abortErr = new DOMException('Análisis cancelado.', 'AbortError');
    expect(formatMediaPipeError(abortErr)).toBe(abortErr);
  });
});
