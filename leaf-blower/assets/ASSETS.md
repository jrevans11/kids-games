# Leaf blower assets: what's here and how to use it

Credits for everything are in `../CREDITS.md`.

## Realistic plants and trees: `lolipop/`
One GLB per pack. Each top-level child is one plant variant, named like `Big_oak_tree__001`. Inside each variant are levels of detail: `*_LOD0` (closest, most detail), `*_LOD1`, `*_LOD2`, and a flat `*_Billboard` / `*_Billboard_LOD3` card for far away. Build a `THREE.LOD` from those children so the iPad stays fast.

These files use meshopt compression, so the loader needs:
```js
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
loader.setMeshoptDecoder(MeshoptDecoder);
```
Leaves and billboards use alpha cutouts. Keep `alphaTest` on, and turn off shadows on billboards.

| File | Variants |
|---|---|
| `oak_trees_autumn.glb` | 17 oaks: Big 001–004, Large 001–004, Medium 001–003, Small 001–003, Sapling 001–003. Early-autumn leaves. |
| `maple_trees_autumn.glb` | 12 maples (`Acer_`): large 1–3 (17–20 m, background), medium 1–3, small 1–3, Sapling 1–3. Recolored red/orange. |
| `bushes.glb` | 15 bushes: big/medium/small 001–005 |
| `lilacs.glb` | 12 lilacs: bush, small bush, sapling, single tree (×3 each) |
| `grass_clumps.glb` | 9 grass clumps: large/medium/small 1–3 (no LODs) |
| `clover.glb` | clover 1–3, each with a `_flower` version |
| `ivy.glb` | ivy for walls, corners and ground (×3 each) |
| `daisies.glb` | single daisies 1–3, daisy patches big/small 1–3 |

`lolipop/alt_textures/` holds the original green oak and maple leaves and late-autumn oak leaves (color + normal), to swap onto the `Cluster_Mat` material for other seasons.

Budget: aim for no more than about 3–5 big trees near the player, and use the billboard LOD for the rest.

## Leaf blowers: `sketchfab/` (upgrade tiers)
Real-world size (metres), meshopt-compressed (same `MeshoptDecoder` setup as above).
- `blower_handheld.glb`: handheld gas blower, about 0.8 m long, 12.5k triangles. Starter blower, held in the right hand (attach to the worker's `hand_r` bone or the hand of whatever character is used).
- `blower_backpack_stihl.glb`: STIHL BR 420 backpack blower with its long tube, about 2 m end to end, 21k triangles. Upgrade #2: engine on the back (attach to `spine_03`), tube pointing forward from the right hand.
- Not found free yet: walk-behind (push) blower, riding mower / lawn tractor, big leaf vacuum. The game's code-made riding mower can stay until real models are added.

## Ground and building textures: `polyhaven/`, `ambientcg/`
Each surface is a set of WebP files: `_color` (set `colorSpace = THREE.SRGBColorSpace`), `_normal` and `_rough`. `walkway_pavers` has `_arm` instead of `_rough`: use it as both `roughnessMap` and `metalnessMap` (green = roughness, blue = metal) and as `aoMap`. Set `wrapS/wrapT = RepeatWrapping` and a `repeat` to tile.

- Lawn: `ambientcg/lawn_grass_a_*` (natural) or `lawn_grass_b_*` (brighter)
- Leaf-covered ground: `ambientcg/scattered_leaves_*`, `polyhaven/leafy_ground_*`
- Driveway: `polyhaven/driveway_concrete_*`. Walkway: `polyhaven/walkway_pavers_*`
- Flower-bed mulch: `polyhaven/mulch_*`. Fence boards: `polyhaven/fence_planks_*`
- Sky and lighting: `polyhaven/autumn_sky_2k.hdr`. Load with `RGBELoader`, set `mapping = EquirectangularReflectionMapping`, and use it as `scene.background` and `scene.environment`.

## Real leaves to blow around: `ambientcg/leaves/`
43 single-leaf cutouts (transparent WebP, up to 256 px): `leaf_yellow_elm_*`, `leaf_brown_oak_*`, `leaf_red_beech_*`, `leaf_maple_mixed_*`, `leaf_tan_oak_*`. Put them on small planes or instanced quads with `alphaTest`.

## Sounds: `kenney/sounds/` (MP3)
- `impact/`: footsteps on grass, wood and concrete, plus soft, wood, metal, plate and plank hits (5 takes each, `_000`–`_004`)
- `interface/`: clicks, confirms, switches and errors for menus and buttons
- `jingles/`: short music stings for wins and level ends (`jingles_NES*`, `jingles_PIZZI*`, `jingles_SAX*`, `jingles_STEEL*`, `jingles_HIT*`)

## Effects: `kenney/particles/`, `kenney/smoke/`
256 px transparent WebP sprites. `smoke/white_puff/` is good for air gusts from the blower, `smoke/black_smoke/` for a gas blower's exhaust, and `smoke/fart/` for a joke.

## Older cartoon assets
`quaternius/nature/` (stylized trees and plants) and `Xbot.glb` are still here, if a cartoony look is wanted again.
