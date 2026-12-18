# Credits — 3D office (specs 027, 030, 031 and 036)

The scene itself (desks, chairs, plants, shelves, windows, floor, glyph icons) is
built in code, in `apps/web/src/lib/office/`, in one art direction, with no
third-party model, texture, HDRI or font. Since spec 030 the **people** come from
two free packs by Quaternius, both **CC0 1.0** (public domain): the files below were
downloaded from the authors' pages, trimmed for the web, and are loaded on demand
only when the office opens. Nothing else was downloaded.

Sources:

- Universal Base Characters (free version): https://quaternius.itch.io/universal-base-characters
- Universal Animation Library (standard, free): https://quaternius.itch.io/universal-animation-library

Both are by Quaternius (https://quaternius.com), license
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/), which allows
use, change and redistribution, also commercially, with no attribution required (it
is given here anyway). The original license notes are kept next to the files in
`apps/web/public/office/people/`.

## Libraries

| Item                                                                                     | Author / source                       | License | Where it is used                                                      |
| ---------------------------------------------------------------------------------------- | ------------------------------------- | ------- | --------------------------------------------------------------------- |
| three `0.187.0`                                                                          | three.js authors, https://threejs.org | MIT     | Renderer and scene graph (`apps/web/package.json`, bundled on demand) |
| three/addons `RoomEnvironment`                                                           | three.js authors (part of `three`)    | MIT     | Image-based lighting (reflections) of the PBR materials               |
| three/addons `EffectComposer`, `GTAOPass`, `UnrealBloomPass`, `OutputPass`, `RenderPass` | three.js authors (part of `three`)    | MIT     | Post-processing: ambient occlusion, glow, tone mapping                |
| three/addons `RoundedBoxGeometry`, `BufferGeometryUtils`, `SkeletonUtils`, `GLTFLoader`  | three.js authors (part of `three`)    | MIT     | Rounded shapes, merged geometry, cloning skinned people, loading glTF |
| `@types/three` `0.187.0` (dev only)                                                      | DefinitelyTyped contributors          | MIT     | Types, not shipped                                                    |

## People (spec 030), in `apps/web/public/office/people/`

Every file below was converted from the original glTF/PNG (or GLB) of the pack:
vertex attributes the scene does not use, normal and roughness maps, embedded
materials and the clips that are not used were dropped, textures were re-encoded as
JPEG. The shapes, skeleton and animation data are otherwise the authors' own. The
clothes and the variety of looks are made in code from the body mesh (see
`lib/office/engine/person-shells.ts`); there is no clothing in the packs.

| File                                                                                                                                          | Author / source                                    | License | Where it is used                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `characters/female.glb`, `characters/male.glb` (from `Superhero_Female_FullBody`, `Superhero_Male_FullBody`)                                  | Quaternius, Universal Base Characters (free)       | CC0 1.0 | Bodies, eyes and eyebrows of the agents' people (`engine/person-assets.ts`, `engine/person-rig.ts`)                               |
| `characters/skin-female-light.jpg`, `skin-female-dark.jpg`, `skin-male-light.jpg`, `skin-male-dark.jpg`                                       | Quaternius, Universal Base Characters (free)       | CC0 1.0 | Skin maps; the six skin tones tint these two (`lib/office/people.ts`)                                                             |
| `characters/eyes.png` (from `T_Eye_Brown.png`)                                                                                                | Quaternius, Universal Base Characters (free)       | CC0 1.0 | Eye map of every person                                                                                                           |
| `hair/Hair_Long.glb`, `Hair_Buns.glb`, `Hair_SimpleParted.glb`, `Hair_BuzzedFemale.glb`, `Hair_Buzzed.glb`, `Hair_Beard.glb`                  | Quaternius, Universal Base Characters (free)       | CC0 1.0 | Hairstyles and beard, tinted per person                                                                                           |
| `hair/hair-1.jpg`, `hair/hair-2.jpg` (from `T_Hair_1_BaseColor.png`, `T_Hair_2_BaseColor.png`)                                                | Quaternius, Universal Base Characters (free)       | CC0 1.0 | Strand maps of the hair models                                                                                                    |
| `animations/people-clips.glb` (8 clips of `UAL1_Standard.glb`: Idle, Idle talking, Walk, Jog, Sitting idle, Sitting talking, Interact, Dance) | Quaternius, Universal Animation Library (standard) | CC0 1.0 | Base clips of every pose: sitting at the desk, standing at a station, walking and jogging between them (`engine/person-poses.ts`) |
| `LICENSE-universal-base-characters.txt`, `LICENSE-universal-animation-library.txt`                                                            | Quaternius                                         | CC0 1.0 | The authors' license notes, kept with the files                                                                                   |

