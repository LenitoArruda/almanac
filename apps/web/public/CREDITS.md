# Credits — 3D office (spec 027)

The 3D office uses **no third-party 3D model, texture, HDRI or font file**. Every
element in the scene (robots, desks, chairs, plants, shelves, windows, floor,
glyph icons and faces) is built in code, in `apps/web/src/lib/office/`, in one
art direction. Nothing was downloaded, so there is no asset license to track.

| Item                                                                                     | Author / source                       | License | Where it is used                                                      |
| ---------------------------------------------------------------------------------------- | ------------------------------------- | ------- | --------------------------------------------------------------------- |
| three `0.187.0`                                                                          | three.js authors, https://threejs.org | MIT     | Renderer and scene graph (`apps/web/package.json`, bundled on demand) |
| three/addons `RoomEnvironment`                                                           | three.js authors (part of `three`)    | MIT     | Image-based lighting (reflections) of the PBR materials               |
| three/addons `EffectComposer`, `GTAOPass`, `UnrealBloomPass`, `OutputPass`, `RenderPass` | three.js authors (part of `three`)    | MIT     | Post-processing: ambient occlusion, glow, tone mapping                |
| three/addons `RoundedBoxGeometry`, `BufferGeometryUtils`                                 | three.js authors (part of `three`)    | MIT     | Rounded shapes and merged static geometry                             |
| `@types/three` `0.187.0` (dev only)                                                      | DefinitelyTyped contributors          | MIT     | Types, not shipped                                                    |

If a free asset (for example a CC0 model from Kenney or Quaternius) is added
later, list it here with its author, source URL, license and the file that uses
it, and keep each downloaded file in its own folder under `public/`.
