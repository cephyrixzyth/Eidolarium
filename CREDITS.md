# Credits

Eidolarium's own code and artwork are under the [MIT License](LICENSE). It also carries work by other people, under their own terms.

## In this repository

| What | By | Licence |
| --- | --- | --- |
| [Butterchurn](https://github.com/jberg/butterchurn), the MilkDrop player | Jordan Berg | MIT, `vendor/butterchurn.LICENSE` |
| [MilkDrop Preset Converter](https://github.com/jberg/milkdrop-preset-converter) | Jordan Berg | MIT, `vendor/converter.LICENSE` |
| [projectM](https://github.com/projectM-visualizer/projectm), the second MilkDrop player, with small changes ([source and build](tools/projectm)) | The projectM Team | LGPL 2.1, `vendor/projectm/LICENSE` |
| hlslparser, projectm-eval, GLM, SOIL2 and Emscripten's libraries, inside projectM | Unknown Worlds Entertainment; The projectM Team; G-Truc Creation; Jonathan Dummer, Martin Lucas Golini, Sean Barrett and Google; Emscripten, musl and LLVM authors | MIT, public domain and Apache 2.0, `vendor/projectm/NOTICE.txt` |
| hlslparser, core-js and Lodash, inside that converter | Unknown Worlds Entertainment; Denis Pushkarev; JS Foundation and contributors | MIT, `vendor/adapted-code.LICENSE` |
| MilkDrop blend patterns in `milk-blend-patterns.js`, adapted from [Lactea](https://github.com/M0Rf30/lactea) and the MilkDrop 2 source | The Lactea Authors; Nullsoft | MIT; BSD 3-Clause, `vendor/adapted-code.LICENSE` |
| Simplex noise in the Cells & Grain presets, from [webgl-noise](https://github.com/ashima/webgl-noise) | Ashima Arts, Stefan Gustavson | MIT, `vendor/adapted-code.LICENSE` |
| The random-number function in the Projection art presets, patches, shader snippets and starters, after [Hash without Sine](https://www.shadertoy.com/view/4djSRW) | David Hoskins | MIT, `vendor/adapted-code.LICENSE` |
| [GL Transitions](https://gl-transitions.com) | Each transition names its author, in the menu and in `vendor/gl-transitions-3.7.0.js` | MIT, `vendor/gl-transitions.LICENSE` |
| [three.js](https://threejs.org), which reads and draws 3D models | three.js authors | MIT, `vendor/three.LICENSE` |
| [fflate](https://github.com/101arrowz/fflate), [meshoptimizer](https://github.com/zeux/meshoptimizer), [ktx-parse](https://github.com/donmccurdy/KTX-Parse) and [zstddec](https://github.com/donmccurdy/zstddec) with [Zstandard](https://github.com/facebook/zstd), inside three.js | Arjun Barrett; Arseny Kapoulkine; Don McCurdy; Meta | MIT and BSD, `vendor/three.LICENSE` |
| [Draco](https://github.com/google/draco), for compressed 3D models | Google | Apache 2.0, `vendor/draco/LICENSE` |
| [Basis Universal](https://github.com/BinomialLLC/basis_universal), for KTX2 textures of 3D models | Binomial LLC | Apache 2.0, `vendor/basis/LICENSE` |
| [QR Code Generator](https://github.com/kazuhikoarase/qrcode-generator), only to check Eidolarium's own QR codes in the tests | Kazuhiko Arase | MIT, `tests/fixtures/qrcode-generator.LICENSE` |
| [MediaPipe](https://github.com/google-ai-edge/mediapipe) Tasks Vision and its models | Google | Apache 2.0, `vendor/mediapipe/LICENSE` |
| [Tesseract](https://github.com/tesseract-ocr/tesseract) with [Tesseract.js](https://github.com/naptha/tesseract.js) and its English data, for reading text from the camera | The Tesseract authors; Balearica, jeromewu and others | Apache 2.0, `vendor/tesseract/LICENSE` |
| IBM Plex Sans and IBM Plex Mono | IBM Corp. | SIL Open Font License, `fonts/ibm-plex.OFL` |
| Instrument Serif | The Instrument Serif Project Authors | SIL Open Font License, `fonts/instrument-serif.OFL` |

Release packages may add [ONNX Runtime](https://github.com/microsoft/onnxruntime) (Microsoft, MIT) and [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) (Apache 2.0). The Microsoft Store package and players made with `--with-python` hold [Python](https://www.python.org) (Python Software Foundation License, `python/LICENSE.txt`). Versions, download addresses and checksums are in [vendor/SOURCES.md](vendor/SOURCES.md).

## What it learned from

MilkDrop (Ryan Geiss) and MilkDrop 3, Zone Rings (John Biddiscombe), JWildfire and JWildfireSwan (Andreas Maschke), John E. Pearson's reaction-diffusion patterns, ISF (Vidvox) and Resolume Arena. Apart from the adapted code listed above, Eidolarium's versions are its own code, written after studying documentation, papers, measurements and, for MilkDrop, Zone Rings and JWildfire, published source code. No presets or artwork from those programs are included. [RESEARCH.md](RESEARCH.md) says what came from where.

## In your own shows

Presets, shaders, pictures and clips you import keep their authors and licences. Many MilkDrop presets carry no licence at all, and Shadertoy code is CC BY-NC-SA 3.0 unless its author says otherwise. Keep the author's name in the preset's name. For pictures and clips found with **Find online…**, the show keeps the maker and licence under **Media credits**.

## Something of yours is here and should not be

Open an [issue](https://github.com/cephyrixzyth/Eidolarium/issues/new) with the file or preset name and a link that shows the work is yours. If you would rather not write in public, say only that you have a rights question, and we will agree on a way to talk. The work is taken out of the next version while the question is open, and stays out unless you agree otherwise. If only the credit is wrong, say how you want to be named.
