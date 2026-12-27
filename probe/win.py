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
print("--- one file each")
timed("add", lambda: sum(map(add, fs))); seen("active"); timed("remove", lambda: sum(map(rem, fs))); seen("off")
def build(paths, to):
    c = TTCollection(); c.fonts = [TTFont(p, lazy=True) for p in paths]; c.save(to, shareTables=False); return to.stat().st_size
print("--- one collection")
c = root / "all.ttc"
timed("build", lambda: build(fs, c)); timed("add", lambda: add(c)); seen("active"); timed("remove", lambda: rem(c)); seen("off")
for kind in (0, 1):
    c = root / f"k{kind}.ttc"; build(fs[kind::2], c); print(["ttf", "otf"][kind], end=" "); timed("add", lambda: add(c)); rem(c)
print("--- user fonts folder")
u = Path(os.environ["LOCALAPPDATA"]) / "Microsoft/Windows/Fonts"; u.mkdir(parents=True, exist_ok=True)
us = [Path(shutil.copy(p, u / ("pr" + p.name))) for p in fs[:20]]
timed("add 20", lambda: sum(map(add, us))); timed("remove 20", lambda: sum(map(rem, us)))
