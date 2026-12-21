# FontThings

FontThings is a desktop app for [ftCLI](https://github.com/ftCLI/FoundryTools-CLI). It puts the font tools of the command line in a single window: you open a fonts folder once, and every tool works on its fonts.

| Section | Tools |
| --- | --- |
| Overview | Fonts, Specimen |
| Convert | Converter |
| Check and fix | Fix, Vertical metrics |
| Edit | Naming, Outlines and glyphs, Hinting |
| Files | Rename and organize |
| Automate | Recipes |

All the font logic lives in [`foundrytools-cli`](https://pypi.org/project/foundrytools-cli/), which FontThings uses as a library. A fix made there therefore applies to both the command line and the app.

**Status:** early development. The window, the open folder, the log and the Fonts (with the values of the font tables, editable), Converter (TTF and OTF), Fix and Naming tools work; the other tools come one at a time. Nothing has been released yet.

The Naming tool is [Font Naming Assistant](https://github.com/ftCLI/FontNamingAssistant) inside FontThings: the same pages (Fonts, Styles, Naming options) and the same project files in `ftCLI_files`, on the fonts of the open folder.

## License

MIT. See [LICENSE](LICENSE).

## Development

The interface is a web page (React) in a pywebview window, like [Font Naming Assistant](https://github.com/ftCLI/FontNamingAssistant).

```sh
cd frontend && npm ci && npm run build && cd ..   # builds src/font_things/web
uv sync --group dev
uv run font-things [FOLDER]                       # the app window
uv run font-things --browser [FOLDER]             # or the page on http://127.0.0.1:8765
uv run pytest
```

Each pull request's CI builds a wheel with the interface already built (artifact `font-things-wheel`): `pip install font_things-*.whl`, then `font-things`.

The Build workflow makes the app as a program, unsigned, for Windows x64, macOS arm64 and macOS x64 (artifacts `FontThings-<version>-<platform>.zip`). Locally:

```sh
uv sync --group build
uv run pyinstaller packaging/font_things.spec     # dist/FontThings (Windows) or dist/FontThings.app (macOS)
```

The icons are in `packaging/icon/` (`build_icons.py` makes `app.ico` and `app.icns` from the PNGs).

The layout of the code is in [docs/architecture.md](docs/architecture.md).
