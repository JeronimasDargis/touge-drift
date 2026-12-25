# Touge Drift

A downhill drift game for the browser: two 1980s-style cars, a rival to chase, patrol cars to lose, Japanese mountain roads at night and a harbour city to roam, drawn like a cel-shaded cartoon. Built with Three.js and TypeScript, with its own small car model.

## Run it

You need Node 20.19 or newer.

```sh
npm install
npm run dev
```

Open the address it prints, normally http://localhost:5173. In Conductor, use the **play** action instead: it installs what is missing, starts the game and opens your browser.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the game with live reload |
| `npm run build` | Checks types and builds to `dist` |
| `npm run preview` | Serves the build |
| `npm test` | Runs the car, map, city, guardrail, score, rival, police and damage tests |

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Accelerate | W or ↑ | Right trigger |
| Brake, then reverse | S or ↓ | Left trigger |
| Steer | A and D, or ← and → | Left stick |
| Handbrake | Space | A or right bumper |
| Back on the road | R | Y |
| Restart from the top | Hold R | Hold Y |
| Pause | P or Esc | Start |
| Main menu, when paused or finished | C | Back |
| Move through menus | Steering and pedal keys | D-pad or left stick |
| Pick, or start from the main menu | Enter or Space | A |
| Tuning panel | T | |
| Sound on or off | M | |

## The maps

Choose a map and a car in the main menu, then press Enter. The game remembers both, and keeps a best score for each map. All the places are invented.

- **Hoshigure Pass:** 2.0 km. Fast sweepers, stacked hairpins, then esses to the valley floor.
- **Kurosugi Drop:** 1.4 km. A narrower, steeper road through a cedar forest: nine hairpins in two tight stacks, with a row of shrine gates between them.
- **Mizuhane Shore:** 2.2 km. A wide, fast road round a lake, made for long slides at speed, with a curving tunnel, an arch bridge and one slow bend.
- **Akarigaura:** 6.7 km of streets, free roam. See below.

Each pass is one data file in `src/maps`: its road as a list of straights and bends, plus its colours, trees and roadside objects. A map can also carry its own driving habits for the rival, where the usual ones would not slide. It can also set how hard its patrol cars corner, so a road full of hairpins is not theirs by default. To add one, copy a file, change it and list it in `src/maps/index.ts`. The tests then check that it never crosses itself, that its rails have no gaps, and that both cars can drive it from top to bottom.

### The city

Akarigaura is a small harbour city with no finish line. A fast ring road goes round it and a flyover crosses it. Inside are two wide avenues that meet at a roundabout with a great paper lantern, tight blocks to the south-west, winding streets to the east, a hill to the north, a car park and the docks. The last two are open ground for long slides.

The map at the top right turns with the car, so up is always where you are pointing, and it names the street you are on. Tapping R puts you back on the nearest street. As a run has no end here, the menu keeps your best single drift instead of a best score, and it counts even if you wreck the car later.

Four patrol cars work the streets, two parked and two on their rounds. Slide in view of one and the chase is on, with more of them joining the longer it lasts. They plan their way through the streets, cut you off through side roads and follow your own line once they are close. They only know where you are while one of them can see you: get round a few corners and they search where you seemed to be heading, so keep moving and stay out of sight until the meter fills. A chase carries on if you tap R. On the map the patrol cars are pale blue, and flash when they are after you.

The rival, in amber on the map, cruises near you. Come up behind and it leads, sliding the corners; go past and it follows your line and slides with you. It backs off during a chase. If you leave it well behind it turns up again in a street further on, and if it wrecks it is back a little later with a repaired car.

The city is also one data file, `src/maps/akarigaura.ts`: streets as lists of corners with a width, open yards with solid blocks in them, and the hill. Streets join wherever they meet or cross. The walls, kerbs, railings, pavements and road markings are all worked out from that one shape, so what you see is what you hit.

## The two cars

The rival takes whichever you leave.

- **Coupe:** 1,000 kg and 300 Nm. Steady, strong, and holds an angle on power.
- **Wren:** 830 kg and 205 Nm. A light hatch that swings round more easily and needs its speed kept up.

## How to drift

1. Brake in a straight line. Hairpins want about 50 to 60 km/h.
2. Turn in and tap the handbrake. A short tap gives a small angle, half a second gives a big one.
3. Get back on the throttle. Steering into the bend opens the angle, centring the wheel lets it close, and steering the other way catches it.
4. To link bends, steer across early and let the car swing.

You can also start a slide by lifting off in a fast bend, by flicking the car the other way first, or with full throttle in a slow bend. Hold the handbrake too long and you will spin.

Points come from angle and speed. Each swing into the opposite direction raises the multiplier. A spin or a hard hit on the rail loses the drift under way.

## The rival

The rival drives the same physics as you, with the same grip. It tries to stay close enough to drift alongside: it eases off on the straights when it is ahead and gets some extra engine power when it is well behind. If it is wedged and out of sight for several seconds, it is put back on the road where it stopped. You can lean on it, and it can lean on you.

## The police

