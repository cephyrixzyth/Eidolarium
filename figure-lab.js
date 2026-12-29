// Animated 3D models as a layer: GLB, glTF and FBX files with their own
// materials, animations and morph targets, on the beat or on the clock.
// three.js reads and draws them; figure-model.js holds the settings and timing.
import { buildForm, copy, element, withMotion } from './lab-form.js';
import { copiesOf } from './solid-lab.js';
import { hdrKind, readHdr } from './hdr-image.js';
import { storedBlob, storeModel } from './media-assets.js';
import { color, fileRow } from './vector-lab.js';
import { livingFace, follow, soundMouth } from './puppet-model.js';
import { createRig, vrmOf } from './puppet-rig.js';
import { cameraRow, watchPerson } from './puppet-sight.js';
import { FIGURE_LOOKS, MORPH_BANDS, PUPPETS, createPace, figureDefaults, figureLimits, figureMotion, moveMix, moveTime, validateFigure } from './figure-model.js';

const MAX_BYTES = 200 * 1024 * 1024;
let library = null;
const three = () => (library ||= import('./vendor/three-0.188.0.min.js'));

// ---- Reading ----

const WHITE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
function gltfText(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const binary = view.getUint32(0, true) === 0x46546c67;
  return JSON.parse(new TextDecoder().decode(binary ? bytes.subarray(20, 20 + view.getUint32(12, true)) : bytes));
}
/** Refuses what cannot work, with what to do about it. */
export function checkGltf(doc) {
  const outside = (list) => (list || []).some((b) => b.uri && !b.uri.startsWith('data:'));
  if (outside(doc.buffers) || outside(doc.images)) throw new Error('That model needs other files beside it. Export it as one .glb file.');
}
// The texture formats this graphics card reads, asked once: KTX2 textures are
// unpacked to one of them and stay small in graphics memory.
let formats = null;
function textureFormats() {
  if (!formats) {
    const gl = document.createElement('canvas').getContext('webgl2');
    const names = new Set(gl?.getSupportedExtensions() || []);
    formats = { extensions: { has: (name) => names.has(name), get: () => null } };
    // The names are all that is kept, but one format is asked for its profiles.
    if (names.has('WEBGL_compressed_texture_astc')) {
      const profiles = gl.getExtension('WEBGL_compressed_texture_astc').getSupportedProfiles();
      formats.extensions.get = () => ({ getSupportedProfiles: () => profiles });
    }
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return formats;
}
export async function readFigure(blob) {
  const T = await three(),
    data = await blob.arrayBuffer(),
    bytes = new Uint8Array(data);
  const manager = new T.LoadingManager();
  // Nothing outside the file is ever fetched; a texture that is missing is white.
  manager.setURLModifier((url) => (/^(data|blob):/.test(url) || /vendor\/(draco|basis)\//.test(url) ? url : WHITE));
  let root, clips,
    vrm = null;
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 20)).match(/^(Kaydara FBX Binary|; FBX)/)) {
    root = new T.FBXLoader(manager).parse(data, '');
    clips = root.animations;
  } else {
    let doc;
    try {
      doc = gltfText(bytes);
    } catch {
      throw new Error('That file is not a readable GLB or glTF model.');
    }
    checkGltf(doc);
    const draco = new T.DRACOLoader(manager).setDecoderPath('vendor/draco/').setWorkerLimit(1);
    const ktx = doc.extensionsUsed?.includes('KHR_texture_basisu') ? new T.KTX2Loader(manager).setTranscoderPath('vendor/basis/').setWorkerLimit(2).detectSupport(textureFormats()) : null;
    try {
      const gltf = await new T.GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(T.MeshoptDecoder).setKTX2Loader(ktx).parseAsync(data, '');
      root = gltf.scene;
      vrm = vrmOf(doc);
      if (vrm) {
        // A copy of the figure still knows which part of the file each piece came from.
        for (const [o, from] of gltf.parser.associations) {
          if (!o.isObject3D) continue;
          if (from.nodes !== undefined) o.userData.node = from.nodes;
          if (from.meshes !== undefined) o.userData.mesh = from.meshes;
        }
        if (vrm.backwards) {
          // The older files look away from the viewer.
          const front = new T.Group();
          root.rotation.y = Math.PI;
          front.add(root);
          root = front;
        }
      }
      clips = gltf.animations;
    } finally {
      draco.dispose();
      ktx?.dispose();
    }
  }
  // The layer brings its own light.
  const lights = [], shapes = new Set();
  let drawn = 0;
  root.traverse((o) => {
    if (o.isLight) lights.push(o);
    if (o.isMesh || o.isPoints || o.isLine) drawn++;
    if (!o.isMesh) return;
    o.frustumCulled = false; // the box of a posed figure is not that of its mesh
    for (const name of Object.keys(o.morphTargetDictionary || {})) shapes.add(name);
  });
  for (const l of lights) l.removeFromParent();
  if (!drawn) throw new Error('There is nothing to draw in that model.');
  // Two animations may carry one name.
  const seen = new Map();
  clips = clips.filter((c) => c.duration > 0 && c.tracks.length);
  clips.forEach((c, i) => {
    const name = (c.name || 'Animation ' + (i + 1)).slice(0, 90),
      n = (seen.get(name) || 0) + 1;
    seen.set(name, n);
    c.name = n > 1 ? name + ' (' + n + ')' : name;
  });
  return { T, root, vrm, clips, moves: clips.map((c) => c.name).slice(0, 400), shapes: [...shapes].map((n) => n.slice(0, 100)).slice(0, 400) };
}
const read = new Map(); // hash -> promise of readFigure()
function figureOf(file) {
  let p = read.get(file.hash);
  if (!p) {
    p = storedBlob(file).then((blob) => {
      if (!blob) throw new Error(file.name + ' is missing on this computer. Open the file again.');
      return readFigure(blob);
    });
    p.catch(() => read.delete(file.hash));
    read.set(file.hash, p);
    if (read.size > 6) read.delete(read.keys().next().value);
  }
  return p;
}

