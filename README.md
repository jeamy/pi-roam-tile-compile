# Tile Compile

A table for tile_compile: watch a run's phases, log and result, look through its measurements and compare two runs, on a free canvas of connected tiles. Reads from the tile_compile backend, which you run yourself.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the view in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it
doesn't find by itself).
