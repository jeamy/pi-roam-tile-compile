# Tile Compile

A table for [tile_compile](https://github.com/jeamy/tile_compile), the astronomical image stacker: choose and scan lights,
edit the config with help and suggestions, watch a run's phases and log, look through its evaluation, and compare two
runs, on a free canvas of connected tiles. A plugin for Pi Roam, in English and German.

It needs a running **tile_compile backend** (`tile_compile_web_backend`), which you start yourself as you always do. The
plugin never starts or stops one, and works beside tile_compile's own web page on the same backend.

**It starts, stops, resumes and deletes no run.** Two things leave the table, each on a press alone: a scan of the lights,
and the config draft when it is saved. Starting runs, the live editor and the tools are planned.

## Install

In Pi Roam on the Plugins page › **Add plugin**, or in a terminal:

```sh
pi-roam plugin install git:github.com/jeamy/pi-roam-tile-compile
```

A plugin's server part runs with access to all data of your Pi: only install what you trust.

Then make a table with **+ New** › Tile Compile. It asks the backend at `http://127.0.0.1:8080` on the machine Pi runs on.

## The tiles

- **Lights**: the lights' folder, the object, the colour mode, the output folder and the run's name, and for monochrome
  lights a folder or pattern per filter. A scan tells how many frames there are and what their headers say.
- **Calibration**: Bias, Dark and Flat, each from a folder or a master. The dark is compared with the lights by what file
  headers and the dark's name say, with where each figure is from. What neither tells is named, not assumed.
- **Parameters**: every parameter the backend's schema has, with its limits, its help and suggested values: the default,
  the shown run's value, and values for a situation such as few frames. Large, they stand in groups with a search over
  names, paths and help texts. Presets load as changes.
- **Runs**: the runs the backend lists. A press shows one on the table; ticks choose two to compare. Unless you chose
  one, the table shows the run in progress, else the newest.
- **Run monitor**: every phase with its duration, the progress of a run that goes on, and its result picture. A phase
  the plugin doesn't know is shown too, where the run had it.
- **Log**: the shown run's errors and warnings, counted and grouped by kind, and its course: each phase once with start,
  end, duration and outcome, with the stops and resumes asked of the backend. Large it has a search, and each event as
  it was written. A new error marks the tile until the log is opened.
- **Statistics**: the run's key figures and how many checks ask for a look. Large, the evaluation in three parts and two
  runs side by side with the differences of their configs.

What a run has not measured is said in words, never shown as 0.

## The evaluation of a run

It is there by itself once a run ended, made from the files the run left. Nothing is written into the run's folder, and
nothing opens unasked: the statistics tile says "Evaluation available". While a run goes on, the values there already
show; a run that broke off or failed shows what it left and is never called evaluated.

- **Summary**: the result picture, the key figures beside those of a comparison run, the checks, and the candidates the
  result was chosen from. The comparison run is the last one ticked in the Runs tile, else the last completed run before
  this one with the same input folder. The page says which rule applied, or that there is none.
- **Frame metrics**: FWHM, background, stars detected, correlation and frame weight of every frame, under one pointer:
  mouse, finger, arrow keys (with Shift ten frames, Page Up and Down 25, Home and End) or the frame's number. Frames
  left out are marked, with the reason. Frames count from 1.
- **Pipeline phases**: each phase with its duration and what it logged as it ended, and the frames left out by reason.

A frame counts as used when the run's sampling plan (`registration_sampling.json`) calls it valid. The registration may
reject a frame that is used all the same: the runner predicts its position and leaves it out only when its stars are off
that position by more than `registration.model_prediction_max_residual_px`, or can't be measured. So that is the reason
shown; that the registration had rejected the frame before stands beside it.

The frame weight is `g_eff` from `source_quality_plan.json`: the factor a frame goes into the picture with. A run
without that file has no frame weights. `global_weight` in `global_metrics.json` isn't shown in its place: the runner
only chooses its reference frames by it.

The checks are fixed rules. Each shows its value, its limit, where the limit is from, and the file. They name no causes.

| Check | Limit | From |
| --- | --- | --- |
| Frames left out | at most 10 % | plugin |
| FWHM measurement: shown when the median of the used frames is at the ceiling | below 13.5 px | plugin |
| Stars in the PCC fit (`stars_matched`) | at least the default of `pcc.min_stars` | the backend's defaults |
| PCC residual, after the sigma clip | at most the default of `pcc.max_residual_rms` | the backend's defaults |
| Choice of the candidate | follows the runner's threshold `fwhm_ratio_max` for Multiband over Raw; Uniform always asks for a look | the run's config |
| Share of the frame weight held by used frames whose FWHM is above 1.5 times the median of the run's used frames | at most 1 % | plugin |
| Phases with an error or broken off; the phase a proven stop broke off is named and doesn't count | none | plugin |

The FWHM of a frame has a ceiling: the runner measures each star in a cut-out of 21 x 21 px by its second moments, and
one without a star's profile gives 14.26 px. From 95 % of that on (13.5 px) a value is marked as at the ceiling and is
no star width. Values below it are wider than the stars too: the FWHM of frames compares within one run only. Where the
median of the used frames is at the ceiling, blurred frames can't be told, and that check doesn't apply. Where 1.5
times the median lies above 13.5 px, 13.5 px is the limit for blurred frames instead, as a value beyond it is no width.

The defaults are read from the backend as it has them. What the run's own config sets stands beside them. If they can't
be read, the value shows without a limit.

If the backend once made an HTML report of the run, a button opens it, on a page of its own without access to your Pi
and without its scripts, so it stays in the language it was made in. The plugin doesn't have one made: that writes into
the run's folder.

## Why a run ended

A run without a result says on the run monitor, on the log and in the list of runs (there in full on hover or focus) how
it ended (stopped, failed, process ended without an end in the log, no process found, unknown), when, in which phase and
how far, why, and where that is from. The sources count in this order:

1. the run's log: `run_end` or `resume_end` without success, a phase that ended with an error, an `error` event. An
   error the run went on after doesn't count;
2. the backend's job (`GET /api/jobs/<id>`): that it was cancelled, and its exit code. It counts only when it names the
   run's id and folder, and not when the log went on after it: a run resumed on the command line has no job;
3. a stop asked of the backend (`GET /api/app/ui-events`), unless the run went on after it or had ended before;
4. that the run's status is cancelled, while the job can't be read.

A job's error is the first 256 characters of its stderr, often harmless lines, so it is shown as stderr and never as the
reason. A run the backend finds no process of may run where it doesn't look, for example in another container: the table
says only that no process was found, and shows the run in progress while its log grows. Exit codes are numbers, with the
signal's name for 137, 139 and 143. The backend doesn't note who asked for a stop, and forgets its jobs when it
restarts: the exit code is gone then, a stop is still known. If no source tells a reason, the table says so and names
what it looked at.

The end of a job's stderr is shown shortened, as plain text, to everyone who may see the table. Of a long one the
backend keeps only the first 128 KiB; the table says when the end is missing.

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

## The config draft

The tiles Calibration and Parameters edit one draft, kept with the table: everyone at it sees the same, and changes made
at the same time are merged value by value. A suggestion becomes a change only when it is pressed, and each change can be
taken back. Where two chosen situations contradict each other, both values are shown and nobody's is taken.

The suggestion **default** writes the default value into the file explicitly, also where the file didn't have the parameter.
To leave the file as it is, take the change back instead.

**Check and save** has the backend check the draft and shows each change with the value before and after. Saved, it is the
backend's config: **for the next run, also one started from tile_compile's own page**. A run in progress has its own copy
and doesn't change. Only the changed values are written; comments, order and all other lines stay.

If someone else saved meanwhile, here or in tile_compile's own page, nothing is written over. The table shows their changes
beside yours, and you say per value which one counts. It looks every 20 seconds, so this mostly shows before you save.

tile_compile's own page saves without looking: it may write over what was saved here. The backend's list of versions has no
texts, so older versions aren't offered.

The help texts are read from the backend when they are needed. Without them the descriptions of its schema are shown.

## Who may do what

| Role on the table | May |
| --- | --- |
| Viewer | see runs, their evaluation, pictures, and logs with raw events and the end of a failed run's stderr |
| Editor | also arrange tiles, choose runs, and edit the lights' form and the draft |
| Admin of the Pi | also browse the backend's folders, scan, check and save the config |
| Owner of the Pi, as Admin of the table | also set the backend's address |

Browsing, scanning and saving reach the whole machine and every table, so they follow the role at the Pi itself. Being Admin
of a session or a project isn't enough: anyone who may make a session is an Admin there.

Folders are chosen from those the backend may read. To allow another one, choose it once in a folder dialog of
tile_compile's own page.

Whoever may see the table sees every run its backend lists, with the runs' folders, and the paths in its config. An Editor of any place may make a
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

A scan shows as the last scan in tile_compile's own page too. That page also offers a pattern, a maximum of frames and a
sorting for a single folder: the backend uses them neither for a scan nor for a run, so they are missing here.

## For agents

An agent makes a table with `jeamy__tile_compile__table__make`. Tools to read runs and to suggest values are planned.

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

The values of the eight situations (`config/situations.ts`) are from tile_compile and released by its author under the MIT
license for this plugin. Nothing else of tile_compile is in this repository.
