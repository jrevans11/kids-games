# Basketball assets: what's here and how to use it

Credits for everything are in `../CREDITS.md`.

## Players: `quaternius/`
- `characters/`: `Superhero_Male_FullBody.gltf`, `Superhero_Female_FullBody.gltf`, hairstyles and eyebrows rigged to the head bone (`Hair_*.gltf`, `Eyebrows_*.gltf`), and `Mannequin_F.glb`.
- `animations/UAL1_Standard.glb`, `UAL2_Standard.glb`: 86 general clips on the same rig as the characters (idle, jog, sprint, jump start/loop/land, dances, `Yes`, `OverhandThrow`...). They have **no basketball moves**, so use the mocap clips below for those.

## Real basketball moves and crowd reactions: `mocap/`
Motion-capture clips already retargeted onto the Quaternius rig (same bone names as the superhero characters), so they play directly on those characters:
```js
const lib = await loader.loadAsync('assets/mocap/basketball_moves.glb');
const clip = THREE.AnimationClip.findByName(lib.animations, 'Three_Point_Shot');
mixer.clipAction(clip).play(); // mixer on the loaded Superhero character
```
- `basketball_moves.glb` (23 clips): `Stationary_Dribble`, `Dribble_01`–`Dribble_06`, `Chest_Pass_01`, `Chest_Pass_02`, `Behind_The_Back_Pass`, `Inbound_Pass_01`, `Defensive_Stance`, `Defense_And_Block`, `Shot_Block_01`, `Shot_Block_02`, `Layup`, `Mid_Range_Shot`, `Mid_Range_Jump_Shot`, `Slam_Dunk_01`, `Slam_Dunk_02`, `Free_Throw`, `Three_Point_Shot`, `Game_Winning_Shot`.
- `crowd_reactions.glb` (22 clips): `Sitting_Clapping`, `Standing_Clapping`, `Clapping_Hands_Up`, `Clapping_And_Agree`, `Fist_Up_Cheering`, `Swaying_Arms`, `Hands_Up_Swaying`, `Hands_Up_Looking_Up`, `Peace_Sign_Pose`, `Hang_Loose_Pose`, `Rock_On_Pose`, `Standing_Selfie`, `Sitting_Phone_Video`, `Head_Dancing`, `Clap_Twice_Hand_Up`, `Scratch_Neck`, `Pointing_Up_Cheering`, `Standing_Texting`, `Sitting_Texting_And_Video`, `Standing_Drinking`, `Holding_Cup_Nodding`, `Pointing_And_Laughing`.
- 30 fps. The clips are real recorded moves, so they include **root motion**: the `pelvis` moves across the floor (a layup or dunk travels about 1.5 m). Either let the player travel with it, or zero the pelvis X/Y horizontal track values for an in-place version. The dribble clips are long (10–28 s), so loop or trim a section. Shots are full sequences (setup, shot, follow-through), so cut the release frame to time the ball launch.
- The ball is not part of the clips. Attach the ball to `hand_r` during dribbles and shots, then release it at the shot frame.
- The crowd: animating many skinned characters is heavy on iPad. Use a few animated fans near the court, each with a different clip and start time, and flat billboards or simple shapes for the rest.

## Ball and hoops: `sketchfab/`
Both use meshopt compression, so the loader needs:
```js
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
loader.setMeshoptDecoder(MeshoptDecoder);
```
- `basketball.glb`: a real-size ball (about 0.24 m). Children: `Basketball_LOD0_1` (classic orange), `Basketball_Colorway_LOD0_0` (alternate design), plus lower-detail `Basketball_LOD1_2` and `Basketball_LOD2_3`. The four sit side by side, so pick one and zero its position.
- `hoops_backboards.glb`: `Backboard_Left_1` + `Hoop_Left_2`, `Backboard_Right_4` + `Hoop_Right_3`, and `Hoop Support_5`, about 14k triangles in total. This came from an outdoor court, so the rim sits about 2.1 m high. Scale it up (about ×1.45) so the rim is at a regulation 3.05 m. Each hoop is made of two meshes (rim and net pieces). Check which one is the net before animating a swish.
- `streetball_court.glb`: the whole outdoor court for a streetball mode: court floor, chain-link fence all around, both hoops and the support. The repeated fence panels are GPU-instanced (three.js turns them into `InstancedMesh`, so they're cheap to draw), but the scene still has about 250k triangles, mostly chain-link. If the iPad struggles, hide some fence panels or swap the fence for a flat chain-link texture. Same 2.1 m rim height, so scale the whole court by about 1.45.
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
