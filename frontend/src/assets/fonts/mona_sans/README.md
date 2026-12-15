# UI fonts

- `mona-sans-vf.woff2`: Mona Sans 2.027 by GitHub (OFL, `OFL-MonaSans.txt`), from
  `fonts/webfonts/variable/MonaSansVF[wdth,wght,opsz,ital].woff2` in
  [github/mona-sans](https://github.com/github/mona-sans). Its default `a` is double-storey
  (the 2.000 build on Google Fonts and Fontsource has a single-storey `a` and no stylistic
  sets). Cut to width 100 and upright (weight and optical size axes kept), Latin + Latin
  Extended, all layout features:

  ```python
  from fontTools import subset
  from fontTools.ttLib import TTFont
  from fontTools.varLib import instancer

  font = instancer.instantiateVariableFont(
      TTFont("MonaSansVF[wdth,wght,opsz,ital].woff2"), {"wdth": 100, "ital": 0}
  )
  options = subset.Options(layout_features=["*"], name_IDs=["*"], notdef_outline=True, flavor="woff2")
  subsetter = subset.Subsetter(options)
  subsetter.populate(
      unicodes=[
          *range(0x20, 0x250),
          *range(0x2000, 0x2070),
          0x20AC,
          0x2122,
          0x2190,
          0x2191,
          0x2192,
          0x2193,
          0x2212,
          0x2215,
      ]
  )
  subsetter.subset(font)
  font.flavor = "woff2"
  font.save("mona-sans-vf.woff2")
  ```

- `monaspace-neon-latin-{400,500}-normal.woff2`: Monaspace Neon by GitHub (OFL,
  `OFL-Monaspace.txt`), Latin subset from Fontsource (`@fontsource/monaspace-neon` 5.3.1).