// A picture of a whole surrounding (.hdr or .exr, twice as wide as high) that lights the model.
async function readSky(blob) {
  const T = await three(),
    { data, width, height, channels } = await readHdr(blob);
  if (Math.abs(width / height - 2) > 0.02) throw new Error('Choose a picture of the whole surrounding, twice as wide as it is high.');
  // Smaller is enough for light and a backdrop, and saves graphics memory.
  const by = Math.max(1, Math.ceil(width / 4096)),
    w = Math.floor(width / by),
    h = Math.floor(height / by),
    half = new Uint16Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        if (c < 3) for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) sum += Math.min(65000, Math.max(0, data[((y * by + j) * width + x * by + i) * channels + (channels < 3 ? 0 : c)] || 0));
        half[((h - 1 - y) * w + x) * 4 + c] = T.DataUtils.toHalfFloat(c < 3 ? sum / (by * by) : 1);
      }
  const texture = new T.DataTexture(half, w, h, undefined, T.HalfFloatType, T.EquirectangularReflectionMapping, undefined, undefined, T.LinearFilter, T.LinearFilter);
  texture.needsUpdate = true;
  return texture;
}
const skies = new Map(); // hash -> promise of readSky()
function skyOf(file) {
  let p = skies.get(file.hash);
  if (!p) {
    p = storedBlob(file).then((blob) => {
      if (!blob) throw new Error(file.name + ' is missing on this computer. Open the file again.');
      return readSky(blob);
    });
    p.catch(() => skies.delete(file.hash));
    skies.set(file.hash, p);
    if (skies.size > 4) skies.delete(skies.keys().next().value);
  }
  return p;
}

// ---- Drawing ----

