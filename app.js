import './legacy-names.js'; // First: moves this browser's saved settings to their new names.
import { studioId } from './studio-id.js';
import { sceneToArtwork, validateArtworkDocument } from './artwork.js';
import { createRecording } from './recording.js';
import { createPartRecorder, createSaveFolder, mountRecordParts } from './record-parts.js';
import { createSecondPicture, mountSecondPicture } from './second-picture.js';
import { createReplay } from './replay.js';
import { createWorkshop } from './workshop.js';
import { createEditor } from './editor.js';
import { createProjection } from './projection.js';
import { createInput } from './audio.js';
import { cameraStatus, onSharedAudio, setVideoFailoverSeconds, onVideoFailover } from './media-camera.js';
import { createSilenceWatch } from './input-failover.js';
import { mountAudiothecaInput } from './audiotheca-input.js';
import { clipReferences, runShowPreflight } from './show-preflight.js';
import { createFrameHealth } from './frame-health.js';
import { mountXrStage } from './xr-stage.js';
import { sceneTakes } from './ableton-scenes.js';
import { LINK_PREFIX, linkChoice, listLinkChannels } from './link-audio.js';
import { isNdiChoice, listNdiSources, ndiChoice, NDI_PREFIX } from './ndi-input.js';
import { listShareSources } from './share-input.js';
import { makeDeck, createMixer } from './deck.js';
import {
  BUILTINS as PRESETS,
  DEFAULTS,
  FORMATS,
  FADES,
  MAX_SHOW,
  MAX_FILE,
  imported,
  packAsset,
  readShow,
} from './project.js';
import { icon, mountIcons } from './icons.js';
import { clockFromArtnet, clockLabel, elapsedToFrame, mountShowClock, locateCue, readClockOrigin } from './show-clock.js';
import { createMidiClockOut } from './midi-clock-out.js';
import { createTimecodeOut, rateOf } from './timecode-out.js';
import { defaultSchedule, findTarget, packSchedule } from './schedule.js';
import { mountSchedule } from './schedule-ui.js';
import { createProjectorRun } from './projector-run.js';
import { createPlayLog } from './play-log.js';
import { tidyNames } from './clean-names.js';
import { carryLanes, createMarkWatch, findMark, laneValue, layoutLanes } from './show-lanes.js';
import { createCueSounds } from './cue-sounds.js';
import { createSpeaker, speakerRow } from './spoken-cues.js';
import { audioOutputs } from './metronome.js';
import { cueStarts, mountCueTimeline } from './cue-timeline.js';
import { moveNavigation, jumpNavigation, nextNavigation, startNavigation } from './cue-navigation.js';
import {
  createIdleWatch, createInterval, createJumpCounter, cueSpan, defaultFlow, endOfCue, followMoves, groupOf, inFlow, isGrouped, locateSong,
  packFlow, runDelay, skipper, songAt, songsOf,
} from './show-flow.js';
import { mountShowFlow } from './show-flow-ui.js';
import { createPrompter, usesPrompter, validatePrompter } from './prompter.js';
import { mountPrompter } from './prompter-ui.js';
import { cleanRuns, createStageTimers } from './stage-timers.js';
import { mountStageTimers } from './stage-timers-ui.js';
import { createSpeech } from './speech.js';
import { captionName, cleanTranslation, createBrowserTranslator, createCaptions, ownLine, translationRequest, usesCaptions, validateCaptions } from './captions.js';
import { mountCaptions } from './captions-ui.js';
import { cueCsv, cuesFromCsv, isCueSheet } from './cue-csv.js';
import { cleanSend, createRehearsal, followTarget, midiBytes, oscArgs, parseSendText, sendText } from './show-control.js';
import { defaultNetworkSettings } from './network-stream.js';
import {
  addClipReferences,
  clipsArriving,
  collectHashes,
  getClipRecord,
  onClipConverting,
  onClipServerError,
  onClipStored,
  scheduleClipGarbageCollection,
  openClip,
  prepareClip,
  restoreClipFromAccount,
  setPictureEdge,
  snapshotStore,
  soundBlob,
  storeClip,
  storeMedia,
  setClipSource,
  storeSound,
  uploading,
  storedBlob,
} from './media-assets.js';
import { coerceParam, createLiveParams, flatParams, fromUnitParam, unitParam } from './scene-params.js';
import { mountSceneParams } from './scene-params-ui.js';
import { animId, createAnimationClock, validateAnimations } from './param-animation.js';
import { createAnimationEditor } from './param-animation-ui.js';
import { createSurfaceMedia } from './surface-media.js';
import { createClipPlayer, defaultClipGrid } from './clip-layers.js';
import { mountClipGrid } from './clip-grid-ui.js';
import { mountPlan } from './plan-ui.js';
import { mountVenue } from './venue-page.js';
import { defaultVenue, usesVenue } from './venue-model.js';
import { enhanceControls } from './param-controls.js';
import { createControlHistory, labelOf } from './control-history.js';
import { FIRST_RUN_KEY, createGuide, mountFirstRun } from './first-run.js';
import { mountWalkthrough } from './walkthrough.js';
import { mountHelpLine } from './help-line.js';
import { mountStartWindow } from './start-window.js';
import { STARTERS, blankShow, starterShow } from './starter-shows.js';
import { venueTemplate } from './venue-templates.js';
import { mountStageLayout, popOutButton } from './stage-layout.js';
import { mountPageLayouts } from './page-layouts.js';
import { defaultPlan } from './plan-model.js';
import { isZip, packShow, unpackShow } from './show-package.js';
import { armPersistence } from './storage-health.js';
import { onFrameRequest } from './frame-request.js';
import { createAutosave } from './autosave.js';
import { createUndoStore } from './undo-store.js';
import { createSettings, createAudioShaper, ITEMS as SETTING_ITEMS, SECTIONS as SETTING_SECTIONS, SETTINGS_KEY } from './settings.js';
import { createAudioDelay } from './drum-triggers.js';
import {
  createContextHealer,
  trackGlContexts,
  GL_CONTEXT_LIMIT,
  LOWER_RESOLUTION,
  createBootGuard,
  closeWarning,
  createWakeLock,
} from './reliability.js';
import { createFlashScans, decorateGallery as markFlashRisks, scanVideo } from './flash-scan.js';
import { createRevisions, mountRevisions } from './revisions.js';
import { createClipboard, applyCueTiming } from './clipboard.js';
import { labelTarget, applyLabelColor } from './labels.js';
import { mountNotes, noteText } from './notes.js';
import { announce } from './announce.js';
import { createDeskLibrary } from './desk-library.js';
import { mountDepthSensors } from './depth-sensor-ui.js';
import { mountLaser } from './laser-ui.js';
import { mountScopes } from './scopes.js';
import { mountMultiview } from './multiview.js';
import { askToAdd, isItemLink, isLookLink, readLook } from './look-link.js';
import { createLibrary } from './library-store.js';
import { mountLibrary } from './library-window.js';
import { forRoom, shareableShow } from './library-item.js';
import { createLinkedStudios } from './linked-studios.js';
import { createMachineEdit } from './machine-edit.js';
import { answerPhone } from './phone-camera.js';
import { createStreamOut, mountStreamButton } from './stream-out.js';
import { receivePhoneMedia, stillToVideo } from './phone-media.js';
import { heldCanvas, recordCanvas, sampleSeconds } from './live-sampler.js';
import { mountControlSurface } from './control-surface-ui.js';
import { validateSurfaces } from './control-surface.js';
import { STEMS } from './stems.js';
import { createAutoLevel } from './auto-level.js';
import { mountSongSplit } from './song-split-ui.js';
import { mountNowPlaying } from './now-playing-ui.js';
import { trackOfFile, validateNowPlaying } from './now-playing.js';
import { createSongEar } from './song-ear-ui.js';
import { coverColours, coverOfFile, createCoverArt } from './cover-art.js';
import { STRUCTURE_KEYS } from './music-structure.js';
import { createSongWatch, createTriggerWatch, mountTriggers, validateTriggers } from './audio-triggers.js';
import { createSequencerClock, mountSequencer, validateSequencer } from './sequencer.js';
import { MAX_EVENTS, createMoves, mountMoves } from './control-moves.js';
import { mountDeskControl } from './desk-control.js';
import { mountMonitor } from './lights-extras-ui.js';
import { createSoundSender } from './sound-send.js';
import { mountPtz, recallByName } from './ptz-ui.js';
import { createObs, cueForScene } from './obs.js';
import { mountObs } from './obs-ui.js';
import { mountDevices, runDevice } from './devices-ui.js';
import { mountStreams } from './stream-input.js';
import { createOverlayPainter, fillIn, validateOverlays } from './overlays.js';
import { createNoteStore, createPressLog, midiPress } from './midi-notes.js';
import { mountOverlays } from './overlays-ui.js';
import { createDraws, entriesOf } from './prize-draw.js';
import { mountTimeLeft } from './time-left.js';
import { OUTWARD, mountSent, sentLog, watchMidiOut } from './sent-log.js';
import { createHits, thrownBy } from './overlay-moves.js';
import { burnPicture } from './milk-burn.js';
import { createGuests, cueChoices, readDeed, usesVote, validateVote, winner } from './guests.js';
import { MAX_OVERLAYS, defaultOverlay } from './overlays.js';
import { mountGuests } from './guests-ui.js';
import { ENGLISH, askSiteLanguage, chooseLanguage, createInterfaceLanguage, isBuiltIn, isLanguage, keptSiteLanguage } from './interface-language.js';
import { mountSiteLanguage } from './site-language-ui.js';
import { setLocale, uiLocale } from './languages.js';
import { mountKaraoke } from './karaoke-ui.js';
import { soundsOrder, usesSounds, validateSounds } from './sounds.js';
import { mountSounds } from './sounds-ui.js';
import { createChatLog, createChatRules, fillDeed } from './stream-chat.js';
import { mountStreamChat } from './stream-chat-ui.js';
import { cleanKit, noteToPiece } from './video-kit.js';
import { createPhoneLights, phoneOrder, usesPhoneLights, validatePhoneLights } from './crowd-lights.js';
import { createLivePaint, usesLivePaint, validateLivePaint } from './live-paint.js';
import { mountLivePaint } from './live-paint-ui.js';
import { createPlay } from './play.js';
import { usesPlay, validatePlay } from './play-model.js';
import { mountPlay } from './play-ui.js';
import { createOutputLists, mountOutputLists, validateOutputLists } from './output-lists.js';
import { createActionLog } from './action-log.js';
import { mountActionLog } from './action-log-ui.js';
import { createUiPrefs, powerPreference, preferWebGpuPower, createTitleStatus } from './ui-prefs.js';
import { mountQuickFind } from './quick-find.js';
import { createLocalStage } from './local-stage.js';
import { mountSettingsPage, applyPendingRig, addSettingsPanel } from './settings-page.js';
import { REMOTE_BLOCKED, createBridge, routeCommand } from './bridge-client.js';
import { PRIORITY_ORDERS, SOURCE_LABELS, controlKey, createArbiter, mountOwnerBadge } from './control-priority.js';
import { createVideoShare } from './video-share.js';
import { createBodyControl } from './body-control.js';
import { askProjector, mountBridgeStatus, mountLights, mountProjectors, runProjectors, savedProjectors } from './connections-ui.js';
import { TARGET as PERF_TARGET } from './performance-model.js';
import { createPerformance } from './performance.js';
import { createTabPresence } from './tab-presence.js';
import { createFrameClock } from './frame-clock.js';
import { createTempoDetector, detectRange, tempoSummary } from './tempo-detect.js';
import { mountAudioControls } from './audio-controls.js';
import { audioTempoActive, createMidiClock } from './tempo-clock.js';
import { cueFade, createTakeScheduler, readSeconds, quantizeDelay, shouldAdvance } from './cue-timing.js';
import { createOutputCues } from './output-cues.js';
import { cueScenes, withOutputs } from './cue-outputs.js';
import { cueOptionsEditor } from './cue-options.js';
import { createEnergy, suited } from './feel.js';
import { MARKS_KEY, autoPool, createSceneMarks } from './scene-marks.js';
import { mountSceneMarks } from './scene-marks-ui.js';
import { createAskCard, createAssistant, createGate } from './ai-assistant.js';
import { askModel, modelReady, setModelService } from './ai-shader.js';
import { createNoticeLog, noticeTime } from './notice-log.js';
import { importReport, reportSummary, shadertoyReport } from './import-report.js';
import { isShadertoy, shadertoyJson } from './shadertoy-import.js';
import { shaderOrigin, toIsf } from './shader-import.js';
import { mountSystem } from './system-ui.js';
import { mountUpdates } from './updates-ui.js';
import { mountBackups } from './backups-ui.js';
import { setOffline } from './offline.js';
import { linkedScene, readLink } from './link-options.js';
import { mountAiVideo } from './ai-video.js';
import { createAiPictures, createSpend, mountAiPictures, usesAiPictures, validateAiPictures } from './ai-pictures.js';
import { addCredit } from './media-credits.js';
import { mountMediaCredits, onMediaCredit, openMediaSearch } from './media-search-ui.js';
import { mountRecentLooks, recentLooks } from './recent-looks.js';
import { setMilkMesh } from './milk.js';
import { setFineColour } from './fine-colour.js';
import { setHdr } from './hdr-output.js';
import { codeView } from './code-view.js';
import { createLiveData, mountLiveData, watchList } from './live-data.js';
import { createEventFinder, createScriptRunner, mountScripts } from './user-scripts.js';
import { showImportReport } from './import-report-ui.js';
import { MOOD_WORDS, camelot, chordName, createToneTheme, keyName, moodColours, moodWord, tonesColours } from './music-tones.js';
import { createMasterFx, setCoverTheme, setToneTheme } from './master-fx.js';
import { mountFxLooks } from './fx-looks.js';
import { cuesFromMarkers, readMarkerFile } from './marker-import.js';
import { makeSeamlessLoop } from './loop-prep.js';
import { mountTextOverlay } from './text-overlay-ui.js';
import { createPerfHud, rendererName, scaledSize } from './perf-hud.js';
import { checkGraphics, showGraphicsBar } from './graphics-check.js';
import { mountBenchmark, pickScenes, runBenchmark } from './benchmark.js';
import { mountLtcInput } from './ltc-input.js';
import { createGamepad } from './gamepad.js';
import { ACTIONS as KEY_ACTIONS, keyLabel, typingTarget } from './settings.js';
import { createCueHistory } from './cue-history.js';
import { accountRequest, personalKey, signedInName } from './account-client.js';
import { mountAccount } from './account.js';
import { mountRail } from './rail.js';
import { keepFocus } from './live-ui.js';
import { merge3, mergeCues, same } from './show-merge.js';
import { createGlide } from './overlay-glide.js';
import { canNest, everyCue, frontOf, innerBlocks, lengthOf, locateNested, looksIn, nestCues, nestedLanes, newTimelineId, tangled, unpackCue, MAX_SECONDS, MAX_TIMELINES } from './nested-timelines.js';
import { clipCue, clipModel, splitCue } from './montage.js';
import { clock as shortClock, mountNested } from './nested-ui.js';

const $ = (id) => document.getElementById(id);
// With sign-in on, each person's in-browser copy is kept apart on a shared computer.
const LEGACY_SHOW_KEY = 'eidolarium.show.v1';
const storageKey = personalKey(LEGACY_SHOW_KEY);
const autosave = createAutosave(storageKey, {
  overflow: snapshotStore,
  describe(raw) {
    try {
      const name = JSON.parse(raw)?.name;
      return typeof name === 'string' && name.trim() ? name.trim().slice(0, 72) : '';
    } catch {
      return '';
    }
  },
});
const blankCue = (scene, seconds = 20) => ({ scene, controls: { ...DEFAULTS }, seconds });
const state = {
  assets: [],
  scene: PRESETS[0].id,
  controls: { ...DEFAULTS },
  resolution: 'hd',
  fade: 1.5,
  cueOrder: 'ordered',
  clockOrigin: '00:00:00:00',
  network: defaultNetworkSettings(),
  clipGrid: defaultClipGrid(),
  notes: [],
  audioTriggers: validateTriggers(null),
  nowPlaying: validateNowPlaying(null),
  surfaces: validateSurfaces(null),
  sequencer: validateSequencer(null),
  moves: [],
  overlays: [],
  vote: validateVote(null),
  phoneLights: validatePhoneLights(null),
  chatRules: [],
  prompter: validatePrompter(null),
  timers: [],
  sounds: validateSounds(null),
  captions: validateCaptions(null),
  outputLists: [],
  livePaint: validateLivePaint(null),
  play: validatePlay(null),
  mediaCredits: [],
  aiPictures: validateAiPictures(null),
  dataSources: [],
  scripts: [],
  sceneParams: {},
  animations: [],
  plan: defaultPlan(),
  venue: defaultVenue(),
  flow: defaultFlow(),
  schedule: defaultSchedule(),
  cues: [blankCue(PRESETS[0].id), blankCue('orbital-loom'), blankCue('solar-fern')],
  timelines: [],
  blackout: false,
  playing: true,
};
let account = null; // My shows (account.js), once somebody is signed in
let accountReady = Promise.resolve(null);
let machineEdit = null; // editing the show of another computer, or this one from there (machine-edit.js)
let revisions = null;
const joining = /^#join=/.test(location.hash); // Following somebody's link to a show
let planUi = null,
  venueUi = null;
let notesUi = null;
let triggersUi = null;
let nowPlayingUi = null;
let surfaceUi = null;
let screenMaySleep = false; // The studio is the wallpaper or the screen saver.
let studioApi = null; // what remote commands and the control surface may do
const cueName = (c, i) => c.label || sceneById(c.scene)?.name || 'Cue ' + (i + 1);
const triggerWatch = createTriggerWatch(),
  hearSong = createSongWatch(),
  energy = createEnergy();
// Scenes the autopilot and random picks may use now (feel.js, scene-marks.js).
function autoScenes() {
  const pool = autoPool(catalog(), marks, settings.get('tempo.pool'));
  return settings.get('tempo.matchEnergy') ? suited(pool, energy.value) : pool;
}
// Audio threshold triggers (audio-triggers.js) acting on the show.
function runAudioTriggers(audio, stamp) {
  triggersUi?.paint(stamp);
  energy.push(audio, stamp / 1000);
  audio.song = hearSong(audio.level, stamp / 1000);
  for (const t of triggerWatch(state.audioTriggers, audio, stamp / 1000)) {
    triggersUi?.flash(t);
    runShowAction(t, 'Audio trigger');
  }
}
// Notes play the pieces of clips that are cut into pads (video-kit.js).
function playPieces(bytes) {
  state.clipGrid.layers.forEach((l, layer) =>
    l.slots.forEach((asset, slot) => {
      const note = asset?.opts?.kit?.midi && noteToPiece(cleanKit(asset.opts.kit), bytes);
      if (!note) return;
      if (note.down) clipPlayer.hit(state.clipGrid, layer, slot, note.index, note.loud);
      else clipPlayer.letGoOf(layer, slot, note.index);
    }),
  );
}
// An action fired by an audio trigger or a sequencer step.
function runShowAction(t, who) {
  try {
    if (t.action === 'go') {
      if (state.cues.length && state.playing) stepCue(1, state.fade, { manual: true });
    } else if (t.action === 'clip') {
      if (state.clipGrid.layers[t.layer]?.slots[t.slot]) clipPlayer.trigger(state.clipGrid, t.layer, t.slot);
    } else if (t.action === 'piece') clipPlayer.hit(state.clipGrid, t.layer, t.slot, t.piece ?? 0);
    else if (t.action === 'stop-clips') clipPlayer.stopAll();
    else if (t.action === 'look') local.newLook(state.fade);
    else if (t.action === 'cue' && state.cues[t.cue]) takeCue(t.cue);
  } catch (e) {
    notify(who + ': ' + e.message);
  }
}
// ── Live data and scripts ─────────────────────────────────────────────────
// One recogniser for live data, the teleprompter and captions (speech.js).
const speech = createSpeech({ local: () => settings.get('speech.local'), language: () => settings.get('speech.lang') });
const liveData = createLiveData({
  listener: speech.source('data'),
  getSources: () => state.dataSources,
  onValue: (name, value) => scripts.any && scriptEvents.push({ event: 'data', name, value }),
  setTempo(bpm) {
    settings.set('tempo.bpm', bpm);
    if (settings.get('tempo.detect')) settings.set('tempo.detect', false);
  },
});
let scriptEvents = [],
  cueTakes = 0;
const findEvents = createEventFinder();
const scripts = createScriptRunner({
  onChange: () => scriptsUi?.render(),
  onLog: (id, text, bad) => scriptsUi?.log(id, text, bad),
  api: {
    state: () => scriptState(lastAudio),
    cues: () => state.cues.map(cueName),
    scenes: () => catalog(),
    overlays: () => state.overlays.map((o) => o.name),
    command: (cmd) => (studioApi ? routeCommand(cmd, studioApi) : 'The studio is still starting.'),
    put: (name, value) => liveData.put(name, value),
    osc(address, args) {
      const send = cleanSend({ kind: 'osc', address });
      const list = args.flatMap((v) => (typeof v === 'boolean' ? [v ? 1 : 0] : typeof v === 'number' && Number.isFinite(v) ? [Number.isInteger(v) ? v : { float: v }] : typeof v === 'string' ? [v.slice(0, 200)] : []));
      bridge?.sendOsc({ address: send.address, args: list }).then((r) => r.ok || notify('Script: ' + (r.error || 'OSC was not sent.')));
      return bridge ? '' : 'OSC needs the launcher.';
    },
    mqtt(topic, value, keep) {
      bridge?.publish(topic, value ?? '', keep).then((r) => r.ok || notify('Script: ' + r.error));
      return bridge ? '' : 'MQTT needs the launcher.';
    },
    send(line) {
      const send = parseSendText(line);
      if (send) sendCueMessage(send, 0, 'Script: ');
      return '';
    },
  },
});
const scriptControls = Object.fromEntries([...PERF_TARGET.values()].map((t) => [t.id, [t.min, t.max]]));
function scriptState(audio) {
  const info = local?.beatInfo?.() || {};
  return {
    show: {
      name: $('show-name').value,
      cue: cueIndex + 1,
      cueName: state.cues[cueIndex] ? cueName(state.cues[cueIndex], cueIndex) : '',
      cues: state.cues.map(cueName),
      scene: sceneById(state.scene)?.name || '',
      scenes: catalog().map((s) => s.name),
      controls: scriptControls,
      playing: state.playing,
      blackout: state.blackout,
      bpm: settings.get('tempo.bpm'),
      beat: Number.isFinite(info.beats) ? info.beats : (performance.now() / 60000) * settings.get('tempo.bpm'),
      seconds: performance.now() / 1000,
    },
    audio: Object.fromEntries(Object.entries(audio || {}).filter(([, v]) => typeof v === 'number')),
    data: liveData.raws(),
  };
}
function runLiveData(audio, stamp) {
  if (state.dataSources.length) liveData.tick();
  dataUi?.paint(stamp);
  if (!scripts.any && !aiPictures.armed) {
    scriptEvents = [];
    return;
  }
  const s = scriptState(audio);
  const events = findEvents({ cueTakes, cue: s.show.cue, cueName: s.show.cueName, scene: s.show.scene, beats: s.show.beat, beatsPerBar: settings.get('tempo.beatsPerBar'), audio });
  aiPictures.events(events);
  scripts.tick([...events, ...scriptEvents], s);
  scriptEvents = [];
}
// The launcher and the source menus follow the show's list.
let watched = '';
function followSources() {
  liveData.tick();
  perf?.setDataNames(state.dataSources.map((s) => s.name));
  const next = JSON.stringify(watchList(state.dataSources));
  if (next !== watched) bridge?.refreshConfig();
  watched = next;
}
// ── Touch painting (live-paint.js) ──
let livePaintUi = null;
const livePaint = createLivePaint({ onError: (e) => notify('Touch painting stopped. ' + e.message) });
function changePaint(values) {
  state.livePaint = validateLivePaint({ ...state.livePaint, ...values });
  livePaintUi?.sync();
  dirty = true;
  // Switching it on is not a change to the show.
  if (Object.keys(values).some((k) => k !== 'armed')) changed();
}
function addPaint(points) {
  livePaint.points(points);
  dirty = true;
}
function clearPaint() {
  livePaint.clear();
  dirty = true;
}
// ── Play by hand (play.js) ──
let playUi = null;
const play = createPlay({
  get: () => state.play,
  change(values) {
    state.play = validatePlay({ ...state.play, ...values });
    // Switching it on is not a change to the show.
    if (Object.keys(values).some((k) => k !== 'armed')) changed();
    playUi?.sync();
  },
  settings: () => settings.values(),
  live: () => (perf ? perf.values() : settings.values()),
  targets: PERF_TARGET,
  invalidate() {
    dirty = true;
  },
  onChange: () => playUi?.syncLoops(),
  onError: (e) => notify('Playing by hand stopped. ' + e.message),
});
// ── AI pictures ──
const aiSpend = createSpend();
let aiPicturesUi = null,
  aiVideoUi = null;
const aiPicturesReady = () =>
  !bridge?.available ? 'AI pictures need the launcher.' : !settings.get('aiPictures.url') ? 'Set the picture server under Settings, AI pictures first.' : aiSpend.check(settings.get('aiPictures.limit'));
const aiPictures = createAiPictures({
  get: () => state.aiPictures,
  allowed: aiPicturesReady,
  notify,
  onChange() {
    dirty = true;
    aiPicturesUi?.sync();
  },
  words: () => ({ ...overlayData(), ...liveData.raws() }),
  async ask(prompt) {
    const [width, height] = settings.get('aiPictures.size').split('x').map(Number);
    const kind = settings.get('aiPictures.kind'),
      { from, change, avoid } = state.aiPictures;
    const request = { kind, url: settings.get('aiPictures.url'), key: settings.get('aiPictures.key'), model: settings.get('aiPictures.model'), steps: settings.get('aiPictures.steps'), prompt, avoid, width, height };
    if (from === 'program' && kind === 'webui') {
      const c = Object.assign(document.createElement('canvas'), { width, height });
      c.getContext('2d').drawImage(preview, 0, 0, width, height);
      Object.assign(request, { start: c.toDataURL('image/jpeg', 0.9).split(',')[1], change });
    }
    const r = await bridge.post('/api/ai-picture', JSON.stringify(request));
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'The launcher answered ' + r.status + '. Restart it if it is older than the studio.');
    aiSpend.add(settings.get('aiPictures.price'));
    return r.blob();
  },
});
let scriptsReady = false; // set once the studio runs
function openedShowScripts(start = true) {
  if (!scriptsReady) return;
  scripts.stopAll();
  followSources();
  dataUi?.render();
  scriptsUi?.render();
  const held = start ? scripts.startShow(state.scripts) : [];
  if (held.length) notify('This show has ' + (held.length > 1 ? held.length + ' scripts' : 'a script') + ' that would start with it. Read ' + (held.length > 1 ? 'them' : 'it') + ' under Scripts on the Live stage, then press Run.');
}
let seqUi = null;
const seqClock = createSequencerClock();
// ── Scene parameters and per-parameter animation ────────────────────────
let sceneParamsUi = null,
  animRunning = [],
  animOverrides = null;
const animClock = createAnimationClock();
const liveParams = createLiveParams({
  sceneValues: () => state.sceneParams,
  animated: (id) => animRunning.filter((r) => r.anim.scene === id).map((r) => [r.anim.key, r.anim.axis, r.value]),
});
// The range and present value of a studio control an animation can move.
function studioControl(key) {
  const t = PERF_TARGET.get(key) || SETTING_ITEMS.get(key);
  if (!t || (!PERF_TARGET.has(key) && (t.type !== 'range' || !/^(fx|look|playback)\./.test(key)))) return null;
  const value = key.startsWith('control.') ? state.controls[key.slice(8)] : key === 'perf.crossfader' ? perf.crossfader() : settings.get(key);
  return { min: t.min, max: t.max, value };
}
// The automation lanes at this moment of the show, as offsets like the animations.
// A look that is not part of the plan (an interlude, a called cue) is left alone.
let laid = null; // layoutLanes() of the cue list and of nested timelines, until something changes
const lanesOf = (cues) => {
  laid ||= new Map();
  if (!laid.has(cues)) laid.set(cues, layoutLanes(cues));
  return laid.get(cues);
};
const lanesNow = () => lanesOf(state.cues);
function runLanes(mods) {
  if (cueIndex < 0 || comeBack || !inFlow(state.cues, cueIndex)) return;
  const { lanes } = lanesNow();
  const inner = nestedLanes(nestedNow(), lanesOf);
  if (!lanes.size && !inner.length) return;
  const t = showSeconds();
  const wanted = new Map([...lanes].map(([id, points]) => [id, laneValue(points, t)]));
  // A lane inside a nested timeline wins over the one of the list around it.
  for (const [id, points, at] of inner) wanted.set(id, laneValue(points, at));
  for (const [id, value] of wanted) {
    const c = studioControl(id);
    if (c) mods.set(id, (mods.get(id) || 0) + value - c.value);
  }
}
// Runs every animation for this frame. Studio controls the performance panel
// knows get an offset, so LFOs still add to them; other settings are replaced.
function runAnimations(now, beats, mods) {
  animRunning = state.animations.length ? animClock.tick(state.animations, now / 1000, Number.isFinite(beats) ? beats : ((now / 1000) * settings.get('tempo.bpm')) / 60) : [];
  animOverrides = null;
  for (const { anim, value } of animRunning) {
    if (anim.scene) {
      if (anim.scene === state.scene) dirty = true;
      continue;
    }
    const c = studioControl(anim.key);
    if (!c) continue;
    const target = c.min + (c.max - c.min) * value;
    if (PERF_TARGET.has(anim.key)) mods.set(anim.key, (mods.get(anim.key) || 0) + target - c.value);
    else (animOverrides ||= {})[anim.key] = target;
  }
  sceneParamsUi?.paint(now, animRunning);
}
function setSceneParam(key, value) {
  const all = { ...state.sceneParams },
    mine = { ...all[state.scene] };
  if (value === undefined) delete mine[key];
  else mine[key] = value;
  if (Object.keys(mine).length) all[state.scene] = mine;
  else delete all[state.scene];
  state.sceneParams = all;
  dirty = true;
  $('scene-params-reset').disabled = !all[state.scene];
  changed({ live: true });
}
// The running scene's parameters by number, for control surfaces, OSC and the
// phone. value is 0..1, or '#rrggbb' for a colour.
const SURFACE_COLORS = { text: 'text.color', scope: 'fx.scopeColor' };
const PARAMS_SENT = 64;
const sceneParamList = () => flatParams(liveParams.describe(sceneById(state.scene)));
function sceneParamValue(p) {
  return coerceParam(p, state.sceneParams[state.scene]?.[p.key]) ?? p.value;
}
let paramsRedraw = 0;
function moveSceneParam(index, value, axis = null) {
  const p = sceneParamList()[index];
  if (!p) return 'This scene has no parameter ' + (index + 1) + '.';
  const next = fromUnitParam(p, value, sceneParamValue(p), axis);
  if (next === undefined) return p.label + ' does not take that value.';
  setSceneParam(p.key, next);
  // The sliders catch up a few times a second while a remote fader moves.
  paramsRedraw ||= setTimeout(() => {
    paramsRedraw = 0;
    sceneParamsUi?.render();
  }, 150);
  return '';
}
// What a control surface widget can be connected to, in groups.
function surfaceChoices(kind) {
  const params = sceneParamList().slice(0, PARAMS_SENT);
  const numbered = (p, i) => i + 1 + '. ' + p.label;
  if (kind === 'color')
    return [
      ['Colors', [['color:text', 'Text overlay'], ['color:scope', 'Oscilloscope']]],
      ['Scene parameters', params.flatMap((p, i) => (p.type === 'color' ? [['color:param.' + i, numbered(p, i)]] : []))],
    ];
  const values = [
    ['Studio', [...PERF_TARGET.values()].map((t) => ['set:' + t.id, t.label])],
    ['Macros', perf.macros().map((m, i) => ['macro:' + i, i + 1 + '. ' + m.name])],
    [
      'Scene parameters (by number, so they follow the scene)',
      params.flatMap((p, i) =>
        p.type === 'color'
          ? []
          : p.type === 'xy'
            ? ['x', 'y'].map((axis) => ['param:' + i + ':' + axis, numbered(p, i) + ' ' + axis.toUpperCase()])
            : [['param:' + i, numbered(p, i)]],
      ),
    ],
  ];
  if (kind !== 'button') return values;
  const { layers } = state.clipGrid;
  return [
    ['Actions', KEY_ACTIONS.filter(([id]) => !REMOTE_BLOCKED.has(id)).map(([id, label]) => ['action:' + id, label])],
    ['Cues', state.cues.map((c, i) => ['cue:' + i, i + 1 + '. ' + cueName(c, i)])],
    ['Clips', layers.flatMap((l, i) => l.slots.flatMap((s, k) => (s ? [['clip:' + i + ':' + k, 'Layer ' + (i + 1) + ': ' + s.name]] : [])))],
    [
      'Clip launch',
      [
        ...(layers[0]?.slots || []).map((_, k) => ['column:' + k, 'Launch column ' + (k + 1)]),
        ...layers.map((_, i) => ['clip:' + i + ':stop', 'Stop layer ' + (i + 1)]),
        ['clips:stop', 'Stop every layer'],
      ],
    ],
    ['Scenes', remoteScenes().map((s) => ['scene:' + s.id, s.name])],
    ...values,
  ];
}
function saveAnimation(next) {
  const i = state.animations.findIndex((a) => animId(a) === animId(next));
  const list = [...state.animations];
  if (i < 0) list.push(next);
  else list[i] = next;
  state.animations = validateAnimations(list);
  if (!state.animations.some((a) => animId(a) === animId(next))) notify('A show holds up to 64 animations. Remove one first.');
  animationsChanged();
}
function updateAnimation(id, patch) {
  state.animations = patch
    ? validateAnimations(state.animations.map((a) => (animId(a) === id ? { ...a, ...patch } : a)))
    : state.animations.filter((a) => animId(a) !== id);
  animationsChanged();
}
function animationsChanged() {
  dirty = true;
  sceneParamsUi?.render();
  changed();
}
const animEditor = createAnimationEditor({
  find: (id) => state.animations.find((a) => animId(a) === id),
  save: saveAnimation,
  remove: (id) => updateAnimation(id, null),
  play: (id) => animClock.play(id),
  notify: (m) => notify(m),
});
// The sliders whose id does not name their setting.
const SLIDER_KEYS = { 'master-speed': 'playback.speed', 'master-dimmer': 'look.dimmer', 'strobe-rate': 'strobe.rate' };
// What animating this slider would animate, or null.
function animationTarget(input) {
  const label = labelOf(input);
  if (input.dataset.animKey) return { scene: state.scene, key: input.dataset.animKey, axis: Number(input.dataset.animAxis), label };
  const key = SLIDER_KEYS[input.id] || controlKey(input.id);
  return studioControl(key) ? { scene: '', key, axis: -1, label } : null;
}
function animateSlider(input) {
  const target = animationTarget(input);
  if (!target) return false;
  const min = Number(input.min || 0),
    max = Number(input.max || 100);
  animEditor.open({ ...target, at: (Number(input.value) - min) / (max - min || 1), anchor: input });
  return true;
}
// A plain flame or a built-in scene has no parameters of its own; a layered copy
// of it does. The copy joins the show and goes live.
async function makeAdjustableCopy() {
  try {
    const scene = sceneById(state.scene),
      controls = { ...state.controls },
      rev = showRevision;
    const model = await sceneToArtwork(scene);
    const entry = await imported({ kind: 'artwork', id: 'user-' + studioId(), name: scene.name.slice(0, 80) + ' (adjustable)', source: JSON.stringify(model) });
    if (rev !== showRevision) return;
    commitAsset(entry);
    for (const [k, v] of Object.entries(controls)) setControl(k, v);
    notify(entry.name + ' is live, with its own parameters.');
  } catch (e) {
    notify('Could not make an adjustable copy. ' + e.message);
  }
}
// The step sequencer's and the animations' control offsets for this frame; the
// sequencer's trigger steps fire here too.
function controlMods(now) {
  const beats = local?.beatInfo(now)?.beats;
  const { mods, fire } = seqClock(state.sequencer, beats);
  runAnimations(now, beats, mods);
  runLanes(mods);
  for (const [id, offset] of play.mods(now)) mods.set(id, (mods.get(id) || 0) + offset);
  if (state.play.armed) perf?.sense(play.voices.values);
  for (const t of fire) runShowAction(t, 'Step sequencer');
  seqUi?.paint(now);
  return mods;
}
// Notes pinned to projector outputs, at the top of the Projection page.
function showOutputNotes() {
  const page = $('mapping-page');
  let box = $('mapping-notes');
  if (!box) {
    box = document.createElement('div');
    box.id = 'mapping-notes';
    box.className = 'mapping-notes';
    page.prepend(box);
  }
  const outputs = projection?.serialize().outputs?.length || 1;
  const lines = [];
  for (let i = 0; i < Math.max(outputs, 16); i++) {
    const text = noteText(state.notes, 'output:' + i);
    if (text) lines.push(['Output ' + String(i + 1).padStart(2, '0'), text]);
  }
  box.replaceChildren(
    ...lines.map(([name, text]) => {
      const p = document.createElement('p');
      p.className = 'cue-note';
      const b = document.createElement('strong');
      b.textContent = name + ': ';
      p.append(b, text);
      return p;
    }),
  );
  box.hidden = !lines.length;
}
// Notes pinned to the live scene, under the program monitor.
function showSceneNote() {
  const text = noteText(state.notes, 'scene:' + state.scene);
  const el = $('scene-note');
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
}
const controlHistory = createControlHistory({ notify: (m) => notify(m) });
const paramControls = enhanceControls({ perf: () => perf, animate: { can: (input) => !!animationTarget(input), open: animateSlider }, notify: (m) => notify(m) });
const wake = createWakeLock();
const rigImport = applyPendingRig();
const settings = createSettings();
setFineColour(settings.get('quality.fine')); // before the first canvas is made
const preview = $('program'),
  mixer = createMixer(preview, { onSceneError: (deck, e) => sceneFailed(deck.scene, e) });
