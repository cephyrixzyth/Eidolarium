# Shaders and reaction diffusion

## Author a shader

Create an **ISF shader** layer. The Feedback ink starter renders a luminous curve into a named persistent buffer and samples the prior frame to make its trail. The Kaleidoscope starter uses the composed image from lower visible layers. For the filter, add a scene underneath, choose Normal blending on the shader layer, and change the fold count.

The source editor accepts a JSON metadata comment followed by the fragment body. Apply the source to compile both metadata and GLSL. The editor builds controls for declared numeric, Boolean, point and color inputs. Float inputs also appear in the workshop timeline. A shader that does not compile lists its errors under the text, and the last working version stays in the draft and on screen. A working show remains live during editing.

### While you edit

- **Apply while typing** compiles shortly after each change. Feedback buffers, time and simulations carry on through an edit; **Clear feedback history** starts them over. Ctrl+Enter applies at once.
- Click an error to go to its line.
- With the caret in a number, use the **Value at the caret** box or slider, or Alt+Up and Alt+Down (with Shift, ten times as far). In a `vec3` or `vec4` of values from 0 to 1, a colour picker appears.
- Names that finish the word you are typing are listed below the text; Ctrl+Space takes the first.
- **Helper** inserts a ready function (noise, clouds, palettes, shapes, a kaleidoscope fold, beat and frequency-band levels) together with whatever it needs. **Type it out** writes it letter by letter.
- Hold the pointer over the preview to read a pixel's colour, and use **‹** and **›** under it to go one frame at a time.

### Live coding

Press **Take live**, then tick **Edits go live at once**: each edit that compiles changes the scene on the program without a restart, and one that does not is left out. Add a **Live code** overlay on the Live stage to draw the code over the picture, following the caret.

### Record the typing and play it back

Press **Record typing**, write and apply as usual, then press **Stop recording**. The layer keeps every keystroke with its timing, and **Replay with the scene** plays it from the start of the scene: the picture changes at each point where you applied the code, and the **Live code** overlay shows the letters appear. **Repeat** starts it over, **Shorten pauses** leaves no pause longer than a second and a half, and **Speed** runs from a quarter to eight times. It follows the scene's own clock, so give the scene at least the length shown. Offline renders play it too.

Applying an edit by hand turns the replay off, so you see your change. **Remove recording** keeps the code as it is.

### Drag a shader's points

A shader with point inputs, such as vanishing points or where the viewer stands, shows **Drag the points**: a small pad with a numbered dot for each. Drag a dot, or select it and use the arrow keys (with Shift, ten times as far).

### Live code in short chains

The source box of the **ISF shader** layer also takes chained code: a picture, then steps that change it, one after the other.

```
osc(12, 0.1, 0.15)
  .rotate(0.1)
  .modulate(noise(3), 0.2 + bass * 0.3)
  .kaleid([3, 4, 6, 8])
  .out()
```

Pick one of the **Chained code** starters, tick **Apply while typing** and change a number. **Live code in short chains** above the source lists every step with its values. A chain begins with `osc`, `noise`, `voronoi`, `shape`, `gradient`, `solid`, `spectrum`, `src(last)` (the picture one frame ago, for feedback) or `src(below)` (the layer under this one). Give a picture a name with `let`, and use it inside `add`, `blend`, `mask` or `modulate`. The last line is what you see.

- A value can be a sum with `time`, `bass`, `mid`, `high`, `level`, `beat`, `bar`, `bpm` or `hit` in it.
- A list such as `[2, 4, 8]` steps on every beat.
- `knob("Glow", 0.5, 0, 1)` makes a control of the layer: a name, where it starts, its lowest and its highest value. Keyframes, MIDI and sound can move it.

A mistake names its line and leaves the last good picture running. The code becomes a normal shader, so it can go live, be exported, and be saved with **Download .fs** for other programs.

