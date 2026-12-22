# Kinetic Studies

Open **Preset library**, select the **Kinetic studies** discipline and click a piece to audition it. **Edit in workshop** opens its actual simulation or shader. **Add to cues** keeps the preset available for the show. [Open Kinetic Studies](../index.html?collection=kinetic-studies#presets)

![All 30 Kinetic Studies, including wave tanks, flocking, pendulums, cells and geometric instruments](../preset-thumbs/kinetic-studies.webp)

## Build a simulation

Select **Kinetic systems** under **Visual engine** and choose **Add layer**, or start with an existing study. Each system has four arrangements.

| System | Arrangements | What to watch |
| --- | --- | --- |
| Wave tank | Crossing sources, double slit, reflecting islands, rain bursts | Driven waves travel across a damped grid and reflect at solid edges. Watch the two openings in Breakwater Choir produce a second interference pattern beyond the barrier. |
| Flock | Vortex, counterrotating pair, meandering current, opposing flocks | Individual agents steer with local separation, alignment and cohesion. Trail direction makes the surrounding flow visible. |
| Double pendulums | Shared pivot, hanging arcade, mirrored pivots, staggered cascade | Each pair follows two coupled equations of motion under gravity. In Shared Hinge, compare the nearby starting angles as their paths diverge. |
| Cyclic lattice | Competing fronts, hexagonal spiral, diamond neighborhood, opposing seams | Cell states advance when enough neighbors reach the next phase. The neighborhood and starting configuration control the advancing fronts. |

**Initial seed** selects the starting positions or phases. **Population / grid detail** sets agent count, pendulum count or grid density. **Coupling** controls the governing coefficients or neighborhood threshold for the active system. Changing any of these settings restarts that system.

The system’s parameter panel exposes the underlying rules. In the wave tank, change propagation, damping and drive frequency independently to spread or shorten the interference fringes. In the flock, neighbor radius controls how far each bird senses its group, and separation force changes close-range avoidance. Pendulums have independent gravity and lower-rod length multipliers. In the cyclic lattice, adjust initial phase disorder and the number of neighbors needed for a cell to advance. A threshold of zero uses the automatic coupling threshold.

Use **Simulation speed** to adjust the evolution rate. Use **Audio force** with a live source or audio file to drive oscillators, steering forces, gravity or cell impulses from the bass band. The Animation tab can keyframe speed and audio force. Edit the color gradient while the simulation runs.

## Edit a geometric instrument

Fourteen pieces run individual shader programs. They include an orrery, braided ribbons, a pleated fan, moving Voronoi facets, dipole field lines, an elliptic string loom, a chambered shell and a compass field. Survey of an Unnamed Coast draws topographic contours. Last Train Through Glass projects tracks in perspective. Ceramic Switchyard uses quarter-arc tiles. Umbral Passage animates an eclipse. Crossbore Reliquary raymarches a rotating solid, and Frequency Switchboard takes its meter values from live audio.

Each exposes a structure-specific control, speed, magnification and three colors. Edit the source in the shader editor to change the geometry. **Export artwork** keeps the simulation parameters or shader source, layer settings and animation together.

## Run the exhibition

Under **Start → Example shows**, choose **Kinetic Score**. Its six named cues move through water, birds, pendulums, cells, silk and a shell. The show specifies a UHD master, four cropped outputs, 12% overlap, a 4K30 network profile at 25 Mbps and a 250 ms target presentation delay. The receiver panel displays the negotiated result. [Download Kinetic Score](../examples/kinetic-score.eidolarium.json)
