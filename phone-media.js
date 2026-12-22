// Phone media drop: a photo or video sent from the phone remote lands in the
// next empty clip slot. Clip layers play videos, so a photo becomes a short
// still video first (WebM, at most 1920 × 1080, the photo's own shape).

export const STILL_SECONDS = 4;

// Size of the still video for a w×h photo: fitted inside 1920 × 1080, even sides.
export function stillSize(w, h, maxW = 1920, maxH = 1080) {
  if (!(w > 0 && h > 0)) return [maxW, maxH];
  const s = Math.min(1, maxW / w, maxH / h);
  const even = (x) => Math.max(2, Math.round((x * s) / 2) * 2);
  return [even(w), even(h)];
}

// A file name for the clip: the phone's name with an extension that fits.
export function mediaFileName(name, mime) {
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }[mime] || 'bin';
  const base = String(name || 'Phone media').replace(/\.[a-z0-9]{2,5}$/i, '').trim() || 'Phone media';
  return base + '.' + ext;
}

export async function stillToVideo(blob, seconds = STILL_SECONDS) {
  const image = await createImageBitmap(blob);
  const [w, h] = stillSize(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const paint = () => ctx.drawImage(image, 0, 0, w, h);
  paint();
  const stream = canvas.captureStream(30);
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4e6 });
  const parts = [];
  recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise((resolve, reject) => {
    recorder.onstop = resolve;
    recorder.onerror = (e) => reject(e.error || new Error('Recording failed.'));
  });
  recorder.start(500);
  // Keep painting so the stream carries frames for the whole length.
  const timer = setInterval(paint, 100);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  clearInterval(timer);
  recorder.stop();
  await done;
  stream.getTracks().forEach((t) => t.stop());
  image.close?.();
  return new Blob(parts, { type: 'video/webm' });
}

// Collects one drop from the launcher and places it. Returns a short message.
export async function receivePhoneMedia(cmd, { place, trigger, fetchImpl = globalThis.fetch }) {
  const r = await fetchImpl('/api/phone-media/' + encodeURIComponent(cmd.id), { headers: { 'X-Eidolarium-Bridge': '1' }, cache: 'no-store' });
  if (!r.ok) throw new Error('The phone media was not there any more.');
  let blob = await r.blob();
  let name = mediaFileName(cmd.name, cmd.mime);
  if (cmd.mime.startsWith('image/')) {
    blob = await stillToVideo(new Blob([blob], { type: cmd.mime }));
    name = name.replace(/\.[a-z]+$/, '.webm');
  }
  const file = new File([blob], name, { type: blob.type || cmd.mime });
  const at = await place(file, Number.isInteger(cmd.layer) ? cmd.layer : null);
  if (at && cmd.show) trigger(...at);
  return at;
}
