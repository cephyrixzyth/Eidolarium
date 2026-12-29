# Performing with the preset library

Open the [Preset library](../index.html#presets) to audition 15,022 animated artworks. Selecting a card runs the same layered composition in the audition monitor and leaves the live program playing. Use **Take live** when the audience should see the change.

The **Engine** filter finds compositions that use a particular renderer, including mixed-engine pieces. Combine it with collection, motion, palette, or search.

## Find a look

Choose a discipline to narrow the collection list. Search matches the artwork name, collection, technique, engine and descriptive tags. Add palette and motion filters to narrow the results further. The **Feel** filter goes by what was measured in each preset: calm or busy, dark or bright, muted or vivid colours, plain shapes or fine detail, a strong answer to sound, or even light with little flicker. Each word stands for about the top or bottom third of the library. **Surprise me** chooses from the current results. Star a selection, then choose **Favorites** to recall it on this browser and studio address.

- **Fractals & simulation** contains 1,024 looks. Iris Machines and Sidereal Loom generate weighted ring patterns. Fern Archives and Julia Jewels build flame fractals from iterated transforms. Folded Monuments and Porcelain Currents render three-dimensional distance fields. Petri Gardens and Estuary Charts evolve reaction-diffusion patterns.
- **Projection art** contains 1,024 looks. Search for arches, terrain, weaving, tile, louvres, curtains or interference. Each collection has a base material and a separately editable highlight. Fade the trim or modulate its opacity to emphasize a beat.
- **Audiovisual** contains 1,024 looks. Echo Forge and Orbital Engraving use two independently running MilkDrop decks. Six shader collections interpret bass, midrange, treble, spectrum, waveform and level through instrumentation, woven light, tilings and landscapes. Choose an audio input on the Live stage to audition the current signal.
- **Kinetic studies** contains 30 individually authored pieces. Sixteen use editable physical or cellular simulations. Fourteen use separate shader programs, including a raymarched sculpture and a live spectrum display. [Kinetic Studies](kinetic-studies.md)
- **Flow & form** contains 640 looks in five collections, each with its own rendering rule. Ink Currents carries dye through vortex pairs, shear layers, rising plumes and stirred basins. Feedback Halls folds each frame into the next to build corridors, spiral naves, mirrored transepts and irises. Lathe Forms raymarches turned vessels, twisted prisms, linked rings and metaball clusters. Resonant Knots draws 3D knots, roses and Lissajous loops whose points bulge with their own spectrum band. Cells & Grain computes procedural fields with no history: drifting Worley cells, simplex noise with contour lines, ridgelines that rise with the spectrum and a triangle mosaic. Every look is one editable ISF shader, so **Edit in workshop** shows its source and controls. Ink Currents and Feedback Halls keep a feedback history: use **Clear feedback history** in the workshop to start them fresh.
- **Hive** contains 384 looks in three collections written for festival LED walls and wide strips. Hive Cells draws honeycombs: a hex tunnel, a strip of hex frames lit by the spectrum, a rippling dot lattice and cells that flash on the bass. Hive Swarm draws tube worms, bubbles blooming outward, rising particles and drifting embers. Hive Beams draws sweeping spot beams, scanner bars, colour washes and rows of dashes sliding past each other. Each look is one editable ISF shader with no history, so it fits any output size, including 3200x1080 strips.
- **Trips** contains 896 looks in seven collections drawn from psychedelic film, light shows and posters, with eight louder palettes such as Day-glo, Black light and Fillmore. Every look is one editable ISF shader with no history, so it stays sharp at any size.
  - **Endless Scrolls** is a painting that never ends or repeats: ink mountains in mist, a day-glo valley with a rainbow road, a woodblock sea and a reef garden. **Painted as it arrives** leaves bare paper at the edge, which is sketched, washed and coloured as it comes in.
  - **Deep Zooms** falls through worlds inside worlds: doorways, an eye in the pupil of every eye, a parting jungle and square windows wound into a spiral. **Spiral arms** winds any of them.
  - **Liquid Light** is an oil and dye light show: oil cells, combed marbling, ink drops that push each other aside and a boiling slide. **Press here** and **Press amount** squash the liquid at a point.
  - **Melting Posters** is flat colour and thick lines: dripping curtains, swelling bands, a wall of eyes that follow **Look here**, and a sea of holes.
  - **Inner Geometry** morphs between tunnels, spirals, honeycombs and cobwebs, grows a neon vine labyrinth, and draws a quasicrystal and a hyperbolic tiling.
  - **Hyperspace** flies through a star gate of streaked light, neon portals, jewelled halls and a tunnel of scales with watching eyes.
  - **Living Canvas** is a painted night sky whose brush strokes crawl along the wind, chequered hills rolling past, squares twisting inside squares and heads that sprout from heads.

  To play a Trips look by hand, open it in the workshop. **Place** moves you through the piece, so with **Travel speed** at 0 you can scrub it back and forth. Travel speed also runs backwards, and turning it never makes the picture jump.

- **The Atlas** contains 10,000 looks in eighty collections, listed [below](#the-atlas).

The first 32 generated collections each combine four designed structures, eight palettes and four motion treatments. Each recipe also derives repeatable settings from its ID. Two looks with different colors can have different geometry, transform parameters or modulation. Drift, Orbit, Pulse and Surge have composition durations of 24, 18, 12 and 8 seconds. Stateful feedback and simulations evolve during playback.

## Rehearse a two-look cue

1. Filter to Projection art and Lantern Frontage. Click a window design, watch its mullions and lit panes, then click **Add to cues**. The cue starts with the composition duration.
2. Filter to Audiovisual and Harmonic Loom, select a weave and add it. In **Cue list**, change the hold times and use the row’s play button to rehearse the transition. Cue timing and composition timing are independent.
3. In **Projection**, select the installation layout. Align a test grid to the surface, set crops and feather overlapping edges, then switch off the pattern to see the artwork. A new preset feeds the calibrated outputs.
4. Click **Export show** to keep your program, cues and calibration. This edition identifies included presets by versioned IDs, which keeps a long cue list small. Take this edition of the app with the show.

## Shows to try

Select a built-in show under **Start → Example shows**, or download a show and use **Open show**. Export your current show first if you want to keep it.

- **Courtyard at Dusk** is a 1080p single-projector show. Four cues move from illuminated windows to botanical forms, contour lines and a drawn curtain. Three-second fades give you time to see how the new cue reads from the audience. [Download Courtyard at Dusk](../examples/courtyard-at-dusk.eidolarium.json)
- **Signal Gallery** is a 3840 × 2160 master for a two-by-two wall. Six cues move from perspective geometry into audio-driven architecture and woven light. Each adjoining pair starts with 12% overlap. Open the calibration grid and align it to the actual displays before running the show. [Download Signal Gallery](../examples/signal-gallery.eidolarium.json)
- **Kinetic Score** is a six-cue exhibition for a two-by-two wall. It includes a 4K30 receiver profile and 250 ms presentation delay. [Download Kinetic Score](../examples/kinetic-score.eidolarium.json)
- **Five Windows** places three outputs above two. Its five cues combine weighted rings, an XYZ flame, flocking, a sprite-bearing MilkDrop pair and a geometric instrument. The show file carries both imported assets, including the sprite image. [Download Five Windows](../examples/five-windows.eidolarium.json)

## Fractal and simulation collections

| Collection | Four structures | What changes on screen |
| --- | --- | --- |
| Iris Machines | Diaphragm leaves, Triangular escapement, Octagonal aperture, Prismatic fan | Rotating shutters, escapements and prismatic fans assembled from propagating polygon outlines. |
| Sidereal Loom | Meridian net, Double constellation, Meteor skein, Orbital spindle | Independent point rows and orbital tracers weave eclipses, nets and moving constellations. |
| Fern Archives | Pressed pinnae, Coral branches, Radial bracts, Curled seed wing | Contracting affine branches grow pressed fern fronds, coral crowns, seed wings and radial bracts. |
| Julia Jewels | Triskelion fire, Twin cabochons, Star sapphire, Braided geode | Stochastic Julia roots and weighted affine facets cut luminous planar flame attractors. |
| Folded Monuments | Perforated keep, Portal courtyard, Broken astrolabe, Clipped observatory | Carved Mandelboxes, perforated Menger keeps and orbital structures catch moving directional light. |
| Porcelain Currents | Fluted amphora, Braided spindle, Perforated lantern, Undulant shell | Formula-built fired clay, twisted spindles, perforated gyroid lanterns and hollow carved shells. |
| Petri Gardens | Spore spiral, Anemone beds, Honeycomb culture, Seed pearls | Gray–Scott chemistry evolves phyllotactic seeds, rosettes, hexagonal colonies and pearl clusters. |
| Estuary Charts | Tidal terraces, Delta fan, Island soundings, Braided channels | Two layered chemical fields trace evolving tidal fans, island contours and braided river channels. |

## Audiovisual collections

| Collection | Four structures | What changes on screen |
| --- | --- | --- |
| Echo Forge | Roller press, Conveyor teeth, Tempering arc, Crosshead die | Feed rotating dies, serrated carriers and shaped waveforms through two brushed-metal feedback decks. |
| Orbital Engraving | Apsidal rose, Planetary train, Inclined orbit, Crown gear | Orbiting polygons and epicyclic custom waves cut new paths into a pair of slowly rotating feedback plates. |
| Bandpass Arcade | Stepped bays, Double-ended fins, Swaying piers, Cantilever row | Each illuminated bay takes its height from a frequency band. Segment seams, caps and shifting shadows reveal the beat. |
| Cathode Atlas | Trace stack, Rosette sweep, Crosshatch scope, Lissajous petals | Carrier curves give the oscilloscope a path in silence. A connected waveform bends its traces into glowing filaments. |
| Percussion Tesserae | Square bearings, Hexagonal valves, Lozenge tiles, Triangular cams | Individual cells pivot, swell and catch the light according to their frequency and place in the tiling. |
| Doppler Chart | Spiral grooves, Rotor vanes, Scalloped disc, Eccentric orbit | Scan lines cross engraved radial grooves. Spectrum bins change the plate radius and the strength of each spoke. |
| Harmonic Loom | Plain weave, Bias twill, Radial braid, Fishbone cloth | Two sampled waveforms pull across a patterned warp and weft. Alternating overlaps give the crossing yarns depth. |
| Spectral Traverse | Folded range, Fluted mesas, Terrace steps, River gorge | Successive ridgelines move in parallax as frequency peaks and the waveform cut a changing terrain silhouette. |

## The Atlas

| Discipline | Collections, 125 looks each |
| --- | --- |
| Sacred geometry | Flower of Life, Star Wheels, Girih Lines, Quasicrystal, Truchet Arcs, Turning Squares, Hexaflexagon, Yantra, Sierpinski, Lotus Mandala |
| Liquid light | Marbled Paper, Oil on Water, Lava Lamp, Pool Caustics, Ink Plumes, Agate, Smoke Ribbons, Labyrinth Stripes, Soap Foam, Poured Paint |
| Fractal journeys | Seahorse Valley, Julia Drift, Burning Ship, Newton Basins, Star Nest, Folded Boxes, Quartic Petals, Logistic Swallows, Circle Inversion, Winter Branches |
| Optical illusions | Moiré Rings, Moiré Screens, Swollen Checks, Fraser Cord, Chevron March, Pond Interference, Hypnotic Spiral, Tumbling Blocks, Blinking Grid, Riley Waves |
| Living forms | Dragon Scales, Plumage, Watching Eyes, Brain Coral, Petri Cells, Leaf Veins, Sunflower Heads, Jellyfish, Flower Meadow, Peacock Eyes |
| Worlds & skies | Warp Stars, Nebula Veil, Night City, Mountain Layers, Circuit Board, Gyroid Slices, Crystal Facets, Orrery, Galaxy Arms, Storm Front |
| Pattern & craft | Seigaiha, Tartan, Paisley, Houndstooth, Stepped Diamonds, Deco Fans, Celtic Braid, Lacework, Patchwork Quilt, Colour Blocks |
| Light & signal | Disco Plasma, Laser Fans, Spectrum Rings, Singing Strings, Radial Equaliser, Data Rain, Tesla Arcs, Double Helix, Firefly Swarm, Pulse Grid |

Each look joins three things: a subject, one of sixteen spaces that bend the picture (a tunnel, a kaleidoscope, a planet, an endless zoom, a hyperbolic disc) and one of sixteen finishes that paint it (ink, neon, stained glass, liquid chrome, cross stitch, light trails). No two looks share all three. The name says which they are, so you can search for them: try `tunnel neon` or `jellyfish glass`. The Atlas adds forty palettes to the original eight.

In the workshop every Atlas look has the same seven controls: **Pattern size**, **Shape**, **Space amount**, **Finish detail**, **Audio lift**, **Glow** and **Travel speed**. The shader holds only the code that look uses, so it is short enough to read and change.

## Edit or move the artwork

**Edit in workshop** opens a copy. Select a layer to edit its geometry, shader, flame transforms or simulation parameters, or open Animation to edit keyframes and audio routing. **Save to library** stores the edited scene in the current workspace. **Take live** sends the draft to the program.

**Download artwork** exports one full composition with its layers, native settings, sources and automation. **Download all** provides the individual files in 25 collection folders. It does not yet include Flow & form, Hive or the Atlas; download those looks one at a time with **Download artwork**. Unzip the pack, open the workshop and use **Open artwork** to load a file. You can also load one through **Import preset** on the live stage. This adds a saved scene and takes it live. The files also work when the original favorite list or show file is unavailable. [Download the complete artwork pack](../factory-presets-v1.zip)

For examples of how VJs, theatre designers and media-server operators organize real installations, read the [projection and audiovisual app review](projection-app-review.md).
