# FontThings: user manual

FontThings puts the font tools of [ftCLI](https://github.com/ftCLI/FoundryTools-CLI) in one window. You open a folder of fonts once, and every tool works on its fonts: look at them, check them, change their names and their metrics, work on their outlines, convert them, make a specimen, rename the files.

## Contents

- [1. Key ideas](#1-key-ideas)
- [2. Installing and starting the app](#2-installing-and-starting-the-app)
- [3. The window](#3-the-window)
- [4. Opening a folder](#4-opening-a-folder)
- [5. The table of the fonts](#5-the-table-of-the-fonts)
- [6. Fonts](#6-fonts)
- [7. Check](#7-check)
- [8. Names and style](#8-names-and-style)
- [9. Variable fonts](#9-variable-fonts)
- [10. Metrics](#10-metrics)
- [11. Writing the changes](#11-writing-the-changes)
- [12. Outlines](#12-outlines)
- [13. Glyph set](#13-glyph-set)
- [14. Feature tags](#14-feature-tags)
- [15. TTF hinting](#15-ttf-hinting)
- [16. OTF hinting](#16-otf-hinting)
- [17. Converter](#17-converter)
- [18. Specimen](#18-specimen)
- [19. Rename and organize](#19-rename-and-organize)
- [20. Undo and Redo](#20-undo-and-redo)
- [21. Keyboard shortcuts](#21-keyboard-shortcuts)
- [22. Troubleshooting](#22-troubleshooting)

## 1. Key ideas

**One folder, every tool.** The fonts of the open folder are the same in every tool, with the same filter and the same selection: the fonts you select in Check are still selected in Outlines.

**The tools go by topic.** What you want to change says where to go:

| Section | Tool | What it is for |
| --- | --- | --- |
| Overview | **Fonts** | Look at the values, the glyphs and the features. It changes nothing. |
| | **Check** | Find what is wrong in the fonts, and fix it. |
| Edit | **Names and style** | Names, weight, width, italic, credits and license. |
| | **Metrics** | Line height, heights of the letters, underline. |
| | **Outlines** | Contours, units per em and subroutines. |
| | **Glyph set** | Which glyphs there are, their names and their characters. |
| | **Feature tags** | Small caps and stylistic sets for every app. |
| | **TTF hinting** | Sharper letters at small sizes, in TrueType fonts. |
| | **OTF hinting** | The hints of PostScript fonts, with their zones and their stem widths, on a screen of its own. |
| | **Variable fonts** | The instances of variable fonts, the names of their axes, static fonts made from them, on a screen of its own. |
| Export | **Converter** | OTF, TTF, web fonts. |
| | **Specimen** | A web page and a PDF of a family. |
| Files | **Rename and organize** | File names, folders and dates. |

**Recipes** is marked *Soon*: it is not there yet.

**Two ways of changing a font.** Each page follows one of them:

- **Where you type values, they wait.** In Names and style and in Metrics nothing is written until you click **Write…**. One Write saves the changes of all these pages.
- **Where you run commands, they apply at once.** Check, Outlines, Glyph set, Feature tags, TTF hinting, Converter and Rename and organize show what they will do first, then do it on the files when you click their green button.

**Everything can be taken back.** Undo works for a value just typed and for a write over the fonts (section 20). It works while the folder is open: for fonts you have no other copy of, keep a backup, or save copies in a folder.

## 2. Installing and starting the app

Nothing has been released yet. Until then, the app comes from the [workflow runs](https://github.com/ftCLI/FontThings/actions) of the project on GitHub, as artifacts at the bottom of the page of a run. You need to be signed in to GitHub to download them.

### The app (Windows and macOS)

The runs of the **Build** workflow have a zip for each system: Windows (x64), macOS on Apple silicon (arm64) and on Intel (x64). Unzip it anywhere and start FontThings from there. On Windows the window uses WebView2, which is part of Windows 10 and 11.

The builds are not signed, so the system warns the first time:

- **Windows:** SmartScreen says *Windows protected your PC*. Click **More info**, then **Run anyway**.
- **macOS:** the system says that the app can't be opened because its developer can't be verified. Right-click the app in the Finder and choose **Open**. On recent versions, allow it in **System Settings → Privacy & Security** (**Open Anyway**) instead.

### The Python package

With **Python 3.12 or later**, install the wheel (artifact `font-things-wheel`):

```sh
pip install font_things-*.whl
font-things
```

From the command line you can open a folder directly:

```text
font-things [FOLDER] [-r]
```

| Option | What it does |
| --- | --- |
| `FOLDER` | Opens this folder at start. |
| `-r`, `--recursive` | Includes the fonts in the subfolders. |
| `--version` | Prints the version. |

`otf-hinting [FONT or FOLDER…]` starts OTF hinting alone (section 16), `variable-fonts [FONT or FOLDER…]` Variable fonts (section 9).

On Linux, pywebview needs GTK or Qt to show the window: see the [pywebview installation notes](https://pywebview.flowrl.com/guide/installation.html).

## 3. The window

<img src="images/window.png" alt="The window, with the page Values of Fonts." width="800">

*The window, with the page Values of Fonts.*

- **The sidebar**, on the left, has the tools. OTF hinting and Variable fonts take the whole window, and **← FontThings**, at the top left, takes you back: what you changed there stays, and a blue dot next to the tool says that it waits for Write. A number next to Check says how many problems were found. **Log** shows what the app has done, and **Collapse panel** leaves only the icons.
- **The header** has the pages of the tool (those that don't fit are in **More**), the theme (that of the system, light or dark), **Help**, the name of the open folder, **Close folder** and **Open folder…**.
- **The toolbar** has the filters, Undo and Redo, and the button that shows or hides the side panel.
- **The table** has the fonts.
- **The side panel**, on the right, is about the font clicked in the table, or has the commands of the tool. Drag its edge to make it wider; a double click on the edge gives it back its first width.
- **The footer** says what the command of the tool would do and has its button, the green one.

After a command, a bar over the footer says how it went (*8 of 14 fonts changed*). It has **Undo** when something changed, and stays until you close it or run another command.

**Long work.** A check, a conversion or new hints go on while you do something else: you can look at another page or open another tool, and come back. They work on up to three fonts at once, so **Pause** and **Stop** wait for the fonts being worked on.

**Tooltips.** Most controls and values have one: rest the pointer on them, or go there with the Tab key. On a value it says the field of the font, such as `OS/2.usWeightClass`. **F1** shows a long tooltip in full.

**Help** has the list of the keys, this manual, the documentation of ftcli and the page of the project.

## 4. Opening a folder

<img src="images/start.png" alt="The start screen." width="800">

*The start screen.*

**Open folder…** opens the fonts of a folder, **Open folder and subfolders…** also those in its subfolders. The folder opens in Fonts; click a tool on the start screen to choose the folder and open it in that tool. Fonts are opened only here: every tool works on those of the open folder.

- The app reads OTF, TTF, WOFF and WOFF2 fonts, static and variable, and the fonts in TTC and OTC collections.
- A large folder shows how many files were read, with **Cancel**.
- To read the files again after another program changed them, use **Reload** in the pages that have it, or open the folder again.
- Closing the folder, or the window, while some changes wait for Write asks you first, and says in which tools they are: OTF hinting and Variable fonts too.

## 5. The table of the fonts

The tables of all the tools work the same way.

**Showing and selecting are two things.** A click on a row shows its font in the panel. To select fonts, use the check boxes, **Ctrl+click** (**Cmd+click** on macOS), or **Shift+click** for a range. The box in the header selects all the fonts shown; the one of a family, its fonts.

**What a command acts on.** With fonts selected, the commands act on those. With none selected, they act on **the fonts shown**: all of them, or those the filters leave.

**Selected fonts have their commands** over the table, next to *N selected*. The **✕** there, or **Esc**, clears the selection. What doesn't fit is in **More**. In most tables a right click on a row opens its menu.

**Finding fonts:**

- the **filter field** looks in the file names, the families, the styles and the formats;
- **Format** shows only some kinds of file, or only the variable or the static fonts;
- **Group by** puts the fonts under their family or their folder, or in one list;
- **Only changed** (in Check, **Only with problems**) hides the fonts there is nothing to do for.

**Columns.** Click a title to sort by it, and again for the other way round. Drag the line between two titles to change a width; a double click on it gives back the first one.

## 6. Fonts

Fonts shows everything there is in the fonts and changes nothing.

### Values

The tabs over the table choose the columns: **Base** has a few of every kind, the others one topic each (Names, Style, Slope, Line height…). In Base, the **+** at the end of the titles adds any other value as a column. A right click on a title hides it or moves it.

The panel has all the values of the font shown. **Find a value by name or field** finds one by its words (*weight*) or its field (*typo*, *fsSelection*, *name ID 4*). **Edit →** next to a section opens the page where those values are changed. So does **Edit in** in the menu of a row.

A yellow triangle marks a font whose values contradict each other, such as a style name *Bold* with the flag Bold off. The panel says what is wrong and takes you to **Check**. The count in the footer (**N with problems**) shows only those fonts.

### Activate fonts

**Activate**, in the footer, lets the other apps use the fonts without installing them, until FontThings is closed. It acts on the selected fonts or, with none selected, on those shown. **Deactivate** takes them away.

- It is there on Windows and macOS, for OTF and TTF fonts. Convert a web font first.
- The same style in two files (an OTF and a TTF) can be active in one of them only: if you select both, the app asks which one.
- **Active N** in the header lists the active fonts, with **Deactivate all**. Closing the folder keeps them active.
- Some apps read the fonts only when they start, such as Word on the Mac: restart them to see the new ones.
- Copies of the fonts are activated, so you can keep on editing the files: a font written again is activated again.

### Glyphs

<img src="images/glyphs.png" alt="The page Glyphs: the glyphs of a font, and the letter A in the panel." width="800">

*The page Glyphs: the glyphs of a font, and the letter A in the panel.*

All the glyphs of one font, also those without a character. Choose the font from the menu or with the arrows next to it. The field finds a glyph by its character, its name or its code.

- **All glyphs** can become only those without a code, the empty ones, those that no character or feature reaches, or those with overlaps.
- The panel draws the glyph clicked and has its data: character, width, margins, contours, points, anchors, and the glyphs that use it.
- **Show** chooses what is drawn: points, lines, anchors, coordinates.
- The button with the four corners shows the glyph large, in the place of the list.
- A variable font has a bar with its axes: the glyphs follow them.

### Features

<img src="images/features.png" alt="The page Features: each feature with what it changes in the font." width="800">

*The page Features: each feature with what it changes in the font.*

What the OpenType features of one font do. Each row shows some characters before and after; the panel shows all those it found. **Type a text to try the features** draws your own text instead, with a box on each feature to turn it on.

**Compare families** finds how the fonts of a family differ: a feature that some styles don't have, one that changes fewer characters, a set with another name. The differences between the upright and the italic fonts are listed apart, because they are often on purpose.

<img src="images/compare-families.png" alt="Compare families: the italic of Source Sans 3 has no small caps." width="800">

*Compare families: the italic of Source Sans 3 has no small caps.*

## 7. Check

<img src="images/check.png" alt="Check, after a check of 14 fonts." width="800">

*Check, after a check of 14 fonts.*

Check lists what is wrong in the fonts and fixes it.

1. **Look.** Some problems are there as soon as the page opens: those that the values alone tell. **Check N fonts** looks at the glyphs and the tables too, on copies in memory: it changes nothing.
2. **Choose.** The panel has the problems, those found first, already chosen. Clear the box of what you want to leave as it is. Open a problem to read what its fix does and to change its options; the table then shows what is wrong in each font.
3. **Fix.** The green button says how many problems it fixes, in how many fonts. A dialog asks whether to write over the fonts or to save copies.

<img src="images/fix.png" alt="The dialog of Fix." width="480">

*The dialog of Fix.*

After a fix the fonts are checked again. The bar over the footer has **Undo**, and lists what was done font by font.

What Check looks for:

| Group | Problems |
| --- | --- |
| Names | PostScript name missing or not valid; PostScript and CFF names that differ; spaces at the ends of a name; name IDs that the format doesn't allow. |
| Style and metadata | Style flags that contradict each other or the style name; a style name that is none of Regular, Italic, Bold and Bold Italic; slope (italic angle, caret, Italic); weight class of a variable font; monospaced fonts; values out of range. |
| Tables and character map | An old OS/2 table; gasp of unhinted fonts and integer ppem of hinted ones; max context; tables that don't belong in a finished font; control characters; the kern table. |
| Glyphs and components | An empty .notdef; a missing non-breaking space, or one with the wrong width; overlap flags; nested, duplicate or transformed components; legacy accents. |

A problem without a box needs a value that only you can give: its button opens the page where you type it.

Check reads the files. If some of your changes still wait for Write, a bar says so.

## 8. Names and style

This tool has four pages. Build names and Rules make the names from the style of each font; in All names and in Info and license you type the values yourself.

### Build names

<img src="images/build-names.png" alt="Build names: the style of each font, and the full name it will get." width="800">

*Build names: the style of each font, and the full name it will get.*

You say the **family**, the **width**, the **weight** and the **slope** of each font; the app makes all its names from them, the same way for the whole family. The last column shows the name now, struck through, and after writing. The panel shows every name and flag that changes.

- **Change a value** with a click on its cell. If the row is selected, the value goes to all the selected fonts. **Other…**, at the end of the menu, takes a class and words of your own.
- **Rename…**, on the row of a family, changes the family name of its fonts.
- **Detect style from** reads the style in a name you choose, such as the file name. It is the quick way when the file names are right and the values are not.
- **Don't write**, in the menu of a row, leaves a font out.
- **Start over** goes back to the project as opened, or reads the fonts again.

**Families with the style in the name.** Many fonts call themselves *Barlow Light*, with *Light* in the family. The app would then make *Barlow Light Light*. A blue bar says when this happens: **Review…** proposes the clean family names, and you choose which to apply.

<img src="images/review-families.png" alt="The families that already contain a style word, and the names proposed." width="560">

*The families that already contain a style word, and the names proposed.*

**Name collisions.** Two fonts can't get the same names. The footer says when they would; click it for the list. Write doesn't write the names until they are different.

**Similar names in Word.** Word on Windows can show two fonts with the same name. The footer and the Write dialog warn you; you can write all the same.

Variable fonts are not in this page: change their names in All names.

What you do here is saved as you go in `ftCLI_files`, in the folder of the fonts: open the folder again and it is still there. It is the same project of `ftcli assistant` and of [Font Naming Assistant](https://github.com/ftCLI/FontNamingAssistant), whose [manual](https://github.com/ftCLI/FontNamingAssistant/blob/main/docs/manual.md) explains in detail how a style is detected and how a family name is cleaned.

### Rules

<img src="images/rules.png" alt="Rules: the words of the weights, and the preview of a font." width="800">

*Rules: the words of the weights, and the preview of a font.*

How the names are made. The preview on the right shows the result on a font.

| Page | What it sets |
| --- | --- |
| **Weights**, **Widths**, **Slopes**, **Optical sizes** | The words of each class, short and long: 300 is *Lt* and *Light*. |
| **Elidable words** | The words left out of the names: *Family Italic*, not *Family Regular Italic*. |
| **Linked styles** | The regular and the bold weight that the Bold button of an app joins. |
| **Name IDs** | Which names are written, and where they use the short words. |
| **Other options** | Shorten long names, super family, oblique, alternative unique ID, CFF names. |

Changing a word doesn't change the fonts already in Build names: choose their values again there, or use **Detect style from**.

In the tables of the words, **Enter** goes to the field that is missing, or saves the row; **Esc** takes back what you typed; the up and down arrows change row.

### All names

<img src="images/all-names.png" alt="All names, with every name of a font in the panel." width="800">

*All names, with every name of a font in the panel.*

The names as they are in the font, to type them by hand. The table has the main ones. The panel has every record of the font, with its platform and its language: click one to change it, or **Add a name** for a new one.

- Click a value, type, then **Enter**; **Esc** leaves it as it was. While you type, the field says what the value can be and why the one typed can't be it.
- An empty OT family or style name is deleted. The main names can't be empty.
- With several fonts selected you can type the names they share, such as the family name. **Names**, in the menu of a row or over the table, has the commands for many fonts: **Find and replace…**, **Strip spaces**, **Delete**, **Build**.
- **RIBBI style** (Regular, Italic, Bold, Bold Italic) sets the style name and its flags together.
- The weight, the width and the slope of a static font are grey here, because Build names decides them. Those of a variable font are typed here.

A value that waits for Write is shown with the old one: *700 → 500*. The button next to it takes it back.

### Info and license

<img src="images/info-license.png" alt="Info and license." width="800">

*Info and license.*

Copyright, trademark, manufacturer, designer, their addresses, description and license. The tab **Version and embedding** has the version, the vendor ID and what the license lets apps do with the font (**Embedding**). Select several fonts, or use the row of a family, to type a value once for all of them.

## 9. Variable fonts

<img src="images/variable-grid.png" alt="Variable fonts: a column for each weight, a row for each optical size, a square for each instance." width="800">

*Variable fonts: a column for each weight, a row for each optical size, a square for each instance.*

See how every place between the axes of a variable font looks, choose which ones are instances, name them, and make new fonts from them. It has a screen of its own, as OTF hinting:

- **From FontThings:** click **Variable fonts** in the sidebar. It opens the variable fonts of the folder, on the family of the font you were looking at. **← FontThings** takes you back, and what you changed stays for the next time you open it, until you close the folder. If the folder has no variable font, it says so and takes you back. What you write there, FontThings reads again; fonts exported in the folder are in its list once you open the folder again.
- **Alone:** run `variable-fonts`, with some fonts or folders if you want. Only then it has **Open** in its header, to open other fonts.

What waits here isn't seen in the other tools, nor the other way round: write first what waits in FontThings for those fonts, or take it back.

The fonts are in the list on the left, family by family: a click on a file shows it, and ↑ and ↓ go from one to the next. Each family keeps its changes and its place while you look at another, and a blue dot says that it has changes that wait for Write. **Axes**, in the title of the list, shows the axes of each font under its file. The button over the list hides it, to leave more room to the grid; then a menu at the top left chooses the family.

**The upright and the italic font** of a family, in one folder and with the same axes, are worked on together: an instance and a name go in both. A click on the file of the italic shows the italic. The **⋯** next to the family changes which fonts go together: **Work on each font alone**, for an instance that only the italic has, or **Work on it with…**, for two fonts with the same axes whose names don't say that they go together.

The rest works on variable fonts as on the others: their names are in **All names**, their line height in **Metrics**, their problems in **Check**. Outlines and TTF hinting say which of their commands leave them alone.

### The grid

**Across** and **Down** are the axes of the columns and of the rows; the other axes stay where their sliders are, over the grid. A column or a row is a value with a name, a square is a place.

- **Click** a square to see it large over the grid, with a text you can change, its name and the axes. Its check box puts it in the font, as one of the styles an app lists, or takes it out. A blue dot says that it waits for Write.
- The **⋯** of a title puts the whole column or row in the font or takes it out, renames the value, or leaves its word out of the names (*Inter Bold*, not *Inter Regular Bold*).
- **All**, in the corner, does it for every square.
- **+** names another value. **Several values…** opens the list of all of them.
- The menu **at other values** goes to the instances that the grid doesn't show now.

An instance you added and then take out of the font stays in the grid: it is only exported. **Remove**, over the grid, takes it away.

The arrow before the name hides the text and the sliders, and only the grid stays. **Enter** in the grid shows them again.

The sliders go between the names too, and the play button moves an axis from end to end. At a place without a name, the names of its values are asked for, and **Add this instance** adds it.

### Names of the values

<img src="images/variable-values.png" alt="Variable fonts: the values of an axis, with their names." width="480">

*Variable fonts: the values of an axis, with their names.*

A value gets its name once, and every instance there takes it. The instances of the font keep the names they have: **Names…** says how many differ from those of their values, and renames them all. One can be named by hand, in the field over the grid.

**Names…** also has:

- **What each axis is**: a weight, a width, an optical size, a slope, another word, or nothing of the names (such as the grade). The registered axes say it by themselves.
- **The order of the words.**
- All the values of an axis in one list. Add many at once with **From**, **To** and **Every**: until you type others, their numbers can be their names. **Enter** goes to the next one, and a column copied from a spreadsheet can be pasted.

**Classes.** The weight and width classes of a static font come from the axes *wght* and *wdth*. An axis of another kind that is a weight or a width needs them typed, in the same list: type the first and the last, and **Fill the classes between** works out the others.

What a font can't keep (what an axis is, the classes, the instances only to export) is remembered for that family.

### Write and Undo

**Write…** says what changes and writes it in the fonts, all of them or none, or in copies. **Undo** takes back a change and, after a write, puts the files back as they were. Closing the window, or opening other fonts, with changes that wait asks first.

### Export

<img src="images/variable-export.png" alt="Variable fonts: the static fonts to make, with their names and their files." width="560">

*Variable fonts: the static fonts to make, with their names and their files.*

**Export › Static fonts…** makes a font of each instance, or only of the place where the sliders are. The list says the names and the files before anything is made.

- **Family name**: another family, if you want one.
- **The words of width, size and other axes** go in the style (one family) or in the family name (*Inter Display*, a family of its own).
- **Overlapping contours** stay as in the variable font, or are removed, which takes longer.
- A file with the same name stays and the new one gets a number, unless you choose **Replace it**. After the export **Undo** puts the files replaced back.

**Export › Variable font with less of its axes…** keeps a part of an axis, or one value, and then the axis goes. **Opens at** is the style the font has before one is chosen in an app; moved inside an axis, it can make the file larger. What waits for Write is in the new font too.

An export can be paused and stopped: the files already made stay.

## 10. Metrics

### Line height

<img src="images/line-height.png" alt="Line height: the values now and after, and the preview of a font." width="800">

*Line height: the values now and after, and the preview of a font.*

Gives the fonts of a family the same line height in every app. Choose a method:

| Method | What it does |
| --- | --- |
| **Google Fonts** | Measures the accented capitals and the descenders of the tallest font of the family. A line shorter than the minimum (120%) is made higher. |
| **Bounding box** | Uses the highest and the lowest point of the family. |
| **Keep line height** | Keeps the line height of each font and corrects only the Win values, where Windows cuts the glyphs. For families already in use, whose texts must not move. |

The table shows the values now and after. The panel draws the font with its lines, and lists every value. Under **Chosen by hand** you can type the ascender, the descender and the line gap of a family, in place of those of the method.

The families are found by their name. **All the fonts are one family** treats the whole folder as one.

### Heights and widths

The x-height, the cap height, the average width, monospaced and the underline. Click a value to type it, or use **Recalculate** in the panel to measure it on the glyphs.

## 11. Writing the changes

**Write…** is in the footer of Names and style and of Metrics. It is the same everywhere: it writes what waits in all their pages, and saves each font once.

<img src="images/write.png" alt="The Write dialog." width="480">

*The Write dialog.*

- **What to write.** There is a box for each part that changes some fonts: the new names, the new line height, the edits by hand. A part where you changed nothing, but whose rules would change the fonts, is there too: it is chosen only if you clicked Write in its tool.
- **Only the N selected fonts**, when some are selected: the others keep waiting.
- **What changes** lists every change, font by font.
- **Overwrite the fonts** or **Save copies in a folder**. The copies leave the fonts of the folder as they are.
- **Update the modified date** also changes the date written in the font.

A value typed by hand wins over the one that the rules would give.

## 12. Outlines

<img src="images/outlines.png" alt="Outlines: what Decompose components changes, now and after." width="800">

*Outlines: what Decompose components changes, now and after.*

The commands on the contours and on how the font keeps them, **one at a time**:

| Command | What it does |
| --- | --- |
| **Decompose components** | Turns composite glyphs (*Á* made of *A* and an accent) into simple ones. TrueType only. |
| **Correct contours** | Removes overlaps and tiny contours, and corrects their direction. |
| **Check outlines** | Checks and corrects the outlines with AFDKO. PostScript only. |
| **Simplify contours** | Takes away the points that are not needed, within a tolerance. |
| **Add extremes** | Adds the points at the extremes of the curves. |
| **Round coordinates** | Moves the points to whole units. |
| **Scale units per em** | Changes the units per em, and all the measures with them. TrueType only. |
| **Add subroutines** | Makes the font smaller: what several glyphs have in common is written once. PostScript only, no variable fonts and no WOFF2. |
| **Remove subroutines** | Writes every glyph whole. Most fonts get larger. PostScript only, no variable fonts. |

1. Open a command, and change its options if you need to.
2. **Check** tries it on copies in memory. The table says how many glyphs it changes in each font.
3. Click a font: the panel shows its glyphs **Now** and **After**, with the new points in color. A double click on a drawing shows it large; the left and right arrows go through the glyphs.
4. **Apply** writes the fonts. A dialog asks whether to write over them or to save copies.

Most of these commands take away the hinting of the glyphs they change: the dialog says so, and TTF hinting (section 15) or OTF hinting (section 16) puts it back. After an Apply, what was checked before is checked again on the new outlines.

**Subroutines.** Adding or removing them changes neither the outlines nor the hints, only the size. The table says the size of the outlines in each font, now and after, once it is checked. **Remove subroutines** is checked only when it is open. A font that would not get smaller is left alone. A WOFF2 is the other way round: its own compression often does better on a font without subroutines, so remove them before you convert.

<img src="images/outlines-subroutines.png" alt="Add subroutines: the size of the outlines of each font, now and after." width="800">

*Add subroutines: the size of the outlines of each font, now and after.*

## 13. Glyph set

<img src="images/glyph-set.png" alt="Glyph set, with the command Production names checked." width="800">

*Glyph set, with the command Production names checked.*

It works as Outlines, but here you can choose several commands: check their boxes, then **Check**, then **Apply**.

| Command | What it does |
| --- | --- |
| **Remove glyphs** | By name (`*.alt` takes all those that end so), or those that no character or feature reaches. |
| **Map glyphs by their names** | Gives a character to the glyphs whose name says which (*eacute*, *uni00E9*). |
| **Drop the Macintosh subtables** | Removes the old Mac tables of the characters. |
| **Production names** | Gives the glyphs their standard names. |
| **Sort glyphs** | Changes the order of the glyphs. |
| **Unicode ranges**, **Code page ranges** | Works out again what the font says it covers. A font may declare on purpose a range it covers only in part: look before you apply. |

## 14. Feature tags

### Copy

<img src="images/copy-features.png" alt="Copy: the small caps of Source Sans 3 as stylistic set 7." width="800">

*Copy: the small caps of Source Sans 3 as stylistic set 7.*

Some apps don't show every feature: Word has the stylistic sets, but not the small caps of the font. This page copies a feature to a stylistic set, so that you can use it there.

1. Check a set: **All small caps**, **Superscript**, **Fractions**… Only those that the fonts have the features for are listed. **Other features** copies any other.
2. The app takes the first set that is free in all the fonts, so that it is the same in the whole family. You can choose another one, and the name that apps show.
3. **Copy features…** writes them.

The original features stay, unless you check **Remove the original features**.

### Set names

<img src="images/set-names.png" alt="Set names: the names of the stylistic sets of Source Sans 3." width="800">

*Set names: the names of the stylistic sets of Source Sans 3.*

The names that apps such as InDesign show in the place of *Stylistic set 1*. The panel has the sets of the family of the font shown: click a font of another family for its sets. **Change names…** writes the names of all the families at once.

### Languages

A font can name a language and leave some features out of it: a text marked in that language then loses them. This page lists those languages. Some fonts do it on purpose, so none is chosen: look at the preview, check the languages to complete, then **Add features…**.

## 15. TTF hinting

<img src="images/hinting.png" alt="TTF hinting: a text at 14 pixels, now and after Hint automatically." width="800">

*TTF hinting: a text at 14 pixels, now and after Hint automatically.*

The hints of a font fit its letters to the pixels of the screen. They count at small sizes on Windows; macOS leaves them out.

This tool is for the TrueType fonts. The PostScript ones are grey here: they have hints of another kind, made in OTF hinting (section 16). **Open OTF hinting**, over the list, takes you there.

The column **Hinting** says what each font has now: **None**, **ttfautohint**, or **TrueType, other tool** when the hints were made with something else, maybe by hand. **PostScript** is for the fonts of OTF hinting.

The commands run **one at a time**:

| Command | What it does |
| --- | --- |
| **Hint automatically** | New hints for every glyph, made with ttfautohint, in the place of those the font has. |
| **Remove hinting** | Takes the hints away, for a smaller file. |

1. Open a command. The table says what it does to each font: a grey one stays as it is, a yellow triangle warns that hints of another tool go away. No command can make those again.
2. Click a font: the panel draws a text **Now** and **After Apply**, pixel by pixel: a preview, as nothing is in the file yet. Type your own text and choose its size. A double click on a drawing shows all the sizes from 10 to 24 pixels together.
3. The green button writes the fonts. A dialog asks whether to write over them or to save copies.

**Only not hinted** shows only the fonts without hints that this tool can hint.

- **Variable fonts** are left as they are: the program that makes the hints works for the default style alone. Hint the static fonts made from it.
- **A font with a restricted license** (**Embedding: Restricted**) asks for the permission of its owner before ttfautohint changes it. The dialog has a box to say that you have it; without it the font stays as it is.
- Hint the fonts last: most of the commands of Outlines take the hints away.
- The drawing tells the font before from the font after. Each system uses the hints in its own way, so an app can show the letters a little differently.

## 16. OTF hinting

<img src="images/stemhist-stems.png" alt="OTF hinting: how wide the stems of the letters are, with the widths chosen in purple, and the fonts on the left." width="800">

*OTF hinting: how wide the stems of the letters are, with the widths chosen in purple, and the fonts on the left.*

The hints of a PostScript font fit its letters to the pixels of the screen, at small sizes on Windows; macOS leaves them out. They rest on a few values: the **stem widths**, how thick its strokes are, and the **zones**, the heights where its letters end. Here you make the hints, or take them away, and choose those values with a click on what the glyphs measure.

In a hurry? Open **Hints**, click **Change hints…**, then **Write…**: every font gets new hints, on its own zones and stems.

It has a screen of its own, with its own Write and its own Undo:

- **From FontThings:** click **OTF hinting** in the sidebar. It opens the static PostScript fonts of the folder, on the one you were looking at. **← FontThings** takes you back, and what you chose stays until you close the folder: open it again to go on, also with another font. If the folder has no static PostScript font, such as one with only TTF files, it says so and takes you back. What you write there, FontThings reads again.
- **Alone:** run `otf-hinting`, with some fonts or folders if you want. Only then it has **Open** in its header, to open other fonts.

Only static PostScript fonts are here: the footer says how many fonts were left out. The TrueType ones are in TTF hinting (section 15); a variable font breaks when it is hinted, so hint the static fonts made from it.

The list on the left has the fonts, family by family, from the lightest: click one to see it. It opens with the values the font has; **▲** marks them in the drawings, and **△** marks the ones the app measures. What you choose, in one font or in several, waits for **Write…**.

### The list of the fonts

At first the list has only the files: keep the pointer on one to read its values. **Values**, next to **File**, puts them under every file: in **Stems** the horizontal (H) and the vertical (V) widths, the standard ones in bold; in **Zones** the edge where the flat letters end, with the zone you are looking at in bold; in **Hints** whether the font has any, and what Write makes of them. **+2** says how many don't fit: drag the edge of the list to make it larger, or keep the pointer on the values to read them all. A blue dot says that the changes of a font wait for Write.

The button at the top left hides the list, to leave more room to the drawings: a menu with two arrows chooses the font then, and the button next to it brings the list back. **Recalculate…** (in **Hints**, **Change hints…**) goes then to the right of **Redo**; the fonts selected in the list stay selected.

### Compare the fonts

At the top of the window there are two pages: **One font**, where you choose the values, and **Compare**, with the values of every font side by side: a column for each zone, with both its edges, the widths of the stems, or the hints now and after Write. Click a font and then **One font** to work on it, or press Enter.

<img src="images/stemhist-compare.png" alt="Compare: a column for each zone, and a row for each font." width="800">

*Compare: a column for each zone, and a row for each font.*

### Recalculate several fonts

**Recalculate…** measures again the zones, the stems or both: of the selected fonts or, with none selected, of all. Each font gets what its own glyphs measure. While it measures, a bar at the top of the window says how far it is, with **Pause** and **Stop**. Nothing is written: the new values wait for Write, and one **Undo** takes them all back.

<img src="images/stemhist-recalculate.png" alt="The Recalculate dialog." width="560">

*The Recalculate dialog.*

| Option | What it does |
| --- | --- |
| **Keep the other zones** | The zones of the font that are not among those measured stay, such as the one of the small caps. |
| **Family zones too** | The font nearest to Regular gives its zones to the others of its family, so that at small sizes their letters have the same height (FamilyBlues). Only the fonts recalculated count: select the whole family. |
| **Include curved stems** | The sides of the round letters are measured too. |
| **Horizontal widths**, **Vertical widths** | How many widths each font gets at most. |
| **Measure on** | Some sample letters, or every glyph, which takes longer. |
| **Zones typed by hand** | In **More options**: the two edges of a zone, the same in every font. The empty ones are measured. |
| **Group widths within** | In **More options**: widths that differ by so many units count as one. |
| **Italic angle** | In **More options**: the angle the letters are made upright with. Empty, it is the one of each font. |
| **Sample letters** | In **More options**: other letters to measure the widths on. |

They are the options of `ftcli otf recalc-zones` and `ftcli otf recalc-stems`.

### Stems

Two charts show how many strokes have each width: the horizontal ones (the bar of H) and the vertical ones (its posts). Under them are the glyphs of the bar under the pointer, with the stroke in purple.

- Click a bar to choose its width, click it again to leave it out. The ✕ next to a width does the same.
- **Include curved stems** counts the round strokes too, as the sides of o and the top of e. At first only the strokes with straight sides are measured: they say best which widths a font is drawn with. The widths marked **△** change with it.
- **Add width** takes a width you know already, also one that no stroke has: type it and press Enter.
- The first width is the **standard** one. Click another one, next to the title, to make it the standard.
- The strokes within 2 units of a width chosen are light purple: choose the widths of the tallest bars, at least 5 units apart.

<img src="images/stemhist-zones.png" alt="OTF hinting: the zones over the letters, the heights around the x-height and a text at 14 pixels." width="800">

*OTF hinting: the zones over the letters, the heights around the x-height and a text at 14 pixels.*

### Zones

A zone goes from where the flat letters end to where the round ones do: the hints bring both to the same pixel.

1. Click a height in the drawing, or the name of a zone. The list on the right shows the heights around it, a line for each unit, with the glyphs that end there.
2. Click a height in the list: out of the zones it starts one, or stretches the nearest one; in a zone it moves its nearest edge. A click on an edge takes it back. The ✕ next to the title removes the zone.
   To type a zone instead, click its two heights next to the title, or **Add zone** for a new one: type the **Lower edge** and the **Upper edge**, and press Enter.
3. The text at the bottom shows the letters at a small size, **Now** and **After Write**: a preview, as nothing is in the file yet. Without hints the zones change nothing: in a font that has none, **Hint the glyphs** makes them. **With new hints** says that the second text has hints made for the new zones. The button next to it shows all the sizes.

<img src="images/stemhist-hints.png" alt="OTF hinting: the four choices for the hints, and a text at every size now and after Write." width="800">

*OTF hinting: the four choices for the hints, and a text at every size now and after Write.*

### Hints

What Write does to the hints of the font. As the zones and the stems, the choice waits for **Write…**:

| Choice | What it does |
| --- | --- |
| **As they are** | The hints stay, or the font stays without. |
| **New hints** | Hints for every glyph, made with otfautohint, the autohint of AFDKO, on the zones and the stems chosen. They take the place of those of the font. In a font without zones nor stems, as one made from a TrueType font, those measured are added. **Fix overlapping stems** joins the stems nearly in the same place, which make kinks and steps in the letters on Windows. |
| **Fix overlapping stems only** | The same, on the hints that are there: for fonts hinted with other tools. The **Tolerance** says how far apart two stems can be to become one. A font with nothing to join stays as it is. |
| **Remove** | Takes the hints away, for a smaller file. **Remove the zones and stems too** leaves nothing of them. |

On the right a text shows every size from 10 to 24 pixels, **Now** and **After Write**. Type your own text over it.

In a font with hints, changing the zones or the stems chooses **New hints** by itself: those there were made for the old values. Choose **As they are** to keep them all the same. A font without hints stays without, until you choose.

**Change hints…**, over the list, makes the same choice for the selected fonts or, with none selected, for all. **Only the fonts without hints** leaves the others alone. One **Undo** takes it back from all the fonts.

Hint the fonts last: most of the commands of Outlines take the hints away.

### Before writing

- **Start from** takes the values measured of the font you are looking at, or goes back to those of the font. A font made from a TrueType one has none: a bar offers to start from the measured ones.
- **Letters and figures** are what is measured at first, as they say how the font is drawn. **All glyphs** can take some seconds.
- The footer says when some fonts get new hints: it takes some seconds for each.
- A problem is written next to the title. In red, the font can't be written like that: a missing standard width, a zone too tall or too near to another one.
- With the keyboard, the arrows go through the bars and the heights, and Space chooses.
- **Write…** lists what changes, font by font. It writes over the fonts, or saves copies in a folder. **Undo** takes back the last choice; with none left, the last write over the fonts, and what you chose waits again.

## 17. Converter

<img src="images/converter.png" alt="Converter, to web fonts." width="800">

*Converter, to web fonts.*

Choose what the new files are; the column **Becomes** shows their names.

| Target | The new files |
| --- | --- |
| **OTF** | PostScript outlines, `.otf`. |
| **TTF** | TrueType outlines, `.ttf`. |
| **Web** | WOFF2 and WOFF, with a CSS file if you want one. |
| **Desktop** | Web fonts and collections back to OTF or TTF, by the outlines each font has. |

- Any font of the folder can be the start: a WOFF2 becomes an OTF in one step.
- A grey font isn't converted, and its row says why (*Already OTF*).
- **Outlines**, for Web, also changes the curves on the way.
- **Output** says where the files go, and what to do when a name is taken: replace the file, or add a number.
- A long conversion has **Pause** and **Stop**.

The fonts you convert never change. Undo puts back only the files that were replaced; the new files stay.

At the end of the panel, **Same as** has the command of `ftcli` that does the same thing, to use it in a script.

## 18. Specimen

<img src="images/specimen.png" alt="Specimen: the preview of the web page of a family." width="800">

*Specimen: the preview of the web page of a family.*

A web page that shows a family, with a tester, the styles, the glyphs, the features and the languages, and a technical PDF.

1. Choose the family.
2. **Build the preview**, if you want to see it: with a large family it takes a while, and the export doesn't need it.
3. In the panel, choose the fonts, the sample text, the sections and the theme. The preview follows.
4. **Export…** saves the web page, the PDF or both.

<img src="images/export-specimen.png" alt="The Export dialog." width="480">

*The Export dialog.*

The specimen goes in a folder with the name of the family, in `specimen` in the open folder unless you choose another one. **One per font** makes a specimen for each font. **Only what the page shows** and **Hide the names** make the fonts of the page harder to reuse.

When the fonts change after an export, a bar says that the specimen is older than its fonts: **Update** makes it again with the same options.

The specimen shows the font files: changes that wait for Write are not in it.

## 19. Rename and organize

<img src="images/rename.png" alt="Rename and organize: the new name and folder of each font." width="800">

*Rename and organize: the new name and folder of each font.*

**Names and folders** renames the files by the names inside the fonts, and puts them in a folder for each family. Each of the two can be turned off. The folders can also go by manufacturer, revision and extension. The column **Becomes** shows where each file goes before anything moves. A file whose new name is taken stays where it is, with the reason in its row.

**Dates** gives each file the date written in the font, and each folder the dates of its fonts. On Windows it sets the creation date too.

Nothing moves while some changes wait for Write: write them first, or take them back.

## 20. Undo and Redo

**Undo** and **Redo** are in the toolbar of every tool that changes something. Their tooltips say what they take back.

- In Names and style and in Metrics, Undo takes back the last change that waits, whichever of their pages made it.
- When no change is left, it takes back the last **write over the fonts**: the files are again as they were before it, and your changes wait again.
- In Check, Outlines, Glyph set, Feature tags, TTF hinting and Converter, Undo takes back the last write over the fonts, whichever tool made it.
- In Rename and organize the files go back to their names, folders or dates.

Some limits:

- the last 10 writes can be taken back, up to 1 GB of fonts, until the folder is closed;
- a font that another program changed after the write can't be put back: the app says which one;
- copies saved in a folder are not taken back: delete them if you don't need them.

## 21. Keyboard shortcuts

**?** shows this list in the app. On macOS, use Cmd in the place of Ctrl.

| Keys | Everywhere |
| --- | --- |
| ? | Show the list of the keys. |
| Ctrl+O | Open a folder. |
| F1 | Show the tooltip of the control in use or, in a table, those of the current row. |
| F6, Shift+F6 | Go to the next or the previous part of the window. |
| Ctrl+Z | Undo the last change, or the last write over the fonts. |
| Ctrl+Y, Ctrl+Shift+Z | Redo. |
| Esc | Close a menu or a dialog. |

| Keys | In a table of fonts (click it, or go there with F6) |
| --- | --- |
| ↑, ↓ | Show the previous or the next font. |
| Home, End | Show the first or the last font. |
| Shift+↑, Shift+↓ | Select the fonts on the way. |
| Space | Select or deselect the font shown. |
| Ctrl+A | Select all the fonts shown. |
| Ctrl+click, Shift+click | Select a font, or a range of fonts. |
| Enter | Open the side panel. |
| Esc | Clear the selection. |
| Menu, Shift+F10 | Open the menu of the font (Fonts, and the pages where you type values). |

| Keys | Elsewhere |
| --- | --- |
| Enter, Esc | In a field: set the value typed, or leave it as it was. |
| Ctrl+F | In Build names: go to the filter. |
| Ctrl+I | In Build names: show or hide the panel. |
| ←, → | In the large drawing of Outlines and Glyph set: the previous or the next glyph. |

| Keys | In OTF hinting |
| --- | --- |
| Ctrl+O | Open fonts. |
| ←, → | Go through the widths; in the large drawing, the fonts. |
| ↑, ↓ | Go through the heights. |
| Space | Choose the width or the height, or leave it out. |
| Enter | In Compare: open the font chosen. |

| Keys | In Variable fonts |
| --- | --- |
| Ctrl+O | Open fonts. |
| ←, →, ↑, ↓ | Go to the next square of the grid. |
| Space | Put the instance in the font, or take it out. |
| Enter | Show the preview and the axes. |
| ↑, ↓ | In the list: show the previous or the next font. |

## 22. Troubleshooting

**Some fonts are missing from the table.** A filter hides them: clear the filter field, **Format** and **Only changed**. Fonts in subfolders need **Open folder and subfolders…**. Variable fonts are not in Build names.

**The green button doesn't do what I expected.** Click it: when something is missing, a dialog says what, with a button that gets you there.

**I changed a word in Rules but the names are the same.** The fonts in Build names keep the words they had: choose their values again there, or use **Detect style from**.

**The name in a column is not the one in the file.** It is the one it will have after Write. The tooltip says where it comes from.

**An app still shows the old font after a write.** Many apps keep the fonts they have read. Restart the app; if the font is installed, install it again.

**A font can't be written.** The report says why. Often another program keeps the file open: close it and try again. Fonts installed in the system can't be written where they are: work on a copy.

**The app does not start on Windows.** Check that the Microsoft Edge WebView2 Runtime is installed. It is part of Windows 10 and 11, and can be installed from Microsoft's site.

**The window says "Something went wrong in the window".** Click **Reload**: the folder stays open, and the changes that wait for Write are kept, but those of Variable fonts. **Copy the details** copies the text of the error, to put in a report.

**Something else went wrong.** **Log**, at the bottom of the sidebar, has the details. You can report the problem in the [issues of the project](https://github.com/ftCLI/FontThings/issues).
