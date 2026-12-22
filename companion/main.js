// Bitfocus Companion module for Eidolarium. It connects to the phone remote.
'use strict';
const http = require('node:http');
const https = require('node:https');
const { InstanceBase, InstanceStatus, Regex, combineRgb, runEntrypoint } = require('@companion-module/base');
const { StudioLink, variablesOf } = require('./link.js');

const VARIABLES = {
  show: 'Show name',
  scene: 'Scene on screen',
  cue_number: 'Cue number',
  cue_name: 'Cue name',
  next_cue_name: 'Next cue name',
  cue_count: 'Number of cues',
  bpm: 'Tempo in BPM',
  dimmer: 'Dimmer in percent',
  playing: 'Playing or Paused',
  blackout: 'Blackout, or empty',
  track: 'Track now playing',
};
const FALLBACK_ACTIONS = [
  { id: 'nextCue', label: 'Next cue' },
  { id: 'prevCue', label: 'Previous cue' },
  { id: 'blackout', label: 'Blackout' },
  { id: 'freeze', label: 'Freeze' },
];

class Eidolarium extends InstanceBase {
  async init(config) {
    this.state = {};
    this.actionList = '';
    this.setVariableDefinitions(Object.entries(VARIABLES).map(([variableId, name]) => ({ variableId, name })));
    this.setFeedbackDefinitions(this.feedbacks());
    this.describeActions(FALLBACK_ACTIONS);
    await this.configUpdated(config);
  }

  async destroy() {
    this.link?.stop();
  }

  async configUpdated(config) {
    this.link?.stop();
    this.link = null;
    if (!config.host || !config.pin) return this.updateStatus(InstanceStatus.BadConfig, 'Enter the address and the PIN.');
    this.updateStatus(InstanceStatus.Connecting);
    this.link = new StudioLink({
      http: { http, https },
      address: (config.secure ? 'https://' : 'http://') + config.host + ':' + (config.port || 4864),
      pin: String(config.pin),
      onStatus: (kind, why) => this.updateStatus({ ok: InstanceStatus.Ok, pin: InstanceStatus.AuthenticationFailure }[kind] || InstanceStatus.ConnectionFailure, why || undefined),
      onState: (state) => {
        this.state = state;
        this.setVariableValues(variablesOf(state));
        this.checkFeedbacks();
        const list = JSON.stringify(state.actions || []);
        if (state.actions?.length && list !== this.actionList) {
          this.actionList = list;
          this.describeActions(state.actions);
        }
      },
    });
  }

  getConfigFields() {
    return [
      { type: 'textinput', id: 'host', label: 'Address of the Eidolarium computer', width: 6, regex: Regex.HOSTNAME },
      { type: 'number', id: 'port', label: 'Remote port', width: 3, default: 4864, min: 1, max: 65535 },
      { type: 'textinput', id: 'pin', label: 'Remote PIN', width: 3 },
      { type: 'checkbox', id: 'secure', label: 'HTTPS (Secure remote)', width: 6, default: false },
    ];
  }

  describeActions(list) {
    const send = (make) => (event) => {
      const command = make(event.options);
      if (command) this.link?.send(command);
    };
    this.setActionDefinitions({
      run: {
        name: 'Run an action',
        options: [{ type: 'dropdown', id: 'id', label: 'Action', default: list[0].id, choices: list.map((a) => ({ id: a.id, label: a.label })) }],
        callback: send((o) => ({ type: 'action', id: o.id })),
      },
      cue: {
        name: 'Take a cue',
        options: [{ type: 'number', id: 'number', label: 'Cue number', default: 1, min: 1, max: 9999 }],
        callback: send((o) => ({ type: 'cue', index: Number(o.number) - 1 })),
      },
      macro: {
        name: 'Set a macro',
        options: [
          { type: 'number', id: 'number', label: 'Macro', default: 1, min: 1, max: 8 },
          { type: 'number', id: 'value', label: 'Value in percent', default: 100, min: 0, max: 100, range: true },
        ],
        callback: send((o) => ({ type: 'macro', index: Number(o.number) - 1, value: Number(o.value) / 100 })),
      },
      slider: {
        name: 'Set a slider',
        options: [
          { type: 'textinput', id: 'target', label: 'Control, for example look.dimmer', default: 'look.dimmer' },
          { type: 'number', id: 'value', label: 'Value in percent', default: 100, min: 0, max: 100, range: true },
        ],
        callback: send((o) => ({ type: 'set', target: String(o.target).trim(), value: Number(o.value) / 100, normalized: true })),
      },
      text: {
        name: 'Show text',
        options: [{ type: 'textinput', id: 'text', label: 'Text (empty hides it)', default: '', useVariables: true }],
        callback: async (event) => this.link?.send({ type: 'text', text: await this.parseVariablesInString(event.options.text) }),
      },
    });
  }

  feedbacks() {
    const lit = { bgcolor: combineRgb(180, 30, 30), color: combineRgb(255, 255, 255) };
    const when = (name, defaultStyle, test, options = []) => ({ type: 'boolean', name, defaultStyle, options, callback: (f) => Boolean(test(this.state, f.options)) });
    return {
      blackout: when('Blackout is on', lit, (s) => s.blackout),
      frozen: when('The picture is frozen', { bgcolor: combineRgb(30, 90, 180), color: lit.color }, (s) => s.frozen),
      playing: when('The show is playing', { bgcolor: combineRgb(30, 120, 60), color: lit.color }, (s) => s.playing),
      standby: when('This studio stands by as a backup', { bgcolor: combineRgb(170, 110, 20), color: lit.color }, (s) => s.standby),
      cue: when('A cue is on screen', { bgcolor: combineRgb(30, 120, 60), color: lit.color }, (s, o) => s.cueIndex === Number(o.number) - 1, [
        { type: 'number', id: 'number', label: 'Cue number', default: 1, min: 1, max: 9999 },
      ]),
    };
  }
}

runEntrypoint(Eidolarium, []);
