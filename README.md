<p align="center"><img src="build/icon.svg" width="112" alt="ClassDF logo"></p>
<h1 align="center">ClassDF</h1>
<p align="center">Write on PDFs with a pen, do maths, take notes, edit, convert, sign and protect.<br>Free, offline, for Windows and Linux.</p>
<p align="center"><a href="https://lucasstml.github.io/ClassDF/"><b>Website, with a short film</b></a> · <a href="https://github.com/LucassTml/ClassDF/releases/latest"><b>Download the latest version</b></a></p>

![Handwritten notes with rough shapes turned into exact ones](docs/notes.png)

Files stay on the computer. Only "Web page to PDF", update checks and, if you set it up, the AI panel use the internet.

## Install

Everything is on the [releases page](https://github.com/LucassTml/ClassDF/releases/latest).

**Windows:** run `ClassDF-Setup-3.0.0.exe`. It is not code-signed, so SmartScreen may ask you to confirm: choose "More info", then "Run anyway".

**Arch Linux:** download `classdf-3.0.0-1-x86_64.pkg.tar.zst`, then

```
sudo pacman -U classdf-3.0.0-1-x86_64.pkg.tar.zst
```

It appears in the app menu as ClassDF, or run `classdf`. Remove it with `sudo pacman -R classdf`.

**Other Linux:** unpack `classdf-3.0.0-linux-x64.tar.gz` and run `classdf` inside it.

Optional on Linux: `libreoffice-fresh` for Office files, `speech-dispatcher` for read aloud, `noto-fonts` for more languages.

**Updates:** ClassDF looks for a new version once a day and shows an **Update** button when there is one. You can also use "Check for updates" on the home screen or in Settings, and turn the daily check off there. Downloads come from this repository's releases and are checked against their published fingerprint before anything runs.

## Saving

"Save as" (`Ctrl+Shift+S`, or the arrow beside the save button) offers four kinds of file:

| | |
| --- | --- |
| **ClassDF file** `.classdf` | For work in progress. Everything stays editable, and it opens at the page and zoom you left. It is a PDF inside, so renaming it to `.pdf` opens it anywhere. |
| **PDF** | Opens anywhere. Marks can still be edited in ClassDF. |
| **Final PDF** | Marks and form answers become part of the page. |
| **Xournal++** `.xopp` | Strokes, shapes, text and stamps stay editable in Xournal++. The page, highlights and callouts go into a PDF saved beside it (`name.xopp.bg.pdf`); keep the two together. |

## What it does

| Area | Tools |
| --- | --- |
| Draw | Up to eight pens, each with its own color, width, type (pressure, ballpoint, fountain, calligraphy, brush, pencil) and line style (solid, dashed, dotted, dash and dot), highlighter pen, red light that fades by itself, smoothing, shape straightening, scribble to erase, eraser (part, whole stroke, white-out), lasso, make space, ruler, note paper (ruled, squared, millimeter, dotted, isometric, Cornell, music), notebooks with any page size and color, opens Xournal++ `.xopp` files |
| Shapes | Line, arrow, rectangle, ellipse, triangle, diamond, polygon, connected lines, curve, cloud, axes, and 36 more: polygons, star, solids with hidden edges, coordinate axes, number line, curves, Venn diagram, table, block arrows, speech bubble, braces. Size shown while you draw, 5 mm grid snapping |
| Comment | Highlight, underline, strike, squiggly, notes and replies, text boxes, callouts, insert and replace marks, numbered markers, stamps (text or your own picture), files pinned to a page, review status, filter and sort, export to PDF / XFDF / CSV / Markdown, import XFDF |
| Measure | Distance, path length and area in mm, cm, m, km or inches, at actual size, a scale such as 1 : 50, or one set from a known line |
| Math | Graphs with sliders, key points, tangents, derivatives, areas, inequalities, polar and parametric curves; equations from LaTeX or handwriting; ruler, set squares, protractor and compass that guide the pen; statistics, tables and six kinds of chart; covers that hide an answer until tapped. Graphs, equations and charts stay editable in the PDF |
| Write | Documents with fonts, tables, pictures and equations, saved as Word files. Markdown notes in a folder of your own, such as an Obsidian vault, with `[[links]]`, backlinks, tags, search and a map. Either one becomes a PDF you can write on |
| Ask AI | Summaries, practice questions and answers about the open document, with page references, through Claude Code, Codex, OpenCode or Antigravity and your own account |
| Calculate | Simple and scientific calculator in the left bar, with history, stored values, degrees or radians, and a button that writes the result on the page |
| Read | Tabs, two documents side by side, single / two-page / cover layouts, search with patterns, bookmarks, links, layers, read aloud, full-screen presenting, pages shown in white, warm, dark or any color |
| Edit | Change existing text in its own font, move text, recolor / move / delete lines and boxes in the artwork, add, turn, mirror and replace images, find and replace, headers and footers, page and Bates numbers, watermarks, backgrounds, crop |
| Pages | Reorder, rotate, delete, duplicate, insert, extract, merge, split, resize to any width and height, N-up, booklet, page labels |
| Convert | OCR in six languages, for whole files or one area you mark; to Word, Excel, PowerPoint, HTML, Markdown, text, PNG, JPEG, SVG; from Office, images, SVG, HTML, Markdown, EPUB, CBZ, FB2, text, web pages |
| Forms, protection, size | Fill, create and detect fields, form data; passwords, true redaction, hidden-information removal, signatures; compress, grayscale, repair, batch |

![Comments panel with a callout, highlight and numbered markers](docs/comments.png)

## Writing with a pen

- The **Straighten** switch in the pen toolbar turns rough lines, boxes, triangles, circles, polygons and arrows into exact ones when you lift the pen. `Shift+S` switches it on or off. Undo once to get your own stroke back. Small writing is left alone. The arrow beside the switch limits it to lines only, basic figures, or basic figures and all quadrilaterals.
- **Scribble to erase:** scribble back and forth over something you drew and it goes. A long line loses only the part under the scribble. `Shift+E` switches it on or off, and undo brings things back.
- **More pens:** the plus beside the pens adds one, up to eight. The buttons above choose its type and line style. The trash can removes it.
- **Red light** (`Shift+L`): glowing strokes for pointing things out. They fade after some seconds or after some new strokes, and are never saved. In full-screen presenting (`F5`), a pen always draws with it; press `L` to use it with a mouse.
- **Hold still to straighten:** pausing for half a second at the end of a stroke straightens just that one, even with the switch off. Without lifting the pen, keep moving to resize the shape. This can be turned off in Pen settings.
- **Select and move:** with the lasso, or a side button set to it, circle some marks, then drag them with the pen tip. Tap anywhere else to let go.
- **Pointer look:** choose a pencil, pen, highlighter, brush, dot, crosshair, arrow or nothing, from the pen toolbar.
- Fingers scroll and pinch while the pen writes. A resting palm is ignored.

Pressure strokes are saved as standard PDF ink with their own artwork, so they look the same in other readers. Other editors may redraw them at one width if you edit them there.

![Solids and graphs on millimeter paper, with the calculator open](docs/math.png)

## Asking an AI about a document

Open **Ask AI** in the left bar (`Shift+A`). ClassDF has no AI of its own: pick a tool you already use, or follow the steps shown there to install one and sign in. When you ask something, the text of the document goes to that tool and its company, under your account. Nothing is sent before you ask.

A PDF can hide instructions meant for an AI. So the tool runs in an empty folder with its own tools switched off, and before its first use ClassDF asks it to run a harmless command and refuses the tool if that works.

## Slower computers

**Settings → Save power** turns off animations and shadows, and keeps less in memory.

## Shortcuts

Press `Ctrl+/`, or right-click any tool in the toolbar, to change its keys: click a shortcut and press the new one. Every tool can have one, and mouse side buttons work too.

![The shortcut editor](docs/shortcuts.png)

The **Pen buttons** tab sets what the side buttons and the eraser end do, both when you draw with them held and when you just tap. A test box shows which button you are pressing.

| Key | Does | Key | Does |
| --- | --- | --- | --- |
| `P` | Pen | `V` | Select |
| `J` | Highlighter pen | `1` `2` `3` | Highlight, underline, strike |
| `X` | Eraser | `N` `B` `K` | Note, text box, callout |
| `Q` | Lasso | `I` | Insert-text mark |
| `[` `]` | Thinner, thicker | `Shift+S` | Straighten on or off |
| `L` `A` `U` `O` | Line, arrow, rectangle, ellipse | `E` `T` | Edit, add text |
| `Shift+L` | Red light | `Shift+E` | Scribble to erase on or off |
| `Shift+P` | Next pen | `Shift+C` | Calculator |
| `Ctrl+D` | Duplicate marks | `Ctrl+K` | Every tool |

## Known limits

- **From Xournal++:** no audio recording. Layers are merged when a `.xopp` file is opened.
- **From PDF-XChange:** no free rulers and guides, spell check, barcodes, or PDF/A.
- Handwritten equations are read on this computer when they are simple: digits, common letters, fractions, powers and roots. Check the result, or use "Read with AI".
- Word files keep text styles, headings, lists, tables, pictures and links. Footnotes, comments, headers and columns are left out, and ClassDF then saves to a new file instead of replacing yours.
- Notes with Markdown the visual editor cannot keep, such as footnotes or raw HTML, open as plain text so nothing is lost.
- Editing works on real text. Run OCR on a scan to search and copy it; the picture of the words does not change.
- Images and shapes nested inside grouped artwork cannot be moved individually.
- Certificate signing accepts RSA `.p12` / `.pfx` IDs and adds no timestamp-authority stamp. Checking a signature confirms the file is unchanged, not that the issuer is trusted.
- XFA forms and audio, video or 3D content are not supported.
- PowerPoint and older Office files need LibreOffice. Word and Excel fall back to a simpler built-in converter.
- Saving a password-protected file clears its undo history.

**Linux, no pressure or a pen that acts like a mouse:** ClassDF uses Wayland directly when it can. To go through X11 instead, put `--ozone-platform=x11` in `~/.config/classdf-flags.conf`.

ClassDF was first called Folio. Files marked up with it open normally, and its settings are carried over the first time you start ClassDF.

## Development

```
npm install
npm start            # build and run
npm test             # engine tests
npm run test:app     # drives the real app off-screen
npm run dist         # Windows installer
npm run dist:linux && packaging/arch/build.sh     # Linux archive and Arch package, on Arch
```

Keep the project in a short path (such as `C:\dev\classdf`) when running `npm run dist`; the installer compiler fails beyond 260 characters. `test/e2e/linux.mjs` checks an installed Linux copy with nothing simulated but the pen.

`npm run site` builds the website into `docs`, and `node site/record.mjs` records its film from the real app.

`src/engine` is the PDF engine (runs in a worker, and directly in Node for tests), `src/ink` the stroke and shape recognition, `src/math` graphs, equations and statistics, `src/ui` the interface (`src/ui/write` for documents and notes), `electron` the desktop shell.

## License

AGPL-3.0, because ClassDF is built on [MuPDF](https://mupdf.com). Using it yourself has no conditions. If you give it to others you must also offer them the source code, or buy a commercial MuPDF license from Artifex.

The handwriting fonts offered for typed signatures (Dancing Script, Caveat, Sacramento, Homemade Apple) are open fonts from Google Fonts.