// Control-source priorities: which of studio, MIDI, OSC, phone and REST/MCP keeps a control.
let ownerBadge = null;
let fxLooksUi = null;
const arbiter = createArbiter({
  order: () => PRIORITY_ORDERS[settings.get('control.priority')] || [],
  holdSeconds: () => settings.get('control.hold'),
  onChange: () => ownerBadge?.refresh(),
});
const claimControl = (source, id) => arbiter.claim(source, controlKey(id));
const flashScans = createFlashScans();
const clipboard = createClipboard();
const actionLog = createActionLog();
const silenceWatch = createSilenceWatch();
if (settings.get('ui.offline')) setOffline(true);
settings.subscribe(async (keys) => {
  if (!keys.includes('ui.offline')) return;
  const on = settings.get('ui.offline');
  const error = await setOffline(on);
  if (error) return notify(error);
  if (!on) return;
  // Files loaded before the worker was there are stored now.
  const { active } = await navigator.serviceWorker.ready;
  active.postMessage({ keep: performance.getEntriesByType('resource').map((r) => r.name) });
  notify('This browser now keeps a copy of the studio for offline use.');
});
setMilkMesh(settings.get('quality.milkMesh'));
settings.subscribe((keys) => keys.includes('quality.milkMesh') && setMilkMesh(settings.get('quality.milkMesh')));
const syncHdr = () => setHdr({ on: settings.get('output.hdr'), boost: settings.get('output.hdrBoost'), from: settings.get('output.hdrFrom') }, notify);
syncHdr();
settings.subscribe((keys) => keys.some((k) => k.startsWith('output.hdr')) && syncHdr());
setPictureEdge(Number(settings.get('defaults.pictureSize')));
settings.subscribe((keys) => keys.includes('defaults.pictureSize') && setPictureEdge(Number(settings.get('defaults.pictureSize'))));
setVideoFailoverSeconds(settings.get('failover.videoSeconds'));
settings.subscribe((keys) => keys.includes('failover.videoSeconds') && setVideoFailoverSeconds(settings.get('failover.videoSeconds')));
flashScans.onChange((id) => id.startsWith('scene:') && markFlashRisks(document.getElementById('gallery'), flashScans));
createUiPrefs(settings);
mountRail({ settings });
// The menu's Simple view switch (Settings › Interface › View).
function syncDepthButton() {
  const simple = settings.get('ui.depth') === 'simple';
  const b = $('ui-depth');
  b.setAttribute('aria-pressed', String(simple));
  b.querySelector('span').textContent = simple ? 'Full view' : 'Simple view';
  b.setAttribute('aria-label', simple ? 'Show the full view' : 'Show the simple view');
}
$('ui-depth').onclick = () => {
  const simple = settings.get('ui.depth') !== 'simple';
  settings.set('ui.depth', simple ? 'simple' : 'full');
  notify(simple ? 'Simple view: advanced pages, panels and settings are hidden, not turned off.' : 'Full view: every page, panel and setting is shown.');
};
settings.subscribe((keys) => keys.includes('ui.depth') && syncDepthButton());
syncDepthButton();
const gpuPower = powerPreference(settings.values());
preferWebGpuPower(gpuPower);
const titleStatus = createTitleStatus({
  name: () => document.getElementById('show-name')?.value,
  enabled: () => settings.get('ui.titleStatus'),
});
settings.subscribe((keys) => keys.includes('ui.titleStatus') && titleStatus.sync());
const presence = createTabPresence();
// Keeps rendering (and feeding projector windows) while the studio window is hidden.
const frameHealth = createFrameHealth();
const frameClock = createFrameClock((stamp) => {
  frameHealth.record();
  animate(stamp);
}, {
  enabled: () => settings.get('playback.keepRendering'),
});
let ltcInput;
const PAGE_KEY = 'eidolarium.page';
let tempoDetector = createTempoDetector(detectRange(settings.get('tempo.detectMin'), settings.get('tempo.detectMax')));
settings.subscribe((keys) => {
  if (!keys.includes('tempo.detectMin') && !keys.includes('tempo.detectMax')) return;
  tempoDetector = createTempoDetector(detectRange(settings.get('tempo.detectMin'), settings.get('tempo.detectMax')));
});
let tempoCheck = 0;
// Crash-safe resume: the live position, written every couple of seconds.
const LIVE_KEY = personalKey('eidolarium.live.v1');
let liveSavedAt = 0;
const signal = createInput($('audio-player'), (message) => {
  syncInput();
  notify(message || 'Audio input disconnected.');
});
// Sensitivity, gate and band weights from Settings apply to every consumer of the input.
const rawSample = signal.sample,
  autoLevel = createAutoLevel(),
  songPause = createSongWatch(),
  shapeAudio = createAudioShaper(),
  delayAudio = createAudioDelay();
signal.sample = (t) => {
  const v = perf ? perf.values() : settings.values();
  const raw = rawSample(t),
    auto = v['audio.auto'];
  if (auto !== 'off') {
    // One moment for everything that reads the sound in this frame.
    const now = Math.floor(performance.now() / 8) / 125;
    if (songPause(raw.level, now)) autoLevel.pause();
    autoLevel.song([nowPlayingUi?.track?.artist, nowPlayingUi?.track?.title].filter(Boolean).join(' - '));
    autoLevel.apply(raw, auto, now);
  }
  const shaped = delayAudio(shapeAudio(raw, v, t), performance.now(), v['audio.delay'], t);
  // Tempo position for scenes and shaders (eidolariumBeat): beat and bar phase, BPM.
  if (local) {
    const b = local.beatInfo();
    shaped.bpm = b.bpm;
    shaped.beat = b.beats;
    shaped.beatPhase = b.beatPhase;
    shaped.bar = b.bar;
    shaped.barPhase = b.barPhase;
  }
  return shaped;
};
const midiClock = createMidiClock();
let midiTempoAt = 0,
  midiClockAt = -Infinity;
// MIDI clock in: follow tempo and beat position when Settings › Tempo source is MIDI clock.
function receiveMidiRealtime(status, now) {
  const r = midiClock.receive(status, now);
  if (!r || r.type !== 'pulse' || settings.get('tempo.source') !== 'midi' || !local) return;
  midiClockAt = now;
  if (r.bpm && Math.abs(r.bpm - settings.get('tempo.bpm')) >= 0.1 && now - midiTempoAt > 500) {
    midiTempoAt = now;
    settings.set('tempo.bpm', r.bpm);
  }
  if (r.downbeat) local.syncBeat(now, r.beat);
}
// Ableton Link and Pioneer Pro DJ Link, reported by the launcher bridge when
// Settings › Tempo source picks them. Tempo changes made here go back to Link.
let externalBpm = NaN,
  externalTempoAt = -Infinity;
function receiveExternalTempo(msg) {
  if (!local || msg.source !== settings.get('tempo.source')) return;
  externalTempoAt = performance.now();
  const now = performance.now() - Math.min(500, Math.max(0, Number(msg.ageMs) || 0));
  if (Number.isFinite(msg.bpm) && msg.bpm >= 20 && msg.bpm <= 300 && Math.abs(msg.bpm - settings.get('tempo.bpm')) >= 0.01) {
    externalBpm = msg.bpm;
    settings.set('tempo.bpm', msg.bpm);
  }
  if (Number.isFinite(msg.beat)) local.followBeat(now, msg.beat);
}
function sendTempoToLink(keys) {
  if (!keys.includes('tempo.bpm') || settings.get('tempo.source') !== 'link' || !settings.get('tempo.linkLead')) return;
  const bpm = settings.get('tempo.bpm');
  if (Math.abs(bpm - externalBpm) < 0.01) return;
  externalBpm = bpm;
  bridge?.sendTempo(bpm);
}
// OSC /eidolarium/beat: line the beat count up so beat `inBar` (0 = downbeat) of a bar falls now.
function markBeat(inBar) {
  if (!local) return;
  const now = performance.now(),
    per = settings.get('tempo.beatsPerBar') || 4,
    at = inBar == null ? 0 : ((inBar % per) + per) % per,
    beats = local.beatInfo(now).beats;
  local.syncBeat(now, Math.round((beats - at) / per) * per + at);
}
const catalog = () => [...PRESETS, ...state.assets];
let factoryScenes = new Map();
const sceneById = (id) => factoryScenes.get(id) || catalog().find((item) => item.id === id);
// Factory scenes no cue uses any more are kept aside for a while, so an undo can bring
// back a removed cue that used one.
const retiredScenes = new Map();
// ── Nested timelines (nested-timelines.js) ──
// While one is open on the Cue list page, state.cues is its list and `root` keeps
// the show's own, so everything on that page edits and plays the timeline.
let openTimeline = null; // { id, root }
const rootCues = () => openTimeline?.root || state.cues;
const timelinesNow = () => (openTimeline ? state.timelines.map((t) => (t.id === openTimeline.id ? { ...t, cues: state.cues } : t)) : state.timelines);
const cueDoc = () => ({ cues: rootCues(), timelines: timelinesNow() });
function useCueDoc({ cues, timelines }) {
  state.timelines = timelines;
  const open = openTimeline && timelines.find((t) => t.id === openTimeline.id);
  openTimeline = open ? { ...openTimeline, root: cues } : null;
  state.cues = open ? open.cues : cues;
}
function keepUsedFactoryScenes() {
  const used = new Set([state.scene, ...cueScenes(everyCue(rootCues(), timelinesNow()))]);
  for (const [key, scene] of factoryScenes)
    if (!used.has(key)) {
      factoryScenes.delete(key);
      retiredScenes.delete(key);
      retiredScenes.set(key, scene);
      if (retiredScenes.size > 64) retiredScenes.delete(retiredScenes.keys().next().value);
    }
}
const cueHistory = createCueHistory();
cueHistory.reset(cueDoc());
function syncUndo() {
  $('cue-undo').disabled = !cueHistory.canUndo || showLocked;
  $('cue-redo').disabled = !cueHistory.canRedo || showLocked;
}
let cueStep = 0;
async function stepCueHistory(direction) {
  if (showLocked) return notify('The show is locked. Unlock it to change the cue list.');
  const doc = direction < 0 ? cueHistory.undo() : cueHistory.redo();
  if (!doc) return;
  const step = ++cueStep;
  syncUndo();
  for (const id of cueScenes(everyCue(doc.cues, doc.timelines)))
    if (!sceneById(id) && retiredScenes.has(id)) factoryScenes.set(id, retiredScenes.get(id));
  // A preset that was last used before the restart is loaded again.
  const missing = [...new Set(cueScenes(everyCue(doc.cues, doc.timelines)))].filter((id) => !sceneById(id) && id.startsWith('factory-v1-'));
  if (missing.length) {
    const { findPreset, loadPresetScene } = await import('./preset-catalog.js');
    for (const id of missing) if (findPreset(id)) factoryScenes.set(id, await loadPresetScene(id));
    if (step !== cueStep) return; // pressed again meanwhile
  }
  stopSequence();
  const drawable = (cues) => cues.filter((c) => sceneById(c.scene));
  useCueDoc({ cues: drawable(doc.cues), timelines: doc.timelines.map((t) => ({ ...t, cues: drawable(t.cues) })) });
  keepUsedFactoryScenes();
  renderCues();
  changed();
  syncUndo();
  notify(direction < 0 ? 'Undid the last cue list change.' : 'Redid the cue list change.');
}
let time = 0,
  dirty = true,
  cueIndex = -1,
  cueElapsed = 0,
  cueHeld = false,
  cueNavigation = startNavigation(),
  showRevision = 0,
  saveTimer = 0,
  noticeTimer = 0,
  storageWarning = false,
  savedElsewhereNoted = false;
let saveReplay = () => {};
let projection, remote, editor, workshop, recording, replay, midi, presetBrowser, browserTask, local, settingsPage, perf, clipUi;
// Video loops played over the running scene (clip-layers.js), from the live stage's clip grid.
const clipPlayer = createClipPlayer({
  async load(asset) {
    const source = await prepareClip(asset);
    return source ? openClip(source.blob) : null;
  },
  delay: (mode) =>
    quantizeDelay(local?.beatInfo(), mode, settings.get('tempo.beatsPerBar') || 4),
  tempo: () => local?.beatInfo(),
  onStart: () => animClock.clip(),
  onError: (e) => notify('A clip could not play. ' + (e?.message || '')),
  onChange: () => {
    dirty = true;
    clipUi?.render();
  },
});
let modulated = false;
let audioControls;
const takes = createTakeScheduler();
const marks = createSceneMarks();
let marksUi, masterFx, textUi, hud, gamepad, bridge, videoShare, streamOut, linked, body, lights, laser, deskControl, soundSender, movesUi, overlaysUi, guests, guestsUi, chatUi, dataUi, scriptsUi;
// Moves recorded from controllers, played back through the same paths.
const controlMoves = createMoves({
  play: (cmd) => (cmd.type === 'midi' ? midi?.replay(cmd.bytes) : studioApi && routeCommand(cmd, studioApi)),
  room: () => MAX_EVENTS - state.moves.reduce((n, t) => n + t.events.length, 0),
  onChange: () => movesUi?.render(),
});
let cueFadeSeconds = 0;
// A scene that failed to draw in a running sequence (see sceneFailed).
let skipFailedCue = false,
  failedInRow = 0;
// Media that finishes loading or seeking while paused needs one more program frame.
onFrameRequest(() => {
  dirty = true;
});
const showClock = mountShowClock({
  node: $,
  cues: () => state.cues,
  getOrigin: () => state.clockOrigin,
  setOrigin(value) {
    state.clockOrigin = value;
    changed();
  },
  locateSong: (clock) => locateSong(state.cues, clock),
  options: () => ({ freewheel: settings.get('timecode.freewheel'), offset: settings.get('timecode.inOffset') }),
  locate(hit, fromClock) {
    if (cueIndex !== hit.index || !fromClock)
      takeCueAt(hit.elapsed, hit.index, 0, startNavigation(hit.index), fromClock);
    locatePicture(hit.elapsed);
    dirty = true;
    cueHeld = false;
    cueElapsed = hit.elapsed;
    updateCountdown();
  },
});
// Timeline on the Cue list page: locate, take and change holds by pointer.
let timeline = null;
function mountTimeline() {
  timeline = mountCueTimeline($('cue-timeline'), {
    cues: () => state.cues,
    position: () => ({ index: cueIndex, elapsed: cueElapsed }),
    inner: (cue) => (cue.nested ? innerBlocks(cue, timelinesNow()) : []),
    cueName: (i) => state.cues[i]?.label || sceneById(state.cues[i]?.scene)?.name || '',
    locate(seconds) {
      const hit = locateCue(state.cues, seconds);
      if (!hit) return;
      try {
        if (!state.playing) togglePlay();
        if (cueIndex !== hit.index) takeCueAt(hit.elapsed, hit.index, 0, startNavigation(hit.index));
        locatePicture(hit.elapsed);
        dirty = true;
        cueElapsed = hit.elapsed;
        updateCountdown();
      } catch (e) {
        notify(e.message);
      }
    },
    take(i) {
      try {
        if (!state.playing) togglePlay();
        takeCue(i);
      } catch (e) {
        notify(e.message);
      }
    },
    split(seconds) {
      editTimelines(() => {
        const hit = locateCue(state.cues, seconds);
        const { cues, move } = splitCue(state.cues, hit?.index, hit?.elapsed);
        const at = cueIndex;
        state.cues = cues;
        if (!openTimeline) followMoves([], state.flow, cues.map((_, i) => (i > hit.index ? i - 1 : i)));
        // The running cue goes on: in its second half when that is where it is.
        if (at >= 0) {
          const later = at === hit.index && cueElapsed >= cues[at].seconds;
          if (later) cueElapsed -= cues[at].seconds;
          cueNavigation = moveNavigation(cueNavigation, (i) => (later && i === at ? i + 1 : move(i)));
          cueIndex = later ? at + 1 : move(at);
          nestMark = soundMark = cueElapsed;
          nestAt = nestedNow()?.key || '';
          dropPrepared();
        }
      });
    },
    setSeconds(i, seconds, done) {
      const c = state.cues[i];
      if (!c) return;
      c.seconds = seconds;
      if (done) {
        renderCues();
        changed();
      }
    },
    liveValue: (id) => studioControl(id)?.value ?? 0,
    changed,
    download,
    async playSong(file) {
      if (!state.cues.length) return notify('Add a cue first.');
      const asset = await storeCueSound(file);
      if (!asset) return;
      state.cues[0].sound = { hash: asset.hash, name: asset.name, duration: asset.duration, carry: true };
      renderCues();
      changed();
      notify(asset.name + ' plays from cue 1 and on under the cues after it.');
    },
    cutCues(markers, duration, name) {
      try {
        const cues = cuesFromMarkers(state.cues, markers, { fallbackScene: state.scene });
        const last = cues.at(-1);
        last.seconds = Math.min(3600, Math.max(1, Math.round(duration) - Math.round(markers.at(-1).time)));
        for (const c of cues) if (!c.controls || !Object.keys(c.controls).length) c.controls = { ...state.controls };
        carryLanes(state.cues, cues);
        if (cueIndex >= 0) stopSequence();
        state.cues = cues;
        renderCues();
        changed();
        notify('Made ' + cues.length + ' cues from ' + name + '. Undo brings the old list back.');
      } catch (e) {
        notify(e.message);
      }
    },
    notify,
  });
}
async function storeCueSound(file) {
  try {
    return await storeSound(file);
  } catch (e) {
    notify(e.message);
    return null;
  }
}
const thumbCache = new Map();
$('notice').addEventListener('click', () => {
  clearTimeout(noticeTimer);
  $('notice').hidden = true;
});
// Every notice is also kept in the Recent messages list in the top bar.
const noticeLog = createNoticeLog();
function renderNoticeLog() {
  const open = !$('notice-log').hidden;
  const count = noticeLog.unread;
  $('notice-log-count').hidden = !count || open;
  $('notice-log-count').textContent = count > 9 ? '9+' : String(count);
  const label = count ? 'Recent messages (' + count + ' new)' : 'Recent messages';
  $('notice-log-button').title = label;
  $('notice-log-button').setAttribute('aria-label', label);
  if (!open) return;
  const entries = noticeLog.entries();
  $('notice-log-empty').hidden = entries.length > 0;
  $('notice-log-list').replaceChildren(
    ...entries.map((e) => {
      const li = document.createElement('li');
      li.dataset.unread = String(e.unread);
      const time = document.createElement('time');
      time.dateTime = new Date(e.at).toISOString();
      time.textContent = noticeTime(e.at);
      const text = document.createElement('span');
      text.textContent = e.count > 1 ? e.message + ' (×' + e.count + ')' : e.message;
      li.append(time, text);
      return li;
    }),
  );
}
function setNoticeLogOpen(open) {
  $('notice-log').hidden = !open;
  $('notice-log-button').setAttribute('aria-expanded', String(open));
  renderNoticeLog();
  // Entries stay highlighted while the list is open and count as read once it closes.
  if (!open) noticeLog.markRead();
}
noticeLog.subscribe(renderNoticeLog);
$('notice-log-button').addEventListener('click', () => setNoticeLogOpen($('notice-log').hidden));
$('notice-log-clear').addEventListener('click', () => noticeLog.clear());
document.addEventListener('pointerdown', (e) => {
  if (!$('notice-log').hidden && !e.target.closest('#notice-log, #notice-log-button')) setNoticeLogOpen(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('notice-log').hidden) setNoticeLogOpen(false);
});
function notify(message) {
  const el = $('notice');
  noticeLog.add(message);
  el.textContent = message;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    el.hidden = true;
  }, settings.get('ui.noticeSeconds') * 1000);
}
function showObject() {
  const flow = packFlow(state.flow),
    schedule = packSchedule(state.schedule);
  return {
    format: 'eidolarium',
    version: 1,
    name: $('show-name').value.trim() || 'Studio session',
    resolution: state.resolution,
    fade: state.fade,
    cueOrder: state.cueOrder,
    clockOrigin: state.clockOrigin,
    scene: state.scene,
    controls: { ...state.controls },
    cues: rootCues(),
    ...(state.timelines.length && { timelines: timelinesNow() }),
    assets: state.assets.map(packAsset),
    projection: projection.serialize(),
    network: { ...state.network },
    clipGrid: state.clipGrid,
    notes: state.notes,
    audioTriggers: { list: state.audioTriggers.list },
    nowPlaying: { ...state.nowPlaying, armed: undefined },
    surfaces: state.surfaces,
    sequencer: { tracks: state.sequencer.tracks },
    ...(state.moves.length && { moves: state.moves }),
    ...(state.overlays.length && { overlays: state.overlays }),
    ...(usesPlay(state.play) && { play: { ...state.play, armed: undefined } }),
    ...(usesVote(state.vote) && { vote: state.vote }),
    ...(usesPrompter(state.prompter) && { prompter: state.prompter }),
    ...(state.timers.length && { timers: state.timers }),
    ...(usesSounds(state.sounds) && { sounds: state.sounds }),
    ...(usesCaptions(state.captions) && { captions: { ...state.captions, on: undefined } }),
    ...(state.chatRules.length && { chatRules: state.chatRules }),
    ...(usesPhoneLights(state.phoneLights) && { phoneLights: state.phoneLights }),
    ...(usesLivePaint(state.livePaint) && { livePaint: { ...state.livePaint, armed: undefined } }),
    ...(state.outputLists.length && { outputLists: state.outputLists }),
    ...(usesAiPictures(state.aiPictures) && { aiPictures: state.aiPictures }),
    ...(state.mediaCredits.length && { mediaCredits: state.mediaCredits }),
    ...(state.dataSources.length && { dataSources: state.dataSources }),
    ...(state.scripts.length && { scripts: state.scripts }),
    sceneParams: state.sceneParams,
    animations: state.animations,
    plan: state.plan,
    ...(usesVenue(state.venue) && { venue: state.venue }),
    ...(flow && { flow }),
    ...(schedule && { schedule }),
  };
}
// Writes only when this tab has its own edits, so an untouched or stale tab
// never replaces newer work saved from another tab.
// Set by a link (link-options.js): the show on screen is not this browser's own.
let viewOnly = false;
function persist(options, { quiet = false } = {}) {
  clearTimeout(saveTimer);
  if (viewOnly) {
    titleStatus.set('saved');
    return 'clean';
  }
  if (!projection) return 'failed';
  const failed = () => {
    titleStatus.set('failed');
    account?.sync.changed();
    if (!quiet && !storageWarning) {
      notify('Local storage is full or unavailable. Export the show to keep these changes.');
      storageWarning = true;
    }
    syncRecovery();
    return 'failed';
  };
  const finish = (result) => {
    if (result === 'failed') return failed();
    if (result === 'stale') return result;
    titleStatus.set('saved');
    storageWarning = false;
    if (result === 'saved-kept' && !quiet) {
      notify('The previous saved version was kept. Use Restore previous to switch back.');
    }
    undoStore.touch();
    if (result !== 'clean') {
      savedElsewhereNoted = false;
      syncRecovery();
      account?.sync.changed();
    }
    return result;
  };
  try {
    const result = autosave.save(JSON.stringify(showObject()), options);
    if (typeof result === 'string') return finish(result);
    titleStatus.set('saving');
    return result.then(finish, failed);
  } catch {
    return failed();
  }
}
// Live moves (sliders, macros, MIDI) save after a longer pause, in idle time, so
// a large show is not rewritten mid-gesture. Leaving the page still saves at once.
function changed({ live = false } = {}) {
  laid = null;
  if (cueHistory.track(cueDoc())) syncUndo();
  autosave.touch();
  account?.live.changed();
  machineEdit?.changed();
  if (titleStatus.status !== 'failed') titleStatus.set('pending');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(
    () => (live && window.requestIdleCallback ? requestIdleCallback(() => persist(), { timeout: 2000 }) : persist()),
    live ? 1500 : 350,
  );
}
function syncRecovery() {
  const button = $('recover'),
    copy = autosave.recovery();
  button.hidden = !copy;
  if (!copy) return;
  const when = copy.savedAt
    ? new Date(copy.savedAt).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' })
    : '';
  button.title =
    'Restore ' +
    (copy.name ? '\u201c' + copy.name + '\u201d' : 'the previous show') +
    (when ? ', kept ' + when : '') +
    '. The current show is kept in its place.';
}
// Opens a show from an example, a file, or the recovery copy. The saved show is
// only replaced after the new one parses, and the displaced one is kept for recovery.
async function openShow(raw, rev, recovery = null, fromMachine = false) {
  if (rev !== showRevision) return false;
  const show = await readShow(raw);
  if (machineEdit?.connected && !fromMachine) {
    // Otherwise a file opened here to have a look at would land on the screens there.
    const there = machineEdit.editing && confirm('You are editing the show on ' + machineEdit.machineName + '. Open “' + (show.name || 'this show') + '” there too? Choose Cancel to open it only here and disconnect.');
    if (!there) await machineEdit.disconnect();
  }
  const recovering = recovery != null;
  let kept = 'stale', previous;
  while (rev === showRevision && kept === 'stale') {
    previous = $('show-name').value.trim() || 'Studio session';
    const current = JSON.stringify(showObject());
    const isCurrent = () => rev === showRevision && current === JSON.stringify(showObject());
    try {
      const result = autosave.keep(recovering ? 'restored' : 'replaced', {
        always: recovering,
        current,
        isCurrent,
      });
      kept = typeof result === 'string' ? result : await result;
    } catch {
      kept = 'failed';
    }
    if (rev !== showRevision) return false;
    // Read live state again if it changed during the overflow transaction.
    if (!isCurrent()) kept = 'stale';
    else if (kept === 'stale') {
      notify('Browser storage changed while opening the show. Open it again to continue.');
      return false;
    }
  }
  if (rev !== showRevision) return false;
  if (kept === 'failed' || kept === 'conflict') {
    const reason = kept === 'conflict'
      ? 'A different saved show needs the recovery slot. Your unsaved edits to '
      : 'Browser storage could not keep a recovery copy of ';
    const name = '\u201c' + previous + '\u201d';
    const message = kept === 'conflict'
      ? reason + name + ' would be discarded.'
      : reason + name + '.';
    if (!confirm(message + ' Replace it anyway? Choose Cancel, then Export show, to keep it.'))
      return false;
  }
  // Another show opened here is not a change to the show that is edited together.
  if (account?.live.active && !account.live.joining) {
    await account.live.leave();
    if (rev !== showRevision) return false;
  }
  applyShow(show);
  autosave.touch();
  const result = persist(
    { force: true, edited: recovering, isCurrent: () => rev === showRevision },
    { quiet: true },
  );
  const saved = typeof result === 'string' ? result : await result;
  if (rev !== showRevision || saved === 'stale') return false;
  if (recovering && kept === 'skipped' && saved === 'saved') autosave.discardRecovery(recovery);
  syncRecovery();
  notify(
    (recovering ? 'Restored ' : 'Opened ') +
      $('show-name').value +
      '.' +
      (saved === 'failed'
        ? ' It could not be saved in browser storage. Export the show to keep it.'
        : kept === 'kept' && !recovering
        ? ' \u201c' + previous + '\u201d was kept: use Restore previous to switch back.'
        : saved === 'saved-kept' && !recovering
        ? ' The previous saved version was kept. Use Restore previous to switch back.'
        : ''),
  );
  return saved !== 'failed';
}
// Export: a show that uses local video clips is saved as a package with the
// clips inside, so it opens elsewhere without relinking. Others stay plain JSON.
async function exportShow({ media = 'auto' } = {}) {
  persist();
  const text = JSON.stringify(showObject());
  const hashes = [...collectHashes([text])];
  if (media === 'never' || !hashes.length) {
    if (media === 'always') notify('This show uses no local video clips, so it was exported as a plain show file.');
    download(new Blob([text], { type: 'application/json' }), filename() + '.eidolarium.json');
    return;
  }
  notify('Packaging the show with its video clips…');
  const { blob, clips, missing } = await packShow(text, hashes, getClipRecord);
  if (!clips) {
    download(new Blob([text], { type: 'application/json' }), filename() + '.eidolarium.json');
    return notify('Exported the show. Its video clips are not stored in this browser, so they were not included.');
  }
  download(blob, filename() + '.eidolshow.zip');
  notify(
    'Exported the show with ' + clips + (clips === 1 ? ' video clip.' : ' video clips.') +
      (missing.length ? ' ' + missing.length + ' referenced clip(s) are not stored here and were left out.' : ''),
  );
}
// What the address asked for: a show, a scene or cue, playing or not, and the
// program alone on the screen.
async function followLink(link) {
  if (link.show) {
    const boot = link.show === 'boot';
    const r = await fetch(boot ? '/api/boot-show' : 'examples/' + encodeURIComponent(link.show) + '.eidolarium.json', { cache: 'no-store' });
    if (!r.ok) throw new Error((boot && (await r.json().catch(() => null))?.error) || 'There is no show called ' + link.show + '.');
    const file = await r.blob();
    const accept = async (text) => {
      applyShow(await readShow(text));
      return true;
    };
    if (await isZip(file)) await unpackShow(file, (clip, hash) => storeMedia(clip, hash), { acceptShow: accept, isCurrent: () => true });
    else await accept(await file.text());
  }
  if (link.view) setShowLock(true);
  if (link.scene) {
    const scene = linkedScene(catalog(), link.scene);
    if (!scene) throw new Error('There is no scene called ' + link.scene + '.');
    selectScene(scene, DEFAULTS, 0);
  }
  if (link.play !== null && link.play !== state.playing) togglePlay();
  if (link.cue) {
    if (!state.cues[link.cue - 1]) throw new Error('There is no cue ' + link.cue + '.');
    takeCue(link.cue - 1);
  }
  if (link.sound) {
    try {
      if (link.sound === 'desktop') await signal.useDesktop();
      else if (link.sound === 'mic') await signal.useMic(settings.get('audio.device'));
      else signal.set(link.sound);
      syncInput();
    } catch (e) {
      notify('Audio input: ' + e.message); // The looks go on with the built-in signal.
    }
  }
  if (link.change) setInterval(() => state.playing && !document.hidden && studioApi?.run('randomScene'), link.change * 1000);
  if (link.inWindow) screenMaySleep = true;
  if (link.exhibit) await local.exhibit(link.inWindow);
}
async function openPackage(file, rev) {
  notify('Opening the show package…');
  const isCurrent = () => rev === showRevision;
  let arrived = null;
  const result = await unpackShow(file, (clip, hash) => storeMedia(clip, hash, { isCurrent }), {
    acceptShow: (text) => openShow(text, rev),
    isCurrent,
    onArriving(first, count) {
      arrived = clipsArriving(first);
      if (count > 1) notify('Opened ' + $('show-name').value + '. Storing its ' + count + ' clips; you can already use them.');
    },
  }).finally(() => arrived?.());
  if (result && isCurrent()) {
    const { clips, failed } = result;
    notify(
      'Opened ' + $('show-name').value + ' with ' + clips + (clips === 1 ? ' video clip.' : ' video clips.') +
        (failed.length ? ' Could not store: ' + failed.join('; ') : ''),
    );
  }
}
function syncName() {
  $('show-name').style.width = Math.max(5, Math.min(30, $('show-name').value.length + 1)) + 'ch';
  titleStatus.sync();
}
// The close guard is attached only while something live would stop, so an idle
// studio closes and reloads without a prompt (and keeps the back/forward cache).
let closeMessage = '';
const guardClose = (e) => {
  e.preventDefault();
  e.returnValue = closeMessage;
};
function syncCloseGuard(outputs, network) {
  const next = closeWarning({
    enabled: settings.get('ui.confirmClose'),
    outputs,
    network,
    recording: Boolean(recording?.active),
  });
  if (Boolean(next) !== Boolean(closeMessage))
    window[next ? 'addEventListener' : 'removeEventListener']('beforeunload', guardClose);
  closeMessage = next;
}
function outputSummary() {
  const { open, grid } = projection.getSummary();
  syncCloseGuard(open, remote?.getConnectedCount() || 0);
  const testGrid = $('show-preflight-grid');
  const gridOn = String(grid);
  if (testGrid.getAttribute('aria-pressed') !== gridOn) testGrid.setAttribute('aria-pressed', gridOn);
  const network = remote?.getConnectedCount() || 0;
  const label =
    open +
    ' local output' +
    (open === 1 ? '' : 's') +
    ' open' +
    (network ? ' · ' + network + ' network' : '');
  const counter = $('output-count');
  if (counter.textContent !== label) counter.textContent = label;
  counter.parentElement.dataset.open = open + network > 0;
}
let lastAudioSignal = -Infinity, lastAudioMode;
let audioFailover = null;
// The newest shaped audio frame, for OSC feedback (/eidolarium/audio/*, /eidolarium/beat).
let lastAudio = null;
// Preflight Relink: the original file restores the clip as it was. A different
// file is offered as a replacement for every place the missing clip is used.
function relinkClip({ hash, name }, item) {
  const input = document.createElement('input');
  Object.assign(input, { type: 'file', accept: 'video/*,audio/*,.mp4,.mov,.webm,.ogv,.avi,.glb,.gltf,.fbx,.ply,.splat,.ksplat,.spz,.e57' });
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      await storeMedia(file, hash);
      notify(name + ' is relinked.');
      checkShow();
    } catch (error) {
      if (!/differs from the saved clip/.test(error.message)) return notify(error.message);
      const replace = document.createElement('button');
      replace.type = 'button';
      replace.className = 'secondary preflight-action';
      replace.textContent = 'Use ' + file.name + ' instead of ' + name;
      replace.onclick = () => replaceClip(hash, file);
      item.append(' ', replace);
      notify(file.name + ' is not the same file as ' + name + '. Choose the original, or use it in its place.');
    }
  };
  input.click();
}
async function replaceClip(hash, file) {
  try {
    const asset = await storeMedia(file);
    const swap = (value) => {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) return value.forEach(swap);
      if (value.hash === hash && typeof value.name === 'string') Object.assign(value, asset);
      Object.values(value).forEach(swap);
    };
    const show = showObject();
    swap(show);
    await restore(JSON.stringify(show), ++showRevision);
    changed();
    notify(asset.name + ' now plays wherever the missing clip was used.');
    checkShow();
  } catch (error) {
    notify(error.message);
  }
}
async function checkShow() {
  const button = $('show-preflight-check');
  const report = $('show-preflight-result');
  button.disabled = true;
  report.replaceChildren();
  try {
    const results = await runShowPreflight({
      clips: clipReferences(showObject()),
      // A clip missing here may still come back from the account when signed in.
      lookupClip: async (hash) => (await getClipRecord(hash)) || (await restoreClipFromAccount({ hash, name: 'Video' })),
      outputs: projection.getSummary(),
      network: remote?.getConnectedCount() || 0,
      audioMode: signal.mode,
      audioPeak: lastAudioMode === signal.mode && performance.now() - lastAudioSignal < 2000 ? 1 : 0,
      frames: frameHealth.summary(),
      keepRendering: Boolean(settings.get('playback.keepRendering')),
      hidden: document.hidden,
      cues: { list: state.cues, showFade: state.fade, sceneExists: (id) => Boolean(sceneById(id)) },
      tempo: {
        source: settings.get('tempo.source'),
        bpm: settings.get('tempo.bpm'),
        lastSeenMs: performance.now() - (settings.get('tempo.source') === 'midi' ? midiClockAt : externalTempoAt),
        quantize: settings.get('cues.quantize'),
      },
    });
    for (const { state, message, actions = [] } of results) {
      const item = document.createElement('li');
      item.dataset.state = state;
      item.textContent = (state === 'attention' ? 'Check: ' : '') + message;
      for (const action of actions) {
        const fix = document.createElement('button');
        fix.type = 'button';
        fix.className = 'secondary preflight-action';
        fix.textContent = action.label;
        fix.onclick = () => {
          if (action.kind === 'relink-clip') return relinkClip(action, item);
          if (action.kind === 'reopen-output' && projection.openOutput(action.index)) {
            outputSummary();
            // Give the window a moment to load before checking again.
            setTimeout(checkShow, 600);
          }
        };
        item.append(' ', fix);
      }
      report.append(item);
    }
  } finally {
    button.disabled = false;
  }
}
const mappingControls = document.createElement('div'),
  remoteControls = document.createElement('div');
remoteControls.id = 'remote-mapping';
// Undo and redo for projection mapping: the same history as the cue list, kept
// over the mapping without the selected output, so picking an output is not a step.
const mappingHistory = createCueHistory();
const mappingTools = document.createElement('div');
mappingTools.className = 'mapping-history';
mappingTools.innerHTML =
  '<button id="mapping-undo" class="secondary" title="Undo the last mapping change (Ctrl+Z)" disabled>Undo</button>' +
  '<button id="mapping-redo" class="secondary" title="Redo (Ctrl+Shift+Z)" disabled>Redo</button>';
const outputListsHost = document.createElement('div');
$('mapping-page').append(mappingTools, mappingControls, outputListsHost, remoteControls);
// Keys go in one order: the same settings must read as the same step however they were set.
const inOrder = (v) =>
  Array.isArray(v) ? v.map(inOrder) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, inOrder(v[k])])) : v;
