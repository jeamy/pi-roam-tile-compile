# Tile Compile

A table for [tile_compile](https://github.com/jeamy/tile_compile), the astronomical image stacker: choose and scan lights,
edit the config with help and suggestions, start, resume and stop runs, follow their phases and log, look through their
evaluation, compare two of them, and edit a result, on a free canvas of connected tiles. A plugin for Pi Roam, in English and
German.

It also runs tile_compile's tools (plate solving with ASTAP, colour calibration with catalog stars, a raw stack) and asks the
backend's AI. The AI only answers and proposes: proposed values reach the draft or the config on a press alone, and a
card that starts, resumes or stops a run opens the table's own look for it, where a person confirms it. A card that exports a
picture opens the live editor's own export, which asks before it writes.

It needs a running **tile_compile backend** (`tile_compile_web_backend`), which you start yourself as you always do. The
plugin never starts or stops one, and works beside tile_compile's old interface (v3) on the same backend.

**It starts, resumes, stops and deletes runs, each only when a person confirms it.** Also on a press alone: a scan of the
lights, the save of the config draft, an HTML report, a folder allowed to the backend, a preview, which writes nothing, the
live editor's steps, exports and presets, what the tools do, once it was confirmed, and what an Admin asks or sets in the AI's
tile. Nothing is sent by opening a table, a reload, a wire or a repeated try, and no agent can do any of it.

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
- **Run monitor**: every phase with its duration, the progress of a run that goes on, and its result picture. A new run is
  begun here, and a finished one resumed from a phase. A phase the plugin doesn't know is shown too, where the run had it.
- **Log**: the shown run's errors and warnings, counted and grouped by kind, and its course: each phase once with start,
  end, duration and outcome, with the stops and resumes asked of the backend. Large it has a search, and each event as
  it was written. A new error marks the tile until the log is opened.
- **Statistics**: the run's key figures and how many checks ask for a look. Large, the evaluation in three parts and two
  runs side by side with the differences of their configs, and on a press both result pictures parted by a line that is
  dragged. They aren't aligned with each other.
- **Live editor**: the result picture as it is edited, with its last steps; large, all commands with a preview, presets and
  the export.
- **Tools**: astrometry, PCC and raw stack, with how the last of each went.
- **AI**: questions to the AI of the backend about the config, a run or a result, with what the month cost. It is there for
  an Admin of the Pi alone. Tools and AI begin folded.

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
and without its scripts, so it stays in the language it was made in. An Admin of the Pi can have one made; see below.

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
reason. A run without an end that the backend finds no process of is shown as broken off, with the note that no process
was found: it may run where the backend doesn't look, for example in another container. While its log grows it is shown in
progress. A backend since 6f7188bd counts such a run as computed until 10 minutes after its last entry, and any run without
an end while a runner started by hand works beside it on one it can't tell: a resume or a deletion is refused then, and
the table says why. Exit codes are numbers, with the
signal's name for 137, 139 and 143. The backend doesn't note who asked for a stop, and forgets its jobs when it
restarts: the exit code is gone then, a stop is still known. If no source tells a reason, the table says so and names
what it looked at.

The end of a job's stderr is shown shortened, as plain text, to everyone who may see the table. Of a long one the
backend keeps only the first 128 KiB; the table says when the end is missing.

## A new run

**New run** in the run monitor opens a question; it starts nothing yet. It shows the lights' folder with the FITS files in it
now, the table's own scan, the colour mode, the calibration, the output folder and the name, what differs from the newest
listed run over the same folder, the backend's check of the config with its paths, and what is computed at the moment.
What makes a run impossible blocks it; hints don't. The backend doesn't tell how much space is free, so the table says
that. Every open or changed value plans it anew.

- **Which config**: with the draft's open changes, or the saved one without them, as chosen. The run gets a `config.yaml`
  of its own. **The shared config isn't saved by a start**, and the draft stays as it is.
- **Programs**: a config that names another `astrometry.astap_bin` or `astap_data_dir` than the saved one is neither checked
  nor started before an owner of the Pi confirmed that value.
- **Once**: only the last button of the confirmation sends it, and only when all is still as it was shown. One start or
  resume at a time goes out in the whole Pi. It is written down before it is sent, under a name the table gives the run.
- **No answer**: it isn't sent again. The table looks in that backend's jobs and events, and nobody at this Pi can start
  another one there meanwhile, also after a restart. Ten minutes later an Admin of the Pi can look at what is known, here or
  when resuming, and allow sending again. One backend is known by one address: `localhost` and `127.0.0.1` count as the
  same, a machine's network address doesn't. Use one of them at all tables.
- **Beside another run**: the backend takes a second run and keeps no lock. The two share no files, but processor, memory,
  GPU and disk, and each takes its `runtime_limits.memory_budget` for itself. So it needs a tick of its own.
- An output folder of one's own works, but the backend lists only the runs in its default one.

With colour mode MONO and filters, one run per filter is started, one after the other, as `<name>_<date>_<time>/<filter>`.
The table goes along from one to the next, as long as nobody looks at another run. The backend ends the queue at the first
run that fails. **Stop queue** ends the run in progress and all that wait.

Other lights can be queued too: tick **Several folders, one run each** and list a folder per run, for example one per night.
A name is optional; flats work as for filters. A row whose **Compute** tick is off is kept, but neither scanned nor computed.

**A queue needs a tile_compile whose runner takes ids with a slash.** One that doesn't ends at the first filter with
`FORWARD_RUN_INVALID_ID`. The table offers queues only where `GET /api/app/constants` lists `nested_run_id` in `features`.
Without it each filter can be started alone, as `<name>_<filter>`. Such a run takes all files of its folder, so a filter
whose pattern leaves some out needs a folder of its own.

**Flats of each filter.** With flat calibration on and several filters, each filter needs flats of its own: a folder, a master
file, or a pattern for a folder that holds those of several. They are set at the filter in the lights. The check before a
start names the filters without any, looks whether the files are there, and has the backend check the config of each run,
not the shared one alone. A filter computed alone gets its flats in its config. This needs a tile_compile that has
`calibration.flat_pattern` (since 36766c37). An older one divides every filter by the same flats, and the table says so; it
sends it no flats per filter. When the runner ends a run because the FILTER headers of lights and flats differ, or can't
compare them, the log says so with both filters and what to do, and with the runner's own words below.

## Reports, deleting, folders

- **HTML report** (statistics): the backend writes `report.html` and `stats.json` into the run's folder, replacing older
  ones, and adds an entry to its learning history. The report opens on a page of its own.
- **Delete run** (run monitor, large): one run at a time, by typing its name. The backend archives settings and key figures
  first. If it can't archive all, it deletes only after a second word for just what is missing. It refuses while original
  lights or calibration files are in the run's folder. The table refuses while the run is computed, or without an end was written to within
  two minutes (not where a backend since 86e5d800 calls it broken off: nothing works in its folder then), while another run or its folder for runs lies in it, and while the run's lights or calibration files do. It
  deletes only the folder that was shown, at the backend it was shown at, with the same files by name and size.
  - Files no run creates itself are named one by one, for example a picture you saved there. Folders that can't be read
    are named too: what is in them is deleted unseen. Names are read from up to 500 folders and about 60,000 entries.
  - "Its lights stay" is said only when the backend followed their path to a place outside. Otherwise it warns.
  - The run counts as deleted only with proof: the backend's answer or its note, or its folder missing from among others
    that are still there. A drive that is away isn't a deletion.
  - **A drive or share mounted inside the run's folder would be emptied too.** The table can't see that it is one. A backend
    since tile_compile 854a632f refuses then, and the table names where it is mounted; an older one doesn't.
  - A run whose own folder is a link isn't deleted by a backend since tile_compile 1a02cab2, and the table names where the
    link leads.
  - Links in the folder are deleted, what they lead to stays. Those that lead out of the allowed folders aren't shown, as
    the backend leaves them out. **It can't be undone.**
- **Allow a folder** (folder dialog): the backend may read it and all below it from then on, for everyone who uses the
  backend. Allowed folders also count as output folders, and runs in them can be deleted. The backend keeps that in a
  file, and this plugin can't take it back. The root of a drive, system folders, folders
  of all users and paths with `.` or `..` are refused. Before anything is sent, the table shows where the path leads and
  then allows just that folder. A backend that doesn't tell gets a warning first.
  **To withdraw it**, remove the folder's line from `.allowed_roots` in tile_compile's project folder (or the file
  `TILE_COMPILE_ALLOWED_ROOTS_FILE` names) and restart the backend.

## The files of a scan

**Show the files** lists what the last scan looked at, as many as the backend answers and at most 500, with camera,
exposure, gain and temperature of each. Marked is a value other than most files have, and a temperature more than 2 °C from
the middle one.

## A run's files and log

The statistics list what the shown run's folder holds, each file to open or to save. Only files the backend lists are served,
only to Admins. A file passes from the backend to the browser as it comes; one over 512 MB, which the backend doesn't hand
out, is taken from the folder. **Open folder** is offered when the page and the backend are both reached by a loopback
address (on the page without a Pi: when the backend says that the browser is on its machine), and asks the backend to open it in the file manager. The log view has **All lines**, the log as text on a page of
its own, and **Save log**.

A run the backend notes as started or changed by its AI or an MCP client carries **AI** or **MCP** in the list of runs, and
its statistics list what was done. The comparison of two runs has each one's state and a button for each one's report.

## Resuming a run

**A resume writes into the run's folder and starts a computation.** It replaces the result files of the phases it computes
again, and the previous result is not backed up. Copy the folder first if you want to keep it.

There are two ways in: press a phase in the run monitor, or **Apply to this run** in the parameters, which takes the open
changes along. Both open the same view:

- The open changes are compared with **this run's own `config.yaml`**, and each says from which phase on it is effective.
  The table begins at the latest phase from which all chosen ones are; an earlier one can be chosen. Changes that a
  resume can't make effective stand apart: they need a new run. The runner accepts some of them, for example to
  `registration`, and then reuses the results made with the old values.
- Values the shared config says otherwise than the run's own are offered apart, and taken only when chosen.
- It shows the phases computed again with the duration measured last, those kept, and the files replaced.
- The backend checks the new config and does a dry run. What speaks against the resume is named.
- Nothing starts before it is confirmed. Then everything is checked once more: if the run, its config or the draft changed
  meanwhile, nothing starts.

Only the chosen values are changed in the run's `config.yaml`; the backend keeps the previous version in the run's folder.
The shared config and the draft stay as they are.

One resume is sent at a time in the whole Pi, and each once. If no answer comes, the table looks for it in the backend's
jobs and events and says what it finds; it never sends it again. While another run is computed it asks once more.

What was sent holds the run's folder for every table, also past a restart of the Pi. If nothing is found of it within ten
minutes after the answer stayed out, it stays held: an Admin of the Pi can look at the running jobs, the last requests and
the last log entry, and then allow sending again. Time alone frees nothing. If the backend it was sent to has moved (another port) and can't be reached, the current one is read instead,
and freeing asks to confirm that the old one no longer runs.

**Stop run** ends the one job of a run that is computed, by the job confirmed, at the backend it was looked up at. The
table never asks the backend to stop by the run's id alone: an older one would end whatever process has the id or folder in
its command line. A run goes on without a job when the backend was started anew, or was started on the command line. It can be
stopped only where the backend, asked by a dry run, names the process that works in exactly this folder; that one is ended. A stopped resume leaves result files of different states until another one finishes.

A backend from before the drizzle pipeline would take a dry run for a resume. The table asks which phases the backend
offers and sends nothing to one like that.
Instead of single changes, the run's config can be written as text, starting from the file as it is or from a version the
run's folder keeps. **Check this text** plans the resume with it: what it changes, from which phase that counts, and what
speaks against it. A text that changes something a resume can't make effective is refused as a whole. The confirmed text is
sent as written, comments included. Only Admins read a run's config and its versions.

### A first try on a copy

A resume replaces files and backs nothing up, so try it on a copy first. The backend takes a run's id from the first
entry of its log, not from the folder's name: an unchanged copy keeps the original's id and isn't a run of its own.
`RUNS` is the backend's runs directory, `ORIGINAL` a finished run in it, `trial-a7` a name that is no part of another
run's name.

1. See that no run is computed and nothing else (tile_compile's page) will start one.
2. Note the original, to compare it afterwards: every file with its size and time, and checksums of all but the caches.

   ```sh
   cd RUNS/ORIGINAL
   find . -type f -printf '%p %s %T@\n' | sort > /tmp/original.list
   find . -type f -not -path './cache/*' -print0 | sort -z | xargs -0 sha256sum > /tmp/original.sums
   ```

3. See that the copy's folder doesn't exist yet: `test ! -e RUNS/trial-a7 && echo free`. Copy without the log, and without `artifacts/pi_run_provenance.json`: its `run_uid` would link the copy with the
   original in the backend's learning history, and deleting the copy would count the original as deleted. For an entry
   at `ASTROMETRY` or later `config.yaml`, `artifacts/` and `outputs/` without `calibrated/` are enough:

   ```sh
   rsync -a --copy-links --exclude=/cache --exclude=/outputs/calibrated --exclude=/logs/run_events.jsonl \
     --exclude=/artifacts/pi_run_provenance.json RUNS/ORIGINAL/ RUNS/trial-a7/
   ```

4. See that `hypermetric_stretch.output_rgb` and `annotation.output` in the copy's `config.yaml` are plain file names,
   without a folder.
5. Put the log in last, rewritten: only with it the backend sees a run. Write it under another name first, and give it
   its name only when the second command shows `trial-a7` alone.

   ```sh
   mkdir -p RUNS/trial-a7/logs
   sed 's/"run_id":"ORIGINAL"/"run_id":"trial-a7"/g' RUNS/ORIGINAL/logs/run_events.jsonl > RUNS/trial-a7/logs/rewritten
   grep -o '"run_id":"[^"]*"' RUNS/trial-a7/logs/rewritten | sort | uniq -c
   mv RUNS/trial-a7/logs/rewritten RUNS/trial-a7/logs/run_events.jsonl
   ```

6. Choose the copy at the table: the list must show it as `trial-a7`, beside the original. Change one value of
   `hypermetric_stretch.*`, resume from `HYPERMETRIC_STRETCH`, and read the files named before confirming.
7. Compare the copy's config, result and log with the original. Then see that the original is as it was:

   ```sh
   cd RUNS/ORIGINAL
   find . -type f -printf '%p %s %T@\n' | sort | diff /tmp/original.list -
   sha256sum --quiet -c /tmp/original.sums
   ```

8. Try **Stop run** only in a second try, on a fresh copy, from an earlier phase so that there is time to press it. Wait
   at least 30 s after a stop before anything else is done in that folder: the process may still be ending, and the table
   takes it for running that long.

The copy stays an entry of its own in the backend's learning history.

## The live editor

It edits the picture of the run shown, through the live editor of the backend: the picture is always computed there, never in
the browser. A command is set with sliders or numbers, its preview is computed on the way, and it reaches the picture only
with **Apply**. Large, there are all commands, the steps, zoom, the picture one step before or unedited, **Before / after** with both parted by a line, presets and the
export.

**Every step writes.** The backend keeps a working copy (`outputs/live_edit.fits` in the run's folder) and a list of the steps
for each run, and writes both with every step; its preview writes nothing. So editing is for an Admin of the Pi. The run's own
results are never changed. **Back to the result** also removes `live_edit.png`, `.jpg` and `.jpeg` beside the copy. Each
time a session ends, the backend may keep the steps to learn from.

- **No step is lost.** The steps belong to the table: they stay when the backend is started anew, forgets the picture or the
  run is computed again, and they can be applied once more.
- **Nobody is written over unseen.** The backend has one list of steps per run, also for tile_compile's old interface (v3), and takes the
  last writer's. Right before each step the table reads that list. When someone else changed it, nothing is sent, both lists
  show, and people choose; a list that changed since it was shown is shown again. Steps of others that are replaced stay aside
  at the table and can be applied again. In the moment between the read and the step tile_compile's old interface (v3) can still come
  first.
- **Which file is edited** shows below the picture where the backend names it (since tile_compile 790d0b05). It takes the
  result the run names, and refuses when that isn't certain or isn't there. An older backend chooses by the files' names:
  where that may be another file than the one shown, the table asks first.
- **An earlier picture that isn't known to be of the result** is asked about (since tile_compile 6377fa2c): after the run was
  computed again, and once for every picture an older backend saved. The steps can be repeated on the current result, the
  earlier picture can be opened, or the edit started over. Steps that aren't in the picture opened are set aside at the
  table. The backend keeps the earlier picture as `outputs/live_edit.fits.<time>.old`.
- **A step that could not be saved**, as on a full disk, is said with the reason. It stays in the picture and at the table, and
  **End editing** keeps the session open until the backend can write.
- **A new result** is offered once a computation of the run ended well; the steps under way stay until someone chooses. After a
  resume that broke off the table says that the result is unclear, and offers nothing.
- **Export** writes `outputs/live_image_export_<session>.png` or `.fits` into the run's folder. The name shows before anything
  is written, and that a file is there already.
- **Presets** belong to the whole backend. A name that is taken is replaced only after it was shown.

- **One at a time in a run's folder.** A step isn't sent while the run is computed, while a resume without an answer may still
  begin, or while a tool writes the picture. While a step is written no resume starts there, and no tool writes over the
  copy.

**Memory.** The backend holds a picture of floating-point values for the result, for the edited picture and for each step:
some 175 MB each at 14.5 megapixels. Its machine computes runs with the same memory, so a session is kept to about 4 GB: 20
steps at that size, more for smaller pictures, 60 at most. A table has one session at a time. It is ended before another is
begun, by **End editing**, when the address changes, and five minutes after the last one left the table. Ending writes the
session's steps as the run's; when someone else has saved others since, a backend since tile_compile 6377fa2c leaves those and
frees the memory; with an older one the session isn't ended, and the table says so. The backend
drops such a session only when it begins another one after 30 minutes, or when it is started anew. Beside a run that is
computed, and for more than 4 GB, the table asks before a session is begun.

Requests in words to an AI aren't part of it: no command here uses a model or costs anything.

## The canvas

- A table opens with all its tiles in sight. Until somebody moves one, folds one or presses **Tidy**, each page puts them in
  order for its own window, and stores nothing of it. **Show all** fits everything in again after zooming.
- Drag the background to move the view; the mouse wheel moves it too, with Ctrl or Cmd it zooms. Over a long list in a
  tile the wheel scrolls the list.
- Drag a tile by its head; fold it with the arrow; open it large with the corner button or a double press on its head.
- The wires show what flows between tiles. A press on one tells what went over it last. A dashed one has nothing new. A
  wire never starts or saves anything.
- By keys: Tab to the canvas, then arrow keys, `+`, `-` and `0`; Tab to a tile's name, then arrow keys (with Shift
  further), Enter opens it.

Where tiles are and which runs are chosen belong to the table: everyone who has it open sees the same, also after a
reload.

## On a phone and a tablet

- A phone opens on **Flow**: the steps in their order with how each stands, and above them what comes next, such as a
  folder to choose, a run to look at or a result to open. It only leads there; nothing starts by it. **Table** shows the
  canvas instead, and the choice stays on this phone. Tiles show values there; they are changed in their step.
- The bar below (at the side while the phone lies on its side) has five groups: Overview, Prepare, Run, Result and AI. A
  group opens the step used last in it, the others are tabs above it. Back goes one step at a time.
- What a step is there for, such as scanning, checking changes or stopping a run, stays at the lower edge. Folders and the
  check of changes fill the page.
- On a tablet the table stays. The open step stands beside it where there is room for both, otherwise it is a sheet over
  the lower part, pulled up, put down or closed by a finger. Closing Pi's own side list makes room.
- On the canvas one finger moves the view and two zoom; a tap opens a tile, two taps beside the tiles show everything.
- The result picture is loaded in the size the screen shows, if the backend makes such sizes (`preview_edge`); older ones send
  the whole picture.

## The config draft

The tiles Calibration and Parameters edit one draft, kept with the table: everyone at it sees the same, and changes made
at the same time are merged value by value. A suggestion becomes a change only when it is pressed, and each change can be
taken back. Where two chosen situations contradict each other, both values are shown and nobody's is taken.

The suggestion **default** writes the default value into the file explicitly, also where the file didn't have the parameter.
To leave the file as it is, take the change back instead.

**Check and save** has the backend check the draft and shows each change with the value before and after. Saved, it is the
backend's config: **for the next run, also one started from tile_compile's old interface (v3)**. A run in progress has its own copy
and doesn't change. Only the changed values are written; comments, order and all other lines stay.

If someone else saved meanwhile, here or in tile_compile's old interface (v3), nothing is written over. The table shows their changes
beside yours, and you say per value which one counts. It looks every 20 seconds, so this mostly shows before you save.

tile_compile's old interface (v3) saves without looking: it may write over what was saved here. The backend's list of versions has no
texts, so older versions aren't offered.

The help texts are read from the backend when they are needed. Without them the descriptions of its schema are shown.

## Previews

Background extraction (`bge.*`) and stretch (`hypermetric_stretch.*`) can be looked at with other values before a run is
resumed: from the resume view at these two phases, and from their parameters. The parameters stand beside the picture,
which shows before, after, or both parted by a line that is dragged in the picture or moved by arrow keys, and for the background also its model, the sampled places and the measures per
channel.

- The backend computes a preview from the finished run's result files, at most 1600 px wide or high, and writes nothing
  into the run's folder. The view names where this differs from the run, such as sizes in pixels, `bge.method: auto`, the
  denoising before the extraction and the color cast correction.
- Values tried there change neither draft nor run. **Take into the draft** does, and from there the resume goes on as
  above. A value the shared config has already, or the default where it states none, is no change of the draft; the resume
  is given it as chosen. What is handed over is the value seen: with another one in its place, the tick goes and the view
  says so.
- **Exclusion areas and sample points** are drawn on the background's picture once one is computed. With *Exclusion area* each
  press sets a corner, and one on the first corner closes the area; with *Sample point* each sets a point. Corners and points
  are dragged, chosen by a press and deleted, and each step can be taken back. Dragging beside them moves the zoomed picture,
  two fingers zoom it. By keys: arrows, Enter, Delete and Escape. The view names points that lie in an area, which the
  backend leaves out. They are kept as `bge.autobge.exclusion_polygons` and `bge.autobge.user_sample_points`, in shares of the
  picture with four decimals. Each list may have 4000 characters, which is some 240 points.
- The **histogram** counts the picture shown in the browser, per colour channel in its 256 steps, with logarithmic heights.
- The preview takes some values in narrower bounds than the run, such as `protect_b`; the view names them.
- The first preview is computed on a press, later changes by themselves. One is computed at a time per backend, and what
  was overtaken is not computed. A computation can't be cancelled.
- It takes processor and memory of the backend's machine. While another run is computed the view says so and computes on
  a press alone; a run that is computed itself has no preview.
- Only an Admin of the Pi has one computed. Everyone who may see the table sees the last one, kept in the server's memory.

## The tools

Each press first has the server look at what it would do. A sheet then shows the files and folders written, which of them
exist, the size of a download, the run whose folder it would write into, and what else is being computed. Only the sheet's
last button sends it, once. If something changed in between, nothing is sent. Existing files and a run's folder need a
tick of their own. Nothing is written into a run that is being computed, whoever started it. Paths are compared with their
links followed, and capitals and small letters taken for one where files are to be spared: a target that is a link, the
picture itself, and the lights, masters and calibration files of the table, the shown run and the raw stack's defaults
are never replaced, whatever is ticked. The sheet names the source too; what is saved is the result shown, and once
another is there it is to be looked at anew. Nor is a file written that another job writes, or may still. Where nothing
tells the lights of the shown run, the sheet says so. Links that lead out of the folders the backend may read don't show.

- **Astrometry**: finds ASTAP, installs it, loads its star catalogs (by the backend from SourceForge, without a checksum), solves a picture, and saves the picture with its
  solution. The backend has ASTAP write the solution beside the picture (`.wcs` and `.ini`) and offers no other place. A
  saved picture is an unchanged copy with the `.wcs` file beside it. Solving can't be cancelled. The backend runs whatever
  is called like ASTAP in ASTAP's folder, when it is looked for and when a picture is solved: so only an owner of the Pi
  sets that folder, and an installed program isn't started by itself.
- **PCC**: checks Siril's catalog and loads missing parts, asks whether the catalogs on the net answer, calibrates a
  solved picture, and shows the stars in the fit, those left after the sigma clip, the residual over them, the factors
  and the matrix. It starts from the `pcc` values of the config; what is changed here counts for this tool alone. The backend's tool takes
  neither `pcc.highlight_*` nor `pcc.background_neutralization_mode`.
- **Raw Stack**: scans raw frames and stacks them in a new folder, with the backend's own parameters by group, its phases,
  a cancel and its report. The folder's name is chosen before and never one that exists. A calibration folder or master is sent only
  while the switches choose it: the runner would use it regardless. Parameters the runner doesn't use are named, not offered.

A picture is chosen from the shown run or from the backend's folders. A download that broke off can be continued or begun
anew, one of ASTAP's catalogs only begun anew: a backend before tile_compile 6e553d17 takes the archive of a broken download for the catalog, and
as long as that archive is there the catalog counts as incomplete. It can be cancelled while it loads, not while it unpacks; after a cancel the next one waits 35 seconds at every table, as the
backend may still be writing. The download sizes shown before are those of December 2026.

If no answer comes, the tool is looked for in the backend's jobs and not sent again, from no table and also not after a
restart. After ten minutes without a trace, an Admin of the Pi can look at the backend's jobs and allow sending again;
time alone frees nothing. A resume waits as long as a tool writes into its run's folder, or may still.
What still runs is followed at the backend it was sent to, also when the table asks another one by then, and an order
without an answer is freed there. An answer is noted also when everyone has left the table before it came. Nothing is written into a run's folder while a resume without an answer may still begin there.

## The AI

The tile uses the AI layer of the tile_compile backend: its providers, models, conversations, budget and tools. The plugin
has no AI of its own and keeps no text of a conversation. Pi's server talks to the backend, never the browser.

**A question goes out only when Send is pressed, and once.** No key sends it, nor does opening the tile, a reload or a
connection that comes back. If the connection breaks or Pi restarts, the answer ends there; what was asked until then is
charged, and the question isn't sent again. **Stop** ends an answer under way. A backend that gives no sign of life for two
minutes counts as a broken connection. It asks the backend that is named beside the question, no other: once the table is
turned to another one, sending is shut until that is confirmed.

- **Costs**: the month's sum and budget always show, and each answer says what it cost. Before each request the backend
  sets aside the price of its input, as if all of it went into the cache, and of the whole output limit, at the price tier
  the input reaches. The table reckons the same before a question and says
  when the budget is nearly used up; when it doesn't cover a request, nothing is sent. Without a key or a model
  tile_compile answers itself, which costs nothing.
- **Model**: provider, model and effort, each model with its price. The backend knows one choice for all: a change also
  counts for tile_compile's old interface (v3) and every other table, and only an owner makes it. If it changes between the look at
  a question and Send, the question isn't sent.
- **Ask the AI** stands beside a parameter, a check, a frame, a phase, an error or warning, a comparison and the result
  picture. It takes that into the question and sends nothing. What goes along shows before.

  | Asked about | Reference the backend reads itself | Added to the question as text, to be edited |
  | --- | --- | --- |
  | Parameter | `config:` with an open change as a draft | the open change, saved value and draft |
  | Phase | `phase:` | |
  | Error or warning of a run that is over | `log:`, found by its text | |
  | The same while the run goes on | `lauf:` (the log grows, a reference to it is stale at once) | the entry |
  | Result picture | `artefakt:` (the AI gets the picture with a tool of its own) | |
  | Check, frame | `lauf:` | values, limits and sources |
  | Comparison | `lauf:` of the newer run | both runs' figures, differences of their configs |
  | All open changes | | the changes, called a draft that isn't saved |

  The backend names a run by its id alone. If two runs share one, there is no reference to either.
- **Cards**: what the AI proposes. Nothing of it happens by itself. The values of a config card are taken into the table's
  draft, those ticked and with the source AI, and saved as any other change; the card is then dismissed in the backend, so
  that it isn't applied a second time. **Save directly** has the backend save all of a card's values after a second press,
  only while the draft is empty, and only values the schema allows. A program the backend runs is never saved this way, not
  by an owner either: it goes through the draft and its confirmation. A card with a value of over 4000 characters, a path
  that comes twice or an entry that can't be read is locked: none of it can be taken or saved, only dismissed. Characters
  nobody would see, or that look like a space and are none, are written out, such as `\u202e`. Without an answer the card is looked up, not sent again.
- **Cards that start, resume or stop a run** open the table's own look for it, filled in, and send nothing. It is sent there,
  by the same button and with the same checks as ever.
  - A resume opens at the card's phase, without open changes. If the table shows another run, it changes to the card's, for
    everyone at it.
  - A new run is over the table's lights. If the card's folder or name are others, a press takes them into the lights first.
    It opens with the saved config.
  - A card may bring a whole config, for a resume also as a version the run's folder keeps. Its look then opens with that
    text and shows each value it changes, against the run's config or the saved one. A program it names goes by an owner's
    word as everywhere. On a resume, a change that would have no effect there stops it.
  - Once something was sent, also without an answer, the server dismisses the card, and a note of what was sent goes into the
    field of the question: the backend tells the AI only that the card was dismissed. If the backend refused, the card stays
    open. If it can't be dismissed, it counts as used all the same, at every table of this Pi and past a restart, and is
    dismissed as soon as that works. tile_compile's old interface (v3) can still apply it until then.
  - If the look is changed so that something else would be sent than the card proposes (phase, folder, run name, colour mode,
    filters, open changes), it says so with both values before it is sent. The card then stays open, and the note says what
    differs.
  - The backend is never asked to carry such a card out (`/anwenden`): it would start by itself what was just sent.
  - Locked, with the reason: a run that isn't listed or whose id two
    runs have, a phase no run is resumed from, several folders or a file pattern, another colour mode than the saved
    config's, filters in the lights, and anything the plugin doesn't know.
  - After a reload in the same browser tab the look still knows its card, but not what was changed in it.
- **Conversations** are the backend's and show in tile_compile's old interface (v3) too. Everyone who may use the AI at a table sees
  the same one. Deleting asks first.
- **Learning history**: the runs the backend keeps to learn from, with their snapshots. A run can be left out of it.
- **Prices from Pi**: where Pi lists a model of a provider, its price is filled in and marked: input, output, cache, and the
  tiers for large requests. One press on Save takes over all of them; nothing is sent before. A price you change stays and is
  marked as your own, with a button to take Pi's. When Pi's list changes later, the settings and the place where the model is
  chosen say so. Pi's price comes from the logins at the Pi's root, else from the list Pi came with. It counts only when the
  provider's address is that of Pi's: a proxy may ask other prices for a model of the same name. A tile_compile from before
  21e2e4f3 drops the tiers; the table says that large requests cost more than shown.
- **Settings**, for an owner: rights of the AI, providers, prices, budget and limits. A key can be set and removed. It goes
  to the backend and is never shown, logged or stored by the plugin. The field names the backend and the provider's address
  it is for; if either has changed since, nothing is sent. A key is sent to a backend on Pi's own machine only. Testing a connection costs tokens and asks first.

What the AI writes, and what a log or a file name says, is shown as text: HTML isn't read, a picture isn't loaded, and an
address is told instead of linked. An order in it is never carried out. A text made of thousands of Markdown marks shows
as it was written, and an entry that can't be drawn says so in its place.

The backend offers its AI only on its own machine: it has to listen on `127.0.0.1`, and the table's address has to name
`127.0.0.1` or `localhost`.

Asked from a large view, the AI's talk comes beside it. Ready questions stand above an empty question. An export card opens
the live editor's own export. The archive's runs can show their archived picture and be linked to a moved folder. The
settings name the MCP address and the command that enters it at a client; **Let an MCP client read it** gives one subject
to such a client for a quarter of an hour.

## Who may do what

`astrometry.astap_bin` and `astrometry.astap_data_dir` name the program the backend's machine runs. Only an owner of the
Pi changes them in the draft. However another value got into a config that is about to leave the table, for example with
a run's or a preset's values, it is named before saving and resuming, and isn't sent until an owner confirmed that value.
A program a run already has runs on when that run is resumed. The same holds for the config of a raw stack, wherever the
backend has its values from; ASTAP's program and folder in the tools, and its installation, are an owner's as well.

| Role on the table | May |
| --- | --- |
| Viewer | see runs, their evaluation, pictures, and logs with raw events and the end of a failed run's stderr |
| Editor | also arrange tiles, choose runs, and edit the lights' form, the draft and the tools' settings |
| Admin of the Pi | also browse the backend's folders, scan, check and save the config, compute previews, start, resume and stop runs and queues, make reports, edit pictures, run the tools, and read and ask the AI |
| Owner of the Pi | also change the AI's settings and keys, say which program the backend runs, delete runs and allow the backend folders; as Admin of the table set the backend's address, install ASTAP, and set the program and the folder that are used as ASTAP |

Browsing, scanning, saving, computing previews, the AI, and all that is done to runs reach the whole machine and every table, so they
follow the role at the Pi itself. Being Admin of a session or a project isn't enough: anyone who may make a session is an Admin
there.

Folders are chosen from those the backend may read. An owner can allow another one in the folder dialog.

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
refuse the second one with 409, also in tile_compile's old interface (v3).

A scan shows as the last scan in tile_compile's old interface (v3) too. That one also offers a pattern, a maximum of frames and a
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

### The same table without a Pi

`npm run build:web` builds the table as the web interface that a tile_compile backend serves at `/ui/` from v0.7.1 on, and
at `/v4/` up to v0.7.0. It goes to `dist/web`, or to the folder given after `--`, and needs no Node to run.
`npm run test:web` tries it in a real browser.

The plugin's code knows nothing of where it runs: it reaches Pi Roam, Node and the backend through `shell/`, and the web
page brings a `shell/` of its own (`webapp/shell/`). `test/seam.test.ts` fails when another file goes past it.

- Everything that is shared, such as the lights' form or the draft, is a value the backend keeps with a version. Runs are
  started, resumed, stopped and deleted as orders with a number: sent again after a lost answer, and carried out once.
- A backend that knows neither is only looked at.
- A small gear sets the look (light, dark) and the language (German, English), each for this device alone; without a choice
  they are the device's.
- Coming back to the page, after a phone slept or the network was gone, it connects and reads anew at once.
- It can be put on a phone's home screen with its own sign. Without HTTPS, Android makes a plain shortcut of it. There is no
  service worker: nothing is kept for use without the backend.
- Nobody signs in. What is for the backend's own machine, such as the AI's keys and allowing folders, is refused elsewhere.

## License

[MIT](LICENSE)

The values of the eight situations (`config/situations.ts`) are from tile_compile and released by its author under the MIT
license for this plugin. Nothing else of tile_compile is in this repository.
