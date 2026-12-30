"""Spout for Windows without any module: shares pictures with programs such as Resolume,
TouchDesigner, MadMapper or OBS on the same computer, and takes theirs.

A sender keeps its picture in a Direct3D 11 texture that other programs may open. Shared
memory tells them about it: a list of all senders, which of them is the active one, and
for each its texture, size and format. Everything is called with ctypes."""
import ctypes
import struct
import sys

from win_com import Com, check, guid

LIST, ACTIVE = "SpoutSenderNames", "ActiveSenderName"
NAME_SIZE, INFO_SIZE, MOST_SENDERS = 256, 280, 64
RGBA8, RGBA8_SRGB, BGRA8, BGRX8, BGRA8_SRGB = 28, 29, 87, 88, 91
I_TEXTURE, I_RESOURCE = "6f15aaf2-d208-4e89-9ab4-489535d34f9c", "035f3ab4-482e-4e50-b41f-8a7f8bd8960b"
P, U32, SIZE = ctypes.c_void_p, ctypes.c_uint32, ctypes.c_size_t
WAIT_MS = 67  # about four pictures; Spout itself waits this long
# Draws a texture of any format into one that is read as RGBA.
SHADER = b"""Texture2D picture : register(t0);
float4 corner(uint i : SV_VertexID) : SV_Position { return float4(i == 2 ? 3 : -1, i == 1 ? 3 : -1, 0, 1); }
float4 color(float4 at : SV_Position) : SV_Target { return saturate(picture.Load(int3(at.xy, 0))); }
"""


def names_in(raw):
    """The senders in the shared list, which ends at the first empty place."""
    out = []
    for at in range(0, len(raw) - NAME_SIZE + 1, NAME_SIZE):
        name = raw[at:at + NAME_SIZE].split(b"\0")[0].decode("mbcs" if sys.platform == "win32" else "latin-1", "replace")
        if not name:
            break
        out.append(name)
    return out


def names_out(names, places):
    data = b"".join(name_bytes(n).ljust(NAME_SIZE, b"\0") for n in sorted(names)[:places])
    return data.ljust(places * NAME_SIZE, b"\0")


def name_bytes(name):
    return name.encode("mbcs" if sys.platform == "win32" else "latin-1", "replace")[:NAME_SIZE - 1]


def read_info(raw):
    """(handle, width, height, format) of a sender."""
    return struct.unpack_from("<iIII", raw)


def write_info(handle, width, height, form):
    about = name_bytes(sys.executable).ljust(256, b"\0")
    return struct.pack("<iIIII", ctypes.c_int32(handle).value, width, height, form, 0) + about + struct.pack("<I", 0)


class Kernel:
    """The few Windows calls for named memory and locks."""

    def __init__(self):
        if sys.platform != "win32":
            raise OSError("Spout works on Windows only.")
        self.dll = dll = ctypes.WinDLL("kernel32", use_last_error=True)
        for name, result, types in (
                ("CreateFileMappingA", P, (P, P, U32, U32, U32, ctypes.c_char_p)), ("OpenFileMappingA", P, (U32, ctypes.c_int, ctypes.c_char_p)),
                ("MapViewOfFile", P, (P, U32, U32, U32, SIZE)), ("UnmapViewOfFile", ctypes.c_int, (P,)), ("VirtualQuery", SIZE, (P, P, SIZE)),
                ("CreateMutexA", P, (P, ctypes.c_int, ctypes.c_char_p)), ("ReleaseMutex", ctypes.c_int, (P,)),
                ("CreateSemaphoreA", P, (P, ctypes.c_long, ctypes.c_long, ctypes.c_char_p)), ("OpenSemaphoreA", P, (U32, ctypes.c_int, ctypes.c_char_p)),
                ("ReleaseSemaphore", ctypes.c_int, (P, ctypes.c_long, P)), ("WaitForSingleObject", U32, (P, U32)), ("CloseHandle", ctypes.c_int, (P,))):
            call = getattr(dll, name)
            call.restype, call.argtypes = result, types


