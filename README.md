# FontThings

FontThings is a desktop app for [ftCLI](https://github.com/ftCLI/FoundryTools-CLI). It puts the font tools of the command line in a single window: you open a fonts folder once, and every tool works on its fonts.

| Section | Tools |
| --- | --- |
| Overview | Fonts, Check |
| Edit | Names and style, Metrics, Outlines, Glyph set, Feature tags, TTF hinting, OTF hinting and Variable fonts (each on its own screen) |
| Export | Converter, Specimen |
| Files | Rename and organize, Recipes |

All the font logic lives in [`foundrytools-cli`](https://pypi.org/project/foundrytools-cli/), which FontThings uses as a library. A fix made there therefore applies to both the command line and the app.

How to use it is in the [user manual](docs/manual.md).

**Status:** early development. Every tool works but Recipes, which comes later. Nothing has been released yet.

Names and style has [Font Naming Assistant](https://github.com/ftCLI/FontNamingAssistant) inside FontThings: the same pages (Build names, and its Styles and Naming options together in Rules) and the same project files in `ftCLI_files`, on the fonts of the open folder.

## License

MIT. See [LICENSE](LICENSE).

## Development

The interface is a web page (React) in a pywebview window, like [Font Naming Assistant](https://github.com/ftCLI/FontNamingAssistant).

```sh
cd frontend && npm ci && npm run build && cd ..   # builds src/font_things/web
uv sync --group dev
uv run font-things [FOLDER]                       # the app window
uv run font-things --browser [FOLDER]             # or the page on http://127.0.0.1:8765
uv run otf-hinting [FONT|FOLDER...]              # OTF hinting alone (--browser: port 8766)
uv run variable-fonts [FONT|FOLDER...]            # Variable fonts alone (--browser: port 8767)
uv run pytest

# the tests of the interface, in a browser
uv sync --group ui && uv run playwright install chromium
uv run pytest ui_tests --no-cov
```

Each pull request's CI builds a wheel with the interface already built (artifact `font-things-wheel`): `pip install font_things-*.whl`, then `font-things`.

The Build workflow makes the app as a program, unsigned, for Windows x64, macOS arm64 and macOS x64 (artifacts `FontThings-<version>-<platform>.zip`). Locally:

```sh
uv sync --group build
uv run pyinstaller packaging/font_things.spec     # dist/FontThings (Windows) or dist/FontThings.app (macOS)
```

The icons are in `packaging/icon/` (`build_icons.py` makes `app.ico` and `app.icns` from the PNGs).

The layout of the code is in [docs/architecture.md](docs/architecture.md).
