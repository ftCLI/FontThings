ObjC.import("AppKit")
function run(argv) {
  const all = ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies)
  return argv.map((f) => f + ": " + (all.includes(f) ? "SEEN" : "not seen")).join("  ")
}