const mappingState = (conf) => inOrder({ ...conf, selected: 0 });
function syncMappingUndo() {
  $('mapping-undo').disabled = !mappingHistory.canUndo;
  $('mapping-redo').disabled = !mappingHistory.canRedo;
}
function stepMappingHistory(direction) {
  const next = direction < 0 ? mappingHistory.undo() : mappingHistory.redo();
  if (!next) return;
  const selected = projection.serialize().selected;
  projection.restore({ ...next, selected: Math.min(selected, next.outputs.length - 1) });
  mappingHistory.track(mappingState(projection.serialize()));
  outputSummary();
  changed();
  syncMappingUndo();
  notify(direction < 0 ? 'Undid the last mapping change.' : 'Redid the mapping change.');
}
$('mapping-undo').onclick = () => stepMappingHistory(-1);
$('mapping-redo').onclick = () => stepMappingHistory(1);
// Projection mapping for the XR workspace, here or on the remote page.
let rasterTimer = 0;
const xrMapping = {
  view: () => ({ ...projection.mappingView(), canUndo: mappingHistory.canUndo }),
  move: (shape, index, point) => projection.movePoint(shape, index, point),
  commit: () => projection.commitPoints(),
  add: (points) => projection.addTraced(points),
  output(by) {
    const { output, outputs } = projection.mappingView();
    projection.selectOutput((output + by + outputs) % outputs);
  },
  grid: () => projection.setGrid(!projection.getSummary().grid),
  undo: () => stepMappingHistory(-1),
  // The test grid never stays on a projector because a headset went away.
  raster(on) {
    clearTimeout(rasterTimer);
    projection.setRaster(on);
    if (on) rasterTimer = setTimeout(() => projection.setRaster(false), 180000);
  },
};
function mappingCommand(cmd) {
  if (!projection) return 'Projection mapping is not ready.';
  if (cmd.op === 'move') {
    const ok = xrMapping.move(cmd.shape, cmd.index, [cmd.x, cmd.y]);
    if (cmd.done) xrMapping.commit();
    return ok ? '' : 'That point cannot go there.';
  }
  if (cmd.op === 'add') return xrMapping.add(cmd.points) ? '' : 'That shape cannot be a surface on this output.';
  if (cmd.op === 'output') xrMapping.output(cmd.by);
  else if (cmd.op === 'raster') xrMapping.raster(cmd.on);
  else if (cmd.op === 'grid' || cmd.op === 'undo') xrMapping[cmd.op]();
  else return 'Unknown command.';
  return '';
}
// What the remote page gets of it, rounded so an unchanged mapping stays equal.
function sentMapping() {
  const view = xrMapping.view();
  return { ...view, targets: view.targets.map((t) => ({ ...t, points: t.points.map((p) => p.map((v) => Math.round(v * 1e5) / 1e5)) })) };
}
// Beats since the tempo clock started, for surface chases and outline effects.
const mappingBeat = () => {
  const b = local?.beatInfo();
  return b ? b.beats : (performance.now() / 1000) * 2;
};
const outputCues = createOutputCues({
  getMaster: () => preview,
  getCrop: (n) => projection?.sourceRegion(n),
  create: (scene, [w, h]) => {
    const deck = makeDeck(scene, [w, h], DEFAULTS, () => perf?.macros().map((macro) => macro.value));
    try {
      deck.render(time, signal.sample(time));
      return deck;
    } catch (e) {
      deck.dispose();
      throw e;
    }
  },
  sceneById,
  dim: () => (settings.get('look.dimmer') ?? 1) * (local?.fadeLevel?.() ?? 1),
  onError: (n, e) => notify('Output ' + (n + 1) + ' could not change: ' + e.message + '.'),
});
// ── A playlist of its own for each output (output-lists.js) ──
const outputLists = createOutputLists({
  outputs: outputCues,
  ids: (list) => (list.from === 'playlist' ? list.scenes : autoPool(catalog(), marks, list.from).map((s) => s.id)),
  load: (id) => sceneById(id) || (id.startsWith('factory-v1-') ? import('./preset-catalog.js').then((c) => c.findPreset(id) && c.loadPresetScene(id)) : null),
  onError: (n, e) => notify('The playlist of output ' + (n + 1) + ' left out a scene: ' + e.message + '.'),
});
const outputListsUi = mountOutputLists({
  host: outputListsHost,
  getLists: () => state.outputLists,
  change(next) {
    state.outputLists = validateOutputLists(next);
    syncOutputLists();
    changed();
  },
  playlists: () => marks.playlists().map((name) => [name, marks.playlist(name).length]),
  scenesOf: (name) => marks.playlist(name),
  now: (n) => ({ name: outputLists.now(n), waiting: !outputCues.following(n) }),
  skip: (n) => outputLists.skip(n),
});
function syncOutputLists() {
  outputLists.set(state.outputLists);
  outputCues.use(everyCue(rootCues(), timelinesNow()));
  outputListsUi.render();
}
// The show carries a copy of each playlist it uses, kept up to date on the computer that has it.
marks.subscribe(() => {
  if (state.outputLists.length) {
    const fresh = state.outputLists.map((l) => (l.from === 'playlist' && marks.playlists().includes(l.name) ? { ...l, scenes: [...marks.playlist(l.name)] } : l));
    if (JSON.stringify(fresh) !== JSON.stringify(state.outputLists)) {
      state.outputLists = fresh;
      changed();
      return syncOutputLists();
    }
  }
  outputListsUi.render();
});
setInterval(() => location.hash === '#mapping' && outputListsUi.showNow(), 500);
projection = createProjection({
  container: mappingControls,
  getFrame: () => preview,
  ownFrame: (n) => outputCues.frame(n),
  isBlackout: () => state.blackout,
  onStatus: notify,
  windowFeatures: () => local?.windowFeatures() || 'popup,width=960,height=540',
  photoStore: snapshotStore,
  beat: mappingBeat,
  media: createSurfaceMedia({ onError: (e) => notify(e.message) }),
  isFrozen: () => !!local?.frozen,
  onChange: (conf) => {
    if (mappingHistory.track(mappingState(conf))) syncMappingUndo();
    outputSummary();
    changed();
  },
});
mappingHistory.reset(mappingState(projection.serialize()));
// The undo steps come back with the show after a restart (undo-store.js).
const undoStore = createUndoStore({
  store: snapshotStore,
  key: storageKey + '.undo',
  histories: { cues: cueHistory, mapping: mappingHistory, controls: controlHistory },
  saved: () => autosave.saved,
  storage: localStorage,
});
outputSummary();
import('./remote.js')
  .then(({ createRemote }) => {
    remote = createRemote({
      container: remoteControls,
      settings: state.network,
      onSettingsChange(settings) {
        state.network = { ...settings };
        changed();
      },
      getFrame: () => preview,
      ownFrame: (n) => outputCues.frame(n),
      getMapping: () => projection.sending(),
      isBlackout: () => state.blackout,
      getBeat: () => ({ beat: mappingBeat(), bpm: settings.get('tempo.bpm') }),
      onStatus: notify,
    });
  })
  .catch(() => {
    remoteControls.textContent = 'Network outputs are unavailable in this installation.';
  });
planUi = mountPlan($('mapping-page'), {
  get: () => state.plan,
  set(plan) {
    state.plan = plan;
    planUi?.render();
    changed();
  },
  download: (text, name, type) => download(new Blob([text], { type }), name),
  onStatus: notify,
  openRoom() {
    location.hash = '#venue';
    setTimeout(() => venueUi.fromPlan());
  },
});
venueUi = mountVenue($('venue-page'), {
  get: () => state.venue,
  set(venue) {
    state.venue = venue;
    changed();
  },
  getPlan: () => state.plan,
  program: preview,
  getProjection: () => projection.serialize(),
  setProjection(conf) {
    projection.restore(conf);
    mappingHistory.track(mappingState(projection.serialize()));
    outputSummary();
    changed();
    syncMappingUndo();
  },
  liveLight: (n) => lights?.now(n) || null,
  download,
  notify,
});
function download(blob, filename) {
  const link = document.createElement('a'),
    url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
// Recordings and stills follow Settings › Stills and recording › File name pattern.
// ── The second picture, and recording parts to files of their own ──
let second, secondUi, partRecorder, partsUi, tallOut,
  cleanWanted = false; // the program without text is being recorded
const secondWanted = () => !!second && !!settings.get('tall.on');
let cameraView = null; // plays the live camera for recording it
function recordCamera(on) {
  if (!on) {
    if (cameraView) cameraView.srcObject = null;
    cameraView = null;
    return;
  }
  cameraView = document.createElement('video');
  cameraView.muted = cameraView.playsInline = true;
  cameraView.srcObject = cameraStatus().stream;
  cameraView.play().catch(() => {});
}
function recordSources() {
  const layers = state.clipGrid.layers.map((layer, i) => ({
    id: 'layer:' + i,
    label: 'Clip layer ' + (i + 1) + (layer.name ? ' ' + layer.name : ''),
    image: () => clipPlayer.tap(i),
    use: (on) => clipPlayer.tap(i, on),
  }));
  const outs = projection?.outputs() || [];
  const outputs = outs.map(({ name, crop }, n) => {
    const own = document.createElement('canvas');
    return {
      id: 'output:' + n,
      label: 'Output ' + (n + 1) + (name && name !== 'Output ' + (n + 1) ? ' ' + name : ''),
      image() {
        const routed = outputCues.picture(n);
        if (routed) return routed;
        const [x, y, w, h] = crop || [0, 0, 1, 1],
          W = Math.max(2, Math.round((preview.width * w) / 2) * 2),
          H = Math.max(2, Math.round((preview.height * h) / 2) * 2);
        if (own.width !== W || own.height !== H) Object.assign(own, { width: W, height: H });
        own.getContext('2d', { alpha: false }).drawImage(preview, x * preview.width, y * preview.height, w * preview.width, h * preview.height, 0, 0, W, H);
        return own;
      },
    };
  });
  return [
    { id: 'program', label: 'Program', image: () => preview },
    { id: 'clean', label: 'Program without text and overlays', image: () => second.clean, use: (on) => (cleanWanted = on) },
    ...(settings.get('tall.on') ? [{ id: 'second', label: 'Second picture', image: () => second.canvas }] : []),
    ...layers,
    // One output that shows everything is the program once more.
    ...(outs.length > 1 ? outputs : []),
    ...(cameraStatus().stream ? [{ id: 'camera', label: 'Live camera', image: () => cameraView, use: recordCamera }] : []),
    { id: 'sound', label: 'Sound alone (WAV)' },
  ];
}
function captureName() {
  const pattern = settings.get('capture.filename');
  const d = new Date(),
    pad = (n) => String(n).padStart(2, '0');
  const stamp =
    d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  if (pattern === 'date') return stamp;
  if (pattern === 'show-date') return filename() + ' ' + stamp;
  return filename();
}
function filename() {
  return (
    $('show-name')
      .value.trim()
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .slice(0, 72) || 'Studio session'
  );
}
function create(scene, size, c, pixels = scaledSize(FORMATS[size], hud ? hud.scale : 1)) {
  const owner = {};
  buildingDeck = owner;
  try {
    const deck = makeDeck(scene, pixels, c,
      () => perf?.macros().map((macro) => macro.value), () => liveParams.forScene(scene));
    deck.glOwner = owner;
    try {
      deck.render(time, signal.sample(time));
      return deck;
    } catch (e) {
      deck.dispose();
      throw e;
    }
  } finally {
    buildingDeck = null;
  }
}
// ── Graphics self-heal ──────────────────────────────────────────────────
// A lost WebGL context (driver reset, GPU memory pressure) rebuilds the scene on
// air. Repeated losses lower the resolution a step; past that the studio holds
// the last picture and asks for a reload.
let buildingDeck = null,
  healTimer = 0;
const healer = createContextHealer();
const glContexts = trackGlContexts({
  power: gpuPower,
  onMissing: (type) => type === 'webgl2' && showGraphicsBar('missing'),
  owner: () => buildingDeck,
  onLost(canvas) {
    if (canvas.eidolariumOwner) canvas.eidolariumOwner.lost = true;
    if (!canvas.eidolariumOwner || canvas.eidolariumOwner !== mixer.active?.glOwner || healTimer) return;
    const step = healer.lost();
    if (step === 'give-up') {
      notify('Graphics keep resetting. Holding the last picture: save your work and reload the studio.');
      return;
    }
    healTimer = setTimeout(() => {
      healTimer = 0;
      const lower = step === 'lower' && LOWER_RESOLUTION[state.resolution];
      try {
        if (lower) {
          $('resolution').value = lower;
          $('resolution').onchange();
          notify('Graphics reset again. Lowered the output to ' + $('resolution').selectedOptions[0].text + ' to keep the show running.');
        } else {
          mixer.take(create(sceneById(state.scene), state.resolution, state.controls), 0);
          dirty = true;
          notify('Graphics reset. The scene was rebuilt.');
        }
      } catch (e) {
        notify('Graphics reset and the scene could not be rebuilt: ' + e.message);
      }
    }, 300);
  },
});
// ── Next-cue warm-up ────────────────────────────────────────────────────
// Building a deck creates a WebGL context and compiles shaders, which can stall
// the program (and every output) for a few hundred milliseconds. While a cue
// holds, the next cue's deck is built in idle time so that Go is instant.
let prepared = null,
  prepareTask = 0;
// Near the browser's limit a warm-up would take the graphics of something on air.
const glBusy = () => glContexts.live() > GL_CONTEXT_LIMIT - 5;
const deckKey = (scene, controls) =>
  scene.id + '|' + state.resolution + '|' + JSON.stringify(controls || DEFAULTS);
function dropPrepared() {
  prepared?.deck.dispose();
  prepared = null;
  $('next-up').hidden = true;
}
function takePrepared(scene, controls) {
  if (!prepared) return null;
  const match = prepared.key === deckKey(scene, controls) && !prepared.deck.glOwner.lost ? prepared.deck : null;
  if (match) prepared = null;
  else dropPrepared();
  $('next-up').hidden = true;
  return match;
}
// The cue that comes after the current one: its jump target, or the next in order.
function forwardNavigation() {
  return jumping()
    ? jumpNavigation(cueNavigation, followTarget(state.cues[cueIndex], state.cues.length))
    : nextNavigation(cueNavigation, state.cues.length, state.cueOrder, 1, Math.random, skipper(state.cues));
}
const jumping = () => followTarget(state.cues[cueIndex], state.cues.length) !== null && jumps.ready(state.cues[cueIndex], cueIndex);
function warmNextCue() {
  if (prepareTask || cueIndex < 0 || !state.playing || !settings.get('playback.prewarm') || glBusy()) return;
  const cue = state.cues[cueIndex];
  if (!cue || cueElapsed < 1.5 || (!cueHeld && cue.seconds - cueElapsed < 0.4)) return;
  const inner = nestedNow();
  if (inner?.left < cue.seconds - cueElapsed) return warmInnerCue(cue, inner);
  if (prepared?.from === cueNavigation) return;
  const proposal = forwardNavigation();
  const next = proposal && state.cues[proposal.current],
    nextCue = next && frontOf(next, timelinesNow()),
    scene = nextCue && sceneById(nextCue.scene);
  if (!scene) return;
  const key = deckKey(scene, nextCue.controls);
  const from = cueNavigation;
  const run = () => {
    prepareTask = 0;
    if (from !== cueNavigation || cueIndex < 0) return;
    dropPrepared();
    try {
      prepared = { key, deck: create(scene, state.resolution, nextCue.controls), from, navigation: proposal };
    } catch {
      return; // The take will report the error.
    }
    const frame = $('next-up-frame');
    frame.getContext('2d').drawImage(prepared.deck.canvas, 0, 0, frame.width, frame.height);
    $('next-up-name').textContent = 'Cue ' + (proposal.current + 1) + ' · ' + scene.name;
    $('next-up').hidden = false;
  };
  prepareTask = window.requestIdleCallback
    ? requestIdleCallback(run, { timeout: 1500 })
    : setTimeout(run, 50);
}
// The same for the next look inside a nested timeline.
function warmInnerCue(cue, inner) {
  if (inner.left < 0.4 || glBusy() || prepared?.from === inner.key) return;
  const next = locateNested(cue, cueElapsed + inner.left + 0.001, timelinesNow())?.cue,
    scene = next && !next.keepLook && sceneById(next.scene);
  if (!scene || prepared?.key === deckKey(scene, next.controls)) return;
  const run = () => {
    prepareTask = 0;
    if (nestedNow()?.key !== inner.key) return;
    dropPrepared();
    try {
      prepared = { key: deckKey(scene, next.controls), deck: create(scene, state.resolution, next.controls), from: inner.key, navigation: null };
    } catch {} // Taking it will report the error.
  };
  prepareTask = window.requestIdleCallback ? requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 50);
}
const recents = recentLooks();
let recentUi = null,
  creditsUi = null;
function selectScene(scene, controls = DEFAULTS, fade = state.fade, style, ready = null) {
  const deck = ready || takePrepared(scene, controls) || create(scene, state.resolution, controls);
  mixer.take(deck, state.playing ? fade : 0, style);
  if (scene.factory) factoryScenes.set(scene.id, scene);
  if (state.scene !== scene.id) recents.left(state.scene, state.controls);
  state.scene = scene.id;
  keepUsedFactoryScenes();
  state.controls = { ...controls };
  dirty = true;
  $('scene-family').textContent = scene.family;
  $('scene-name').textContent = scene.name;
  syncParameters();
  highlight();
  editor?.refresh();
  workshop?.refresh();
  perf?.sync();
  marksUi?.sync();
  recentUi?.sync();
  sceneParamsUi?.render();
  showSceneNote();
  midi?.sceneChanged?.({ id: scene.id, name: scene.name });
  changed();
}
function stopSequence() {
  dropPrepared();
  takes.cancel();
  clearFlow();
  showClock.disarm();
  cueIndex = -1;
  cueElapsed = 0;
  cueHeld = false;
  cueNavigation = startNavigation();
  syncSequence();
}
let takeFrom = 0; // How far into its cue the next take starts, so a nested timeline starts with the right look.
function takeCueAt(seconds, ...take) {
  takeFrom = seconds;
  try {
    takeCue(...take);
  } finally {
    takeFrom = 0;
  }
}
// Shows the picture as it is at this time of the running cue.
function locatePicture(seconds) {
  const cue = state.cues[cueIndex];
  const { cue: look, elapsed } = locateNested(cue, seconds, timelinesNow()) || { cue, elapsed: seconds };
  mixer.active.locate(time, elapsed + (look.from || 0));
}
function takeCue(index, fade = state.fade, navigation = startNavigation(index), fromClock = false) {
  if (!fromClock) showClock.disarm();
  const cue = state.cues[index],
    inner = locateNested(cue, takeFrom, timelinesNow()),
    look = inner?.cue || cue,
    scene = sceneById(look.scene);
  // Taken by hand, a grouped cue only does its own part; the running cue stays.
  if (isGrouped(state.cues, index)) return runCueSends(cue, index);
  takes.cancel();
  fade = cueFade(cue, fade, state.fade);
  const how = fromClock ? 'clock' : takeHow;
  takeHow = 'go';
  leaveFlow(index);
  try {
    // A trigger-only cue keeps the look on screen and only sends its messages.
    if (!cue.keepLook) selectScene(scene, look.controls, fade, cue);
    outputCues.take(withOutputs(cue, inner?.path), state.playing ? fade : null, cue);
  } catch (e) {
    // Outside a running sequence the caller reports it, as before.
    if (cueIndex < 0 || !state.playing) throw e;
    // In a running show the failed cue counts as taken and the next one follows.
    cueNavigation = navigation;
    cueIndex = index;
    cueElapsed = 0;
    cueFadeSeconds = 0;
    syncSequence();
    sceneFailed(scene, e);
    return;
  }
  cueNavigation = navigation;
  cueIndex = index;
  cueTakes++;
  cueElapsed = 0;
  if (look.from && !cue.keepLook) mixer.active.locate(time, (inner ? inner.elapsed : 0) + look.from);
  cueFadeSeconds = state.playing && !cue.keepLook ? fade : 0;
  syncSequence();
  announce('Cue ' + (index + 1) + (cue.label ? ', ' + cue.label : '') + ': ' + (scene?.name || '') + ' live.');
  if (!returning) {
    runCueSends(cue, index);
    for (const i of groupOf(state.cues, index))
      groupTimers.push(setTimeout(() => runCueSends(state.cues[i], i), (state.cues[i].preWait || 0) * 1000));
  }
  cueSounds.take(cue.sound);
  if (!returning) startMoves(cue);
  glideOverlays(cue, fade);
  soundMark = nestMark = 0;
  nestAt = inner?.key || '';
  if (inner) innerExtras(inner);
  if (cue.sound && settings.get('cues.soundVisuals')) hearCueSounds();
  markWatch.reset(inFlow(state.cues, index) ? cueStarts(state.cues).starts[index] : null);
  animClock.cue();
  if (cue.bpm) settings.set('tempo.bpm', cue.bpm);
  logPlay();
  // An interlude, an attract cue and the way back are not part of the plan.
  if (rehearsing && !returning) {
    rehearsal.take(index, cue.label || scene?.name || '', performance.now(), how, cue.advance === 'manual' ? null : cue.seconds, cueFadeSeconds, (i) => !inFlow(state.cues, i));
    renderRehearsal();
  }
}
function startMoves(cue) {
  const moves = cue.moves && state.moves.find((t) => t.id === cue.moves);
  if (moves) controlMoves.start(moves);
}
// The inner cues of a nested timeline, taken as the clock of the cue around them passes.
let nestAt = '', // which inner cue is on
  nestMark = 0; // the cue's time on the last frame, to tell a jump from playing on
const nestedNow = () => (cueIndex < 0 ? null : locateNested(state.cues[cueIndex], cueElapsed, timelinesNow()));
function innerExtras({ timeline, index, cue }) {
  if (!returning) {
    const where = timeline.name + ', cue ' + (index + 1) + ': ';
    const send = (c) => {
      if (!linked?.dark) for (const s of c.sends || []) sendCueMessage(s, index, where);
    };
    send(cue);
    for (const i of groupOf(timeline.cues, index)) {
      const c = timeline.cues[i];
      groupTimers.push(setTimeout(() => (send(c), c.sound && cueSounds.also(c.sound)), (c.preWait || 0) * 1000));
    }
    startMoves(cue);
  }
  if (cue.sound) cueSounds.also(cue.sound);
  glideOverlays(cue, cueFade(cue, state.fade, state.fade));
  if (cue.bpm) settings.set('tempo.bpm', cue.bpm);
}
function nestTick() {
  const hit = nestedNow();
  const jumped = Math.abs(cueElapsed - nestMark) > 0.5 && nestMark !== cueElapsed;
  nestMark = cueElapsed;
  if (!hit || takes.pending || (hit.key === nestAt && !jumped)) return;
  if (hit.key !== nestAt) {
    nestAt = hit.key;
    const { cue } = hit;
    const scene = sceneById(cue.scene);
    if (!state.cues[cueIndex].keepLook && !cue.keepLook) {
      try {
        selectScene(scene, cue.controls, jumped ? 0 : cueFade(cue, state.fade, state.fade), cue);
        if (cue.from) mixer.active.locate(time, hit.elapsed + cue.from);
      } catch (e) {
        notify((scene?.name || 'A look') + ' in ' + hit.timeline.name + ' could not be shown (' + e.message + '). The look before it stays.');
      }
    }
    const outer = state.cues[cueIndex];
    outputCues.take({ ...withOutputs(outer, hit.path), keepLook: outer.keepLook || cue.keepLook }, jumped ? 0 : cueFade(cue, state.fade, state.fade), cue);
    innerExtras(hit);
    updateCountdown();
  }
  if (jumped) locatePicture(cueElapsed);
}
// ── Show flow: the end of the list, songs, interludes and the attract cue ──
let returning = false, // Going back to an interrupted cue: its messages were already sent.
  flowHeld = false, // The timer is held because a song or the list is over, not by the operator.
  ended = '', // '', 'hold' or 'black' once the list is over.
  comeBack = null, // What an interlude or the attract cue interrupted.
  runStart = null,
  stageMessage = '',
  flowUi = null,
  groupTimers = [];
const jumps = createJumpCounter(),
  interlude = createInterval(),
  idleWatch = createIdleWatch(performance.now());
function clearFlow() {
  groupTimers.forEach(clearTimeout);
  groupTimers = [];
  jumps.reset();
  interlude.reset();
  flowHeld = false;
  ended = '';
  comeBack = null;
  runStart = null;
  markWatch.reset();
  markJumps.clear();
  cueSounds.stop();
  controlMoves.halt();
  playLog.end();
}
// A cue is about to be taken: whatever the last one was waiting for is over.
function leaveFlow(index) {
  groupTimers.forEach(clearTimeout);
  groupTimers = [];
  if (flowHeld) cueHeld = false;
  if (ended === 'black' && local?.fadedOut) local.toggleFadeBlack();
  if (cueIndex < 0 || ended) runStart = { index, at: performance.now() };
  flowHeld = markHeld = false;
  ended = '';
  comeBack = null;
}
function holdHere(message) {
  cueHeld = flowHeld = true;
  syncSequence();
  if (message) notify(message);
}
function finishShow(black) {
  if (black && !local.fadedOut) local.toggleFadeBlack();
  ended = black ? 'black' : 'hold';
  holdHere('The cue list is over. Go starts it again.');
}
const flowEnd = (manual) =>
  endOfCue(state.cues, cueIndex, { end: state.flow.end, order: state.cueOrder, visited: cueNavigation.visited, manual, jumping: jumping() });
// The running cue's time is up.
function cueDone() {
  const cue = state.cues[cueIndex];
  if (comeBack?.kind === 'interlude') return goBack();
  // An attract cue outside the running order plays on until somebody comes back.
  const step = comeBack?.kind === 'idle' && cue.skip ? { kind: 'repeat' } : flowEnd(false);
  if (step.kind === 'finish') return finishShow(step.black);
  if (step.kind === 'hold') return holdHere();
  const attract = comeBack?.kind === 'idle' ? comeBack : null;
  if (step.kind === 'cue') {
    takeHow = 'jump';
    takeCue(step.index);
  } else if (step.kind === 'next') stepCue(1, state.fade, { manual: false });
  else {
    cueElapsed = 0;
    locatePicture(0);
    if (!attract) runCueSends(cue, cueIndex);
  }
  // An attract list goes on from cue to cue and still remembers the way back.
  if (attract) comeBack = attract;
}
function interrupt(kind, index) {
  if (!state.cues[index] || isGrouped(state.cues, index)) return;
  const saved = {
    kind, cueIndex, elapsed: cueElapsed, held: cueHeld, flowHeld, ended, navigation: cueNavigation, runStart,
    scene: state.scene, controls: { ...state.controls },
  };
  const logging = rehearsing;
  rehearsing = false;
  try {
    takeCue(index, state.fade, { ...cueNavigation, current: index });
  } finally {
    rehearsing = logging;
  }
  comeBack = saved;
  updateCountdown();
}
function goBack() {
  const back = comeBack;
  comeBack = null;
  if (!back) return;
  if (back.cueIndex < 0) {
    const scene = sceneById(back.scene);
    if (scene) selectScene(scene, back.controls, state.fade);
    return stopSequence();
  }
  returning = true;
  try {
    takeHow = 'jump';
    takeCueAt(back.elapsed, back.cueIndex, state.fade, back.navigation);
  } finally {
    returning = false;
  }
  if (back.ended) return finishShow(back.ended === 'black');
  runStart = back.runStart;
  cueElapsed = back.elapsed;
  locatePicture(back.elapsed);
  cueHeld = back.held;
  flowHeld = back.flowHeld;
  syncSequence();
}
// ── Timeline markers and cue sounds ──
const markWatch = createMarkWatch();
const markJumps = new Map(); // how often each counted jump has been made
let markHeld = false, // The list waits for Go at a marker.
  soundMark = 0; // where the running cue was on the last frame
const cueSounds = createCueSounds({ load: soundBlob, notify });
function marksTick() {
  if (cueIndex < 0 || comeBack || ended || showClock.following || !state.playing || !inFlow(state.cues, cueIndex)) return markWatch.reset();
  if (cueHeld || takes.pending) return;
  const { marks } = lanesNow();
  if (!marks.length) return;
  for (const m of markWatch.pass(showSeconds(), marks)) {
    if (m.action === 'stop') {
      stopSequence();
      return notify('Marker "' + m.name + '" stopped the cue list.');
    }
    if (m.action === 'hold') {
      markHeld = true;
      holdHere('Waiting at "' + m.name + '". Go carries on.');
      return;
    }
    if (m.action !== 'jump') continue;
    const goal = findMark(marks, m.to);
    if (!goal || goal === m) continue;
    const id = m.cue + ':' + m.index;
    const made = markJumps.get(id) || 0;
    if (m.times && made >= m.times) {
      markJumps.delete(id);
      continue;
    }
    if (goal.cue !== cueIndex) {
      takeHow = 'jump';
      takeCueAt(state.cues[goal.cue].marks[goal.index].t, goal.cue, state.fade);
    }
    markJumps.set(id, made + 1);
    cueElapsed = state.cues[goal.cue].marks[goal.index].t;
    locatePicture(cueElapsed);
    dirty = true;
    markWatch.reset(goal.t + 0.001);
    updateCountdown();
    return;
  }
}
// Keeps the cue timer and its sound together. The sound leads, so a stutter in
// the picture never shows as a skip in the music; a locate or timecode moves it.
function soundTick(dt) {
  const cue = state.cues[cueIndex];
  const waiting = cueHeld && (!flowHeld || markHeld);
  cueSounds.pause(!state.playing || waiting);
  if (cue?.sound && !cue.sound.loop) {
    const at = cueSounds.elapsed;
    const jumped = Math.abs(cueElapsed - soundMark) > 0.5;
    if (jumped || (showClock.following && at !== null && Math.abs(at - cueElapsed) > 0.25)) cueSounds.locate(cueElapsed);
    else if (!showClock.following && !cueHeld && state.playing && at !== null && Math.abs(at - cueElapsed) > 0.05 && Math.abs(at - cueElapsed) < 5) cueElapsed = at;
  }
  cueSounds.tick();
  if (cueIndex >= 0 && state.playing && !cueHeld && !showClock.following) cueElapsed += dt;
  soundMark = cueElapsed;
}
async function hearCueSounds() {
  if (heardSounds?.active) return;
  try {
    heardSounds = cueSounds.stream();
    if (await signal.useShared(heardSounds)) {
      $('audio-status') && ($('audio-status').textContent = 'Listening to the cue sounds.');
    }
  } catch (e) {
    notify('Cue sounds: ' + e.message);
  }
}
let heardSounds = null;
function flowTick(dt, stamp) {
  marksTick();
  if (openTimeline) return noteActivity(stamp); // Their cues are places in the show's own list.
  const running = cueIndex >= 0 && state.playing && !cueHeld && !showClock.following;
  if (running && !comeBack && !takes.pending && cueIndex !== state.flow.interlude.cue && interlude.tick(dt, state.flow.interlude.minutes))
    interrupt('interlude', state.flow.interlude.cue);
  const attract = comeBack?.kind === 'idle';
  const heard = !['off', 'pulse', 'test'].includes(signal.mode) && (lastAudio?.level || 0) > 0.08;
  // A list that runs on its own, a deliberate blackout or a pause is not an idle studio.
  const busy =
    !attract &&
    ((running && state.cues[cueIndex].advance !== 'manual') || state.blackout || !state.playing || (local.fadedOut && !ended) || showClock.following);
  if (heard || busy || benchmarking) return noteActivity(stamp);
  if (idleWatch.tick(stamp, state.flow.idle.minutes)) interrupt('idle', state.flow.idle.cue);
}
function noteActivity(stamp = performance.now()) {
  if (!idleWatch.active(stamp) || comeBack?.kind !== 'idle') return;
  try {
    goBack();
  } catch (e) {
    notify(e.message);
  }
}
for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, () => noteActivity(), { capture: true, passive: true });
function takeSong(k) {
  const song = songsOf(state.cues)[k];
  if (!song) return false;
  if (!state.playing) togglePlay();
  takeCue(song.start);
  return true;
}
function stepSong(direction) {
  const songs = songsOf(state.cues);
  if (!songs.length) return notify('No cue starts a song yet. Name one under the gear button of a cue.');
  const at = songAt(songs, cueIndex);
  takeSong(at < 0 ? (direction > 0 ? 0 : songs.length - 1) : Math.min(songs.length - 1, Math.max(0, at + direction)));
}
const cueTitle = (i) => state.cues[i]?.label || sceneById(state.cues[i]?.scene)?.name || 'Cue ' + (i + 1);
// The cue that Go would bring, or null at the end of the show or when a shuffle has not picked yet.
function nextUp() {
  if (cueIndex >= 0 && comeBack) return comeBack.cueIndex;
  if (state.cueOrder === 'shuffle' && !jumping()) return prepared?.navigation?.current ?? null;
  if (cueIndex >= 0 && !ended && flowEnd(true).kind === 'finish') return null;
  return forwardNavigation()?.current ?? null;
}
// Seconds into the song the running cue belongs to, or into the whole list when
// no cue names a song. Null when nothing runs.
function songClock() {
  if (cueIndex < 0 || comeBack || ended) return null;
  const { starts } = cueStarts(state.cues);
  const song = songsOf(state.cues).find((s) => cueIndex >= s.start && cueIndex <= s.end);
  return starts[cueIndex] - (song ? starts[song.start] : 0) + cueElapsed;
}
// What the stage display shows. Whole seconds, so it is sent once a second.
function stageState() {
  const { starts } = cueStarts(state.cues);
  const cue = state.cues[cueIndex];
  const songs = songsOf(state.cues);
  return {
    index: cueIndex,
    next: nextUp(),
    song: songs[songAt(songs, cueIndex)]?.name || '',
    left: cue ? Math.max(0, Math.ceil(cue.seconds - cueElapsed)) : 0,
    held: cueHeld,
    waits: cue?.advance === 'manual' || !!ended,
    late:
      cue && runStart && !comeBack && !ended && state.cueOrder === 'ordered'
        ? runDelay(state.cues, runStart.index, cueIndex, cueElapsed, (performance.now() - runStart.at) / 1000)
        : null,
    message: stageMessage,
    prompter: prompter.state(),
    timers: stageTimers.state(),
    lyric: textUi?.lyric.now || '',
    nextLyric: textUi?.lyric.next || '',
    rundown: state.cues.map((c, i) => ({
      name: cueTitle(i), song: c.song, notes: c.notes, starts: starts[i], seconds: cueSpan(state.cues, i), waits: c.advance === 'manual' || undefined,
    })),
  };
}
// ── Unattended shows: the schedule, its projectors and the play log ──
let scheduleUi = null;
// Switches of this computer. They are kept out of the settings, so a rig file or
// a settings profile cannot start a schedule somewhere else.
const localSwitch = (key) => ({
  get: () => localStorage.getItem(key) === 'on',
  set(on) {
    try {
      if (on) localStorage.setItem(key, 'on');
      else localStorage.removeItem(key);
    } catch (e) {
      notify('This browser cannot store that choice.');
    }
  },
});
const scheduleArmed = localSwitch('eidolarium.schedule-armed.v1'),
  playLogging = localSwitch('eidolarium.play-logging.v1');
