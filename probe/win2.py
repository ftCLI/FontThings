exec(open("probe/win.py").read().split("def build(")[0])
import importlib.util
spec = importlib.util.spec_from_file_location("active_fonts", "src/font_things/active_fonts.py")
m = importlib.util.module_from_spec(spec); sys.modules["active_fonts"] = m; spec.loader.exec_module(m)
a = m.ActiveFonts(m.this_system()); files = [(p, "x", "y") for p in fs]
print("--- the app,", len(fs), "fonts")
timed("activate", lambda: a.activate(files)); seen("active")
timed("deactivate 3", lambda: a.deactivate([f[0] for f in files[:3]])); seen("57 left")
fs[10].write_bytes(fs[10].read_bytes() + b"\0" * 4); timed("refresh 1", lambda: len(a.refresh(lambda p: None))); seen("57 left")
os.remove(fs[11]); timed("deleted", lambda: len(a.refresh(lambda p: None))); seen("56 left")
timed("close", a.close); seen("off"); print("folder left", a._copies.exists() and list(a._copies.iterdir()))
v = [Path("tests/fixtures/fonts") / n for n in ("SourceSans3VF-Upright.otf", "TestVF.ttf", "SourceSans3-Regular.otf", "SourceSans3-It.otf", "IBMPlexSans-Bold.ttf")]
a = m.ActiveFonts(m.this_system()); print("variable:", a.activate((p, "", "") for p in v), len(a.fonts)); a.close()
