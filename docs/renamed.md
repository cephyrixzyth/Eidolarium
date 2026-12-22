# Coming from Prism Stage

Eidolarium was called Prism Stage until December 2026. Every name now follows the new one, and the old names are still understood, so an update needs no preparation. New files and settings use the new names only.

| What | New name | What happens to the old one |
| --- | --- | --- |
| Server settings | `EIDOLARIUM_*`, such as `EIDOLARIUM_ACCOUNTS` | `PRISM_*` still works. The log names the new one to use. If both are set, the new one wins. |
| Data folder outside Docker | `~/.eidolarium` | `~/.prism-stage` is renamed at the first start. |
| Docker image | `cephyrixzyth/eidolarium` | `cephyrixzyth/prism-stage` gets the same releases. The `/config` folder is the same. |
| Shows, artwork, settings and layout files | `.eidolarium.json`, `.eidolshow.zip`, `.eidolart.json`, `.eidolarium.flame` | Old files open. Saving one writes the new format. |
| Saved work in the browser | keys starting `eidolarium.` | Shows, settings and video clips move over when the studio first opens. A large clip library can make that first start slower. |
| OSC addresses | `/eidolarium/...` | `/prism/...` still controls the studio, and feedback is sent under both names. |
| Shader inputs | `eidolariumAudio`, `eidolariumControls`, `eidolariumBeat`, `eidolariumSpectrum`, `eidolariumSpectrumHistory` | Shaders that use `prismAudio` and the rest still compile. |
| Request headers | `X-Eidolarium-Bridge`, `X-Eidolarium-Pin`, `X-Eidolarium-Token` | `X-Prism-*` still works. |
| HTTPS certificate authority | `Eidolarium local CA`, `eidolarium-ca.crt` | An authority you already made is kept, under its old name, so devices that trust it keep trusting it. |
| MCP server | `eidolarium_mcp.py` | `prism_mcp.py` is gone. Change the path where you registered it. |

## Going back to an older version

Files saved with the new names do not open in v0.4.0 or earlier, and those versions do not see browser work that has moved. Export your shows before the update if you may want to go back.