const playLog = createPlayLog({ onError: (e) => notify('Play log: ' + (e?.message || 'the browser could not store it')) });
const projectorRun = createProjectorRun({
  projectors: savedProjectors,
  async ask(projector, command) {
    try {
      return await askProjector(bridge, projector, command);
    } catch (e) {
      return { ok: false, message: 'the launcher did not answer' };
    }
  },
  log: (message) => notify('Projector: ' + message),
});
// Asks the launcher, which waits a minute and only listens when it was started for this.
async function shutDown() {
  const post = async (cancel) => (await bridge.post('/api/power', JSON.stringify({ cancel }), 'application/json', { 'X-Eidolarium-Studio': bridge.token })).json();
  let answer;
  try {
    answer = await post(false);
  } catch {
    answer = { ok: false, error: 'The launcher did not answer.' };
  }
  if (!answer.ok) return notify('Schedule: this computer stays on. ' + answer.error);
  const dialog = document.createElement('dialog'),
    text = document.createElement('p'),
    keep = document.createElement('button');
  dialog.id = 'shutdown-dialog';
  dialog.className = 'laser-dialog';
  text.textContent = 'The schedule shuts this computer down in ' + answer.seconds + ' seconds.';
  keep.type = 'button';
  keep.className = 'primary';
  keep.textContent = 'Keep it on';
  keep.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    post(true).then(() => notify('This computer stays on.'), () => notify('The launcher did not answer, so this computer may still shut down.'));
  };
  dialog.append(text, keep);
  document.body.append(dialog);
  dialog.showModal();
}
function runScheduled({ action, target, name, late }) {
  const title = name || target;
  if (action === 'warm') {
    notify('Schedule: projectors are warming up for ' + (title || 'the show') + '.');
    return projectorRun.warm();
  }
  if (action === 'shutdown') shutDown();
  if (action === 'stop' || action === 'shutdown') {
    // Already dark? Then only the projectors are left to do.
    if (!local.fadedOut) local.toggleFadeBlack();
    setTimeout(() => {
      if (local.fadedOut) stopSequence();
    }, settings.get('playback.fadeBlackSeconds') * 1000 + 200);
    notify('Schedule: the show is closed.');
    return state.schedule.warmup ? projectorRun.close() : undefined;
  }
  closeTimeline();
  if (!state.cues.length) return notify('Schedule: the cue list is empty, so nothing was started.');
  const songs = songsOf(state.cues);
  const hit = findTarget(target, state.cues, songs, cueTitle);
  if (action === 'cue' && hit.missing) return notify('Schedule: there is no song or cue called "' + target + '".');
  try {
    if (!state.playing) togglePlay();
    if (state.blackout) blackout();
    if (local.fadedOut) local.toggleFadeBlack();
    if (hit.whole) {
      stopSequence();
      stepCue(1, state.fade, { immediate: true });
    } else takeCue(hit.index);
    if (action === 'start' && state.schedule.warmup) projectorRun.open();
    notify('Schedule: ' + (late ? 'opened late with ' : 'started ') + (hit.whole ? 'the cue list' : cueTitle(hit.index)) + '.');
  } catch (e) {
    notify('Schedule: ' + e.message);
  }
}
function logPlay() {
  if (!playLogging.get()) return;
  const cue = state.cues[cueIndex];
  if (!cue) return playLog.end();
  const songs = songsOf(state.cues);
  playLog.start({
    start: Date.now(), show: $('show-name').value.trim(), song: songs[songAt(songs, cueIndex)]?.name || '', cue: cueIndex + 1,
    name: cue.label || '', scene: sceneById(cue.keepLook ? state.scene : cue.scene)?.name || '', outputs: projection.getSummary().open,
    note: state.blackout ? 'in blackout' : comeBack?.kind === 'idle' ? 'attract' : '',
  });
}
// ── Timecode output ──
const showSeconds = () => (cueIndex < 0 ? 0 : cueStarts(state.cues).starts[cueIndex] + Math.min(cueElapsed, state.cues[cueIndex]?.seconds || 0));
const midiClockOut = createMidiClockOut({
  options: () => ({ on: settings.get('tempo.clockOut'), port: settings.get('tempo.clockPort'), transport: settings.get('tempo.clockTransport'), shift: settings.get('tempo.clockShift') }),
  // The beat as it is heard: the picture's own head start is left out.
  beat: (at) => ({ ...local.beatInfo(at - (settings.get('tempo.lead') || 0)), beatsPerBar: settings.get('tempo.beatsPerBar') || 4 }),
  playing: () => state.playing,
  midiOutputs: async () => [...(await midiAccess()).outputs.values()],
  notify,
});
settings.subscribe((keys) => keys.some((k) => k === 'tempo.clockOut' || k === 'tempo.clockPort') && midiClockOut.apply());
const timecodeOut = createTimecodeOut({
  options: () => ({
    midi: settings.get('timecode.outMidi'), midiPort: settings.get('timecode.midiPort'), ltc: settings.get('timecode.outLtc'), device: settings.get('timecode.device'),
    artnet: settings.get('timecode.outArtnet'), rate: settings.get('timecode.outRate'), offset: settings.get('timecode.outOffset'), level: settings.get('timecode.outLevel'),
  }),
  position() {
    if (settings.get('timecode.outSource') === 'clock') {
      const d = new Date();
      return { running: true, seconds: d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000 };
    }
    // An interlude or attract cue is outside the plan, so the code waits for the way back.
    return { running: cueIndex >= 0 && state.playing && !cueHeld && !comeBack && !ended && !state.cues[cueIndex].skip && showSeconds() < cueEnd(), seconds: showSeconds() };
  },
  origin: () => (settings.get('timecode.outSource') === 'clock' ? '00:00:00:00' : state.clockOrigin),
  midiOutputs: async () => [...(await midiAccess()).outputs.values()],
  sendArtnet: (body) => bridge?.sendTimecode(body),
  notify,
  onState(message, clock) {
    const text = message || (clock ? 'Sending ' + clockLabel(clock) : '');
    if ($('timecode-state') && $('timecode-state').textContent !== text) $('timecode-state').textContent = text;
  },
});
// A cue that waits for Go stops the code at the end of its hold, like a held cue.
const cueEnd = () => cueStarts(state.cues).starts[cueIndex] + (state.cues[cueIndex]?.seconds || 0);
function mountSoundPanel() {
  const box = node('details');
  box.id = 'cue-sounds';
  box.className = 'flow-section';
  const row = node('div', 'cue-settings');
  const device = node('select');
  device.id = 'cue-sound-device';
  const label = node('label', null, 'Play through ');
  label.append(device);
  const hear = node('button', 'secondary', 'Let the visuals listen');
  hear.type = 'button';
  hear.title = 'Makes the cue sounds the audio input';
  hear.onclick = hearCueSounds;
  row.append(label, hear);
  box.append(node('summary', null, 'Cue sounds'), node('p', 'cue-note', 'Choose a sound file for a cue under its gear button. A sound follows its cue: it pauses, holds and jumps with it.'), row);
  box.append(speakerRow(speaker));
  $('show-flow-host').append(box);
  const fill = async () => {
    const list = await audioOutputs().catch(() => []);
    const chosen = settings.get('cues.soundDevice');
    device.replaceChildren(new Option('Default audio output', ''), ...list.filter((d) => d.id && d.id !== 'default').map((d) => new Option(d.label, d.id)));
    if (chosen && ![...device.options].some((o) => o.value === chosen)) device.append(new Option('Not connected now', chosen));
    device.value = chosen;
  };
  device.onchange = () => settings.set('cues.soundDevice', device.value);
  const apply = () => cueSounds.configure({ device: settings.get('cues.soundDevice'), level: settings.get('cues.soundLevel') });
  box.ontoggle = fill;
  settings.subscribe((keys) => keys.some((k) => k.startsWith('cues.sound')) && (apply(), fill()));
  apply();
  fill();
}
function mountTimecodeOut() {
  const host = $('timecode-out');
  const choose = (id, key, first) => {
    const pick = node('select');
    pick.id = id;
    pick.append(new Option(first, ''));
    pick.onchange = () => settings.set(key, pick.value);
    return pick;
  };
  const toggle = (id, key, text) => {
    const box = node('input');
    box.type = 'checkbox';
    box.id = id;
    box.onchange = () => settings.set(key, box.checked);
    const label = node('label');
    label.append(box, ' ' + text);
    return [label, box];
  };
  const [midiLabel, midiOn] = toggle('timecode-midi', 'timecode.outMidi', 'Send MIDI timecode to'),
    [ltcLabel, ltcOn] = toggle('timecode-ltc', 'timecode.outLtc', 'Send LTC audio to'),
    [artnetLabel, artnetOn] = toggle('timecode-artnet', 'timecode.outArtnet', 'Send Art-Net timecode');
  const port = choose('timecode-midi-port', 'timecode.midiPort', 'Every MIDI output'),
    device = choose('timecode-device', 'timecode.device', 'Default audio output');
  port.setAttribute('aria-label', 'MIDI output for timecode');
  device.setAttribute('aria-label', 'Audio output for LTC');
  const status = node('span');
  status.id = 'timecode-state';
  host.append(midiLabel, port, ltcLabel, device, artnetLabel, status);
  const fill = (pick, key, list) => {
    const chosen = settings.get(key);
    pick.replaceChildren(pick.options[0], ...list.map(([id, name]) => new Option(name, id)));
    if (chosen && !list.some(([id]) => id === chosen)) pick.append(new Option('Not connected now', chosen));
    pick.value = chosen;
  };
  async function ports() {
    if (settings.get('timecode.outMidi')) fill(port, 'timecode.midiPort', await midiAccess().then((a) => [...a.outputs.values()].map((x) => [x.id, x.name || 'MIDI output']), () => []));
    const devices = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) || [];
    fill(device, 'timecode.device', devices.filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default').map((d, i) => [d.deviceId, d.label || 'Output ' + (i + 1)]));
  }
  const sync = () => {
    midiOn.checked = settings.get('timecode.outMidi');
    ltcOn.checked = settings.get('timecode.outLtc');
    artnetOn.checked = settings.get('timecode.outArtnet');
    ports();
    timecodeOut.apply();
  };
  settings.subscribe((keys) => keys.some((k) => k.startsWith('timecode.')) && sync());
  // A browser starts sound only once somebody has clicked in the page.
  window.addEventListener('pointerdown', () => settings.get('timecode.outLtc') && timecodeOut.apply(), { once: true });
  sync();
}
// Run-through check: a cue on a deck of its own, away from the program.
function drawn(deck, probe) {
  // Reading a pixel back waits until the graphics chip has really finished.
  probe.drawImage(deck.canvas, 0, 0, 8, 8);
  probe.getImageData(0, 0, 1, 1);
}
const cueClips = (cue) => {
  const scenes = new Set(looksIn(cue, timelinesNow()).map((c) => c.scene));
  const assets = state.assets.filter((a) => scenes.has(a.id));
  return assets.length ? clipReferences({ assets: assets.map(packAsset) }) : [];
};
function beginRunCheck() {
  if (cueIndex >= 0 && state.playing && !cueHeld) throw new Error('Stop the cue list before checking it.');
  const probe = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d', { willReadFrequently: true });
  const measureLook = async (cue) => {
    const scene = sceneById(cue.scene);
    if (!scene) throw new Error('its scene is no longer in this show');
    const start = performance.now();
    for (const clip of cueClips(cue)) {
      const record = await getClipRecord(clip.hash);
      if (!record) continue;
      const player = openClip(record.blob);
      try {
        await player.ready;
      } finally {
        player.dispose();
      }
    }
    const deck = create(scene, state.resolution, cue.controls);
    try {
      drawn(deck, probe);
      const readyMs = performance.now() - start;
      const times = [];
      for (let i = 0; i < 30; i++) {
        await new Promise((done) => setTimeout(done, 0));
        const t = performance.now();
        deck.render(time + i / 60, signal.sample(time));
        drawn(deck, probe);
        times.push(performance.now() - t);
      }
      return { readyMs, times };
    } finally {
      deck.dispose();
    }
  };
  return {
    fps: Number(settings.get('playback.fpsCap')) || 60,
    // A cue with a nested timeline is as good as its worst look.
    async measure(cue) {
      const looks = new Map(looksIn(cue, timelinesNow()).map((c) => [deckKey({ id: c.scene }, c.controls), c]));
      const all = [];
      for (const look of looks.values()) all.push(await measureLook(look));
      return { readyMs: Math.max(0, ...all.map((r) => r.readyMs)), times: all.flatMap((r) => r.times) };
    },
    async missing(cue) {
      const names = [];
      for (const clip of cueClips(cue)) if (!(await getClipRecord(clip.hash))) names.push(clip.name);
      return names;
    },
  };
}
// ── Editing nested timelines ──
let nestedUi = null;
function editTimelines(change) {
  if (showLocked) return notify('The show is locked. Unlock it to change the cue list.');
  try {
    const message = change();
    if (message === false) return;
    keepUsedFactoryScenes();
    renderCues();
    changed();
    if (message) notify(message);
  } catch (e) {
    notify(e.message);
  }
}
function openNested(id) {
  if (!timelinesNow().some((t) => t.id === id)) return;
  closeTimeline();
  stopSequence();
  openTimeline = { id, root: state.cues, length: lengthOf(state.timelines.find((t) => t.id === id)) };
  state.cues = state.timelines.find((t) => t.id === id).cues;
  renderCues();
  $('timeline-bar').querySelector('button')?.focus();
}
function closeTimeline() {
  if (!openTimeline) return;
  const { id, length } = openTimeline;
  stopSequence();
  const timelines = timelinesNow();
  Object.assign(state, { cues: openTimeline.root, timelines });
  openTimeline = null;
  const now = lengthOf(timelines.find((t) => t.id === id));
  for (const c of everyCue(state.cues, timelines)) {
    if (!c.nested) continue;
    // A cue that played it once through still does, and the list shows its first look.
    if (c.nested.id === id && c.seconds === length && now) c.seconds = Math.min(MAX_SECONDS, now);
    const front = frontOf(c, timelines);
    if (front !== c) Object.assign(c, { scene: front.scene, controls: { ...front.controls } });
  }
  keepUsedFactoryScenes();
  renderCues();
  changed();
}
const timelineCue = (t) => {
  const front = t.cues.find((c, i) => inFlow(t.cues, i));
  if (!front) throw new Error('Put a cue on this timeline first.');
  return { scene: front.scene, controls: { ...front.controls }, seconds: Math.min(MAX_SECONDS, lengthOf(t)), label: t.name, nested: { id: t.id } };
};
// What the cue panel offers: which timelines this cue can play, and what follows from a choice.
const nestedChoice = {
  list: () => timelinesNow().filter((t) => canNest(timelinesNow(), t.id, openTimeline?.id ?? null)),
  choose(cue, id) {
    const t = timelinesNow().find((x) => x.id === id);
    if (t) {
      const { label, ...rest } = timelineCue(t);
      Object.assign(cue, rest);
      cue.label ||= label;
    } else delete cue.nested;
    renderCues();
    changed();
  },
  open: openNested,
  unpack: (index) =>
    editTimelines(() => {
      stopSequence();
      const { cues, move } = unpackCue(state.cues, index, timelinesNow());
      state.cues = cues;
      if (!openTimeline) for (const key of ['idle', 'interlude']) if (state.flow[key].minutes) state.flow[key] = { ...state.flow[key], cue: move(state.flow[key].cue) };
      return 'The cues are back in the list. The timeline is still there for other cues.';
    }),
  about(cue) {
    const t = cue.nested && timelinesNow().find((x) => x.id === cue.nested.id);
    return t ? { name: t.name, text: t.name + ' · ' + t.cues.length + (t.cues.length === 1 ? ' cue' : ' cues') + ' · ' + shortClock(lengthOf(t)), length: lengthOf(t) } : null;
  },
};
function mountNestedTimelines() {
  nestedUi = mountNested($('show-flow-host'), $('timeline-bar'), {
    cues: () => state.cues,
    root: rootCues,
    timelines: timelinesNow,
    open: () => openTimeline?.id ?? null,
    locked: () => showLocked,
    openTimeline: openNested,
    close: closeTimeline,
    nest: (from, to, name) =>
      editTimelines(() => {
        if (state.timelines.length >= MAX_TIMELINES) throw new Error('A show holds up to ' + MAX_TIMELINES + ' nested timelines.');
        const { cues, timeline: made, order } = nestCues(state.cues, from, to, { name, id: newTimelineId() });
        const timelines = [...timelinesNow(), made];
        const parent = openTimeline?.id;
        if (tangled(parent ? rootCues() : cues, timelines.map((t) => (t.id === parent ? { ...t, cues } : t)))) throw new Error('Timelines can only be nested four deep.');
        stopSequence();
        state.timelines = timelines;
        state.cues = cues;
        followMoves(state.cues, openTimeline ? null : state.flow, order);
        return 'Cue ' + (from + 1) + ' now plays the timeline "' + made.name + '".';
      }),
    async montage(files, name) {
      const rev = showRevision;
      const cues = [];
      let short = 0;
      try {
        if (state.timelines.length >= MAX_TIMELINES) throw new Error('A show holds up to ' + MAX_TIMELINES + ' nested timelines.');
        if (state.cues.length >= 256) throw new Error('The cue list holds up to 256 entries.');
        for (const [i, file] of files.entries()) {
          notify('Adding video ' + (i + 1) + ' of ' + files.length + ': ' + file.name);
          const clip = await storeClip(file);
          if (rev !== showRevision) return;
          // The same video again shares its scene.
          const model = await clipModel(clip);
          const source = JSON.stringify(model);
          let scene = state.assets.find((a) => a.source === source);
          if (!scene) {
            scene = await imported({ id: 'user-' + studioId(), kind: 'artwork', name: clip.name.replace(/\.[^.]+$/, '').slice(0, 96) || 'Video', source });
            if (rev !== showRevision) return;
            commitAsset(scene, { live: false });
          }
          if (clip.duration > model.duration) short++;
          cues.push(clipCue(scene.id, clip, DEFAULTS));
        }
      } catch (e) {
        notify(e.message);
        if (!cues.length) return;
      }
      editTimelines(() => {
        const t = { id: newTimelineId(), name: name || 'Montage', cues };
        const cue = timelineCue(t);
        if (tangled(openTimeline ? rootCues() : [...state.cues, cue], [...timelinesNow(), t].map((x) => (x.id === openTimeline?.id ? { ...x, cues: [...x.cues, cue] } : x)))) throw new Error('Timelines can only be nested four deep.');
        state.timelines = [...timelinesNow(), t];
        state.cues.push(cue);
        return 'Cue ' + state.cues.length + ' plays the montage of ' + cues.length + (cues.length === 1 ? ' video.' : ' videos.') + ' Open its timeline to cut it.' + (short ? ' A piece shows at most the first ten minutes of a video.' : '');
      });
    },
    rename: (id, name) =>
      editTimelines(() => {
        const t = state.timelines.find((x) => x.id === id);
        for (const c of everyCue(rootCues(), timelinesNow())) if (c.nested?.id === id && c.label === t.name) c.label = name;
        t.name = name;
      }),
    add: (id) =>
      editTimelines(() => {
        if (state.cues.length >= 256) throw new Error('The cue list holds up to 256 entries.');
        if (!canNest(timelinesNow(), id, openTimeline?.id ?? null)) throw new Error('This timeline cannot play inside itself, or more than four deep.');
        state.cues.push(timelineCue(timelinesNow().find((t) => t.id === id)));
        return 'Added as cue ' + state.cues.length + '.';
      }),
    copy: (id) =>
      editTimelines(() => {
        if (state.timelines.length >= MAX_TIMELINES) throw new Error('A show holds up to ' + MAX_TIMELINES + ' nested timelines.');
        const t = timelinesNow().find((x) => x.id === id);
        state.timelines = [...state.timelines, { id: newTimelineId(), name: (t.name + ' copy').slice(0, 72), cues: structuredClone(t.cues) }];
      }),
    remove: (id) =>
      editTimelines(() => {
        state.timelines = state.timelines.filter((t) => t.id !== id);
        return 'Deleted the timeline. Undo brings it back.';
      }),
  });
  nestedUi.render();
}
// ── The teleprompter on the stage display (prompter.js) ──
const prompter = createPrompter({ onChange: () => prompterUi?.tick() });
let prompterUi = null,
  prompterTime = 0;
speech.hear(() => prompter.hear(speech.read() || ''));
function syncPrompter() {
  prompter.set(state.prompter);
  prompterUi?.render();
}
function runPrompter() {
  prompter.tick();
  runCaptions();
  speech.want('prompter', prompter.on && state.prompter.mode === 'listen' ? state.prompter.lang : null);
  const now = performance.now();
  if (now - prompterTime < 500) return;
  prompterTime = now;
  prompterUi?.tick();
  captionsUi?.tick();
}
// A clock of its own: the speaker goes on when the studio's window is hidden.
setInterval(runPrompter, 100);
// ── Stage timers (stage-timers.js) ──
const TIMERS_KEY = 'eidolarium.stage-timers.v1'; // when each was started: it outlives a reload
let timersUi = null;
const stageTimers = createStageTimers({
  timers: () => state.timers,
  save(runs) {
    try {
      localStorage.setItem(TIMERS_KEY, JSON.stringify(runs));
    } catch {}
  },
  setLength(id, seconds) {
    state.timers = state.timers.map((t) => (t.id === id ? { ...t, seconds, mode: 'down' } : t));
    changed();
    timersUi?.render();
  },
  onChange: () => timersUi?.tick(),
  runs: readRuns(),
});
function readRuns() {
  try {
    const raw = JSON.parse(localStorage.getItem(TIMERS_KEY) || '{}');
    return cleanRuns(raw, Object.keys(raw).slice(0, 8).map((id) => ({ id })));
  } catch {
    return {};
  }
}
setInterval(() => {
  stageTimers.tick();
  timersUi?.tick();
}, 200);
// ── Captions (captions.js) ──
const translator = createBrowserTranslator();
// The studio in another language.
let languageNote = () => {};
const studioLanguage = createInterfaceLanguage({ translator: createBrowserTranslator(), onState: () => languageNote() });
function speakLanguage() {
  const own = settings.get('ui.language'),
    site = keptSiteLanguage(),
    code = chooseLanguage(own, site);
  studioLanguage
    .set(code, settings.get('ui.languageRest') || !isBuiltIn(code))
    // Nobody chose anything: dates stay as the browser writes them.
    .then(() => !isLanguage(own) && !site && setLocale(undefined))
    .catch((e) => notify('The language could not be changed: ' + e.message));
}
settings.subscribe((keys) => keys.some((k) => k.startsWith('ui.language')) && speakLanguage());
const startLanguage = keptSiteLanguage();
if (isLanguage(settings.get('ui.language')) || startLanguage) speakLanguage();
const siteLanguage = askSiteLanguage().then((site) => {
  if (site !== startLanguage && !isLanguage(settings.get('ui.language'))) speakLanguage();
});
function mountLanguagePanel(host) {
  const panel = addSettingsPanel(host, {
    id: 'language-words',
    title: 'Words in your language',
    description: 'Correct a translation, or add a whole language, in a file that you can also give to others.',
    before: 'fixtures',
  });
  const note = Object.assign(document.createElement('p'), { className: 'muted', id: 'language-note' });
  note.setAttribute('role', 'status');
  const button = (text, run) => Object.assign(document.createElement('button'), { type: 'button', className: 'secondary', textContent: text, onclick: run });
  const file = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json', hidden: true, id: 'language-file' });
  const get = button('Get the language', () => studioLanguage.fetch()),
    save = button('Save the words…', () => download(new Blob([studioLanguage.file()], { type: 'application/json' }), 'eidolarium-' + studioLanguage.code + '.json')),
    open = button('Open words…', () => file.click());
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      const { language, count } = studioLanguage.add(await f.text());
      if (settings.get('ui.language') === language) speakLanguage();
      else settings.set('ui.language', language);
      notify(count + ' words are in use now.');
    } catch (e) {
      notify(e.message);
    }
  };
  const row = Object.assign(document.createElement('div'), { className: 'seq-tools' });
  row.append(get, save, open);
  panel.content.append(note, row, file);
  languageNote = () => {
    const s = studioLanguage.state,
      english = studioLanguage.code === ENGLISH;
    get.hidden = !s.error;
    save.hidden = english;
    note.textContent = english ? 'Choose a language under Interface.' : s.error || (s.waiting ? 'The browser is still translating: ' + s.waiting + ' to go.' : s.unknown ? s.unknown + ' texts of this page are not in the word list. Save the words, fill them in and open the file again.' : 'Every text of this page has its words.');
  };
  languageNote();
}
let karaoke = null,
  captionsUi = null,
  captionError = '',
  captionsDue = false,
  captionsTold = '',
  asked = 0; // questions the language model has not answered
const spokenLanguage = () => state.captions.lang || settings.get('speech.lang') || navigator.language || 'en';
const captions = createCaptions({
  async translate(text, lang, index) {
    const c = state.captions,
      mine = c.from === 'speech' ? '' : ownLine(c.own, lang, index);
    if (mine || c.by === 'own') return mine;
    if (c.by === 'browser') return translator.translate(text, spokenLanguage(), lang);
    if (!modelReady()) throw new Error((captionError = 'Enter a language model in Settings, AI assistants.'));
    if (asked > 6) return ''; // a slow model must not fall further and further behind
    asked++;
    try {
      const r = await askModel(translationRequest(text, spokenLanguage(), lang));
      captionError = r.ok ? '' : r.error;
      return r.ok ? cleanTranslation(r.text) : '';
    } finally {
      asked--;
    }
  },
  onChange() {
    dirty = captionsDue = true;
  },
});
speech.hear((news) => state.captions.on && state.captions.from === 'speech' && captions.hear(news));
function syncCaptions() {
  captions.speak(state.captions.to);
  captionsUi?.render();
}
function turnCaptions(on) {
  state.captions = { ...state.captions, on };
  if (!on) captions.clear();
  syncCaptions();
}
function runCaptions() {
  const c = state.captions;
  speech.want('captions', c.on && c.from === 'speech' ? c.lang : null);
  if (c.on && c.from === 'lyrics') captions.show(textUi?.lyric.now || '', textUi?.place ?? null);
  else if (c.on && c.from === 'script') {
    const lines = prompter.script.lines.filter((l) => l.parts.some((x) => x.word !== undefined)),
      k = prompter.on ? lines.findLastIndex((l) => l.at < prompter.at) : -1;
    if (k >= 0) captions.show(lines[k].parts.filter((x) => !x.note).map((x) => x.text).join('').trim(), k);
  }
  if (!settings.get('guests.captions') || !bridge?.available || (!captionsDue && captionsTold === String(c.on) + c.to)) return;
  captionsDue = false;
  captionsTold = String(c.on) + c.to;
  bridge.post('/api/guests', JSON.stringify({ do: 'captions', on: c.on, languages: c.to, lines: captions.lines.slice(-6).map(({ id, text }) => ({ id, text })) })).catch(() => (captionsTold = ''));
}
function mountCaptionPanel() {
  captionsUi = mountCaptions({
    host: $('captions-host'),
    get: () => state.captions,
    change(next) {
      const on = state.captions.on;
      if (next.from !== state.captions.from) captions.clear();
      state.captions = { ...next, on };
      captions.speak(next.to);
      changed();
    },
    turn: turnCaptions,
    captions,
    problem: speech.problem,
    language: spokenLanguage,
    status(from, to, c) {
      if (c.by === 'own') return { state: 'own', error: '' };
      return c.by === 'browser' ? translator.status(from, to) : { state: 'ready', error: captionError || (modelReady() ? '' : 'Enter a language model in Settings, AI assistants.') };
    },
    fetchLanguages: () => translator.get(spokenLanguage(), state.captions.to).then(() => captionsUi.render()),
    openSettings: () => openSetting({ key: 'speech.lang', label: 'Language spoken' }),
  });
}
// Song wishes from phones that name a song of the songbook go into the queue at once.
const wishesSeen = new Set();
function takeWishes(items = []) {
  for (const it of items) {
    if (it.kind !== 'song' || it.ok || wishesSeen.has(it.id)) continue;
    wishesSeen.add(it.id);
    if (karaoke?.wish(it)) bridge.post('/api/guests', JSON.stringify({ do: 'remove', id: it.id })).catch(() => {});
  }
}
// ── Sounds: music as code, pictures you can hear, sound shaders (sounds-ui.js) ──
let soundsUi = null;
function mountSoundsPanel() {
  soundsUi = mountSounds({
    host: $('sounds-host'),
    get: () => state.sounds,
    change(next) {
      state.sounds = next;
      changed();
    },
    notify,
    settings,
    program: () => preview,
    beat: (now) => local?.beatInfo(now),
    notes: (now) => notesPlayed.recent(now, 0).filter((n) => n.to === null).map((n) => n.n),
    // What the code plays moves the note overlays, as if it were played on a keyboard.
    onNote({ seconds, value }) {
      if (!Number.isFinite(value.note)) return;
      const note = Math.round(value.note);
      if (note < 0 || note > 127) return;
      codeNotes.hear([0x90, note, Math.max(1, Math.min(127, Math.round((value.gain ?? 1) * 100)))], performance.now());
      setTimeout(() => codeNotes.hear([0x80, note, 0], performance.now()), Math.min(20, seconds) * 1000);
      if (state.overlays.some((o) => o.on && o.kind === 'notes')) dirty = true;
    },
    onCode: (text, caret) => Object.assign(codeView, { text, caret, at: performance.now(), owner: 'sounds' }),
    async listen(stream) {
      if (!(await signal.useShared(stream))) return;
      syncInput();
      notify('The visuals listen to the Sounds panel.');
    },
    storeSound,
    soundBlob,
    storePicture: async (file) => storeMedia(file),
    pictureBlob: (hash) => storedBlob({ hash }),
    download,
    outputs: audioOutputs,
  });
}
function mountKaraokePanel() {
  karaoke = mountKaraoke({
    host: $('karaoke-host'),
    audio: signal,
    notify,
    onSong({ title, artist }) {
      syncInput();
      nowPlayingUi?.announce({ title, artist });
    },
    onChange: () => (dirty = true),
    hasOverlay: () => state.overlays.some((o) => o.kind === 'karaoke' && o.on),
    addOverlay() {
      const o = state.overlays.find((x) => x.kind === 'karaoke');
      if (!o && state.overlays.length >= MAX_OVERLAYS) return notify('There is no room for another overlay.');
      setOverlays(o ? state.overlays.map((x) => (x === o ? { ...x, on: true } : x)) : [...state.overlays, { ...defaultOverlay('karaoke'), on: true }]);
      overlaysUi?.render();
    },
    guestsOpen: () => !!bridge?.available && settings.get('guests.enabled') && settings.get('guests.songs'),
    async tellGuests(songs) {
      const parts = Math.max(1, Math.ceil(songs.length / 4000));
      for (let i = 0; i < parts; i++) await bridge.post('/api/guests', JSON.stringify({ do: 'songbook', songs: songs.slice(i * 4000, (i + 1) * 4000), more: i > 0 }));
    },
  });
}
function mountFlow() {
  mountCaptionPanel();
  mountKaraokePanel();
  mountSoundsPanel();
  flowUi = mountShowFlow($('show-flow-host'), $('setlist'), {
    cues: () => state.cues,
    flow: () => state.flow,
    cueName: cueTitle,
    current: () => cueIndex,
    changed,
    takeSong(k) {
      try {
        takeSong(k);
      } catch (e) {
        notify(e.message);
      }
    },
    stageAddress: () => bridge?.status().info?.remote?.addresses?.[0] || '',
    sendMessage: (text) => (stageMessage = text.slice(0, 200)),
    message: () => stageMessage,
    check: { begin: beginRunCheck },
    notify,
    download,
    showName: () => $('show-name').value.trim(),
  });
  flowUi.render();
  prompterUi = mountPrompter({
    host: $('show-flow-host'),
    get: () => state.prompter,
    change(next) {
      state.prompter = next;
      prompter.set(next);
      changed();
    },
    prompter,
    problem: speech.problem,
    heard: speech.read,
    stageAddress: () => bridge?.status().info?.remote?.addresses?.[0] || '',
  });
  timersUi = mountStageTimers({
    host: $('show-flow-host'),
    get: () => state.timers,
    change(next) {
      state.timers = next;
      changed();
    },
    timers: stageTimers,
    remote() {
      const info = bridge?.status().info,
        address = info?.remote?.addresses?.[0];
      return address ? { address, pin: info.remoteSignIn === 'account' ? '' : info.pin } : null;
    },
    notify,
  });
  scheduleUi = mountSchedule($('show-flow-host'), {
    get: () => state.schedule,
    changed,
    names: () => [...songsOf(state.cues).map((s) => s.name), ...state.cues.map((_, i) => cueTitle(i))],
    armed: scheduleArmed.get,
    setArmed: scheduleArmed.set,
    logging: playLogging.get,
    setLogging(on) {
      playLogging.set(on);
      if (on) logPlay();
      else playLog.end();
    },
    playLog,
    // With the launcher, its one tab in charge; without it, a tab that is alone.
    ready: () => document.documentElement.dataset.studio === 'ready' && !benchmarking && (bridge?.available ? bridge.lead : !presence.others()),
    run: runScheduled,
    download,
    notify,
  });
  mountNestedTimelines();
  mountTimecodeOut();
  if (settings.get('tempo.clockOut')) midiClockOut.apply();
  mountSoundPanel();
  settings.subscribe((keys) => {
    if (!keys.includes('ui.cleanNames')) return;
    renderGallery();
    renderCues();
  });
}
// ── Show control: what a cue sends when it is taken, and the rehearsal log ──
let obsUi = null;
const obs = createObs({
  getOptions: () => ({ host: settings.get('obs.host').trim(), port: settings.get('obs.port'), password: settings.get('obs.password') }),
  onChange: () => obsUi?.render(),
  onScene(name) {
    if (settings.get('obs.follow') !== 'cue' || linked?.dark) return;
    const k = cueForScene(name, state.cues.map(cueName));
    if (k < 0 || k === cueIndex) return;
    if (!state.playing) togglePlay();
    takeCue(k);
  },
});
settings.subscribe((keys) => keys.some((k) => /^obs\.(host|port|password)$/.test(k)) && obs.connect());
let takeHow = 'go',
  rehearsing = false,
  midiOut = null;
const midiAccess = () => (midiOut ||= navigator.requestMIDIAccess ? navigator.requestMIDIAccess().then(watchMidiOut) : Promise.reject(new Error('MIDI is unavailable in this browser.')));
const rehearsal = createRehearsal();
const speaker = createSpeaker({ notify });
async function sendCueMessage(send, index, where = 'Cue ' + (index + 1) + ': ') {
  // OSC and MIDI are noted where they leave; what stays in the studio is not a signal.
  if (OUTWARD.has(send.kind)) sentLog.push({ way: 'device', text: sendText(send), to: where.replace(/: $/, '') });
  try {
    if (send.kind === 'osc') {
      const r = await bridge?.sendOsc({ address: send.address, args: oscArgs(send.args), host: send.host, port: send.port });
      if (!r?.ok) notify(where + (r?.error || 'OSC needs the launcher.'));
    } else if (send.kind === 'midi') {
      const access = await midiAccess();
      const outs = [...access.outputs.values()];
      if (!outs.length) notify(where + 'no MIDI output is connected.');
      for (const out of outs) out.send(midiBytes(send));
    } else if (send.kind === 'overlay') {
      const k = state.overlays.findIndex((o) => o.name.toLowerCase() === send.name.toLowerCase());
      if (k < 0) notify(where + 'there is no overlay called ' + send.name + '.');
      else if (send.hit) throwOverlay(state.overlays[k]);
      else if (send.spin) {
        const error = spinDraw(state.overlays[k]);
        if (error) notify(where + error);
      } else changeOverlay(k, { on: send.on });
    } else if (send.kind === 'sequence') {
      const error = await lights?.sequence(send.name);
      if (error) notify(where + error);
    } else if (send.kind === 'picture') {
      const error = aiPictures.cue(send.name);
      if (error) notify(where + error);
    } else if (send.kind === 'phones') {
      orderPhones(send.command);
    } else if (send.kind === 'prompter') {
      const error = prompter.order(send.command);
      if (error) notify(where + error);
    } else if (send.kind === 'timer') {
      const error = stageTimers.say(send.command);
      if (error) notify(where + error);
    } else if (send.kind === 'sounds') {
      const error = soundsUi?.order(soundsOrder(send.command));
      if (error) notify(where + error);
    } else if (send.kind === 'drop') {
      masterFx.drop(send.name);
    } else if (send.kind === 'say') {
      const error = speaker.say(fillIn(send.text, overlayData()));
      if (error) notify(where + error);
    } else if (send.kind === 'mqtt') {
      const r = await bridge?.publish(send.topic, send.value);
      if (!r?.ok) notify(where + (r?.error || 'MQTT needs the launcher.'));
    } else if (send.kind === 'camera') {
      const r = await recallByName(bridge, send.name, send.preset);
      if (!r.ok) notify(where + r.message);
    } else if (send.kind === 'obs') {
      await obs.order(send.command);
    } else if (send.kind === 'device') {
      const r = await runDevice(bridge, send.name, send.command);
      if (!r.ok) notify(where + r.message);
    } else if (send.kind === 'projector') {
      const problem = bridge?.available ? await runProjectors(bridge, send.name, send.command) : 'projectors need the launcher.';
      if (problem) notify(where + problem);
    } else if (send.kind === 'http') {
      // Fire and forget: the answer is not read, so other sites need no CORS setup.
      await fetch(send.url, { method: send.method, mode: 'no-cors', cache: 'no-store' });
    }
  } catch (e) {
    notify(where + (e?.message || 'send failed'));
  }
}
// What is played and pressed, for the overlays that show it (midi-notes.js).
const codeNotes = createNoteStore();
const notesPlayed = createNoteStore(),
  presses = createPressLog(),
  showsKeys = () => state.overlays.some((o) => o.on && o.kind === 'keys');
const overlayHits = createHits();
// The cover of the track, for its overlay and its colour theme (cover-art.js).
const coverArt = createCoverArt({
  onChange(art) {
    nowPlayingUi?.showCover(art?.picture || null);
    dirty = true;
    // Once more when the colours have faded over, for a picture that stands still.
    setTimeout(() => (dirty = true), 1300);
  },
});
setCoverTheme(coverArt.theme);
// The same for what is heard: the chord, the key and the mood (music-tones.js).
const toneThemes = { chord: createToneTheme(0.25), key: createToneTheme(1.5), mood: createToneTheme(2) };
setToneTheme((name) => {
  const { chord, key, mood } = lastAudio?.tones || {},
    scheme = settings.get('fx.noteColours'),
    minor = ['m', 'm7', 'dim'].includes(chord?.kind),
    want = name === 'chord' ? chord && tonesColours(chord.root, chord.notes, minor, scheme, mood) : name === 'key' ? key && tonesColours(key.root, null, key.minor, scheme, mood) : mood && moodColours(mood);
  // Without a new one the last colours stay.
  return toneThemes[name](want || null, performance.now() / 1000);
});
const toneWords = () => {
  const { chord, key, mood } = lastAudio?.tones || {};
  return { chord: chordName(chord), key: keyName(key), camelot: key ? camelot(key) : '', mood: mood ? MOOD_WORDS[moodWord(mood)] : '' };
};
// The words an overlay can fill in.
const overlayData = () => ({
  title: nowPlayingUi?.track?.title || '',
  artist: nowPlayingUi?.track?.artist || '',
  album: nowPlayingUi?.track?.album || '',
  lyric: textUi?.lyric.now || '',
  nextlyric: textUi?.lyric.next || '',
  ...toneWords(),
  scene: sceneById(state.scene)?.name || '',
  cue: state.cues[cueIndex]?.label || '',
  show: $('show-name').value,
  bpm: String(Math.round(perf?.values()['tempo.bpm'] || 0)),
  time: new Date().toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' }),
  ...stageTimers.words(),
  winner: draws.latest,
  ...Object.fromEntries(['', ...state.captions.to].map((l) => [captionName(l), captions.latest(l)])),
  ...liveData.texts(),
});
// Prize wheels and raffles (prize-draw.js).
const draws = createDraws({
  onWin(id, winner) {
    const o = state.overlays.find((x) => x.id === id);
    if (!o) return;
    if (winner.guest) void guests?.ask({ do: 'raffle-won', number: winner.guest }).catch(() => {});
    // The winner leaves the list, but stays on the picture until the next draw.
    if (o.takeOut) changeOverlay(state.overlays.indexOf(o), { gone: [...(o.gone || []), winner.key] });
    overlaysUi?.won(id, winner.name);
    if (!o.then || linked?.dark) return;
    const error = doDeed(fillIn(o.then, overlayData()));
    if (error) notify(o.name + ': ' + error);
  },
});
function spinDraw(o) {
  if (o?.kind !== 'prize') return 'That overlay is not a prize wheel.';
  const error = draws.spin(o, entriesOf(o, guests?.state?.raffle), performance.now());
  if (error) return error;
  if (!o.on) changeOverlay(state.overlays.indexOf(o), { on: true });
  dirty = true;
  return '';
}
let lastBreath = 0;
const overlayGlide = createGlide();
// The overlays set off for their places in this cue.
function glideOverlays(cue, seconds) {
  if (!cue.glide) return;
  setOverlays(overlayGlide.take(state.overlays, cue.glide, cue.glide.seconds ?? seconds, performance.now()));
  overlaysUi?.render();
}
function setOverlays(next) {
  state.overlays = validateOverlays(next);
  dirty = true;
  changed();
}
// ── The audience: votes, and what guests send (guests.js) ──
let deedText = 0;
// A button of DJ software, by its name: a cue, an overlay (on while the button is), else a task or an action.
function pressNamed(name, on) {
  const same = (x) => String(x || '').trim().toLowerCase() === name.trim().toLowerCase(),
    overlay = state.overlays.findIndex((o) => same(o.name)),
    cue = state.cues.findIndex((_, i) => same(cueTitle(i)));
  if (cue < 0 && overlay >= 0) return changeOverlay(overlay, { on }) ?? '';
  if (!on) return '';
  if (cue >= 0) return doDeed('cue ' + (cue + 1));
  const action = KEY_ACTIONS.find(([id, label]) => same(id) || same(label));
  if (!action && !readDeed(name)) return 'No cue, overlay or action is called ' + name + '.';
  return doDeed(action ? 'do ' + action[0] : name);
}
function doDeed(does) {
  const deed = readDeed(does);
  if (!deed) return '';
  if (deed.kind === 'cue') {
    if (!state.cues[deed.index]) return 'There is no cue ' + (deed.index + 1) + '.';
    if (!state.playing) togglePlay();
    takeCue(deed.index);
  } else if (deed.kind === 'song') return takeSong(deed.index) ? '' : 'There is no song ' + (deed.index + 1) + '.';
  else if (deed.kind === 'column') clipPlayer.triggerColumn(state.clipGrid, deed.index);
  else if (deed.kind === 'clip') {
    if (!state.clipGrid.layers[deed.layer]?.slots[deed.slot]) return 'There is no clip in slot ' + (deed.slot + 1) + ' of layer ' + (deed.layer + 1) + '.';
    clipPlayer.trigger(state.clipGrid, deed.layer, deed.slot);
  } else if (deed.kind === 'mood') return perf?.passMood(deed.name, deed.seconds || 10) ?? '';
  else if (deed.kind === 'do') {
    const wanted = deed.name.toLowerCase(),
      action = KEY_ACTIONS.find(([id, label]) => id.toLowerCase() === wanted || label.toLowerCase() === wanted);
    if (!action) return 'There is no action called ' + deed.name + '.';
    return studioApi ? routeCommand({ type: 'action', id: action[0] }, studioApi) : 'The studio is still starting.';
  } else if (deed.kind === 'text') {
    clearTimeout(deedText);
    masterFx.setText(deed.name);
    if (deed.seconds) deedText = setTimeout(() => masterFx.setText(''), deed.seconds * 1000);
  }
  else {
    const scene = catalog().find((s) => s.name.toLowerCase() === deed.name.toLowerCase());
    if (!scene) return 'There is no scene called ' + deed.name + '.';
    stopSequence();
    selectScene(scene, DEFAULTS, state.fade);
  }
  return '';
}
// Three colours of the picture or the cover, for the phones of the audience.
const phoneSample = Object.assign(document.createElement('canvas'), { width: 24, height: 14 }).getContext('2d', { alpha: false, willReadFrequently: true });
function phoneColours(from) {
  const art = coverArt.art;
  if (from === 'cover' && !art?.picture) return null;
  phoneSample.drawImage(from === 'cover' ? art.picture : preview, 0, 0, 24, 14);
  const found = coverColours(phoneSample.getImageData(0, 0, 24, 14).data);
  return found && [found[1], found[2]].map((c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''));
}
// How bright anything that follows the picture may be: lights, phones.
const lightLevel = () => (state.blackout || linked?.dark ? 0 : (settings.get('look.dimmer') ?? 1) * (local?.fadeLevel?.() ?? 1));
const phoneLights = createPhoneLights({
  design: () => state.phoneLights,
  beat(now) {
    const b = local?.beatInfo(now);
    return b && { beats: b.beats, bpm: b.bpm, perBar: settings.get('tempo.beatsPerBar') || 4 };
  },
  level: lightLevel,
  coloursOf: phoneColours,
  usable: () => !!guests && bridge?.available && settings.get('guests.enabled') && settings.get('guests.lights') && !!bridge.status().info?.guests?.addresses?.length,
  order: (what) => guests.ask(what).catch(() => phoneLights.forget()),
});
function setPhoneLights(patch) {
  state.phoneLights = validatePhoneLights({ ...state.phoneLights, ...patch });
  changed();
}
function orderPhones(words) {
  const what = phoneOrder(words);
  if (what?.hit) phoneLights.hit(what.hit, performance.now());
  else if (what) {
    setPhoneLights(what.set);
    guestsUi?.renderLights();
  }
}
// The chat of the stream (stream-chat.js). The launcher counts votes and !say itself.
const chatLog = createChatLog(),
  chatDeeds = createChatRules();
