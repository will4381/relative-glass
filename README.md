# relative-glass

Add glass to existing HTML controls. Press and drag to stretch a surface, release to spring back, or move a mouse across it for a faint moving highlight. The default entry selects a renderer for the background. A readable media source also lets nearby surfaces flow together.

[Download the standalone playground](https://github.com/will4381/relative-glass/raw/refs/heads/main/examples/playground.html) and open it locally. [Read the example source](examples/index.html).

## Install

```sh
npm install github:will4381/relative-glass
```

The package includes ESM, TypeScript declarations and CSS. It has zero runtime dependencies. The built files are committed so a GitHub install needs no build step.

## Automatic refraction

```html
<button data-glass type="button">Save</button>
```

```js
import 'relative-glass/style.css'
import { glass } from 'relative-glass'

const scene = glass()
```

The stylesheet paints immediately. JavaScript adds motion and watches for matching descendants as they mount and unmount. Your app owns the markup, sizing, labels and events. Call `scene.destroy()` on unmount.

Try **Scrolling HTML** in the playground and scroll the words behind the buttons. Switch between **Automatic**, **Live backdrop**, **Layer filter** and **CSS only**. The indicator reports the selected path. It cannot verify the browser's final pixels.

| `scene.mode` | What happens | Total gzip |
| --- | --- | ---: |
| `css` | Immediate blur and tint, also used for fallback | 7,745 B initial |
| `backdrop` | A local SVG displacement map bends live content behind each control in Chromium | 10,305 B |
| `layer` | An SVG filter bends a separate HTML background under the controls | 10,305 B |
| `webgl` | The full shader samples an image, canvas or video and merges neighboring surfaces | 17,495 B |
| `webgl` on WebKit with an HTML background | The same shader samples a locally painted crop of the background | 19,846 B |

The stylesheet alone is **746 B**. Import `glass` from `relative-glass/lite` for CSS and spring interactions in **3,868 B** total. Sizes include CSS and shared code, summed per file at gzip level 9. The default entry loads each renderer on demand.

### Scrolling pages

For a portable layout, keep scrolling content in a separate background immediately before the toolbar. This gives Safari a defined region to sample. The background stays interactive.

```html
<main data-glass-background style="position:fixed;inset:0;overflow:auto">
  <!-- Your actual scrolling page -->
</main>
<nav id="toolbar" style="position:fixed;top:16px;left:16px;color:white">
  <button data-glass>Save</button>
</nav>
```

```js
const scene = glass({ root: document.querySelector('#toolbar') })
```

A fixed, viewport-filling background can also be discovered without the attribute. Put it immediately before the root or first inside it. Keep controls outside that layer. Use one scene per background and avoid existing filters on it. The layer path temporarily owns its CSS filter, which can create a stacking context. A large scrolling layer can cost more to composite.

**Safari and iOS.** Use Automatic with the layout above. WebKit can accept an SVG filter without visibly bending a scrolling layer. Automatic now paints the area around the controls into a local texture and passes it to WebGL. The original scrolling element stays untouched. Scroll events coalesce into a frame and spring motion reuses the texture. No pixels leave the device.

The HTML sampler approximates ordinary text, solid fills, simple linear gradients, borders and readable media. It cannot reproduce arbitrary CSS, stacking, pseudo-elements, embedded documents or animations exactly. Keep this layer simple. Inputs, editable regions and subtrees marked `data-glass-private` are omitted. Unreadable media and unsupported background images can trigger CSS fallback. Call `scene.refresh()` after custom canvas or media changes. For exact source pixels, supply a readable image, canvas or video directly.

**Other engines.** Chromium keeps the live SVG backdrop path. Firefox can use the separate SVG layer filter. These paths share lens maps for identical shapes. A restrictive CSP must allow PNG data URLs in `img-src` for these maps. Only WebGL supplies the full lighting model and liquid bridges.

Use `render: 'backdrop'` to skip media discovery and prefer the live backdrop, `render: 'layer'` to request the separate layer, or `render: 'css'` to disable refraction. Without a usable path the controls retain CSS styling. On Safari, keep Automatic selected and pass `source: null` if a decorative wallpaper would otherwise take precedence over your marked HTML background.

## Refract an image

Automatic mode checks the preceding sibling and first child for a single decorative, viewport-filling image, canvas or video. It looks for fixed or absolute positioning plus an empty alt, hidden accessibility decoration or disabled pointer events. Mark a smaller source with `data-glass-source` or pass `source` explicitly. Put the source behind a separate, transparent foreground container. Elements under the same root share a renderer and can merge. Keep the root and its ancestors free of transforms and clipping so the fixed layer stays aligned with the viewport.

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
  joinWidth: 4
})

