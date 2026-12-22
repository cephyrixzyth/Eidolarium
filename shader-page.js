// A shader look as one web page: no Eidolarium, no server, no other files.
// Everything the page needs is in the text, so it can be mailed, hosted or put
// in an <iframe>. Sound inputs are silent there and a lower layer is empty.

// Runs inside the page. Kept as a function so that ESLint and the tests see it.
function play(look) {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) return void (document.body.textContent = 'This picture needs a browser with WebGL 2.');
  const float = Boolean(gl.getExtension('EXT_color_buffer_float'));
  const part = (type, text) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(program, s);
  };
  const program = gl.createProgram();
  part(gl.VERTEX_SHADER, look.vertex);
  part(gl.FRAGMENT_SHADER, look.fragment);
  gl.bindAttribLocation(program, 0, 'pos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return void (document.body.textContent = 'This browser cannot draw the picture.');
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = (n) => gl.getUniformLocation(program, n);
  const texture = (w, h, half, pixel) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    if (half && float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixel ? new Uint8Array(pixel) : null);
    return t;
  };
  const empty = look.textures.map(({ name, pixel }) => ({ at: at(name), texture: texture(1, 1, false, pixel) }));
  const frameBuffer = gl.createFramebuffer();
  let targets = [];
  let frame = 0,
    before = 0;
  function fit() {
    const k = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(innerWidth * k)),
      h = Math.max(1, Math.round(innerHeight * k));
    if (canvas.width === w && canvas.height === h && frame) return;
    canvas.width = w;
    canvas.height = h;
    for (const t of targets) [t.read, t.write].forEach((x) => gl.deleteTexture(x));
    targets = look.passes.filter((p) => p.TARGET).map((p) => ({ name: p.TARGET, at: at(p.TARGET), read: texture(w, h, p.FLOAT), write: texture(w, h, p.FLOAT) }));
    frame = 0;
  }
  for (const { name, type, value } of look.values) {
    if (type === 'color') gl.uniform4fv(at(name), value);
    else if (type === 'point2D') gl.uniform2fv(at(name), value);
    else if (type === 'bool' || type === 'long') gl.uniform1i(at(name), Number(value));
    else gl.uniform1f(at(name), value);
  }
  gl.uniform4f(at('eidolariumControls'), 0.65, 0.5, 0.4, 0);
  function draw(stamp) {
    fit();
    const time = stamp / 1000;
    const d = new Date();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at('RENDERSIZE'), canvas.width, canvas.height);
    gl.uniform1f(at('TIME'), time);
    gl.uniform1f(at('TIMEDELTA'), frame ? time - before : 0);
    gl.uniform1i(at('FRAMEINDEX'), frame++);
    gl.uniform4f(at('DATE'), d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
    gl.uniform4f(at('eidolariumBeat'), (time * 2) % 1, (time / 2) % 1, 120, 0);
    before = time;
    let unit = 0;
    const bind = (where, t) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(where, unit++);
    };
    for (const e of empty) bind(e.at, e.texture);
    const first = unit;
    look.passes.forEach((p, k) => {
      unit = first;
      for (const t of targets) bind(t.at, t.read);
      const t = targets.find((x) => x.name === p.TARGET);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t ? frameBuffer : null);
      if (t) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.write, 0);
      gl.uniform1i(at('PASSINDEX'), k);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (t) [t.read, t.write] = [t.write, t.read];
    });
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The page. `look` = { name, vertex, fragment, passes, values: [{ name, type, value }], textures: [{ name, pixel }] }. */
export function shaderPage({ name, ...look }) {
  // "</script" and "<!--" inside a shader must not end the script.
  const data = JSON.stringify(look).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(name)}</title>
<style>html,body{margin:0;height:100%;background:#000;color:#fff;font:16px system-ui;overflow:hidden}canvas{display:block;width:100%;height:100%}</style>
<canvas aria-label="${escapeHtml(name)}"></canvas>
<script>(${play})(${data})</script>
</html>
`;
}
