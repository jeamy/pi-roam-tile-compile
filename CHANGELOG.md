# Changelog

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
