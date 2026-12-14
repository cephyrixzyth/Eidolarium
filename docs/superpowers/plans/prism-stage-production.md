# Prism Stage production implementation plan

**Goal**  
Turn the reviewed backlog into testable changes for recording, audio integration, performance controls, artwork, XR, and venue operations.

**Execution**  
Use test-driven development and execute the locally testable work in order. Preserve the current Prism Stage work on its development branch. Build Audiotheca changes in an isolated worktree from its upstream baseline.

| Order | Work and implementation boundary | Acceptance |
| --- | --- | --- |
| 1 | **Recording.** Keep the Chromium full Stage download/decode regression. Extend it with timed source markers and repeat for supported codec combinations. Record frame advancement, waveform level, relative A/V timing, and behavior when a source disappears. | Decode a moving frame sequence and identify the matching audio marker. Verify cancel, stop and retry. Report native hardware and platform results separately. |
| 2 | **Audiotheca master send.** Add a local WebRTC audio-only connection. Use explicit offer and answer exchange initially. Connect a temporary output to the DJ post-fader output or Studio master. Reuse Prism’s Web Audio input and recording graph. | Connect across separate app origins. Capture the master tone alone with separate cue and monitor tones present. Verify stop, interrupted pairing, reconnect and source switching. |
| 3 | **Named artwork input.** Inspect the existing layer settings and runtime overrides. Surface compatible typed parameters using stored layer and parameter IDs. Reuse macro routing for pointer, keyboard, MIDI and XR. Save binding range and input precedence in the rig. | Adjust two distinct parameters from two devices. Reload a rig, rename or remove a layer, and open pre-binding shows. Verify undo and save/load. |
| 4 | **Original artwork packs.** Add independent scene families for 3D forms, fluid or reaction–diffusion motion, audio-driven geometry, feedback and projection surfaces. Add catalog filters for engine and control affordances. Rebuild the downloadable pack and rendered previews. | Prove different rendering rules, moving output, useful edit controls and preserved published preset IDs. Verify exports against their recipes. |
| 5 | **XR performance workspace.** Extend the current panel with recentering, resizing, cue selection and input feedback. Handle controller, hand and touchscreen actions through named bindings. | Simulate entry and exit locally. On devices, verify VR, handheld AR and headset passthrough, including denial, tracking loss, session restart and fallback. |
| 6 | **Show preflight.** Present missing media, disconnected outputs, silent inputs and scheduler health using the existing status sources. Provide an operator test pattern and route checks. | Rehearse a two-output show with missing assets, a disconnected route and a recovering input. Verify cue take, restart and packaging. |
| 7 | **Remaining integrations.** Add Spout receive for Windows, Syphon receive for macOS, qualify the native Link route, and implement documented CDJ metadata where available. Defer wider transport changes until existing hardware behavior is measured. | Verify the operating system, runtime and real sender for each connector. Exercise connection, failure and recovery without disrupting existing inputs. |
| 8 | **Release qualification.** Validate the portable and container delivery paths, live Unraid, hardware lighting and NDI, and record the supported browser/device matrix. | Use the same tagged source for build and delivery. Verify release checksums, registry digests, packaged startup and real installation behavior. |

### Evidence at start

- The full Stage download already passed in Windows Chromium with the compiled fake NDI runtime. The decoded file had an animated picture and a non-silent audio signal. Relative A/V timing is unmeasured.
- The dedicated send requires a source in each Audiotheca mode. The upstream inspection found a DJ post-fader output with a separate cue bus and a Studio master with a separate monitor bus.
- The competitor register has 252 entries. Use its source comparisons to choose tasks and fixtures. Verify behavior on the intended release and platform before turning a published claim into a product requirement.

### Execution status

| Phase | Verified local slice | Remaining |
| --- | --- | --- |
| Recording | Full Stage download decoded moving video and non-silent fake NDI audio. The file playback fixture now reports markers from a local track and the Stage canvas. Set `PRISM_STRICT_AV_SYNC=1` to check the 250 ms target. | Investigate the roughly 0.36–0.48 s skew measured in isolated playback on Windows Chromium. Qualify long takes, source loss and the codec/browser matrix. |
| Audiotheca | Audio-only WebRTC send and receive across separate origins. Browser fixtures checked Studio and DJ master signals, isolation and receiver disconnect. | Exercise live mixes, desktop packaging, and sender restart. |
| Artwork controls | Saved layer targets bind to shared macro inputs. Stage smoke drove opacity through the macro and unit coverage verified ranges and duplicate handling. | Validate imported rigs across input devices and add direct binding provenance. |
| Presets | Added a raymarched solid and an audio spectrum instrument. Rendered 30 kinetic studies and preserved all 3,100 prior pack entries byte-for-byte. The browser verified the engine filter against the kinetic bank. | Broader fluid, feedback and projection-native packs. |
| XR | Added cue controls, resize, recenter and exit. Simulated sessions verified rendering and cue target selection. | Check placement, recentering and tracking loss on a physical headset and handheld AR. |
| Preflight | Checks clips, local/window routes, network receiver count and active audio. Stage exposes the local test grid. | Per-route recovery rehearsal and scheduler diagnostics. |
| Connectors and release | A local portable preview passed archive, checksum, link and launcher checks. The local container served Stage as UID 10001 on a read-only filesystem. | Spout and Syphon receive, native Link, CDJ metadata, physical lighting and NDI, live Unraid and qualification of a tagged release. |
