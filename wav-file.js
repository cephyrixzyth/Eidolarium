/** Blocks of planes ([left, right] Float32Arrays) as a 16-bit WAV file. */
export function wavFile(blocks, sampleRate, channels = 2) {
  const frames = blocks.reduce((n, b) => n + b[0].length, 0),
    head = new DataView(new ArrayBuffer(44)),
    bytes = frames * channels * 2;
  const put = (at, text) => [...text].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'RIFF');
  head.setUint32(4, 36 + bytes, true);
  put(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, channels, true);
  head.setUint32(24, sampleRate, true);
  head.setUint32(28, sampleRate * channels * 2, true);
  head.setUint16(32, channels * 2, true);
  head.setUint16(34, 16, true);
  put(36, 'data');
  head.setUint32(40, bytes, true);
  const samples = blocks.map((planes) => {
    const out = new Int16Array(planes[0].length * channels);
    for (let c = 0; c < channels; c++) {
      const plane = planes[c] || planes[0];
      for (let i = 0; i < plane.length; i++) out[i * channels + c] = Math.round(Math.min(1, Math.max(-1, plane[i])) * 32767);
    }
    return out;
  });
  return new Blob([head, ...samples], { type: 'audio/wav' });
}
