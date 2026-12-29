"""Tells Eidolarium which scene Ableton Live has just started.

A control surface script for every edition of Live 11 and 12. Copy the folder
that holds this file to the Remote Scripts folder of Live's User Library, start
Live again and choose Eidolarium under Settings > Link, Tempo & MIDI > Control
Surface. No MIDI ports are needed.

It sends OSC to this computer. For another one, put its address and port in
address.txt beside this file, for example: 192.168.1.20 9000
"""
import os
import socket
import struct


def _text(value):
    data = value.encode("utf-8") + b"\0"
    return data + b"\0" * (-len(data) % 4)


def message(address, *values):
    kinds = "," + "".join("i" if isinstance(v, int) else "s" for v in values)
    return _text(address) + _text(kinds) + b"".join(struct.pack(">i", v) if isinstance(v, int) else _text(v) for v in values)


def read_address(path):
    """(host, port) from address.txt; this computer and port 9000 without it."""
    host, port = "127.0.0.1", 9000
    try:
        with open(path, encoding="utf-8") as file:
            parts = file.read().replace(":", " ").split()
        if parts:
            host = parts[0]
        if len(parts) > 1 and 0 < int(parts[1]) < 65536:
            port = int(parts[1])
    except (OSError, ValueError):
        pass
    return host, port


class Eidolarium:
    def __init__(self, live, send=None):
        self.live = live
        self.sock = None
        self.watched = []  # (scene, what listens to it)
        self.waiting = None  # The scene that blinks, until Live starts it.
        if send is None:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            self.sock.setblocking(False)
            self.to = read_address(os.path.join(os.path.dirname(os.path.abspath(__file__)), "address.txt"))
            send = self._send
        self.send = send
        self.song = live.song()
        self.song.add_scenes_listener(self.watch)
        self.watch()

    def _send(self, data):
        try:
            self.sock.sendto(data, self.to)
        except OSError:
            pass  # No network, or nobody there. Live must not notice.

    def watch(self):
        """Listens to every scene of the set, again after one is added, moved or deleted."""
        self.forget()
        for scene in self.song.scenes:
            def changed(scene=scene):
                self.changed(scene)
            scene.add_is_triggered_listener(changed)
            self.watched.append((scene, changed))

    def forget(self):
        for scene, changed in self.watched:
            try:
                if scene.is_triggered_has_listener(changed):
                    scene.remove_is_triggered_listener(changed)
            except Exception:  # A deleted scene has nothing left to ask.
                pass
        self.watched = []

    def changed(self, scene):
        # A scene blinks from the click until the bar or beat on which Live
        # starts it. One that stops blinking because another was clicked did
        # not start.
        if scene.is_triggered:
            self.waiting = scene
        elif self.waiting is not None and self.waiting == scene:
            self.waiting = None
            for index, other in enumerate(self.song.scenes):
                if other == scene:
                    self.send(message("/eidolarium/live/scene", index + 1, scene.name))
                    return

    # ── What Live asks of a control surface ──
    def disconnect(self):
        self.forget()
        if self.song.scenes_has_listener(self.watch):
            self.song.remove_scenes_listener(self.watch)
        if self.sock:
            self.sock.close()

    def update_display(self):
        pass

    def refresh_state(self):
        pass

    def build_midi_map(self, midi_map_handle):
        pass

    def receive_midi(self, midi_bytes):
        pass

    def connect_script_instances(self, instanciated_scripts):
        pass

    def can_lock_to_devices(self):
        return False

    def suggest_input_port(self):
        return ""

    def suggest_output_port(self):
        return ""

    def suggest_map_mode(self, cc_no, channel):
        return 0


def create_instance(c_instance):
    return Eidolarium(c_instance)
