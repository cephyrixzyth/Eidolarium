// Phone cameras as live video. The phone remote (control.js) offers its camera
// over WebRTC; the launcher only carries the offer and the answer, the picture
// itself goes from phone to studio. In the live video menu a phone is
// "phone" (whichever phone sends) or "phone:<name>".
import { gathered } from './stream-out.js';

export const PHONE = 'phone';
const PREFIX = 'phone:';
// A phone that has not connected by then has given up or cannot reach the studio.
const CONNECT_MS = 30_000;

export function isPhoneChoice(choice) {
  return choice === PHONE || (typeof choice === 'string' && choice.startsWith(PREFIX) && choice.length > PREFIX.length);
}
export function phoneLabel(choice) {
  return choice === PHONE ? 'Any phone camera' : 'Phone: ' + choice.slice(PREFIX.length);
}

// name -> { peer, stream, taken: Set of streams handed out }
const phones = new Map();
const listeners = new Set();
const emit = (event) => listeners.forEach((fn) => fn(event));

export function onPhones(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function phoneChoices() {
  return [...phones.keys()].map((name) => PREFIX + name);
}

function hangUp(name, phone) {
  phone.peer.onconnectionstatechange = null;
  phone.peer.close();
  if (phones.get(name) === phone) phones.delete(name);
  for (const stream of phone.taken)
    for (const track of stream.getTracks()) {
      if (track.readyState === 'ended') continue;
      track.stop();
      // stop() is silent; whoever shows the picture hears that it ended.
      track.dispatchEvent(new Event('ended'));
    }
  phone.taken.clear();
}

export function openPhoneStream(choice) {
  const phone = choice === PHONE ? [...phones.values()].at(-1) : phones.get(choice.slice(PREFIX.length));
  if (!phone) throw new Error('No phone is sending its camera. Open the phone remote, then Phone camera, and press Start.');
  // A copy, so that switching the live video off here leaves the phone connected.
  const stream = new MediaStream(phone.stream.getVideoTracks().map((t) => t.clone()));
  phone.taken.add(stream);
  return stream;
}

// Two phones with the same name are told apart by a number.
export function freeName(name, taken) {
  if (!taken.includes(name)) return name;
  let n = 2;
  while (taken.includes(name + ' ' + n)) n++;
  return name + ' ' + n;
}

// Answers one offer. Resolves with the phone's name once its picture arrives.
export async function answerPhone(cmd, { post, notify = () => {} }) {
  const reply = (body) => post('/api/camera-answer', JSON.stringify({ id: cmd.id, ...body }));
  if (typeof RTCPeerConnection !== 'function') return reply({ error: 'This browser cannot receive a phone camera.' });
  const peer = new RTCPeerConnection();
  try {
    const arrived = new Promise((resolve) => {
      peer.ontrack = (e) => e.track.kind === 'video' && resolve(e.streams[0] || new MediaStream([e.track]));
    });
    await peer.setRemoteDescription({ type: 'offer', sdp: cmd.sdp });
    await peer.setLocalDescription(await peer.createAnswer());
    await gathered(peer, 2000);
    const stream = await arrived;
    const name = freeName(cmd.name, [...phones.keys()]);
    const phone = { peer, stream, taken: new Set() };
    const giveUp = setTimeout(() => phones.get(name) !== phone && gone(), CONNECT_MS);
    const gone = () => {
      clearTimeout(giveUp);
      const known = phones.get(name) === phone;
      hangUp(name, phone);
      if (known) emit({ name, on: false });
    };
    peer.ondatachannel = (e) => (e.channel.onclose = gone);
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected' && !phones.has(name)) {
        phones.set(name, phone);
        notify('The camera of ' + name + ' is ready as live video.');
        emit({ name, on: true });
      } else if (peer.connectionState === 'failed') gone();
    };
    const r = await reply({ sdp: peer.localDescription.sdp });
    if (!(await r.json()).ok) throw new Error('The phone stopped waiting.');
  } catch (e) {
    peer.close();
    reply({ error: 'Eidolarium could not read the camera offer.' }).catch(() => {});
    throw e;
  }
}
