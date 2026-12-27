import ctypes, shutil, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
g = ctypes.WinDLL("gdi32")
S = [Path("tests/fixtures/fonts") / n for n in ("IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf")]
def timed(name, f):
    t = time.perf_counter(); f(); print(f"{name}: {time.perf_counter() - t:.2f} s", flush=True)
def go(n, workers, rep=0):
    d = Path(tempfile.mkdtemp()); fs = [d / f"{i}{S[i % 2].suffix}" for i in range(n)]
    print(f"--- {n} fonts, {workers} threads")
    timed("copy", lambda: [shutil.copyfile(S[i % 2], f) for i, f in enumerate(fs)])
    add = lambda f: g.AddFontResourceW(str(f)); rem = lambda f: g.RemoveFontResourceW(str(f))
    with ThreadPoolExecutor(workers) as p:
        timed("add", lambda: print(sum(map(bool, p.map(add, fs)))))
        timed("remove", lambda: print(sum(map(bool, p.map(rem, fs)))))
    timed("delete", lambda: shutil.rmtree(d, ignore_errors=True)); print("left", d.exists())
go(20, 1); go(100, 1); go(100, 8)
