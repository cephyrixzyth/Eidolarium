"""Calls Windows components (COM) with ctypes alone, for computer sound and Spout."""
import ctypes
import functools
import uuid

FUNCTION = getattr(ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE)
POINTER = ctypes.c_void_p


class ComError(OSError):
    def __init__(self, code):
        self.code = code & 0xFFFFFFFF
        super().__init__("Windows answered 0x%08X" % self.code)


@functools.cache  # Callers pass on its address alone, so it has to stay alive.
def guid(text):
    return (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(text).bytes_le)


def check(code):
    if code < 0:
        raise ComError(code)
    return code


class Com:
    """One component. call(number, types, ...) uses the method at that place of its table."""

    def __init__(self, pointer):
        self.pointer = POINTER(getattr(pointer, "value", pointer))

    def run(self, number, result, types=(), *args):
        """A method that answers with something other than success or failure."""
        table = ctypes.cast(self.pointer, ctypes.POINTER(ctypes.POINTER(POINTER))).contents
        return FUNCTION(result, POINTER, *types)(table[number])(self.pointer, *args)

    def call(self, number, types=(), *args):
        return check(self.run(number, ctypes.c_long, types, *args))

    def get(self, number, types=(), *args):
        """A method whose last argument is where it puts another component."""
        out = POINTER()
        self.call(number, (*types, POINTER), *args, ctypes.addressof(out))
        return Com(out)

    def ask(self, interface):
        """The same component by another of its interfaces."""
        return self.get(0, (POINTER,), ctypes.addressof(guid(interface)))

    def release(self):
        if self.pointer:
            self.run(2, ctypes.c_ulong)
        self.pointer = POINTER()
