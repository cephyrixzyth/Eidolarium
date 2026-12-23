# Plan a room in 3D

The **Plan** page is a room you build before the show: screens, projectors, LED walls, trusses, lights and people, in metres. It works out what the projectors do to every surface. Nothing here changes the running show until you ask for it. The plan is saved with the show.

![The Plan page](plan-room.webp)

Plan is part of the full view. If you do not see it, choose **Full view** at the bottom of the menu.

## Start

- **Add…** puts an object in the room. **Model file…** adds a GLB, OBJ, STL or PLY model; choose its units first.
- **Start from a rider or the flat sum** reads a list of equipment, one item on each line, such as `2x 12k WUXGA projectors at 9 m`, `Screen 8 x 4.5 m`, `12 m truss at 5 m` or `8 moving heads`. It is a first guess, so check the sizes and places.
- **Start from Plan the rig** copies the flat sum on the [Projection page](projection-calibration.md#plan-the-rig).
- **Floor plan** lays a picture, a PDF page or a DXF drawing under the room. A DXF usually says how large it is. For the others, choose **Set the scale from two spots**, click two spots and type their distance. Text in a PDF is drawn in this computer's own letters. A PDF that only holds a scan must hold it as a JPEG.

## Move around

Drag to turn, right-drag to slide and scroll to come closer. **Top**, **Front** and **Side** are flat views. **Walk** puts you in the room at eye height: W, A, S and D walk, Q and E go down and up, and Shift is faster.

Click an object to select it, then drag it. Hold Shift to move it up and down. The arrow keys move it by 10 cm, or 1 cm with Shift, and Delete removes it. Every number field takes sums such as `+0.5` or `*2`.

**Measure** and **Angle** stick to corners and move with them. **Draw** makes marks on the floor. Put objects on layers to hide them together.

## Projectors

A projector has a lens with a zoom range, shift limits for each direction and, for ultra short throw, a fixed offset. The figures turn amber in the last tenth of a range and red beyond it. **Aim at…** turns it to a surface and zooms to fill it.

- **Units stacked** adds the light of up to 20 units and says whether the outer ones can still shift onto the picture.
- **New fold mirror** puts a mirror in the beam. **Fit the mirror** makes it just large enough.
- **Focus** is set for the middle of the picture unless you type a distance.
- **Catalogue** holds typical equipment by class, not one maker's data. For a real projector or LED tile, type the figures of its data sheet and choose **Keep these figures**. They stay in this browser.

## Ways to look

**Show** colours the counted surfaces: the picture itself, which projector, overlap, lux, nits, contrast against the room light, pixels per metre, pixel stretch, focus, and what a person or camera can resolve. For the measured ones you can set the ends of the scale or use a log scale. **Blends count once** counts only the brightest projector in an overlap, as an edge blend does.

Light spreads evenly over each picture and does not bounce. Real lenses are darker at the corners, and pale walls send light back to the screen, so leave some reserve.

A screen or LED wall can show what a camera in the room sees. A moving light can follow a light of the show: type its number in **Follow light number**. **Keep off the screens** lists the pan and tilt that would hit each surface.

## Hand it over

- **Flythrough**: save places to look from, play them, and make a WebM video. Chrome or Edge is needed for the video.
- **Several of it**, under an object's name, repeats it in a row, one above the other, in a fan on the spot or in a ring round the room's middle, for example eight projectors round a dome. **Give its settings to all of this kind** then keeps lens, resolution and the rest the same on all of them.
- **Lists and study**: CSV lists of projectors and LED walls, which also come back in; pictures of every view; and a PDF with a title block, the pages you choose in the order you choose, and a page of your own text.
- **To the show**: gives each projector its own output, with its part of the screen, its corners and its blends. It replaces the outputs on the Projection page, and Undo there brings them back. It works for flat screens.
- **Client page**: one read-only web page file with the layers that show now. A password encrypts it. Anyone with the file and the password can open it, so send a new file when the plan changes; an old file cannot be called back.
