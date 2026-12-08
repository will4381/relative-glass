export interface Appearance {
  /** CSS pixels. Defaults to the element's border radius. */
  radius?: number;
  blur?: number;
  /** Normalized red, green, blue and strength. */
  tint?: [number, number, number, number];
}
export interface Behavior extends Appearance {
  interactive?: boolean;
  hover?: boolean;
}
export interface GroupOptions extends Behavior {
  root?: HTMLElement;
  selector?: string;
}
export interface Control {
  readonly mode: 'css';
  update(options: Appearance): void;
  measure(): void;
  refresh(): void;
  destroy(): void;
}
export function surface(element: HTMLElement, options?: Behavior): Control;
export function glass(options?: GroupOptions): Control;
export default glass;
