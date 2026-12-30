# Scene workshop

A composition contains up to twelve layers. Each has its own visual engine, settings and timeline. The workshop has a draft monitor. Your running stage, cue sequence and projector windows continue showing the program while you edit.

## Build a moving flame and ring composition

1. Choose **Open example** and **Gilded Current**. The lower layer is a flame with its own gradient and camera rotation track. The upper layer draws a propagating hexagonal contour whose spacing responds to bass.
2. Select **Copper silk**, open **Engine**, choose a transform and drag its triangle. The origin moves the transform. The other handles change its basis. Adjust a variation or add another. Expand the gradient controls to change the light in the image.
3. Select **Echo contours**. Change its vertex weights to favor three sides. Set the propagation direction inward. The visible rings carry successive emitter states through the picture. The brightness and motion of the flame remain independently editable.
4. In **Compositing**, set the contour layer to Screen and adjust opacity. Use the arrows in **Layers** to move it behind the flame, or the checkbox to audition the flame alone. Duplicate a layer to try a change. Undo and Redo also cover edits in the engine panels.
5. In **Animation**, select **Ring spacing**. Click a key in the list to move to it, or enter a time and value and choose **Set keyframe**. Change the outgoing curve on the first key to see how the spacing approaches the next key. Set **Bass** and a positive depth to add modulation around the curve.
6. Use **Save to library** to add a copy while the show continues. **Take live** sends the draft to the program through the current crossfade. Taking a saved draft updates that scene ID, including cues that refer to it. **Edit live scene** reopens an authored scene, puts a classic source into its native lab, or wraps a gallery scene in an editable layer.

## Build a scene from scratch

Choose an engine next to **Add layer** and click **New** to start with that engine. **Add layer** adds it over the current stack using Screen by default. Choose Normal for opaque imagery or an ISF filter that fully replaces the image below it. Each engine supplies a different editor and set of numeric animation targets. The layer's rotation, position, size and opacity can be animated across engines. Guide travel and stamp size become visible in the image when the guide is enabled in Compositing.

## Breed looks

Press **Breed looks…** in the workshop, or **Breed looks** on the Live stage for the scene on screen. You get nine children of the look.

- Point at a child to see it move. Click it to get nine children of that one; **Back** returns to the family before.
- **How different** sets how far the children stray. Untick **Colors**, **Shape and movement**, **Kinds and styles** or **Layers** to keep that part as it is.
- **Mix with it** makes the next nine from two parents: this child and the parent. **Mix with** takes another scene of the show as the second parent.
- **Keep** puts a child among your scenes, **Take live** shows it at once, **Edit** opens it in the workshop.

Pictures, words, camera places and hand controls are never changed. The built-in scenes have no settings to vary. In MilkDrop presets only the starting numbers and the colors change, not the code; mixing two takes whole parts from each.

## Reuse a layer as a template

On a layer's **Compositing** tab, **Save as template** keeps that layer: its engine settings, blend, opacity, placement and animation. It then appears under **Visual engine** as *Your layer templates*; choose it and press **Add layer** to put a copy into any composition, or **New** to start one from it. **Forget template** removes the selected template. Templates are kept in this browser on this computer, up to 40, and a layer with a large embedded picture (over about 400 KB) is refused: export the artwork instead.

## Animate parameters

Each parameter supports up to 120 keys. Time is measured in seconds from the start of the composition. Smooth uses smoothstep, Hold keeps the first key's value until the next, and Cubic Bézier uses the two editable normalized control points. The curve applies to the segment leaving the key. Clicking the graph sets a key at that time and value. Drag the playhead to audition a frame. A feedback loop or simulation carries prior frames, so scrubbing its live preview can differ from rendering the interval from its start.

Each track also takes a bass, mid, treble or overall level signal. Depth is a fraction of the parameter's full range. A negative depth moves in the opposite direction. The result stays within the parameter's supported range. Changing the composition duration rescales its key times proportionally. Set Loop for continuous movement, or Hold last frame for a cue with a fixed ending.

## Frame a projection

**Composition aspect** under Compositing defaults to Follow show output. Selecting a portrait or panoramic master on the stage changes the workshop's frame and the nominal shape of each engine. Lock a composition to 16:9, 32:9, 9:16, 4:3 or square when the design must keep its shape between shows. A differently shaped master centers the locked image with black margins. Projector crops, warp and color settings apply downstream to the completed master.

**Glass Observatory** uses a Mandelbox and an animated guide of vector sprites. Select Orbiting flecks and open Compositing to drag the guide. **Afterimage Relay** places a feedback shader above two audio-reactive MilkDrop decks. Adjust the deck crossfader under Engine, or select Luminous wake to edit the second layer's persistent shader pass.

## Capture and hand off

**Snapshot preview** captures the exact draft pixels visible in the workshop, including live sources. **Render PNG** renders an independent still at the selected long edge. History-dependent layers are warmed from the composition start at 24 frames per second. An active microphone or playing audio file supplies its current signal, so a re-render does not replay a past live performance. For a dense flame print or a path-traced 3D image, use the dedicated still controls inside the engine.

