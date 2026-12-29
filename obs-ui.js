// The OBS panel in Settings: the state of the connection, the scenes and the
// recording and stream buttons.
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
export function mountObs(host, { obs, notify }) {
  const status = el('p', { className: 'cx-note', id: 'obs-status' });
  status.setAttribute('role', 'status');
  const scenes = el('div', { className: 'cx-toolbar', id: 'obs-scenes' });
  const button = (id, onclick) => el('button', { type: 'button', className: 'secondary', id, onclick });
  const run = (order) => obs.order(order).catch((e) => notify(e.message));
  const record = button('obs-record', () => run(obs.state.recording ? 'record stop' : 'record start'));
  const stream = button('obs-stream', () => run(obs.state.streaming ? 'stream stop' : 'stream start'));
  const again = button('obs-connect', () => obs.connect());
  again.textContent = 'Connect again';
  host.append(status, scenes, el('div', { className: 'cx-toolbar' }, record, stream, again));
  function render() {
    const s = obs.state,
      on = s.status === 'on';
    status.textContent = on ? 'Connected. ' + (s.scene ? 'OBS shows ' + s.scene + '.' : '') + (s.recording ? (s.paused ? ' Recording is paused.' : ' It is recording.') : '') + (s.streaming ? ' It is streaming.' : '') : s.message || 'Enter the address of OBS above to connect.';
    record.textContent = s.recording ? 'Stop recording in OBS' : 'Record in OBS';
    stream.textContent = s.streaming ? 'Stop the stream in OBS' : 'Stream from OBS';
    record.hidden = stream.hidden = !on;
    again.hidden = on || s.status === 'off' && !s.message;
    scenes.replaceChildren(
      ...s.scenes.map((name) => {
        const b = button('', () => run('scene ' + name));
        b.removeAttribute('id');
        b.textContent = name;
        b.setAttribute('aria-pressed', String(name === s.scene));
        return b;
      }),
    );
  }
  render();
  return { render };
}
