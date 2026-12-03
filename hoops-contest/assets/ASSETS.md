# Basketball assets: what's here and how to use it

Credits for everything are in `../CREDITS.md`.

## Players: `quaternius/`
- `characters/`: `Superhero_Male_FullBody.gltf`, `Superhero_Female_FullBody.gltf`, hairstyles and eyebrows rigged to the head bone (`Hair_*.gltf`, `Eyebrows_*.gltf`), and `Mannequin_F.glb`.
- `animations/UAL1_Standard.glb`, `UAL2_Standard.glb`: hundreds of clips on the same rig as the characters, so no retargeting is needed. Log the clip names first, then pick idle, run, jump, shoot and celebrate.

## Ball and hoops: `sketchfab/`
Both use meshopt compression, so the loader needs:
```js
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
loader.setMeshoptDecoder(MeshoptDecoder);
```
- `basketball.glb`: a real-size ball (about 0.24 m). Children: `Basketball_LOD0_1` (classic orange), `Basketball_Colorway_LOD0_0` (alternate design), plus lower-detail `Basketball_LOD1_2` and `Basketball_LOD2_3`. The four sit side by side, so pick one and zero its position.
- `hoops_backboards.glb`: `Backboard_Left_1` + `Hoop_Left_2`, `Backboard_Right_4` + `Hoop_Right_3`, and `Hoop Support_5`, about 14k triangles in total. This came from an outdoor court, so the rim sits about 2.1 m high. Scale it up (about ×1.45) so the rim is at a regulation 3.05 m. Each hoop is made of two meshes (rim and net pieces). Check which one is the net before animating a swish.
- `streetball_court.glb`: the whole outdoor court for a streetball mode: concrete court with painted lines, chain-link fence all around, both hoops and the support. The repeated fence panels are GPU-instanced (three.js turns them into `InstancedMesh`, so they're cheap to draw), but the scene still has about 250k triangles, mostly chain-link. If the iPad struggles, hide some fence panels or swap the fence for a flat chain-link texture. Same 2.1 m rim height, so scale the whole court by about 1.45.
- License: Sketchfab Standard. They may only be used inside the game, never offered as files to download.

## Court floor: `polyhaven/`
- `court_floor_maple_*`: light strip hardwood that looks like a real gym. `_color`, `_normal` and `_arm` (use `_arm` as `roughnessMap` + `metalnessMap` + `aoMap`).
- `court_floor_planks_*`: wider golden planks (backup). `_color`, `_normal`, `_rough`.

Set `colorSpace = THREE.SRGBColorSpace` on `_color`, `RepeatWrapping`, and a `repeat` so the boards are a realistic size. Paint the court lines on top in code.

## Sounds: `kenney/sounds/` (MP3)
- `impact/`: ball bounces (`impactSoft_*`, `impactPlate_*`), rim clangs (`impactMetal_*`), backboard (`impactWood_*`, `impactPlank_*`), sneaker steps (`footstep_wood_*`). 5 takes each.
- `announcer/`: an arena voice: `ready`, `begin`, `fight`, `round_1`–`round_5`, `final_round`, `sudden_death`, `combo`, `winner`, `you_win`, `you_lose`, `its_a_tie`, `game_over`, `player_1`, `player_2`, `choose_your_character`, and numbers `1`–`10` for a countdown. (The pack's violent lines were left out.)
- `jingles/`: short music stings for made shots, wins and the end of a round.
- `interface/`: clicks and confirms for menus and player select.

## Effects: `kenney/particles/`
256 px transparent WebP sprites: sparks, stars, flames, flares, light, smoke and more. Good for an "on fire!" streak, sparkles on a swish, or confetti.
