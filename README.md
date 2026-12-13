# Terrario

A shareable zero-account 3D glass terrarium showcase where keepers collect and display verified adult invertebrates with accurate natural history Field Cards.

## Features
- **Zero-account shareable tanks (`/t/<slug>`):** Create a terrarium and share its public read-only URL while keeping an owner edit token in `localStorage`.
- **Verified Taxonomy & Field Cards:** Live taxon search powered by the **iNaturalist API v1** (strictly filtered to Creative Commons photos with photographer attribution) and cross-verified against **Catalogue of Life / GBIF**.
- **Anatomically Accurate 2-Bone IK Locomotion:** Procedural arthropod rigs (`src/arthropodRig.js`) with exact leg counts, segment chains, biological gaits (metachronal wave & alternating tripod), and Field Card-matched coloration.
- **Rimless Bioactive Glass Tank (`src/terrarium3d.js`):** Interactive 3D terrarium diorama with layered substrate cutaway, central shallow pond/waterfall, woodland hardscape, and terrestrial walk-zone constraints.

## Running Locally

```bash
npm install
npm run build
npm start
```

Then open `http://localhost:3000/t/maris-moss-tank`.

## Credits & Sources
See [CREDITS.md](CREDITS.md) for full attribution of open-source libraries, game-dev techniques, and scientific/biodiversity authorities.
