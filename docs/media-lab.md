# Media and sprite layers

Choose **Media & sprites** for a workshop layer. The default source is an editable vector star. The layer produces RGBA pixels, which allows sprites, keyed video and transparent images to reveal layers below them. The reference for sprites and webcam imagery is the MilkDrop 3 creator’s feature description. Eidolarium stores this authoring model in a native composition. [MilkDrop 3](https://github.com/milkdrop2077/MilkDrop3)

## Vector and text

Choose a starter sprite, drag a vertex, or select a vertex and use the arrow keys in the drawing pad. **Insert vertex** adds a handle between the selection and its successor. **Remove vertex** deletes the selection. The editor supports three through 32 vertices. Edit fill color, stroke color and stroke width in Ink.

A text sprite accepts multiple lines and up to 256 characters. Choose its typeface, font weight, fill and outline. Exact glyph shapes depend on the fonts installed on the playback computer. Both sprite types can rotate at a set rate or respond to workshop keyframes and audio modulation through their media size, angle and alpha controls.

## Images

Choose a local raster image: PNG, JPEG, WebP, GIF, AVIF or BMP, and also TIFF, Photoshop (.psd, .psb), Targa (.tga), .hdr and .exr, which browsers can't open by themselves. The first frame or page is read; a Photoshop file gives its flattened picture, so save it with *Maximize Compatibility*. The picture is downsized to at most 1,600 pixels along its longest side, or 2,560 or 3,840 with **Settings › Defaults › Largest picture**. It is encoded as a WebP that keeps transparency, and made smaller still when it would take more than 256 KiB (640 KiB at 2,560 pixels, 1.25 MiB at 3,840). A show holds 8 MB in all, and versions of Eidolarium before this setting can't open a show with a larger picture. The artwork contains this encoded image, so it travels with a saved show. Source image files stay on the importing computer.

## Video

Choose a self-contained MP4, WebM, Ogg, AVI or HAP file using a codec supported by the playback browser. Eidolarium checks that it can decode the video, computes a content fingerprint and saves the file into the current studio origin's IndexedDB. The artwork stores the fingerprint, filename, dimensions, duration and size. Only video frames enter the layer. Select a separate audio input on the stage for audio-reactive animation.

- **HAP** files (.mov), the format of many VJ clip packs, are converted to WebM when you add them, since browsers can't play HAP. Hap, Hap Alpha, Hap Q, Hap Q Alpha and Hap R are read, in Chrome and Edge. Pictures larger than 3840 pixels are scaled down, transparent parts become black (use the Screen or Add blend), and the sound is left out. The converted clip has its own fingerprint, so the original can't relink a show: move shows to another computer as a show package. Files in DXV, ProRes and other studio formats are named, so you know to export them again as HAP or MP4; for Resolume's DXV packs see [Bringing in Resolume packs](resolume-import.md).
- Set **Clip in** and **Clip out** in seconds. An out point of zero uses the file end. With looping enabled, time wraps inside this interval. With looping disabled, the layer holds the last frame in the interval. Clip speed scales the time inside this layer independently of the show clock.
- **Contain** preserves the image aspect ratio with transparent margins. **Cover** fills the output and crops overflow. **Stretch** maps the source directly to the output dimensions. Media size, mirror and rotation apply after choosing this fit.
- On another computer, browser profile or local studio port, open the layer and use **Relink original file**. Its fingerprint must match the saved reference. Use **Choose or replace clip** to change the design to a different file. Clearing browser site storage removes the local clips. Keep the source videos with the installation handoff.
- Live playback draws the latest decoded frame and requests frames for the advancing studio clock. Offline sequences await the browser’s seek before composing each frame. Browser codec support, frame timestamps and decoding throughput determine available timing precision.

The fingerprint hashes each ordered four-mebibyte chunk using SHA-256 and hashes the version marker, total file length and concatenated chunk digests. Matching a file is independent of its name or modification date. Video data stays outside the show JSON.

## Animated GIFs and image sequences

Choose **Animated GIF or image sequence** in the video controls.

- One animated GIF, WebP or PNG keeps its own frame timing.
- Several stills chosen together play in name order, so `frame2.png` comes before `frame10.png`, at **Stills per second**.

Eidolarium converts the frames into a WebM clip with WebCodecs and stores it like any other clip, so trim, loop, speed, fit and offline rendering all work. Transparent areas become black; use a Screen or Add blend, or the chroma key, to drop them. Images larger than 1920 pixels are scaled down, and a sequence can have up to 3,000 frames. **Download converted clip** saves the WebM; keep it with the installation handoff, because converting the same files again in another browser may not give a byte-identical clip for **Relink original file**. Conversion needs Chrome or Edge.

## Camera

Choose **Live camera**, then **Enable camera**. The browser requests video access to its default camera. Opening a show or creating a camera layer does not request permission. **Stop camera** stops the active video tracks for this studio. Removing the final owning player and camera editor also stops the tracks. Camera access ends when the studio page closes.

Camera permission belongs to this browser session and device. Run the studio on localhost or HTTPS. If the operating system or browser denies the request, the editor displays the access error. Live shows can use the device as an input. For a repeatable offline export, use a saved clip or disable the camera layer. [Browser camera capture](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

**Stop motion and time-lapse**, under the camera's buttons, takes pictures from it one by one or at a steady pace, and makes a clip of them that then plays in this layer. [How it works](performing.md#clip-layers)

## 360, fisheye and letterboxed sources

**360 and fisheye** tells the layer how the picture was taken: a 2:1 panorama, a 180° fisheye or a domemaster. The layer then shows a flat view into it. Pan, tilt, roll and angle of view can be animated or bound like the other media controls.

**3D picture** is for photos and videos that hold one picture for each eye, side by side or one over the other. *Squeezed* means that each half is pressed into half the room, as most 3D videos are. **Show 3D as** then decides what the layer shows: one eye in ordinary 2D, both for red and cyan glasses, or both again for a 3D television or projector (side by side, over and under, or line by line). For line by line, the output has to run at the exact pixels of the screen. **3D depth** moves the two pictures apart or together, which brings everything nearer or farther. When near things look far, use **Swap the eyes**. Works together with 360 and fisheye. For a headset, see [VR and AR](performing.md#pointer-keyboard-and-xr-controls).

**Crop black bars** watches a camera, NDI, Spout or video layer and cuts away matching black bars at the top and bottom or at the sides. It waits until the bars hold still for a second and a half, and shows the whole picture again at once when they go.

## Chroma key and alpha

Choose the key color and enable the key. Tolerance controls which chroma differences become transparent and edge softness controls the transition to the original alpha. The algorithm compares the two chroma components of the source pixel to the chosen key color and multiplies the result by its existing alpha. Media alpha multiplies the whole layer. The live chroma pass uses up to about 460,800 pixels and scales the result to the layer surface. Use a venue test to judge edge detail at your projector resolution.

## Verification

Run the local studio, then run `node tests/media-smoke.cjs` with Playwright and Chromium available. Optional environment variables are `EIDOLARIUM_URL`, `EIDOLARIUM_PLAYWRIGHT` and `EIDOLARIUM_CHROME`. The test uses a generated three-color video in `tests/fixtures/media-rgb.webm` and a synthetic RGBA image. It samples decoded and keyed pixels, seeks forward and backward, reads the pixels of PNG frames exported by the studio’s sequence renderer, exercises trim and looping, reopens local storage, relinks a missing file and checks the permission-denied and granted fake-camera paths. The test uses an isolated browser profile.
