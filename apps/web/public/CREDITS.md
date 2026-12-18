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

## Kenney Furniture Kit (spec 031)

The furnished office loads a subset of the Kenney Furniture Kit. This section
covers only the spec 031 files; the intro above predates it (the office is
built in code plus these models, and the people of spec 030 have their own
section).

- **Author:** Kenney (https://www.kenney.nl)
- **Source:** https://kenney.nl/assets/furniture-kit
- **License:** Creative Commons CC0 1.0 (public domain dedication). The license
  text is kept next to the files, in
  `apps/web/public/office/furniture/LICENSE-kenney-furniture-kit.txt`.
- **Files:** `apps/web/public/office/furniture/*.glb`, 140 models (2.3 MB in
  total). The office fetches only the 38 it uses (about 0.4 MB), on demand, with
  the office chunk. If a file fails to load, the scene keeps a procedural piece
  of the same size and place.
- **Materials:** the kit's materials are unlit, so only the geometry and the
  material names are used; the scene lights them with its own materials.

| Group (files in `office/furniture/`)                                                                                                                                | Use in the scene                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `desk`, `chairDesk`, `computerScreen`, `computerKeyboard`, `computerMouse`, `laptop`                                                                                | Work desks, tools workbench and manager desk    |
| `lampSquareTable`, `lampRoundTable`, `lampRoundFloor`, `lampSquareFloor`, `books`, `plantSmall1-3`                                                                  | Desk accessories and floor lamps                |
| `pottedPlant`, `bookcaseClosed`, `bookcaseClosedWide`, `bookcaseOpen`, `coatRackStanding`, `speaker`                                                                | Corner plants, back-wall shelves and decoration |
| `loungeSofa`, `loungeChair`, `tableCoffee`, `sideTable`, `pillow`, `pillowBlue`, `cabinetTelevision`, `televisionModern`                                            | Rest area (lounge)                              |
| `kitchenCabinet`, `kitchenSink`, `kitchenFridgeLarge`, `kitchenCoffeeMachine`, `kitchenMicrowave`, `toaster`, `stoolBar`, `trashcan`, `cardboardBoxClosed`, `chair` | Pantry and tools station                        |

The other files of the kit are shipped in the folder but not loaded.
