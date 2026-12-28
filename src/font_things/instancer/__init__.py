"""
The names of the instances of variable fonts (experimental).

FontThings names the instances on its own, from what the font says (STAT, fvar, OS/2) and from
two files of its own in ``ftCLI_files``: ``axis_names.json`` (the names of the values of the axes
of a family) and ``instances.json`` (the instances to export and the changes to fvar that wait).
It reads neither the styles mapping nor the options of Naming: the font comes first.

* :mod:`.names` reads a variable font and composes the names of an instance.
* :mod:`.files` reads and writes the two files.
"""