let chatPace = 0;
function receiveChat({ messages, gone }) {
  chatLog.add(messages);
  chatLog.drop(gone);
  dirty = true;
  chatUi?.render();
  if (linked?.dark) return;
  for (const m of messages) for (const does of chatDeeds(state.chatRules, m)) {
    const error = doDeed(does);
    if (error) notify('Stream chat: ' + error);
  }
}
setInterval(() => {
  if (settings.get('chat.enabled')) liveData.receive({ 'chat:': [chatLog.pace(), ++chatPace] });
}, 1000);
function mountAudience() {
  let again = 0;
  guests = createGuests({
    bridge,
    onState(next) {
      liveData.receive({ 'cheer:': next.cheer });
      takeWishes(next.items);
      if (next.poll?.open) clearTimeout(again);
      dirty = true;
      guestsUi?.render();
      overlaysUi?.joined();
    },
    onEnd(poll) {
      const k = winner(poll.counts),
        { choices, act, repeat } = state.vote;
      if (k >= 0) {
        const choice = choices.find((c) => c.label === poll.options[k]);
        const error = act && choice && !linked?.dark ? doDeed(choice.does) : '';
        notify('The audience chose ' + poll.options[k] + '.' + (error ? ' ' + error : ''));
      }
      if (repeat) again = setTimeout(() => state.vote.repeat && guests.state?.poll?.id === poll.id && guestsUi.begin(), 10_000);
    },
  });
  guestsUi = mountGuests({
    host: $('guests-host'),
    guests,
    getVote: () => state.vote,
    getLights: () => state.phoneLights,
    changeLights: setPhoneLights,
    hitLights: (colour) => phoneLights.hit(colour, performance.now()),
    lightsOpen: () => settings.get('guests.lights'),
    change(next) {
      state.vote = next;
      changed();
    },
    suggest: (what) =>
      what === 'songs' ? songsOf(state.cues).slice(0, 8).map((s, i) => ({ label: s.name, does: 'song ' + (i + 1) })) : cueChoices(state.cues.map((_, i) => cueTitle(i)), cueIndex + 1),
    openSettings: () => openSetting({ key: 'guests.enabled', label: 'Guest' }),
    info: () => bridge.status().info?.guests,
    enabled: () => settings.get('guests.enabled') || settings.get('chat.enabled'),
    notify,
  });
  chatUi = mountStreamChat({
    host: guestsUi.panel,
    getRules: () => state.chatRules,
    change(next) {
      state.chatRules = next;
      changed();
    },
    messages: () => chatLog.list,
    status: () => bridge.status().info?.chat,
    enabled: () => settings.get('chat.enabled'),
    openSettings: () => openSetting({ key: 'chat.enabled', label: 'Read the chat' }),
    test(rule) {
      const error = doDeed(fillDeed(rule.does, { name: 'Somebody', amount: rule.least ?? 1 }, 'Hello from the chat'));
      if (error) notify(error);
    },
  });
  bridge.subscribe(() => (guestsUi.render(), chatUi.render()));
  settings.subscribe((keys) => keys.some((k) => /^(guests|chat)\./.test(k)) && (guestsUi.render(), chatUi.render()));
}
function changeOverlay(index, patch) {
  setOverlays(state.overlays.map((o, k) => (k === index ? { ...o, ...patch } : o)));
  overlaysUi?.render();
}
// An overlay thrown on for a moment, and burnt into the running MilkDrop preset if it asks for that.
function throwOverlay(o) {
  if (!o) return notify('Add a logo under Overlays first.');
  overlayHits.throw(o.id, performance.now(), (o.stays ?? 2) + (o.fade ?? 0.4));
  if (o.burns && o.images?.length) void burnPicture(o.images[0], o);
  dirty = true;
}
function runCueSends(cue, index) {
  if (linked?.dark) return;
  for (const send of cue.sends || []) sendCueMessage(send, index);
  if (cue.sound && isGrouped(state.cues, index)) cueSounds.also(cue.sound);
  if (isGrouped(state.cues, index)) glideOverlays(cue, cueFade(cue, state.fade, state.fade));
}
// Manual Go waits for the next beat or bar when Settings › Cues quantises Go;
// a cue's pre-wait delays its take however it was triggered.
function stepCue(direction, fade = state.fade, { manual = false, immediate = false } = {}) {
  if (direction > 0 && manual && markHeld) {
    markHeld = flowHeld = cueHeld = false;
    return syncSequence();
  }
  if (direction > 0 && manual && cueIndex >= 0 && !ended) {
    if (comeBack?.kind === 'interlude') return goBack();
    const step = flowEnd(true);
    if (step.kind === 'finish') return finishShow(step.black);
  }
  // Use the warmed-up proposal so a shuffled show plays the cue that was prepared.
  const next =
    direction > 0 && prepared?.from === cueNavigation && prepared.navigation
      ? prepared.navigation
      : direction > 0
        ? forwardNavigation()
        : nextNavigation(cueNavigation, state.cues.length, state.cueOrder, direction, Math.random, skipper(state.cues));
  if (!next) return;
  const cue = state.cues[next.current];
  const how = state.cueOrder === 'shuffle' && direction > 0 ? 'shuffle' : manual ? 'go' : direction < 0 ? 'back' : jumping() ? 'jump' : state.cues[cueIndex]?.advance === 'follow' ? 'follow' : 'timer';
  const take = () => {
    takeHow = how;
    if (direction > 0) jumps.leave(state.cues[cueIndex], cueIndex, how === 'jump');
    takeCue(next.current, fade, next);
  };
  if (immediate) return take();
  takes.scheduleCue(take, {
    preWaitMs: direction > 0 ? (cue.preWait || 0) * 1000 : 0,
    quantize: manual && direction > 0 ? settings.get('cues.quantize') : 'off',
    getBeat: (stamp) => local?.beatInfo(stamp),
    beatsPerBar: settings.get('tempo.beatsPerBar'),
  }, 'Cue ' + (next.current + 1));
  if (takes.pending) updateCountdown();
}
function syncSequence() {
  $('sequence').innerHTML =
    icon(cueIndex < 0 ? 'play' : 'stop') + (cueIndex < 0 ? 'Run sequence' : 'Stop sequence');
  $('sequence').disabled = !state.cues.length;
  $('cue-next').disabled = $('cue-cut').disabled = !state.cues.length;
  $('cue-back').disabled = !cueNavigation.past.length;
  $('cue-hold').disabled = cueIndex < 0;
  $('cue-hold').setAttribute('aria-pressed', String(cueHeld));
  $('cue-hold').textContent = cueHeld ? 'Resume timer' : 'Hold cue';
  $('cue-list')
    .querySelectorAll('.cue-row')
    .forEach((row, i) => {
      row.classList.toggle('active', i === cueIndex);
      if (i === cueIndex) row.setAttribute('aria-current', 'true');
      else row.removeAttribute('aria-current');
    });
  flowUi?.renderSongs();
  updateCountdown();
}
function updateCountdown() {
  const cue = state.cues[cueIndex];
  const inner = nestedNow();
  const status = cue
    ? 'Cue ' +
      (cueIndex + 1) +
      ' of ' +
      state.cues.length +
      (inner ? ' · ' + inner.timeline.name + ' ' + (inner.index + 1) + ' of ' + inner.timeline.cues.length : '') +
      ' · ' +
      Math.max(0, Math.ceil(cue.seconds - cueElapsed)) +
      (showClock.following ? ' s remaining · timecode' : cueHeld ? ' s remaining · held' : ' s remaining')
    : '';
  const waiting = takes.status();
  const full = waiting
    ? (status ? status + ' · ' : '') + waiting
    : ended
    ? 'The list is over · Go starts it again'
    : cue && comeBack
    ? status + (comeBack.kind === 'idle' ? ' · attract' : ' · interlude, then back to cue ' + (comeBack.cueIndex + 1))
    : flowHeld
    ? 'Cue ' + (cueIndex + 1) + ' of ' + state.cues.length + ' · end of the song, waiting for Go'
    : cue?.advance === 'manual'
      ? status.replace(/\d+ s remaining( · held)?/, 'waiting for Go')
      : cue?.advance === 'follow'
        ? status.replace(/\d+ s remaining/, 'auto-follow')
        : status;
  if ($('cue-status').textContent !== full) $('cue-status').textContent = full;
  const note = cue?.notes || '';
  if ($('cue-note').textContent !== note) {
    $('cue-note').textContent = note;
    $('cue-note').hidden = !note;
  }
}
function node(tag, cls, txt) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (txt !== undefined) el.textContent = txt;
  return el;
}
function actionButton(label, ico, fn) {
  const b = node('button', 'icon-button');
  b.innerHTML = icon(ico);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', fn);
  return b;
}
// Puts the cues in a new order, or leaves some out; jumps follow their cue.
function moveCues(order) {
  const old = state.cues;
  state.cues = order.map((i) => old[i]);
  followMoves(state.cues, openTimeline ? null : state.flow, order);
}
function renderCues() {
  laid = null;
  $('cue-list').dataset.timeline = openTimeline?.id || '';
  timeline?.render();
  nestedUi?.render();
  flowUi?.render();
  nowPlayingUi?.render();
  outputCues.use(everyCue(rootCues(), timelinesNow()));
  $('cue-badge').textContent = state.cues.length;
  $('cue-empty').hidden = state.cues.length > 0;
  const rows = state.cues.map((c, i) => {
    const row = node('li', 'cue-row'),
      name = sceneById(c.scene).name;
    if (c.color) row.dataset.color = c.color;
    row.classList.toggle('grouped', isGrouped(state.cues, i));
    row.classList.toggle('called', !!c.skip);
    labelTarget(row, () => ({
      title: 'Cue ' + (i + 1),
      name: c.label || '',
      maxName: 72,
      placeholder: name,
      color: c.color,
      onApply(next) {
        if (next.name) c.label = next.name;
        else delete c.label;
        applyLabelColor(c, next.color);
        if (c.color) row.dataset.color = c.color;
        else delete row.dataset.color;
        label.value = c.label || '';
        describeLook();
        changed();
      },
    }));
    const identity = node('div', 'cue-name');
    const label = node('input', 'cue-label');
    label.type = 'text';
    label.maxLength = 72;
    label.placeholder = name;
    label.value = c.label || '';
    label.title = 'Name this cue look';
    label.setAttribute('aria-label', 'Cue ' + (i + 1) + ' look name');
    const look = node('small');
    const describeLook = () => {
      const percent = (v) => Math.round(v * 100) + '%';
      const { intensity, scale, motion, hue } = c.controls;
      const nested = nestedChoice.about(c);
      if (nested) {
        look.textContent = 'Plays ' + nested.text + (c.seconds > nested.length ? (c.nested.end === 'hold' ? ' · then stays on its last look' : ' · repeats') : c.seconds < nested.length ? ' · cut short' : '');
        return;
      }
      look.textContent = (c.label ? name + ' · ' : '') + 'Intensity ' + percent(intensity) +
        ' · Scale ' + percent(scale) + ' · Motion ' + percent(motion) +
        ' · Hue ' + Math.round(hue * 360) + '°' +
        (isGrouped(state.cues, i) ? ' · runs with the cue above' : c.skip ? ' · only when called' : '');
    };
    describeLook();
    label.onchange = () => {
      label.value = label.value.trim();
      if (label.value) c.label = label.value;
      else delete c.label;
      describeLook();
      changed();
    };
    if (c.song) identity.append(node('span', 'cue-song', 'Song: ' + c.song));
    identity.append(label, look);
    if (c.nested) {
      row.classList.add('nested');
      const open = node('button', 'text-button', 'Open timeline');
      open.type = 'button';
      open.setAttribute('aria-label', 'Open the timeline of cue ' + (i + 1));
      open.onclick = () => openNested(c.nested.id);
      identity.append(open);
    }
    const play = actionButton('Run from ' + name, 'play', () => {
      try {
        if (!state.playing) togglePlay();
        takeCue(i);
      } catch (e) {
        notify(e.message);
      }
    });
    const hold = node('label', null, 'Hold '),
      sec = node('input');
    sec.type = 'number';
    sec.min = 0.1;
    sec.max = 3600;
    sec.step = 'any';
    sec.value = c.seconds;
    sec.setAttribute('aria-label', 'Cue ' + (i + 1) + ' duration in seconds');
    sec.onchange = () => {
      const n = readSeconds(Number(sec.value));
      if (n !== null) {
        c.seconds = sec.value = n;
        describeLook();
        changed();
      } else sec.value = c.seconds;
    };
    hold.append(sec, ' s');
    const move = (direction) => {
      stopSequence();
      const order = state.cues.map((_, k) => k);
      [order[i], order[i + direction]] = [i + direction, i];
      moveCues(order);
      renderCues();
      changed();
    };
    const up = actionButton('Move ' + name + ' earlier', 'up', () => move(-1)),
      down = actionButton('Move ' + name + ' later', 'down', () => move(1));
    const capture = actionButton('Capture current live look into cue ' + (i + 1), 'edit', () => {
      const current = sceneById(state.scene);
      c.scene = current.id;
      c.controls = { ...state.controls };
      keepUsedFactoryScenes();
      renderCues();
      changed();
      notify('Captured ' + current.name + ' and its live controls into cue ' + (i + 1) + '.');
    });
    if (c.nested) capture.hidden = true; // Its look comes from the timeline.
    up.disabled = i === 0;
    down.disabled = i === state.cues.length - 1;
    const options = cueOptionsEditor(c, i, {
      clipboard,
      onPaste(which, message) {
        if (!which) return notify(message);
        const timing = clipboard.get('cue-timing');
        if (!timing) return;
        const targets = which === 'all' ? state.cues : which.map((k) => state.cues[k]).filter(Boolean);
        for (const cue of targets) applyCueTiming(cue, timing);
        renderCues();
        changed();
        updateCountdown();
        notify(which === 'all' ? 'Pasted the timing onto all ' + targets.length + ' cues.' : 'Pasted the timing onto cue ' + (which[0] + 1) + '.');
      },
      count: () => state.cues.length,
      nested: nestedChoice,
      onSendTest: (send) => send && sendCueMessage(send, i),
      showFade: () => state.fade,
      scenes: () => catalog().map((s) => [s.id, s.name]),
      overlays: () => state.overlays,
      onPlaces: (cue) => (cue ? glideOverlays(cue, cueFade(cue, state.fade, state.fade)) : notify('Add an overlay first, under Overlays on the Live stage.')),
      onChange: () => {
        outputCues.use(everyCue(rootCues(), timelinesNow()));
        changed();
        updateCountdown();
      },
      onFlow: renderCues,
      onSound: storeCueSound,
    });
    row.append(
      node('span', null, String(i + 1).padStart(2, '0')),
      play,
      identity,
      hold,
      options.button,
      capture,
      up,
      down,
      actionButton('Remove ' + name, 'trash', () => {
        stopSequence();
        moveCues(state.cues.map((_, k) => k).filter((k) => k !== i));
        keepUsedFactoryScenes();
        renderCues();
        changed();
      }),
      options.panel,
    );
    if (showLocked) {
      // Locked for the show: cues can be run, not changed.
      label.disabled = sec.disabled = true;
      for (const b of [up, down, capture, options.button]) b.hidden = true;
      row.querySelector('button[aria-label^="Remove"]')?.setAttribute('hidden', '');
      row.classList.add('locked');
    }
    return row;
  });
  $('cue-list').replaceChildren(...rows);
  syncSequence();
}
let showLocked = false;
function setShowLock(on) {
  showLocked = on;
  $('show-lock').setAttribute('aria-pressed', String(on));
  $('show-lock').textContent = on ? 'Unlock show' : 'Lock show';
  for (const id of ['add-cue', 'import-markers', 'import-slides']) $(id).disabled = on;
  for (const el of $('flow-order').querySelectorAll('input, select')) el.disabled = on;
  syncUndo();
  document.documentElement.classList.toggle('show-locked', on);
  renderCues();
}
// Where a cue starts on the show clock, at the frame rate that is sent.
function cueTimecode(i) {
  const song = songsOf(state.cues).findLast((s) => s.start <= i && s.clock);
  const { starts } = cueStarts(state.cues);
  const rate = rateOf(settings.get('timecode.outRate'));
  const frame = elapsedToFrame(starts[i] - (song ? starts[song.start] : 0), song ? readClockOrigin(song.clock) : state.clockOrigin, rate);
  return frame === null || !inFlow(state.cues, i) ? '' : clockLabel({ frame: Math.round(frame), rate });
}
function importCueSheet(text) {
  const { cues, problems, order } = cuesFromCsv(text, state.cues, { scenes: catalog(), fallback: state.scene });
  if (!openTimeline) followMoves([], state.flow, order);
  stopSequence();
  state.cues = cues;
  keepUsedFactoryScenes();
  renderCues();
  changed();
  notify(
    'Read ' + cues.length + ' cues from the sheet. ' +
      (problems.length ? problems.slice(0, 3).join(' ') + (problems.length > 3 ? ' And ' + (problems.length - 3) + ' more.' : '') + ' ' : '') +
      'Undo brings back the old list.',
  );
}
function renderRehearsal() {
  const rows = rehearsal.rows;
  const table = $('rehearsal-table');
  table.hidden = !rows.length;
  $('rehearsal-csv').disabled = $('rehearsal-clear').disabled = !rows.length;
  const fmt = (x) => (x === null ? '–' : x.toFixed(1) + ' s');
  table.tBodies[0].replaceChildren(
    ...rows.slice(-200).map((r) => {
      const tr = node('tr', r.how === 'missed' || (r.late !== null && Math.abs(r.late) > 1) ? 'late' : '');
      for (const v of [r.cue, r.label, fmt(r.at), fmt(r.planned), r.late === null ? '–' : (r.late > 0 ? '+' : '') + r.late.toFixed(1) + ' s', r.how])
        tr.append(node('td', null, String(v)));
      return tr;
    }),
  );
  const problems = rehearsal.problems(1);
  $('rehearsal-summary').textContent = rows.length
    ? rows.length + (rows.length === 1 ? ' take' : ' takes') + ' logged · ' +
      (problems.length ? problems.length + ' late by more than a second or missed' : 'all on time')
    : rehearsing
      ? 'Logging: run the sequence and each take is listed with how late it was against the plan.'
      : '';
}
const params = [
  ['intensity', 'Intensity'],
  ['scale', 'Scale'],
  ['motion', 'Motion'],
  ['hue', 'Hue shift'],
];
function initParams() {
  for (const [key, label] of params) {
    const box = node('div', 'parameter'),
      title = node('label', null, label),
      value = node('output'),
      range = node('input');
    range.type = 'range';
    range.min = 0;
    range.max = 100;
    range.step = 1;
    range.id = 'param-' + key;
    range.dataset.default = Math.round(DEFAULTS[key] * 100);
    title.htmlFor = range.id;
    value.id = 'value-' + key;
    value.setAttribute('for', range.id);
    title.append(value);
    range.oninput = () => {
      state.controls[key] = Number(range.value) / 100;
      mixer.active.controls = { ...state.controls };
      dirty = true;
      syncParameters();
      changed({ live: true });
    };
    box.append(title, range);
    $('parameters').append(box);
  }
}
function syncParameters() {
  for (const [key] of params) {
    const v = Math.round(100 * state.controls[key]),
      input = $('param-' + key);
    input.value = v;
    input.style.setProperty('--value', v + '%');
    $('value-' + key).textContent = key === 'hue' ? Math.round(3.6 * v) + '°' : v + '%';
  }
}
function highlight() {
  document.querySelectorAll('.scene-card').forEach((b) => {
    const chosen = b.dataset.scene === state.scene;
    b.classList.toggle('selected', chosen);
    b.setAttribute('aria-pressed', String(chosen));
  });
}
function sceneThumb(scene) {
  if (!scene.kind) return 'thumbs/' + scene.id + '.webp';
  if (!thumbCache.has(scene.id)) {
    const deck = makeDeck(scene, [280, 145], DEFAULTS);
    try {
      for (let n = 0; n < 12; n++) deck.render(n / 24, signal.sample(n / 24));
      thumbCache.set(scene.id, deck.canvas.toDataURL('image/webp', 0.78));
    } finally {
      deck.dispose();
    }
  }
  return thumbCache.get(scene.id);
}
const galleryObserver = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    galleryObserver.unobserve(target);
    requestAnimationFrame(() => {
      if (!target.isConnected) return;
      const scene = sceneById(target.dataset.thumbnail);
      if (!scene) return;
      try {
        target.src = sceneThumb(scene);
      } catch {
        target.hidden = true;
      }
    });
  }
});
function renderGallery() {
  tidyNames(state.assets, settings.get('ui.cleanNames'));
  galleryObserver.disconnect();
  const all = catalog(),
    filter = $('family').value,
    query = $('search').value.trim().toLowerCase();
  const filtered = all.filter(
    (p) =>
      (!filter || p.family === filter) &&
      (!query || (p.name + ' ' + p.family).toLowerCase().includes(query)) &&
      (!marksUi || marksUi.accepts(p)),
  );
  $('scene-count').textContent = String(all.length);
  $('empty-search').hidden = filtered.length > 0;
  const cards = filtered.map((p) => {
    const b = node('button', 'scene-card'),
      art = node('div', 'art'),
      img = node('img'),
      chosen = node('span', 'chosen');
    b.dataset.scene = p.id;
    b.title = p.description;
    b.setAttribute('aria-label', p.name + ' · ' + p.family);
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    art.style.background = 'linear-gradient(135deg,#183e39,#b18152)';
    art.append(img);
    if (!p.kind || thumbCache.has(p.id)) img.src = sceneThumb(p);
    else {
      img.dataset.thumbnail = p.id;
      galleryObserver.observe(img);
    }
    chosen.innerHTML = icon('check') + 'Selected';
    art.append(chosen);
    const copy = node('span', 'card-copy');
    copy.append(node('strong', null, p.name), node('small', null, p.family));
    b.append(art, copy);
    b.onclick = () => {
      try {
        selectScene(p);
        stopSequence();
      } catch (e) {
        notify('Cannot play ' + p.name + '. ' + e.message);
      }
    };
    return b;
  });
  $('gallery').replaceChildren(...cards);
  marksUi?.decorate($('gallery'));
  markFlashRisks($('gallery'), flashScans);
  highlight();
}
function refreshFamilies() {
  const current = $('family').value;
  $('family').replaceChildren(
    new Option('All engines', ''),
    ...[...new Set(catalog().map((p) => p.family))].sort().map((f) => new Option(f, f)),
  );
  $('family').value = [...$('family').options].some((o) => o.value === current) ? current : '';
}
function syncPlay() {
  $('play').innerHTML = icon(state.playing ? 'pause' : 'play');
  const label = state.playing ? 'Pause animation' : 'Resume animation';
  $('play').setAttribute('aria-label', label);
  $('play').title = label + ' (Space)';
  const word = state.blackout ? 'Blackout' : state.playing ? 'Running' : 'Paused';
  $('run-state').innerHTML = '<b></b> ' + word;
  $('run-state').dataset.held = !state.playing || state.blackout;
  $('blackout').setAttribute('aria-pressed', String(state.blackout));
  wake.set(settings.get('playback.wakeLock') && state.playing && !screenMaySleep);
}
function togglePlay() {
  state.playing = !state.playing;
  announce(state.playing ? 'Playing.' : 'Paused.');
  syncPlay();
  local?.sync();
}
function blackout() {
  state.blackout = !state.blackout;
  announce(state.blackout ? 'Blackout on. All outputs are black.' : 'Blackout off.');
  mixer.display(state.blackout);
  // Redraw on the next frame so the master look applies even while paused.
  dirty = true;
  projection.renderFrame();
  remote?.renderFrame();
  syncPlay();
  local?.sync();
}
function setControl(name, value) {
  if (!Object.hasOwn(DEFAULTS, name)) return;
  state.controls[name] = Math.min(1, Math.max(0, value));
  mixer.active.controls = { ...state.controls };
  dirty = true;
  syncParameters();
  changed({ live: true });
}
function cueAction(direction, fade, immediate = false) {
  if (!state.cues.length) return notify('Add cues in the Cue list first.');
  if (!state.playing) togglePlay();
  stepCue(direction, fade, { manual: true, immediate });
}
// Steps through the scene library in gallery order, wrapping at either end.
// Autopilot passes its own fade; it then skips scenes marked "never auto-pick"
// and follows Settings › Tempo › Autopilot pool.
function stepScene(direction, fade) {
  const auto = fade !== undefined;
  if (!auto) fade = state.fade;
  const all = auto ? autoScenes() : catalog();
  if (!all.length) return;
  let next = null;
  if (auto) {
    // The scene on air may be outside the pool: go on from its place in the library.
    const pool = new Set(all),
      library = catalog(),
      at = library.findIndex((p) => p.id === state.scene);
    next = [...library.slice(at + 1), ...library.slice(0, at + 1)].find((p) => pool.has(p));
  } else {
    const at = all.findIndex((p) => p.id === state.scene);
    next = all[(at < 0 ? 0 : at + direction + all.length) % all.length];
  }
  selectScene(next, DEFAULTS, fade);
  stopSequence();
}
let songSplit = null;
function syncStems() {
  const labels = Object.fromEntries(STEMS);
  const names = signal.stems.map((s) => labels[s.stem]);
  $('stems-status').textContent = names.length ? 'Following stems: ' + names.join(', ').toLowerCase() + '.' : '';
  $('clear-stems').hidden = !names.length;
}
function syncInput() {
  $('audio-source').value = signal.mode === 'ndi' ? ndiChoice(signal.ndiName) : signal.mode === 'link' ? linkChoice(signal.ndiName) : signal.mode;
  $('track-tools').hidden = signal.mode !== 'track';
  syncStems();
  if (signal.mode !== 'url' && $('audio-source').value !== 'url') $('audio-url-input').hidden = true;
  audioControls?.sync();
}
async function visitPresetLibrary() {
  try {
    if (!browserTask)
      browserTask = import('./preset-browser.js').then(({ mountPresetBrowser }) => {
        presetBrowser = mountPresetBrowser($('presets-page'), {
          sample: (t) => signal.sample(t),
          notify,
          download,
          take(scene) {
            selectScene(scene);
            stopSequence();
          },
          addCue(scene) {
            if (state.cues.length >= 256) throw new Error('The cue list holds up to 256 entries.');
            factoryScenes.set(scene.id, scene);
            state.cues.push(blankCue(scene.id, scene.descriptor.model.duration));
            renderCues();
            changed();
          },
          async edit(scene) {
            location.hash = 'workshop';
            await workshop.openFactory(scene);
          },
        });
      });
    await browserTask;
    if (location.hash === '#presets') presetBrowser.visit();
  } catch (e) {
    browserTask = null;
    const status = $('presets-page').querySelector('.pb-load-status');
    if (status) status.textContent = 'Could not load the preset library. Reload the studio to try again.';
    notify('Could not open the preset library. ' + e.message);
  }
}
function navigate() {
  const names = {
    presets: ['Preset library', 'Audition a look, edit its layers, or send it to the stage.'],
    workshop: [
      'Scene workshop',
      'Build visuals from layers, edit their engines, and animate them over time.',
    ],
    editor: [
      'Preset editor',
      'Build a flame or classic MilkDrop preset and preview it before taking it live.',
    ],
    stage: ['Live stage', 'Shape a scene and send it to your displays.'],
    cues: ['Cue list', 'Sequence scenes, set hold times, and run a continuous show.'],
    mapping: ['Projection', 'Map the program canvas to your installation.'],
    venue: ['Plan', 'Work out projectors, screens, LED walls and lights in a 3D room before the show.'],
    settings: ['Settings', 'Preferences for this computer: presenting, outputs, look, audio, keys and more.'],
  };
  let tab = location.hash.slice(1);
  if (!Object.hasOwn(names, tab)) tab = 'stage';
  settings.set('startup.lastPage', tab);
  try {
    sessionStorage.setItem(PAGE_KEY, tab);
  } catch {}
  if (tab === 'settings') settingsPage?.visit();
  for (const key of Object.keys(names)) $(key + '-page').hidden = tab !== key;
  $('main').dataset.shown = tab;
  for (const a of document.querySelectorAll('a[data-page]')) {
    a.classList.toggle('active', a.dataset.page === tab);
    if (a.dataset.page === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  $('page-title').textContent = $('page-crumb').textContent = names[tab][0];
  $('page-description').textContent = names[tab][1];
  if (projection && tab === 'mapping') projection.renderFrame();
  if (tab === 'venue') venueUi?.visit();
  if (tab === 'presets') visitPresetLibrary();
  else presetBrowser?.leave();
  if (tab === 'editor') editor?.visit();
  if (tab === 'workshop') workshop?.visit();
  else workshop?.leave();
}
// The library: looks and shows of one's own, of this server and of the community.
let libraryWindow = null;
function mountLibraryWindow(openText, room) {
  const authorKey = 'eidolarium.library-author.v1';
  const library = createLibrary({
    store: snapshotStore,
    request: signedInName() ? accountRequest : null,
    address: () => settings.get('library.address').trim(),
  });
  // The program picture, small.
  function thumb() {
    const c = Object.assign(document.createElement('canvas'), { width: 256, height: 144 });
    const { width, height } = preview,
      zoom = Math.max(256 / width, 144 / height);
    c.getContext('2d').drawImage(preview, (256 - width * zoom) / 2, (144 - height * zoom) / 2, width * zoom, height * zoom);
    for (const quality of [0.75, 0.5, 0.3]) {
      const url = c.toDataURL('image/webp', quality);
      if (url.length < 40000) return url;
    }
    return '';
  }
  libraryWindow = mountLibrary(library, {
    async make(kind) {
      if (kind === 'show') return { title: $('show-name').value.trim() || 'Studio session', doc: shareableShow(showObject()), thumb: thumb() };
      const scene = sceneById(state.scene);
      return { title: scene.name, doc: { format: 'eidolarium-artwork', version: 1, name: scene.name, model: await sceneToArtwork(scene) }, thumb: thumb() };
    },
    async use(item) {
      if (item.kind === 'show') {
        if (!(await openText(JSON.stringify(forRoom(item.doc, room()))))) return false;
        notify('Opened ' + item.title + '. The show from before is under Recent shows in the Start window.');
        return true;
      }
      const had = state.assets.length;
      await loadPreset(new File([JSON.stringify({ ...item.doc, name: item.title })], 'look.eidolart'), showRevision);
      return state.assets.length > had;
    },
    async preview(item) {
      const doc = validateArtworkDocument({ ...item.doc, name: item.title.slice(0, 96) }),
        scene = await imported({ kind: 'artwork', id: 'user-' + studioId(), name: doc.name, source: JSON.stringify(doc.model) }),
        deck = makeDeck(scene, [480, 270], { ...DEFAULTS });
      let frame = 0,
        last = 0;
      const draw = (now) => {
        frame = requestAnimationFrame(draw);
        if (now - last < 32) return;
        last = now;
        try {
          deck.render(now / 1000, lastAudio || signal.sample(time));
        } catch {
          cancelAnimationFrame(frame);
        }
      };
      frame = requestAnimationFrame(draw);
      return {
        canvas: deck.canvas,
        stop() {
          cancelAnimationFrame(frame);
          deck.dispose();
        },
      };
    },
    author: { get: () => localStorage.getItem(authorKey) || '', set: (name) => localStorage.setItem(authorKey, name) },
    openLink: (address) => window.open(address, '_blank', 'noopener'),
    download,
    notify,
  });
  $('library-open').onclick = () => libraryWindow.open();
  $('breed-open').onclick = breedScene;
}
async function openItemLink() {
  const link = location.hash;
  history.replaceState(null, '', '#stage');
  navigate();
  try {
    await libraryWindow.openLink(link);
  } catch (e) {
    notify(e.message);
  }
}
// The Start window, the first-run checklist and the tour.
let startWindow = null, firstRun = null, walkthrough = null, freshStudio = false;
function mountStart(revisions, revisionsUi, restoreRevision) {
  const guide = createGuide({
    go(page) {
      if ((location.hash.slice(1) || 'stage') === page) return;
      return new Promise((resolve) => {
        window.addEventListener('hashchange', () => requestAnimationFrame(resolve), { once: true });
        location.hash = '#' + page;
      });
    },
    // My shows, and the people in it for an administrator.
    scenes: Object.fromEntries(['shows', 'people'].map((name) => [name, {
      dialog: () => account.dialog,
      open() {
        account.open();
        account.showPeople(name === 'people');
      },
      close() {
        account.showPeople(false);
        account.dialog.close();
      },
    }])),
  });
  // The three cues a new studio comes with are not the person's own.
  const givenCues = freshStudio ? JSON.stringify(state.cues) : '';
  let boundControls = 0;
  perf?.onBindings((list) => (boundControls = list.length));
  firstRun = mountFirstRun({
    host: $('first-run-host'),
    key: personalKey(FIRST_RUN_KEY),
    fresh: freshStudio,
    guide,
    notify,
    openStart: () => startWindow.open('starters'),
    openTour: () => walkthrough.open(),
    status: () => ({
      audio: $('audio-source').value,
      outputs: projection.getSummary().open + (remote?.getConnectedCount() || 0) + (local?.presenting ? 1 : 0),
      projection: projection.serialize(),
      cues: JSON.stringify(state.cues) === givenCues ? 0 : state.cues.length,
      mappings: boundControls + (midi?.mappingCount || 0),
    }),
  });
  walkthrough = mountWalkthrough({
    guide,
    progress: firstRun,
    notify,
    name: () => account?.user.name || '',
    who: () => ({ signedIn: !!account, admin: !!account?.user.admin, owner: !signedInName(), bridge: bridge.available, simple: settings.get('ui.depth') === 'simple' }),
  });
  // The show that makes way is also kept as a checkpoint, so it is under Recent shows.
  const keepCurrent = async () => {
    if (state.cues.length || state.assets.length) await revisionsUi.checkpoint(true);
  };
  const openText = async (text) => {
    const rev = ++showRevision;
    await keepCurrent();
    return openShow(text, rev);
  };
  const room = () => ({ projection: projection.serialize(), network: { ...state.network }, resolution: state.resolution });
  mountLibraryWindow(openText, room);
  startWindow = mountStartWindow({
    settings,
    revisions,
    notify,
    openTour: () => walkthrough.open(),
    firstRun,
    showName: () => $('show-name').value.trim() || 'Studio session',
    hasPrevious: () => !$('recover').hidden,
    actions: {
      library: () => void setTimeout(() => libraryWindow.open()),
      blank: () => openText(JSON.stringify(blankShow(room()))),
      async starter(id) {
        if (!(await openText(JSON.stringify(starterShow(id, room()))))) return false;
        const { name, bpm } = STARTERS.find((s) => s.id === id);
        if (settings.get('tempo.source') === 'tap') settings.set('tempo.bpm', bpm);
        if (!state.playing) togglePlay();
        takeCue(0, 0);
        notify(name + ' is playing' + (state.blackout ? ', but blackout is on' : '') + '. Its cues are on the Cue list.');
      },
      async example(id) {
        const response = await fetch('examples/' + encodeURIComponent(id) + '.eidolarium.json');
        if (!response.ok) throw Error('The example show could not be loaded.');
        return openText(await response.text());
      },
      async recent(id) {
        const text = await revisions.text(id);
        await keepCurrent();
        return restoreRevision(text);
      },
      venue(id) {
        projection.restore(venueTemplate(id));
        if (mappingHistory.track(mappingState(projection.serialize()))) syncMappingUndo();
        outputSummary();
        changed();
        location.hash = '#mapping';
        notify('Applied the venue layout. Drag its surfaces to fit your room, or press Undo to go back.');
      },
      openFile: () => void $('show-file').click(),
      restorePrevious: () => void $('recover').click(),
    },
  });
  // A way in from the Projection page, beside the arrangement.
  const venues = document.createElement('button');
  venues.type = 'button';
  venues.id = 'venue-layouts';
  venues.className = 'secondary';
  venues.textContent = 'Venue layouts…';
  venues.title = 'Start from a mapping for a festival, club, arena, immersive room, stacked cubes, a building front or a hologram';
  venues.onclick = () => startWindow.open('venues');
  $('mapping-page').querySelector('.mp-layout-fields')?.append(venues);
}
// Waits for the account: the welcome differs for an administrator, and somebody
// whose show just came over from another browser is not new here.
async function welcome(accountShow) {
  const before = showRevision;
  await accountShow;
  if (showRevision === before && !document.getElementById('work-sync-bar') && !document.querySelector('dialog[open]') && cueIndex < 0) walkthrough.open({ welcome: true });
}
// What the help line knows beyond a control's own label.
const HELP_KEYS = { '#blackout': 'blackout', '#play': 'togglePlay', '#still': 'still', '#cue-next': 'nextCue', '#cue-cut': 'cutCue', '#cue-back': 'prevCue', '#open-output': 'openOutput' };
function mountHelp() {
  const items = new Map(SETTING_SECTIONS.flatMap((s) => s.items).map((item) => ['setting-' + item.key.replace('.', '-'), item.help]));
  mountHelpLine({
    settings,
    settingHelp: (el) => items.get(el.id) || '',
    shortcut(el) {
      const id = Object.entries(HELP_KEYS).find(([selector]) => el.matches(selector))?.[1];
      const code = id && settings.get('keys.enabled') && settings.get('keys.' + id);
      return code ? keyLabel(code) : '';
    },
  });
}
async function restore(raw, rev) {
  const show = await readShow(raw);
  if (rev !== showRevision) return false;
  applyShow(show);
  return true;
}
function applyShow(show) {
  const preset =
    show.factoryScenes.get(show.scene) || [...PRESETS, ...show.assets].find((p) => p.id === show.scene);
  animClock.reset();
  const deck = create(preset, show.resolution, show.controls);
  projection.restore(show.projection);
  mappingHistory.reset(mappingState(projection.serialize()));
  syncMappingUndo();
  factoryScenes = show.factoryScenes;
  mixer.take(deck, 0);
  outputCues.reset();
  thumbCache.clear();
  editor?.reset();
  workshop?.reconcile(show.assets);
  openTimeline = null;
  Object.assign(state, {
    assets: show.assets,
    cues: show.cues,
    timelines: show.timelines || [],
    scene: show.scene,
    controls: show.controls,
    resolution: show.resolution,
    fade: show.fade,
    cueOrder: show.cueOrder,
    clockOrigin: show.clockOrigin,
    network: show.network,
    clipGrid: show.clipGrid,
    notes: show.notes || [],
    audioTriggers: show.audioTriggers || validateTriggers(null),
    nowPlaying: show.nowPlaying || validateNowPlaying(null),
    surfaces: show.surfaces || validateSurfaces(null),
    sequencer: show.sequencer || validateSequencer(null),
    moves: show.moves || [],
    overlays: show.overlays || [],
    vote: show.vote || validateVote(null),
    phoneLights: show.phoneLights || validatePhoneLights(null),
    chatRules: show.chatRules || [],
    prompter: show.prompter || validatePrompter(null),
    timers: show.timers || [],
    sounds: show.sounds || validateSounds(null),
    captions: show.captions || validateCaptions(null),
    outputLists: show.outputLists || [],
    livePaint: show.livePaint || validateLivePaint(null),
    play: show.play || validatePlay(null),
    mediaCredits: show.mediaCredits || [],
    aiPictures: show.aiPictures || validateAiPictures(null),
    dataSources: show.dataSources || [],
    scripts: show.scripts || [],
    sceneParams: show.sceneParams || {},
    animations: show.animations || [],
    plan: show.plan,
    venue: show.venue || defaultVenue(),
    flow: show.flow,
    schedule: show.schedule,
  });
  scheduleUi?.render();
  triggersUi?.render();
  nowPlayingUi?.render();
  surfaceUi?.render();
  seqUi?.render();
  controlMoves.halt();
  movesUi?.render();
  overlaysUi?.render();
  guestsUi?.renderVote();
  guestsUi?.renderLights();
  chatUi?.renderRules();
  syncPrompter();
  syncCaptions();
  syncOutputLists();
  livePaint.clear();
  livePaintUi?.sync();
  play.clear();
  play.load();
  playUi?.sync();
  creditsUi?.render();
  aiPictures.armed = false;
  aiPictures.clear();
  aiPicturesUi?.render();
  sceneParamsUi?.render();
  planUi?.render();
  venueUi?.reload();
  openedShowScripts();
  notesUi?.render();
  showSceneNote();
  showOutputNotes();
  clipPlayer.sync(state.clipGrid);
  clipUi?.render();
  cueHistory.reset(cueDoc());
  syncUndo();
  $('show-name').value = show.name;
  showClock.restore();
  remote?.restore(show.network);
  syncName();
  $('scene-family').textContent = preset.family;
  $('scene-name').textContent = preset.name;
  $('resolution').value = state.resolution;
  workshop?.resize();
  $('fade').value = state.fade;
  $('cue-order').value = state.cueOrder;
  $('search').value = '';
  $('family').value = '';
  dirty = true;
  stopSequence();
  syncParameters();
  refreshFamilies();
  renderGallery();
  renderCues();
  outputSummary();
  perf?.sync();
  navigate();
  // Tells automation (tools/run-through.cjs) that another show is open now.
  document.documentElement.dataset.show = String(Number(document.documentElement.dataset.show || 0) + 1);
}
// ── Editing a show together (live-show.js) ──
// What to redraw when others changed one part of the show. Cues, scenes and the
// projection have more to them and are in takeShared().
const SHARED_PARTS = {
  name: (v) => {
    $('show-name').value = v;
    syncName();
  },
  fade: (v) => ($('fade').value = v),
  cueOrder: (v) => ($('cue-order').value = v),
  clockOrigin: () => showClock.restore(),
  clipGrid: () => (clipPlayer.sync(state.clipGrid), clipUi?.render()),
  notes: () => (notesUi?.render(), showSceneNote(), showOutputNotes()),
  audioTriggers: () => triggersUi?.render(),
  nowPlaying: () => nowPlayingUi?.render(),
  surfaces: () => surfaceUi?.render(),
  sequencer: () => seqUi?.render(),
  moves: () => movesUi?.render(),
  overlays: () => overlaysUi?.render(),
  vote: () => guestsUi?.renderVote(),
  phoneLights: () => guestsUi?.renderLights(),
  chatRules: () => chatUi?.renderRules(),
  prompter: () => syncPrompter(),
  timers: () => timersUi?.render(),
  sounds: () => soundsUi?.render(),
  captions: () => syncCaptions(),
  outputLists: () => syncOutputLists(),
  livePaint: () => livePaintUi?.sync(),
  play: () => (play.load(), playUi?.sync()),
  mediaCredits: () => creditsUi?.render(),
  aiPictures: () => aiPicturesUi?.render(),
  dataSources: () => (followSources(), dataUi?.render()),
  scripts: () => scriptsUi?.render(), // A script never starts because somebody else wrote it.
  sceneParams: () => sceneParamsUi?.render(),
  animations: () => sceneParamsUi?.render(),
  plan: () => planUi?.render(),
  venue: () => venueUi?.reload(),
  flow: () => flowUi?.render(),
  schedule: () => scheduleUi?.render(),
};
// Puts a version of this show that others changed in place without stopping the
// picture: only what differs from `before` is replaced, and the running cue goes
// on from its new place in the list (cueNow). False when the show moved on here.
async function takeShared(raw, cueMoved, before) {
  let cueNow = openTimeline ? (i) => i : cueMoved;
  const was = JSON.stringify(before);
  const old = JSON.parse(was);
  const known = new Map(state.assets.map((a) => [a.id, a]));
  const show = await readShow(JSON.stringify(raw), {
    reuse(asset) {
      const a = known.get(asset.id);
      return a && same(packAsset(a), asset) ? a : null;
    },
  });
  if (JSON.stringify(showObject()) !== was) return false;
  const keys = [...new Set([...Object.keys(old), ...Object.keys(raw)])].filter((k) => !same(old[k], raw[k]));
  const differs = (k) => keys.includes(k);
  // A part this studio does not know how to replace while running: open the show anew.
  if (keys.some((k) => !Object.hasOwn(SHARED_PARTS, k) && !['cues', 'timelines', 'assets', 'projection'].includes(k))) {
    applyShow(show);
    changed();
    return true;
  }
  for (const [id, scene] of show.factoryScenes) if (!factoryScenes.has(id)) factoryScenes.set(id, scene);
  if (differs('assets')) {
    const live = known.get(state.scene);
    state.assets = show.assets;
    for (const a of show.assets) if (known.get(a.id) !== a) thumbCache.delete(a.id);
    workshop?.reconcile(state.assets);
    const now = state.assets.find((a) => a.id === state.scene);
    if (live && !now) state.assets = [...state.assets, live]; // Still on screen here.
    else if (now && now !== live) {
      try {
        mixer.take(create(now, state.resolution, state.controls), 0);
      } catch (e) {
        notify(now.name + ' was changed and cannot be shown here. ' + e.message);
      }
    }
  }
  for (const k of keys) {
    if (k === 'name' || !Object.hasOwn(SHARED_PARTS, k)) continue;
    // What is switched on at this studio stays so.
    const armed = state[k]?.armed;
    state[k] = armed === undefined ? show[k] : { ...show[k], armed };
  }
  if (differs('projection')) {
    projection.restore(show.projection);
    mappingHistory.rebase(mappingState(projection.serialize()), merge3);
    syncMappingUndo();
    outputSummary();
  }
  const redraw = () => {
    if (differs('assets')) {
      refreshFamilies();
      renderGallery();
      sceneParamsUi?.render();
    }
    for (const k of keys) SHARED_PARTS[k]?.(show[k]);
    if (differs('cues') || differs('timelines') || differs('assets')) renderSharedCues(cueNow);
  };
  if (differs('cues') || differs('timelines')) {
    const list = state.cues;
    const inner = openTimeline?.id;
    useCueDoc({ cues: show.cues, timelines: show.timelines });
    // With a nested timeline open, places are places in that one.
    if (inner && openTimeline) cueNow = mergeCues(list, list, state.cues).fromMine;
    else if (inner) {
      stopSequence();
      cueNow = () => -1;
      notify('The timeline you had open was deleted by somebody else. This is the cue list.');
    }
    cueHistory.rebase(cueDoc(), merge3);
    syncUndo();
    if (cueIndex >= 0) {
      dropPrepared();
      cueNavigation = moveNavigation(cueNavigation, cueNow);
      if (comeBack?.cueIndex >= 0) comeBack.cueIndex = cueNow(comeBack.cueIndex);
      if (runStart) runStart.index = Math.max(0, cueNow(runStart.index));
      cueIndex = cueNow(cueIndex);
      if (cueIndex < 0) {
        stopSequence();
        notify('The running cue was removed by somebody else. Its look stays on screen; the list has stopped.');
      }
    }
  }
  keepUsedFactoryScenes();
  keepFocus(redraw);
  laid = null;
  dirty = true;
  changed();
  return true;
}
// The cue list drawn anew, with the open cue panels and the field in use as they were.
function renderSharedCues(cueNow) {
  const rows = [...$('cue-list').children];
  const open = rows.flatMap((row, i) => (row.querySelector('.cue-opts:not([hidden])') ? [cueNow(i)] : []));
  const fields = (row) => [...(row?.querySelectorAll('input, select, textarea, button') || [])];
  const at = rows.findIndex((row) => row.contains(document.activeElement)),
    nth = fields(rows[at]).indexOf(document.activeElement);
  keepFocus(
    () => {
      renderCues();
      for (const i of open) $('cue-list').children[i]?.querySelector('[aria-controls^="cue-opts-"]')?.click();
    },
    { find: () => (at < 0 ? null : fields($('cue-list').children[cueNow(at)])[nth]) },
  );
}
// A look somebody shared as a link (look-link.js).
async function openLookLink() {
  const link = location.hash;
  history.replaceState(null, '', '#stage');
  navigate();
  try {
    const doc = await readLook(link);
    if (!(await askToAdd(doc))) return;
    await loadPreset(new File([JSON.stringify(doc)], 'look.eidolart'), showRevision);
  } catch (e) {
    notify(e.message);
  }
}
// What the window "Breed looks" needs of the studio (breed-ui.js).
const breeding = (edit) => ({
  async keep(name, model, live) {
    const rev = showRevision,
      entry = await imported({ kind: 'artwork', id: 'user-' + studioId(), name: name.slice(0, 96), source: JSON.stringify(model) });
    if (rev === showRevision) commitAsset(entry, { live });
  },
  edit,
  partners: () => state.assets.filter((s) => s.kind !== 'library').map((s) => ({ name: s.name, model: () => sceneToArtwork(s) })),
  notify,
});
async function breedScene() {
  const scene = sceneById(state.scene);
  if (!scene) return;
  try {
    const model = await sceneToArtwork(scene);
    if (model.layers.every((l) => l.engine === 'library')) return notify('The built-in scenes have no settings to vary. Choose a preset or one of your own looks.');
    const { openBreeder } = await import('./breed-ui.js');
    openBreeder({ name: scene.name, model }, breeding(null));
  } catch (e) {
    notify(e.message);
  }
}
async function loadPreset(file, rev) {
  const ext = file.name.split('.').pop().toLowerCase();
  let kind = {
    milk: 'milk',
    milk2: 'milk2',
    flame: 'flame',
    xml: 'flame',
    fs: 'shader',
    frag: 'shader',
    json: 'artwork',
    eidolart: 'artwork',
    prismart: 'artwork',
  }[ext];
  if (!kind) throw new Error('Choose an Eidolarium artwork, MilkDrop, flame XML, ISF fragment or Shadertoy file.');
  const sizeLimit =
    kind === 'artwork' ? MAX_SHOW * 2 : kind === 'milk2' ? MAX_FILE * 2 + 32000 : MAX_FILE;
  if (file.size > sizeLimit) throw new Error('Preset exceeds the source size limit.');
  if (state.assets.length >= 64) throw new Error('A show can contain up to 64 imported scenes.');
  const raw = await file.text();
  // Shadertoy code in a .fs/.frag file, or a Shadertoy JSON export (with buffers),
  // becomes an ISF shader scene.
  const toy = (kind === 'shader' || kind === 'artwork') && isShadertoy(raw);
  if (toy) kind = 'shader';
  const asset = {
    kind,
    source: kind === 'shader' ? toIsf(raw) : raw,
    id: 'user-' + studioId(),
    name:
      (toy && String(shadertoyJson(raw)?.info?.name || '').slice(0, 96)) ||
      file.name.replace(/\.[^.]+$/, '').slice(0, 96) ||
      'Imported preset',
  };
  let entry;
  const asArtwork = async (model) =>
    imported({ ...asset, kind: 'artwork', source: JSON.stringify(model) });
  const relink = async (doc) => {
    if (rev !== showRevision) return;
    const opened = await workshop.relinkDocument(doc, () => rev === showRevision);
    if (opened && rev === showRevision) {
      location.hash = 'workshop';
      notify('Opened ' + doc.name + ' in the Workshop. Relink its shader images to preview or take live.');
    }
  };
  if (kind === 'artwork') {
    const doc = validateArtworkDocument(JSON.parse(raw));
    try {
      entry = await imported({ ...asset, name: doc.name, source: JSON.stringify(doc.model) });
    } catch (e) {
      if (e.code !== 'EIDOLARIUM_MISSING_MILK_TEXTURES') throw e;
      return relink(doc);
    }
  } else if (kind === 'milk' || kind === 'milk2') {
    const { namedTextureRefs } = await import('./milk-textures.js');
    const model =
      kind === 'milk2' || namedTextureRefs(raw).length ? await sceneToArtwork(asset) : null;
    if (model && model.layers[0].settings.decks.some((d) => namedTextureRefs(d.source).length))
      return relink({ format: 'eidolarium-artwork', version: 1, name: asset.name, model });
    entry = model ? await asArtwork(model) : await imported(asset);
  } else if (kind === 'shader' || (kind === 'flame' && /<jwf-flame[\s>]/i.test(raw)))
    entry = await asArtwork(await sceneToArtwork(asset));
  else entry = await imported(asset);
  if (rev !== showRevision) return;
  commitAsset(entry);
  // What came through from the other tool; anything that differs opens the report.
  const report = toy ? shadertoyReport(raw) : kind === 'shader' && shaderOrigin(raw) ? null : importReport(kind, raw);
  notify(
    'Imported ' +
      entry.name +
      '.' +
      (report
        ? ' ' + reportSummary(report)
        : entry.descriptor.warnings?.length
          ? ' ' + entry.descriptor.warnings.join(' ')
          : ''),
  );
  if (report && (report.changed.length || report.dropped.length)) showImportReport(entry.name, report);
}
function commitAsset(entry, { live = true, thumbnail } = {}) {
  if (entry.source.length > (entry.kind === 'artwork' ? MAX_SHOW : MAX_FILE))
    throw new Error('Scene exceeds its file size limit.');
  const index = state.assets.findIndex((s) => s.id === entry.id);
  if (index < 0 && state.assets.length >= 64)
    throw new Error('A show can contain up to 64 imported scenes.');
  const updated = [...state.assets];
  if (index < 0) updated.push(entry);
  else updated[index] = entry;
  const packed = showObject();
  packed.assets = updated.map(packAsset);
  if (new Blob([JSON.stringify(packed)]).size > MAX_SHOW)
    throw new Error('Adding this preset would exceed the 8 MiB show limit.');
  if (live) selectScene(entry);
  state.assets = updated;
  // Taking it live drew the panel before the scene was in the show.
  sceneParamsUi?.render();
  if (thumbnail) thumbCache.set(entry.id, thumbnail);
  else thumbCache.delete(entry.id);
  if (live) stopSequence();
  changed();
  $('search').value = '';
  $('family').value = '';
  refreshFamilies();
  renderGallery();
  renderCues();
  editor?.refresh();
  workshop?.refresh();
}
function bindFile(input, fn) {
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const rev = ++showRevision;
    try {
      await fn(file, rev);
    } catch (e) {
      if (rev === showRevision) notify(e.message);
    }
  });
}
function clockString(t) {
  const n = Math.floor(t);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
}
const meters = $('meter').getContext('2d');
function levelMeter(level) {
  const theme = getComputedStyle(document.documentElement);
  const [high, on, off] = ['--accent', '--green', '--line'].map((name) => theme.getPropertyValue(name));
  meters.clearRect(0, 0, 88, 16);
  for (let i = 0; i < 18; i++) {
    meters.fillStyle = i / 18 < level ? (i > 14 ? high : on) : off;
    meters.fillRect(i * 5, 4, 3, 8);
  }
}
function bind() {
  // The skip link must not change the address: the hash picks the page.
  document.querySelector('.skip-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('main')?.focus();
  });
  $('show-name').oninput = () => {
    syncName();
    changed();
  };
  $('show-name').onblur = () => {
    if (!$('show-name').value.trim()) $('show-name').value = 'Studio session';
    syncName();
    changed();
  };
  $('play').onclick = togglePlay;
  $('blackout').onclick = blackout;
  $('open-output').onclick = () => projection.openSelected();
  $('reset-controls').onclick = () => {
    state.controls = { ...DEFAULTS };
    mixer.active.controls = { ...DEFAULTS };
    dirty = true;
    syncParameters();
    changed();
  };
  $('still').onclick = () => {
    const format = settings.get('capture.stillFormat');
    preview.toBlob(
      (b) => {
        if (b)
          download(
            b,
            captureName() + ' - ' + clockString(time).replace(/:/g, '-') + '.' + (format === 'jpeg' ? 'jpg' : format),
          );
      },
      'image/' + format,
      settings.get('capture.stillQuality'),
    );
  };
  $('search').oninput = renderGallery;
  $('family').onchange = renderGallery;
  $('resolution').onchange = () => {
    const next = $('resolution').value;
    try {
      const deck = create(sceneById(state.scene), next, state.controls);
      mixer.take(deck, 0);
      state.resolution = next;
      workshop?.resize();
      dirty = true;
      changed();
    } catch (e) {
      $('resolution').value = state.resolution;
      workshop?.resize();
      notify(e.message);
    }
  };
  $('cue-undo').onclick = () => stepCueHistory(-1);
  $('cue-redo').onclick = () => stepCueHistory(1);
  // Ctrl+Z / Ctrl+Shift+Z (Cmd on a Mac) on the Cue list page, outside text fields.
  window.addEventListener('keydown', (e) => {
    // The Live stage and Settings undo control changes (scene controls, macros,
    // master look, settings); the editors keep their own text undo.
    const page = !$('cues-page').hidden
      ? stepCueHistory
      : !$('mapping-page').hidden
        ? stepMappingHistory
        : !$('stage-page').hidden || !$('settings-page').hidden
          ? (direction) => (direction < 0 ? controlHistory.undo() : controlHistory.redo())
          : null;
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !page || typingTarget(e.target)) return;
    const redo = (e.code === 'KeyZ' && e.shiftKey) || (e.code === 'KeyY' && !e.shiftKey);
    if (!redo && !(e.code === 'KeyZ' && !e.shiftKey)) return;
    e.preventDefault();
    page(redo ? 1 : -1);
  });
  $('show-lock').onclick = () => {
    setShowLock(!showLocked);
    notify(showLocked ? 'Show locked: cues run but cannot be changed.' : 'Show unlocked.');
  };
  $('rehearse').onchange = () => {
    rehearsing = $('rehearse').checked;
    renderRehearsal();
  };
  $('rehearsal-clear').onclick = () => {
    rehearsal.reset();
    renderRehearsal();
  };
  $('rehearsal-csv').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rehearsal.csv()], { type: 'text/csv' }));
    a.download = ($('show-name').value || 'show').replace(/[^\w -]+/g, '') + ' rehearsal.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('add-cue').onclick = () => {
    if (state.cues.length >= 256) return notify('The cue list holds up to 256 entries.');
    state.cues.push({ scene: state.scene, seconds: settings.get('defaults.cueSeconds'), controls: { ...state.controls } });
    renderCues();
    changed();
  };
  $('import-markers').onclick = () => {
    if (cueIndex >= 0 && state.playing) return notify('Stop the cue list before importing markers.');
    $('import-markers-file').value = '';
    $('import-markers-file').click();
  };
  $('import-slides').onclick = () => {
    $('import-slides-file').value = '';
    $('import-slides-file').click();
  };
  $('import-slides-file').onchange = () => addSlides($('import-slides-file').files[0]);
  $('import-markers-file').onchange = async () => {
    const file = $('import-markers-file').files[0];
    if (!file) return;
    try {
      if (/\.(csv|tsv|txt)$/i.test(file.name)) {
        const text = await file.text();
        if (isCueSheet(text)) return importCueSheet(text);
      }
      // Timecode frames in a marker list are read at 30 fps.
      const { markers, source, detail } = await readMarkerFile(file, 30);
      const cues = carryLanes(state.cues, cuesFromMarkers(state.cues, markers, { fallbackScene: state.scene }));
      state.cues = cues;
      renderCues();
      changed();
      notify(
        'Imported ' + markers.length + ' marker' + (markers.length === 1 ? '' : 's') + ' from ' + source + (detail ? ' (' + detail + ')' : '') +
          ': the cue list now has ' + cues.length + ' cues timed to the song. Undo brings back the old list.',
      );
    } catch (e) {
      notify('Marker import: ' + e.message);
    }
  };
  $('sequence').onclick = () => {
    try {
      if (cueIndex >= 0) stopSequence();
      else if (state.cues.length) {
        if (!state.playing) togglePlay();
        stepCue(1, state.fade, { manual: true });
      }
    } catch (e) {
      notify(e.message);
    }
  };
  for (const [id, direction] of [['cue-next', 1], ['cue-cut', 1], ['cue-back', -1]]) {
    $(id).onclick = () => {
      try {
        if (!state.playing) togglePlay();
        stepCue(direction, id === 'cue-cut' ? 0 : state.fade, { manual: true, immediate: id === 'cue-cut' });
      } catch (e) {
        notify(e.message);
      }
    };
  }
  $('cue-hold').onclick = () => {
    showClock.disarm();
    cueHeld = !cueHeld;
    if (!cueHeld) markHeld = flowHeld = false;
    syncSequence();
  };
  $('save-cue-sheet').onclick = () => {
    const csv = cueCsv(state.cues, { sceneName: (id) => sceneById(id)?.name || '', starts: cueStarts(state.cues).starts, timecode: cueTimecode });
    download(new Blob(['\uFEFF' + csv], { type: 'text/csv' }), ($('show-name').value || 'show').replace(/[^\w -]+/g, '') + ' cues.csv');
  };
  $('cue-order').onchange = () => {
    state.cueOrder = $('cue-order').value;
    cueNavigation = startNavigation(cueIndex);
    syncSequence();
    changed();
  };
  $('fade').onchange = () => {
    const value = Number($('fade').value);
    if (FADES.includes(value)) {
      state.fade = value;
      changed();
    }
  };
  $('import').onclick = () => $('preset-file').click();
  bindFile($('preset-file'), loadPreset);
  $('save').onclick = () => exportShow().catch((e) => notify('Export failed. ' + e.message));
  $('cue-example').onclick = () => startWindow?.open('starters');
  $('start-open').onclick = () => startWindow?.open();
  $('open').onclick = () => $('show-file').click();
  bindFile($('show-file'), async (file, rev) => {
    if (await isZip(file)) return openPackage(file, rev);
    if (file.size > MAX_SHOW) throw new Error('Maximum show file size is 8 MiB.');
    await openShow(await file.text(), rev);
  });
  accountReady = mountAccount({
    showText: () => JSON.stringify(showObject()),
    showName: () => $('show-name').value.trim() || 'Studio session',
    async openText(text) {
      const rev = ++showRevision;
      try {
        return await openShow(text, rev);
      } catch (e) {
        if (rev === showRevision) notify('The show could not be opened. ' + e.message);
        return false;
      }
    },
    notify,
    legacyText() {
      if (storageKey === LEGACY_SHOW_KEY) return null;
      try {
        return localStorage.getItem(LEGACY_SHOW_KEY);
      } catch {
        return null;
      }
    },
    working: {
      key: storageKey,
      // When browser storage is full, the account still gets the show.
      savedText: () => (titleStatus.status === 'failed' ? JSON.stringify(showObject()) : autosave.saved),
      async open(text) {
        try {
          return await openShow(text, ++showRevision);
        } catch (e) {
          notify('The show from your account could not be opened. ' + e.message);
          return false;
        }
      },
    },
    live: { show: showObject, take: takeShared, uploading, announce, playMidi: (bytes) => midi?.replay(bytes) },
  }).then((mounted) => (account = mounted));
  revisions = createRevisions({ store: snapshotStore, key: personalKey('eidolarium.revisions.v1') });
  const restoreRevision = async (text) => {
    const rev = ++showRevision;
    try {
      return await openShow(text, rev);
    } catch (e) {
      if (rev === showRevision) notify('The revision could not be opened. ' + e.message);
      return false;
    }
  };
  const revisionsUi = mountRevisions({
    button: $('revisions-open'),
    revisions,
    showText: () => JSON.stringify(showObject()),
    showName: () => $('show-name').value.trim() || 'Studio session',
    restore: restoreRevision,
    notify,
    settings,
  });
  mountStart(revisions, revisionsUi, restoreRevision);
  $('recover').onclick = async () => {
    const copy = autosave.recovery();
    if (!copy) return syncRecovery();
    const rev = ++showRevision;
    try {
      const raw = copy.raw ?? (await autosave.recoveryText(copy));
      if (raw == null) throw new Error('The copy is no longer in browser storage.');
      await openShow(raw, rev, copy);
    } catch (e) {
      if (rev === showRevision) notify('The previous show could not be opened. ' + e.message);
    }
  };
  const audioSource = $('audio-source');
  let refreshingNdi = false;
  async function refreshNdiAudio() {
    if (refreshingNdi) return;
    refreshingNdi = true;
    // OMT sources share the list; the launcher tells them apart by the word in front.
    const [names, shared] = await Promise.all([listNdiSources(), listShareSources()]);
    names.push(...shared.filter((s) => s.startsWith('omt:')));
    refreshingNdi = false;
    const selected = audioSource.value;
    if (isNdiChoice(selected)) names.push(selected.slice(NDI_PREFIX.length));
    const group = $('audio-ndi-sources');
    const unique = [...new Set(names)];
    if (unique.join('\n') !== [...group.children].map((option) => option.value.slice(NDI_PREFIX.length)).join('\n'))
      group.replaceChildren(...unique.map((name) => new Option(name.replace(/^omt:/, 'OMT: '), ndiChoice(name))));
    group.hidden = !unique.length;
    audioSource.value = selected;
  }
  // Asking joins the Link session, and the first channels take a moment to arrive.
  let refreshingLink = false;
  async function refreshLinkAudio() {
    if (refreshingLink) return;
    refreshingLink = true;
    for (let i = 0; i < 6; i++) {
      const names = await listLinkChannels();
      if (!names) break; // No launcher.
      const selected = audioSource.value;
      if (selected.startsWith(LINK_PREFIX)) names.push(selected.slice(LINK_PREFIX.length));
      const group = $('audio-link-sources'),
        unique = [...new Set(names)];
      if (unique.join('\n') !== [...group.children].map((option) => option.text).join('\n'))
        group.replaceChildren(...unique.map((name) => new Option(name, linkChoice(name))));
      group.hidden = !unique.length;
      audioSource.value = selected;
      await new Promise((r) => setTimeout(r, 500));
    }
    refreshingLink = false;
  }
  audioSource.addEventListener('focus', refreshLinkAudio);
  audioSource.addEventListener('pointerdown', refreshLinkAudio);
  audioSource.addEventListener('focus', refreshNdiAudio);
  audioSource.addEventListener('pointerdown', refreshNdiAudio);
  refreshNdiAudio();
  // Audio failover: a silent live input hands over to the backup, with a note
  // beside the source menu and a button to go back.
  const failNote = document.createElement('p');
  failNote.id = 'audio-failover';
  failNote.className = 'failover-note';
  failNote.setAttribute('role', 'status');
  failNote.hidden = true;
  (audioSource.closest('label') || audioSource).after(failNote);
  const sourceText = (value) => [...audioSource.options].find((o) => o.value === value)?.text || value;
  audioFailover = async (backup) => {
    const from = audioSource.value;
    audioSource.value = backup;
    await audioSource.onchange();
    if (audioSource.value !== backup) return;
    const when = new Date().toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' });
    failNote.textContent = sourceText(from) + ' went silent at ' + when + '. Now on ' + sourceText(backup) + '. ';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'text-button';
    back.id = 'audio-failover-back';
    back.textContent = 'Back to ' + sourceText(from);
    back.onclick = async () => {
      audioSource.value = from;
      await audioSource.onchange();
    };
    failNote.append(back);
    failNote.hidden = false;
    notify('Audio input was silent: switched to ' + sourceText(backup) + '.');
  };
  onVideoFailover(({ to, ok, error }) => {
    if (ok) notify('Live video dropped: switched to the backup input.');
    else if (to) notify('Live video dropped and the backup could not start. ' + (error || ''));
    else notify('Live video dropped. Choose a backup beside the live video source to switch automatically.');
  });
  audioSource.onchange = async () => {
    failNote.hidden = true;
    const next = audioSource.value;
    if (next === 'audiotheca') {
      $('audiotheca-input').open = true;
      syncInput();
      return;
    }
    if (next === 'track') {
      syncInput();
      $('audio-file').click();
      return;
    }
    if (next === 'url') {
      $('audio-url-input').hidden = false;
      try {
        $('audio-url').value ||= localStorage.getItem('eidolarium.audio-url.v1') || '';
      } catch {}
      $('audio-url').focus();
      return;
    }
    try {
      if (isNdiChoice(next)) await signal.useNdi(next.slice(NDI_PREFIX.length));
      else if (next.startsWith(LINK_PREFIX)) await signal.useLink(next.slice(LINK_PREFIX.length));
      else if (next === 'mic') await signal.useMic(settings.get('audio.device'));
      else if (next === 'desktop') await signal.useDesktop();
      else if (next === 'system') {
        if (await signal.useSystem()) notify('Listening to shared audio.');
      } else {
        signal.set(next);
        if (next === 'test') notify('Test signal: a 24 s loop of kick, then snare, then hats, a frequency sweep, a full groove and 4 s of silence.');
      }
    } catch (e) {
      notify('Audio input: ' + e.message);
    }
    syncInput();
    dirty = true;
  };
  // A screen or tab capture started as live video brings its tab's sound along
  // when the picker's audio checkbox was on, so the show reacts to that audio.
  onSharedAudio(async (next, previous) => {
    if (!next) {
      if (signal.releaseShared(previous)) syncInput();
      return;
    }
    try {
      if (await signal.useShared(next)) notify('Listening to the shared tab audio.');
    } catch (e) {
      notify('Audio input: ' + e.message);
    }
    syncInput();
    dirty = true;
  });
  mountAudiothecaInput($('audiotheca-input'), signal, syncInput);
  $('audio-url-input').onsubmit = async (e) => {
    e.preventDefault();
    const link = $('audio-url').value.trim();
    try {
      await signal.useUrl(link);
      try {
        localStorage.setItem('eidolarium.audio-url.v1', link);
      } catch {}
      notify('Listening to the stream.');
    } catch (err) {
      notify('Audio input: ' + err.message);
    }
    syncInput();
    dirty = true;
  };
  $('show-preflight-check').onclick = checkShow;
  $('show-preflight-grid').onclick = () => {
    projection.setGrid(!projection.getSummary().grid);
    outputSummary();
  };
  $('replace-track').onclick = () => $('audio-file').click();
  $('audio-file').onchange = async () => {
    const f = $('audio-file').files[0];
    $('audio-file').value = '';
    if (!f) return;
    try {
      // A later source choice supersedes this file; only announce the track still selected.
      if (await signal.useTrack(f)) {
        notify('Playing ' + f.name + '.');
        void songSplit?.track(f);
        Promise.all([trackOfFile(f), coverOfFile(f)]).then(([track, cover]) => signal.mode === 'track' && nowPlayingUi?.announce({ ...track, cover }));
      }
    } catch (e) {
      notify('Audio file: ' + e.message);
    }
    syncInput();
    dirty = true;
  };
  songSplit = mountSongSplit({
    host: $('song-split-host'),
    settings,
    bridge: { post: (...args) => bridge.post(...args) },
    decode: (data) => signal.decode(data),
    give(levels, name) {
      signal.putStems(levels, name);
      syncStems();
    },
    async save(blob, name) {
      download(blob, name);
      await new Promise((resolve) => setTimeout(resolve, 250));
    },
    notify,
  });
  $('add-stems').onclick = () => $('stem-files').click();
  $('clear-stems').onclick = () => {
    signal.clearStems();
    syncStems();
  };
  $('stem-files').onchange = async () => {
    const files = [...$('stem-files').files];
    $('stem-files').value = '';
    if (!files.length) return;
    $('stems-status').textContent = 'Reading stems…';
    try {
      const problems = await signal.addStems(files);
      if (problems.length) notify('Stems: ' + problems.join('; ') + '.');
    } catch (e) {
      notify('Stems: ' + e.message);
    }
    syncStems();
  };
  // Keyboard shortcuts are configurable and handled in local-stage.js.
  window.addEventListener('hashchange', () => (isLookLink(location.hash) ? openLookLink() : isItemLink(location.hash) ? openItemLink() : navigate()));
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key.startsWith(storageKey + ':')) syncRecovery();
    if (
      (e.key === null || e.key === storageKey + ':meta') &&
      !savedElsewhereNoted &&
      autosave.changedElsewhere()
    ) {
      savedElsewhereNoted = true;
      notify('This show was saved from another tab. Reload to see those changes here.');
    }
    if (e.key === SETTINGS_KEY && e.newValue) settings.adopt(e.newValue);
    if (e.key === MARKS_KEY && e.newValue) marks.adopt(e.newValue);
  });
  // Settings are kept apart from the show, but undone with it.
  document.addEventListener('change', () => undoStore.touch());
  window.addEventListener('pagehide', (e) => {
    saveLive(true);
    if (!e.persisted) {
      lights?.dispose();
      laser?.stop();
      persist();
      undoStore.close();
      ltcInput?.stop();
      timecodeOut.dispose();
      cueSounds.dispose();
      playLog.end();
      signal.dispose();
      mixer.dispose();
      remote?.dispose();
      workshop?.dispose();
      recording?.dispose();
      replay?.dispose();
      obs.close();
      streamOut?.dispose();
      presetBrowser?.dispose();
      midi?.dispose();
      local?.dispose();
      perf?.dispose();
      settings.flush();
      presence.stop();
      frameClock.dispose();
    }
  });
}
let last = 0,
  meterAge = 0,
  frameAge = 0,
  frameCount = 0;