Three patrol cars wait in lay-bys beside the bends, in different places each run. The display warns you as you come up to one. Go past without sliding and it stays put. Drift within 30 m of it and the chase is on.

- The **bust meter** fills in 4 seconds while a patrol car is within 15 m, and takes 12 seconds to empty. When it is full, you are busted: R starts again, C changes car.
- To **get away**, stay more than 50 m clear for 6 seconds, or reach the finish.
- They sprint at first, then settle to a pace you can beat by driving cleanly. Mistakes let them back in.

A busted run does not count towards your best score.

## Damage

Every knock counts, and harder ones count for much more. The body dents where it was hit. Bumpers, bonnet, doors and wings hang loose, then come off, and a smashed headlight goes dark. Leaning on the rail wears the car down too: riding it round one hairpin costs about a quarter of the car.

The car at the bottom left shows its condition and where it is hurt. Damage at the front costs engine power, a bent corner makes the car pull to that side and grip less, and the engine starts to smoke at about half. At 0% it dies, the car rolls to a stop and the run is over.

- **Tapping R** puts you back on the road as you are. It mends nothing.
- **Holding R**, or starting again after a wreck, gives you a repaired car.
- The rival and the patrol cars take damage the same way, though they shrug off more of their own mistakes. Hit a patrol car hard enough and it is out of the chase.
- Other cars alone cannot wreck you. They can batter you down to 15%, and a rail does the rest.

A wrecked run does not count towards your best score. To play without damage, set **Overall damage** to 0 in the tuning panel.

## Tuning

Every handling and camera value is in [`src/sim/tuning.ts`](src/sim/tuning.ts), with its default, range and label. Press T in the game to change them live. Changes are kept in your browser; **Copy values** gives you the ones that differ, to paste back into the file, and **Back to defaults** clears them. Handling is kept separately for each car, and the Contact, Damage, Rival, Police and Camera values are shared. The Wren's own handling defaults are in `src/cars/wren.ts`.

Good ones to start with:

- **Rear grip** against **Front grip**: closer together makes the back looser.
- **Handbrake torque**: how fast the back steps out.
- **Peak torque**: how easily power holds a slide.
- **Countersteer help** and **Slide steadiness**: how much the game helps. At zero, with **Spin help** also at zero, you are on your own.
- **Cornering pace**, under Police: how hard a chase is once the opening sprint is over. **Far enough to lose them** and **Time close to be busted** matter nearly as much.
- **Overall damage**, under Damage: how fragile everybody is. **Speed into a rail that wrecks outright** sets how much a hard hit costs, and **Wear from scraping** what leaning on the rail costs.

## How the car works

The car is a rear-wheel-drive model with one tyre per axle, stepped 120 times a second whatever the frame rate. Each axle has a slip angle and a grip curve that peaks and then falls away. At the rear, wheelspin and sideways slip share one grip limit, so power or a locked wheel uses up the grip holding the back in line. Weight moves forward under braking and back under power.

The rival and the patrol cars run the same model through a scripted driver that only has the wheel, pedals and handbrake. Cars touch as a row of circles, pushed apart softly with a limit on how far a nudge can turn them.

Damage is kept by the simulation as overall wear, eight body areas and a list of dents, so it is the same at any frame rate. The drawing bends the body from that list: every point moves by a fixed rule, so panels crease without gaps and the ink lines follow. Lost panels are the car's own pieces on loan and fragments come from a fixed pool, so restarting never adds anything.

## Where things live

| Path | Contents |
| --- | --- |
| `src/maps` | One data file per map |
| `src/sim` | Car, tyres, track, city streets, guardrails, contact, damage, rival, police, score and run. No drawing, so it runs in tests |
| `src/cars` | One data file per car: gearing, size, tuning changes and body shape |
| `src/render` | One `World` per map (freed when you leave it), road, mountain, sky, car models with their bodywork and lights, debris, camera, effects and the ink pass |
| `src/render/city` | The city's streets, buildings, signs, lights and docks |
| `src/ui`, `src/audio.ts`, `src/input.ts` | HUD, main menu, street map, tuning panel, sound and controls |

- **Several cars:** each `Car` keeps its own state and takes a plain `{ steer, throttle, brake, handbrake }` input. Nothing is shared between them.
- **Another car:** write a `CarSpec` next to `src/cars/coupe.ts` and add it to the list in `src/cars/index.ts`. Its `pilot` values teach the scripted driver how to handle it, and its `door` says where the bodywork is cut.
- **The road:** `track.at(s)` gives position, direction, curvature, gradient and width at any distance along the pass, `track.locate(x, z)` goes the other way, `track.corners` lists the bends and `track.layBys` lists the places a patrol car can park.

Adding `?demo` to the address lets a scripted driver take the wheel, and `?map=kurosugi&car=wren` (or `?map=akarigaura`) picks a map and a car. `?debug` puts the running game on `window.touge` for scripted checks.

## Assets

There are no third-party assets. The cars, scenery, textures and sounds are all made in code. The only library shipped with the game is [Three.js](https://github.com/mrdoob/three.js), under the MIT licence.
