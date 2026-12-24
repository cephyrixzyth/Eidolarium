// Starting shaders beside the ones in shader-lab.js: illusions that make a flat
// wall look deep (aim them at a mapped surface), marbling to stir, and light
// beams in haze. Written for Eidolarium, except hash(), which follows "Hash without
// Sine", Copyright (c) 2014 David Hoskins, MIT: vendor/adapted-code.LICENSE.
const ROOM = `float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1130, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;
const VIEW = `{"NAME":"viewer","LABEL":"Where the viewer stands","TYPE":"point2D","DEFAULT":[0.5,0.5]}`;

export const STARTERS = {
  blocks: {
    name: 'Illusion: blocks push out of the wall',
    source: `/*{"ISFVSN":"2","DESCRIPTION":"Square blocks slide out of the surface and back, lit from one side",
"INPUTS":[
{"NAME":"across","LABEL":"Blocks across","TYPE":"float","MIN":2,"MAX":24,"DEFAULT":8},
{"NAME":"travel","LABEL":"How far they push out","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.6},
{"NAME":"speed","TYPE":"float","MIN":0,"MAX":3,"DEFAULT":0.5},
{"NAME":"bass","LABEL":"Push with the bass","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.5},
${VIEW},
{"NAME":"face","LABEL":"Wall colour","TYPE":"color","DEFAULT":[0.82,0.78,0.7,1]},
{"NAME":"side","LABEL":"Colour of the sides","TYPE":"color","DEFAULT":[0.1,0.32,0.38,1]}]}*/
${ROOM}float height(vec2 cell) {
  float wave = 0.5 + 0.5 * sin(TIME * speed * 6.2832 * (0.6 + 0.8 * hash(cell)) + 6.2832 * hash(cell + 9.1));
  return clamp(wave * wave * travel + bass * eidolariumAudio.x * hash(cell + 3.7), 0.0, 1.0);
}
void main() {
  vec2 ratio = vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  vec2 p = isf_FragNormCoord * ratio, eye = viewer * ratio;
  float size = ratio.x / across;
  // Nearer things are seen larger from the viewer's place, so walk inwards from the front.
  vec3 color = vec3(0.0);
  float lift = 0.45 * size * 3.0;
  const int STEPS = 72;
  float seen = -1.0;
  vec2 q = p;
  for (int i = 0; i <= STEPS; i++) {
    float z = 1.0 - float(i) / float(STEPS);
    q = eye + (p - eye) / (1.0 + z * lift);
    if (height(floor(q / size)) >= z) { seen = z; break; }
  }
  vec2 cell = floor(q / size), f = fract(q / size);
  float top = height(cell);
  float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
  if (top - seen < 1.5 / float(STEPS)) {
    color = face.rgb * (0.55 + 0.5 * top) * (0.75 + 0.25 * smoothstep(0.0, 0.04, edge));
    // The shadow of a taller neighbour towards the light.
    float next = height(cell + vec2(-1.0, 0.0)) - top, above = height(cell + vec2(0.0, 1.0)) - top;
    color *= 1.0 - 0.55 * smoothstep(0.0, 0.3, next) * (1.0 - smoothstep(0.0, max(0.02, next), f.x));
    color *= 1.0 - 0.55 * smoothstep(0.0, 0.3, above) * smoothstep(1.0 - max(0.02, above), 1.0, f.y);
  } else {
    float upright = min(f.x, 1.0 - f.x) < min(f.y, 1.0 - f.y) ? (f.x < 0.5 ? 1.1 : 0.45) : (f.y > 0.5 ? 0.85 : 0.3);
    color = mix(side.rgb, face.rgb, 0.25) * upright * (0.35 + 0.65 * seen / max(top, 0.01));
  }
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  opening: {
    name: 'Illusion: the wall opens',
    source: `/*{"ISFVSN":"2","DESCRIPTION":"Two halves of a brick wall slide apart and show a lit room behind",
"INPUTS":[
{"NAME":"open","LABEL":"How far it is open","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.55},
{"NAME":"breathe","LABEL":"Moves by itself","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.35},
{"NAME":"depth","LABEL":"Depth of the room","TYPE":"float","MIN":0.2,"MAX":4,"DEFAULT":1.6},
${VIEW},
{"NAME":"wall","LABEL":"Wall colour","TYPE":"color","DEFAULT":[0.55,0.5,0.44,1]},
{"NAME":"lamp","LABEL":"Light in the room","TYPE":"color","DEFAULT":[1,0.62,0.28,1]}]}*/
${ROOM}vec3 bricks(vec2 p) {
  vec2 b = p * vec2(7.0, 16.0);
  b.x += 0.5 * mod(floor(b.y), 2.0);
  vec2 f = fract(b);
  float joint = smoothstep(0.0, 0.05, min(f.x, 1.0 - f.x)) * smoothstep(0.0, 0.1, min(f.y, 1.0 - f.y));
  return wall.rgb * mix(0.35, 0.75 + 0.35 * hash(floor(b)), joint);
}
void main() {
  vec2 ratio = vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  vec2 p = isf_FragNormCoord * ratio, eye = viewer * ratio;
  float gap = 0.5 * ratio.x * clamp(open + breathe * 0.4 * sin(TIME * 0.6), 0.0, 1.0);
  float middle = 0.5 * ratio.x, away = abs(p.x - middle) - gap;
  vec3 color;
  if (away > 0.0) {
    color = bricks(p - vec2(sign(p.x - middle) * gap, 0.0));
    color += lamp.rgb * 0.35 * exp(-away * 14.0) * step(0.001, gap);
  } else {
    // Follow the line of sight into a box behind the wall.
    vec3 d = vec3(p - eye, 1.2);
    vec3 at = vec3(p, 0.0);
    float tx = d.x > 0.0 ? (middle + 0.62 * ratio.x - p.x) / d.x : (middle - 0.62 * ratio.x - p.x) / min(d.x, -1e-4);
    float ty = d.y > 0.0 ? (1.0 - p.y) / d.y : (0.0 - p.y) / min(d.y, -1e-4);
    float t = min(depth / d.z, min(abs(tx), abs(ty)));
    at += d * t;
    vec2 tile = abs(ty) <= t + 1e-4 ? at.xz : abs(tx) <= t + 1e-4 ? at.zy : at.xy;
    vec2 f = abs(fract(tile * 4.0) - 0.5);
    float lines = smoothstep(0.49, 0.46, max(f.x, f.y));
    vec3 light = vec3(middle, 0.72, depth * 0.6);
    float near = 1.0 / (1.0 + 5.0 * dot(at - light, at - light));
    color = lamp.rgb * near * (0.9 + 0.9 * eidolariumAudio.w) * mix(0.35, 1.0, lines);
    color *= mix(0.45, 1.0, smoothstep(0.0, 0.12, -away));
  }
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  boxes: {
    name: 'Illusion: hollow boxes, up to eight',
    source: `/*{"ISFVSN":"2","DESCRIPTION":"Up to eight boxes in one to three rows, each hollow and seen from its own point. Match the boxes to the parts of the building or stage, then drag each vanishing point until the depth looks right from where the audience stands",
"INPUTS":[
{"NAME":"boxes","LABEL":"How many boxes","TYPE":"long","VALUES":[1,2,3,4,5,6,7,8],"LABELS":["1","2","3","4","5","6","7","8"],"DEFAULT":3},
{"NAME":"rows","LABEL":"Rows","TYPE":"long","VALUES":[1,2,3],"LABELS":["1","2","3"],"DEFAULT":1},
{"NAME":"depth","LABEL":"How deep","TYPE":"float","MIN":0.2,"MAX":6,"DEFAULT":2},
{"NAME":"vanish1","LABEL":"Vanishing point, box 1","TYPE":"point2D","DEFAULT":[0.8,0.5]},
{"NAME":"vanish2","LABEL":"Vanishing point, box 2","TYPE":"point2D","DEFAULT":[0.5,0.5]},
{"NAME":"vanish3","LABEL":"Vanishing point, box 3","TYPE":"point2D","DEFAULT":[0.2,0.5]},
{"NAME":"vanish4","LABEL":"Vanishing point, box 4","TYPE":"point2D","DEFAULT":[0.5,0.4]},
{"NAME":"vanish5","LABEL":"Vanishing point, box 5","TYPE":"point2D","DEFAULT":[0.5,0.6]},
{"NAME":"vanish6","LABEL":"Vanishing point, box 6","TYPE":"point2D","DEFAULT":[0.4,0.5]},
{"NAME":"vanish7","LABEL":"Vanishing point, box 7","TYPE":"point2D","DEFAULT":[0.6,0.5]},
{"NAME":"vanish8","LABEL":"Vanishing point, box 8","TYPE":"point2D","DEFAULT":[0.5,0.3]},
{"NAME":"tiles","TYPE":"float","MIN":1,"MAX":12,"DEFAULT":4},
{"NAME":"speed","LABEL":"Light running inwards","TYPE":"float","MIN":-3,"MAX":3,"DEFAULT":0.6},
{"NAME":"wall","LABEL":"Wall colour","TYPE":"color","DEFAULT":[0.12,0.16,0.3,1]},
{"NAME":"light","LABEL":"Line colour","TYPE":"color","DEFAULT":[0.4,0.95,1,1]}]}*/
void main() {
  // Boxes fill the rows from the top left; a shorter last row spreads over the full width.
  int wide = (int(boxes) + int(rows) - 1) / int(rows), high = (int(boxes) + wide - 1) / wide;
  float down = (1.0 - isf_FragNormCoord.y) * float(high);
  int row = min(int(down), high - 1), inRow = min(wide, int(boxes) - row * wide);
  float across = isf_FragNormCoord.x * float(inRow);
  int column = min(int(across), inRow - 1), box = row * wide + column;
  vec2 p = vec2(across - float(column), 1.0 - down + float(row));
  vec2 eyes[8] = vec2[8](vanish1, vanish2, vanish3, vanish4, vanish5, vanish6, vanish7, vanish8);
  vec2 eye = eyes[box];
  // The eye is one box away from the opening; follow its line to the first wall or the back.
  vec2 d = p - eye, walls = (step(0.0, d) - p) / (d + mix(vec2(-1e-5), vec2(1e-5), step(0.0, d)));
  float z = min(depth, min(walls.x, walls.y));
  vec2 at = p + d * z;
  bool back = z >= depth, side = walls.x < walls.y;
  vec2 grid = back ? at : vec2(side ? at.y : at.x, z);
  vec2 g = grid * tiles, soft = max(fwidth(g), vec2(0.002));
  soft = min(soft, vec2(0.5));
  vec2 edge = abs(fract(g - 0.5) - 0.5);
  float line = max(1.0 - smoothstep(0.02, 0.02 + soft.x * 1.5, edge.x), 1.0 - smoothstep(0.02, 0.02 + soft.y * 1.5, edge.y));
  float run = pow(0.5 + 0.5 * cos(6.2832 * (z - TIME * speed + float(box) * 0.25)), 8.0);
  float shade = (back ? 0.55 : side ? 0.8 : 1.0) * exp(-0.35 * z);
  vec3 color = wall.rgb * shade * (0.6 + eidolariumAudio.x) + light.rgb * exp(-0.3 * z) * (line * 0.7 + run * (0.35 + eidolariumBeat.w * 0.5));
  gl_FragColor = vec4(color, 1.0);
}
`,
  },
  room: {
    name: 'Illusion: a turning room',
    source: `/*{"ISFVSN":"2","DESCRIPTION":"The surface becomes the front of a tiled box that turns with depth",
"INPUTS":[
{"NAME":"depth","TYPE":"float","MIN":0.2,"MAX":12,"DEFAULT":4},
{"NAME":"turn","LABEL":"Turn with depth","TYPE":"float","MIN":-3,"MAX":3,"DEFAULT":0.5},
{"NAME":"speed","LABEL":"Flight speed","TYPE":"float","MIN":-3,"MAX":3,"DEFAULT":0.4},
{"NAME":"tiles","TYPE":"float","MIN":1,"MAX":16,"DEFAULT":5},
${VIEW},
{"NAME":"near","LABEL":"Colour in front","TYPE":"color","DEFAULT":[0.95,0.55,0.35,1]},
{"NAME":"far","LABEL":"Colour in the distance","TYPE":"color","DEFAULT":[0.08,0.25,0.5,1]}]}*/
void main() {
  vec2 half_ = vec2(0.5 * RENDERSIZE.x / RENDERSIZE.y, 0.5);
  vec2 p = (isf_FragNormCoord - 0.5) * 2.0 * half_, eye = (viewer - 0.5) * 2.0 * half_;
  vec2 d = p - eye;
  // Step along the line of sight until it leaves the turning box.
  float z = 0.0;
  vec2 q = p;
  bool hit = false;
  for (int i = 0; i < 96; i++) {
    z = depth * float(i) / 95.0;
    float a = turn * z * 0.5;
    q = mat2(cos(a), -sin(a), sin(a), cos(a)) * (p + d * z);
    if (abs(q.x) > half_.x || abs(q.y) > half_.y) { hit = true; break; }
  }
  if (hit) {
    float lo = max(0.0, z - depth / 95.0), hi = z;
    for (int i = 0; i < 7; i++) {
      z = 0.5 * (lo + hi);
      float a = turn * z * 0.5;
      q = mat2(cos(a), -sin(a), sin(a), cos(a)) * (p + d * z);
      if (abs(q.x) > half_.x || abs(q.y) > half_.y) hi = z; else lo = z;
    }
  }
  bool sideWall = abs(q.x) / half_.x > abs(q.y) / half_.y;
  vec2 tile = hit ? (sideWall ? vec2(q.y, z + TIME * speed) : vec2(q.x, z + TIME * speed)) : q;
  vec2 f = abs(fract(tile * tiles) - 0.5);
  float grid = smoothstep(0.5, 0.42, max(f.x, f.y));
  float check = mod(floor(tile.x * tiles) + floor(tile.y * tiles), 2.0);
  vec3 color = mix(near.rgb, far.rgb, smoothstep(0.0, 1.0, z / depth));
  color *= mix(0.3, 1.0, grid) * mix(0.55, 1.0, check) * (sideWall ? 1.0 : 0.72) * exp(-z * 0.35);
  color *= 1.0 + 0.8 * eidolariumBeat.w * smoothstep(0.35, 0.0, abs(fract(z / depth - eidolariumBeat.x) - 0.5));
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  marbling: {
    name: 'Marbling to stir',
    source: `/*{"ISFVSN":"2","DESCRIPTION":"Ink floating on water: move the brush to stir, and the pattern drifts by itself",
"INPUTS":[
{"NAME":"brush","LABEL":"Brush","TYPE":"point2D","DEFAULT":[0.5,0.5]},
{"NAME":"size","LABEL":"Brush size","TYPE":"float","MIN":0.02,"MAX":0.4,"DEFAULT":0.12},
{"NAME":"drift","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.4},
{"NAME":"fresh","LABEL":"New ink","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.15},
{"NAME":"inkA","LABEL":"Ink one","TYPE":"color","DEFAULT":[0.05,0.16,0.34,1]},
{"NAME":"inkB","LABEL":"Ink two","TYPE":"color","DEFAULT":[0.86,0.34,0.2,1]},
{"NAME":"paper","TYPE":"color","DEFAULT":[0.95,0.9,0.8,1]}],
"PASSES":[{"TARGET":"ink","PERSISTENT":true,"FLOAT":true},{}]}*/
${ROOM}vec2 swirl(vec2 p, float t) {
  return vec2(sin(p.y * 4.1 + t) + 0.5 * sin(p.y * 9.7 - t * 1.3 + p.x * 3.0), cos(p.x * 4.7 - t * 0.8) + 0.5 * cos(p.x * 8.3 + t * 1.1 + p.y * 2.0));
}
void main() {
  vec2 uv = isf_FragNormCoord, ratio = vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  if (PASSINDEX == 0) {
    // Red and green: how much of each ink. Blue and alpha: where the brush was.
    vec4 corner = texture(ink, vec2(0.5) / RENDERSIZE);
    vec2 before = FRAMEINDEX < 2 ? brush : corner.ba;
    vec2 stroke = clamp(brush - before, -0.08, 0.08);
    vec2 away = (uv - brush) * ratio;
    vec2 back = uv - stroke * exp(-dot(away, away) / (size * size));
    back -= swirl(uv * ratio, TIME * 0.15) * drift * 0.0009 * (1.0 + 2.0 * eidolariumAudio.x);
    vec2 v = texture(ink, back).rg;
    float bands = sin(uv.x * ratio.x * 26.0 + 5.0 * sin(uv.y * 7.0 + TIME * 0.1));
    vec2 start = vec2(smoothstep(0.55, 0.75, bands), smoothstep(0.55, 0.75, -bands));
    v = FRAMEINDEX < 2 ? start : mix(v, start, fresh * 0.012);
    gl_FragColor = vec4(v, brush);
  } else {
    vec2 v = clamp(texture(ink, uv).rg, 0.0, 1.0);
    vec3 color = mix(mix(paper.rgb, inkA.rgb, v.x), inkB.rgb, v.y);
    gl_FragColor = vec4(color * (0.97 + 0.05 * hash(floor(uv * RENDERSIZE / 2.0))), 1.0);
  }
}`,
  },
  haze: {
    name: 'Beams in haze',
    source: `/*{"ISFVSN":"2","DESCRIPTION":"A fan of light beams through drifting haze, for a projector aimed at the audience's smoke",
"INPUTS":[
{"NAME":"beams","TYPE":"float","MIN":1,"MAX":24,"DEFAULT":9},
{"NAME":"thin","LABEL":"Thinness","TYPE":"float","MIN":0.02,"MAX":1,"DEFAULT":0.85},
{"NAME":"fan","LABEL":"Width of the fan","TYPE":"float","MIN":0.1,"MAX":1,"DEFAULT":0.7},
{"NAME":"sweep","TYPE":"float","MIN":0,"MAX":3,"DEFAULT":0.6},
{"NAME":"smoke","LABEL":"Haze","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.6},
{"NAME":"source","LABEL":"Where they start","TYPE":"point2D","DEFAULT":[0.5,0.02]},
{"NAME":"colorA","LABEL":"First colour","TYPE":"color","DEFAULT":[0.2,0.9,1,1]},
{"NAME":"colorB","LABEL":"Second colour","TYPE":"color","DEFAULT":[1,0.25,0.6,1]}]}*/
${ROOM}float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
void main() {
  vec2 p = (isf_FragNormCoord - source) * vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  float away = length(p), a = atan(p.x, p.y) / (3.14159 * fan) + 0.12 * sin(TIME * sweep);
  float place = (a + 0.5) * beams, number = floor(place);
  float lit = abs(a) < 0.5 ? 1.0 : 0.0;
  float level = 0.35 + 0.65 * (0.5 + 0.5 * sin(number * 2.4 + TIME * sweep * 2.0)) + eidolariumBeat.w * 0.6;
  float beam = pow(max(0.0, 1.0 - abs(fract(place) - 0.5) * 2.0), 1.0 + thin * thin * 60.0);
  float cloud = noise(p * 5.0 + vec2(TIME * 0.12, -TIME * 0.05)) * 0.6 + noise(p * 13.0 - TIME * 0.1) * 0.4;
  vec3 color = mix(colorA.rgb, colorB.rgb, clamp(number / max(1.0, beams - 1.0), 0.0, 1.0));
  color *= beam * lit * level * mix(1.0, cloud * 1.6, smoke) / (0.5 + away * 0.9);
  gl_FragColor = vec4(color, 1.0);
}`,
  },
};
