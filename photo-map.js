// Surfaces suggested by a language model that can see: it gets the photo of
// the room and answers with outlines, which become picks in Map from a camera
// or photo (camera-map.js).
export const PHOTO_PROMPT = `You look at a photo of a room, a stage or a building for projection mapping. List the flat parts that a projector could light one by one: walls, panels, windows, doors, steps, box sides, columns, screens, picture frames.
Answer with JSON only: {"surfaces":[{"name":"Left door","points":[[x,y],[x,y],[x,y],[x,y]]}]}
x and y run from 0 at the left and top of the photo to 1000 at its right and bottom. Follow each outline round with 4 points for anything with four sides, and 3 to 12 points for other shapes. Put points exactly on the visible corners. At most 24 surfaces, the largest first. No people, no furniture that moves, and no surface twice.`;

export const photoMessages = (picture, wish = '') => [
  { role: 'system', content: PHOTO_PROMPT },
  {
    role: 'user',
    content: [
      { type: 'text', text: wish.trim() ? 'Only these: ' + wish.trim().slice(0, 300) : 'All surfaces worth mapping.' },
      { type: 'image_url', image_url: { url: picture } },
    ],
  },
];

const area = (points) => Math.abs(points.reduce((n, [x, y], i) => n + x * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * y, 0)) / 2;

/** The outlines in the answer: [{ name, points: 0..1 of the photo }]. Throws when there is nothing to read. */
export function readSurfaces(text) {
  const body = String(text).replace(/<think>[\s\S]*?<\/think>/g, ''),
    from = body.search(/[[{]/),
    to = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  let data;
  try {
    data = JSON.parse(body.slice(from, to + 1));
  } catch {
    throw new Error('The model answered without a list of surfaces. Use a model that can see pictures.');
  }
  const list = Array.isArray(data) ? data : data?.surfaces;
  if (!Array.isArray(list)) throw new Error('The model answered without a list of surfaces. Use a model that can see pictures.');
  const raw = list.flatMap((s) => {
    let points = s?.points;
    // Some models answer with a box or with { x, y } instead.
    const b = s?.box ?? s?.bbox ?? s?.bbox_2d;
    if (!points && Array.isArray(b) && b.length === 4) points = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
    if (!Array.isArray(points)) return [];
    points = points.slice(0, 24).map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [Number(p?.x), Number(p?.y)]));
    return points.length >= 3 && points.every((p) => p.every(Number.isFinite)) ? [{ name: String(s.name ?? s.label ?? '').trim().slice(0, 60), points }] : [];
  });
  // Fractions of the picture instead of thousandths.
  const most = Math.max(...raw.flatMap((s) => s.points.flat()), 0),
    scale = most <= 1.001 ? 1 : 1000;
  return raw
    .slice(0, 24)
    .map((s) => ({ ...s, points: s.points.map((p) => p.map((v) => Math.min(1, Math.max(0, v / scale)))) }))
    .filter((s) => area(s.points) > 0.0004);
}
