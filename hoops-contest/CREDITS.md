# Credits

- **Curry #30** is the X Bot model in blue and gold with a jersey number drawn in code.
- **Placeholder players** — from [Mixamo](https://www.mixamo.com) (Adobe), as packaged in the [three.js examples](https://github.com/mrdoob/three.js/tree/r170/examples/models/gltf):
  - `assets/Xbot.glb` — "X Bot" with idle/run animations (also used for X-Bot and Red Rocket, and lends idle/run to other players)
  - `assets/Michelle.glb` — "Michelle"
  - `assets/Soldier.glb` — "Vanguard" with idle/run animations
  Free to use in projects under Mixamo's terms.
- **Quaternius** — [quaternius.com](https://quaternius.com), CC0 1.0 (public domain). Thank you, Quaternius! ([Patreon](https://www.patreon.com/quaternius))
  - *Universal Base Characters* (Standard) → `assets/quaternius/characters/`: `Superhero_Male_FullBody.gltf`, `Superhero_Female_FullBody.gltf`, plus hairstyles and eyebrows rigged to the head bone (`Hair_*.gltf`, `Eyebrows_*.gltf`) and their textures
  - *Universal Animation Library* (Standard) → `assets/quaternius/animations/UAL1_Standard.glb`
  - *Universal Animation Library 2* (Standard) → `assets/quaternius/animations/UAL2_Standard.glb`, and its `Mannequin_F.glb` in `assets/quaternius/characters/`
  - glTF/GLB versions only. The root-motion (`_RM`) animation copies and the "Origin at 0" hairstyle copies were left out to keep the site small. PNGs were losslessly recompressed, and two texture links in the Superhero files were pointed at the pack's real eye/hair normal maps.
- **Poly Haven** ([polyhaven.com](https://polyhaven.com)), CC0 → `assets/polyhaven/`: "Wooden Floor 01" (`court_floor_maple_*`) and "Plank Flooring 02" (`court_floor_planks_*`), 2K, converted to WebP.
- **Kenney** ([kenney.nl](https://kenney.nl)), CC0 → `assets/kenney/`: Impact Sounds, Interface Sounds, Music Jingles and Voiceover Pack: Fighter (`sounds/`, converted to MP3 so they play in Safari), and Particle Pack (`particles/`, resized to 256 px WebP).
- **Sketchfab models, Sketchfab Standard license** (https://sketchfab.com/licenses) → `assets/sketchfab/`. Used inside this game only. Please don't copy or republish these model files on their own. Changes made: unused parts removed, textures resized to WebP, geometry compressed.
  - "Basketball | (FREE) Game-Ready PBR, 3 LODs" (https://sketchfab.com/3d-models/basketball-free-game-ready-pbr-3-lods-468f47039fcc47dbaf2fd7f7b41a3e70) by TheHighPSI → `basketball.glb`
  - "Basket Ball Court – Game Ready Asset" (https://sketchfab.com/3d-models/basket-ball-court-game-ready-asset-aeaf653232a5440cbd21aa6c1dafeef2) by 4M CgiWorks → `streetball_court.glb` (whole court) and `hoops_backboards.glb` (hoops, backboards and support only)
- **Anderson Rohr**: "Free mocap pack 09: Basketball" and "Free mocap pack 04: Crowd Reactions" (andersonrohr.gumroad.com), free for personal and commercial use → `assets/mocap/`. UE5 versions retargeted onto the Quaternius rig and saved as GLB animation libraries. Thank you, Anderson!
  - `assets/mocap/dunks.json`: the two slam dunk clips (`Slam_Dunk_01`, `Slam_Dunk_02`) pulled out of `basketball_moves.glb` (body bones only, 30 fps) so the Dunk Contest loads fast. The game retargets them onto each player at load time; the Tomahawk, Windmill and 360 dunks are remixes of these two using arm reach (IK) and spins.
- **Libraries** — [three.js](https://threejs.org) r170 (MIT) and [Rapier](https://rapier.rs) physics 0.14 (Apache-2.0), loaded from jsDelivr.
- Arena, court, crowd, jumbotron, banners, ball textures, the dunk crowd roar and the other synth sounds are made in code.