// Auto tempo: feed the audio energy every frame, re-estimate once a second.
function followTempo(stamp, a) {
  if (!audioTempoActive(settings.get('tempo.source'), settings.get('tempo.detect')) || !state.playing) {
    if (tempoCheck) {
      tempoDetector.reset();
      tempoCheck = 0;
      local.tempoInfo?.('');
    }
    return;
  }
  tempoDetector.push(stamp / 1000, a);
  if (stamp - tempoCheck < 1000) return;
  tempoCheck = stamp;
  const r = tempoDetector.estimate();
  local.tempoInfo?.(tempoSummary(r));
  if (!r.bpm || r.confidence < settings.get('tempo.detectConfidence')) return;
  if (Math.abs(r.bpm - settings.get('tempo.bpm')) >= 0.5) settings.set('tempo.bpm', Math.round(r.bpm * 2) / 2);
  local.alignBeat(r.beatAt * 1000);
  local.sync();
}
function saveLive(clean = false) {
  try {
    localStorage.setItem(
      LIVE_KEY,
      JSON.stringify({
        clean,
        at: Date.now(),
        show: $('show-name').value,
        scene: state.scene,
        cueIndex: openTimeline ? -1 : cueIndex, // A timeline open for editing is closed after a restart.
        cueElapsed,
        cueHeld,
        // An interlude is not repeated: a restart goes on with the cue it interrupted.
        back: comeBack?.cueIndex >= 0 ? { cueIndex: comeBack.cueIndex, cueElapsed: comeBack.elapsed, cueHeld: comeBack.held } : undefined,
        playing: state.playing,
        blackout: state.blackout,
      }),
    );
  } catch {}
}
// After a crash (no clean exit within the last 15 minutes) go back on air where
// the show was: same cue and time in it, same play and blackout state.
function resumeAfterCrash() {
  let live;
  try {
    live = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null');
  } catch {}
  if (live?.back) Object.assign(live, live.back);
  if (!live || live.clean || Date.now() - live.at > 15 * 60 * 1000) return;
  if (live.show !== $('show-name').value || !settings.get('startup.resume') || presence.others()) return;
  try {
    if (Number.isInteger(live.cueIndex) && live.cueIndex >= 0 && state.cues[live.cueIndex]) {
      takeCueAt(Number(live.cueElapsed) || 0, live.cueIndex, 0);
      cueElapsed = Math.max(0, Math.min(Number(live.cueElapsed) || 0, state.cues[live.cueIndex].seconds - 0.5));
      cueHeld = !!live.cueHeld;
      syncSequence();
    } else {
      const scene = sceneById(live.scene);
      if (scene && scene.id !== state.scene) selectScene(scene, state.controls, 0);
    }
    if (!!live.blackout !== state.blackout) blackout();
    if (!!live.playing !== state.playing) togglePlay();
    notify('Eidolarium closed unexpectedly. Resumed ' + (live.cueIndex >= 0 ? 'cue ' + (live.cueIndex + 1) : 'the live scene') + ' where it was.');
    return true;
  } catch (e) {
    notify('Could not resume after the unexpected close. ' + e.message);
  }
}
// Everything that follows the program picture each frame. A fault in one of
// these (a projector window, the lights, a controller, the recorder) is reported
// once and that part is retried after a pause, while the program and the other
// parts keep running: only a fault in the program itself pauses the show.
let frameWork = 0,
  owed = 0; // Seconds of transition the single outputs have not drawn yet.
