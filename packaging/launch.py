"""Entry point of the PyInstaller bundle."""

import multiprocessing
import sys

from font_things.__main__ import main

# The processes of the long work (font_things.apart) start the bundle again: they stop here.
multiprocessing.freeze_support()
sys.exit(main())
