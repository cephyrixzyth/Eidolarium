// Builds a Shadertoy-style JSON export used by the multipass tests.
export const multipass = {
  Shader: {
    info: { id: 'tstABC', name: 'Counter trail', username: 'tester' },
    renderpass: [
      { type: 'common', name: 'Common', inputs: [], outputs: [], code: 'float level(float x) { return clamp(x, 0.0, 1.0); }' },
      {
        type: 'buffer', name: 'Buffer A',
        inputs: [{ id: '4dXGR8', ctype: 'buffer', channel: 0, sampler: { filter: 'linear', wrap: 'clamp' } }],
        outputs: [{ id: '4dXGR8', channel: 0 }],
        code: `#define STEP 0.25
float shade(vec2 p) { return STEP; }
void mainImage(out vec4 o, in vec2 f) {
  vec4 last = texelFetch(iChannel0, ivec2(f), 0);
  o = vec4(last.r + shade(f), 2.5, 0.0, 1.0);
}`,
      },
      {
        type: 'buffer', name: 'Buffer B',
        inputs: [{ id: '4dXGR8', ctype: 'buffer', channel: 1 }, { id: 33, ctype: 'keyboard', channel: 0 }],
        outputs: [{ id: 'XsXGR8', channel: 0 }],
        code: `#define STEP 2.0
float shade(vec2 p) { return 0.0; }
void mainImage(out vec4 o, in vec2 f) {
  o = vec4(texelFetch(iChannel1, ivec2(f), 0).r / STEP + shade(f) + texture(iChannel0, vec2(0.5)).r, 0.0, 0.0, 1.0);
}`,
      },
      {
        type: 'image', name: 'Image',
        inputs: [{ id: 'XsXGR8', ctype: 'buffer', channel: 2 }, { id: '4dXGR8', ctype: 'buffer', channel: 0, sampler: { filter: 'nearest', wrap: 'repeat' } }],
        outputs: [{ id: '4dfGRr', channel: 0 }],
        code: `void mainImage(out vec4 o, in vec2 f) {
  vec2 uv = f / iResolution.xy;
  float big = texture(iChannel0, uv).g;
  o = vec4(level(texture(iChannel2, uv).r), level(big - 1.5), 0.0, 1.0);
}`,
      },
    ],
  },
};
