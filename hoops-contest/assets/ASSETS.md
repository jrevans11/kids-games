# Basketball assets: what's here and how to use it

Credits for everything are in `../CREDITS.md`.

## Players: `quaternius/`
- `characters/`: `Superhero_Male_FullBody.gltf`, `Superhero_Female_FullBody.gltf`, hairstyles and eyebrows rigged to the head bone (`Hair_*.gltf`, `Eyebrows_*.gltf`), and `Mannequin_F.glb`.
- `animations/UAL1_Standard.glb`, `UAL2_Standard.glb`: hundreds of clips on the same rig as the characters, so no retargeting is needed. Log the clip names first, then pick idle, run, jump, shoot and celebrate.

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