class Lock:
    """A named lock that all programs share."""

    def __init__(self, kernel, name):
        self.dll = kernel.dll
        self.handle = self.dll.CreateMutexA(None, 0, name)

    def take(self):
        # 0 is ours; 0x80 is ours because its last owner crashed.
        return not self.handle or self.dll.WaitForSingleObject(self.handle, WAIT_MS) in (0, 0x80)

    def give(self):
        if self.handle:
            self.dll.ReleaseMutex(self.handle)

    def release(self):
        if self.handle:
            self.dll.CloseHandle(self.handle)
        self.handle = None


class Memory:
    """Named memory that all programs share. Without `size` it has to be there already."""

    def __init__(self, kernel, name, size=0):
        self.dll, self.view, self.lock = kernel.dll, None, None
        name = name if isinstance(name, bytes) else name_bytes(name)
        self.handle = self.dll.CreateFileMappingA(P(-1), None, 4, 0, size, name) if size else self.dll.OpenFileMappingA(6, 0, name)
        if not self.handle:
            raise FileNotFoundError("Windows has no such Spout memory.")
        self.view = self.dll.MapViewOfFile(self.handle, 6, 0, 0, 0)
        if not self.view:
            self.close()
            raise OSError("Windows did not open the Spout memory.")
        # Another program may have made it, in another size: base, base, rights, size ...
        about = (ctypes.c_uint64 * 6)() if ctypes.sizeof(P) == 8 else (U32 * 7)()
        self.dll.VirtualQuery(self.view, about, ctypes.sizeof(about))
        self.size = int(about[3])
        self.lock = Lock(kernel, name + b"_mutex")

    def change(self, act):
        """act(old bytes) gives the new ones, or None for no change."""
        if not self.lock.take():
            raise OSError("Another program holds the Spout memory.")
        try:
            old = ctypes.string_at(self.view, self.size)
            new = act(old)
            if new is not None:
                ctypes.memmove(self.view, new, min(len(new), self.size))
            return old
        finally:
            self.lock.give()

    def read(self):
        return self.change(lambda old: None)

    def close(self):
        if self.lock:
            self.lock.release()
        if self.view:
            self.dll.UnmapViewOfFile(self.view)
        if self.handle:
            self.dll.CloseHandle(self.handle)
        self.lock = self.view = self.handle = None

    release = close


def peek(kernel, name):
    """The bytes of named memory, or None when there is none."""
    try:
        memory = Memory(kernel, name)
    except FileNotFoundError:
        return None
    try:
        return memory.read()
    finally:
        memory.close()


def sender_names(kernel):
    """The senders that are running."""
    return [n for n in names_in(peek(kernel, LIST) or b"") if peek(kernel, n)]


class Graphics:
    """A Direct3D 11 device. Use it on one thread."""

    def __init__(self):
        self.parts = []
        make = ctypes.WinDLL("d3d11").D3D11CreateDevice
        make.restype, make.argtypes = ctypes.c_long, (P, U32, P, U32, P, U32, U32, P, P, P)
        device, context = P(), P()
        check(make(None, 1, None, 0x20, None, 0, 7, ctypes.addressof(device), None, ctypes.addressof(context)))
        self.device, self.context = self.keep(Com(device)), self.keep(Com(context))
        self.shaders = None

    def keep(self, part):
        self.parts.append(part)
        return part

    def texture(self, width, height, form, usage=0, bind=0, access=0, misc=0):
        about = (U32 * 11)(width, height, 1, 1, form, 1, 0, usage, bind, access, misc)
        return self.device.get(5, (P, P), ctypes.addressof(about), None)

    def compile(self, entry, target):
        make = ctypes.WinDLL("d3dcompiler_47").D3DCompile
        make.restype, make.argtypes = ctypes.c_long, (ctypes.c_char_p, SIZE, P, P, P, ctypes.c_char_p, ctypes.c_char_p, U32, U32, P, P)
        out = P()
        check(make(SHADER, len(SHADER), None, None, None, entry, target, 0, 0, ctypes.addressof(out), None))
        return self.keep(Com(out))

    def draw(self, view, target, width, height):
        """Draws a picture of any format over the whole target."""
        if not self.shaders:
            made = []
            for entry, kind, number in ((b"corner", b"vs_4_0", 12), (b"color", b"ps_4_0", 15)):
                code = self.compile(entry, kind)
                made.append(self.keep(self.device.get(number, (P, SIZE, P), code.run(3, P), code.run(4, SIZE), None)))
            self.shaders = made
        run = lambda number, types, *args: self.context.run(number, None, types, *args)
        port = (ctypes.c_float * 6)(0, 0, width, height, 0, 1)
        run(33, (U32, P, P), 1, ctypes.addressof(target.pointer), None)
        run(44, (U32, P), 1, ctypes.addressof(port))
        run(24, (U32,), 4)
        run(11, (P, P, U32), self.shaders[0].pointer, None, 0)
        run(9, (P, P, U32), self.shaders[1].pointer, None, 0)
        run(8, (U32, U32, P), 0, 1, ctypes.addressof(view.pointer))
        run(13, (U32, U32), 3, 0)
        nothing = P()
        run(8, (U32, U32, P), 0, 1, ctypes.addressof(nothing))
        run(33, (U32, P, P), 0, None, None)

    def close(self):
        while self.parts:
            self.parts.pop().release()


