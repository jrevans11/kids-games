# Jack's players

Put Mixamo characters here as **FBX** files (Mixamo → Download → Format: FBX Binary, Pose: T-pose, *With Skin*).
Animations (Idle, Running, Jump Shot…) can be downloaded *Without Skin* and go in `characters/anims/`.

Then ask Claude to "add the characters from the characters folder". Claude will write `roster.json`, which looks like:

```json
[
  { "name": "Jack", "file": "characters/Jack.fbx", "height": 1.85, "card": "#1f4fd1",
    "anims": { "idle": "characters/anims/Idle.fbx", "run": "characters/anims/Running.fbx" } }
]
```

Until `roster.json` exists the game uses the placeholder players in `assets/`.
Any player without its own idle/run animation borrows X-Bot's.
