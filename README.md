# Tile Compile

A table for [tile_compile](https://github.com/jeamy/tile_compile), the astronomical image stacker: watch a run's phases,
log and result, look through its measurements and compare two runs, on a free canvas of connected tiles. A plugin for Pi
Roam, in English and German.

It needs a running **tile_compile backend** (`tile_compile_web_backend`), which you start yourself as you always do. The
plugin never starts or stops one, and works beside tile_compile's own web page on the same backend.

**This version only reads.** It starts, stops, resumes, saves and deletes nothing. Scanning lights, calibration,
parameters, starting runs, the live editor and the tools are planned.

## Install

In Pi Roam on the Plugins page › **Add plugin**, or in a terminal:

```sh
pi-roam plugin install git:github.com/jeamy/pi-roam-tile-compile
```

A plugin's server part runs with access to all data of your Pi: only install what you trust.

Then make a table with **+ New** › Tile Compile. It asks the backend at `http://127.0.0.1:8080` on the machine Pi runs on.

## The tiles

- **Runs**: the runs the backend lists. A press shows one on the table; ticks choose two to compare. Unless you chose
  one, the table shows the run in progress, else the newest.
- **Run monitor**: every phase with its duration, the progress of a run that goes on, its log and its result picture. A
  phase the plugin doesn't know is shown too, where the run had it.
- **Statistics**: FWHM, weight and correlation over the frames, the choice between Raw, Uniform and Multiband with its
  reason, how long each phase took, and two runs side by side with the differences of their configs.

What a run has not measured is said in words, never shown as 0.

## The canvas

- Drag the background to move the view; the mouse wheel moves it too, with Ctrl or Cmd it zooms. **Show all** fits
  everything in.
- Drag a tile by its head; fold it with the arrow; open it large with the corner button or a double press on its head.
- The wires show what flows between tiles. A press on one tells what went over it last. A dashed one has nothing new. A
  wire never starts or saves anything.
- By keys: Tab to the canvas, then arrow keys, `+`, `-` and `0`; Tab to a tile's name, then arrow keys (with Shift
  further), Enter opens it.

Where tiles are and which runs are chosen belong to the table: everyone who has it open sees the same, also after a
reload. On a phone the tiles stand one below the other.

## Who may do what

| Role on the table | May |
| --- | --- |
| Viewer | see runs, measurements and pictures |
| Editor | also arrange tiles and choose runs |
| Owner of the Pi, as Admin of the table | also set the backend's address |

Whoever may see the table sees every run its backend lists, with the runs' folders. An Editor of any place may make a
table, and a new one asks the default backend. So **everyone who may make a table sees all runs of the default backend,
with their folders**: install the plugin only where that is fine.

## The backend's address

An owner of the Pi sets it in the table's **Settings**: Pi's server calls it from its own machine, so being Admin of a table,
a session or a project is not enough. Your browser never calls it, so the table works from a phone
and over HTTPS too. **Use the default** goes back to the default address.

The default is `http://127.0.0.1:8080`, or what `TILE_COMPILE_ADDRESS` in the environment of Pi's process says. It counts
for every table without an address of its own, those made before too. If the variable holds no usable address, the tables
say so and ask no backend.

If the backend doesn't answer, the table says so, keeps showing what it knew with its time, and tries again by itself.

The plugin reads the status of a run over the run's WebSocket and not from `GET /api/runs/<id>/status`: for a finished run
the backend writes a file into the run's folder when it answers that call.

The backend remembers which folder belongs to a run's id for as long as it runs. With two folders of the same id it may
refuse the second one with 409, also in tile_compile's own web page.

## For agents

An agent makes a table with `jeamy__tile_compile__table__make`. Tools to read runs are planned.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test
npm run test:page
```

Run them with Node 26.15 or newer. The tests bring a made-up backend and need no tile_compile. `npm run test:page` needs
Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself).

## License

[MIT](LICENSE)
