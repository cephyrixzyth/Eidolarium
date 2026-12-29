# Importing a Resolume composition

`tools/import_resolume.py` turns a Resolume Arena or Avenue composition (`.avc`)
into an Eidolarium show package. The clips land in the **Clip layers** panel
on the Live stage, in the same layers and columns, with the layer names,
opacity, blend modes, sizes, positions and effects.

It runs on your own computer, from your own copy of the composition. Nothing is
uploaded, and commercial packs stay yours: don't commit their clips to this
repository or share the package.

## What you need

- Python 3.9 or later
- ffmpeg and ffprobe on your PATH (or pass `--ffmpeg` and `--ffprobe`)
  with the `zscale` filter, which the usual full builds include. DXV clips in
  Resolume's high quality format need it for correct colours.
  Some ffmpeg 8.1 builds decode DXV clips slanted when their width is not a
  multiple of 16. If that happens, use another build and delete the
  `<package>-clips` folder so the clips are converted again.

## Run it

```
python tools/import_resolume.py "E:\Packs\My Pack\My Pack.avc" -o "E:\Eidolarium\my-pack.eidolarium.zip"
```

Then in Eidolarium choose **Open show** and pick the `.eidolarium.zip`. Opening it
replaces the current show, so export that first if you want to keep it.

Resolume's DXV clips can't play in a browser, so every clip is converted:
clips with transparency become VP9 WebM with alpha, and the rest become H.264
MP4. Still images become two-second loops. The converted clips are kept in a
`<package>-clips` folder, so running it again only converts what changed.

If the pack moved since it was saved, the tool finds clips by the end of their
saved path under the composition's folder, then by file name. Use `--media`
to point it at another folder.

## Useful options

| Option | What it does |
|---|---|
| `--layers 1-5,9` | Import only these Resolume layers |
| `--keep-empty-layers` | Keep layers with nothing to import, so layer numbers match Resolume |
| `--max-width 1920` | Scale clips down (default 3840) to save space and decoding power |
| `--crf 23` / `--alpha-crf 34` | Smaller files at lower quality |
| `--fit fill` | Crop clips to cover the output (the default, `auto`, sizes them as each Resolume layer does) |
| `--resolution dual` | The show's output format (default: closest to the composition) |
| `--deck 2` | Import another deck |
| `--jobs 4` | Clips converted at once |

A show package holds up to 4 GB. If a big pack goes over, use a smaller
`--max-width`, a higher `--crf`, or import it in parts with `--layers`.

## What carries over and what doesn't

Carried over: layers (bottom to top), layer names, opacity and blend modes
(Add, Screen, Alpha as Normal, Multiply, Overlay, Difference, Lighten), each
layer's Auto Size, layers that mask what is below them, each clip's column, its
own opacity and blend mode, its R, G, B and A buttons, timeline speed (0.1x to
4x), Bounce as ping-pong, and Play once as stop or hold. BPM-synced clips get
the speed that fits their beats at the composition's tempo; they do not follow
the tempo afterwards.

These Resolume effects carry over on clips and layers, in the same order, with
their opacity, their Add, Screen or Lighten mixing, and settings that move along
a timeline. Effects that were bypassed arrive switched off:

| Resolume | Eidolarium |
|---|---|
| Transform | Position |
| Levels, Hue Rotate, Colorize | Levels, Hue, Colourise |
| Mirror (left and right), Slide | Mirror, Slide |
| Auto Mask, Round Mask, Mask | Dark to clear, Round mask, Picture mask |
| Edge Detection, Polkadot, Triangulate, Blur | Edges, Dots, Triangles, Blur |
| Trails, Frame Blend | Trails, Frame blend (Trails for a Frame Blend whose Type was changed) |

Resolume does not publish how its effects are calculated, so these are close
matches, not copies. Change them in the clip's settings (the ⋯ on its slot),
under **Effects on this clip** and **Effects on layer**.

The report (printed, and saved as `<package>.report.txt`) lists what was carried
over and the rest:

- other Resolume effects, and every effect on the whole composition (Master FX
  works on the whole picture in Eidolarium)
- 3D tilts and anchor points of a Transform
- generators, composition feedback sources and effect-only clips
- following the tempo (use the grid's Start: next beat or bar to launch in time)
- reverse and paused playback, Random play mode, clip audio
- blend modes Eidolarium doesn't have, such as Luma Key or Subtract
- missing media

The clip grid grows to fit: up to 32 layers and 32 columns. You can also add or
remove layers and columns yourself from the grid size menu in the Clip layers
panel. OSC addresses follow the grid: `/eidolarium/clip/22/8` plays layer 22,
slot 8.