// One WebGL context draws every model layer, so many layers stay cheap.
let shared = null;
function renderer(T) {
  if (shared) {
    shared.users++;
    return shared;
  }
  const canvas = document.createElement('canvas');
  const gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  gl.toneMapping = T.NeutralToneMapping;
  gl.setClearColor(0, 0);
  const prem = new T.PMREMGenerator(gl);
  const room = prem.fromScene(new T.RoomEnvironment(), 0.04).texture;
  prem.dispose();
  shared = { gl, canvas, room, skies: new Map(), users: 1 };
  return shared;
}
// The light a surrounding gives, worked out once.
function skyLight(T, hub, sky) {
  let light = hub.skies.get(sky);
  if (!light) {
    const prem = new T.PMREMGenerator(hub.gl);
    light = prem.fromEquirectangular(sky);
    prem.dispose();
    hub.skies.set(sky, light);
    for (const old of hub.skies.keys())
      if (hub.skies.size > 4) {
        hub.skies.get(old).dispose();
        old.dispose();
        hub.skies.delete(old);
      }
  }
  return light.texture;
}
function release() {
  // Kept a moment longer: the next cue often has a model too.
  if (shared && !--shared.users)
    setTimeout(() => {
      if (!shared || shared.users) return;
      shared.room.dispose();
      for (const [sky, light] of shared.skies) {
        light.dispose();
        sky.dispose();
      }
      shared.gl.dispose();
      shared.gl.forceContextLoss();
      shared = null;
    }, 8000);
}