class Sender:
    """One picture shared under a name. Use it on one thread."""

    form = RGBA8

    def __init__(self, name):
        self.kernel, self.parts = Kernel(), []
        self.memory = self.graphics = self.surface = self.count = self.access = None
        self.size = (0, 0)
        try:
            self.graphics = Graphics()
            self.list = self.keep(Memory(self.kernel, LIST, MOST_SENDERS * NAME_SIZE))
            self.active = self.keep(Memory(self.kernel, ACTIVE, NAME_SIZE))
            running, self.name, n = sender_names(self.kernel), name, 0
            while self.name in running:
                n += 1
                self.name = "%s_%d" % (name, n)
            raw = name_bytes(self.name)
            self.access = self.keep(Lock(self.kernel, raw + b"_SpoutAccessMutex"))
            self.count = self.kernel.dll.CreateSemaphoreA(None, 1, 0x7FFFFFFF, raw + b"_Count_Semaphore")
        except BaseException:
            self.close()
            raise

    def keep(self, part):
        self.parts.append(part)
        return part

    def send(self, frame, width, height):
        """`frame` is RGBA, from the top row on."""
        frame = frame if isinstance(frame, bytes) else bytes(frame)
        if len(frame) < width * height * 4:
            raise ValueError("The picture is cut short.")
        if self.size != (width, height):
            self._resize(width, height)
        if not self.access.take():
            return  # A receiver is still reading the last picture.
        try:
            context = self.graphics.context
            context.run(48, None, (P, U32, P, ctypes.c_char_p, U32, U32), self.surface.pointer, 0, None, frame, width * 4, 0)
            context.run(111, None)
        finally:
            self.access.give()
        if self.count:
            self.kernel.dll.ReleaseSemaphore(self.count, 1, None)

    def _resize(self, width, height):
        if self.surface:
            self.surface.release()
            self.surface, self.size = None, (0, 0)
        # To be drawn from and into, and open to other programs.
        self.surface = self.graphics.texture(width, height, self.form, bind=0x8 | 0x20, misc=0x2)
        resource, handle = self.surface.ask(I_RESOURCE), P()
        try:
            resource.call(8, (P,), ctypes.addressof(handle))
        finally:
            resource.release()
        info = write_info(handle.value or 0, width, height, self.form)
        fresh = not self.memory
        if fresh:
            self.memory = self.keep(Memory(self.kernel, self.name, INFO_SIZE))
        self.memory.change(lambda old: info)
        if fresh:
            self.list.change(lambda old: names_out({*names_in(old), self.name}, min(len(old) // NAME_SIZE, MOST_SENDERS)))
            self.active.change(lambda old: name_bytes(self.name).ljust(NAME_SIZE, b"\0"))
        self.size = (width, height)

    def close(self):
        if self.memory:
            try:
                left = []

                def without(old):
                    left.extend(n for n in names_in(old) if n != self.name)
                    return names_out(left, min(len(old) // NAME_SIZE, MOST_SENDERS))
                self.list.change(without)
                self.active.change(lambda old: name_bytes(left[0] if left else "").ljust(NAME_SIZE, b"\0") if names_in(old) in ([], [self.name]) else None)
            except OSError:
                pass
        self.memory = None
        if self.surface:
            self.surface.release()
        self.surface = None
        while self.parts:
            self.parts.pop().release()
        if self.count:
            self.kernel.dll.CloseHandle(self.count)
        self.count = None
        if self.graphics:
            self.graphics.close()
        self.graphics = None


class Receiver:
    """Takes the pictures of one sender. Use it on one thread."""

    def __init__(self, name):
        self.kernel, self.name = Kernel(), name
        self.info, self.seen, self.counts, self.parts, self.view = None, None, False, [], None
        self.count = self.access = None
        self.graphics = Graphics()

    def _new(self):
        """True for a new picture, False for the last one, None when the sender does not count."""
        if not self.count:
            self.count = self.kernel.dll.OpenSemaphoreA(0x100002, 0, name_bytes(self.name) + b"_Count_Semaphore")
        if not self.count:
            return None
        # Taking one and giving it back tells how many there are.
        if self.kernel.dll.WaitForSingleObject(self.count, 0):
            return None
        before = ctypes.c_long()
        self.kernel.dll.ReleaseSemaphore(self.count, 1, ctypes.addressof(before))
        changed = self.seen is not None and before.value != self.seen
        self.seen, self.counts = before.value, self.counts or changed
        return changed if self.counts else None

    def _open(self, info):
        self._drop()
        handle, width, height, form = info
        if not handle:
            raise OSError("this sender shares by memory only, which Eidolarium cannot read")
        if not 0 < width <= 16384 or not 0 < height <= 16384:
            raise OSError("its picture has no size")
        keep = lambda part: self.parts.append(part) or part
        self.picture = keep(self.graphics.device.get(28, (P, P), P(handle), ctypes.addressof(guid(I_TEXTURE))))
        about = (U32 * 11)()
        self.picture.run(10, None, (P,), ctypes.addressof(about))
        width, height, form = about[0], about[1], about[4]  # Senders do not always tell the truth.
        plain = form in (RGBA8, RGBA8_SRGB)
        if not plain:
            form = RGBA8_SRGB if form == BGRA8_SRGB else RGBA8
            self.target = keep(self.graphics.texture(width, height, form, bind=0x20))
            self.view = keep(self.graphics.device.get(7, (P, P), self.picture.pointer, None))
            self.drawn = keep(self.graphics.device.get(9, (P, P), self.target.pointer, None))
        self.staging = keep(self.graphics.texture(width, height, form, usage=3, access=0x20000))
        self.access = keep(Lock(self.kernel, name_bytes(self.name) + b"_SpoutAccessMutex"))
        self.size, self.info = (width, height), info

    def receive(self):
        """(width, height, RGBA, counted) of a new picture, or None. Raises OSError when the sender is gone."""
        raw = peek(self.kernel, self.name)
        if not raw:
            raise OSError("the sender is gone")
        info = read_info(raw)
        if info != self.info:
            self._open(info)
        new = self._new()
        if new is False:
            return None
        context, (width, height) = self.graphics.context, self.size
        if not self.access.take():
            return None
        try:
            if self.view:
                self.graphics.draw(self.view, self.drawn, width, height)
            context.run(47, None, (P, P), self.staging.pointer, (self.target if self.view else self.picture).pointer)
            context.run(111, None)
        finally:
            self.access.give()
        mapped = (P * 2)()  # The address, then two numbers: bytes of a row and of the picture.
        context.call(14, (P, U32, U32, U32, P), self.staging.pointer, 0, 1, 0, ctypes.addressof(mapped))
        try:
            pitch = U32.from_buffer(mapped, ctypes.sizeof(P)).value
            if pitch == width * 4:
                frame = ctypes.string_at(mapped[0], pitch * height)
            else:
                frame = b"".join(ctypes.string_at(mapped[0] + y * pitch, width * 4) for y in range(height))
        finally:
            context.run(15, None, (P, U32), self.staging.pointer, 0)
        return width, height, frame, new is True

    def _drop(self):
        while self.parts:
            self.parts.pop().release()
        self.info, self.view = None, None

    def close(self):
        self._drop()
        if self.count:
            self.kernel.dll.CloseHandle(self.count)
        self.count = None
        if self.graphics:
            self.graphics.close()
        self.graphics = None
