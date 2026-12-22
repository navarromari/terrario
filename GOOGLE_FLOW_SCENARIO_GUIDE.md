# Google Flow Scenario Guide

**Terrario** uses a data-driven **2.5D/3D Layered Stage Engine** ([src/terrarium3d.js](file:///Users/mari/Documents/new-project/src/terrarium3d.js)) built specifically to shine with **Google Flow**'s `Image Extract` and `Layer Separation` workflow. You can replace the starter `woodland-pond` prototype layers—or add completely new biomes—without touching application code.

---

## 1. Folder Layout

Each scenario lives in `public/scenarios/<scenario-id>/`:

```text
public/scenarios/woodland-pond/
├── scenario.json              # Depth Z positions, floor slope, obstacles, water & perch zones
├── 00-backdrop-floor.png      # Opaque 16:9 Layer 0 (inpainted walls, ferns, floor, water, cutaway)
├── 02-left-stump.png          # Transparent full-canvas 16:9 PNG (mid-left focal prop)
├── 03-right-rock.png          # Transparent full-canvas 16:9 PNG (mid-right focal prop)
└── 04-foreground-flora.png    # Transparent full-canvas 16:9 PNG (foreground rosettes/plants)
```

> **Rule #1:** Every PNG must share the **exact same 16:9 full-canvas dimensions** (for example `1344×756`, `1920×1080`, or `2560×1440`) so Google Flow's layer coordinates align to `0px` automatically.

---

## 2. Generating a Master Terrarium in Google Flow

Use this prompt template inside Google Flow:

```text
Strict straight-on eye-level 16:9 illustration of a cozy stylized 3D-illustrated
miniature game diorama inside a glass bioactive terrarium (visual vibe of
Isopod: A Webbed Spin-off, Bugsnax, and Animal Crossing — warm hand-painted PBR
look, NOT photorealistic).

Framing: fills 100% of the 16:9 frame edge-to-edge with ZERO outside world,
table, room wall, or distant horizon. Thin pale sea-green open-top glass rim
lines near the top edge against a clean sunlit cream studio backdrop.

Layout:
- Upper backdrop (top 0–48%): sculpted warm brown cork-bark walls, corner ferns,
  trailing creeping-fig vines, one diagonal pale driftwood branch.
- Mid-left focal prop (x 22–46%, y 28–64%): hollow mossy cork stump with a
  bromeliad and small pale woodland mushrooms.
- Mid-right focal prop (x 57–80%, y 40–63%): mossy sandstone rock cave/outcrop.
- Wide open walkable floor (y 54–78%): lush green moss flanking a curved dirt
  and fallen oak-leaf corridor with generous flat room for small insects.
- Front-left shallow water pool (x 0–34%, y 66–85%): clear aqua-teal pool with
  stepping stones, submerged pebbles, floating lily pads, and water cutaway.
- Full bottom edge cutaway (y 77–100%): dark humus soil with white roots under
  front plants, thin charcoal band, and rounded river drainage pebbles.
- Foreground accents: compact Fittonia beside pond right edge & Peperomia in
  front-right corner.

STRICTLY ZERO animals, insects, bugs, snails, frogs, or fish anywhere.
```

---

## 3. Extracting Layers with Google Flow

Once happy with your master image:

1. Open **Image Extract / Layer Separation** (or **Select -> Extract** + **Remove** inside Google Flow's Image Editor).
2. Remove the mid-ground & foreground props from the canvas and let Flow **inpaint** what sits behind them -> export as **`00-backdrop-floor.png`** (opaque PNG).
3. Extract each isolated focal element onto its own **full-canvas transparent PNG** (1K or 2K resolution):
   - **`02-left-stump.png`** (stump + bromeliad + mushrooms)
   - **`03-right-rock.png`** (mossy rock outcrop)
   - **`04-foreground-flora.png`** (front Fittonia & Peperomia rosettes — leave out their cutaway roots, which stay in `00-backdrop-floor.png`)
4. Inspect edges for white/dark fringes, keep **alpha-transparent backgrounds**, and export.
5. Overwrite the PNGs in `public/scenarios/woodland-pond/` and run `npm run build` (or drop them into a new folder under `public/scenarios/<biome>/`).

---

## 4. `scenario.json` Schema Reference

| Key | Purpose |
| --- | --- |
| `aspect` | Canvas width/height (`1.777778` for `16:9`). |
| `camera` | `{ fov, y, baseZ, minDistance, maxDistance }` matching the straight-on aquarium framing. |
| `floor` | Invisible sloped `THREE.ShadowMaterial` ground plane (`frontZ`, `backZ`, `frontY`, `backY`, `halfWidth`, `walkMinX/MaxX/MinZ/MaxZ`, `shadowOpacity`, `shadowColor`). |
| `lighting` | Color-matched hemisphere, shadow-casting directional sun, rim light, and exposure so 3D bugs blend naturally into the painted illustration. |
| `layers[]` | Full-canvas PNG planes placed at true `z` depth (`opaque`, `alphaTest`, `renderOrder`, optional `sway`, `swayAmp`, `swaySpeed`). Bugs walk *in front of* layers behind them and *behind* layers ahead of them. |
| `water` | `{ cx, cz, rx, rz, shimmerOpacity }` for the subtle GLSL ripple/caustic shimmer overlay strictly masked over the painted pool. |
| `obstacles[]` | Elliptical walkable-floor exclusions (`cx`, `cz`, `rx`, `rz`) keeping ground bugs out of water and solid prop bases. |
| `perchZones[]` | Invisible 3D bounding boxes (`min`, `max`) aligned to painted props so flying butterflies perch on them and dragged bugs slide smoothly off them. |
| `air` | Flight bounds (`minX`, `maxX`, `minZ`, `maxZ`, `maxY`, `waypointMinY`, `waypointMaxY`). |

> **Tip:** To preview a different scenario during development, pass `scenarioUrl: '/scenarios/<biome>/scenario.json'` when instantiating `TerrariumScene` in [src/main.js](file:///Users/mari/Documents/new-project/src/main.js).