function player(canvas, initial, prepared, options = {}) {
  const out = canvas.getContext('2d');
  let s = initial,
    kit = null,
    gone = false,
    watch = null,
    face = null,
    lonely = 9,
    before = null;
  function sight() {
    const on = !options.offline && ['camera', 'voice'].includes(s.puppet),
      want = { faces: 1, hands: s.puppetBody, body: s.puppetBody };
    if (!on) {
      watch?.dispose();
      watch = null;
    } else if (watch) watch.want(want);
    else watch = watchPerson(want);
  }
  const pace = createPace();
  function build(figure) {
    drop();
    if (!figure?.root) return;
    const { T } = figure;
    const stage = { T, figure, hub: renderer(T), scene: new T.Scene(), copies: [], used: '' };
    const camera = new T.PerspectiveCamera(35, 1, 0.05, 200);
    const sun = new T.DirectionalLight(),
      fill = new T.AmbientLight();
    stage.scene.add(sun, sun.target, fill);
    stage.scene.environment = stage.hub.room;
    Object.assign(stage, { camera, sun, fill });
    // How big the figure is, over a pass of the animation it opens with.
    const probe = copyOf(stage),
      box = new T.Box3();
    const steps = figure.clips.length ? 6 : 1;
    for (let i = 0; i < steps; i++) {
      pose(probe, figure.clips.length ? [{ move: figure.clips[0].name, weight: 1 }] : [], (length) => (length * i) / steps, true);
      box.union(new T.Box3().setFromObject(probe.root, true));
    }
    const size = box.getSize(new T.Vector3());
    stage.scale = 1 / (Math.max(size.x, size.y, size.z) || 1);
    stage.mid = box.getCenter(new T.Vector3());
    stage.copies.push(probe);
    kit = stage;
  }
  function copyOf(stage) {
    const { T, figure } = stage;
    const root = figure.T.cloneSkinned(figure.root),
      turn = new T.Group(),
      mixer = new T.AnimationMixer(root),
      actions = new Map();
    turn.add(root);
    stage.scene.add(turn);
    let hips = null;
    const parts = [];
    let own = null;
    root.traverse((o) => {
      if (o.isSkinnedMesh) hips ||= o.skeleton.bones[0];
      if (o.isMesh || o.isPoints || o.isLine) parts.push({ o, own: o.material });
      if (o.isCamera && !own) own = o;
    });
    root.updateMatrixWorld(true);
    const start = hips?.getWorldPosition(new T.Vector3());
    return { root, turn, mixer, actions, hips, start, parts, ownCamera: own, home: root.position.clone(), rig: createRig(root, figure.vrm) };
  }
  function pose(c, mix, at, still) {
    for (const a of c.actions.values()) a.enabled = false;
    for (const { move, weight } of mix) {
      let a = c.actions.get(move);
      if (!a) {
        const clip = (kit?.figure ?? prepared).clips.find((x) => x.name === move);
        if (!clip) continue;
        a = c.mixer.clipAction(clip);
        a.play();
        c.actions.set(move, a);
      }
      a.enabled = true;
      a.time = Math.min(a.getClip().duration - 1e-4, at(a.getClip().duration));
      a.setEffectiveWeight(weight);
    }
    c.root.position.copy(c.home);
    if (mix.length) c.mixer.update(0);
    // Walks and runs move the hips along; kept in place they stay in the picture.
    if (still && c.hips) {
      const parent = c.turn.matrixWorld.clone();
      c.turn.matrixWorld.identity();
      c.root.updateMatrixWorld(true);
      const e = c.hips.matrixWorld.elements;
      c.root.position.x += c.start.x - e[12];
      c.root.position.z += c.start.z - e[14];
      c.turn.matrixWorld.copy(parent);
    }
  }
  // Materials for the looks, shared by the whole figure.
  function dress(stage) {
    const { T } = stage;
    const key = [s.look, stage.copies.length].join();
    if (stage.used !== key) {
      stage.material?.dispose();
      stage.material = null;
      if (s.look === 'wire') stage.material = new T.MeshBasicMaterial({ wireframe: true, transparent: true, depthWrite: false, blending: 2 });
      else if (s.look === 'picture') {
        stage.picture ||= Object.assign(new T.CanvasTexture(document.createElement('canvas')), { colorSpace: T.SRGBColorSpace });
        stage.material = new T.MeshStandardMaterial({ roughness: 1, map: stage.picture });
        stage.frame = { value: new T.Vector3(1, 1, 0) };
        // The picture lies where it would without the model, bent a little by its surface.
        stage.material.onBeforeCompile = (shader) => {
          shader.uniforms.frame = stage.frame;
          shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', '');
          shader.fragmentShader = 'uniform vec3 frame;\n' + shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, gl_FragCoord.xy / frame.xy + normalize(vNormal).xy * 0.06);').replace('#include <uv_pars_fragment>', '');
        };
      } else if (s.look !== 'own') stage.material = new T.MeshStandardMaterial({ side: 2 });
      for (const c of stage.copies) for (const p of c.parts) p.o.material = stage.material && p.o.isMesh ? stage.material : p.own;
      stage.used = key;
    }
    const m = stage.material;
    if (m && s.look !== 'picture') {
      m.color.set(s.look === 'wire' ? s.colorB : s.colorA);
      if (s.look !== 'wire') Object.assign(m, { metalness: s.look === 'metal' ? 1 : 0, roughness: s.look === 'metal' ? 0.22 : 0.85 });
    }
  }
  function drop() {
    if (!kit) return;
    kit.material?.dispose();
    kit.picture?.dispose();
    for (const c of kit.copies) {
      c.mixer.stopAllAction();
      c.mixer.uncacheRoot(c.root);
      for (const p of c.parts) p.o.skeleton?.dispose();
    }
    kit = null;
    release();
  }
  // Who moves the figure, and what they do now.
  function puppetry(t, audio) {
    const dt = before === null || t < before ? 0 : Math.min(0.25, t - before),
      seen = watch?.look(s.puppetMirror),
      heard = Object.fromEntries(['level', 'bass', 'mid', 'treble', 'hit'].map((k) => [k, (audio?.[k] || 0) * s.puppetTalk]));
    before = t;
    let goal = seen?.faces[0];
    lonely = goal ? 0 : lonely + dt;
    if (goal && s.puppet === 'voice') goal = { ...goal, ...soundMouth(heard), smile: goal.smile, shapes: null };
    if (!goal) goal = lonely < 1.2 && face ? face : livingFace(t, heard, 1);
    face = follow(face, goal, dt, 0.015 + s.puppetSteady * 0.2);
    face.shapes = goal.shapes;
    return { face, dt, body: seen?.body || null, hands: seen?.hands || {} };
  }
  build(prepared);
  sight();
  return {
    setSettings(next, now) {
      // The shape that was chosen before goes back to how the file has it.
      if (kit && s.morph && s.morph !== next.morph)
        for (const c of kit.copies)
          for (const p of c.parts) {
            const at = p.o.morphTargetDictionary?.[s.morph];
            if (at !== undefined && p.shapes) p.o.morphTargetInfluences[at] = p.shapes[at];
          }
      const puppet = s.puppet;
      s = next;
      sight();
      // The figure goes back to how the file has it.
      if (puppet !== s.puppet && kit && now === prepared) build(prepared);
      if (now !== prepared) build((prepared = now));
    },
    render(t, controls, audio, animated = {}, environment = {}) {
      out.clearRect(0, 0, canvas.width, canvas.height);
      if (!kit || gone) return;
      const { hub, camera } = kit,
        v = withMotion(s, figureMotion, animated),
        time = t * (0.4 + 1.2 * controls.motion),
        beat = Number.isFinite(audio?.beat) ? audio.beat : t * 2,
        k = Math.min(1, 2560 / Math.max(canvas.width, canvas.height)),
        w = Math.max(1, Math.round(canvas.width * k)),
        h = Math.max(1, Math.round(canvas.height * k)),
        phase = pace(time, v.speed);
      const spots = copiesOf(s.arrange, s.copies, v.spacing, time);
      while (kit.copies.length < spots.length) kit.copies.push(copyOf(kit));
      dress(kit);
      const mix = moveMix(s, beat);
      const band = s.morphBand === 'none' ? 1 : Math.min(1, audio?.[s.morphBand] || 0);
      const angle = (turn, spin) => turn + (s.swing ? Math.sin((time * spin * Math.PI) / 180) * 35 : (time * spin) % 360);
      const size = v.size * (0.65 + 0.7 * controls.scale) * (1 + (audio?.bass || 0) * v.response * 0.35);
      const own = s.view === 'file' && kit.copies[0].ownCamera,
        puppet = s.puppet === 'none' ? null : puppetry(t, audio);
      let { mid, scale: fit } = kit;
      kit.copies.forEach((c, i) => {
        c.turn.visible = i < spots.length;
        if (!c.turn.visible) return;
        const spot = spots[i];
        // Copies are a moment apart, so a crowd does not move as one.
        pose(c, mix, (length) => moveTime(length, s, phase + i * 0.37, beat + (s.pace === 'beat' ? 0 : i * 0.37)), s.still);
        if (puppet) {
          const sink = c.rig.pose(puppet.face, { body: puppet.body, hands: puppet.hands, animated: mix.length > 0, legs: s.puppetLegs }, puppet.dt, s.puppetSteady);
          c.root.position.y += sink;
        }
        const head = s.view === 'bust' && c.rig.headAt;
        if (head && i === 0) {
          // Head and shoulders: about a third of a figure.
          mid = kit.mid.clone().setX(head.x).setY(head.y - 0.02 / kit.scale).setZ(head.z);
          fit = kit.scale * 2.6;
        }
        if (s.morph)
          for (const p of c.parts) {
            const at = p.o.morphTargetDictionary?.[s.morph];
            if (at === undefined) continue;
            p.shapes ??= [...p.o.morphTargetInfluences];
            p.o.morphTargetInfluences[at] = band * v.morphAmount;
          }
        const scale = own ? 1 : fit * size * spot.size;
        c.turn.scale.setScalar(scale);
        c.turn.rotation.set((v.turnX * Math.PI) / 180, ((angle(v.turnY, s.spinY) + (own ? 0 : spot.turn)) * Math.PI) / 180, (v.turnZ * Math.PI) / 180, 'ZXY');
        c.turn.position.set(...(own ? [0, 0, 0] : spot.at.map((p) => p * 0.6)));
        // Turned round its middle, not round the file's zero point.
        if (!own) c.turn.position.add(mid.clone().multiplyScalar(-scale).applyEuler(c.turn.rotation));
      });
      if (own) {
        kit.scene.updateMatrixWorld(true);
        own.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
        camera.scale.set(1, 1, 1);
        Object.assign(camera, { fov: own.fov || 40, near: own.near || 0.05, far: own.far || 500 });
      } else {
        // The lens changes the perspective, not the size.
        const reach = 0.62 / Math.tan((v.lens * Math.PI) / 360);
        camera.position.set(0, 0, reach * Math.max(1, 1.2 / (w / h)));
        camera.quaternion.identity();
        Object.assign(camera, { fov: v.lens, near: 0.02, far: 200 });
      }
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const turn = (v.lightTurn * Math.PI) / 180,
        bright = controls.intensity / 0.65; // 0.65 is the studio’s neutral setting
      kit.sun.position.set(Math.sin(turn) * 5, 4, Math.cos(turn) * 5);
      kit.sun.color.set(s.lightColor);
      kit.sun.intensity = v.light * 3 * bright;
      kit.fill.intensity = s.room * 0.3 * bright;
      kit.scene.environmentIntensity = s.room * bright;
      const sky = s.sky && prepared.sky;
      kit.scene.environment = sky ? skyLight(kit.T, hub, sky) : hub.room;
      kit.scene.environmentRotation.y = sky ? turn : 0;
      kit.scene.background = sky && s.skyShown ? sky : null;
      kit.scene.backgroundRotation.y = turn;
      kit.scene.backgroundIntensity = s.room * bright;
      if (s.look === 'picture' && environment.inputCanvas) {
        const p = kit.picture.image,
          from = environment.inputCanvas;
        if (p.width !== from.width || p.height !== from.height) {
          Object.assign(p, { width: from.width, height: from.height });
          kit.picture.dispose();
        }
        p.getContext('2d').drawImage(from, 0, 0);
        kit.picture.needsUpdate = true;
        kit.frame.value.set(w, h, 0);
      }
      // Grown, never shrunk: layers of several sizes share the canvas.
      const at = hub.canvas;
      if (at.width < w || at.height < h) hub.gl.setSize(Math.max(at.width, w), Math.max(at.height, h), false);
      hub.gl.setViewport(0, 0, w, h);
      hub.gl.setScissor(0, 0, w, h);
      hub.gl.setScissorTest(true);
      hub.gl.render(kit.scene, camera);
      if (controls.hue) out.filter = 'hue-rotate(' + controls.hue * 360 + 'deg)';
      out.drawImage(at, 0, at.height - h, w, h, 0, 0, canvas.width, canvas.height);
      out.filter = 'none';
    },
    dispose() {
      gone = true;
      watch?.dispose();
      watch = null;
      drop();
    },
  };
}