**Animation render queue** snapshots the model at submission. Choose a long edge, frame rate and time range. Each job warms prior simulation frames with silent input and renders PNGs at fixed time steps. For video layers it awaits decoding at the requested time. Download the ZIP from the finished row. Jobs can be canceled and removed. Each job accepts up to 3,600 frames or 256 MiB of encoded PNGs. Finish downloads before closing the studio.

**Program recording** on Live stage records the clean mixed master at its current dimensions with up to 30 frames per second. Start it, perform, then choose **Stop and save**. It includes cue transitions and blackout. Select a local track or microphone before checking **Include selected audio input**. The browser chooses the available WebM or MP4 encoder. For the timed response to live microphones or cameras use this recording workflow. The offline queue needs saved media for its input.

**Export artwork** writes a portable native composition. **Export show** includes the scene library, sources, cue timings, master format, output crops and projector calibration. Keep original video clips with the show and relink them on a new machine. The workspace and its draft are saved separately to this browser when storage is available. Export before moving machines or clearing site data.

The supplied **Twin Arch** example is a three-cue show with a Dual HD master and two projector crops with 12% overlap. Download the example, then choose Open show. In Projection, calibrate each output for the installation. [Download Twin Arch](../examples/twin-arch.eidolarium.json)

## Render a music video

Open **Animation render queue**, choose **Choose song…** and pick an audio file. Set the long edge and frame rate. **From** and **To** count seconds into the song; leave **To** empty for the whole song. **Queue music video** renders each frame at a fixed time while the song is analyzed at that same instant, using the analysis settings from *Settings › Audio analysis*. Feedback and simulations evolve from the start of the song, even when the range starts later. The result is a WebM file with VP9 (or VP8) video and Opus sound, up to 15 minutes long. It needs a browser with WebCodecs encoding, such as Chrome or Edge.

## Line art and 3D objects

Two layer types turn drawings, words and models into moving pictures.

**Line art** draws text, an SVG, or the outlines traced from a picture. Lines can appear all at once, draw themselves in and out (over time or with the beat), or run round as a light. **Outlines of the layers below** traces whatever is underneath as it moves, video and camera included, for a laser-like look; **Contour steps** and **Outline detail** set how much is traced. The drawing's own colors or two of your own can be used, with glow, echoes and wobble. An SVG is stored as plain outlines: text and linked images in it are left out, so turn text into paths first, and gradients become one color.

**3D objects and text** pushes text or a drawing out into a solid, or shows a simple shape or your own **GLB, OBJ, STL or PLY** model (up to 40,000 triangles; the shape only. For its own materials and animation use **Animated 3D model**, below). Choose matte, metal, glowing edges, glass, points, or the layers below as its surface. Turn it, swing it, twist it, burst it apart, and repeat it as a ring, row, grid or tunnel.

To use an SVG as a mask on an output, open **Projection**, choose **Paint a mask** and load the file there.

## Animated 3D models

**Animated 3D model** shows a **GLB, glTF, VRM or FBX** file with its own colors, textures and movement, for example a dancing figure from Mixamo or a character from Blender. Files up to 200 MB work. Export a glTF as one .glb file, with PNG, JPEG, WebP or KTX2 textures.

**Surrounding that lights it** takes an **.hdr or .exr** picture of a whole place, twice as wide as it is high (Poly Haven has free ones under CC0). The model is lit and mirrored by that place; **Light from** turns it round, and **Show the surrounding behind the model** makes it the backdrop too.

- **Movement:** choose one of the file's animations and run it at any speed, or let one pass take a number of beats so that it stays with the music. It can play there and back, stay on the spot while it walks, and change to the next animation every few beats with a blend.
- **Shapes:** a model with morph targets, such as a face, can move one of them with the loudness, bass, middle or treble.
- **Look:** the model's own materials, matte, metal, glowing wires, or the layers below as its surface. Turn the light and its direction as you like.
- **Place:** one figure or up to 24 in a ring, row, grid or tunnel, each a little behind the one before. **The camera in the file** uses the one saved in the model.
- **Moved by** lets you move the character yourself instead of its animations: head, face, arms and fingers follow you through the camera, and **Legs too** adds the legs once your feet are in the picture. It works with VRM characters, with skeletons like those from Mixamo, Blender or Unreal, and with faces that have named shapes such as `jawOpen` or `viseme_aa`. A running animation keeps the parts the camera can't see; choose **None: stand still** to leave everything to you. Hair and clothes that swing in other VRM programs hang still here.

## Vector animations (Lottie)

**Vector animation (Lottie)** plays the small animations that designers export from After Effects for websites and phones: `.json` and `.lottie` files up to 20 MB. They stay sharp at any size. Eidolarium plays them with its own player: shapes, pictures, words, masks, mattes, blurs and shadows. Expressions, which are small programs inside a file, are not carried out. Eidolarium brings no animations. Look at the license of a file before you show it.

- **Runs with** the clock, the beat (one pass takes as many beats as you say), each hit of the music, how loud the music is, or a slider that you or a controller moves.
- **At the end** it starts again, runs back or stays there. *Begins at*, *Ends at* and *Part* choose a piece of it. Parts come from the markers in the file.
- **Its colors** and **Its words** change what the designer chose, without opening After Effects.
- **How often** shows it once, in a row, in a ring, as tiles or mirrored, and each copy can run a little later than the one before.

