# Hostile fire, state as of 2026-12-31 ~23:45 IST

Live right now: index-DoicNWPT.js (hold beat + HUD polish). The fire changes below
are LOCAL ONLY, not committed, not deployed.

## Measured before the change (old code)
- detectRange 30 m, standoff 10-14 m: enemies walk into your face, then shoot.
- No line-of-sight check anywhere.
- hitChance = max(0.08, 0.3 - (dist-8)*0.006) * (moving ? 0.55 : 1); damage 4/round;
  2-round bursts about every 3 s per enemy.
- Six hostiles at close range killed a standing player in about 8 s.

## Changed locally (src/enemies.js, src/main.js)
- detectRange 45 m, standoff 16-22 m.
- hitChance = min(0.32, max(0.05, 0.32 - dist*0.006)) * (moving ? 0.55 : 1).
- enemies.hasLineOfSight(player), cached 220 ms per enemy; engaged requires it.
- main.js wires enemies.losCheck: 6-sample terrain height test (threshold +0.25 m),
  then a raycast against world targets with the terrain mesh (targets[0]) removed.

## Measured after (local build)
- 170 m, 15 s standing: 0 damage, 0 enemies. Approach is free.
- 80 / 60 / 50 / 42 m, 8 s each: 0 damage.
- 35 m: six defenders spawn, 0 damage in 8 s.
- 25 m, 8 s: 100 damage, dead. Close-range lethality is still the open problem.

## Open questions for the next run
1. losCheck returns "blocked" for some enemies that look clear at 30 m. Either the
   checkpoint structures really are between them (likely: they spawn on a ring around
   the site) or the prop raycast is over-strict. Test by placing the player on open
   ground far from any prop and checking all six enemies report clear.
2. Standing behind the checkpoint for 10 s still cost 100 HP. Enemies may simply walk
   around the structure (they path straight at the player when not engaged). Decide
   whether that is flanking (fine, but should be visible) or shots through geometry
   (bug), by logging who fired and from where.
3. Damage rate at 25 m is ~4x what the burst cadence model predicts. Instrument
   enemyFire calls per second per enemy before tuning damage down.
