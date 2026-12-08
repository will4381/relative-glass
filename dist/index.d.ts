import type { GroupOptions, Appearance, Control } from './lite.js';
export type { Appearance } from './lite.js';
export interface Optics extends Appearance {
  /** 0 is clear, 1 is frosted. */
  regular?: number;
  darkness?: number;
  bend?: number;
  depth?: number;
  shine?: number;
  dispersion?: number;
  zoom?: number;
  /** Blend width in CSS pixels at contact. Defaults to 4. Use 0 for a hard union. */
  joinWidth?: number;
  dpr?: number;
}
export type Rect = [number, number, number, number] | DOMRectReadOnly;
export interface GlassOptions extends GroupOptions, Optics {
  /** Omit to discover a backdrop. Pass null to skip media discovery. */
  source?:
    | HTMLImageElement
    | HTMLCanvasElement
    | HTMLVideoElement
    | ImageBitmap
    | OffscreenCanvas
    | null;
  /** Viewport coordinates of the full, uncropped texture in CSS pixels. */
  sourceRect?: Rect | (() => Rect);
  render?: 'auto' | 'backdrop' | 'layer' | 'css';
  retain?: boolean;
  deferCompile?: boolean;
}
export interface GlassScene extends Omit<Control, 'mode' | 'update'> {
  readonly mode: 'css' | 'backdrop' | 'layer' | 'webgl';
  update(options: Optics): void;
}
export function glass(options?: GlassOptions): GlassScene;
export default glass;
