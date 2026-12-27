import subprocess, sys, time, shutil, tempfile, importlib.util
from pathlib import Path
spec = importlib.util.spec_from_file_location("active_fonts", "src/font_things/active_fonts.py")
m = importlib.util.module_from_spec(spec); sys.modules["active_fonts"] = m; spec.loader.exec_module(m)
def see(t):
    print(t, flush=True); subprocess.run(["powershell", "-NoProfile", "-File", "probe/seen.ps1"])
    sys.stdout.flush()
d = Path(tempfile.mkdtemp())
for n in ("IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf"): shutil.copy("tests/fixtures/fonts/" + n, d)
src = sorted(d.iterdir())
a = m.ActiveFonts(m.this_system())
print("installed:", len(a.system.installed()), sorted(a.system.installed())[:4])
see("before")
print("failed:", a.activate((p, "x", "y") for p in src)); see("active")
src[0].write_bytes(src[0].read_bytes() + b"\0\0\0\0"); print("source written, refreshed:", a.refresh(lambda p: None))
folder = a._folder; b = m.ActiveFonts(a.system); b.clean(); print("second run cleans mine:", not folder.exists())
see("after refresh")
a.close(); print("copies left:", folder.exists()); see("closed")
big = Path(tempfile.mkdtemp())
many = [Path(shutil.copy(src[i % 2], big / f"{i}{src[i % 2].suffix}")) for i in range(200)]
t = time.perf_counter(); a.activate((p, "x", "y") for p in many); t1 = time.perf_counter(); a.close(); t2 = time.perf_counter()
print(f"200 fonts: activate {t1 - t:.2f} s, close {t2 - t1:.2f} s")
