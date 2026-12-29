import { validatePhoneLights } from './crowd-lights.js';
import { isFormat } from './legacy-names.js';
import { readCueOptions, readSeconds } from './cue-timing.js';
import { readTimelines, untangle } from './nested-timelines.js';
import { readClockOrigin } from './show-clock.js';
import { prepareArtwork } from './artwork.js';
import { validateNetworkSettings } from './network-stream.js';
import { validateClipGrid } from './clip-layers.js';
import { validateNotes } from './notes.js';
import { validateSurfaces } from './control-surface.js';
import { validateNowPlaying } from './now-playing.js';
import { validateTriggers } from './audio-triggers.js';
import { validateSequencer } from './sequencer.js';
import { validateMoves } from './control-moves.js';
import { validateOverlays } from './overlays.js';
import { validateVote } from './guests.js';
import { validatePrompter } from './prompter.js';
import { validateTimers } from './stage-timers.js';
import { validateSounds } from './sounds.js';
import { validateCaptions } from './captions.js';
import { validateChatRules } from './stream-chat.js';
import { validateLivePaint } from './live-paint.js';
import { validatePlay } from './play-model.js';
import { validateOutputLists } from './output-lists.js';
import { validateAiPictures } from './ai-pictures.js';
import { validateCredits } from './media-credits.js';
import { validateSources } from './live-data.js';
import { validateScripts } from './user-scripts.js';
import { validateFlow } from './show-flow.js';
import { validateSchedule } from './schedule.js';
import { cleanSceneParams } from './scene-params.js';
import { validateAnimations } from './param-animation.js';
import { validatePlan } from './plan-model.js';
import { validateVenue } from './venue-model.js';
import { PRESETS } from './synth.js';
import { DISTANCE_PRESET } from './distance-field.js';
export const BUILTINS = [...PRESETS, DISTANCE_PRESET];
import { validateProjection } from './projection.js';
import { parseFlame } from './flame-import.js';
import { openMilk } from './milk.js';

