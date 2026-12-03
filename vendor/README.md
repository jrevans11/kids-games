# Saved copies of libraries

These are the exact files the games used to load from the internet (jsdelivr), saved here so the games
work with no connection. Don't edit them. Each folder has its own license file.

| Folder | What | Version | License |
| --- | --- | --- | --- |
| `three-0.170.0/` | Three.js (`build/three.module.js`) plus only the add-ons the games import (`examples/jsm/...`) | 0.170.0 | MIT |
| `rapier3d-compat-0.14.0/` | Rapier physics (`rapier.es.js`, physics engine included in the file) | 0.14.0 | Apache-2.0 |

Fonts (Lilita One, Nunito; SIL Open Font License) are in `/fonts`, with their license files.

To add another Three.js add-on a game needs, copy that file (and any add-on files it imports) from the same
version of the `three` package into the matching `examples/jsm/` path, then run `node tools/make-offline-list.cjs`.
