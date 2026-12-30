"""Another app in an Ableton Link session: begins one at 133 and prints each tempo it sees."""
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from tempo_sync import LinkPeer  # noqa: E402

peer = LinkPeer(lambda *a: None)
peer.start()
time.sleep(0.5)
peer.set_tempo(133)
last = None
while True:
    bpm = round(60e6 / peer.line[0], 1)
    peer.sample()
    if bpm != last:
        print("bpm", bpm, flush=True)
        last = bpm
    time.sleep(0.05)
