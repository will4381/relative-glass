import { createScene } from './scene.js';

// A readable backdrop is optional. Keep the renderer out of the initial import.
export function glass({ root = document.body, ...options } = {}) {
  return createScene(
    root,
    options,
    async () => (await import('./glass.js')).Glass,
  );
}
export default glass;
