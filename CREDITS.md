# Credits & Attribution Ledger

This project tracks all open-source libraries, game-dev techniques, 3D model generators, and scientific/biodiversity data authorities used to build **Terrario**.

---

## 1. Open-Source Libraries & Game-Dev Techniques

- **Three.js** — Ricardo Cabello (`mrdoob`) and the Three.js contributors (MIT License)
  - Used for WebGL rendering, `PMREMGenerator` sunlit sky/foliage environment map, `OrbitControls`, `PCFSoftShadowMap`, `EffectComposer`, `RenderPass`, `BokehPass` (macro depth-of-field), and `OutputPass`.
  - Source: <https://threejs.org/> / <https://github.com/mrdoob/three.js>
- **Procedural Arthropod Locomotion & IK References**
  - **David Rosen** (Wolfire Games, GDC 2014 *Procedural Animation Bootcamp*) — ground-locked footholds, slope alignment, and gait-driven procedural body motion.
  - **Little Polygon** (*Procedural Animation: Locomotion* & Analytic Two-Bone IK) — closed-form Law-of-Cosines 2-bone IK leg solver with pole-vector knee constraints.
  - **argonaut** (`argonautcode/animal-proc-anim`) — distance- and angle-constrained follow-the-leader spine chain technique used for the Pill Woodlouse's 7 articulated pereonites and 5 pleonites.
  - **Sbug Games** (*Webbed*, *Isopod*) — visual diorama direction and expressive multi-legged procedural locomotion inspiration.
- **Vite** — Evan You and Vite contributors (MIT License)
  - Lean frontend bundler and dev server.
  - Source: <https://vite.dev/>
- **Google Flow–Ready 2.5D/3D Layered Stage Engine**
  - Replaced the earlier procedural diorama with a data-driven layered stage engine ([src/terrarium3d.js](file:///Users/mari/Documents/new-project/src/terrarium3d.js)) designed for **Google Flow** `Image Extract` / `Layer Separation` full-canvas `16:9` PNG exports (see [GOOGLE_FLOW_SCENARIO_GUIDE.md](file:///Users/mari/Documents/new-project/GOOGLE_FLOW_SCENARIO_GUIDE.md)).
  - **Prototype layer set (`public/scenarios/woodland-pond/`):** Generated via **Nano Banana** (`image-generator`) with `00-backdrop-floor.png` inpainted Layer 0 and clean full-canvas alpha cutouts (`02-left-stump.png`, `03-right-rock.png`, `04-foreground-flora.png`) paired with an invisible sloped `THREE.ShadowMaterial` floor for real-time bug shadows, custom GLSL water shimmer overlay, foreground plant wind sway, and 2.5D parallax on focus/zoom.
  - **Earlier Prototype References (Replaced):** Tripo Studio static `.glb` props (`public/props/*.glb`), **SerpaDesign** bioactive vivarium layout concepts, and botanical composition references (*Ficus pumila*, *Fittonia*, *Peperomia*, *Neoregelia* bromeliad, ferns, moss drifts).
- **Classic *Animal Crossing*-Inspired Cozy UI:** Warm parchment-cream stationery, leaf-green encyclopedia headers, thick chestnut-wood double borders, honey-gold tactile buttons, and museum-plaque Field Cards in `src/style.css` & `index.html`, inspired by **Nintendo's** *Animal Crossing* (GameCube / *Wild World* / *New Leaf*) paired with **Google Fonts** (`Fredoka` & `Nunito`, SIL Open Font License).

---

## 2. 3D Specimen Models & Tripo Studio MCP

The current starter specimens (*Armadillidium vulgare* and *Coccinella septempunctata*) use the procedural articulated 2-Bone IK rig engine in `src/arthropodRig.js` for anatomically exact leg counts (14 / 6), segmented body curvature, and ground-locked biological gaits. **Tripo Studio MCP** (`VAST / Tripo3D`, <https://studio.tripo3d.ai/>) remains connected for generating sculpted environmental props and future specimen shells.

---

## 3. Scientific & Biodiversity Sources

- **Catalogue of Life (COL XR) / ChecklistBank & GBIF Species API**
  - Primary taxonomic backbone used via `https://api.gbif.org/v1/species/match` for authoritative accepted scientific names, authorship, taxonomic lineage, and usage keys.
  - Sources: <https://www.catalogueoflife.org/>, <https://www.gbif.org/>
- **iNaturalist API v1** — California Academy of Sciences & National Geographic Society
  - Used for interactive species search (`https://api.inaturalist.org/v1/taxa`), representative Creative Commons photographs, and community summaries.
  - **License & Attribution Policy:** Only photographs carrying an explicit Creative Commons `license_code` (`cc0`, `cc-by`, `cc-by-sa`, `cc-by-nc`, `cc-by-nd`, `cc-by-nc-sa`, `cc-by-nc-nd`) are displayed; `"All Rights Reserved"` (`license_code: null`) photos are filtered out, and photographer attribution + license code are always rendered on the Field Card.
  - Community text summaries (`wikipedia_summary`) originate from **Wikipedia** and are explicitly labeled as community summaries separately from taxonomic checklists.
  - Source: <https://www.inaturalist.org/>
- **Specialist Taxonomic & Entomological References (Starter Catalog)**
  - **World Spider Catalog** — Natural History Museum of Bern (<https://wsc.nmbe.ch/>) — cited for *Phidippus audax*.
  - **Schmalfuss, H. (2003), *World Catalog of Terrestrial Isopods (Isopoda: Oniscidea)*** via ITIS (<https://www.itis.gov/>) — cited for *Armadillidium vulgare*.
  - **BugGuide** — Iowa State University Department of Entomology (<https://bugguide.net/>) — cited for North American insect and spider natural history.
  - **Anatomical Morphology References:**
    - **Animal Diversity Web (ADW)**, University of Michigan Museum of Zoology (<https://animaldiversity.org/>) — *Armadillidium vulgare* tagmatization (7 pereonites, 14 pereopods, pleonites, uropods, vestigial antennules) and *Coccinella septempunctata* spot pattern.
    - **British Myriapod and Isopod Group (BMIG)** (<https://www.bmig.org.uk/>) & **UF/IFAS Featured Creatures** (<https://entnemdept.ufl.edu/creatures/>) — Armadillidiidae flush square uropod & pereonite morphology.
    - **UK Beetles** (<https://www.coleoptera.org.uk/>) & **Washington State University Extension** (<https://extension.wsu.edu/>) — *Coccinella septempunctata* `1–4–2` spot arrangement, pronotum corner patches, and black thoracic leg coloration.
