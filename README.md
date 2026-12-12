# FontThings

FontThings is a desktop app for [ftCLI](https://github.com/ftCLI/FoundryTools-CLI). It puts several font tools in a single window:

- **Converter:** converts fonts between TrueType, PostScript, web and variable formats. It replaces [Fontvertx](https://github.com/ftCLI/Fontvertx).
- **Toolbox:** forms generated from the ftCLI operations catalog, plus sequences of operations.
- **Assistant:** a table of font names that you edit, with a preview before saving.

All the font logic lives in [`foundrytools-cli`](https://pypi.org/project/foundrytools-cli/), which FontThings uses as a library. A fix made there therefore applies to both the command line and the app.

**Status:** early development. Nothing has been released yet.

## License

MIT. See [LICENSE](LICENSE).

## Development

```sh
uv sync --group dev
uv run font-things            # or: uv run font-things --tool <id>
uv run pytest
```

The package layout and its rules are in [docs/architecture.md](docs/architecture.md). The tools that aren't finished yet appear only with `FONT_THINGS_SHOW_HIDDEN=1`.