export const DEFAULTS = { intensity: 0.65, scale: 0.5, motion: 0.4, hue: 0 };
export const FORMATS = {
  hd: [1280, 720],
  full: [1920, 1080],
  uhd: [3840, 2160],
  dual: [3840, 1080],
  portrait: [1080, 1920],
  portrait4k: [2160, 3840],
  square: [1080, 1080],
  dome: [2048, 2048],
  dome4k: [4096, 4096],
};
export const FADES = [0, 0.5, 1.5, 3, 5];
export const MAX_FILE = 1048576;
export const MAX_SHOW = 8 * MAX_FILE;
export function controlsOf(v) {
  if (!v || !Object.keys(DEFAULTS).every((k) => Number.isFinite(v[k]) && v[k] >= 0 && v[k] <= 1))
    throw new Error('Invalid scene control values.');
  return Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, v[k]]));
}
export async function imported(asset) {
  if (
    !asset ||
    !/^user-[\w-]{1,72}$/.test(asset.id) ||
    typeof asset.source !== 'string' ||
    asset.source.length > (asset.kind === 'artwork' ? MAX_SHOW : MAX_FILE) ||
    typeof asset.name !== 'string' ||
    !asset.name.trim() ||
    asset.name.length > 128
  )
    throw new Error('Invalid imported scene.');
  const { kind, id, name, source } = asset;
  if (kind === 'artwork') {
    const descriptor = await prepareArtwork(JSON.parse(source));
    return {
      kind,
      id,
      name,
      source,
      descriptor,
      family: 'Composition',
      description: 'Layered studio composition',
      colors: ['#509382', '#b6bd91', '#e2b07c'],
    };
  }
  if (kind !== 'milk' && kind !== 'flame') throw new Error('Unknown preset format.');
  const descriptor = kind === 'milk' ? await openMilk(source) : parseFlame(source);
  return {
    id,
    name,
    kind,
    source,
    descriptor,
    family: kind === 'milk' ? 'MilkDrop' : 'Imported flame',
    description: kind === 'milk' ? 'Classic MilkDrop preset' : 'Imported flame XML',
    colors: ['#648e82', '#bac593', '#e7b98b'],
  };
}
export function packAsset({ kind, id, name, realName, source }) {
  // A name masked on screen (clean-names.js) is saved as it was.
  return { kind, id, name: realName ?? name, source };
}
/** `reuse(asset)` may give back a scene that was read before. */
export async function readShow(text, { reuse = () => null } = {}) {
  if (text.length > MAX_SHOW) throw new Error('Maximum show file size is 8 MiB.');
  const data = JSON.parse(text);
  if (!isFormat(data?.format, 'eidolarium') || data.version !== 1)
    throw new Error('Choose an Eidolarium version 1 show file.');
  if (
    typeof data.name !== 'string' ||
    !data.name.trim() ||
    data.name.length > 72 ||
    !Object.hasOwn(FORMATS, data.resolution) ||
    !FADES.includes(data.fade) ||
    (data.cueOrder !== undefined && !['ordered', 'shuffle'].includes(data.cueOrder)) ||
    !Array.isArray(data.assets) ||
    data.assets.length > 64 ||
    !Array.isArray(data.cues) ||
    data.cues.length > 256
  )
    throw new Error('This show contains invalid settings.');
  const ids = new Set(BUILTINS.map((p) => p.id));
  for (const asset of data.assets) {
    if (!asset || ids.has(asset.id)) throw new Error('Duplicate or missing scene ID.');
    ids.add(asset.id);
  }
  const factoryIds = new Set();
  function known(id) {
    if (ids.has(id)) return true;
    if (typeof id === 'string' && id.startsWith('factory-v1-') && id.length < 110) {
      factoryIds.add(id);
      return true;
    }
    return false;
  }
  if (!known(data.scene)) throw new Error('The active scene is missing.');
  const controls = controlsOf(data.controls);
  const clockOrigin = readClockOrigin(data.clockOrigin);
  const projection = validateProjection(data.projection);
  const network = validateNetworkSettings(data.network);
  const clipGrid = validateClipGrid(data.clipGrid);
  const notes = validateNotes(data.notes);
  const audioTriggers = validateTriggers(data.audioTriggers);
  const nowPlaying = validateNowPlaying(data.nowPlaying);
  const surfaces = validateSurfaces(data.surfaces);
  const sequencer = validateSequencer(data.sequencer);
  const moves = validateMoves(data.moves);
  const overlays = validateOverlays(data.overlays);
  const vote = validateVote(data.vote);
  const prompter = validatePrompter(data.prompter);
  const timers = validateTimers(data.timers);
  const sounds = validateSounds(data.sounds);
  const captions = validateCaptions(data.captions);
  const chatRules = validateChatRules(data.chatRules);
  const phoneLights = validatePhoneLights(data.phoneLights);
  const outputLists = validateOutputLists(data.outputLists);
  const play = { ...validatePlay(data.play), armed: false };
  const livePaint = { ...validateLivePaint(data.livePaint), armed: false };
  const aiPictures = validateAiPictures(data.aiPictures);
  const mediaCredits = validateCredits(data.mediaCredits);
  const dataSources = validateSources(data.dataSources);
  const scripts = validateScripts(data.scripts);
  const sceneParams = cleanSceneParams(data.sceneParams);
  const animations = validateAnimations(data.animations);
  const plan = validatePlan(data.plan);
  const venue = validateVenue(data.venue);
  const flow = validateFlow(data.flow);
  const schedule = validateSchedule(data.schedule);
  const readCue = (c) => {
    const seconds = readSeconds(c?.seconds);
    if (!c || !known(c.scene) || seconds === null)
      throw new Error('Invalid cue or duration.');
    if (c.label !== undefined && (typeof c.label !== 'string' || c.label.length > 72))
      throw new Error('Invalid cue look name.');
    // A scene for one output that is gone does not stop the show from opening.
    for (const o of Array.isArray(c.outputs) ? c.outputs : []) if (o?.scene) known(o.scene);
    const cue = { scene: c.scene, controls: controlsOf(c.controls), seconds };
    if (c.label?.trim()) cue.label = c.label.trim();
    return Object.assign(cue, readCueOptions(c));
  };
  const cues = data.cues.map(readCue);
  const timelines = readTimelines(data.timelines, readCue);
  untangle(cues, timelines);
  const factoryScenes = new Map();
  if (factoryIds.size) {
    const { findPreset, loadPresetScene } = await import('./preset-catalog.js');
    for (const id of factoryIds)
      if (!findPreset(id)) throw new Error('This show references an unknown factory preset.');
    // Prepare only the takes required by this show, before touching its live output.
    for (const id of factoryIds) factoryScenes.set(id, await loadPresetScene(id));
  }
  const assets = [];
  for (const asset of data.assets) assets.push(reuse(asset) || (await imported(asset)));
  return {
    name: data.name.trim(),
    resolution: data.resolution,
    fade: data.fade,
    cueOrder: data.cueOrder ?? 'ordered',
    scene: data.scene,
    controls,
    cues,
    timelines,
    factoryScenes,
    projection,
    network,
    clipGrid,
    notes,
    audioTriggers,
    nowPlaying,
    surfaces,
    sequencer,
    moves,
    overlays,
    vote,
    chatRules,
    prompter,
    timers,
    sounds,
    captions,
    phoneLights,
    outputLists,
    livePaint,
    play,
    mediaCredits,
    aiPictures,
    dataSources,
    scripts,
    sceneParams,
    animations,
    plan,
    venue,
    flow,
    schedule,
    clockOrigin,
    assets,
  };
}
