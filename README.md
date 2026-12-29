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

## Scope
Player movement, collision, pistol with recoil/reload and unlimited reserve ammo, one explorable map,
crosshair + ammo HUD, and enemies that arrive one at a time and speed up as you kill them.
No other weapons, no missions, no enemy return fire.
