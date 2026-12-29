# Calibrate an irregular surface

Set up the master resolution, source crops and projector windows or network receivers first. Select the output to calibrate. Enable **Calibration grid** and select a pattern under **Surface calibration**. Pattern choice is per output. Blackout overrides all five patterns.

**Output routing** lists every virtual output, its crop size and top-left origin in master pixels, its four-corner or mesh calibration, polygon mask count, and local window status. The selected output is highlighted. Crop pixels are rounded to the nearest master-pixel boundary. A saved output can have a closed local window. Network receiver status appears in **Network projectors**. Confirm physical display placement on the extended desktop.

For a vertical stack or an irregular wall, choose **Arrangement → Custom wall**. Set **Columns** and **Rows**, then choose the number of **Outputs**. The preview numbers the occupied cells from left to right, starting at the top. For five projectors in two rows, use three columns, two rows and five outputs. Output 5 receives the middle cell of the lower row. Its right edge stays bright because the cell beside it is empty. For a vertical stack of five, use one column and five rows.

Set **Tile overlap %** and click **Apply layout**. Adjacent occupied tiles receive matching source overlap and edge feather. The master region behind an empty cell has no route. Applying a new arrangement recalculates the source crops and blend edges, retains perspective, mesh, masks and colour by output number, and closes surplus routes. Export the show to keep the arrangement and any later manual crop or feather adjustments. Local windows and network receivers use the same numbered routes.

1. **Set perspective.** Choose **Perspective corners**. Aim the projector and align the projected frame using the four corner handles.
2. **Shape the surface.** Choose **Mesh warp** and click **Enable mesh**. The grid starts with three horizontal and three vertical nodes. Increase **Horizontal nodes** for a wide arch or **Vertical nodes** for a tall column, then click **Resize mesh**. Each axis accepts 2 to 33 nodes, including its endpoints. A five-by-three mesh has four horizontal divisions and two vertical divisions. Drag the nodes to align the image with the surface. Select a row and column and enter X or Y percentages for a measured adjustment.
   **Bend** curves the whole mesh in one step for curved walls and domed props: *Arc* bows the top and bottom edges, *Arc sideways* bows the sides and *Bulge* pushes the middle out (a negative amount pulls it in). Set **Amount %** and click **Bend mesh**; bends add up, and **Reset mesh** starts again. Corner pins, mesh nodes and mask points snap to the output edges, the centre lines and the other points as you drag them close; hold Alt to place a point freely.
   **Auto-calibrate with a camera** builds the mesh for you. Open the output's window on the projector, point a webcam (or a phone shared as a webcam) at the wall so it sees the whole projected area, dim the room and click **Start**. The projector shows 38 black-and-white stripe patterns (Grey code) while the camera watches; keep it still. Raise **Wait per pattern** if the camera is slow to adjust. Afterwards the camera picture appears with the area it saw the projector tinted green. Drag the four corners to where the image should sit (the corners of a screen, a wall panel or a prop) and click **Apply warp**: the content then looks square from the camera's position, so put the camera where the audience sits. **Whole projected area** puts the corners back. The result is an ordinary mesh: fine-tune it with Mesh warp, and Undo reverses it.
3. **Mask the edges.** Choose **Masks**, click **Add mask**, and place the vertices. Use **Exclude area** for an obstruction or doorway. **Include area** reveals only the union of the included polygons. Exclusions take precedence. Insert a point between the selected vertex and the next one, or remove a selected vertex. Each output supports up to four simple polygons with three to twelve vertices each. Set **Shape** to **Circle or ellipse** to fill the four-corner frame of the mask with an ellipse that follows the wall's keystone, or **Smooth curve** to draw a rounded outline through the vertices. **Soft edge %** blurs the mask edge by up to 25 % of the output width. **Rounded rectangle** fills the frame with rounded corners; set **Corner radius %** (0 to 50 % of the frame).
4. **Blend and match colour.** Match source-region overlap to the physical overlap, then taper the inside edges. Use the white field to compare brightness, the grey ramp to match midtones, and the colour bars to adjust red, green and blue gains. Gamma above 1 brightens midtones. The checkerboard highlights geometric discontinuities. Switch off the test pattern and inspect the actual show at installation brightness.
5. **Save and restore.** Export the show to retain mesh dimensions and positions, masks, colour adjustments, selected pattern, source crop and corner pins. Clearing **Enable mesh** temporarily returns to four-corner projection and preserves the saved nodes. A version 1 show with nine mesh points opens as three by three. Outputs without mesh data start in four-corner mode.

