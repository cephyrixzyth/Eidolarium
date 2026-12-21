# Expanded Eidolarium software harvest

This pass adds **47 project entries** to the [original register](competitor-review.md) for **252 total**. It covers one-purpose instruments, reusable libraries, full VJ and mapping applications, and containerized production services. The comparison points come from repository READMEs, author pages, documentation or registry listings. I did not run new competitor apps or pull their images. A registry listing establishes a distribution channel. It does not establish security, performance, upstream publisher ownership or hardware access.

## Useful places to keep looking

| Source | Best use |
| --- | --- |
| [GitHub video-mapping topic](https://github.com/topics/video-mapping) and [live-visuals topic](https://github.com/topics/live-visuals) | Find complete VJ tools. Follow their dependencies to identify smaller shader, render and input libraries. |
| [GitLab creative coding](https://gitlab.com/explore/projects/topics/creative-coding?sort=stars_desc) and [visual](https://gitlab.com/explore/projects/topics/visual) | Find independent instruments, shader experiments and render engines with little visibility in commercial VJ lists. |
| [Docker Hub](https://hub.docker.com/) | Discover render queues, streaming services and AV appliance packaging. Cross-reference the publisher and image source before evaluating deployment. |
| [itch.io VJ tools](https://itch.io/tools/tag-vj), [Signal Culture Modular Apps](https://signalculture.org/sc-modular-apps.html) and [Andrei Jay Creative Coding](https://andreijaycreativecoding.com/) | Find small, tactile instruments that offer useful interaction ideas without a large suite. |
| [TOPLAP](https://blog.toplap.org/about/) and [TOPLAP’s Codeberg list](https://codeberg.org/toplap/awesome-livecoding) | Discover live-coding languages, collaborative tools and browser-hosted instruments. |
| [VJ Union](https://www.vjun.io/page/vj_software), [LIME ART GROUP’s VJ catalog](https://limeartgroup.com/the-mega-list-of-vj-software-and-tools/) and [SourceForge’s GLMixer archive](https://sourceforge.net/projects/glmixer/) | Identify historical and specialist applications. Treat old listings as leads until matched to a project or archive. |

## Opportunities supported by this pass

| Eidolarium opportunity | What the source suggests testing |
| --- | --- |
| **Recording diagnostics** | Compare Liquid LSD's published asynchronous readback design and MIDNOX’s render queue. Baseline dropped frames, encoder startup, elapsed output time and failure recovery before adding a heavier renderer. [Liquid LSD](https://github.com/greenjon/liquid-lsd) · [MIDNOX](https://hub.docker.com/r/midnox1/midnox-studio) |
| **Audiotheca source isolation** | Treat the existing Windows loopback separately from a first-party master send. Compare published application-scoped capture in CaYaDev and OBS as general alternatives. Use a known master tone, a different headphone cue tone and unrelated playback to test isolation. [CaYaDev](https://github.com/CaYatur/SoundVisualizer) · [OBS](https://obsproject.com/kb/application-audio-capture-guide) |
| **Direct parameter binding** | Start with stable layer and parameter IDs, then add mapping ranges, inversion, conflicting-input status and saved presets. Use Visualize for its operator-facing binding controls and TouchDesigner for control provenance. [Visualize](https://github.com/noisefactorllc/visualize) · [Bind CHOP](https://docs.derivative.ca/Bind_CHOP) |
| **More distinct visual types** | Benchmark the architecture of DRIFT and PulseFrame against Eidolarium’s shader and simulation layers. Add isolated render fixtures for a 3D signed-distance scene, a fluid or reaction–diffusion system, and an audio-driven mesh. [DRIFT](https://github.com/kacperTheCat/drift-visuals) · [PulseFrame](https://github.com/morrisch3n/PulseFrame) |
| **Spatial rehearsal** | Compare Ghost Arcade’s venue-preview concept and Varda’s mapping/dome workflow using the same two-output rehearsal. Keep tracking, simulation, and physical calibration results separate. [Ghost Arcade](https://github.com/riskcapital/ghost-arcade) · [Varda](https://github.com/im-knots/varda) |

### Audiotheca feed implementation notes

Read-only inspection of Audiotheca's local remote-tracking commit `82c77ff` found two useful taps. DJ's existing mix recorder connects its output to a dedicated MediaStream destination, while its headphone route uses `cueMix`. Studio's default route connects `master` and `monitor` separately. Start the send at the same distinct master points, then verify the Studio surround routing path before choosing a stereo downmix policy. [DJ engine](https://github.com/cephyrixzyth/Audiotheca/blob/82c77ff/ui/src/studio/dj/engine.ts) · [Studio output](https://github.com/cephyrixzyth/Audiotheca/blob/82c77ff/ui/src/studio/studioOutput.ts)

Use an explicit Start/Stop send and a named input in Eidolarium. The smallest testable slice is one local sender and one local receiver. Its test should send a known tone through the master, a different tone to headphones or monitoring, and a third tone to the operating-system output. The Eidolarium recording should contain only the master’s tone. Test loss of sender, re-pairing and stop separately. The current Audiotheca checkout has unresolved merges and was inspected read-only.

## Additional project entries

### Live VJ, mapping and archiving (16)

| # | Project | Scope | Eidolarium comparison | Evidence |
| ---: | --- | --- | --- | --- |
| 206 | Ghost Arcade | Full application | Compare 3D venue rehearsal, surface editing and beat-synced look recall. | [Source](https://github.com/riskcapital/ghost-arcade) |
| 207 | Varda | Full application | Benchmark broadcast-style preview routing, polygon warps, calibration cards and dome output. | [Source](https://github.com/im-knots/varda) |
| 208 | OpenVJ | Full application | Compare in-browser quad editing, media scrubbing and MIDI control. | [Source](https://github.com/kniessner/openvj) |
| 209 | Vorce | Full application | Compare the smallest workable projection-mapping session and its output setup. | [Source](https://github.com/Vorce-Studios/Vorce) |
| 210 | Sonomika | Full application | Pick a reproducible local scene and examine how focused MIDI controls follow selection. | [Source](https://github.com/Sonomika/sonomika) |
| 211 | vimix | Full application | Benchmark moving and blending sources in its live mixing interface. | [Source](https://github.com/brunoherbelin/vimix) |
| 212 | Radiance | Full application | Compare persistent shader feedback and integrated output mapping. | [Source](https://github.com/zbanks/radiance) |
| 213 | Liquid LSD | Full application | Compare responsive per-deck audio routing and GPU readback recording, independently of its published performance claims. | [Source](https://github.com/greenjon/liquid-lsd) |
| 214 | Velo | Full application | Study how a substantial node catalog exposes signals, effects and mappings in a live set. | [Source](https://github.com/g1lg1l/velo) |
| 215 | ImWeb | Full application | Compare live composition with GLSL, input routing and its in-browser authoring flow. | [Source](https://github.com/imweb-project/ImWeb) |
| 216 | Phosphene | Full application | Compare selectable visual engines, projection routes and controller assignments in a browser. | [Source](https://beautifulengine.com/phosphene/) |
| 217 | Visualize by Noise Factor | Full application | Review per-binding ranges, inversion and conflict feedback, plus dual-deck cue recall. | [Source](https://github.com/noisefactorllc/visualize) |
| 218 | GLMixer | Historical application | Use as a reference for a spatial video mixing interface and grouping sources. | [Source](https://sourceforge.net/projects/glmixer/) |
| 219 | OpenTZT | Historical application | Check archival VJ clip and effects workflows, independent of modern hardware support. | [Source](https://sourceforge.net/projects/opentzt/) |
| 220 | FreeJ | Historical application | Review the layer mixer and script-control workflow as an early reference. | [Source](https://dyne.org/freej/) |
| 221 | Veejay | Full application | Compare live sampling and cue-style video improvisation under Linux. | [Source](https://github.com/game-stop/veejay) |

### Small instruments, artist tools and libraries (22)

| # | Project | Scope | Eidolarium comparison | Evidence |
| ---: | --- | --- | --- | --- |
| 222 | mumux | Instrument | Study how a compact shader assembly workflow serves both live coders and a mixer interface. | [Source](https://gitlab.com/unlessgames/mumux) |
| 223 | Visual Fiha | Instrument | Check whether its browser performance format provides a smaller embeddable model for preset controls. | [Source](https://gitlab.com/zeropaper/fiha) |
| 224 | proof-engine | Engine | Review how equations become attractors, fields and other editable generative scenes. | [Source](https://gitlab.com/mattbusel/proof-engine/-/blob/main/docs/INSTALL.md) |
| 225 | flux-ink | Library lead | Evaluate only as a reference for GPU vector strokes and pointer interaction. | [Source](https://gitlab.com/aiinnovator.nithesh/flux-ink) |
| 226 | vidz | Engine lead | Inspect the declared spring and subpixel motion pipeline as a kinetic-type reference. | [Source](https://gitlab.com/renich/vidz) |
| 227 | DRIFT | Instrument | Compare genuinely different authored families, including raymarching, fluid and reaction–diffusion. | [Source](https://github.com/kacperTheCat/drift-visuals) |
| 228 | PulseFrame | Instrument | Compare the lifecycle contract for separate raymarched, shader and mesh scenes. | [Source](https://github.com/morrisch3n/PulseFrame) |
| 229 | Resolume FFGL SDK | Plugin SDK | Compare how native video effects declare controls, compile shaders and interoperate with a host. | [Source](https://github.com/resolume/ffgl) |
| 230 | Prism Lite by mariobilly | Instrument | Compare browser shader stacking, beat bindings and video export. This is a separate project with a similar name. | [Source](https://github.com/mariobilly/prism-lite) |
| 231 | glitch-vj | Instrument | Review band-driven shader parameter assignment in a deliberately narrow instrument. | [Source](https://github.com/MiguelOcegueraM/glitch-vj) |
| 232 | Noisemaker | Library and engine | Review how a portable effect description can bridge shader runtimes without importing their assets. | [Source](https://github.com/noisefactorllc/noisemaker) |
| 233 | LYGIA | Library | Reference modular shader building blocks and their portability boundaries. | [Source](https://github.com/patriciogonzalezvivo/lygia) |
| 234 | regl | Library | Compare declarative WebGL state and resource lifecycles under live rendering. | [Source](https://github.com/regl-project/regl) |
| 235 | glslify | Library | Compare shader module provenance, import dependencies and offline bundling. | [Source](https://github.com/glslify/glslify) |
| 236 | Punctual | Language and instrument | Compare one language driving both visual parameters and sound. | [Source](https://github.com/dktr0/Punctual) |
| 237 | Signal Culture Modular Apps | Related suite | Study single-purpose video-processing controls and how separate instruments compose. | [Source](https://signalculture.org/sc-modular-apps.html) |
| 238 | VIDEO WAAAVES | Instrument | Review feedback, modulation and playable control design from an artist-built tool. | [Source](https://andreijaycreativecoding.com/VIDEO-WAAAVES-GETTING-STARTED) |
| 239 | AUTO_WAAAVE | Instrument | Study the author’s independently named hardware-focused video-effects workflow. | [Source](https://andreijaycreativecoding.com/AUTO_WAAAVE) |
| 240 | Spectrum Grid + Spout | Instrument | Compare multitouch performance controls and a compact Spout output workflow. | [Source](https://glitchlab.itch.io/spectrum-grid-spout-win-x64) |
| 241 | MIDIVid | Instrument | Use as a small reference for capturing visual and synthesized audio to the same file. | [Source](https://drumnunaut.itch.io/midivid) |
| 242 | Quantum VJ HD | Instrument | Compare constrained visual effects and touch-first usability. | [Source](https://warmplace.ru/soft/qvjhd/) |
| 243 | NeanderthalVJ | Instrument | Compare how musical sections and bands are exposed to creators and live performers. | [Source](https://nsku.studio/) |

### Server, capture and deployment references (9)

| # | Project | Scope | Eidolarium comparison | Evidence |
| ---: | --- | --- | --- | --- |
| 244 | MIDNOX Visualizer Studio | NAS rendering application | Compare browser render-queue progress, hardware fallback and export formats. | [Source](https://hub.docker.com/r/midnox1/midnox-studio) |
| 245 | Owncast | Production service | Study the operator experience for a self-hosted stream and browser playback. | [Source](https://hub.docker.com/r/owncast/owncast) |
| 246 | OvenMediaEngine | Production service | Compare ingest, recording and playback monitoring as separate responsibilities. | [Source](https://hub.docker.com/r/ovenmedialabs/ovenmediaengine) |
| 247 | SRS | Production service | Use published container packaging as a relay deployment reference. | [Source](https://hub.docker.com/r/ossrs/srs) |
| 248 | datarhei Restreamer | Production service | Compare container setup and visible relay configuration. | [Source](https://hub.docker.com/r/datarhei/restreamer) |
| 249 | Raveberry | Small deployment | Compare audio visualization as an optional service on small hardware. | [Source](https://hub.docker.com/r/raveberry/raveberry) |
| 250 | AzuraCast | Production service | Review service lifecycle and diagnostics for a deployable audio system. | [Source](https://hub.docker.com/r/azuracast/azuracast/tags) |
| 251 | Liquidsoap | Audio routing language | Compare explicit source and fallback scheduling. The linked image is third-party packaging. | [Source](https://hub.docker.com/r/phasecorex/liquidsoap) |
| 252 | Kdenlive | Full application | Review portable export presets and progress indicators. The linked image is LinuxServer.io packaging. | [Source](https://hub.docker.com/r/linuxserver/kdenlive) |
