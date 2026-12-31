# Changelog

## [0.6.6] - 2026-12-31

- The place of the result picture is kept free from the first moment. The button that deletes a run no longer moves down as the
  picture comes, and how a deletion went is told below the button.

## [0.6.5] - 2026-12-31

- Fixed: a double press on a tile's head opens the tile again. The canvas took the presses for a pan.
- Fixed: two quick presses on a button in a tile's head, such as the one that folds it, no longer open the tile.
- Fixed: the wheel over a long list in a tile, such as the backend's folders or what a scan found, scrolls the list. It moved
  the canvas, so the end of the list couldn't be reached by it. With Ctrl or Cmd it zooms there too.

## [0.6.4] - 2026-12-31

- Fixed: the buttons of a sheet opened from a tile on the canvas, such as the one that stops a run, did nothing when they were
  clicked. The canvas took the press for a pan.

## [0.6.3] - 2026-12-31

- The prices of the AI's models come from Pi's model list, with those of the cache and the tiers for large requests. They are
  filled in and marked, and one press on Save takes over all of them. A price of your own stays and is marked as that.
- When Pi's list has another price than the one saved, the settings and the choice of the model say so.
- What a question sets aside is reckoned with the price of the cache and with the tier it reaches, as the backend does.
- A backend that drops price tiers is told: large requests cost more than shown there. Tiers somebody deleted are only offered,
  not filled in.
- What was refused as the run's log was written a short while ago says so: a container or another machine may compute it.
- A run or resume without an end that nothing works on is shown as broken off, no longer as of an unknown state. The list says
  when such a run has a result picture from before, and it can be deleted at once where the backend knows that it is over.
- Before and after are parted by a line that is dragged in the picture itself, with mouse, finger or arrow keys. Both sides
  are named. The slider below the picture is gone. The line stays in sight however the picture is zoomed or moved.
- The live editor has the same view, unedited against edited, also for a look at a step that isn't applied yet.
- Below the preview's picture nothing moves any more as the computing ends: a press on the views went beside then.
- The comparison of two runs can show both result pictures that way. Pictures of different sizes aren't laid over each other.

## [0.6.2] - 2026-12-31

- When a run ends because lights and flats have different filters, the log and the run monitor name both filters and what to
  do. The warnings about a missing FILTER header are told the same way. The runner's own words stand below.
- The tile of the lights lists the filters in short, each with whether it has flats of its own; they are edited in the large
  view. The list and a scan's result scroll within the tile, which no longer reaches over the calibration.
- A scan's errors and warnings stand above its other results.
- A run whose folder is a link is said to be not deleted, with where the link leads.
- A start is said to be not carried out where a run or folder of its name exists, or where it names several input folders.

## [0.6.1] - 2026-12-31

- Each filter can have flats of its own: a folder, a master file or a pattern. With flats on and several filters a queue
  isn't started before each has some. The calibration's tile says how many have, and has the new pattern for flats.
- The backend's reasons against a queue are told in the plugin's words: flats, patterns without a file, two runs of one
  name, and a folder that isn't the queue's.
- Opening an edited picture waits for up to about five minutes. A backend that still computes then is said to be computing,
  not away.
- The live editor shows how many earlier pictures the backend kept in the run's outputs/ and their size. It says when the
  backend holds steps it could not save, and when these take its memory.
- When a run's id stands for two folders at the backend, that is said, with both. The table names a run by its folder.
- When a drive was mounted in a run's folder while the run was deleted, the run is said to be deleted in part.
- A tool the backend keeps out of a run that is being computed is said to be not carried out, no longer to be in doubt.
- A path with a line break or another control character can't be allowed to the backend.

## [0.6.0] - 2026-12-31

- The live editor shows which file it edits, and no longer asks about it where the backend names it. It says so when the
  run monitor shows another file.
- When the backend can't tell which file is a run's result, or that file is missing, the editor says that and names the files.
- When the backend can't save the last steps, the editor says why and stays open; the steps are kept at the table. Until now
  other people's steps were given as the reason.
- A run that is computed without a job of the backend, as after the backend was started anew, can be stopped where the
  backend names its process. What works in the run's folder is ended, and nothing else.
- A run isn't deleted while a drive or folder is mounted in its folder, and the table names where. A folder the backend
  doesn't allow as a whole is said to be that, with where it leads.
- When the backend can't tell that an earlier picture is of the run's result, as after the run was computed again, the editor
  asks: repeat the steps on the current result, open the earlier picture, or start over. It never chooses by itself. Steps
  that aren't in the picture opened are set aside at the table.
- The editor says when the run's result file was replaced while it is open.
- A star catalog whose download or unpacking broke off is told as that also with the present tile_compile.
- An editor that ends as everyone has left the table is no longer shown as open to who comes back in that moment.

## [0.5.0] - 2026-12-31

- Cards of the AI that start, resume or stop a run open the table's own look for it, filled in. Nothing is sent before it is
  confirmed there. The card is dismissed then, and what was sent is noted in the field of the question. A card counts once
  for all tables.
