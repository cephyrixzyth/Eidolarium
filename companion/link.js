// The connection to the studio's phone remote, and what its state means for
// buttons. No Companion code here, so it can be tested on its own.
'use strict';

/** Variables from one state message. */
function variablesOf(s) {
  const cue = Number.isInteger(s.cueIndex) && s.cueIndex >= 0 ? s.cueIndex : -1;
  return {
    show: s.show || '',
    scene: s.scene || '',
    cue_number: cue + 1 || '',
    cue_name: s.cues?.[cue] || '',
    next_cue_name: s.cues?.[cue + 1] || '',
    cue_count: s.cues?.length || 0,
    bpm: s.bpm || '',
    dimmer: Number.isFinite(s.dimmer) ? Math.round(s.dimmer * 100) : '',
    playing: s.playing ? 'Playing' : 'Paused',
    blackout: s.blackout ? 'Blackout' : '',
    track: s.track ? [s.track.artist, s.track.title].filter(Boolean).join(' - ') : '',
  };
}

/** Splits an event stream into its messages. Give it text as it arrives. */
function eventReader(onMessage) {
  let rest = '';
  return (text) => {
    const parts = (rest + text).split(/\r?\n\r?\n/);
    rest = parts.pop();
    for (const part of parts) {
      const data = part
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      try {
        onMessage(JSON.parse(data));
      } catch {
        /* A broken message is skipped; the next one has everything again. */
      }
    }
  };
}

class StudioLink {
  constructor({ http, address, pin, onState, onStatus }) {
    Object.assign(this, { http, address, pin, onState, onStatus });
    this.stopped = false;
    this.wait = 1000;
    this.run();
  }

  request(path, { method = 'GET', body } = {}) {
    const url = new URL(path, this.address);
    return this.http[url.protocol === 'https:' ? 'https' : 'http'].request(url, {
      method,
      // The studio makes its own certificate; the PIN decides who may talk.
      rejectUnauthorized: false,
      timeout: 10000,
      headers: { 'X-Eidolarium-Pin': this.pin, ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}) },
    });
  }

  run() {
    if (this.stopped) return;
    const again = (why, kind = 'offline') => {
      if (this.stopped || this.retry) return;
      this.onStatus(kind, why);
      this.retry = setTimeout(() => {
        this.retry = null;
        this.run();
      }, this.wait);
      this.wait = Math.min(15000, this.wait * 2);
    };
    const request = (this.stream = this.request('/api/stream'));
    request.on('response', (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        // A wrong PIN is not tried quickly: eight wrong ones lock this computer out for a minute.
        if (response.statusCode === 401) this.wait = 15000;
        return again(response.statusCode === 401 ? 'The PIN was not accepted.' : 'The studio answered ' + response.statusCode + '.', response.statusCode === 401 ? 'pin' : 'offline');
      }
      request.setTimeout(0);
      this.wait = 1000;
      this.onStatus('ok', '');
      const read = eventReader((message) => message.kind === 'state' && message.state && this.onState(message.state));
      response.setEncoding('utf8');
      response.on('data', read);
      response.on('close', () => again('The studio closed the connection.'));
    });
    request.on('timeout', () => request.destroy(new Error('No answer.')));
    request.on('error', (e) => again(e.message));
    request.end();
  }

  send(command) {
    const body = JSON.stringify(command);
    const request = this.request('/api/command', { method: 'POST', body });
    request.on('response', (r) => r.resume());
    request.on('timeout', () => request.destroy());
    request.on('error', (e) => this.onStatus('offline', e.message));
    request.end(body);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    this.stream?.destroy();
  }
}

module.exports = { StudioLink, eventReader, variablesOf };
