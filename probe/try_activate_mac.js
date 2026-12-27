// Make the fonts of a folder available to the other Mac apps, without installing them.
//
//     osascript -l JavaScript try_activate_mac.js /path/of/the/fonts
//
// They stay active until Enter is pressed here. Copies are activated: the files of the folder
// are only read. Nothing needs to be installed to run this.

ObjC.import("Foundation")
ObjC.import("CoreText")
ObjC.bindFunction("CTFontManagerRegisterFontsForURL", ["bool", ["id", "unsigned int", "void *"]])
ObjC.bindFunction("CTFontManagerUnregisterFontsForURL", ["bool", ["id", "unsigned int", "void *"]])

const SESSION = 3 // kCTFontManagerScopeSession: until the user logs out.

function say(text) {
  $.NSFileHandle.fileHandleWithStandardOutput.writeData($(text + "\n").dataUsingEncoding($.NSUTF8StringEncoding))
}

function run(argv) {
  const files = $.NSFileManager.defaultManager
  if (argv.length !== 1) return "Give one folder of fonts."
  const folder = ObjC.unwrap($(argv[0]).stringByExpandingTildeInPath)
  const names = ObjC.deepUnwrap(files.contentsOfDirectoryAtPathError(folder, null))
  if (!names) return "Not a folder: " + folder
  const copies = ObjC.unwrap($.NSTemporaryDirectory()) + "fontthings-active-" + ObjC.unwrap($.NSUUID.UUID.UUIDString)
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(copies, true, $(), null)
  const active = []
  for (const name of names.sort()) {
    if (name.startsWith(".") || !/\.(ttf|otf|ttc|otc)$/i.test(name)) continue
    const copy = copies + "/" + name
    files.copyItemAtPathToPathError(folder + "/" + name, copy, null)
    const url = $.NSURL.fileURLWithPath(copy)
    const added = $.CTFontManagerRegisterFontsForURL(url, SESSION, null)
    say((added ? "active   " : "REFUSED  ") + name)
    if (added) active.push([name, url])
  }
  say("\n" + active.length + " fonts active. Try them in the other apps, then press Enter here.")
  $.NSFileHandle.fileHandleWithStandardInput.availableData
  for (const [name, url] of active) {
    if (!$.CTFontManagerUnregisterFontsForURL(url, SESSION, null)) say("Not deactivated: " + name + " (it goes away when you log out)")
  }
  files.removeItemAtPathError(copies, null)
  return "Done."
}