const sideParts = [
  ['The performance display', (stamp) => hud?.frame(stamp, frameWork)],
  ['The gamepad', () => gamepad?.poll()],
  ['Local outputs', (stamp) => local.renderOutputs(stamp)],
  ['Cues for single outputs', () => {
    if (!local.frozen) {
      if (state.playing) outputLists.tick(owed, mappingBeat());
      outputCues.render(time, owed, lastAudio);
    }
    owed = 0;
  }],
  ['The playing pad', () => state.play.armed && playUi?.frame()],
  ['The paint pad', () => state.livePaint.armed && livePaintUi?.frame()],
  ['Projection outputs', () => projection.renderFrame()],
  ['Network outputs', () => remote?.renderFrame()],
  ['The second picture', (stamp) => {
    if (secondWanted()) second.draw(stamp);
    second?.finishClean();
    secondUi?.paint(stamp);
  }],
  ['Recording', () => recording?.render()],
  ['Files of their own', (stamp) => partRecorder?.frame(stamp)],
  ['The last seconds', () => replay?.render()],
  ['Live streaming', (stamp) => {
    streamOut?.frame(stamp);
    tallOut?.frame(stamp);
  }],
  ['Video sharing', (stamp) => videoShare?.frame(stamp)],
  // A backup in waiting leaves the lights to the lead.
  ['The laser', (stamp) => laser?.frame(stamp)],
  ['Lights', () => linked?.dark || lights?.frame(performance.now())],
  ['Body tracking', (stamp) => body?.tick(stamp)],
].map(([name, run]) => ({ name, run, wait: 0, retryAt: 0 }));
function runSideParts(stamp) {
  for (const part of sideParts) {
    if (stamp < part.retryAt) continue;
    try {
      part.run(stamp);
      part.wait = 0;
    } catch (e) {
      if (!part.wait) notify(part.name + ' hit an error and will be retried. The show keeps playing. ' + (e?.message || ''));
      part.wait = Math.min(30000, (part.wait || 1000) * 2);
      part.retryAt = stamp + part.wait;
    }
  }
}
// A scene that throws while drawing no longer pauses the show. In a running
// cue sequence the next cue is taken at once; otherwise the program holds the
// last good picture until another scene is chosen. If every cue in a row
// fails, the sequence stops on the last picture instead of spinning.
function sceneFailed(scene, error) {
  const name = scene?.name || 'A scene';
  const reason = error?.message ? ' (' + error.message + ')' : '';
  failedInRow++;
  if (cueIndex >= 0 && state.playing && state.cues.length > 1 && failedInRow < state.cues.length) {
    skipFailedCue = true;
    notify(name + ' could not be drawn' + reason + '. Skipped to the next cue; the show keeps playing.');
  } else {
    if (cueIndex >= 0) stopSequence();
    notify(name + ' could not be drawn' + reason + '. Holding the last picture; choose another scene.');
  }
}
function animate(stamp) {
  const rawDelta = last ? Math.max(0, (stamp - last) / 1000) : 0;
  last = stamp;
  // A hidden/throttled control window resumes the active cue instead of skipping the show.
  const dt = state.playing ? Math.min(document.hidden ? 0.25 : 5, rawDelta) : 0;
  // Speed changes how fast visuals evolve; cue hold times and crossfades stay in real seconds.
  perf.tick(stamp);
  time += dt * local.speed();
  meterAge += rawDelta;
  frameAge += rawDelta;
  frameCount++;
  if (frameAge >= 1) {
    outputSummary();
    $('fps').textContent =
      state.playing && settings.get('ui.showFps') ? Math.round(frameCount / frameAge) + ' fps' : '';
    frameAge = 0;
    frameCount = 0;
  }
  try {
    soundTick(dt);
    if (cueIndex >= 0 && state.playing && !cueHeld && !showClock.following) {
      if (!takes.pending && shouldAdvance(state.cues[cueIndex], cueElapsed, cueFadeSeconds)) cueDone();
    }
    nestTick();
    flowTick(dt, stamp);
    const workStart = performance.now();
    if (state.playing) takes.tick(stamp);
    const a = signal.sample(time);
    // The words that are sung now, for faces that sing.
    const singing = karaoke?.phase === 'sing' && karaoke.now?.voices.length ? karaoke.view() : null,
      words = singing?.voices?.length ? null : textUi?.sung;
    a.sung = singing?.voices?.length ? singing.voices.map((voice) => ({ lines: voice.lines, t: singing.time })) : words ? [words] : null;
    lastAudio = a;
    soundSender?.tick(a, stamp);
    controlMoves.tick();
    runAudioTriggers(a, stamp);
    phoneLights.tick(performance.now());
    runLiveData(a, stamp);
    perf.hear(a);
    textUi?.tick();
    if (soundsUi?.tick(performance.now())) dirty = true;
    followTempo(stamp, a);
    if ((state.playing || dirty) && local.shouldRender(stamp)) {
      // Freeze holds the last composite; blackout and the master look still apply to it.
      // LFOs modulate the live deck's controls without changing the saved values.
      const live = perf.controls(state.controls);
      if (live) {
        mixer.active.controls = live;
        modulated = true;
      } else if (modulated) {
        mixer.active.controls = { ...state.controls };
        modulated = false;
      }
      const dark = state.blackout || Boolean(linked?.dark);
      if (local.frozen) mixer.display(dark);
      else mixer.render(time, dt, a, dark);
      owed += dt;
      perf.composite(time, a, dark, local.frozen, stamp);
      clipPlayer.setFrozen(local.frozen);
      clipPlayer.draw(preview, state.clipGrid, { black: dark, now: stamp });
      masterFx?.apply(dark, time, a);
      local.postProcess(dark);
      perf.limit(dark, stamp);
      dirty = false;
    }
    if (skipFailedCue) {
      skipFailedCue = false;
      stepCue(1, 0, { immediate: true });
    } else if (failedInRow && !mixer.active?.failed && (cueIndex < 0 || cueElapsed > 1)) failedInRow = 0;
    frameWork = performance.now() - workStart;
    runSideParts(stamp);
    surfaceUi?.paint(stamp, bridgeState);
    if (meterAge > 0.12) {
      warmNextCue();
      if (stamp - liveSavedAt > 2000) {
        liveSavedAt = stamp;
        saveLive();
      }
      showClock.tick(stamp);
      levelMeter(a.level);
      const heard = toneWords(),
        text = [heard.chord && 'Chord ' + heard.chord, heard.key && 'Key ' + heard.key + ' (' + heard.camelot + ')', heard.mood && 'Mood ' + heard.mood.toLowerCase()].filter(Boolean).join(' · ');
      if ($('tones-heard').textContent !== text) $('tones-heard').textContent = text;
      $('tones-heard').hidden = !text;
      if (lastAudioMode !== signal.mode) {
        lastAudioMode = signal.mode;
        lastAudioSignal = -Infinity;
      }
      if (a.level > 0.012) lastAudioSignal = performance.now();
      if (silenceWatch.observe(signal.mode, a.level, performance.now(), settings.get('failover.audioSeconds'), settings.get('failover.audio')))
        audioFailover?.(settings.get('failover.audio'));
      $('clock').textContent = clockString(time);
      updateCountdown();
      meterAge = 0;
    }
  } catch (e) {
    state.playing = false;
    dirty = false;
    stopSequence();
    syncPlay();
    notify('Playback paused. ' + e.message);
  }
}
// Safe mode: after three starts in a row that never settled (or ?safe in the
// address), open without the saved show and offer to open it.
function offerSavedShow(stored, failedStarts) {
  const bar = document.createElement('div');
  bar.className = 'safe-mode-bar';
  bar.setAttribute('role', 'alert');
  bar.innerHTML =
    '<span></span> <button type="button" class="secondary" data-open>Open my saved show</button> <button type="button" class="secondary" data-keep>Keep this blank show</button>';
  bar.querySelector('span').textContent =
    'Safe mode: ' +
    (failedStarts ? 'the studio did not finish starting ' + failedStarts + ' times, so ' : '') +
    'your saved show was not opened. It is still stored.';
  bar.querySelector('[data-open]').onclick = async () => {
    bar.remove();
    try {
      await restore(autosave.load() ?? stored, ++showRevision);
      autosave.settle(JSON.stringify(showObject()));
      notify('Saved show opened.');
    } catch (e) {
      autosave.reject();
      notify('Saved show could not be opened. ' + e.message);
    }
  };
  bar.querySelector('[data-keep]').onclick = () => bar.remove();
  document.body.prepend(bar);
}
async function start() {
  const link = readLink(location.search);
  viewOnly = Boolean(link?.view);
  const boot = createBootGuard(localStorage, { force: new URLSearchParams(location.search).has('safe') });
  let stored = null;
  try {
    stored = autosave.load();
  } catch {}
  editor = createEditor({ selected: () => sceneById(state.scene), take: commitAsset, download });
  workshop = createWorkshop({
    host: $('workshop-page'),
    findAsset: sceneById,
    getOutputSize: () => FORMATS[state.resolution],
    selected: () => sceneById(state.scene),
    saveAsset: commitAsset,
    download,
    sample: (t) => signal.sample(t),
    notify,
    // A Workshop edit of the scene on air, drawn from the next frame on without a restart.
    breeding,
    updateLive(entry) {
      if (state.scene !== entry.id || !mixer.active?.update) return false;
      mixer.active.update(entry);
      dropPrepared();
      commitAsset(entry, { live: false });
      dirty = true;
      return true;
    },
  });
  import('./midi.js')
    .then(({ mountMidi }) => {
      const jump = (step) => {
        if (!state.cues.length) return;
        try {
          if (step < 0 && !cueNavigation.past.length) {
            const count = state.cues.length;
            takeCue(cueIndex < 0 ? count - 1 : (cueIndex + count - 1) % count);
          } else stepCue(step);
        } catch (e) {
          notify(e.message);
        }
      };
      midi = mountMidi($('performance-midi'), {
        onTimecode: (clock) => showClock.receive(clock),
        onClockPortChange: () => showClock.portChanged(),
        onRealtime: receiveMidiRealtime,
        setControl: (name, value) => claimControl('midi', 'control.' + name) && setControl(name, value),
        nextCue: () => jump(1),
        previousCue: () => jump(-1),
        onActivity: () => noteActivity(),
        onMessage(bytes) {
          playPieces(bytes);
          if (notesPlayed.hear(bytes, performance.now()) && state.overlays.some((o) => o.on && o.kind === 'notes')) dirty = true;
          const press = showsKeys() && midiPress(bytes);
          if (press) {
            presses.add(press[0], performance.now(), press[1]);
            dirty = true;
          }
          controlMoves.hear({ type: 'midi', bytes: [...bytes].slice(0, 3) });
          account?.live.heardMidi(bytes);
        },
        // A note that starts a song says so in the signal monitor.
        onNote(note) {
          const k = songsOf(state.cues).findIndex((s) => s.note === note);
          if (k < 0) return '';
          try {
            takeSong(k);
          } catch (e) {
            notify(e.message);
          }
          return 'Song ' + (k + 1);
        },
        toggleBlackout: blackout,
        togglePlay,
        notify,
        currentScene: () => {
          const scene = sceneById(state.scene);
          return scene ? { id: scene.id, name: scene.name } : null;
        },
      });
    })
    .catch(() => {
      $('performance-midi').textContent = 'MIDI controls unavailable.';
    });
  aiPicturesUi = mountAiPictures({
    host: $('ai-pictures-host'),
    pictures: aiPictures,
    get: () => state.aiPictures,
    change(next) {
      state.aiPictures = next;
      dirty = true;
      changed();
    },
    ready: aiPicturesReady,
    spendText: () => aiSpend.text(settings.get('aiPictures.price')),
    async toClip(item) {
      const still = await stillToVideo(item.blob);
      await clipUi.place(new File([still], (item.text.replace(/[^\p{L}\p{N} ]+/gu, ' ').trim().slice(0, 60) || 'AI picture') + '.webm', { type: 'video/webm' }));
    },
    notify,
  });
  aiVideoUi = mountAiVideo({
    host: $('ai-video-host'),
    wishKey: personalKey('eidolarium.ai-video.v1'),
    flowKey: personalKey('eidolarium.ai-video-workflows.v1'),
    server: () => ({
      ...Object.fromEntries(['kind', 'url', 'key', 'price'].map((k) => [k, settings.get('aiVideo.' + k)])),
      models: Object.fromEntries(['words', 'pictures', 'clip'].map((k) => [k, settings.get('aiVideo.' + k).trim()])),
      lines: Number(settings.get('aiVideo.lines')),
      output: [preview.width, preview.height],
    }),
    ready: () => (!bridge?.available ? 'AI video needs the launcher.' : settings.get(settings.get('aiVideo.kind') === 'comfyui' ? 'aiVideo.url' : 'aiVideo.key') ? '' : 'Set the video model under Settings, AI video first.'),
    post: (path, body) => bridge.post(path, JSON.stringify(body)),
    get: (path) => fetch(path, { cache: 'no-store' }),
    grab: () => new Promise((resolve, reject) => preview.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be read.'))), 'image/jpeg', 0.92)),
    clips: () => [...new Map(state.clipGrid.layers.flatMap((l) => l.slots).filter(Boolean).map((a) => [a.name, { name: a.name, blob: () => storedBlob(a) }])).values()],
    toClip: (file) => clipUi.place(file),
    save: (file) => download(file, file.name),
    notify,
  });
  settings.subscribe((keys) => keys.some((k) => k.startsWith('aiVideo.')) && aiVideoUi.render());
  creditsUi = mountMediaCredits({
    host: $('media-credits-host'),
    getCredits: () => state.mediaCredits,
    change(credits) {
      state.mediaCredits = credits;
      changed();
    },
    download,
    notify,
  });
  onMediaCredit((item) => {
    state.mediaCredits = addCredit(state.mediaCredits, item);
    creditsUi.render();
    changed();
  });
  notesUi = mountNotes({
    host: $('notes-host'),
    getNotes: () => state.notes,
    change(notes) {
      state.notes = notes;
      showSceneNote();
      showOutputNotes();
      changed();
    },
    currentScene: () => state.scene,
    targets() {
      const scenes = [...new Set([state.scene, ...cueScenes(everyCue(rootCues(), timelinesNow()))])].filter(sceneById);
      const outputs = projection?.serialize().outputs?.length || 1;
      return [
        ...scenes.map((id) => ['scene:' + id, 'Scene: ' + sceneById(id).name]),
        ...Array.from({ length: outputs }, (_, i) => ['output:' + i, 'Projector output ' + (i + 1)]),
      ];
    },
    notify,
  });
  showOutputNotes();
  mountScopes($('scopes-host'), { source: () => preview });
  mountTimeLeft($('time-left-host'), {
    rows() {
      const cue = state.cues[cueIndex],
        rows = [];
      if (cue && !ended) rows.push({ id: 'cue', kind: 'Cue ' + (cueIndex + 1), name: cueTitle(cueIndex), time: cueElapsed, start: 0, end: cue.seconds, rate: 1, ends: cue.advance === 'manual' ? 'hold' : 'next', held: cueHeld || !state.playing });
      mixer.clips().forEach((c, i) => rows.push({ ...c, id: 'scene' + i, kind: 'Scene' }));
      clipPlayer.state().forEach((now, i) => {
        const layer = state.clipGrid.layers[i];
        if (now && !now.waiting && now.end) rows.push({ ...now, id: 'clip' + i, kind: layer?.name || 'Layer ' + (i + 1), name: layer?.slots[now.slot]?.name || '' });
      });
      cueSounds.running.forEach((c, i) => rows.push({ ...c, id: 'sound' + i, kind: 'Sound' }));
      return rows;
    },
  });
  mountSent($('sent-host'), {
    log: sentLog,
    getSent: async (since) => (bridge?.status().available ? (await fetch('/api/osc-sent?since=' + since, { cache: 'no-store' })).json() : null),
  });
  mountMultiview($('multiview-host'), {
    sources() {
      const b = perf?.deckB?.();
      return [
        { id: 'program', label: 'Program', image: preview },
        { id: 'deck-b', label: b ? 'Deck B: ' + (sceneById(b.scene)?.name || '') : 'Deck B (empty)', image: b?.canvas || null },
        ...state.clipGrid.layers.map((layer, i) => {
          const now = clipPlayer.state()[i];
          const clip = now && !now.waiting ? layer.slots[now.slot] : null;
          return {
            id: 'clip-' + i,
            label: 'Layer ' + (i + 1) + (layer.name ? ' ' + layer.name : '') + (clip ? ': ' + clip.name : ' (idle)'),
            image: clipPlayer.layerVideo(i),
          };
        }),
      ];
    },
  });
  sceneParamsUi = mountSceneParams({
    host: $('scene-params-host'),
    describe: () => liveParams.describe(sceneById(state.scene)),
    sceneId: () => state.scene,
    values: () => state.sceneParams[state.scene] || {},
    setValue: setSceneParam,
    resetAll() {
      const { [state.scene]: _gone, ...rest } = state.sceneParams;
      state.sceneParams = rest;
      dirty = true;
      changed();
    },
    makeAdjustable: makeAdjustableCopy,
    animations: () => state.animations,
    editAnimation: (target) => animEditor.open(target),
    updateAnimation,
    playAnimation: (id) => animClock.play(id),
    sceneName: (id) => sceneById(id)?.name || '',
  });
  seqUi = mountSequencer({
    host: $('seq-host'),
    getSequencer: () => state.sequencer,
    change(next) {
      const tracksChanged = JSON.stringify(next.tracks) !== JSON.stringify(state.sequencer.tracks);
      state.sequencer = next;
      if (tracksChanged) changed();
    },
    beats: () => local?.beatInfo()?.beats,
  });
  movesUi = mountMoves({
    host: $('moves-host'),
    moves: controlMoves,
    getTakes: () => state.moves,
    change(next) {
      state.moves = next;
      changed();
    },
    getCues: () => state.cues.map((c) => ({ name: c.label || sceneById(c.scene)?.name || '', moves: c.moves })),
    linkCue(index, id) {
      for (const c of everyCue(rootCues(), timelinesNow())) if (c.moves === id) delete c.moves;
      if (state.cues[index]) state.cues[index].moves = id;
      changed();
      movesUi.render();
    },
    notify,
  });
  triggersUi = mountTriggers({
    host: $('triggers-host'),
    getTriggers: () => state.audioTriggers,
    change(next) {
      const listChanged = JSON.stringify(next.list) !== JSON.stringify(state.audioTriggers.list);
      state.audioTriggers = next;
      if (listChanged) changed();
    },
    level: (source) => lastAudio?.[source],
  });
  nowPlayingUi = mountNowPlaying({
    host: $('now-playing-host'),
    getShow: () => state.nowPlaying,
    change(next) {
      const saved = (s) => JSON.stringify({ ...s, armed: 0 });
      const edited = saved(next) !== saved(state.nowPlaying);
      state.nowPlaying = next;
      if (edited) changed();
    },
    // A cue that starts a song goes by the song's name.
    cueNames: () => state.cues.map((c, i) => c.song || cueName(c, i)),
    showText: (text) => masterFx?.setText(text),
    shownText: () => masterFx?.text || '',
    act: (action) => runShowAction(action, 'Now playing'),
    onTrack: (track) => textUi?.newTrack(track),
    onPlayer: (reading) => textUi?.playerRead(reading),
    onCover: (source) => coverArt.show(source),
    ear: createSongEar({ record: (onChunk) => signal.recordPcm(onChunk), notify }),
    notify,
  });
  surfaceUi = mountControlSurface({
    host: $('surface-host'),
    getSurfaces: () => state.surfaces,
    change(next) {
      state.surfaces = next;
      changed();
    },
    send(cmd) {
      const error = studioApi ? routeCommand(cmd, studioApi) : 'The studio is still starting.';
      if (error) notify(error);
    },
    choices: surfaceChoices,
    download: (name, text) => download(new Blob([text], { type: 'application/json' }), name),
    notify,
  });
  clipUi = mountClipGrid({
    onChoose: () => perf?.layerChosen(),
    host: $('clip-grid-host'),
    async sample(bars, onProgress) {
      if (!bars) {
        const held = heldCanvas(preview);
        try {
          return await recordCanvas(held.canvas, 0.6, { name: 'Still ' + new Date().toTimeString().slice(0, 8).replace(/:/g, '.'), onProgress });
        } finally {
          held.stop();
        }
      }
      const seconds = sampleSeconds(bars, settings.get('tempo.bpm'), settings.get('tempo.beatsPerBar') || 4);
      const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '.');
      notify('Sampling ' + bars + (bars === 1 ? ' bar' : ' bars') + ' of the program (' + seconds.toFixed(1) + ' s)…');
      return recordCanvas(preview, seconds, { name: 'Sample ' + stamp, onProgress });
    },
    loopSeconds: (bars) => sampleSeconds(bars, settings.get('tempo.bpm'), settings.get('tempo.beatsPerBar') || 4),
    player: clipPlayer,
    bpm: () => settings.get('tempo.bpm'),
    async blobOf(asset) {
      const source = await prepareClip(asset);
      if (!source?.blob) throw new Error('The clip is not on this computer.');
      return source.blob;
    },
    getGrid: () => state.clipGrid,
    change(grid, options) {
      state.clipGrid = grid;
      changed(options);
    },
    store: (file) => storeClip(file),
    findOnline() {
      openMediaSearch({
        kinds: ['video', 'image'],
        // Clip layers play video, so a picture becomes a short still clip.
        async use(file, item) {
          if (item.kind === 'image') {
            const still = await stillToVideo(file);
            file = new File([still], file.name.replace(/\.\w+$/, '.webm'), { type: 'video/webm' });
          }
          return Boolean(await clipUi.place(file));
        },
      });
    },
    flashScans,
    clipboard,
    async scanClip(asset) {
      const source = await prepareClip(asset);
      if (!source?.blob) throw new Error('The clip is not on this computer.');
      const url = URL.createObjectURL(source.blob);
      try {
        return await scanVideo(url, {
          threshold: settings.get('safety.threshold'),
          maxFlashes: settings.get('safety.maxFlashes'),
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    newOptions: () => ({
      trigger: settings.get('defaults.clipTrigger'),
      fit: settings.get('defaults.clipFit'),
      end: settings.get('defaults.clipEnd'),
    }),
    onStored: onClipStored,
    async poster(asset) {
      const source = await prepareClip(asset);
      return source?.poster ? source.poster.toDataURL('image/jpeg', 0.7) : '';
    },
    async loop(asset) {
      const source = await prepareClip(asset);
      if (!source?.blob) throw new Error('The clip is not on this computer.');
      let shown = -1;
      const out = await makeSeamlessLoop(source.blob, {
        fade: Number(settings.get('clips.loopFade')) || 1,
        name: asset.name,
        progress(p) {
          const step = Math.floor(p * 4);
          if (step > shown) {
            shown = step;
            notify('Making ' + asset.name + ' loop… ' + Math.round(p * 100) + '%');
          }
        },
      });
      return storeClip(out.file);
    },
    notify,
  });
  recording = createRecording({
    getCanvas: () => preview,
    input: signal,
    download,
    name: captureName,
    notify,
    getOptions: () => ({
      fps: Number(settings.get('capture.recordFps')),
      bitrate: Number(settings.get('capture.recordBitrate')) * 1e6,
      format: settings.get('capture.recordFormat'),
      size: settings.get('capture.recordSize'),
    }),
  });
  const replaySeconds = () => Number(settings.get('capture.replaySeconds'));
  second = createSecondPicture({
    values: () => (perf ? perf.values() : settings.values()),
    finished: () => preview,
    drawOver: (canvas, ctx, now) => masterFx?.over(canvas, ctx, lastAudio, now),
    look: (canvas, ctx) => local?.postProcess(false, canvas, ctx),
  });
  const saveFolder = createSaveFolder({ download });
  partRecorder = createPartRecorder({
    sources: recordSources,
    fallback: () => preview,
    input: signal,
    save: (blob, filename) => saveFolder.save(blob, filename),
    name: captureName,
    notify,
    getOptions: () => ({
      fps: Number(settings.get('capture.recordFps')),
      bitrate: Number(settings.get('capture.recordBitrate')) * 1e6,
      format: settings.get('capture.recordFormat'),
      size: settings.get('capture.recordSize'),
    }),
    onChange: () => partsUi?.render(),
  });
  partsUi = mountRecordParts({
    host: $('record-parts-host'),
    recorder: partRecorder,
    sources: recordSources,
    withSound: () => $('record-audio').checked,
    notify,
    folder: saveFolder,
  });
  replay = createReplay({
    getCanvas: () => preview,
    input: signal,
    notify,
    getOptions: () => ({
      seconds: replaySeconds(),
      sound: settings.get('capture.replaySound'),
      fps: Number(settings.get('capture.recordFps')),
      bitrate: Number(settings.get('capture.recordBitrate')) * 1e6,
      size: settings.get('capture.recordSize'),
    }),
  });
  saveReplay = async (toClip) => {
    if (!replaySeconds()) {
      settings.set('capture.replaySeconds', '30');
      return notify('From now on the last 30 seconds are kept. Press again to save them.');
    }
    const blob = replay.save(replaySeconds());
    if (!blob) return notify('Nothing is kept yet. Wait a few seconds while the picture runs.');
    const name = captureName() + ' - last seconds.webm';
    if (!toClip) return download(blob, name);
    const at = await clipUi.place(new File([blob], name, { type: 'video/webm' }));
    if (at) notify('The last seconds are in layer ' + (at[0] + 1) + ', slot ' + (at[1] + 1) + '.');
  };
  const nameReplay = () => {
    const s = replaySeconds();
    $('replay-save').textContent = s ? 'Save the last ' + (s < 120 ? s + ' s' : s / 60 + ' min') : 'Keep the last 30 s';
    $('replay-clip').hidden = !s;
  };
  $('replay-save').onclick = () => saveReplay(false);
  $('replay-clip').onclick = () => saveReplay(true);
  settings.subscribe((keys) => keys.includes('capture.replaySeconds') && nameReplay());
  settings.subscribe((keys) => keys.some((k) => k.startsWith('tall.')) && (dirty = true));
  nameReplay();
  perf = createPerformance({
    settings,
    getData: () => (state.dataSources.length ? liveData.units() : null),
    beatInfo: () => local?.beatInfo(),
    extraMods: controlMods,
    extraValues() {
      const look = fxLooksUi?.overrides();
      return look || animOverrides ? { ...animOverrides, ...look } : null;
    },
    claim: claimControl,
    chosenLayer: () => clipUi?.chosenLayer() || 0,
    struck: () => play.voices.notes,
    playMidi: (data) => play.midi(data),
    program: preview,
    badgeHost: $('monitor-screen'),
    flashScans,
    host: $('performance-host'),
    notify,
    invalidate: () => {
      dirty = true;
    },
    catalog,
    // As large as the program is now, which can differ from the scale that the next scene gets.
    makeDeck: (id, controls) => create(sceneById(id), state.resolution, controls || DEFAULTS, [preview.width, preview.height]),
    // Deck B goes live as it is: the running deck is handed over, not rebuilt.
    takeScene(id, deck = null, controls = DEFAULTS) {
      const scene = sceneById(id);
      if (!scene) throw new Error('That scene is no longer in this show.');
      const fits = deck && deck.canvas.width === preview.width && deck.canvas.height === preview.height;
      if (deck && !fits) deck.dispose();
      selectScene(scene, controls, 0, undefined, fits ? deck : null);
      stopSequence();
    },
    currentScene: () => state.scene,
    currentControls: () => ({ ...state.controls }),
    sceneName: (id) => sceneById(id)?.name || '',
    setControl,
  });
  paramControls.attach();
  // Your own hands on a slider always win and take the control over.
  document.addEventListener(
    'input',
    (e) => {
      if (!e.isTrusted || !e.target?.id) return;
      const key = controlKey(e.target.id);
      if (PERF_TARGET.has(key) || key.startsWith('macro.')) arbiter.take('studio', key);
    },
    true,
  );
  ownerBadge = mountOwnerBadge($('performance-host'), {
    arbiter,
    enabled: () => settings.get('control.priority') !== 'off',
    label: (key) => (key.startsWith('macro.') ? perf.macros()[Number(key.slice(6)) - 1]?.name || 'Macro ' + key.slice(6) : PERF_TARGET.get(key)?.label || key),
  });
  local = createLocalStage({
    settings,
    values: perf.values,
    extraHandlers: {
      ...perf.handlers,
      nextLayer: () => clipUi?.chooseLayer(1),
      replay: () => saveReplay(false),
      replayClip: () => saveReplay(true),
      textNext: () => textUi?.next(),
      textPrev: () => textUi?.prev(),
      textClear: () => textUi?.clear(),
      logoHit: () => {
        const thrown = thrownBy(state.overlays);
        if (thrown.length) thrown.forEach(throwOverlay);
        else throwOverlay(null);
      },
      drop: () => masterFx.drop(),
      fxReset: () => {
        for (const [k, v] of Object.entries({ 'fx.mirror': 'off', 'fx.kaleido': 0, 'fx.split': 0, 'fx.splitAudio': 0, 'fx.pixel': 1, 'fx.trails': 0, 'fx.zoom': 1, 'fx.crt': 0, 'fx.vhs': 0, 'fx.scope': 'off', 'fx.slice': 0, 'fx.blocks': 0, 'fx.glitchHit': 0, 'fx.theme': 'off', 'fx.dome': 'off' }))
          settings.set(k, v);
        notify('Master effects off.');
      },
      prompter: () => (usesPrompter(state.prompter) ? prompter.run() : notify('Write a script under Cue list › Teleprompter first.')),
      toneCode: () => soundsUi?.toggle('music'),
      pictureSound: () => soundsUi?.toggle('picture'),
      hud: () => settings.set('ui.hud', !settings.get('ui.hud')),
      laserStop: () => laser?.stop(),
    },
    program: preview,
    notify,
    invalidate: () => {
      dirty = true;
    },
    getMapping: () => projection.serialize(),
    getStage: () => projection.stage(),
    showFade: () => state.fade,
    getInfo: () => ({
      scene: sceneById(state.scene)?.name || '',
      cue: $('cue-status').textContent,
      playing: state.playing,
      blackout: state.blackout,
    }),
    actions: {
      togglePlay,
      blackout,
      openOutput: () => projection.openSelected(),
      nextCue: (fade = state.fade) => cueAction(1, fade),
      cutCue: () => cueAction(1, 0, true),
      prevCue: () => cueAction(-1, state.fade),
      stepSong,
      takeCue(index) {
        if (index >= state.cues.length) return;
        if (!state.playing) togglePlay();
        takeCue(index);
      },
      stepScene,
      randomScene(fade = state.fade) {
        const all = autoScenes().filter((p) => p.id !== state.scene);
        if (!all.length) return;
        selectScene(all[Math.floor(Math.random() * all.length)], DEFAULTS, fade);
        stopSequence();
      },
      still: () => $('still').click(),
      record: () => $('record-program').click(),
    },
  });
  // Keys pressed in the studio, for the overlay that shows them. What is typed into a
  // field is nobody's business, so it is left out.
  window.addEventListener('keydown', (e) => {
    if (e.repeat || typingTarget(e.target) || /^(Control|Shift|Alt|Meta)/.test(e.code) || !showsKeys()) return;
    presses.add([e.ctrlKey && 'Ctrl', e.metaKey && '⌘', e.altKey && 'Alt', keyLabel(e.shiftKey ? 'Shift+' + e.code : e.code)].filter(Boolean).join(' '), performance.now());
    dirty = true;
  }, true);
  const paintOverlays = createOverlayPainter({ onImage: () => (dirty = true) });
  masterFx = createMasterFx({
    program: preview,
    beat: (now) => local?.beatInfo(now),
    onClean(picture) {
      if (!cleanWanted && !secondWanted()) return;
      if (picture) second.keep(picture);
      else second.black();
    },
    values: () => (perf ? perf.values() : settings.values()),
    drawOver(ctx, w, h, now) {
      if (aiPictures.painter.paint(ctx, w, h, state.aiPictures, now)) dirty = true;
      if (play.paint(ctx, w, h, now, lastAudio)) dirty = true;
      if (state.livePaint.armed && livePaint.paint(ctx, w, h, state.livePaint, now, lastAudio)) dirty = true;
      soundsUi?.paint(ctx, w, h);
      if (overlayGlide.moving || draws.tick(now)) dirty = true;
      if (paintOverlays(ctx, w, h, overlayGlide.now(state.overlays, now), { now, data: overlayData(), code: codeView, guests: guests?.state, chat: chatLog.list, captions: captions.lines, karaoke: karaoke?.view(), notes: { recent: (...a) => [...notesPlayed.recent(...a), ...codeNotes.recent(...a)] }, presses, songTime: textUi?.songTime() ?? null, art: coverArt.art, hits: overlayHits, draws })) dirty = true;
      const breath = paintOverlays.breath(state.overlays);
      if (breath !== lastBreath) perf?.sense({ breath: (lastBreath = breath) });
    },
    invalidate: () => {
      dirty = true;
    },
  });
  playUi = mountPlay({
    host: $('play-host'),
    play,
    get: () => state.play,
    change(values) {
      state.play = validatePlay({ ...state.play, ...values });
      changed();
    },
    settings,
    targets: [...PERF_TARGET.values()].filter((t) => !/^(play|perf|audio)\./.test(t.id)).map((t) => [t.id, t.label]),
    getFrame: () => preview,
    notify,
    connectMidi: () => perf?.connectMidi(),
  });
  livePaintUi = mountLivePaint({
    host: $('paint-host'),
    get: () => state.livePaint,
    change: changePaint,
    points: addPaint,
    clear: clearPaint,
    getFrame: () => preview,
  });
  overlaysUi = mountOverlays({
    host: $('overlays-host'),
    hit: (id) => throwOverlay(state.overlays.find((o) => o.id === id)),
    guests: {
      raffle: () => guests?.state?.raffle,
      open: () => settings.get('guests.enabled') && !!bridge?.available,
      ask: (order) => guests.ask(order).catch((e) => notify(e.message)),
    },
    spin(id) {
      const error = spinDraw(state.overlays.find((o) => o.id === id));
      if (error) notify(error);
    },
    getOverlays: () => state.overlays,
    change: setOverlays,
    notify,
    links() {
      const info = bridge?.status().info;
      return [...(info?.guests?.addresses || []), ...(info?.remote?.enabled ? info.remote.addresses : [])].slice(0, 4);
    },
  });
  dataUi = mountLiveData({
    host: $('data-host'),
    live: liveData,
    getSources: () => state.dataSources,
    change(next) {
      state.dataSources = next;
      followSources();
      changed();
    },
    notify,
    bridgeStatus: () => bridge?.status().info?.data || {},
    place: () => state.schedule?.place,
  });
  scriptsUi = mountScripts({
    host: $('scripts-host'),
    runner: scripts,
    getScripts: () => state.scripts,
    change(next) {
      state.scripts = next;
      changed();
    },
    notify,
  });
  fxLooksUi = mountFxLooks($('fx-looks-host'), {
    settings,
    program: preview,
    notify,
    getAudio: () => lastAudio,
    getBeats: () => local?.beatInfo().beats,
  });
  textUi = mountTextOverlay($('text-overlay-host'), {
    fx: masterFx,
    notify,
    getTrack: () => nowPlayingUi?.track || null,
    audioTime: () => signal.trackTime,
    audioLength: () => signal.trackLength,
    cueTime: songClock,
    download: (name, text) => download(new Blob([text], { type: 'text/plain' }), name),
  });
  ltcInput = mountLtcInput($('cue-clock-state').parentElement, {
    receive: (clock) => showClock.receive(clock),
    arm() {
      const chase = $('cue-chase');
      if (!chase.checked) {
        chase.checked = true;
        chase.dispatchEvent(new Event('change'));
      }
    },
    notify,
  });
  gamepad = createGamepad({ settings, run: (id) => local.run(id), notify });
  hud = createPerfHud({ settings, host: $('monitor-screen'), program: preview, notify });
  recentUi = mountRecentLooks({
    host: $('scene-marks-host'),
    recents,
    notify,
    nameOf: (id) => {
      const s = sceneById(id);
      return s?.realName ?? s?.name ?? '';
    },
    take(id, controls) {
      if (!state.playing) togglePlay();
      selectScene(sceneById(id), controls, state.fade);
      stopSequence();
    },
  });
  marksUi = mountSceneMarks({
    marks,
    settings,
    host: $('scene-marks-host'),
    filterHost: $('family'),
    currentScene: () => state.scene,
    currentControls: () => ({ ...state.controls }),
    notify,
    refreshGallery: () => renderGallery(),
    scenes: () => catalog(),
    sceneName: (id) => {
      const s = sceneById(id);
      return s?.realName ?? s?.name ?? '';
    },
    download,
    takeScene(id) {
      const scene = sceneById(id);
      if (!scene) throw new Error('That scene is not in this show.');
      if (!state.playing) togglePlay();
      selectScene(scene, DEFAULTS, state.fade);
      stopSequence();
    },
    renderVariant(controls, target) {
      const deck = makeDeck(sceneById(state.scene), [target.width, target.height], controls);
      try {
        for (let n = 0; n < 6; n++) deck.render(time + n / 30, signal.sample(time));
        target.getContext('2d').drawImage(deck.canvas, 0, 0, target.width, target.height);
      } finally {
        deck.dispose();
      }
    },
    takeVariant(controls) {
      selectScene(sceneById(state.scene), controls, state.fade);
      stopSequence();
    },
    addVariantCue(controls) {
      if (state.cues.length >= 256) throw new Error('The cue list holds up to 256 entries.');
      state.cues.push({ scene: state.scene, seconds: settings.get('defaults.cueSeconds'), controls: { ...controls } });
      renderCues();
      changed();
    },
  });
  audioControls = mountAudioControls({
    signal,
    settings,
    notify,
    row: $('audio-device-row'),
    select: $('audio-device'),
    onChange: () => {
      syncInput();
      dirty = true;
    },
  });
  settingsPage = mountSettingsPage($('settings-page'), {
    settings,
    local,
    notify,
    download,
    exportShow: () => exportShow({ media: 'always' }),
    clearRecovery() {
      autosave.discardRecovery();
      syncRecovery();
    },
  });
  mountConnections();
  mountSceneBenchmark();
  mountActionLog(
    addSettingsPanel($('settings-page'), {
      id: 'action-log',
      title: 'Action log',
      description:
        'Every button you press and control you change, one line each, kept in this browser (the last 2,000). Export it as a .jsonl file to read or compare as text, or replay a log here or on another computer with its original timing. Text you type, passwords and sign-in are never logged.',
    }).content,
    { log: actionLog, download, notify },
  );
  mountTimeline();
  mountFlow();
  void mountXrStage($('xr-stage'), {
    getCanvas: () => $('program'),
    setMacro: (index, value) => perf.setMacro(index, value),
    getMacro: (index) => perf.macros()[index]?.value ?? 0,
    takeCue: (direction) => cueAction(direction, state.fade),
    notify,
    mapping: xrMapping,
    keepDrawing: () => frameClock.drive(),
    cues: {
      list: () => state.cues.map((c, i) => c.label || sceneById(c.scene)?.name || 'Cue ' + (i + 1)),
      live: () => cueIndex,
      take(index) {
        if (!state.cues[index]) return;
        try {
          if (!state.playing) togglePlay();
          takeCue(index);
        } catch (e) {
          notify(e.message);
        }
      },
      move(from, to) {
        if (!state.cues[from] || !state.cues[to] || from === to) return;
        stopSequence();
        const order = state.cues.map((_, k) => k);
        order.splice(to, 0, ...order.splice(from, 1));
        moveCues(order);
        renderCues();
        changed();
      },
      params: () =>
        params.map(([key, label]) => {
          const value = state.controls[key];
          return { label, value, text: key === 'hue' ? Math.round(360 * value) + '°' : Math.round(100 * value) + '%' };
        }),
      setParam(index, value) {
        const key = params[index]?.[0];
        if (!key) return;
        state.controls[key] = Math.round(value * 100) / 100;
        mixer.active.controls = { ...state.controls };
        dirty = true;
        syncParameters();
        changed({ live: true });
      },
    },
  });
  mountQuickFind({ sources: quickFindEntries, notify, openButton: $('quick-find-open'), say: studioLanguage.say });
  armPersistence();
  if (!location.hash.slice(1)) {
    // A reloaded tab returns to its own page. A new tab only reopens the last page
    // when no other studio tab is open, so two tabs never land in the same draft.
    let own = null;
    try {
      own = sessionStorage.getItem(PAGE_KEY);
    } catch {}
    const page = settings.get('startup.page');
    const target =
      own || (page === 'remember' ? (presence.others() ? 'stage' : settings.get('startup.lastPage')) : page);
    if (target && target !== 'stage') history.replaceState(null, '', '#' + target);
  }
  presence.start();
  if (settings.get('startup.paused')) state.playing = false;
  if (settings.get('startup.blackout')) state.blackout = true;
  mountIcons();
  initParams();
  syncPlay();
  syncName();
  syncInput();
  $('fade').value = state.fade;
  selectScene(PRESETS[0], DEFAULTS, 0);
  // Leave the last saved copy intact until parsing and initializing it finishes.
  clearTimeout(saveTimer);
  refreshFamilies();
  renderGallery();
  renderCues();
  navigate();
  if (stored && boot.safe) {
    autosave.reject();
    offerSavedShow(stored, boot.failedStarts);
  } else if (stored) {
    try {
      await restore(stored, ++showRevision);
    } catch (e) {
      // Keep the unreadable record: it is only replaced once there are real edits
      // here, and then it moves to the recovery slot instead of being lost.
      autosave.reject();
      notify(
        'Saved show could not be opened. ' +
          e.message +
          ' It is still stored, and is kept as the previous show if you start editing here.',
      );
    }
  }
  clearTimeout(saveTimer);
  autosave.settle(JSON.stringify(showObject()));
  if (await undoStore.restore(boot.safe ? null : stored)) {
    syncUndo();
    syncMappingUndo();
  }
  syncRecovery();
  freshStudio = !stored && !link && !boot.safe;
  bind();
  // Someone may have gone to another page while the show was being opened.
  if ((location.hash.slice(1) || 'stage') !== $('main').dataset.shown) navigate();
  siteLanguage.then(() => mountSiteLanguage({
    addPanel: (panel) => addSettingsPanel($('settings-page'), panel),
    account: accountReady.then(() => account),
    bridge,
    notify,
    onChange: speakLanguage,
  }));
  mountBackups({
    addPanel: (panel) => addSettingsPanel($('settings-page'), panel),
    account: accountReady.then(() => account),
    bridge,
    notify,
    studio: {
      // Nothing to back up until something was saved here.
      show: () => (viewOnly || autosave.saved == null ? null : { name: $('show-name').value, text: JSON.stringify(showObject()) }),
      rig: () => settingsPage.rigFile(),
      pack: async (text, clips) => packShow(text, clips ? [...collectHashes([text])] : [], getClipRecord),
      open: (blob) => openPackage(blob, ++showRevision),
      importRig: (blob) => settingsPage.importRig(blob),
      busy: () => Boolean(document.querySelector('.ls-exhibit')) || projection.getSummary().open > 0,
    },
  });
  const resumed = !boot.safe && resumeAfterCrash();
  scriptsReady = true;
  openedShowScripts(!boot.safe);
  if (!boot.safe && state.flow.startup && cueIndex < 0 && state.cues.length && !presence.others()) {
    if (!state.playing) togglePlay();
    stepCue(1, 0, { immediate: true });
  }
  // Fifteen seconds of running counts as a good start.
  setTimeout(() => boot.settled(), 15000);
  // Closing or reloading normally is not a failed start; a crash never gets here.
  window.addEventListener('pagehide', () => boot.settled());
  // Keep clips used by this tab's unsaved show, then sweep clips that nothing
  // has referenced for the grace period.
  addClipReferences(() => (projection ? showObject() : null));
  scheduleClipGarbageCollection();
  let convertingShown = 0;
  onClipConverting(({ detail: { name, done, all } }) => {
    if (performance.now() - convertingShown < 1000) return;
    convertingShown = performance.now();
    notify('Converting ' + name + ' so the browser can play it: ' + Math.floor((done / all) * 100) + '%');
  });
  onClipServerError(({ detail }) =>
    notify('A video clip could not be copied to your account on the server. ' + detail.message),
  );
  frameClock.start();
  if (rigImport === 'applied') notify('Rig file applied.');
  else if (rigImport === 'failed') notify('Could not apply the rig file. Check browser storage and try importing again.');
  else if (rigImport === 'partial') notify('Rig import failed and some previous settings could not be restored. Check the rig before going live.');
  pageLayouts = [mountStageLayout({ page: $('stage-page'), notify }), ...mountPageLayouts({ workshop: $('workshop-page'), cuePanel: document.querySelector('#cues-page > .cue-panel'), notify })];
  // Above the layout bar and the panels it arranges.
  $('stage-page').prepend($('first-run-host'));
  mountHelp();
  {
    const cuePanel = document.querySelector('#cues-page > .cue-panel');
    const pop = popOutButton(cuePanel, 'Cue list', notify);
    pop.id = 'cue-popout';
    cuePanel.querySelector('.panel-title').append(pop);
  }
  // A show opened by a link is not this person's work, so it is not copied either.
  const accountShow = link || boot.safe ? accountReady : accountReady.then(() => account?.sync.start({ mayOpen: !resumed && cueIndex < 0 && !presence.others() }));
  if (link) await followLink(link).catch((e) => notify('The link could not be followed. ' + e.message));
  if (isLookLink(location.hash)) openLookLink();
  else if (isItemLink(location.hash)) openItemLink();
  // Never over a running show: a crash recovery, a link, a start-up cue or a second tab.
  const quietStart = !resumed && !link && !boot.safe && cueIndex < 0 && !isLookLink(location.hash) && !isItemLink(location.hash) && !joining && !presence.others();
  // The first time somebody is here they are offered the walkthrough. A browser
  // run by a script has nobody to welcome.
  if (quietStart && freshStudio && !walkthrough.seen && !navigator.webdriver) void welcome(accountShow);
  else if (quietStart && settings.get('startup.window') === 'always') startWindow.open();
  // Tests and automation wait for this instead of guessing from the DOM.
  document.documentElement.dataset.studio = 'ready';
  checkGraphics(rendererName());
}
// Remote control (OSC, REST, phone), DMX lights and projectors, all through launch.py.
function remoteScenes() {
  const all = catalog();
  let list = marks.active ? marks.playlist(marks.active).map(sceneById).filter(Boolean) : [];
  if (!list.length) list = all.filter((p) => (marks.get(p.id).rating || 0) >= 3);
  if (!list.length) list = state.cues.map((c) => sceneById(c.scene)).filter(Boolean);
  const seen = new Set();
  return list
    .filter((p) => !seen.has(p.id) && seen.add(p.id))
    .slice(0, 48)
    .map((p) => ({ id: p.id, name: p.name }));
}
const level4 = (x) => Math.round(x * 1e4) / 1e4;
const level2 = (x) => (Number.isFinite(x) ? Math.round(Math.min(1, Math.max(0, x)) * 100) / 100 : 0);
const BRIDGE_AUDIO = ['level', 'bass', 'mid', 'treble', 'hit', 'kick', 'snare', 'hat', 'sub', 'lowMid', 'highMid', 'air', ...STRUCTURE_KEYS];
// For alerts and metrics. The beat changes every five seconds, so the launcher
// also notices a page that is open but stuck.
function studioHealth() {
  const f = frameHealth.summary();
  return { fps: Math.round(f.fps), worstMs: Math.round(f.worstMs), stalls: f.stalls, outputs: projection.getSummary().open, receivers: remote?.getConnectedCount() || 0, beat: Math.floor(performance.now() / 5000) };
}
function bridgeState() {
  const v = perf.values();
  return {
    show: $('show-name').value,
    scene: sceneById(state.scene)?.name || '',
    sceneId: state.scene,
    cue: $('cue-status').textContent,
    cueIndex,
    cues: state.cues.slice(0, 99).map(cueName),
    playing: state.playing,
    blackout: state.blackout,
    standby: Boolean(linked?.dark),
    frozen: local.frozen,
    bpm: Math.round(v['tempo.bpm'] * 10) / 10,
    autopilot: v['tempo.autopilot'],
    strobe: perf.strobing(),
    dimmer: Math.round(v['look.dimmer'] * 1000) / 1000,
    speed: v['playback.speed'],
    crossfader: Math.round(perf.crossfader() * 1000) / 1000,
    macros: perf.macros(),
    audio: lastAudio
      ? Object.fromEntries(BRIDGE_AUDIO.map((k) => [k, level2(lastAudio[k])]))
      : null,
    track: nowPlayingUi?.track || null,
    surfaces: state.surfaces.pages.length ? state.surfaces : null,
    prompter: state.prompter.script,
    paint: { on: state.livePaint.armed, colours: state.livePaint.colours },
    play: { on: state.play.armed, instruments: playUi?.names() || [], instrument: playUi?.chosen() ?? -1, recording: play.loops.recording, loops: play.loops.list.length, held: play.voices.sustained },
    controls: Object.fromEntries([...PERF_TARGET.values()].map((t) => [t.id, level4((studioControl(t.id).value - t.min) / (t.max - t.min))])),
    colors: Object.fromEntries(Object.entries(SURFACE_COLORS).map(([k, key]) => [k, v[key]])),
    params: sceneParamList().slice(0, PARAMS_SENT).map((p) => {
      const x = unitParam(p, sceneParamValue(p));
      return { label: p.label, v: Array.isArray(x) ? x.map(level4) : typeof x === 'number' ? level4(x) : x };
    }),
    clipsOn: clipPlayer.state().map((p) => (p ? p.slot : null)),
    beatsPerBar: v['tempo.beatsPerBar'] || 4,
    beat: Number.isFinite(lastAudio?.beat) ? Math.floor(lastAudio.beat) : null,
    scenes: remoteScenes(),
    health: studioHealth(),
    clipLayers: state.clipGrid.layers.length,
    clipColumns: state.clipGrid.layers[0]?.slots.length || 0,
    actions: KEY_ACTIONS.map(([id, label]) => ({ id, label })),
    stage: stageState(),
    mapping: projection ? sentMapping() : null,
  };
}
let pageLayouts = [];
// Everything Quick find can reach, read fresh each time it opens.
function quickFindEntries() {
  const go = (page) => () => {
    location.hash = '#' + page;
  };
  const pages = [...document.querySelectorAll('.rail nav a[data-page]')].map((link) => ({
    kind: 'page',
    label: link.getAttribute('aria-label'),
    weight: 2,
    run: go(link.dataset.page),
  }));
  const actions = KEY_ACTIONS.map(([id, label]) => ({ kind: 'action', label, weight: 1, run: () => local.run(id) }));
  actions.push({ kind: 'action', label: 'Shared library', search: 'community looks shows templates server share download', weight: 1, run: () => setTimeout(() => libraryWindow?.open()) });
  actions.push({ kind: 'action', label: 'Start window', search: 'starter example recent blank show venue layout tour checklist', weight: 1, run: () => setTimeout(() => startWindow?.open()) });
  actions.push({ kind: 'action', label: 'Walkthrough', search: 'tour tutorial guide help welcome administrator', weight: 1, run: () => setTimeout(() => walkthrough?.open()) });
  for (const layout of pageLayouts) {
    const link = document.querySelector('.rail nav a[data-page="' + layout.page + '"]');
    for (const name of layout.names())
      actions.push({ kind: 'action', label: 'Layout: ' + name, detail: link?.getAttribute('aria-label'), search: 'panels arrange', run: () => (go(layout.page)(), layout.use(name)) });
  }
  const settingsRows = SETTING_SECTIONS.flatMap((section) =>
    section.items
      .filter((item) => item.type !== 'hidden')
      .map((item) => ({
        kind: 'setting',
        label: item.label,
        detail: section.title,
        search: section.title + ' ' + (item.help || ''),
        run: () => openSetting(item),
      })),
  );
  const cues = state.cues.map((c, i) => {
    const name = c.label || sceneById(c.scene)?.name || 'Cue ' + (i + 1);
    return {
      kind: 'cue',
      label: 'Cue ' + (i + 1) + ': ' + name,
      search: sceneById(c.scene)?.name || '',
      run: () => {
        if (!state.playing) togglePlay();
        takeCue(i);
      },
    };
  });
  const scenes = catalog().map((scene) => ({
    kind: 'scene',
    label: scene.name,
    detail: scene.family,
    search: scene.family || '',
    weight: -1.5,
    run: () => {
      selectScene(scene, DEFAULTS, state.fade);
      stopSequence();
    },
  }));
  return [...pages, ...actions, ...panelEntries(), ...cues, ...settingsRows, ...scenes];
}
// The panels of each page by their headings, such as Show preflight or Schedule.
function panelEntries() {
  const simple = settings.get('ui.depth') === 'simple';
  return [...document.querySelectorAll('.rail nav a[data-page]')].flatMap((link) => {
    const page = link.dataset.page, home = $(page + '-page');
    if (!home || page === 'settings' || (simple && link.matches('[data-advanced]'))) return [];
    return [...home.querySelectorAll('h2, details > summary')]
      .filter((head) => {
        const hidden = head.closest('[hidden]');
        if ((hidden && hidden !== home) || (simple && head.closest('[data-advanced]'))) return false;
        return !(head.tagName === 'SUMMARY' ? head.parentElement.parentElement : head).closest('details');
      })
      .map((head) => ({ kind: 'panel', label: [...head.childNodes].find((n) => n.textContent.trim())?.textContent.trim() || '', detail: link.getAttribute('aria-label'), run: () => openPanel(page, head) }))
      .filter((entry) => entry.label);
  });
}
// Goes to a panel, and opens it where it folds away.
function openPanel(page, head) {
  if ((location.hash.slice(1) || 'stage') !== page) {
    window.addEventListener('hashchange', () => openPanel(page, head), { once: true });
    location.hash = '#' + page;
    return;
  }
  for (const layout of pageLayouts) layout.reveal(head);
  if (head.tagName === 'SUMMARY') head.parentElement.open = true;
  requestAnimationFrame(() => {
    head.scrollIntoView({ block: 'center' });
    if (head.tagName === 'SUMMARY') head.focus({ preventScroll: true });
  });
}
// Opens Settings filtered to one setting and puts the cursor on it.
function openSetting(item) {
  // The page shows on hashchange, so the field can take focus only after it.
  if (location.hash !== '#settings') {
    window.addEventListener('hashchange', () => openSetting(item), { once: true });
    location.hash = '#settings';
    return;
  }
  requestAnimationFrame(() => {
    const search = $('settings-search');
    if (search) {
      search.value = item.label;
      search.dispatchEvent(new Event('input'));
    }
    const field = document.getElementById('setting-' + item.key.replace('.', '-'));
    field?.scrollIntoView?.({ block: 'center' });
    field?.focus?.({ preventScroll: true });
  });
}
// Settings › Performance benchmark: each scene for a few seconds at a chosen size.
let benchmarking = false;
async function benchmarkScenes({ size, mode, seconds, signal, onProgress }) {
  if (benchmarking) return null;
  if (cueIndex >= 0 && state.playing) throw new Error('Stop the cue list before running the benchmark.');
  const scenes = pickScenes(mode, { cues: everyCue(rootCues(), timelinesNow()), catalog: catalog(), sceneById });
  if (!scenes.length) throw new Error(mode === 'cues' ? 'The cue list is empty. Choose One scene of each family instead.' : 'No scenes to measure.');
  const saved = {
    scene: sceneById(state.scene),
    controls: { ...state.controls },
    resolution: state.resolution,
    playing: state.playing,
    autopilot: settings.get('tempo.autopilot'),
  };
  benchmarking = true;
  if (saved.autopilot) settings.set('tempo.autopilot', false);
  if (size !== 'current' && FORMATS[size]) {
    state.resolution = size;
    $('resolution').value = size;
    workshop?.resize();
  }
  if (!state.playing) togglePlay();
  const [width, height] = scaledSize(FORMATS[state.resolution], hud ? hud.scale : 1);
  const cap = settings.get('playback.fpsCap');
  try {
    const rows = await runBenchmark(scenes, {
      show: (scene) => selectScene(scene, DEFAULTS, 0),
      listen: (fn) => hud.listen(fn),
      seconds,
      targetFps: Number(cap) || 60,
      signal,
      onProgress,
    });
    return {
      rows,
      meta: {
        width,
        height,
        graphics: rendererName(),
        'frame rate limit': cap === '0' ? 'display rate' : cap + ' fps',
        'render scale': Math.round(settings.get('quality.renderScale') * 100) + '%',
        date: new Date().toISOString(),
      },
    };
  } finally {
    state.resolution = saved.resolution;
    $('resolution').value = saved.resolution;
    workshop?.resize();
    try {
      if (saved.scene) selectScene(saved.scene, saved.controls, 0);
    } catch (e) {
      notify(e.message);
    }
    if (state.playing !== saved.playing) togglePlay();
    if (saved.autopilot) settings.set('tempo.autopilot', true);
    benchmarking = false;
  }
}
function mountSceneBenchmark() {
  const panel = addSettingsPanel($('settings-page'), {
    id: 'benchmark',
    title: 'Performance benchmark',
    description:
      'Plays each scene for a few seconds and measures the frame rate, so you can check a show at 4K before the gig. Outputs, projectors and the recorder stay as they are, so run it with the rig you will play on. Your scene, size and autopilot come back when it ends.',
    before: 'playback',
  });
  mountBenchmark(panel.content, {
    run: benchmarkScenes,
    formats: [...$('resolution').options].map((o) => [o.value, o.textContent]),
    download,
  });
}
// "Add slides" on the Cue list page: a scene and a cue for each slide (slides.js).
async function addSlides(file) {
  if (!file) return;
  const rev = showRevision,
    button = $('import-slides'),
    cues = [];
  let left = 0,
    missing = new Set(),
    stopped = '';
  button.disabled = true;
  try {
    const { slideScenes, slideCue } = await import('./slides.js');
    notify('Opening ' + file.name);
    const most = Math.min(64 - state.assets.length, 256 - state.cues.length);
    if (most < 1) throw new Error(state.cues.length >= 256 ? 'The cue list holds up to 256 entries.' : 'A show can contain up to 64 imported scenes.');
    const room = (MAX_SHOW - new Blob([JSON.stringify(showObject())]).size) * 0.95;
    for await (const made of slideScenes(file, { most, room })) {
      if (rev !== showRevision) return;
      left = made.count - cues.length - 1;
      missing = made.missing;
      const scene = await imported({ id: 'user-' + studioId(), kind: 'artwork', name: made.name, source: JSON.stringify(made.model) });
      if (rev !== showRevision) return;
      commitAsset(scene, { live: false });
      cues.push(slideCue(scene.id, made.slide, made.number, DEFAULTS));
      notify('Slide ' + cues.length + ' of ' + (cues.length + left));
    }
    if (!cues.length) throw new Error('This presentation has no slides to show.');
  } catch (e) {
    stopped = e.message;
  } finally {
    button.disabled = showLocked;
  }
  if (!cues.length) return stopped && notify(stopped);
  editTimelines(() => {
    state.cues.push(...cues);
    return (
      'Added ' + cues.length + (cues.length === 1 ? ' slide.' : ' slides, each with its own cue.') +
      (left ? ' ' + left + ' more did not fit' + (stopped ? '. ' + stopped : ': a show holds up to 64 imported scenes and 256 cues.') : '') +
      (missing.size ? ' Left out: ' + [...missing].join(', ') + '. Save those slides as pictures to show them.' : '')
    );
  });
}
// What an AI assistant can ask for (ai-assistant.js).
function assistantStudio(run) {
  const shaderScene = async (source, name) =>
    imported({
      kind: 'artwork',
      id: 'user-' + studioId(),
      name: String(name || 'Assistant shader').trim().slice(0, 96) || 'Assistant shader',
      source: JSON.stringify(await sceneToArtwork({ kind: 'shader', name: 'ISF shader', source: toIsf(source) })),
    });
  // Compiling first gives the compiler's own message.
  const checked = async (source) => {
    if (typeof source !== 'string' || !source.trim()) throw new Error('Send the shader source.');
    const { testCompile } = await import('./shader-lab.js');
    testCompile(toIsf(source));
    return source;
  };
  return {
    run,
    names: () => ({ actions: KEY_ACTIONS.map(([id, label]) => ({ id, label })), cues: state.cues.map(cueName), sceneName: (id) => sceneById(id)?.name }),
    diagnostics: () => ({
      notices: noticeLog.entries().slice(0, 20).map((e) => ({ time: noticeTime(e.at), message: e.message, times: e.count })),
      picture: { width: preview.width, height: preview.height, playing: state.playing, blackout: state.blackout, graphics: rendererName() },
      scene: sceneById(state.scene)?.name || '',
    }),
    parameters: () =>
      sceneParamList().map((p, i) => ({ number: i + 1, label: p.label, type: p.type, min: p.min, max: p.max, options: p.options?.map(([, label]) => label), value: sceneParamValue(p) })),
    async preview({ sceneId, source, seconds }) {
      const scene = source ? await shaderScene(await checked(source)) : sceneById(sceneId);
      if (!scene) return { error: 'That scene is not in this show.' };
      const deck = makeDeck(scene, [640, 360], DEFAULTS);
      try {
        const end = Math.min(20, Math.max(0, Number(seconds) || 2));
        // A run-up of a second, for scenes that build on their last frame.
        for (let n = 29; n >= 0; n--) {
          const t = Math.max(0, end - n / 30);
          deck.render(t, lastAudio ? { ...lastAudio, beatPhase: (t * 2) % 1 } : signal.sample(t));
        }
        return { image: deck.canvas.toDataURL('image/jpeg', 0.85) };
      } finally {
        deck.dispose();
      }
    },
    async addShader({ source, name }) {
      const entry = await shaderScene(await checked(source), name);
      commitAsset(entry, { live: false });
      return { sceneId: entry.id, name: entry.name };
    },
  };
}
function mountConnections() {
  const host = $('settings-page');
  const api = (studioApi = {
    actions: KEY_ACTIONS.map(([id]) => id),
    run: (id) => local.run(id),
    takeCue(index) {
      if (!Number.isInteger(index) || index < 0 || index >= state.cues.length) return false;
      if (!state.playing) togglePlay();
      takeCue(index);
      return true;
    },
    takeSong,
    liveScene(index, name) {
      const take = sceneTakes(settings.get('bridge.liveScenes'), { index, name }, state.cues.map(cueName));
      if (take?.column >= 0) return this.clipColumn(take.column);
      if (take && this.takeCue(take.cue)) return '';
      return settings.get('bridge.liveScenes') === 'off' ? '' : 'No cue belongs to the Live scene ' + (name || index + 1) + '.';
    },
    timer: (text) => stageTimers.say(text),
    stageMessage(text) {
      stageMessage = String(text || '').slice(0, 200);
      flowUi?.render();
    },
    takeScene(id) {
      const scene = sceneById(id);
      if (!scene) return false;
      if (!state.playing) togglePlay();
      selectScene(scene, DEFAULTS, state.fade);
      stopSequence();
      return true;
    },
    setMacro: (i, value) => perf.setMacro(i, value),
    targets: PERF_TARGET,
    applyTarget: (t, value) => perf.applyTarget(t, value),
    showText: (text) => masterFx.setText(text),
    overlay({ index, on, field, value, hit, spin }) {
      if (!state.overlays[index]) return 'There is no overlay ' + (index + 1) + '.';
      if (spin) return spinDraw(state.overlays[index]);
      if (hit) throwOverlay(state.overlays[index]);
      else changeOverlay(index, field ? { [field]: value } : { on });
      return '';
    },
    track: (track) => nowPlayingUi?.announce(track),
    setTempo(bpm) {
      settings.set('tempo.bpm', bpm);
      if (settings.get('tempo.detect')) settings.set('tempo.detect', false);
    },
    beat: markBeat,
    sensor: (values) => perf?.sense?.(values),
    play(cmd) {
      if (typeof cmd.on === 'boolean') play.arm(cmd.on);
      if (cmd.clear) play.clear();
      if (Number.isInteger(cmd.instrument) && !playUi?.choose(cmd.instrument)) return 'There is no instrument ' + (cmd.instrument + 1) + '.';
      if (!cmd.points && typeof cmd.record !== 'boolean' && typeof cmd.hold !== 'boolean') return '';
      if (!state.play.armed) return 'Play by hand is off in the studio.';
      if (typeof cmd.hold === 'boolean') play.sustain(cmd.hold);
      if (typeof cmd.record === 'boolean' && cmd.record !== play.loops.recording && !play.record()) return 'There is no room for another loop.';
      if (cmd.points) play.points(cmd.points);
      return '';
    },
    paint(cmd) {
      if (typeof cmd.on === 'boolean') changePaint({ armed: cmd.on });
      if (cmd.clear) clearPaint();
      if (!cmd.points) return '';
      if (!state.livePaint.armed) return 'Touch painting is off in the studio.';
      addPaint(cmd.points);
      return '';
    },
    // A photo or video from the phone remote, into the next empty clip slot.
    media(cmd) {
      if (!clipUi?.place) return 'The clip grid is not ready.';
      notify('Receiving ' + cmd.name + ' from the phone…');
      receivePhoneMedia(cmd, {
        place: (file, layer) => clipUi.place(file, layer),
        trigger: (layer, slot) => clipPlayer.trigger(state.clipGrid, layer, slot),
      }).catch((e) => notify('Could not add ' + cmd.name + ' from the phone. ' + e.message));
      return '';
    },
    button: pressNamed,
    follow: (cmd) => linked?.receive(cmd) ?? 'Not ready.',
    followShow(cmd) {
      linked?.receiveShow(cmd);
      return '';
    },
    machineOpen: () => machineEdit?.opened() ?? 'Not ready.',
    phoneCamera(cmd) {
      answerPhone(cmd, { post: bridge.post, notify }).catch((e) => notify('A phone camera could not connect. ' + e.message));
      return '';
    },
    mapping: mappingCommand,
    nudge: (dx, dy, px, corner) => (projection ? projection.nudgeCorner(dx, dy, px, corner) : 'Projection mapping is not ready.'),
    // Clip layers from OSC, REST or the MCP server; returns an error message or ''.
    clip(layer, slot) {
      if (layer === null) return clipPlayer.stopAll(), '';
      if (!Number.isInteger(layer) || layer < 0 || layer >= state.clipGrid.layers.length) return 'There is no clip layer ' + (layer + 1) + '.';
      if (slot === null) return clipPlayer.stop(layer), '';
      if (!state.clipGrid.layers[layer].slots[slot]) return 'Layer ' + (layer + 1) + ' has no clip in slot ' + (slot + 1) + '.';
      clipPlayer.trigger(state.clipGrid, layer, slot);
      return '';
    },
    clipPiece(layer, slot, piece) {
      return clipPlayer.hit(state.clipGrid, layer, slot, piece) ? '' : 'There is no piece ' + (piece + 1) + ' in layer ' + (layer + 1) + ', slot ' + (slot + 1) + '.';
    },
    clipColumn(column) {
      if (!Number.isInteger(column) || column < 0 || column >= (state.clipGrid.layers[0]?.slots.length || 0)) return 'There is no clip column ' + (column + 1) + '.';
      return clipPlayer.triggerColumn(state.clipGrid, column) ? '' : 'Column ' + (column + 1) + ' has nothing to start.';
    },
    param: moveSceneParam,
    color(target, value) {
      if (target.startsWith('param.')) return moveSceneParam(Number(target.slice(6)), value);
      const key = SURFACE_COLORS[target];
      if (!key) return 'Unknown color ' + target + '.';
      settings.set(key, value);
      return '';
    },
  });
  const aiGate = createGate({ mode: () => settings.get('ai.control'), ask: createAskCard() });
  function runBridgeCommand(cmd) {
    noteActivity();
    // A phone, OSC or REST change to a control another source is holding is ignored.
    const key = cmd?.type === 'macro' ? 'macro.' + (cmd.index + 1) : cmd?.type === 'set' ? cmd.target : '';
    if (key && ['osc', 'desk', 'remote', 'api'].includes(cmd.source) && !arbiter.claim(cmd.source, key))
      return 'Held by ' + (SOURCE_LABELS[arbiter.lastHeld?.owner] || 'another source') + '.';
    controlMoves.hear(cmd);
    return routeCommand(cmd, api);
  }
  const assistant = createAssistant({ gate: aiGate, log: (text) => noticeLog.add(text), studio: assistantStudio(runBridgeCommand) });
  const deskLibrary = createDeskLibrary({
    list: () => ({
      cues: rootCues().map(cueName),
      layers: state.clipGrid.layers.map((l) => l.slots.map((a) => a?.name || '')),
      rows: deskControl?.rows || [],
      protocol: settings.get('desk.protocol'),
    }),
    async find(library, n) {
      if (library === 0) return preview;
      if (library === 1) {
        const scene = sceneById(rootCues()[n - 1]?.scene);
        return scene ? sceneThumb(scene) : null;
      }
      const asset = state.clipGrid.layers[library - 2]?.slots[n - 1];
      return asset ? (await prepareClip(asset))?.poster : null;
    },
  });
  bridge = createBridge({
    settings,
    program: preview,
    notify,
    getState: bridgeState,
    onCommand: runBridgeCommand,
    onData: (values) => liveData.receive(values),
    onGuests: (next) => guests.receive(next),
    onChat: receiveChat,
    watch: () => watchList(state.dataSources),
    onDesk: (msg) => deskControl?.receive(msg),
    onAsk(question) {
      if (question.kind === 'library' || question.kind === 'picture') return deskLibrary(question);
      return assistant(question);
    },
    // With merging on, the desk's levels for the lights' own universes are needed too.
    deskUniverses: () => [...new Set([...(deskControl?.universes || []), ...(settings.get('dmx.merge') !== 'off' ? lights?.universes || [] : [])])],
    onTempo: receiveExternalTempo,
    onTimecode: (msg) => showClock.receive(clockFromArtnet(msg)),
  });
  mountAudience();
  // Clips that were being made before the page was reloaded.
  const stopWaiting = bridge.subscribe(({ available }) => {
    if (!available) return;
    aiVideoUi?.refresh();
    queueMicrotask(() => stopWaiting());
  });
  setModelService({ settings, post: bridge.post, available: () => bridge.available });
  settings.subscribe((keys) => keys.includes('ai.control') && aiGate.close());
  settings.subscribe(sendTempoToLink);
  videoShare = createVideoShare({
    settings,
    bridge,
    program: preview,
    region: (which) => (which === 'all' ? null : projection.sourceRegion(which === 'selected' ? undefined : Number(which) - 1)),
  });
  linked = createLinkedStudios({
    settings,
    bridge,
    notify,
    announce,
    onDark: () => (dirty = true),
    async packShow() {
      persist();
      const text = JSON.stringify(showObject());
      return (await packShow(text, [...collectHashes([text])], getClipRecord)).blob;
    },
    openShow: (blob) => openPackage(blob, ++showRevision),
    studio: {
      state: () => ({ show: $('show-name').value, cueIndex, sceneId: state.scene, playing: state.playing, blackout: state.blackout, frozen: local.frozen, controls: bridgeState().controls }),
      takeCue: (index) => {
        if (!state.cues[index]) return 'There is no cue ' + (index + 1) + ' here.';
        takeCue(index);
        return '';
      },
      takeScene(id) {
        const scene = sceneById(id);
        if (!scene) return 'The lead shows a scene that is not here.';
        selectScene(scene, DEFAULTS, state.fade);
        stopSequence();
        return '';
      },
      toggle: (what) => (what === 'playing' ? togglePlay() : what === 'blackout' ? blackout() : local.run('freeze')),
      setControl(id, value) {
        const t = PERF_TARGET.get(id);
        if (t) perf.applyTarget(id, t.min + (t.max - t.min) * value);
      },
      setMacro: (index, value) => perf.setMacro(index, value),
      setTempo: api.setTempo,
    },
  });
  const studiosPanel = addSettingsPanel(host, {
    id: 'studio-links',
    title: 'Studios right now',
    description: 'Who follows, what they show, and whether a backup is waiting.',
    before: 'studios',
  });
  linked.mount(studiosPanel.content);
  machineEdit = createMachineEdit({
    settings,
    bridge,
    notify,
    announce,
    studio: {
      show: showObject,
      take: takeShared,
      open: (show) => openShow(JSON.stringify(show), ++showRevision, null, true),
      keep: async () => autosave.keep('replaced', { always: true, current: JSON.stringify(showObject()) }),
      get saved() {
        return !viewOnly;
      },
      hashes: (text) => collectHashes([text]),
      record: getClipRecord,
      store: (blob, hash) => storeMedia(new File([blob], 'Clip'), hash, { fromServer: true }),
      cueIndex: () => cueIndex,
      checkpoint: (name) => revisions.save(JSON.stringify(showObject()), { name, auto: true, show: $('show-name').value }).catch(() => {}),
      mayConnect: () => (account?.live.active ? 'You are editing a show together. Stop that first.' : ''),
    },
  });
  setClipSource(machineEdit.findFile);
  const machinePanel = addSettingsPanel(host, {
    id: 'machine-link',
    title: 'Show machine right now',
    description: 'Connect to the show machine, or see whether this one is ready.',
    before: 'machine',
  });
  machineEdit.mount(machinePanel.content);
  let streamButton = null;
  streamOut = createStreamOut({ settings, bridge, getCanvas: () => preview, input: signal, notify, onChange: () => streamButton?.show() });
  streamButton = mountStreamButton({
    button: $('stream-live'),
    line: $('stream-status'),
    stream: streamOut,
    notify,
    openSettings: () => (location.hash = '#settings'),
  });
  tallOut = createStreamOut({
    settings,
    bridge,
    getCanvas: () => second.canvas,
    input: signal,
    notify,
    onChange: () => tallButton?.show(),
    // Rate and quality are shared with the wide stream; the size is that of the picture.
    value: (k) => (k === 'size' ? second.canvas.width : settings.get((['kind', 'url', 'key'].includes(k) ? 'tall.' : 'stream.') + k)),
    slot: 1,
  });
  secondUi = mountSecondPicture({ host: $('second-picture-host'), settings, second, notify });
  const tallButton = mountStreamButton({
    button: secondUi.live,
    line: secondUi.line,
    stream: tallOut,
    notify,
    label: 'Go live with it',
    openSettings: () => (location.hash = '#settings'),
  });
  const status = addSettingsPanel(host, {
    id: 'bridge-status',
    title: 'Connection status',
    description: 'What the control bridge is doing right now, and the address for your phone.',
    before: 'connections',
  });
  mountBridgeStatus(status.content, { bridge, settings, notify });
  const systemPanel = addSettingsPanel(host, {
    id: 'system',
    title: 'This computer',
    description: 'How hard this computer is working, and what the browser lets the studio use.',
    before: 'alerts',
  });
  mountSystem(systemPanel.content, { bridge, settings, frames: () => frameHealth.summary(), notify });
  const versionPanel = addSettingsPanel(host, {
    id: 'version',
    title: 'Version',
    description: 'The version on this computer. A new one goes in only when the studio starts, never during a show.',
    before: 'updates',
  });
  mountUpdates(versionPanel.content, {
    bridge,
    settings,
    notify,
    quiet: () => Boolean(document.querySelector('.ls-exhibit')) || projection.getSummary().open > 0,
    beforeReload: () => window.removeEventListener('beforeunload', guardClose),
  });
  const lightsPanel = addSettingsPanel(host, {
    id: 'fixtures',
    title: 'Light fixtures',
    description:
      'Each light takes the average color of its square on the picture. A strip takes evenly spaced pixels between its two ends. Universe numbers are sent as entered (Art-Net usually starts at 0, sACN at 1).',
    before: 'lights',
  });
  lights = mountLights(lightsPanel.content, { settings, bridge, program: preview, notify, download, getBeats: () => local.beatInfo().beats, getLevel: () => lastAudio?.level || 0, getMaster: lightLevel });
  const deskPanel = addSettingsPanel(host, {
    id: 'desk-control',
    title: 'Desk control',
    description: 'What each channel of the lighting desk, each tracker, or each USB knob and button moves in the studio. Moving it by hand here still works: the last change wins, unless Control priority says otherwise.',
    before: 'desk',
  });
  deskControl = mountDeskControl(deskPanel.content, {
    settings,
    bridge,
    notify,
    mountMonitor,
    send(cmd) {
      // Blackout and freeze are switches here, and a fader up or down on a desk.
      if (cmd.want !== undefined && cmd.want === (cmd.id === 'blackout' ? state.blackout : local.frozen)) return;
      const error = runBridgeCommand({ ...cmd, source: 'desk' });
      if (error) notify('Lighting desk: ' + error);
    },
  });
  soundSender = createSoundSender({ settings, bridge });
  const pj = addSettingsPanel(host, {
    id: 'projectors',
    title: 'Projectors',
    description:
      'Turn network projectors on and off and close their shutters from here. Passwords are kept on this computer and are included when you export a rig file.',
    before: 'fixtures',
  });
  mountProjectors(pj.content, { bridge, notify });
  const ptzPanel = addSettingsPanel(host, {
    id: 'ptz-cameras',
    title: 'PTZ cameras',
    description: 'Steer network cameras and recall their stored positions, by hand or with a cue.',
    before: 'fixtures',
  });
  mountPtz(ptzPanel.content, { bridge, notify });
  mountLanguagePanel(host);
  const devicesPanel = addSettingsPanel(host, {
    id: 'other-devices',
    title: 'Other devices',
    description: 'Video switchers, recorders and media servers, and anything else that takes text commands over the network. A cue sends one when you type device, its name and the command.',
    before: 'fixtures',
  });
  mountDevices(devicesPanel.content, { bridge, notify });
  const streamsPanel = addSettingsPanel(host, {
    id: 'network-video',
    title: 'Network cameras and streams',
    description: 'Cameras and streams with an address: RTSP, SRT, RTMP, HLS, MJPEG and MPEG-TS. They appear in the list of live video sources of a Media layer. Needs ffmpeg on the computer that runs the launcher.',
    before: 'other-devices',
  });
  mountStreams(streamsPanel.content, { notify });
  const obsPanel = addSettingsPanel(host, {
    id: 'obs-control',
    title: 'OBS scenes and recording',
    description: 'What OBS is doing. Press a scene to switch to it.',
    before: 'mqtt',
  });
  obsUi = mountObs(obsPanel.content, { obs, notify });
  if (settings.get('obs.host')) obs.connect();
  const depthPanel = addSettingsPanel(host, {
    id: 'depth-sensors',
    title: 'Depth sensors',
    description: 'A Kinect, RealSense, ZED or OpenNI sensor as live video: near is bright, far is dark. Choose it as the live video source of a camera layer. How its picture is made is set here.',
    before: 'other-devices',
  });
  mountDepthSensors(depthPanel.content, { bridge, notify });
  const laserPanel = addSettingsPanel(host, {
    id: 'laser',
    title: 'Laser',
    description: 'Draws lines with a laser projector: outlines of the picture, text, shapes or an ILDA file. No light leaves the projector until you arm it here, and it is never armed by itself, by a cue or from a remote.',
    before: 'other-devices',
  });
  laser = mountLaser(laserPanel.content, {
    bridge,
    program: preview,
    getLevel: () => lastAudio?.level || 0,
    getDimmer: () => settings.get('look.dimmer'),
    isDark: () => state.blackout || !!local?.fadedOut || !!linked?.dark,
    notify,
    announce,
    download,
  });
  body = createBodyControl({
    settings,
    targets: PERF_TARGET,
    setMacro: api.setMacro,
    applyTarget: api.applyTarget,
    run: (id) => local.run(id),
    notify,
  });
  const bodyPanel = addSettingsPanel(host, {
    id: 'body-status',
    title: 'Body tracking',
    description: 'What the camera sees right now. The bars move as you raise your hands, spread your arms, step sideways and move.',
    before: 'body',
  });
  body.mount(bodyPanel.content);
}
start().catch((e) => {
  document.documentElement.dataset.studio = 'failed';
  notify('Studio startup failed. ' + e.message);
});
