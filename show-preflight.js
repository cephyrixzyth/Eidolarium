export async function runShowPreflight({ hashes, lookupClip, outputs, network, audioMode, audioPeak }) {
  let media;
  try {
    let missing = 0;
    for (const hash of hashes) if (!await lookupClip(hash)) missing++;
    media = missing
      ? { state: 'attention', message: missing + ' referenced video clip(s) are missing from this browser.' }
      : { state: 'ready', message: hashes.length ? 'All referenced clips are available.' : 'No stored video clips are referenced.' };
  } catch {
    media = { state: 'attention', message: 'Browser storage could not be checked for video clips.' };
  }
  const routings = {
    state: outputs.open === outputs.total ? 'ready' : 'attention',
    message: outputs.open + ' of ' + outputs.total + ' local output windows open. ' +
      (outputs.closedNames?.length ? 'Closed: ' + outputs.closedNames.join(', ') + '. ' : '') +
      network + ' connected network receiver(s).',
  };
  const audio = audioMode === 'off'
    ? { state: 'info', message: 'Audio input is set to Silent.' }
    : audioMode === 'pulse'
      ? { state: 'info', message: 'Using the internal pulse.' }
      : audioPeak > 0.012
        ? { state: 'ready', message: 'Signal detected on the selected audio input.' }
        : { state: 'attention', message: 'No signal detected. Play the source and run the check again.' };
  return [media, routings, audio];
}