- What differs from the card's proposal is shown with both values before it is sent. The card stays open then.
- Cards with a config of their own, of a run that can't be told apart, or that export a picture are locked, with the reason.
- In values and paths of a card, characters that look like a space and are none are written out too.

## [0.4.0] - 2026-12-31

- Background extraction and stretch of a finished run can be looked at with other values before it is resumed: before,
  after, the background's model and measures. What was tried is taken into the draft on a press.
- A resume also offers the values the shared config says otherwise than the run's own.
- New runs can be started from the run monitor, over the table's lights, with the open changes or the saved config. What is
  computed, what differs from the last run and what speaks against it is shown before it is confirmed. It is sent once.
- Monochrome lights with filters start as a queue, with each filter's state and a stop for all of it, where the backend
  says that its runner can compute one. Each filter can also be started alone.
- An HTML report can be made. An owner of the Pi can delete a run by typing its name, and allow the backend a folder.
- The tile AI, for an Admin of the Pi: questions to the backend's AI, sent once and by a press alone, with the answer as it
  is written, the tools it calls, what it costs and what is left of the month's budget.
- Ask the AI beside parameters, checks, frames, phases, errors and warnings, comparisons and the result picture. What goes
  along shows before, an open change as a draft.
- Values the AI proposes are taken into the draft one by one, with the source AI. A proposal that can't be shown whole is
  locked, and one that names a program goes through the draft and an owner's confirmation alone.
- A question, a setting and a key go to the backend they were looked at with or nowhere, a key to Pi's own machine only.
- The backend's conversations, its learning history, and for an owner the AI's settings, whose keys are never shown.
- Which program the backend runs (`astrometry.astap_bin`, `astrometry.astap_data_dir`) is for an owner of the Pi alone:
  other values are not sent before an owner confirmed them.
- A finished run can be resumed from a phase, with open changes of the draft written into the run's own config. What is
  computed again, what is replaced and what speaks against it is shown before it is confirmed.
- A run that is computed can be stopped, by its job alone.
- What was sent, a save and a scan too, is seen through although everyone leaves the table: a late answer is noted, and
  the table opens meanwhile.
- A resume whose answer didn't come holds its run's folder, also past a restart, until it is known how it went or an
  Admin of the Pi has looked at what is known and allows sending again.
- The tile Tools: plate solving with ASTAP, its program and its star catalogs; colour calibration with catalog stars and
  Siril's catalog; and a raw stack with its phases and report. What each writes, replaces or loads is shown before it is
  confirmed, and each is sent once; one whose answer didn't come is held like a resume.
- While a run is resumed, its phases are shown as the log has them; the backend shows the first one alone.
- The live editor on a tile and large: the backend's commands with a preview before each is applied, curves, crop, steps with
  undo and redo, presets and export. For an Admin of the Pi, as each step writes a working copy into the run's folder.
- The live editor, resumes, deletions, new runs and the tools keep out of each other's way in a run's folder.
- The AI's cards that start, resume or stop a run or export a picture can only be dismissed so far.
- A table opens at a size that can be read, on the parameters and the run; **Tidy up** puts the tiles along the work.
- A table that is closed while the backend's config is read ends without an error in the server.
- Tables of earlier versions open as before, with their drafts; the new tiles take free places, Tools and AI folded.

## [0.3.1]

- Blurred frames are found where 1.5 times the median FWHM lies above the measurement's ceiling: the ceiling is the limit.
- A run that broke off shows what its finished phases took together, with how many of those begun that is.
- The phase a proven stop broke off is named and no longer asks for a look. Errors still do.

## [0.3.0]

- The tile Log: errors and warnings by kind, the run's course, a search, and each event as it was written. It takes the
  place of the log in the run monitor.
- Why a run ended without a result, with the source, on the run monitor, the log and the list of runs.
- The evaluation of a run, there by itself once the run ended and read from its files alone: a summary with the result
  picture, key figures beside those of a comparison run, and checks with their limits; the measures of every frame under
  one pointer, with why a frame was left out; and each phase with its duration and result.
- The statistics tile shows the key figures, how many checks ask for a look, and that an evaluation is there.
- An HTML report the backend once made can be opened. The plugin doesn't have one made.
- A save is known as the table's own when its answer is lost or the page closed, and forgotten once it was refused.
- The dark is compared by the config's own tolerances, also below 0 °C; the table says what the run itself doesn't check.
- Ambiguous numbers such as `1,000` are refused instead of read as 1. Empty config files and tight braces can be changed.
- A scan is of the folders shown, asks while the runs aren't known, and is given up when its state can't be read.
- Tiles no longer move while they load.
- Tables of 0.1.0 and 0.2.0 open as before, with their drafts; the new tile takes a free place.

## [0.2.0]

- The tiles Lights, Calibration and Parameters: one config draft for everyone at the table, saved only as changes to the
  text it was begun from, never over someone else's.
- A scan of the lights, and a comparison of the dark with them.
- Browsing, scanning and saving are for an Admin of the Pi.
- Tables of 0.1.0 open as before; the new tiles stand to the left of the old ones.

## [0.1.0]

- The table: a canvas with the tiles Runs, Run monitor and Statistics over a tile_compile backend, reading only.