/** A menu whose lines depend on the open file. */
export function namesRow(form, box, key, name, lines) {
  const input = element('select');
  input.dataset.param = key;
  const label = form.row(box, name, input);
  input.onchange = () => form.change({ [key]: input.value });
  let had = null;
  form.bindings.push((s) => {
    const list = lines(s),
      now = JSON.stringify(list);
    if (now !== had) {
      had = now;
      input.replaceChildren(...list.map(([v, n]) => new Option(n, v)));
    }
    input.value = s[key];
    label.hidden = list.length < 2;
  });
  return input;
}
function editor(host, initial, onEdit) {
  const form = buildForm(host, initial, validateFigure, onEdit);
  const what = form.group('Model');
  fileRow(form, what, 'Open GLB, glTF, VRM or FBX', '.glb,.gltf,.vrm,.fbx', async (file) => {
    if (file.size > MAX_BYTES) throw new Error('Choose a model under 200 MB.');
    const figure = await readFigure(file);
    const stored = await storeModel(file);
    read.set(stored.hash, Promise.resolve(figure));
    return { file: { ...stored, moves: figure.moves, shapes: figure.shapes }, move: '', morph: '' };
  });
  const about = element('small');
  what.append(about);
  form.bindings.push((s) => {
    const n = s.file?.moves.length || 0;
    about.textContent = s.file ? s.file.name + ' · ' + (n ? n + (n === 1 ? ' animation' : ' animations') : 'no animations') + (s.file.shapes.length ? ' · ' + s.file.shapes.length + ' shapes' : '') : 'Open a model to begin. Its textures must be inside the file.';
  });
  form.range(what, 'size', 'Size', figureLimits.size);
  const by = form.group('Moved by');
  form.select(by, 'puppet', 'Moved by', PUPPETS);
  cameraRow(form, by, (s) => ['camera', 'voice'].includes(s.puppet));
  form.check(by, 'puppetBody', 'Arms and hands too');
  form.check(by, 'puppetLegs', 'Legs too, when they are in the picture');
  form.check(by, 'puppetMirror', 'Like a mirror');
  const seen = [...by.children].slice(-3);
  form.range(by, 'puppetTalk', 'Mouth with the sound', figureLimits.puppetTalk);
  form.range(by, 'puppetSteady', 'Steadiness', figureLimits.puppetSteady);
  const rest = [...by.children].slice(-2);
  form.bindings.push((s) => {
    const watched = ['camera', 'voice'].includes(s.puppet);
    for (const row of seen) row.hidden = !watched;
    for (const row of rest) row.hidden = s.puppet === 'none';
  });
  const moves = form.group('Animation');
  namesRow(form, moves, 'move', 'Animation', (s) => (s.file?.moves.length ? [['', 'The first one'], ...s.file.moves.map((m) => [m, m]), ['-', 'None: stand still']] : [['', 'The first one']]));
  form.select(moves, 'pace', 'Runs with', { clock: 'The clock', beat: 'The beat' });
  form.range(moves, 'speed', 'Speed', figureLimits.speed, '×');
  const speed = moves.lastElementChild;
  form.range(moves, 'beats', 'One pass takes, beats', figureLimits.beats);
  const beats = moves.lastElementChild;
  form.range(moves, 'change', 'Next animation every, beats (0: stay)', figureLimits.change);
  const change = moves.lastElementChild;
  form.range(moves, 'blend', 'Blend into it over, beats', figureLimits.blend);
  const blend = moves.lastElementChild;
  form.check(moves, 'pingpong', 'Forwards, then backwards');
  form.check(moves, 'still', 'Walk on the spot');
  form.bindings.push((s) => {
    moves.hidden = !s.file?.moves.length;
    speed.hidden = s.pace === 'beat';
    beats.hidden = s.pace !== 'beat';
    change.hidden = (s.file?.moves.length || 0) < 2;
    blend.hidden = change.hidden || !s.change;
  });
  const face = form.group('Shapes');
  namesRow(form, face, 'morph', 'Shape', (s) => [['', 'None'], ...(s.file?.shapes || []).map((m) => [m, m])]);
  form.select(face, 'morphBand', 'Follows', { ...MORPH_BANDS, none: 'Nothing: held' });
  form.range(face, 'morphAmount', 'Amount', figureLimits.morphAmount);
  form.bindings.push((s) => (face.hidden = !s.file?.shapes.length));
  const look = form.group('Look');
  form.select(look, 'look', 'Material', FIGURE_LOOKS);
  color(form, look, 'colorA', 'Surface');
  const surface = look.lastElementChild;
  color(form, look, 'colorB', 'Wires');
  const wires = look.lastElementChild;
  form.bindings.push((s) => {
    surface.hidden = !['clay', 'metal'].includes(s.look);
    wires.hidden = s.look !== 'wire';
  });
  form.range(look, 'light', 'Light', figureLimits.light);
  form.range(look, 'lightTurn', 'Light from', figureLimits.lightTurn, '°');
  color(form, look, 'lightColor', 'Light colour');
  form.range(look, 'room', 'Light from all round', figureLimits.room);
  const sky = fileRow(form, look, 'Surrounding that lights it (.hdr, .exr)', '.hdr,.exr', async (file) => {
    if (file.size > MAX_BYTES) throw new Error('Choose a picture under 200 MB.');
    if (!hdrKind(new Uint8Array(await file.slice(0, 16).arrayBuffer()))) throw new Error('Choose an .hdr or .exr picture.');
    const texture = await readSky(file);
    const stored = await storeModel(file);
    skies.set(stored.hash, Promise.resolve(texture));
    return { sky: stored };
  });
  const lit = element('small'),
    plain = element('button', 'Use the plain studio light');
  plain.type = 'button';
  plain.onclick = () => form.change({ sky: null });
  look.append(lit, plain);
  form.check(look, 'skyShown', 'Show the surrounding behind the model');
  const behind = look.lastElementChild;
  form.bindings.push((s) => {
    lit.hidden = plain.hidden = behind.hidden = !s.sky;
    lit.textContent = s.sky ? 'Lit by ' + s.sky.name + '. “Light from” turns it round.' : '';
    sky.title = 'A picture of a whole surrounding, twice as wide as high. Poly Haven has free ones.';
  });
  const view = form.group('View');
  form.select(view, 'view', 'Camera', { fit: 'Shows the whole model', bust: 'Head and shoulders', file: 'The camera in the file' });
  form.range(view, 'lens', 'Angle of view', figureLimits.lens, '°');
  for (const [key, name] of [['turnY', 'Turned'], ['turnX', 'Tilted'], ['turnZ', 'Rolled'], ['spinY', 'Turns, degrees a second'], ['response', 'Swells with the bass']]) form.range(view, key, name, figureLimits[key]);
  form.check(view, 'swing', 'Swing to and fro instead of turning round');
  const many = form.group('Copies');
  form.select(many, 'arrange', 'Arrange', { one: 'One', ring: 'Ring', row: 'Row', grid: 'Grid', tunnel: 'Tunnel' });
  form.range(many, 'copies', 'Copies', figureLimits.copies);
  form.range(many, 'spacing', 'Spacing', figureLimits.spacing);
  form.sync();
  // A model that went missing is said here; the layer itself stays empty.
  const file = form.get().file;
  if (file) figureOf(file).catch((e) => (about.textContent = e.message));
  return () => form.dispose();
}
// A model that is missing leaves its layer empty; it does not stop the show.
// The same model and surrounding give the same object, so nothing is built twice.
const lit = new WeakMap();
async function prepare(s) {
  if (!s.file) return null;
  const figure = await figureOf(s.file).catch((e) => ({ error: e.message })),
    sky = s.sky && !figure.error && (await skyOf(s.sky).catch(() => null)); // without it, the plain light
  if (!sky) return figure;
  if (!lit.has(sky)) lit.set(sky, new WeakMap());
  const known = lit.get(sky);
  if (!known.has(figure)) known.set(figure, { ...figure, sky });
  return known.get(figure);
}
export const figureLab = { id: 'figure', title: 'Animated 3D model', defaults: () => copy(figureDefaults), validate: validateFigure, motionTargets: figureMotion, prepare, mountEditor: editor, createPlayer: player };
