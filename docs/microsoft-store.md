# Microsoft Store package

For whoever publishes Eidolarium. The [Windows app workflow](../.github/workflows/windows-app.yml) builds the package on every release tag, installs it on Windows, checks that the studio opens and closes, and keeps the `.msix` with the run under *Artifacts*.

The package holds the studio, Python and a small starter program. It opens in a window of its own in Edge or Chrome, and stops when that window closes. The Store updates it, so the studio's own updater stays out of the way.

## Once

1. Open a developer account at [developer.microsoft.com/microsoft-store/register](https://developer.microsoft.com/en-us/store/register). Microsoft checks your identity. The publisher name you choose is public.
2. In [Partner Center](https://partner.microsoft.com/dashboard), choose **New product**, then **MSIX or PWA app**, and reserve the name *Eidolarium*.
3. Under **Product identity**, copy the three values into `store/identity.json`: *Package/Identity/Name* to `name`, *Package/Identity/Publisher* to `publisher`, *PublisherDisplayName* to `publisherName`. They are public, not secret. Commit the file.
4. Check the rights to everything in the package. The Store asks you to declare that you may distribute it, and [CREDITS.md](../CREDITS.md) lists what is included.

No certificate is needed: the Store signs the package.

## For each version

1. Download `eidolarium-store-package` from the workflow run of the tag and unzip it.
2. In Partner Center start a submission and upload the `.msix` under **Packages**.
3. Fill in the rest from below and choose **Submit for certification**.

The package version is one ahead in its first number, because the Store refuses versions that begin with 0: 0.5.0 becomes 1.5.0.0, and 1.0.0 will be 2.0.0.0.

## Text for the listing

**Category:** Music, or Photo & video. **Privacy policy:** `https://github.com/cephyrixzyth/Eidolarium/blob/main/docs/privacy.md`. **Support:** `https://github.com/cephyrixzyth/Eidolarium/issues`

**Description**

> Needs Microsoft Edge or Google Chrome. Edge comes with Windows.
>
> Eidolarium is a studio for live visuals. Play thousands of looks that move with the music, line them up as cues, and map the picture onto walls, screens and objects.
>
> Start from a ready show for techno, house, ambient, a live band, a stream or a wedding, then change it as it plays. Shows and clips stay on your computer.
>
> AI pictures, AI video and the show assistant are optional and use a service you choose and enter yourself. Report a problem with a result through the support link.

**Features**

- Audio-reactive presets, shaders and particle looks
- Cue lists with timing, transitions and undo
- Projection mapping on several outputs
- MIDI, OSC, Ableton Link, DMX lights, NDI and Spout
- A remote for your phone
- Recording and streaming

**Search terms:** VJ, visuals, projection mapping, music visualizer, MilkDrop, live show, DMX

**Notes for certification**

> The app starts a web server that answers only on this computer (127.0.0.1:4863) and shows it in an Edge window. No account or sign-in is needed. To test: open the app, choose Start in the sidebar, then any starter show. Closing the window ends the app.
> Generative AI is optional, off until the user enters their own service, and disclosed in the description.

**Why runFullTrust is needed**

> Eidolarium is a desktop program (Python and Win32). It sends lighting data over UDP, reads MIDI and NDI devices, and starts the browser window that shows the studio.