// Red, green, blue and tint strength, each from 0 to 1.
scene.update({ tint: [1, 0.45, 0.08, 0.65] })
```

WebGL 2 samples the supplied image, canvas, video, ImageBitmap or OffscreenCanvas. This path samples only that medium. For cross-origin images set `crossorigin="anonymous"` and serve the appropriate CORS headers. Centered cover and contain are mapped automatically. For custom positioning pass `sourceRect` as a function returning the full texture's viewport `[left, top, width, height]` in CSS pixels.

## Interaction

Hover changes only the reflection. A mouse press grows the control by at most 2.5 CSS pixels on its long side before directional stretch. Pulling beyond the hit area relaxes it. Touch keeps the larger press and spring return, with resistance on very long pulls.

WebGL surfaces in the same scene can all connect. The default `joinWidth` of 4 smooths the seam at contact. A full CSS pixel of space keeps the silhouettes separate. Increase it for a wider bridge, or set it to zero for a hard edge where surfaces meet. The value controls smoothing width, so it does not equal the gap that will trigger a connection.

## API

- `glass({ root, selector })` defaults to descendants of `document.body` matching `[data-glass]`. Scope the root to your toolbar or panel in large apps.
- `surface(element, options)` from `relative-glass/lite` attaches directly to one element.
- `data-glass-static` disables motion on one surface. Use it on wrappers that need native scrolling or contain draggable inputs. `interactive: false` applies this to the group.
- `data-glass-no-hover` or `hover: false` disables the mouse highlight. Hover uses only `::after` and leaves the surface geometry unchanged. Press and drag use the host transform. Put your own transforms on a wrapper.
- `scene.update({ radius, blur, tint })` changes appearance. Dimensions are CSS pixels. The full entry also accepts optical settings such as `regular` (0 clear through 1 frosted) and `joinWidth`. See the [types](src/index.d.ts).
- `scene.measure()` realigns after custom layout changes. `scene.refresh()` rescans the background and uploads changed pixels. Call it after changing background visibility or drawing a canvas. Video uploads follow decoded frames where supported.
- `scene.mode` reports the selected renderer. `scene.destroy()` releases listeners, observers and renderer resources. The stylesheet continues to style elements marked with `data-glass`.

## React

Import the stylesheet once in your app. Mount a scene in a client effect. The module can be imported during server rendering.

```jsx
import { useEffect, useRef } from 'react'
import { glass } from 'relative-glass'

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

CSS stays visible while the renderer loads. Unreadable media, unavailable WebGL 2 and context loss fall back to CSS. Set `render: 'css'` to force that path. Where backdrop blur is unavailable the base becomes opaque. Reduced transparency uses a solid surface and reduced motion limits interaction animation. Give icon buttons accessible names and keep keyboard focus visible when customizing styles.

This is an independent web implementation inspired by Liquid Glass. Rendering and motion can differ from native Apple controls. It supplies the material and interactions. Keep slider, switch and menu semantics in your app.

## Develop

```sh
npm install
npm run build
npm test
npm run demo
```

Open [the playground](http://localhost:8080/examples/) or [browser checks](http://localhost:8080/tests/browser.html). Rebuild after editing source to regenerate `dist/` and the standalone playground.
