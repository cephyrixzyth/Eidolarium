// What the studio takes from three.js, bundled to vendor/three-<version>.min.js.
// To rebuild (in an empty folder outside the repository):
//   npm install three@0.188.0 esbuild@0.28.2 && cp <repository>/tools/three-entry.mjs .
//   npx esbuild three-entry.mjs --bundle --format=esm --minify --legal-comments=eof --outfile=three-0.188.0.min.js
export {
  AmbientLight, AnimationMixer, Box3, CanvasTexture, Color, DataTexture, DataUtils, DirectionalLight, EquirectangularReflectionMapping, FloatType, Group, HalfFloatType, LinearFilter, LoadingManager,
  MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, PerspectiveCamera, PMREMGenerator, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
export { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
export { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
export { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
export { GaussianSplatPLYLoader } from 'three/examples/jsm/loaders/GaussianSplatPLYLoader.js';
export { SPLATLoader } from 'three/examples/jsm/loaders/SPLATLoader.js';
export { KSPLATLoader } from 'three/examples/jsm/loaders/KSPLATLoader.js';
export { SPZLoader } from 'three/examples/jsm/loaders/SPZLoader.js';
export { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
export { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
export { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