The names follow the habits of [Hydra](https://hydra.ojack.xyz), but the language is Eidolarium's own and smaller: there is one output, and code is read as numbers and steps, not run as JavaScript. To play a real Hydra or Strudel session in the show, add a **Web page** layer with its address. Both are separate free programs under their own licence and are not part of Eidolarium.

### Shaders from elsewhere

Paste or import code from Shadertoy, GLSL Sandbox, The Book of Shaders or Bonzomatic, or any ISF 2 file, and it is turned into ISF. Mouse input becomes a point control, Bonzomatic's spectrum follows the stage's audio, and its texture images are black. Keep the author's credit and follow their licence.

The WebGL 2 renderer supports five full-resolution passes, including the final output pass, up to 24 inputs, and up to twelve sampled textures. A named TARGET creates a pair of RGBA8 textures. PERSISTENT retains the prior frame. Later passes see the output of completed passes in the current frame. Non-persistent targets clear on the next frame. The live shader buffer is bounded to approximately 1280 × 720 pixels. Offline stills and frame sequences evaluate the shader at the requested composition size.

A live shader layer with one pass starts at 1280 × 720 or less and grows to the size of its output, up to 3840 × 2160, while the graphics card has time to spare. All shader layers share that time, and a layer that becomes too slow steps back. Shaders that keep frames stay at 1280 × 720, because their look depends on it, and so does every shader in a browser that cannot time the graphics card. Exports always draw at full size.

Two marks on an input are Eidolarium's own. `"SPEED": true` on a float gives the shader the distance travelled so far as `<name>Time`, so turning the speed never makes the picture jump. `"SPLIT": true` on a long compiles the shader once for each value in use: a shader that draws several different pictures then starts much sooner in Chrome and Edge on Windows. While another value compiles, the picture before it stays on screen.

The supported ISF inputs are float, long, bool, color, point2D, one lower-stack image, audio and audioFFT. Audio inputs read from the stage's selected signal. The shader receives TIME, TIMEDELTA, FRAMEINDEX, PASSINDEX, RENDERSIZE, DATE and isf_FragNormCoord. The studio also supplies eidolariumAudio (bass, mid, treble, level) and eidolariumControls (intensity, scale, motion, hue). Use IMG_NORM_PIXEL, IMG_THIS_NORM_PIXEL, IMG_PIXEL or IMG_SIZE for texture reads. Per-pass size expressions, floating-point targets, imported external textures and alternate vertex shaders fall outside this implementation. [ISF specification](https://docs.isf.video/ref_json)

## Evolve a reaction-diffusion surface

Select **Reaction diffusion**. Two concentrations evolve on a regular grid using a nine-point Laplacian. The **feed** and **kill** rates control replenishment and removal. The two diffusion coefficients control how quickly each chemical spreads to its neighbors. Pick a recipe, change one coefficient, then watch several seconds of evolution.

Click the seed canvas to add discs of the second chemical. Adjust the brush size before placing a large cluster or a line of small seeds. The random seed also determines reproducible initial placements. Wrap boundaries connect opposite edges. Sealed boundaries use adjacent boundary values. Grid size changes both detail and simulation workload.

Use Density to inspect the concentration, Contours to reveal repeating bands, and Relief to highlight gradients. Set the low, middle and high colors. Key the feed or kill rate over several seconds to move between regimes, or map audio to contrast. Use the offline render queue to evolve the grid from its initial conditions for a reproducible silent clip. [Pearson's reaction-diffusion study](https://doi.org/10.1126/science.261.5118.189)

## Shaders written by a language model

The ISF shader layer in the Workshop has **Write it with AI**. Describe a picture and press **Write a new shader**, or press **Change this shader** to have the present one altered. A shader that does not compile goes back to the model with the error, up to four tries, and only a working one replaces what you have. Undo in the Workshop brings the old one back.

Choose the model under **Settings › AI assistants**: the address of any server with OpenAI-style chat, and the model's name. [Ollama](https://ollama.com) (`http://127.0.0.1:11434/v1`) and LM Studio (`http://127.0.0.1:1234/v1`) run models on this computer, so nothing leaves it. A service on the internet needs a key, and gets your description and the shader's code. This needs the launcher.

## Fluid

Choose **Fluid** under **Visual engine** for a real simulated fluid. Colour is carried along by it, curls up and thins out. The **Living Liquid** collection in the preset library is made with it.

- **Looks like** draws it as ink, as oil with gloss, as smoke, as fire or as contour lines. The first colour is the background and the others are poured in. Fire goes through all of them, from the coolest to the hottest.
- **Comes from** chooses where it is poured in: fountains, two jets that meet, a ring that turns, wandering brushes, drops, or a row in which each jet plays its own part of the spectrum. **Audio force** sets how much harder the music pushes.
- **Thickness** goes from water to syrup. **Swirls** makes it curl, **Rises or sinks** gives it weight, **Fades away** sets how soon the colour goes, and **Own currents** keeps it moving in silence. **Flows out at the top and bottom** lets flames and jets leave the picture. Without it they turn back at the edge.
- **Hand presses**, with **Hand, left to right** and **Hand, top to bottom**, is a brush that pours colour and drags the fluid along. Put the three on a pad, a knob or a phone, or automate them.
- **Pushed by the layer below** lets movement in the layer under it take the fluid along and colour it. Put a camera below for people who stir it with their hands, and turn off **Fill the background** to see them through it. **Take the colours of the layer below** pours in what the camera sees.

It needs a graphics card with WebGL 2. The simulation goes on from one moment to the next, so jumping back in time starts it again.

## Particle life

Choose **Particle life** under **Visual engine**. Dots of up to six kinds like or dislike each other, not always in return, and small creatures come out of it: cells, chains, chasers.

- **Rules** picks who likes whom: by chance, always in return, each after the next, snakes, cells with a core, or your own table. **Other rules by chance** gives another world. The table shows what each kind makes of the others, from 1 (follows) to −1 (flees); change a number and the table becomes your own.
- **How far they see**, **Strength**, **Resistance** and **Room they keep** decide how lively and how dense it gets. **Friendlier or shyer** moves the whole table and is a good one to animate.
- Bass makes the forces stronger and a beat shakes everything. **Hand draws in** pulls the dots to a point, and below 0 drives them away.

The edges join, so what leaves on the right comes in on the left. 4,000 dots that see far need a fast computer.

## Shapes that grow from rules

Choose **Shapes that grow from rules** under **Visual engine** for trees, ferns, spirals, ornaments and curves that grow from a few lines of text. Start from an **Example** and change it: the picture follows as soon as the rules make sense, and a message says what is wrong until then.

**Drawing rules** say what a shape is made of. This is a tree that ends by itself, because every copy is smaller:

```
start TREE
rule TREE 10 {
  LINE { s 0.2 1 }
  TREE { y 1 s 0.96 r 3 }
}
rule TREE 3 {
  LINE { s 0.2 1 }
  TREE { y 1 r 25 s 0.8 }
  TREE { y 1 r -25 s 0.8 }
}
```

- The shapes are `SQUARE`, `CIRCLE`, `TRIANGLE`, `HEXAGON`, `STAR`, `RING`, `LEAF` and `LINE`. A line and a leaf stand on their foot; the others lie around their middle.
- Two rules with one name are alternatives. The number after the name says how often each is taken.
- Between the brackets: `x` and `y` move, `r` turns in degrees, `s` sizes (one number, or width and height), `skew`, `flip` mirrors along an angle, `hue`, `sat`, `b` (brightness) and `a` (see-through) change the colour, and `z` puts it in front or behind. Sums need round brackets: `r (360/7)`, `x (rand(-1, 1))`.
- `6* { r 60 } PETAL { y 1 }` draws six petals, each turned 60 degrees further. `background { b -1 }` sets the paper.
- Files ending in `.cfdg` that use only such plain rules can be pasted in.

**Letter rules** rewrite a line of letters again and again; then a pen walks along it. They are recognised by the arrow:

```
start X
angle 24
steps 6
X 3 -> F[+X]F[-X]+XO
X 1 -> F[-X]FXL
F -> FF
```

`F` and `G` draw a step, `f` steps without drawing, `+` and `-` turn, `|` turns back, `[` and `]` remember a place and return to it, `L` puts a leaf, `O` a blossom, `!` makes the line thinner and `'` moves the colour on. Other letters only stand for something in a rule. `thin 0.7` and `short 0.9` make each branch thinner and shorter.

**Growing** lets it grow once, again and again with another chance each time, anew on loud beats, or as far as the music is loud. Bass strengthens the wind. **How far it has grown** can be animated too.

## Displays of the sound

Choose **Displays of the sound** under **Visual engine** to show the music as an instrument does. It works as a picture of its own or as a small display on top of another layer.

- **Columns**, small lamps, a curve, or columns in a ring show low to high notes. **Peaks stay** keeps the highest point for a moment; **From the low notes** and **Up to the high notes** choose the part of the sound.
- **Mountains** and the **Spectrogram** show the last seconds as well as this moment.
- **Stereo scope** draws left against right. A sound in the middle stands upright, a wide one opens up. The bar below shows how alike the two sides are: near -1 they cancel each other out on one speaker.
- **Needle meters** and **Level meters** show left and right in decibels, **Display of a hi-fi** adds the key and the chord, and **Names of the notes** lights up what is being played.

Stereo works with every live source and in a video export with a song.

## Weather and sky

Choose **Weather and sky** under **Visual engine** for fireworks, snow, rain, lightning, northern lights, clouds, a sea at the horizon, embers, falling leaves, fog, or star trails. Each starts with colours that suit it.

- **Height of the ground or horizon** says where rain splashes, where lightning strikes, where the sea begins, and round which point the stars turn. Line it up with a ledge or a roof of the building.
- **Sky behind it** at 0% leaves the background empty, so that snow or fireworks fall over another layer.
- **Audio response:** a beat fires a firework or a bolt right on the hit; the loudness feeds the rain, the embers and the lights in the sky.

For the sky as it really stands over a place, see [The real sky](#the-real-sky).

## Mathematical shapes

Choose **Mathematical shapes** under **Visual engine**:

- **Strange attractor:** nine systems drawn with up to 150,000 points that keep flowing. **First shape number** bends the system itself, so animate it slowly.
- **Wallpaper pattern:** all 17 ways a pattern can repeat over a plane, from footsteps to snowflakes. **Chance** draws another one of the same kind.
- **Sand on a singing plate:** sand gathers where the plate stands still, and one figure melts into the next.
- **Electron round an atom:** the cloud of a hydrogen atom. **First shape number** mixes in a second state, and the cloud swings between the two.
- **Complex function in colour:** the colour is the direction and the steps are the size of a function whose zeros and poles wander.
- **Pendulum drawing:** the figure a pen draws on a swinging table.

## Games of cells

Choose **Games of cells** under **Visual engine**:

- **Game of Life and its rules:** twelve rules, or your own written as `B3/S23` (born with three neighbours, stays with two or three). A third number, as in `B2/S345/4`, lets cells fade through that many states. A beat throws new cells in.
- **Rules on a line:** the 256 simplest rules, one new line at a time. Try 30, 90 and 110.
- **Falling sand and water** pours from the place you choose. Link **Where it pours** to a hand or a fader.
- **Slime mould:** up to 40,000 walkers that follow their own trail and build a net of paths.

**Words in it** become walls for the sand, the first cells of the Game of Life, or the start of the slime mould. When nothing much happens any more, the world begins again.

## Spotlight patterns

Choose **Spotlight patterns (gobos)** under **Visual engine** to use a projector as a row of moving spotlights that throw a pattern: leaves, window blinds, a church window, water, stars, snowflakes and more.

- **Your own pattern:** draw on the round picture; copies around the middle and a mirror turn a few lines into a pattern. Or type words, or choose a picture whose bright parts let the light through. **Save as a picture** gives a black and white PNG, 2048 points wide, for a gobo made of glass or steel.
- **Light:** turning, focus, iris, a soft edge, and the coloured edges of a simple lens. **Stretched** makes the light fall at an angle, as on a floor.
- **A second wheel** in front of the first gives water, fire and moving leaves when the two turn against each other and one is out of focus.
- **Prism** shows up to nine copies in a ring or a line, and turns them.
- **Lights** stand in a row, in a circle or in rows, up to twelve, and swing in circles, eights, from side to side, or to another place on loud beats. **One after the other** makes the swing run along the row.
- **Changes** puts in the next pattern on loud beats or every 8 seconds.

Project on a dark wall or into haze. Black stays black, so only the pattern lights the room.

## A face that sings

Choose **A face that sings** under **Visual engine** to give a wall, a pumpkin or a whole house a mouth that forms the words of the song.

- **The mouth follows** the words when they are known: timed lyrics under *Text and lyrics* that follow the song, a karaoke song, or a line you show by hand. Without words it follows the sound. With **The lines below** it says its own text again and again; that also works in a video export.
- **It sings** every line, one voice of a duet, or every other line. With two layers, two faces take turns.
- **Drawn as** a cartoon, a carved pumpkin, a snowman, a skull, a robot, lines, or strings of lights. Switch off the head, eyes, nose or mouth to put each on its own window: one layer for the eyes, one for the mouth.
- **My own pictures:** with one picture, the part below **Where the jaw is cut** moves down when it sings. With a picture for each mouth, choose them all at once when their names end in the mouth: `rest`, `AI`, `E`, `O`, `U`, `WQ`, `MBP`, `FV`, `L`, `ETC`, and `shut` for a picture with the eyes shut. Missing ones use the nearest.

The mouths are worked out from how a word is written, so names and rare words can be off. English and most languages in Latin, Cyrillic or Greek letters work; for other scripts the mouth opens for every sign.

## A swarm that forms shapes

Choose **Swarm that forms shapes** to let up to 4,000 lights fly from one shape to the next, like a drone show. Write one shape a line:

- the name of a built-in shape, such as `heart`, `ball`, `galaxy`, `bird` or `ground`; **Add a shape** lists all of them,
- `picture` for the logo or picture you chose,
- anything else is written in lights, emoji too. Put a word in quotes when it is also the name of a shape: `"star"`.

**Goes on** by itself after the set times, or with the control **Shape**, which you can animate, bind to a knob or drive from the music: 0 is the first shape and 0.5 is halfway to the second. **They fly** straight, in a swirl, in a burst, one after another, falling and rising, or through a cloud. This is a picture of a drone show, not a flight plan for real drones.

## The real sky

**Scene workshop › The real sky** shows the stars as they stand over a place, now or at a moment you choose: 5,044 stars in their own colours, the 88 constellations and well-known figures, the planets, the moon with its phase, the Milky Way, and clusters and nebulae. Choose a city, press **Where this computer is**, or type degrees north and east.

- **View**: looking one way, with a direction, a height and a width, or the whole sky as a circle for a dome.
- **The sky runs** turns the sky faster than life, in hours a second. At 0 it keeps to the clock.
- **Daylight and dusk** follows the height of the sun. At 0 it is always night.
- **Star trails** leaves the way of the stars behind, like a photo with a long exposure. At 1 nothing fades.
- **Shooting stars** come more often on the nights of the real showers, from where they come in the sky, and on loud hits.
- **On the horizon** puts hills, trees or a town in front.

Positions are good to about half a degree between 1900 and 2100. The times you type are those of this computer's clock, also for a place with another time.

## Games for floor and wall

Choose **Games for floor and wall** under **Visual engine** to let people play with the picture by walking on it or touching it.

| Game | What people do |
| --- | --- |
| Pond | Steps make ripples, and the fish flee |
| Autumn leaves | Feet send the leaves flying |
| Bubbles to pop | Touch a bubble, and it bursts |
| Ball with two goals | Kick it into the other side's goal |
| Flowers | They grow where someone stands, and wither when they leave |
| Stars | They gather round each person |
| Tiles | They light up underfoot and send out rings |
| Catch the targets | Reach a target before its ring runs out. The first half counts double |
| Wipe the picture free | Rub off the frost to see the layer below |

**Who is there** sets how people are seen:

- **The camera of the studio** compares its picture with the empty floor. Turn the camera on under *Live video* first, and leave the floor empty for the first ten seconds.
- **The layer below** can hold any video. Put a depth sensor there, show it as *White shapes*, and choose **What is bright**.

A camera also sees the projected picture and takes it for people. Use a depth sensor, or an infrared camera with a filter that keeps out visible light. A camera that sees people from the side against a plain wall works too.

Set the four **corners of the floor** to where they lie in the camera's picture, so that a slanted view is straightened. **Show what it sees** draws the shapes and circles over the game while you do this, and **Smallest person or foot** leaves out small shadows.

The hand control plays as one more person, from a pad, a knob or a phone. While nobody is there for six seconds, two pretend visitors play, unless you turn that off.
