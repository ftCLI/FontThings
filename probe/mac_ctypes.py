"""The same from Python, as the app would do it."""
import ctypes, sys
from ctypes import c_bool, c_long, c_uint32, c_void_p, c_char_p
cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
ct = ctypes.CDLL("/System/Library/Frameworks/CoreText.framework/CoreText")
mk = cf.CFURLCreateFromFileSystemRepresentation
mk.argtypes, mk.restype = [c_void_p, c_char_p, c_long, c_bool], c_void_p
f = getattr(ct, {"on": "CTFontManagerRegisterFontsForURL", "off": "CTFontManagerUnregisterFontsForURL"}[sys.argv[1]])
f.argtypes, f.restype = [c_void_p, c_uint32, c_void_p], c_bool
p = sys.argv[2].encode()
print(sys.argv[1], f(mk(None, p, len(p), False), 3, None))
