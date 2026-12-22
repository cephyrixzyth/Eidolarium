# Eidolarium competitor review and backlog

## Scope and evidence

This first pass has **205 distinct projects across 9 areas**. The [cross-source harvest](competitor-harvest.md) adds 47 entries from repositories, registries and artist archives, for **252 total**. Related projects count separately when they are distinct deliverables with different workflows, such as Resolume Wire and the Resolume performance application. Editions, version numbers and trivial variants are grouped. Historical and directory items serve as research leads. Product availability and native platform support can change.

- **D** means an official technical page or upstream documentation was checked for the named workflow.
- **R** means the existing Eidolarium research contains a runtime or shipped-artifact observation. The linked local notes identify which kind and the tested version where known.
- **L** means a candidate with a project link and a comparison angle. The link is a starting point for individual verification.
- **C** means a directory or background lead requiring confirmation. It is excluded from feature scoring.

There are **18 documentation checks**, **7 rows with existing local evidence**, and **12 directory leads**. Documentation and local evidence overlap in some rows. This pass did not install or run new competitor apps. The detailed Mac and static results are in [local reference lab](local-reference-lab.md) and [prior projection review](projection-app-review.md). Discovery drew on [VJ Union](https://www.vjun.io/page/vj_software), [Awesome Creative Coding](https://github.com/terkelg/awesome-creative-coding/blob/main/readme.md), [Awesome Projection Mapping](https://github.com/gargakk/awesome-projection-mapping) and [Awesome WebXR](https://github.com/msub2/awesome-webxr/blob/main/README.md).

## Backlog grounded in current Eidolarium behavior

GitHub returned zero open issues at the time of review. The following priorities come from the repository, prior verification and the project goals. They are proposed engineering priorities, rather than existing GitHub issue priorities.

| Priority | Work | Acceptance |
| --- | --- | --- |
| P0 | Finish qualifying the full Stage recording chain | The Chromium regression now downloads a full Stage recording and decodes moving video and a non-silent fake NDI signal. Still measure A/V alignment with correlated markers and cover live devices, source loss and recovery, longer takes and other browser/codec combinations. |
| P0 | Add an opt-in Audiotheca Studio/DJ master feed | Receive the master from either mode. Exclude the cue bus and unrelated system audio. Show the sender and connection state, stop forwarding on disconnect, and exercise sender restart, permission denial and receiver reload. |
| P1 | Bind inputs to named artwork parameters | Let pointer, keyboard, controller and headset inputs address saved layer parameters. Define behavior if two sources change the same target, and verify show and rig recall, undo and migration from global macro bindings. |
| P1 | Grow distinct preset families and improve discovery | Author new looks across procedural geometry, feedback, fluid or particle motion, 3D forms, audio-domain displays and projection-native pieces. Require rendered previews, measurable variation in motion or form and editable controls. Record algorithm and engine independently of palette and speed. |
| P1 | Make XR controls usable beyond a floating program panel | Prove controller and handheld AR input on real devices. Add recentering, grab or resize operations, visible input feedback and a reliable exit. Test immersive VR, handheld AR and an available mixed-reality headset separately. |
| P1 | Add a show preflight and operator diagnostics | Detect missing media, a dropped input and an unrouted or disconnected output. Report each before an operator takes a cue. Rehearse recovery and verify the existing release on real NDI and lighting devices. |
| P2 | Add native cross-app inputs and richer DJ metadata | Rank Spout input, Syphon input, native Ableton Link and Pioneer track metadata against access to test hardware and the workflows they unlock. Validate each platform independently. |
| P2 | Qualify live installation | Deploy to a real Unraid target, verify launch and restart, and document bridge-dependent features that need the desktop launcher. |

The local checkout includes shared tab audio, Windows default-output capture, fake-runtime verification for NDI audio, an XY macro pad, an initial WebXR program panel and four newly authored presets. Existing docs distinguish the Windows loopback route from a dedicated Audiotheca feed and list Spout and Syphon input, native Link and Pioneer metadata as exclusions. [Integrations](integrations.md) · [Performing](performing.md) · [Preset library](preset-library.md)

## What to learn from the closest references

| Reference | Observed or documented behavior | Eidolarium implication |
| --- | --- | --- |
| Resolume | Advanced Output addresses mixed display and LED layouts. Its mapping tools document snapping, duplication and fine keyboard nudging. | Test calibration ergonomics and fast recovery with stored output profiles, per-surface selection and clean test patterns. [Advanced Output](https://resolume.com/support/en/advanced-output) · [Mapping modifiers](https://resolume.com/support/en/modifiers) |
| QLab | Video routing explicitly connects cues, stages, regions, routes and devices. The local rehearsal inspected stages and display bindings. | Make the failing link obvious when pixels are missing. Prototype a cue-to-device preflight with a disconnected-output check. [QLab routing](https://qlab.app/docs/v5/video/video-output/) |
| VDMX | Projects can retain workspace snapshots and attach MIDI, OSC or DMX triggers to recall. | Verify what Eidolarium snapshots restore versus show and rig files, and add preview and scope to recall before expanding trigger sources. [VIDVOX saving guide](https://docs.vidvox.net/vdmx/vdmx_saving) |
| TouchDesigner | Bind CHOP can bind multiple named numeric inputs to downstream parameters and expose change provenance. | Build named artwork destinations, inspect input provenance and decide priority or blend behavior for simultaneous control. [Bind CHOP](https://docs.derivative.ca/Bind_CHOP) |
| OBS Studio | Documents application-scoped recording sources on Windows and warnings about duplicated capture. | Add an explicit master-bus source and show what it captures. Verify that Audiotheca's cue bus and background apps are excluded. [Application audio capture](https://obsproject.com/kb/application-audio-capture-guide) |
| Synesthesia | Prior local demo showed scene-associated presets and playlist entries that could recall a selected look. | Offer authored starting looks and useful per-work parameters. Keep each cue’s settings inspectable and recallable. [Local reference lab](local-reference-lab.md) |
| Hydra and JWildfire | Local notes recorded repeatable feedback decay and candidate mutation workflows. | Author feedback, simulation and geometric families with resettable state. Make variants branch from a known parent and retain reproducible seeds. [Local reference lab](local-reference-lab.md) |
| projectM and CaYaDev SoundVisualizer | projectM offers a preset-driven reference. CaYaDev’s upstream documentation describes its own compatibility corpus and layered scene recall. Its stated coverage is self-reported. | Measure Eidolarium’s import coverage independently with a rights-cleared corpus and record parse, render, audio response, texture and export results separately. [projectM upstream](https://github.com/projectM-visualizer/projectm) · [CaYaDev upstream](https://github.com/CaYatur/SoundVisualizer) |
| Open Brush and Godot | Open Brush documents editable spatial drawing. Godot exposes named OpenXR actions bound to device inputs. | Separate intent from the physical controller. Benchmark hover, grab, cancel, handedness and loss of tracking before adding full XR editing. [Open Brush API](https://docs.openbrush.app/user-guide/open-brush-api) · [Godot XR action map](https://docs.godotengine.org/en/stable/classes/class_openxractionmap.html) |

### Additional findings

- **Installation preflight.** MadMapper documents masks attached to warped surfaces. PIXERA documents importing camera calibration profiles. ENTTEC ELM documents CSV and DXF imports, along with fixture and gateway status. Check calibration persistence and whether an operator can diagnose an unavailable fixture before playback. [MadMapper masking](https://madmapper.com/files/04-Masking.pdf) · [PIXERA calibration](https://help.pixera.one/1218507-camera-based-calibration?kb_language=en_US) · [ELM manual](https://support.enttec.com/user-manuals/elm)
- **Cue playback.** Millumin documents explicit timeline segment end behaviors, including freeze, stop and auto-follow. Compare those with Eidolarium’s existing cue timing and test interruption mid-transition. [Millumin media playback](https://help.millumin.com/docs/playback/medias/)
- **Portable authoring.** ISF supplies typed inputs including color, event, point and audio. Use declared types as a contract for artwork controls and verify bindings survive import, export and reload. [ISF anatomy](https://docs.isf.video/primer_chapter_2)
- **AR placement.** PlayCanvas distinguishes temporary touch rays from tracked inputs and treats physical hit-testing and anchoring as separate capabilities. Test both placement and fallback for each interaction type. [PlayCanvas hit testing](https://developer.playcanvas.com/user-manual/xr/ar/hit-testing/) · [Device testing](https://developer.playcanvas.com/user-manual/xr/testing/)

## Next evidence pass

Start with Resolume, QLab, VDMX, TouchDesigner, OBS, Synesthesia, Open Brush, Godot, MadMapper, Millumin, Isadora and Mixxx. Use the same fictional show, an original visual, a known audio clip, two mapped outputs and one intentionally disconnected source. Record application and version, platform, acquisition and licensing limits, workflow, outcome and elapsed setup time. Pair each result with a project screenshot, a short capture or exported project evidence when permitted. Keep vendor statements, static observations and hands-on results distinguishable.

## Project register

### Live VJ and visual instruments (20)

Live audition, source switching, controller mapping and transitions.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 1 | Resolume | Clip decks, compositing and output slices | D · [Project](https://resolume.com/support/en/advanced-output) |
| 2 | VDMX | Modular video mixing with control data | D · [Project](https://docs.vidvox.net/vdmx/vdmx_saving) |
| 3 | modul8 | Layered Mac VJ mixing | L · [Project](https://garagecube.com/modul8/) |
| 4 | Synesthesia | Audio-reactive scene library and cueing | R · [Project](https://www.synesthesia.live/) |
| 5 | Magic Music Visuals | Modular audiovisual patches and scene sequences | R · [Project](https://magicmusicvisuals.com/) |
| 6 | Lumen | Live analog-style video synthesis | L · [Project](https://lumen-app.com/) |
| 7 | Cathodemer | Real-time video synthesis and feedback | L · [Project](https://store.steampowered.com/app/661170/Cathodemer/) |
| 8 | NestDrop | MilkDrop visual decks and live routing | L · [Project](https://nestimmersion.ca/nestdrop.html) |
| 9 | VZX Music Visualizer | Audio-reactive patch visualizer | L · [Project](https://www.vzx-visualizer.com/) |
| 10 | VISIKORD | Gesture-driven live visual performance | L · [Project](https://visikord.com/) |
| 11 | GrandVJ | Video mixing and performance layers | L · [Project](https://www.arkaos.com/visual-software/grandvj) |
| 12 | VJamm | Historical audiovisual sample triggering | C · [Directory](https://www.vjun.io/page/vj_software) |
| 13 | Gephex | Historical modular real-time video effects | C · [Directory](https://www.vjun.io/page/vj_software) |
| 14 | LiVES | Video editing with live performance workflows | L · [Project](https://github.com/salsaman/LiVES) |
| 15 | elektronika | Historical modular video performance | C · [Directory](https://www.vjun.io/page/vj_software) |
| 16 | Arrast VJ | Community video-mixing lead | C · [Directory](https://www.vjun.io/page/vj_software) |
| 17 | TouchViz | Touchscreen live visuals workflow | C · [Directory](https://www.vjun.io/page/vj_software) |
| 18 | UltraMixer | DJ and video playback workflow | L · [Project](https://ultramixer.com/) |
| 19 | Mixvibes Remixvideo | Pad-based visual triggering | C · [Directory](https://www.vjun.io/page/vj_software) |
| 20 | KodeLife | Live GPU shader performance | L · [Project](https://hexler.net/kodelife) |

### Projection mapping and media servers (24)

Surface calibration, routing, failure recovery and multi-output delivery.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 21 | MadMapper | Surface mapping and LED output | D · [Documentation](https://madmapper.com/files/04-Masking.pdf) |
| 22 | HeavyM | Shape-based projection with effects | L · [Project](https://www.heavym.net/) |
| 23 | Millumin | Timeline and dashboard for live visuals | D · [Documentation](https://help.millumin.com/docs/playback/medias/) |
| 24 | MapMap | Open-source video mapping | L · [Project](https://github.com/mapmapteam/mapmap) |
| 25 | VPT | Projection warping and layer mapping | L · [Project](https://hcgilje.wordpress.com/vpt/) |
| 26 | Splash | Multi-projector calibration and video mapping | L · [Project](https://github.com/paperManu/splash) |
| 27 | ofxPiMapper | Raspberry Pi projection mapping | L · [Project](https://github.com/kr15h/ofxPiMapper) |
| 28 | VirtualMapper | Virtual preview for mapped projection | C · [Directory](https://github.com/terkelg/awesome-creative-coding/blob/main/readme.md) |
| 29 | Maptastic | Browser-based CSS projection warping | L · [Project](https://github.com/glowbox/maptasticjs) |
| 30 | Vioso | Camera-assisted projection calibration | L · [Project](https://vioso.com/) |
| 31 | Scalable Display Technologies | Automatic alignment and edge blending | L · [Project](https://scalabledisplay.com/) |
| 32 | disguise Designer | 3D previsualization and live media-server workflows | L · [Project](https://www.disguise.one/en/products/designer) |
| 33 | PIXERA | Media timeline and 3D output mapping | D · [Documentation](https://help.pixera.one/1218507-camera-based-calibration?kb_language=en_US) |
| 34 | Dataton WATCHOUT | Distributed show playback and output alignment | L · [Project](https://www.dataton.com/watchout) |
| 35 | Pandoras Box | Media playback and real-time compositing | D · [Documentation](https://www.twoloox.de/downloads) |
| 36 | Green Hippo Hippotizer | Live media-server routing and playback | L · [Project](https://www.green-hippo.com/) |
| 37 | Avolites Ai | Media-server compositing and visual patching | L · [Project](https://www.avolites.com/software/ai/) |
| 38 | SMODE | Live compositing and media server | L · [Project](https://www.smode.io/) |
| 39 | ioversal Vertex | Integrated media, cue and control workflow | L · [Project](https://www.ioversal.com/) |
| 40 | Modulo Kinetic | Node-based media server and installation control | L · [Project](https://www.modulo-pi.com/) |
| 41 | 7thSense Delta | High-resolution media-server playback | L · [Project](https://7thsense.one/) |
| 42 | Ventuz | Real-time motion-graphics authoring and playout | L · [Project](https://www.ventuz.com/) |
| 43 | Screenberry | Multiscreen media playback and projection mapping | L · [Project](https://screenberry.com/) |
| 44 | Blendy Dome VJ | Dome projection workflow | C · [Directory](https://github.com/gargakk/awesome-projection-mapping) |

### Show control and operator interfaces (21)

Operator visibility, show recall, repeatable patching and device status.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 45 | QLab | Cue semantics and source-to-device routing | D/R · [Project](https://qlab.app/docs/v5/video/video-output/) |
| 46 | Isadora | Scene-based interactive multimedia patches | D · [Documentation](https://support.troikatronix.com/support/solutions/articles/13000014931-getting-started-with-projection-mapping-in-isadora) |
| 47 | Bitfocus Companion | Control surfaces, triggers and device instances | L · [Project](https://bitfocus.io/companion) |
| 48 | TouchOSC | Programmable touch and hardware control surfaces | L · [Project](https://hexler.net/touchosc) |
| 49 | Open Stage Control | Browser-hosted OSC control surfaces | L · [Project](https://openstagecontrol.ammd.net/) |
| 50 | Chataigne | Cross-application cue and parameter routing | L · [Project](https://benjamin.kuperberg.fr/chataigne/) |
| 51 | Show Cue System | Theatre playback and operator cue workflow | L · [Project](https://www.showcuesystems.com/) |
| 52 | MultiPlay | Windows theatre cue playback | L · [Project](https://www.da-share.com/software/multiplay/) |
| 53 | SFX | Theatrical sound cue and playback reference | L · [Project](https://www.stage-research.com/) |
| 54 | Go Button | Mobile theatre cue playback | L · [Project](https://gobutton.app/) |
| 55 | Open Lighting Architecture | Lighting protocol and universe routing | L · [Project](https://www.openlighting.org/ola/) |
| 56 | QLC+ | Fixtures, functions and virtual control desk | L · [Project](https://www.qlcplus.org/) |
| 57 | grandMA3 | Lighting cue lists and real-world fixture patching | L · [Project](https://www.malighting.com/) |
| 58 | ETC Eos | Cue, effect and timecode workflow | L · [Project](https://www.etcconnect.com/Eos/) |
| 59 | ChamSys MagicQ | Lighting and media-server integration | L · [Project](https://chamsyslighting.com/) |
| 60 | Obsidian ONYX | Lighting control and pixel effects | L · [Project](https://obsidiancontrol.com/) |
| 61 | ENTTEC ELM | Pixel mapping for LED fixtures | D · [Documentation](https://support.enttec.com/user-manuals/elm) |
| 62 | MADRIX | Audio-reactive LED pixel mapping | L · [Project](https://www.madrix.com/) |
| 63 | xLights | Sequenced light/music shows and model layout | L · [Project](https://xlights.org/) |
| 64 | Lightkey | Mac live lighting control | L · [Project](https://lightkeyapp.com/) |
| 65 | Lightfactory | Lighting cue and control workflow | L · [Project](https://www.lightfactory.net/) |

### Visual programming and reusable effects (24)

Reusable building blocks, exposed parameters and dependency portability.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 66 | TouchDesigner | Dataflow, real-time compositing and control bindings | D · [Project](https://docs.derivative.ca/Bind_CHOP) |
| 67 | Notch Builder | GPU node-based effects and tracked scenes | L · [Project](https://www.notch.one/) |
| 68 | Max/Jitter | Patchable audiovisual and 3D signals | L · [Project](https://cycling74.com/products/max) |
| 69 | Pure Data / GEM | Visual dataflow with a real-time graphics extension | L · [Project](https://puredata.info/) |
| 70 | vvvv | Visual programming for installations | L · [Project](https://vvvv.org/) |
| 71 | Vuo | Graph-based media compositions on Mac | L · [Project](https://vuo.org/) |
| 72 | cables.gl | Browser-first visual patching | L · [Project](https://cables.gl/) |
| 73 | Tooll3 | Open-source node-based motion graphics | L · [Project](https://github.com/still-scene/t3) |
| 74 | ossia score | Temporal scenarios and multimedia automation | L · [Project](https://ossia.io/) |
| 75 | Resolume Wire | Reusable node-based effect authoring with its own patch format | L · [Project](https://resolume.com/software/wire) |
| 76 | NodeBox | Generative graphics with visual node graphs | L · [Project](https://www.nodebox.net/) |
| 77 | Bonsai | Reactive visual programming over live inputs | L · [Project](https://bonsai-rx.org/) |
| 78 | PraxisLIVE | Hybrid visual patching and live coding | L · [Project](https://www.praxislive.org/) |
| 79 | ZGameEditor | Lightweight authoring for procedural visual scenes | L · [Project](https://www.zgameeditor.org/) |
| 80 | ZGameEditor Visualizer | Music-linked content authoring in a DAW | L · [Project](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/ZGameEditor%20Visualizer.htm) |
| 81 | Unreal Engine | Real-time 3D scenes, virtual production and effects | L · [Project](https://www.unrealengine.com/) |
| 82 | Unity | Real-time 3D tools and interactive installation runtime | L · [Project](https://unity.com/) |
| 83 | Godot | Open 2D/3D runtime and XR composition | D · [Project](https://docs.godotengine.org/en/stable/classes/class_openxractionmap.html) |
| 84 | Blender | Geometry nodes and procedural 3D authoring | L · [Project](https://www.blender.org/) |
| 85 | Houdini | Procedural geometry and authored simulation | L · [Project](https://www.sidefx.com/) |
| 86 | Natron | Node compositing and reusable graphs | L · [Project](https://natrongithub.github.io/) |
| 87 | DaVinci Resolve Fusion | Node compositing and motion effects | L · [Project](https://www.blackmagicdesign.com/products/davinciresolve/fusion) |
| 88 | Adobe After Effects | Expressions, keyframes and motion graphics | L · [Project](https://www.adobe.com/products/aftereffects.html) |
| 89 | Cavalry | Procedural motion-graphics authoring | L · [Project](https://cavalry.scenegroup.co/) |

### Audio visualizers and audiovisual live coding (24)

Audio isolation, reactive behavior, presets and tempo-aware performance.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 90 | MilkDrop | Preset-driven audio-reactive feedback | L · [Project](https://www.geisswerks.com/milkdrop/) |
| 91 | MilkDrop 3 | Independent standalone MilkDrop fork | L · [Project](https://github.com/milkdrop2077/MilkDrop3) |
| 92 | projectM | Independent MilkDrop-compatible runtime | R · [Project](https://github.com/projectM-visualizer/projectm) |
| 93 | VSXu | Node-based music visualizer and player | L · [Project](https://github.com/vovoid/vsxu) |
| 94 | CaYaDev SoundVisualizer | Published reference for MilkDrop compatibility and layered scene recall | D · [Project](https://github.com/CaYatur/SoundVisualizer) |
| 95 | Plane9 | Scene-based desktop audio visualization | L · [Project](https://www.plane9.com/) |
| 96 | Kauna | Audio output visualization on Windows | C · [Directory](https://www.vjun.io/page/vj_software) |
| 97 | G-Force | Music visualizer with procedural visual combinations | L · [Project](https://www.soundspectrum.com/g-force/) |
| 98 | WhiteCap | Wireframe music visualization | L · [Project](https://www.soundspectrum.com/whitecap/) |
| 99 | Aeon | Audio-reactive digital artwork | L · [Project](https://www.soundspectrum.com/aeon/) |
| 100 | Butterchurn | WebGL MilkDrop-compatible visualizer | L · [Project](https://github.com/jberg/butterchurn) |
| 101 | Winamp Advanced Visualization Studio | User-scriptable historical visual effects chain | C · [Directory](https://en.wikipedia.org/wiki/Music_visualization) |
| 102 | CAVA | Spectrum analysis and terminal visualization | L · [Project](https://github.com/karlstav/cava) |
| 103 | GLava | Shader-based desktop audio overlay | L · [Project](https://github.com/jarcode-foss/glava) |
| 104 | Hydra | Browser live video synthesis and feedback | R · [Project](https://github.com/hydra-synth/hydra) |
| 105 | Gibber | Browser audiovisual live coding | L · [Project](https://github.com/gibber-cc/gibber) |
| 106 | Estuary | Collaborative browser live coding | L · [Project](https://github.com/dktr0/estuary) |
| 107 | TidalCycles | Time-pattern language for live audio | L · [Project](https://tidalcycles.org/) |
| 108 | Strudel | Browser live coding and audio patterns | L · [Project](https://strudel.cc/) |
| 109 | Sonic Pi | Performance-oriented text programming and clocks | L · [Project](https://sonic-pi.net/) |
| 110 | ORCΛ | Spatially organized live programming and sequencing | L · [Project](https://github.com/hundredrabbits/Orca) |
| 111 | FoxDot | Live coding with SuperCollider patterns | L · [Project](https://github.com/Qirky/FoxDot) |
| 112 | SuperCollider | Real-time synthesis and control messages | L · [Project](https://supercollider.github.io/) |
| 113 | Sardine | Python live coding and external audio control | L · [Project](https://github.com/Bubobubobubobubo/sardine) |

### Creative coding and shader environments (22)

Tools and file formats that broaden the authoring surface.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 114 | Processing | Sketch-based visual programming | L · [Project](https://processing.org/) |
| 115 | p5.js | Browser sketches and interaction primitives | L · [Project](https://p5js.org/) |
| 116 | openFrameworks | C++ framework for interactive installations | L · [Project](https://openframeworks.cc/) |
| 117 | Cinder | C++ graphics and creative coding framework | L · [Project](https://libcinder.org/) |
| 118 | OPENRNDR | Kotlin live graphics and composition | L · [Project](https://openrndr.org/) |
| 119 | nannou | Rust creative coding framework | L · [Project](https://nannou.cc/) |
| 120 | Quil | Clojure creative-coding sketches | L · [Project](https://github.com/quil/quil) |
| 121 | py5 | Processing-oriented graphics in Python | L · [Project](https://py5coding.org/) |
| 122 | vvvv.js | Browser implementation of visual patching concepts | L · [Project](https://github.com/zauner/vvvv.js) |
| 123 | Shadertoy | Shareable fragment programs and input conventions | L · [Project](https://www.shadertoy.com/) |
| 124 | Shader Park | Code-authored procedural 3D shaders | L · [Project](https://shaderpark.com/) |
| 125 | GLSL Sandbox | Immediate fragment shader sketches | L · [Project](https://glslsandbox.com/) |
| 126 | glslViewer | Live shader rehearsal and file watching | L · [Project](https://github.com/patriciogonzalezvivo/glslViewer) |
| 127 | GLSL Canvas | Embed shaders in browser canvases | L · [Project](https://github.com/patriciogonzalezvivo/glslCanvas) |
| 128 | Bonzomatic | Live-coded GLSL performance editor | L · [Project](https://github.com/Gargaj/Bonzomatic) |
| 129 | Interactive Shader Format | Portable shader inputs and multipass conventions | D · [Documentation](https://docs.isf.video/primer_chapter_2) |
| 130 | TWIGL | Browser GLSL live coding and sharing | L · [Project](https://twigl.app/) |
| 131 | The Force | Live shader editing on the web | L · [Project](https://github.com/shawnlawson/The_Force) |
| 132 | Synthclipse | Desktop shader authoring and debugging | D · [Documentation](https://synthclipse.sourceforge.net/) |
| 133 | Fragmentarium | GPU fractal and procedural shader authoring | L · [Project](https://github.com/Syntopia/Fragmentarium) |
| 134 | GraphToy | Interactive exploration of math functions | L · [Project](https://graphtoy.com/) |
| 135 | Observable | Shareable reactive visual notebooks | L · [Project](https://observablehq.com/) |

### Generative art, simulation and procedural modeling (22)

Different rules and visual engines for new artwork families.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 136 | JWildfire | Fractal flame editing and mutation | R · [Project](https://github.com/thargor6/JWildfire) |
| 137 | JWildfireSwan | Native Mac flame authoring and guided deformation | R · [Project](https://jwildfire-swan.overwhale.com/) |
| 138 | Apophysis | Fractal flame transformation editing | L · [Project](https://sourceforge.net/projects/apophysis/) |
| 139 | Chaotica | Flame rendering and timeline workflow | L · [Project](https://www.chaoticafractals.com/) |
| 140 | flam3 | Procedural flame rendering and interoperable genomes | L · [Project](https://github.com/scottdraves/flam3) |
| 141 | Electric Sheep | Rendered fractal evolution and morphing | L · [Project](https://electricsheep.org/) |
| 142 | Ultra Fractal | Formula-layer fractal art and animation | L · [Project](https://www.ultrafractal.com/) |
| 143 | Mandelbulber | 3D fractal lighting and camera paths | L · [Project](https://github.com/buddhi1980/mandelbulber2) |
| 144 | Mandelbulb 3D | 3D fractal authoring reference | C · [Directory](https://en.wikipedia.org/wiki/Music_visualization) |
| 145 | Fractal Zoomer | Open fractal rendering and parameter exploration | L · [Project](https://github.com/hrkalona/Fractal-Zoomer) |
| 146 | XaoS | Interactive continuous fractal zoom | L · [Project](https://github.com/xaos-project/XaoS) |
| 147 | Kalles Fraktaler | High-precision deep fractal exploration | L · [Project](https://www.chillheimer.de/kallesfraktaler/) |
| 148 | Context Free Art | Rule-based generative drawing | L · [Project](https://www.contextfreeart.org/) |
| 149 | Structure Synth | Rule-authored generative 3D sculptures | L · [Project](https://structuresynth.sourceforge.net/) |
| 150 | L-Parser | Historical L-system generative modeling | C · [Directory](https://en.wikipedia.org/wiki/Music_visualization) |
| 151 | Golly | Cellular automata and pattern exploration | L · [Project](https://golly.sourceforge.io/) |
| 152 | Lenia | Continuous cellular automata and evolving forms | L · [Project](https://github.com/Chakazul/Lenia) |
| 153 | The Powder Toy | Interactive pixel simulation and materials | L · [Project](https://powdertoy.co.uk/) |
| 154 | Falling Turnip | Cellular materials and gravity simulation | L · [Project](https://github.com/tranma/falling-turnip) |
| 155 | Fluid Simulation | Interactive WebGL fluid-flow implementation | L · [Project](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) |
| 156 | Tinkercad | Direct manipulation and simplified 3D viewport navigation | L · [Project](https://www.tinkercad.com/) |
| 157 | Patternodes | Parameterized vector pattern authoring | L · [Project](https://lostminds.com/patternodes/) |

### XR authoring, immersive interfaces and input (24)

Pointing, grabbing, placement, session lifecycle and device-independent inputs.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 158 | Open Brush | Tracked painting and spatial authoring | D · [Project](https://docs.openbrush.app/user-guide/open-brush-api) |
| 159 | MultiBrush | Collaborative immersive drawing workflow | L · [Project](https://www.multibrush.app/) |
| 160 | Gravity Sketch | Tracked 3D form manipulation and spatial design | L · [Project](https://www.gravitysketch.com/) |
| 161 | ShapesXR | Spatial prototyping and interaction previews | L · [Project](https://www.shapesxr.com/) |
| 162 | Figmin XR | Mixed-reality placement and creative objects | L · [Project](https://www.figminxr.com/) |
| 163 | Vermillion | Immersive painting and traditional tool affordances | L · [Project](https://vermillion-vr.com/) |
| 164 | SculptrVR | Voxel sculpting with tracked controls | L · [Project](https://www.sculptrvr.com/) |
| 165 | Adobe Substance 3D Modeler | Desktop and VR sculpting workflow | L · [Project](https://www.adobe.com/products/substance3d/apps/modeler.html) |
| 166 | Arkio | Collaborative immersive scene layout | L · [Project](https://www.arkio.is/) |
| 167 | Bezi | Web-oriented 3D scene and XR interaction prototyping | L · [Project](https://www.bezi.com/) |
| 168 | FrameVR | Browser-accessible spatial scenes | L · [Project](https://framevr.io/) |
| 169 | Mozilla Hubs | Archived networked WebXR space reference | L · [Project](https://github.com/Hubs-Foundation/hubs) |
| 170 | JanusWeb | Browser-hosted immersive worlds | L · [Project](https://github.com/jbaicoianu/janusweb) |
| 171 | A-Frame | Declarative WebXR with controller entities | L · [Project](https://aframe.io/) |
| 172 | Babylon.js | WebXR sessions and input helpers | L · [Project](https://www.babylonjs.com/) |
| 173 | Three.js | WebXR renderer and controller integration | L · [Project](https://threejs.org/) |
| 174 | PlayCanvas | Browser engine with XR support | D · [Documentation](https://developer.playcanvas.com/user-manual/xr/ar/hit-testing/) |
| 175 | Needle Engine | Web-first 3D authoring export and XR workflows | L · [Project](https://engine.needle.tools/) |
| 176 | Wonderland Engine | WebXR-oriented scene engine and editor | L · [Project](https://wonderlandengine.com/) |
| 177 | StereoKit | OpenXR mixed-reality UI and input toolkit | L · [Project](https://stereokit.net/) |
| 178 | Monado | OpenXR runtime and tracked-device integration | L · [Project](https://monado.freedesktop.org/) |
| 179 | OpenXR Explorer | Inspect runtimes and available extensions | L · [Project](https://github.com/maluoi/openxr-explorer) |
| 180 | Godot XR Tools | Reusable interaction components for spatial input | L · [Project](https://github.com/GodotVR/godot-xr-tools) |
| 181 | 8th Wall | Web AR authoring workflow reference | L · [Project](https://www.8thwall.com/) |

### Capture, broadcast and DJ integration (24)

Clear source selection, master-versus-cue routing and verifiable recordings.

| # | Project | Comparison angle | Evidence |
| ---: | --- | --- | --- |
| 182 | OBS Studio | Scene composition, source capture and recording | D · [Project](https://obsproject.com/kb/application-audio-capture-guide) |
| 183 | vMix | Mixing, multiview and live-production routing | L · [Project](https://www.vmix.com/) |
| 184 | Wirecast | Live switching and broadcast output workflows | L · [Project](https://www.telestream.net/wirecast/) |
| 185 | XSplit Broadcaster | Source capture and live production | L · [Project](https://www.xsplit.com/broadcaster) |
| 186 | Streamlabs Desktop | Integrated creator broadcast workflow | L · [Project](https://streamlabs.com/) |
| 187 | mimoLive | Mac live layers and source automation | L · [Project](https://mimolive.com/) |
| 188 | CasparCG | Template-based broadcast playout | L · [Project](https://github.com/CasparCG/server) |
| 189 | Softron OnTheAir Video | Scheduled broadcast video playout | L · [Project](https://softron.tv/) |
| 190 | FFmpeg | Capture, codec and muxing reference | L · [Project](https://ffmpeg.org/) |
| 191 | GStreamer | Media graph and explicit format negotiation | L · [Project](https://gstreamer.freedesktop.org/) |
| 192 | MediaMTX | Multi-protocol media routing and relay | L · [Project](https://github.com/bluenviron/mediamtx) |
| 193 | SRT Live Server | Live contribution relay reference | L · [Project](https://github.com/Edward-Wu/srt-live-server) |
| 194 | NDI Tools | Source discovery and audio/video routing | D · [Documentation](https://docs.ndi.video/all/using-ndi/ndi-tools/plugins/audio-direct) |
| 195 | Spout2 | Windows GPU texture sharing | L · [Project](https://github.com/leadedge/Spout2) |
| 196 | Syphon | macOS inter-application video sharing | L · [Project](https://syphon.github.io/) |
| 197 | Mixxx | Open-source DJ deck and master/cue separation | L · [Project](https://mixxx.org/) |
| 198 | VirtualDJ | DJ mixing with video and graphics workflows | L · [Project](https://www.virtualdj.com/) |
| 199 | rekordbox | DJ library preparation and performance workflows | L · [Project](https://rekordbox.com/) |
| 200 | Serato DJ Pro | DJ performance and cue/master routing | L · [Project](https://serato.com/dj/pro) |
| 201 | djay | DJ mixing and app-integrated performance controls | L · [Project](https://www.algoriddim.com/) |
| 202 | Traktor Pro | DJ performance and controller mapping | L · [Project](https://www.native-instruments.com/en/products/traktor/dj-software/traktor-pro-4/) |
| 203 | Ableton Live | Master routing and Link-based tempo sync | L · [Project](https://www.ableton.com/en/live/) |
| 204 | Bitwig Studio | Modulation and audio routing | L · [Project](https://www.bitwig.com/) |
| 205 | REAPER | Flexible audio buses and routing | L · [Project](https://www.reaper.fm/) |