**Resize mesh** samples the current warp at the new node positions. Corners and nodes at coincident grid positions keep their calibration. A coarser grid or a change in spacing can smooth local bends. The editor keeps the current grid if a resize would fold a triangle or cross the outside boundary. **Reset mesh** straightens all nodes at the current size. Export the show before resampling if you want to revisit a detailed alignment later.

Mask vertices use normalized coordinates on the output plane after mesh deformation. Corner perspective applies to the whole plane. Brightness, gamma and channel gains use the browser compositor’s colour-transfer filter. They adjust emitted pixel values and do not measure projector output. The linear triangle mesh approximates a curved surface. Calibrate the physical wall and confirm performance at native resolution with all devices active.

Preview, local projector windows and network receivers use the same triangular mapping. A deformed two-by-two mesh draws two triangles per frame. A deformed seven-by-seven mesh draws 72. Meshes with more than 36 cells, and smooth meshes, are drawn with WebGL instead, so a 33-by-33 mesh costs about the same as a small one. The renderer skips deformation while all nodes remain at their original positions. Higher densities can increase the rendering cost at each output. Chromium checks measured a shifted colour boundary in a five-by-three projector window and in a seven-by-five WebRTC receiver on the same Mac. Test frame timing and alignment on the installation hardware.

Resolume’s output transformation documentation describes four-corner perspective, point-grid warping, masks and colour correction for intensity matching. Its edge-blending guide explains the physical alignment and source-region overlap that precede feathering. [Output transformation](https://resolume.com/support/en/output-transformation) · [Edge blending](https://resolume.com/support/en/edge-blending)

Isadora’s shipped IzzyMap Editor has independent horizontal and vertical grid divisions. Eidolarium exposes each axis as a node count so an operator can match the mesh density to the surface. [IzzyMap](https://support.troikatronix.com/support/solutions/articles/13000014931-getting-started-with-projection-mapping-in-isadora)


## Walls of screens

Screens in a wall have frames round their pictures. Open **Room for the frames between screens** under *Installation layout*, type the size of one screen's picture and the gaps to the next, in millimetres, and press **Apply layout**. The picture then goes on behind the frames, so a line that crosses the wall stays straight. The note under the fields gives the shape of the whole wall: set the program to it to keep circles round. There is no overlap in such a wall.

## Find screens by a photo

A group of laptops, tablets, monitors or TVs can show one picture together, however they stand or hang.

1. Choose a layout with one output for each screen, for example **Custom** with the right count. Open every output full screen: in windows on this computer, or on other computers and tablets as network receivers.
2. On the **Projection** page, open **Find screens by a photo** and press **Show the marks**. Each screen shows two squares and its number.
3. Take one photo with all screens in it and open it with **Open the photo…**, or press **Look with a camera** and hold a webcam so that it sees all of them. A photo from the side is fine; avoid reflections and very short distances.
4. The drawing shows where each screen lies on the picture. **Give each screen its part** applies it. Undo brings the old layout back.

Screens may have different sizes and may be turned: a tilted tablet shows the picture upright. They should face roughly the same way. When they don't, the studio says that the sizes are a guess.

## LED walls

**LED wall: cables, power and strips** plans a wall of LED panels, and fits the picture to the processor that feeds it. The plan is saved with the show.

1. Type how many panels there are and how many pixels each one has. Choose the corner where the cable starts, seen from the front, and which way it runs.
2. The drawing shows each panel with its port and its place on the cable: `2.5` is the fifth panel on port 2. A port takes 650,000 pixels, the usual figure for 8 bits at 60 frames a second. Type what your processor's manual says if it is less.
3. The line below gives the ports, the power, the breakers and the weight. **Use of a breaker** keeps a reserve. **Ports and breakers** lists each one. The figures are a sum of what you typed, so let an electrician check the supply.
4. **Show the wiring on the selected output** puts the drawing on the real wall. A panel in the wrong place, or turned round, shows at once.
5. A long wall is often wider than the picture the processor takes. Type that picture's size and press **Put the strips on the selected output**: the wall is cut into strips that lie under each other in the picture, with nothing between them. **One strip for each line of panels on a port** suits processors that place each port by itself. Set the processor to the same places. They are in the panel list, and as **Surfaces** of the output.

Set the program to the size of the wall and open the output full screen at the processor's size, so that pixels are not scaled.

## Fine warp editing

- **Smooth curves** draws the mesh as a smooth surface through its nodes instead of flat triangles, so a curved wall needs fewer nodes.
- **Soft radius %** makes nearby nodes follow the one you drag, less the farther away they are.
- Shift-click selects several points, and **Select row** and **Select column** pick a whole line of them. Dragging one moves them all.
- Hold Ctrl (Cmd on a Mac) while dragging to move at a tenth of the speed. Alt ignores snapping. A 4× close-up shows the picture around the point.
- **Edit on preview → Warp brush** pushes the picture like a finger on wet paint. It turns the mesh into a smooth 17 × 17 one if it was coarser.
- **Edit on preview → Paint a mask** hides or shows areas with a soft brush. The mask is kept in the show as a small greyscale picture (white shows, black hides). Save it as a PNG to finish it in a paint program, then load it back.
- **Follows the warp** on a mask cuts it before the mesh bends the picture. Leave it off to mask fixed places on the wall.

## Surfaces inside one output

One projector often lights several things: windows, a screen, a row of boxes. Under **Surfaces**, add up to 64 shapes to an output. Each has its own corners, its own part of the program or its own media, and its own look. With no surfaces, the output shows its source region as before. **Show the program behind** keeps that picture under the shapes.

**Make them.** Choose a shape and click **Add surface**, or drop photos and videos on the preview: each lands as a surface with its own proportions, or fills the surface under the pointer. **Draw on the preview** is a pen: click for sharp points, drag for curves, and double-click or press Enter to finish. Choose *Line* first to draw an open line.

**Edit them.** Drag a surface to move it, or a corner to pin it. Shift-click or drag round several to select them, then use the blue handles to scale (Shift keeps the proportions, Alt scales from the middle) and turn (Shift steps by 15 degrees). Arrow keys nudge by one pixel, Shift by ten, Alt by a tenth. On a drawn shape, double-click a side to add a point, or a point to make it curved or sharp. Settings apply to everything selected. **Mirror the picture** swaps left and right inside a surface, for a screen seen from behind or in a sheet of glass.

| Setting | What it does |
| --- | --- |
| Shows | The program, one colour, or its own media. Several items play in turn: set **Change every (s)**, and **Shuffle** for a new order each round. One full-size surface with a playlist gives an output its own show |
| Left, Top, Width, Height | The part of the picture used. **Use its place** takes the part of the program under the surface |
| Fit, Slide, Zoom, Turn | How the picture sits in the shape, without moving the shape |
| Curves and edges | Corner radius, soft edge, a curved-wall look, bulge, and a bow for each edge |
| Outline | A line round the shape: steady, draw on, a runner, marching dashes or a pulse, timed in beats |
| Group | Surfaces with the same group name can span one picture, or chase, ripple, build up, pulse or light at random on the beat |
| Arrange | Align, equal gaps, split into columns and rows, copy in a row, ring or fan, mirror, turn and scale |
| Copies | With **They follow each other** ticked, changing or moving one copy changes them all. **Change the set** makes another number or spacing of them, and **Make them separate** ends it. Each copy can keep its own part of the picture |

**Preview without effects** shows every surface steadily while you line things up. The projectors keep playing the effects. To reveal video with a brush, use **Paint a mask**, **Invert** it, then paint with **Show again**.

Surfaces are saved with the show and can be undone. They need WebGL. A network receiver draws them too, but it only has the videos stored in its own browser; the program, colours and pictures always work.

### Map from a camera or photo

Under **Surfaces**, open **Map from a camera or photo** to turn real objects into surfaces.

1. Open the output on the projector.
2. **Take a camera picture** shows four dots, finds them, then lights the wall white and takes the picture. Or choose **Show the dots**, photograph the wall, **Load a photo** and drag 1 to 4 onto the dots yourself, then choose **Dots are lined up**.
3. Click things in the picture to pick them by colour, or use **Find shapes** for bright areas, dark areas or areas inside outlines. Click a pick to leave it out.
   **Ask the AI model** sends the picture to the language model in *Settings › AI assistants* and picks what it suggests, with names: walls, windows, doors, steps. Type what you want under **Only these**, such as *windows and the door*. The model has to be one that can see pictures (in Ollama for example a *vision* model). Its corners are a start, not exact; move them afterwards.
4. **Make surfaces** places them where the projector hits the objects. Fine-tune them on the preview.

The four dots work for one flat wall. Objects well in front of it or behind it land a little off, because the camera sees them from another angle; put the camera close to the projector lens to keep that small.

**Follow the camera** makes a surface move with a printed marker (**Print markers**) or with a person's head, hands or body. Line the camera up as above, choose what to follow, put it where the surface should be and choose **Attach here**. **Turn and scale too** also follows a marker's angle and size. More smoothing is steadier but later. When the camera loses the target, the surface waits where it was. The camera must stay where it was when you lined it up. The browser window of the stage does the tracking, so receivers show surfaces where they were placed.

## 3D models

For a box, column, stage set or building model, open **3D model** on the Projection page.

1. Choose a simple shape and type its size, or open a GLB, OBJ, STL or PLY file. Set the file's units and up axis first. Files with more than 40,000 triangles need simplifying in a 3D program. Blender turns FBX and DAE files into one of these. Laser scans open too: E57, LAS, PLY without faces, and text files with x, y and z on each line (PTS, XYZ). They are drawn as points and thinned to 40,000.
2. Open the output on the projector. Click a corner on the grey model, then drag its numbered point on the output preview until it sits on the same corner of the real object. After four corners the picture snaps onto the object. Six or more, not all on one flat side, also work out the lens shift.
3. Each corner shows how many pixels it is off. One large number usually means the wrong corner; all of them large means the size is wrong.

| Picture | How it lies on the object |
| --- | --- |
| From the front | As a slide shone from the front |
| One picture on each face | Every wall or step shows the whole picture; round sides are wrapped |
| Wrapped round | Once round the object |
| The model's own texture layout | As painted in the 3D program |
| Right for one viewer | Looks flat and undistorted from the viewer's place. With **Follow the head** the picture follows them: enter how many metres wide the camera sees at their distance |
| Domemaster | A round fulldome picture on a dome |
| As a mask only | The plain picture, only where the object is |

**Look** adds glowing edges, keeps the picture near the edges, on the tops or on the sides, or sends a band of light up the object on the beat. Corner pins, warp, masks and blends still apply on top, for small corrections. An output with a 3D model does not show its surfaces.

**Shrink-wrap a sheet onto it** makes a scan or a complicated model usable as a screen: a sheet falls onto it like cloth, from the front or from all around, and the picture lies on the sheet. *Squares along the longer side* sets how closely it follows; *Close gaps* fills holes in the scan but not the outside. A big scan is read with up to 400,000 points for this while the page stays open; after reopening the show only the 40,000 saved ones are used. Cut a scan of a whole building down to the front you light first.

**Dome through a mirror ball** is for one projector that shines on a mirror ball, or a quarter of one, at the edge of a dome. Type the sizes and places in metres and choose **Set up the mirror**; the output then shows the domemaster so that it is right on the dome. Aim the projector so that the drawn mirror covers the real one, then correct with the corner pins and the warp. The brightness is not evened out. This was checked by calculation, not with a real mirror.

**Ring of dome projectors** sets one output per projector round a dome, each lighting its own slice and blending into its neighbours. Use a square domemaster as the program. The coverage figure assumes 16:10 projectors aimed 40 degrees up; line each one up afterwards by matching corners or with its warp. This was checked by calculation and in the preview, not on a real dome.

## Output options

These settings belong to the selected output and are saved with the show.

- **Rotate** turns the picture by 90, 180 or 270 degrees, for projectors and screens mounted on their side.
- **Frame rate cap** draws this output less often, to spare the graphics card. **Delay (frames)** holds it back by up to 12 frames to line it up with a slower projector or receiver. Local previews are never delayed.
- **Blend** sets the display gamma the edge fades assume (2.2 by default) and how steep they are. Both sides of an overlap need the same values: **Use on all outputs** copies them. To check a blend, choose the **White field** pattern and turn on the calibration grid; the wall should look evenly lit.
- **Black level %** lifts the black outside the overlaps to match the glow of two projectors inside them. Dim the room, show black, and raise it until the bands disappear.
- **Colour LUT** loads a 1D or 3D `.cube` file. Tables larger than 33 points a side are resampled to 33.
- **Guides** and **Reference photo** help you draw shapes and are never projected. The photo stays in this browser.
- **Show the outline on the projector** draws the shape being edited, with a crosshair through the active point, on the open output window.
- The small picture under **Source region** shows every output's area on the master. Drag one to move it, or its corner to resize it. It snaps to halves, thirds and quarters; Alt places it freely.

### Warp and layout files

| File | Saves | Opens |
| --- | --- | --- |
| Warp mesh (`.data`, Paul Bourke's format) | The selected output's whole warp | Rectangular meshes (type 2), onto the selected output |
| MPCDI (`.mpcdi`, 2D media profile) | Every output's source region, warp and blend picture | Source regions and warps. Alpha and colour files inside are not used |
| Blend and masks (`.png`) | The selected output's fades and masks | Load it with **Paint a mask → Load PNG** |
| Layout table (`.csv`) | Source regions, corners, blend widths and rotation | The same columns, in any order; missing ones keep their value |

An opened warp becomes a 17 × 17 mesh and replaces the output's corners and mesh. Undo brings the old one back. The files round-trip through Eidolarium in the automatic tests. They have not been checked against a media server yet, so compare a test grid before relying on one.

On a network receiver, **Hold the last picture if the signal is lost** keeps the last frame up instead of going black. A blackout from the stage still blanks it. The setting is kept on the receiver.

To correct the picture at a receiver without touching the show, press **N** while projecting. Arrow keys move the whole picture, 1 to 4 pick a corner (Shift for 10 pixels, Alt for a tenth), R resets and N ends. Corrections stay on that computer, on top of what the stage sends. **Corrections at this projector** on the pairing page saves and loads them as a file.

**Undo** and **Redo** at the top of the Projection page step back and forward through the last 50 mapping changes: layouts, corners, masks, crops, blends and output settings. Ctrl+Z (Cmd+Z on a Mac) undoes and Ctrl+Shift+Z or Ctrl+Y redoes while the Projection page is showing and no text box has focus. Choosing which output to edit is not an undo step.
## Cast an output to a TV

Under **Network projectors**, select an output and choose **Cast selected output…**. Pick a Chromecast, a TV with Google Cast, or a display that is attached and not mirrored. The browser opens the picture there with the output's crop, mapping and stream settings, and no pairing codes are needed. **Disconnect** ends it.

Casting needs Chrome or Edge on a computer, with the studio opened at localhost or over HTTPS. For a Chromecast the browser draws the output on the studio computer and sends it on as video, so expect a delay of up to a second or so: good for a lobby screen, not for one picture across several projectors. Use a cable or a receiver computer for those.

Casting was checked with a second browser window in place of the TV. It has not been tried with a real Chromecast.

## Sixteen-output software check

The 4 × 4 layout was exercised with sixteen independent Chromium output windows. The stage rendered two successive source patterns and sampled three positions per window per pattern. All 96 RGB samples matched the intended route. Switching back to a single projector closed the fifteen surplus windows. The test uses a 1280 × 720 master and 256 × 144 receiver windows. Run `node tests/sixteen-outputs-smoke.cjs` with the local studio open to repeat it.

## Plan the rig

Open **Plan the rig** at the bottom of the Projection page before you hang anything. Enter the screen size, the height of its bottom edge, the screen gain, how much room light falls on the screen (in lux) and where the audience sits. Then add projectors. Each one has a lens class with its zoom range and lens shift limits, a resolution, its lumens, how many units are stacked at that spot and a lamp brightness percentage for older lamps.

The front view draws the screen and every projected image. Colour it by projector, brightness, pixel density, audience acuity or overlap. Brightness counts only the brightest projector in an overlap, as an edge blend does. Audience acuity compares each pixel with what the eye can resolve from the audience position (about one arcminute): blue pixels are finer than anyone there can see, green is right, and red pixels are large enough to see. The top view shows each throw from above. A lens marker turns amber when its zoom or shift is in the last tenth of its range and red beyond it.

The summary lists screen coverage, overlap, the darkest covered spot in lux and nits, contrast against the room light (aim for 5:1 at least, 10:1 or more is better), the lowest pixel density and the largest pixel as seen from the audience. **Fill the screen width** moves the selected projector so its image spans the screen and is centred. **Make blended row** replaces the projectors with a row of copies of the selected one, spaced to cover the screen width with the overlap you choose. **Export projector list (CSV)** saves the positions, lenses and figures for a rigging sheet. The plan is saved with the show.

Every number field in the plan accepts sums: type `40+40`, `*2` to double the current value, `/2` to halve it or `+-0.5` to take 0.5 off. Scroll over a focused field to step it, and hold Shift for finer steps.

The lens classes are generic. Check the real projector's throw and lens shift chart before you rig.

The flat sum covers one screen that every projector faces squarely. For slanted or curved surfaces, shadows, fold mirrors, trusses and a view from any seat, choose **Open as a 3D room** and go on with [Plan a room in 3D](plan.md).
