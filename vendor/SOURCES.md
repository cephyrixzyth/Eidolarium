# Bundled playback libraries

The runtime uses the published browser distributions. Both are loaded from the local app.

| Local file | Upstream | Published distribution |
| --- | --- | --- |
| butterchurn-2.6.7.min.js | [Butterchurn](https://github.com/jberg/butterchurn) | [npm 2.6.7 browser build](https://cdn.jsdelivr.net/npm/butterchurn@2.6.7/lib/butterchurn.min.js) |
| milkdrop-preset-converter-0.1.2.min.js | [MilkDrop Preset Converter](https://github.com/jberg/milkdrop-preset-converter) | [npm 0.1.2 browser build](https://cdn.jsdelivr.net/npm/milkdrop-preset-converter@0.1.2/dist/milkdrop-preset-converter.min.js) |
| qrcode-generator-2.0.4.js | [QR Code Generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, MIT (see `qrcode-generator.LICENSE`) | npm qrcode-generator 2.0.4, `dist/qrcode.mjs` unchanged (sha256 ea91d711…b7c0). Draws the phone remote pairing code |
| gl-transitions-3.7.0.js | [GL Transitions](https://github.com/gl-transitions/gl-transitions), MIT (see `gl-transitions.LICENSE`; each shader keeps its author and licence header) | npm gl-transitions 3.7.0, `gl-transitions.json` (sha256 3b94475d…8a07): the 478 MIT transitions that need no extra texture, GLSL unchanged, wrapped as an ES module. `gl-transition-names.js` in the app folder lists their names for the cue menu |

| mediapipe/vision_bundle.mjs, mediapipe/vision_wasm_internal.js, mediapipe/vision_wasm_internal.wasm | [MediaPipe](https://github.com/google-ai-edge/mediapipe) Tasks Vision | npm @mediapipe/tasks-vision 0.10.21 (source map comment removed; the no-SIMD build is not shipped) |
| mediapipe/selfie_segmenter.tflite | MediaPipe Selfie Segmenter (square, float16) | storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/ |
| mediapipe/blaze_face_short_range.tflite | MediaPipe Face Detector (BlazeFace short range, float16) | storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/ (sha256 b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f) |
| mediapipe/gesture_recognizer.task | MediaPipe Gesture Recognizer (hand landmarks and signs, float16) | storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/ (sha256 97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482) |
| mediapipe/efficientdet_lite0.tflite | MediaPipe Object Detector (EfficientDet-Lite0, int8) | storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/latest/ (sha256 0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb) |
| mediapipe/pose_landmarker_lite.task | MediaPipe Pose Landmarker (lite, float16) | storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/ |
| onnxruntime/ort.webgpu.bundle.min.mjs, onnxruntime/ort-wasm-simd-threaded.asyncify.mjs, onnxruntime/ort-wasm-simd-threaded.asyncify.wasm | [ONNX Runtime](https://github.com/microsoft/onnxruntime) Web | npm onnxruntime-web 1.31.1. Not in Git: `tools/fetch-depth.py` downloads it for release builds (MIT, see `onnxruntime/LICENSE`) |
| depth-anything/model.onnx | [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) Small, ONNX export | huggingface.co/onnx-community/depth-anything-v2-small, `onnx/model.onnx`. Not in Git: `tools/fetch-depth.py` downloads it for release builds. The Small model is Apache-2.0 (see `depth-anything/LICENSE`); the Base, Large and Giant models are CC-BY-NC-4.0 and are not used |

The original MIT license notices accompany each library. MediaPipe and its models are published by Google under the Apache License 2.0 (see `mediapipe/LICENSE`). They run on this computer only: camera frames are never uploaded. Eidolarium converts the original .milk source on import. Shows store that source so a saved file can be opened and edited locally.
