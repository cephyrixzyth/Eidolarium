// Runs MediaPipe person segmentation, pose tracking or face detection off the main thread, so
// a 10 to 40 ms model never delays a program frame. Started by camera-ai.js.

// The MediaPipe loader is a classic script that it fetches with importScripts,
// which module workers lack. A synchronous fetch and a global eval do the same.
self.importScripts = (...urls) => {
  for (const url of urls) {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    xhr.send();
    if (xhr.status !== 200) throw new Error('Could not load ' + url);
    (0, eval)(xhr.responseText);
  }
};

const BASE = new URL('./vendor/mediapipe/', import.meta.url).href;
const FILESET = {
  wasmLoaderPath: BASE + 'vision_wasm_internal.js',
  wasmBinaryPath: BASE + 'vision_wasm_internal.wasm',
};
let task = null,
  kind = '',
  lastStamp = 0;

async function load(which, count = 1) {
  const vision = await import('./vendor/mediapipe/vision_bundle.mjs');
  kind = which;
  if (which === 'segment')
    task = await vision.ImageSegmenter.createFromOptions(FILESET, {
      baseOptions: { modelAssetPath: BASE + 'selfie_segmenter.tflite', delegate: 'CPU' },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
  else if (which === 'face')
    task = await vision.FaceDetector.createFromOptions(FILESET, {
      baseOptions: { modelAssetPath: BASE + 'blaze_face_short_range.tflite', delegate: 'CPU' },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.5,
    });
  else if (which === 'expression')
    task = await vision.FaceLandmarker.createFromOptions(FILESET, {
      baseOptions: { modelAssetPath: BASE + 'face_landmarker.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numFaces: count,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  else if (which === 'hands')
    task = await vision.GestureRecognizer.createFromOptions(FILESET, {
      baseOptions: { modelAssetPath: BASE + 'gesture_recognizer.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numHands: 2,
    });
  else if (which === 'things')
    task = await vision.ObjectDetector.createFromOptions(FILESET, {
      baseOptions: { modelAssetPath: BASE + 'efficientdet_lite0.tflite', delegate: 'CPU' },
      runningMode: 'VIDEO',
      scoreThreshold: 0.45,
      maxResults: 20,
    });
  else
    task = await vision.PoseLandmarker.createFromOptions(FILESET, {
      baseOptions: { modelAssetPath: BASE + 'pose_landmarker_lite.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'load') {
    try {
      await load(msg.kind, msg.count);
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err?.message || err) });
    }
    return;
  }
  if (msg.type !== 'frame' || !task) {
    msg.bitmap?.close?.();
    return;
  }
  const stamp = Math.max(Math.round(msg.stamp), lastStamp + 1);
  lastStamp = stamp;
  const started = performance.now();
  try {
    if (kind === 'segment') {
      let out = null;
      task.segmentForVideo(msg.bitmap, stamp, (result) => {
        const masks = result.confidenceMasks || [];
        // selfie_segmenter has one mask (the person); two-class models put the person second.
        const person = masks[masks.length > 1 ? 1 : 0];
        if (person) out = { width: person.width, height: person.height, data: person.getAsFloat32Array().slice() };
        masks.forEach((m) => m.close?.());
      });
      const ms = performance.now() - started;
      if (out) self.postMessage({ type: 'mask', id: msg.id, ms, ...out }, [out.data.buffer]);
      else self.postMessage({ type: 'mask', id: msg.id, ms, width: 0, height: 0, data: null });
    } else if (kind === 'face') {
      const result = task.detectForVideo(msg.bitmap, stamp);
      const W = msg.bitmap.width,
        H = msg.bitmap.height;
      // Boxes as fractions of the picture, so they fit any drawing size.
      const faces = (result.detections || []).slice(0, 8).map((d) => ({
        x: d.boundingBox.originX / W,
        y: d.boundingBox.originY / H,
        w: d.boundingBox.width / W,
        h: d.boundingBox.height / H,
        score: d.categories?.[0]?.score ?? 0,
      }));
      self.postMessage({ type: 'faces', id: msg.id, ms: performance.now() - started, faces });
    } else if (kind === 'expression') {
      const result = task.detectForVideo(msg.bitmap, stamp);
      const faces = (result.faceLandmarks || []).map((points, i) => ({
        points: Float32Array.from(points.flatMap(({ x, y, z }) => [x, y, z])),
        shapes: Object.fromEntries((result.faceBlendshapes?.[i]?.categories || []).map((c) => [c.categoryName, c.score])),
        matrix: [...(result.facialTransformationMatrixes?.[i]?.data || [])],
      }));
      self.postMessage({ type: 'expression', id: msg.id, ms: performance.now() - started, faces }, faces.map((f) => f.points.buffer));
    } else if (kind === 'hands') {
      const result = task.recognizeForVideo(msg.bitmap, stamp);
      const hands = (result.landmarks || []).map((points, i) => {
        const best = result.gestures?.[i]?.[0];
        return {
          points: points.map(({ x, y }) => ({ x, y })),
          world: result.worldLandmarks?.[i]?.map(({ x, y, z }) => [x, y, z]) || null,
          side: result.handedness?.[i]?.[0]?.categoryName === 'Left' ? 'left' : 'right', // the person's own
          sign: best && best.score > 0.5 && best.categoryName !== 'None' ? best.categoryName : '',
        };
      });
      self.postMessage({ type: 'hands', id: msg.id, ms: performance.now() - started, hands });
    } else if (kind === 'things') {
      const result = task.detectForVideo(msg.bitmap, stamp);
      self.postMessage({ type: 'things', id: msg.id, ms: performance.now() - started, things: (result.detections || []).map((d) => d.categories?.[0]?.categoryName || '') });
    } else {
      const result = task.detectForVideo(msg.bitmap, stamp);
      const landmarks = result.landmarks?.[0]?.map((l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility })) || null;
      self.postMessage({ type: 'pose', id: msg.id, ms: performance.now() - started, landmarks, world: result.worldLandmarks?.[0]?.map(({ x, y, z }) => [x, y, z]) || null });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message || err), id: msg.id });
  } finally {
    msg.bitmap.close?.();
  }
};
