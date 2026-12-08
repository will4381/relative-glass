import { attachDOM, attachDOMScene } from './dom.js';
export function glass({ root = document.body, ...options } = {}) {
  return attachDOMScene(root, options);
}
export { attachDOM as surface };
export default glass;