Size: about 2.6 MB in total for the folder (the budget set for specs 030 and 031
together is 25 MB; this spec asked to stay under about 12 MB).

If another free asset is added later, list it here with its author, source URL,
license and the file that uses it, and keep each downloaded file in its own folder
under `public/`.

## Kenney Furniture Kit (spec 031)

The furnished office loads a subset of the Kenney Furniture Kit. The people of spec 030 have their own section above.

- **Author:** Kenney (https://www.kenney.nl)
- **Source:** https://kenney.nl/assets/furniture-kit
- **License:** Creative Commons CC0 1.0 (public domain dedication). The license
  text is kept next to the files, in
  `apps/web/public/office/furniture/LICENSE-kenney-furniture-kit.txt`.
- **Files:** `apps/web/public/office/furniture/*.glb`, 140 models (2.3 MB in
  total). The office fetches only the 39 it uses (about 0.5 MB), on demand, with
  the office chunk. If a file fails to load, the scene keeps a procedural piece
  of the same size and place.
- **Materials:** the kit's materials are unlit, so only the geometry and the
  material names are used; the scene lights them with its own materials.

| Group (files in `office/furniture/`)                                                                                                                                                     | Use in the scene                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `desk`, `chairDesk`, `computerScreen`, `computerKeyboard`, `computerMouse`, `laptop`                                                                                                     | Work desks, tools workbench and manager desk    |
| `lampSquareTable`, `lampRoundTable`, `lampRoundFloor`, `lampSquareFloor`, `books`, `plantSmall1`, `plantSmall2`, `plantSmall3`                                                           | Desk accessories and floor lamps                |
| `pottedPlant`, `bookcaseClosed`, `bookcaseClosedWide`, `bookcaseOpen`, `coatRackStanding`, `speaker`                                                                                     | Corner plants, back-wall shelves and decoration |
| `loungeSofa`, `loungeChair`, `tableCoffee`, `sideTable`, `pillow`, `pillowBlue`, `cabinetTelevision`, `televisionModern`                                                                 | Rest area (lounge)                              |
| `kitchenCabinet`, `kitchenSink`, `kitchenFridgeLarge`, `kitchenCoffeeMachine`, `kitchenMicrowave`, `toaster`, `kitchenStoveElectric`, `table`, `trashcan`, `cardboardBoxClosed`, `chair` | Kitchen (spec 036), tools station               |

The other files of the kit are shipped in the folder but not loaded.

## Game room and kitchen (spec 036)

The kitchen (counter run, dining table and chairs) and the sofa and television
of the game room use the Kenney models listed above. Everything else in the two
rooms is **built in code**, in `apps/web/src/lib/office/engine/furniture.ts`, from
boxes, cylinders and spheres in the same flat style, and needs no third-party
file or credit: the ping-pong table, the foosball table, the pool table, the
console, the paddles, the pool balls, the plates, cups and bowl, and the picture
on the television (a retro game drawn on a canvas, `engine/textures.ts`). No
asset was downloaded for this spec.

## Games (spec 038)

The things that move in the games of the game room (the ping-pong ball and paddles,
the foosball ball and sliding rods, the pool cue and white ball, the video game pads)
are **built in code** in `apps/web/src/lib/office/engine/play-props.ts`, and the
poses of the players are small bone rotations over the clips already credited above
(`engine/play-poses.ts`). No asset was added or downloaded for this spec.

## Phone (spec 039)

The phone a person looks at on the way back to the desk is **built in code** (`engine/phone-prop.ts`): a dark box with a lit screen. No asset was downloaded.
