# How Argus is built: a small core and independent modules

Since version 2.8.0 Argus consists of a **core** and **20 modules**. Each module is one folder with everything that belongs to
it: its work in the background, its screens, its styles and the list of its commands. Two things follow from this:

* **Several people can work at the same time**, each in the folder of one module.
* **A module that does not work is switched off alone.** Its screen says so and gives the reason. All other screens go on.

Contents: [Folders](#folders) · [Modules](#modules) · [When a module fails](#when-a-module-fails) · [Rules](#rules) ·
[Working together in the main process](#working-together-in-the-main-process) · [in the window](#working-together-in-the-window) ·
[in the analytics worker](#working-together-in-the-analytics-worker) · [The picture of a snapshot](#the-picture-of-a-snapshot) · [Adding a module](#adding-a-module) ·
[Working in a team](#working-in-a-team) · [Tests](#tests)

## Folders

```
app/
  main.js, preload.js, index.html     start of the program; hardly ever changed
  core/
    commands.json                     commands of the core (projects, snapshots, settings, logs)
    main/                             starts the modules, settings, window, tray, project store
    ui/                               frame of the window, state, dialogs, filter bar, time bar, settings, stand-ins
    css/app.css                       styles that all screens share
    lib/                              calculations and file formats that several modules use
  modules/<id>/
    module.json                       name, screens, commands, files of the module
    main.js                           its part in the main process: register(ctx)            (optional)
    worker.js                         its long calculations, away from the main process     (optional)
    lib/                              its calculations, without Electron and without a window
    ui/                               its scripts and styles for the window
test/
  unit/<id>/                          unit tests of the module (core/: of the core, app/: of everything together)
  e2e/                                tests that operate the real window
```

## Modules

| Folder | Task | Screens |
|---|---|---|
| `explain` | Information windows (ⓘ), "How was this calculated?", texts about the figures | – |
| `places` | Place search, drawing a study area, boundary files | – |
| `roads` | Road network, junctions, land use and land cover; matching traffic colours to roads | – |
| `trafficmap` | Downloading snapshots of the traffic map, finding the colours, pictures of a place | Network |
| `spatial` | Map with all layers, surroundings of a point | Spatial |
| `hotspots` | Congested corridors and junctions, the spot window | Hotspots |
| `captures` | Schedules, carrying out captures, their history | Capture |
| `exports` | Excel, CSV, GeoJSON, project archive | – |
| `links` | Road links with their figures and corrections | Links |
| `wards` | Ward boundaries and their figures | Wards |
| `extlinks` | Link networks from other sources | (in Links) |
| `subpaths` | Paths between two points | (in Links) |
| `dashboard` | Key figures, charts, report | Dashboard |
| `traveltimes` | Travel times from Mapbox | Travel times |
| `snapshots` | All stored snapshots with their quality checks | Snapshots, Data |
| `validation` | Comparison with reference data | Validation |
| `video` | Time-lapse film | – |
| `home` | Start screen, new project | – |
| `askargus` | Questions in plain words | (panel) |
| `manual` | Manual, methods, glossary | Methods |

## When a module fails

| What is wrong | What happens |
|---|---|
| `module.json` cannot be read, `main.js` has an error or stops while starting | The module is switched off as a whole. Nothing it had registered so far stays. Each of its commands answers "The part … of Argus is not working …" with the reason. |
| A script of its screens has an error, is missing, or its start function stops | Its screens show "… is not working" with the reason. What other modules use of it is replaced by a harmless stand-in (`core/ui/contracts.js`). |
| Its folder is missing | It has no button in the rail; everything else as above. |
| A command, an event or a click stops with an error while working | Only that action fails, with a message. The module stays on. *Settings → Parts of the program* counts its errors and shows the last one with file and line. |
| A calculation in the analytics worker crashes or needs too much memory | The request fails with a message; the worker starts again with the next request. |

The log file (*Settings → Open log folder*) has the name of the module, the file and the line. *Settings → Parts of the program*
lists all modules with their state.

**What this does not cover.** All modules share one main process. A module that runs in an endless loop there, or uses up all
memory, stops the whole program. So long calculations belong in `worker.js`. A fault in `core/` concerns everybody.

## Rules

`npm run check:modules` checks these; the unit tests run it too.

1. A module changes only its own folder. What several modules need is in `core/`.
2. Another module's file may be loaded at the start only when it is listed under `needs` in `module.json`. When that folder is
   missing, this module cannot work either, so use it rarely. Better: `soft()` (`core/lib/soft.js`) with a substitute, or `ctx.service()`.
3. Every module used in any way is listed under `needs` or `uses`. `node scripts/check-modules.js --fix` writes the `uses` lists.
4. In the window a name of another module (`A.openSpot`, `window.ArgusTravel`) may be used only when it is listed with a stand-in in
   `core/ui/contracts.js`. The stand-in must have every member that others use of it.
5. The core never loads a file of a module and never calls a command of one.
6. Commands, channels, screens, keys and events have one owner each.

## Working together in the main process

`main.js` exports `register(ctx)`. It must be finished when it returns (not `async`). What it returns are the functions other
modules may use.

```js
function register(ctx) {
  ctx.handle('wards:get', id => wards.load(id));                 // a command, listed in module.json
  ctx.on('area-changed', id => wards.checkArea(id));             // listen to an event
  return { load: id => wards.load(id) };                         // for others: ctx.service('wards').load(id)
}
module.exports = { register };
```

| `ctx.` | |
|---|---|
| `handle(channel, fn)` | Answers a command. An error thrown here becomes the message in the window. |
| `handleFrames(channel, fn)` | The same for commands about the snapshots of a project (first argument): new files are read first, without holding up the window. |
| `service(id)`, `optional(id)` | The functions of another module. `service` throws a clear message when it is not working, `optional` gives `null`. |
| `on(event, fn)`, `tell(event, …)` | Events, see below. A fault in one listener does not keep the others from hearing it. |
| `provide(point, value)`, `provided(point)` | Contributions to something another module runs, for example a `capture-source`. |
| `cli(flag, run)` | A command-line mode without a window; the flag is listed under `cli` in `module.json`. |
| `settings()`, `setting(key, default)`, `getKey(name)`, `onKey(fn)` | Settings and stored keys. |
| `send(channel, data)`, `notice(kind, text)`, `notify(title, text)` | To the window, a message in it, a message of the system. |
| `saveTarget`, `openTarget`, `htmlToPdf` | Save and open dialogs, PDF. |
| `analytics.call(operation, data)`, `scope(projectId)` | The analytics worker, and what it must know of a project. |
| `logger`, `version`, `testMode`, `memory()`, `userData()`, `flag(name)`, `window()`, `windowVisible()` | |

Events: `start`, `resume`, `quit`, `memory`, `info`, `summary` (fields for the start screen), `scope` (what the worker gets),
`project-opened`, `project-leaving` (awaited), `project-left`, `area-changed`, `capture-started`, `may-leave` and
`may-change-root` (return a text to object).

Services: `trafficmap` (ensureBase, analyse, crop), `roads` (match, of, auto), `wards` (load, newProject), `links` (analysisFor,
analysisArgs, prepared), `captures` (activeIn, status), `exports` (metaFor, attachLinks, linkFile), `traveltimes` (selection,
files, any), `snapshots` (runQa), `validation` (run).

## Working together in the window

The scripts of a module run after those of the core, in the order of `module.json`. After that the functions under `ui.start` run.

* `argus.<group>.<name>(…)` calls a command of any module. The names come from the `module.json` files.
* `A.bus.on(event, fn)`: `project`, `frames`, `time`, `view`, `figures`, `wards`, `contextReady`, `studyArea`, `settings`, `mode`,
  `playing`, `layout`, `capture`, `captures`.
* `A.S` is the state (open project, snapshots, chosen day and time). `A.figures.changed()` says that figures are out of date; the
  visible screen reads them again at the event `figures`.
* `A.kit` has tiles, tables, bars and legends, `A.filter` the filter bar, `A.settings.section({ … })` adds a section to the settings.
* `A.exports.section({ place, icon, title, view, items })` adds a section to the one Export button of the title bar. `items(anchor)` returns
  the entries of the menu, or a promise of them. It must work without its screen having been opened. Screens have no Export button of their own.
* A screen gets its element `#view-<id>` from the core; `views` in `module.json` gives label, icon, key and place in the rail.
* To offer something to other modules, set `A.<name>` and add the name with a stand-in to `core/ui/contracts.js`.
* The map of a snapshot comes from `trafficmap`: `A.mapPicture` (a view as a picture), `A.mapView` (the view with the whole study area),
  `A.mapLayer` (a layer for a Leaflet map) and `new A.MapViewer(element, …)` (a map to zoom and move).

Styles are in `ui/<id>.css`. A class that several modules use belongs in `core/css/app.css`.

## Working together in the analytics worker

`worker.js` exports functions by name: `module.exports = { analyse: data => … }`. `ctx.analytics.call('links/analyse', data)` runs
one. The file is loaded with its first call, so a broken one concerns only its own operations. The worker has no Electron.

## The picture of a snapshot

What is analysed and what is shown are two different things. All figures come from `traffic.png`; nothing is calculated from the
tiles for display.

| File | Content |
|---|---|
| `frames/<date>/<time>/traffic.png` | The tiles of the project's zoom in one picture, as delivered. **This is what is analysed.** It never changes. |
| `frames/<date>/<time>/view.bin` | Tiles for display: what the traffic layer adds to the base map, for every zoom level from up to two closer than that of the project up to the whole study area, in double resolution |
| `base/view/<generation>.bin` | The base map of the same tiles, shared by many snapshots |
| `frames/<date>/<time>/preview.jpg`, `marked.jpg`, `mask.png` | Small pictures for lists and reports, and the colours that were found |

`trafficmap/lib/maplevels.js` decides which tiles are needed, `lib/view.js` stores and reads them, `ui/mappicture.js` and
`ui/mapviewer.js` draw them. Base map and difference together are the tiles of the service, pixel by pixel; `npm run test:maps` checks this
on the screen. Snapshots without `view.bin` are shown from the analysed picture, and so is the zoom of the project where an area has more
than 500 tiles.

A round of a capture gets `room`: how long it may take (in ms) without making another round late. A source leaves out what is not
essential beyond that, as the traffic map does with the tiles for display.

## Adding a module

A complete example, `app/modules/signals/`:

`module.json`
```json
{
  "name": "Signals",
  "about": "Traffic signals of the study area",
  "order": 210,
  "needs": [],
  "uses": [],
  "views": [{ "id": "signals", "label": "Signals", "icon": "pin", "place": 95 }],
  "ui": { "scripts": ["ui/signals.js"], "styles": ["ui/signals.css"], "start": ["initSignals"] },
  "commands": { "signals.list(id)": "signals:list" },
  "events": {}
}
```

`main.js`
```js
'use strict';
/* Traffic signals of the study area. */
const P = require('../../core/lib/projects');

function register(ctx) {
  ctx.handle('signals:list', id => P.need(id).signals || []);
}
module.exports = { register };
```

`ui/signals.js`
```js
'use strict';
/* Signals screen. */
(function () {
  const { el, $, clear } = A;
  async function load() {
    const list = await argus.signals.list(A.S.project.id);
    clear($('#view-signals')).append(el('div.vhead', el('h1', 'Signals')), el('ul', list.map(s => el('li', s.name))));
  }
  A.initSignals = () => A.bus.on('view', v => { if (v === 'signals' && A.S.project) load(); });
})();
```

Then `npm run check:modules`, and tests in `test/unit/signals/`. Nothing else has to be changed: no list of modules exists anywhere.

## Working in a team

1. Argus needs a Git repository of its own, so that everyone has a branch and changes come together again. `git init` in the folder
   with this program starts one; `.gitignore` keeps installed components, keys and data of studies out of it. One file,
   `build/bin/win/ffmpeg.exe` (MP4 export on Windows), is just above the 100 MiB that GitHub accepts per file. Before the first commit, put it
   under Git LFS: `git lfs install`, then `git lfs track "*.exe"`.
2. Each person takes one or more modules. Because changes stay in their folder, branches do not touch the same files.
3. `app/core/` belongs to everybody. Agree on a change there first, and make it small and separate. Two files of the core are
   touched now and then: `core/ui/contracts.js` (something new for others) and `core/css/app.css` (a shared style).
4. Before the changes of a branch are brought together:
   ```
   npm run check:modules
   npm run test:module -- <module>
   node test/e2e/run-e2e-modules.js <module>
   ```
   and `npm test`, when a file in `core/` was changed.
5. When a fault appears, *Settings → Parts of the program* names the module, the file and the line.

## Tests

| Command | What it does |
|---|---|
| `npm run test:module -- links` | Unit tests of one module, and the rules for modules |
| `npm run test:unit` | All unit tests |
| `npm run test:integration` | The parts together in a real Electron process, with a simulated tile server |
| `npm run test:e2e` | Operates the real window, screen by screen |
| `npm run test:maps` | The look of the map: compares the screen with the tiles of the service, at every zoom and on every screen |
| `npm run test:modules` | Really breaks every module, once in the main process and once in the window, and checks that everything else works |
| `npm run check` | All files are there; the rules for modules are kept |