Expressions, and pictures kept in other files, are left out. The editor says so when a file has them. The same files work as an [overlay](performing.md#overlays), for a logo that draws itself.

## An avatar that copies you

Choose **Avatar that copies you** under **Visual engine** and press **Enable camera**. A drawn character then turns its head, blinks, looks about, smiles and talks as you do, and shows your shoulders, arms and fingers when they are in the picture.

- **Character** has a monster, a cat, a rabbit, a robot, a ghost, a skull, an alien and a pumpkin, each painted, as lines or as glowing lines, in your colors. **Your own face** draws the points the camera finds as dots or threads.
- **My own pictures** needs no drawing skills beyond four pictures of one size: mouth shut, mouth open, eyes shut, and both. Two are enough to begin.
- **Moved by** can leave the mouth to the sound, for a singer whose microphone hides it. **Nobody** needs no camera: the character looks about by itself and speaks or sings with the music. It also takes over while nobody is in front of the camera.
- **How many people it copies** gives up to four people a character each. Arms and hands follow the first one only.
- **Shows what the face does** above 1 makes small expressions large. **Steadiness** smooths a shaky picture and makes the character a little later. **Opens the mouth** and **Smiles** can be animated or put on a knob.

The picture of the camera is read on this computer and goes nowhere. Good light on the face matters most. A saved video or an exported clip has no camera, so there the character lives by itself.

## Gaussian splats

**Gaussian splats** shows a scanned place or object as millions of soft dots. Open a **PLY, SPLAT, KSPLAT or SPZ** file from Polycam, Scaniverse, Luma, Postshot and other scanning apps. A plain colored point cloud in PLY and a laser scan in **E57** (Leica, Faro, Matterport) work too; all scans of an E57 file are put in their places and thinned evenly. The scan is repacked when it opens, to 32 bytes for each dot, and the 2 million dots that show most are kept. Colors that change with the viewing angle are left out.

Fly into the scan, turn it, light it with a lamp, tint it, wipe it in from the middle, blow it apart or let it wave. **Fine points** and **Hard dots** give it a different look. All of these can be keyframed or follow the sound. Large scans need a real graphics card: if the picture stutters, use a smaller scan.

## Web pages

**Web page** shows any site as a layer: a sponsor's page, a chat box, a scoreboard, a dashboard, or a page you made for the show. Type its address and it appears in the small picture, where you can click, scroll and type to sign in, close a cookie notice or open a menu.

- **See-through** leaves out the page's paper, so overlays made for streaming (chat boxes, alerts, lower thirds) lie over the picture.
- **Close-up** fills the layer with a part of the page. **Scroll the page from here** hands scrolling to a slider that can be keyframed.
- **Extra page style (CSS)** hides or changes parts of the page. **Load again every** keeps a dashboard fresh.
- **Tell the page about the music** sends your own page an `eidolarium` event many times a second:

```js
addEventListener('eidolarium', (e) => {
  const { level, bass, mid, treble, hit, beat } = e.detail; // 0 to 1; beat counts up
});
```

The computer that runs `launch.py` opens the page in Chrome, Edge or Chromium, without a window and with a profile of its own, so you sign in there once. Set `EIDOLARIUM_BROWSER` to use another browser. Pages play without sound. Some sites, mostly paid video services, refuse to be shown this way. For Docker see [Web pages in Docker](docker-unraid.md#web-pages-in-docker).

A saved show keeps the page's address and settings, not your sign-in. A page is drawn live, so an offline render uses whatever the page shows at that moment.

## Wall illusions

The **ISF shader** layer has starters that make a flat wall look deep: **blocks push out of the wall**, **the wall opens**, **a turning room** and **hollow boxes**, up to eight in one to three rows, where each box has its own vanishing point to drag. Put one on a mapped surface and move **Where the viewer stands** to the spot most of the audience sees it from. **Marbling to stir** and **Beams in haze** are there too.

## Patches: a look from blocks and wires

The **Patch** layer builds a picture by wiring blocks together. Pick an example or **Add a block**, then press the dot on the right of one block and the dot of an input on another, or drag between them. A picture can feed a number (its brightness is used) and a number can feed a picture (as gray).

- **Pictures:** the layers below, the frame before (for trails), a color or a gradient.
- **Shapes:** stripes, shapes with any number of corners, clouds, cells, sound bars.
- **Bend:** move, turn, zoom, kaleidoscope, repeat, ripples, swirl, big pixels, a tunnel, or **Push by**, which shifts a picture where another one is bright.
- **Color** and **Mix:** color by brightness, turn hues, outlines, blur, and the usual blends.
- **Numbers:** time, sound, waves and sums. Link them to any number input, so size can follow the bass or the angle can follow time.

Press ☆ beside a value to make it a control of the layer: it then appears on the Live stage, can be keyframed, and can be driven by MIDI, sound or live data. **Copy as ISF** gives the patch as a shader for the ISF layer or another program.
