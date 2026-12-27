import ctypes, io, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path
from fontTools.ttLib import TTFont, TTCollection
g = ctypes.WinDLL("gdi32")
S = [Path("tests/fixtures/fonts") / n for n in ("IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf")]
def timed(name, f):
    t = time.perf_counter(); r = f(); print(f"{name}: {time.perf_counter() - t:.2f} s -> {r}", flush=True)
add = lambda f: g.AddFontResourceW(str(f)); rem = lambda f: g.RemoveFontResourceW(str(f))
N = 60
# Fonts that differ in their names, as a real folder.
root = Path(tempfile.mkdtemp()); fs = []
for i in range(N):
    f = TTFont(S[i % 2])
    for r in f["name"].names:
        if r.nameID in (1, 3, 4, 6, 16): r.string = f"Probe{i:03d}" + ("" if r.nameID in (1, 16) else f"-{r.nameID}")
    p = root / f"{i}{S[i % 2].suffix}"; f.save(p); fs.append(p)
def seen(t):
    r = subprocess.run(["powershell", "-NoProfile", "-Command", """Add-Type -AssemblyName System.Drawing, PresentationCore
$g = (New-Object System.Drawing.Text.InstalledFontCollection).Families.Name | ? { $_ -like 'Probe0*' }
$w = [System.Windows.Media.Fonts]::SystemFontFamilies.Source | ? { $_ -like 'Probe0*' }
"GDI+ $(@($g).Count) WPF $(@($w).Count)" """], capture_output=True, text=True); print(t, r.stdout.strip(), r.stderr[:300], flush=True)

def build(paths, to):
    c = TTCollection(); c.fonts = [TTFont(p, lazy=True) for p in paths]; c.save(to, shareTables=False); return to.stat().st_size
def trial(title, files):
    print("---", title); timed("add", lambda: [add(f) for f in files][:4]); seen("active"); timed("remove", lambda: [rem(f) for f in files][:4]); seen("off")
cs = [root / f"k{k}.ttc" for k in (0, 1)]
for k in (0, 1): build(fs[k::2], cs[k])
trial("two collections of 30", cs)
one = []
for i, f in enumerate(fs): one.append(root / f"one{i}.ttc"); build([f], one[-1])
trial("60 collections of one", one)
ren = [Path(shutil.copy(f, root / f"ren{i}.ttc")) for i, f in enumerate(fs)]
trial("60 files only named ttc", ren)
bad = root / "bad.ttc"; data = bytearray(fs[4].read_bytes()); (root / "b.ttf").write_bytes(bytes(data[:4]) + b"\xff" * 8 + bytes(data[12:]))
b2 = TTFont(fs[4]); del b2["cmap"]; b2.save(root / "nocmap.ttf")
build([fs[0], root / "nocmap.ttf", fs[2]], bad); print("without cmap: alone", add(root / "nocmap.ttf"), "with others", add(bad)); rem(bad)
v = root / "var.ttc"; build(["tests/fixtures/fonts/TestVF.ttf", fs[0]], v); print("variable and static", add(v)); rem(v)
v = root / "var2.ttc"; build(["tests/fixtures/fonts/SourceSans3VF-Upright.otf", fs[1]], v); print("CFF2 and CFF", add(v)); rem(v)
