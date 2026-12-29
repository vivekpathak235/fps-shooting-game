# Ridge Outpost — FPS prototype (Phase 1)

A browser first-person shooter prototype: one player, one pistol, one outdoor map.

## Run
```
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
```

## Controls
- Desktop: WASD move, mouse look (pointer lock), left click fire, R reload, Space jump, Esc release cursor.
- Phone: left stick moves, drag the screen to look, FIRE / RELOAD / JUMP buttons.

## Assets
All art assets are CC0 (public domain), from Poly Haven (https://polyhaven.com):
- Textures: aerial_grass_rock, brown_mud_leaves_01, rock_face_03, wood_planks, concrete_wall_008, metal_plate
- HDRI: kloofendal_48d_partly_cloudy_puresky
Terrain, buildings, trees, rocks, the pistol and all audio are generated procedurally in code.

## Phase 1 scope
Player movement, collision, pistol with recoil/reload/ammo, one explorable map, crosshair + ammo HUD.
No enemies, no other weapons, no missions.
