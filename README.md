# relative-glass

Add glass to existing HTML controls. Press and drag to stretch a surface, release to spring back, or move a mouse across it for a subtle lift and traveling highlight. Supply a backdrop to refract it and let nearby surfaces flow together.

[Download the standalone playground](https://github.com/will4381/relative-glass/raw/refs/heads/main/examples/playground.html) and open it locally. [Read the example source](examples/index.html).

## Install

```sh
npm install github:will4381/relative-glass
```

The package includes ESM, TypeScript declarations and CSS. It has zero runtime dependencies. The built files are committed so a GitHub install needs no build step.

## Start small

```html
<button data-glass type="button">Save</button>
```

```js
import 'relative-glass/style.css'
import { glass } from 'relative-glass/lite'

const scene = glass()
```

The stylesheet paints immediately. JavaScript adds motion and watches for matching descendants as they mount and unmount. Your app owns the markup, sizing, labels and events. Call `scene.destroy()` on unmount.

| What you need | Import alongside the CSS | Total gzip |
| --- | --- | ---: |
| Frosted surfaces only | None | 743 B |
| Press, stretch, return and hover | `relative-glass/lite` | 3,989 B |
| Optional refraction, initial load | `relative-glass` | 6,139 B |
| Refraction and merging, including the lazy renderer | Same entry with a source | 15,903 B |

Sizes include the stylesheet and shared code, summed per file at gzip level 9. Your bundler may combine chunks. Use the lite entry to exclude the renderer entirely.

## Refract an image

Put the source behind a separate, transparent foreground container. Elements under the same root share a renderer and can merge. Keep the root and its ancestors free of transforms and clipping so the fixed layer stays aligned with the viewport.

```html
<img id="sky" src="/sky.jpg" alt=""
     style="position:fixed;inset:0;width:100%;height:100%;object-fit:cover">
<nav id="actions" style="position:relative;color:white">
  <button data-glass style="padding:12px 22px">Back</button>
  <button data-glass style="padding:12px 22px">Save</button>
</nav>
```

```js
import 'relative-glass/style.css'
import { glass } from 'relative-glass'

const scene = glass({
  root: document.querySelector('#actions'),
  source: document.querySelector('#sky'),
  regular: 0,
  joinWidth: 12
})

// Red, green, blue and tint strength, each from 0 to 1.
scene.update({ tint: [1, 0.45, 0.08, 0.65] })
```

WebGL 2 samples the supplied image, canvas, video, ImageBitmap or OffscreenCanvas. Browsers cannot provide a live texture of arbitrary HTML behind the controls. Use CSS for those backgrounds. For cross-origin images set `crossorigin="anonymous"` and serve the appropriate CORS headers. Centered cover and contain are mapped automatically. For custom positioning pass `sourceRect` as a function returning the full texture's viewport `[left, top, width, height]` in CSS pixels.

## API

- `glass({ root, selector })` defaults to descendants of `document.body` matching `[data-glass]`. Scope the root to your toolbar or panel in large apps.
- `surface(element, options)` from `relative-glass/lite` attaches directly to one element.
- `data-glass-static` disables motion on one surface. Use it on wrappers that need native scrolling or contain draggable inputs. `interactive: false` applies this to the group.
- `data-glass-no-hover` or `hover: false` disables mouse lift. Interactive surfaces use the host transform and its `::after` while lifting. Put your own transforms on a wrapper.
- `scene.update({ radius, blur, tint })` changes appearance. Dimensions are CSS pixels. The full entry also accepts optical settings such as `regular` (0 clear through 1 frosted) and `joinWidth`. See the [types](src/index.d.ts).
- `scene.measure()` realigns after custom layout changes. `scene.refresh()` uploads changed source pixels. Call it for each new video or canvas frame you want to display.
- `scene.mode` reports `css` or `webgl`. `scene.destroy()` releases listeners, observers and renderer resources. The stylesheet continues to style elements marked with `data-glass`.

## React

Import the stylesheet once in your app. Mount a scene in a client effect. The module can be imported during server rendering.

```jsx
import { useEffect, useRef } from 'react'
import { glass } from 'relative-glass/lite'

export function Toolbar({ onSave }) {
  const root = useRef(null)
  useEffect(() => {
    const scene = glass({ root: root.current })
    return () => scene.destroy()
  }, [])
  return <nav ref={root}><button data-glass onClick={onSave}>Save</button></nav>
}
```

## Fallbacks

CSS stays visible while the renderer loads. Missing or unreadable sources, unavailable WebGL 2 and context loss fall back to CSS. Set `render: 'css'` to force that path. Where backdrop blur is unavailable the base becomes opaque. Reduced transparency uses a solid surface and reduced motion limits interaction animation. Give icon buttons accessible names and keep keyboard focus visible when customizing styles.

This is an independent web implementation inspired by Liquid Glass. Rendering and motion can differ from native Apple controls. It supplies the material and interactions. Keep slider, switch and menu semantics in your app.

## Develop

```sh
npm install
npm run build
npm test
npm run demo
```

Open [the playground](http://localhost:8080/examples/) or [browser checks](http://localhost:8080/tests/browser.html). Rebuild after editing source to regenerate `dist/` and the standalone playground.
