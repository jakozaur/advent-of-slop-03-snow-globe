# Górka Szczęśliwicka in a snow globe

Day 3 of [Advent of AI Slop](https://advent-of-slop.quesma.com), "Snow globe".

A snow globe holding Warsaw's highest "mountain": the 152 m hill in Ochota that was raised from the rubble of the
ruined city, with its ski slope on top and the skyline behind it. Drag to turn it, scroll to look closer, shake it.

Live: https://jakozaur.github.io/advent-of-slop-03-snow-globe/

## What is real and what is not

- The hill is the national terrain model (2 m grid), 1.7 times taller than life.
- The piste, lift lines, pylons, paths, lamps, woods, buildings and the frozen clay pits are at their OpenStreetMap
  positions.
- The skyline is every mapped building of 30 m or more, 2.4 km or further away, between bearings 22° and 54° from the summit, with its mapped
  height and parts. Bearings are magnified 4.4 times, as through a long lens, depth is flattened onto a shallow arc,
  each tower is drawn 1.4 times larger than its slot, and heights are stretched a further 1.7 times.
- The Palace of Culture and Science is modelled by hand from its proportions, since OpenStreetMap carries it as eight
  plain boxes. From the summit it stands almost exactly behind Varso Tower, so in the globe it is moved 1.5° to the
  right, into the clear, and drawn 1.2 times larger than its neighbours.
- The cut through the hill is an artist's impression. Rubble from wartime Warsaw was brought here in the 1950s, soil
  and municipal waste followed, the park dates from the 1960s. Nobody has mapped the layers.
- The grand reopening on 3 December 2026 is fiction. The real slope closed for the 2025/26 season to have its lifts
  replaced, and no public opening on that day was announced.
- People, lifts and lamps are larger than life, as in a model railway.

## Sources

- Map data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL, fetched through Overpass
  on 3 December 2026. Baked into `public/data/scene.json`.
- Terrain: [GUGiK NMT](https://www.geoportal.gov.pl/pl/dane/numeryczny-model-terenu-nmt/), the Polish digital terrain
  model, through its WCS service. Baked into `public/data/dem.bin`.
- Room light: [Christmas Photo Studio 03](https://polyhaven.com/a/christmas_photo_studio_03), Poly Haven, CC0.
- Wood of the table and the base: [Wood Table 001](https://polyhaven.com/a/wood_table_001), Poly Haven, CC0.
- History and status of the slope:
  [GUGiK on Park Szczęśliwicki](https://www.geoportal.gov.pl/wp-media/2024/07/News-7-Park-Szczesliwicki-pdf.pdf),
  [Polish Geological Institute](https://mapgeochem.pgi.gov.pl/wp-content/uploads/2021/07/dokument.pdf),
  [the operator's modernisation notice](https://sport.um.warszawa.pl/waw/aktywna-warszawa/-/modernizacja-stoku-narciarskiego).
- Rendering: [three.js](https://threejs.org/).

To rebuild the data: `scripts/fetch.sh`, then `python3 scripts/bake.py`.

## How it was made

- Model: Claude Fable 5.2, with GPT-6.2 Astra (Codex, ultra reasoning) consulted once as an advisor on facts, the
  view and the art direction.
- Agent: Claude Code, run inside T3 Code.
- Tokens: not recorded. The agent had no counter to read.
- One prompt from a human, dictated by voice. No hand edits.

## Commands

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm build
```
