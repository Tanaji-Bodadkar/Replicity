# ARGUS 2.8.0

Replicity ARGUS collects traffic data of a city at the times you choose: snapshots of the live-traffic map, and travel
times of your own road sections (subpaths) from Mapbox. It finds where and when roads are congested, shows what surrounds
each congested road, and explains how every figure was calculated. It is a desktop program for Windows and Linux.

## Quick start

| | Windows 10 / 11 | Linux |
|---|---|---|
| **1. Extract** the ZIP | Right-click it → *Extract All* | `unzip ARGUS-2.8.0.zip` |
| **2. Set up** (once) | Double-click `setup.bat` | `./setup.sh` |
| **3. Start** | *ARGUS* on the desktop or in the Start menu | *ARGUS* in the applications menu |

Nothing has to be installed beforehand: no Node.js, no programming tools. Setup downloads
about 170 MB, so it needs an internet connection and a few minutes.

**Contents:** [Requirements](#requirements) · [Windows](#install-on-windows) · [Linux](#install-on-linux) ·
[What setup does](#what-setup-does) · [Using ARGUS](#using-argus) · [Keys and online services](#keys-and-online-services) ·
[Your data](#where-your-data-is) · [Update, move, remove](#update-move-remove) · [MP4 export](#mp4-export) ·
[Troubleshooting](#troubleshooting) · [Start-up settings](#start-up-settings-argusenv) · [Developers](#for-developers)

## Requirements

| | |
|---|---|
| Windows | Windows 10 or 11, 64-bit. No administrator rights needed. |
| Linux | 64-bit, with a graphical desktop and glibc 2.28 or newer: Ubuntu 20.04+, Debian 11+, Fedora, RHEL / Rocky / Alma 8+, openSUSE, Arch, and systems based on them. Alpine Linux does not work. |
| Memory | 8 GB recommended. ARGUS uses smaller caches by itself on computers with less than 10 GB. |
| Disk | About 600 MB for the program, plus your projects. One snapshot of a 54 km² area at zoom 16 takes about 15 MB, of which 6 MB are only for the look of the map (*Settings → Look of the snapshots*). |
| Internet | For setup, and while capturing traffic. Stored results can be viewed offline, without the background map. |

`TEST_RESULTS.md` lists the systems this version was tested on.

## Install on Windows

1. Download the ZIP file, right-click it and choose **Extract All**. A short folder outside OneDrive is best, for
   example `C:\ARGUS`. Do not start anything from inside the ZIP window.
2. Open the extracted folder `ARGUS-2.8.0` and double-click **`setup.bat`**.
   If Windows shows *Windows protected your PC*, choose **More info → Run anyway**. This appears because the scripts
   are not digitally signed.
3. Wait for the line `ARGUS 2.8.0 is ready`, then press a key to close the window.
4. Start ARGUS with the **ARGUS** shortcut on the desktop or in the Start menu.
   A small window appears for a few seconds and closes by itself.

## Install on Linux

1. Extract the ZIP in the file manager, or in a terminal:
   ```sh
   unzip ARGUS-2.8.0.zip
   ```
2. Open a terminal in the extracted folder and run setup. Do not use `sudo`.
   ```sh
   cd ARGUS-2.8.0
   ./setup.sh
   ```
   If you see *Permission denied*, run `sh setup.sh` instead.
3. If system packages are missing, setup lists them, asks before installing them, and only then asks for your password.
4. Start ARGUS from the applications menu, or with `./start-argus.sh`.

Keep the folder where it is after setup: the shortcut points to it. If you move it, run setup again.

## What setup does

1. Checks that the computer is suitable and that the extracted files are complete.
2. Downloads its own copy of Node.js into the hidden folder `.runtime` and verifies its checksum. A Node.js that you
   already have is neither used nor changed.
3. Creates your settings folder with the optional file `argus.env`. An existing one is never overwritten.
4. Installs Electron and the libraries, in exactly the versions of the lock files, inside the ARGUS folder.
5. Linux: checks the system libraries and offers to install missing ones.
6. Tests that Electron runs, and looks for ffmpeg (MP4 export).
7. Creates the shortcut.

You can run it again at any time. It repairs what is missing and changes nothing else.

| Option | Effect |
|---|---|
| `--yes` | Answers yes to every question |
| `--no-shortcut` | Creates no shortcut |
| `--force` | Installs the components again even when they look complete |
| `--dev` | Also installs the tools for building the Windows installer |
| `--uninstall` | Removes the shortcut and the installed components, and keeps projects and settings |

To use an option on Windows, open the ARGUS folder, click the address bar, type `cmd`, press Enter, and type for
example `setup.bat --force`.

## Using ARGUS

A project is one study area.

1. Choose **New project**. Give it a name, then search for the city and draw the area, or choose a boundary file, or a
   table with the start and end coordinates of your subpaths.
2. **Next: Start Capture** leads through the collection of data: what is collected (*Mapbox travel times* or *Traffic map
   snapshots*), when (*Start immediately*, *Schedule for later* or *Recurring capture* with dates, weekdays and time
   windows) and for which subpaths. The last step shows the number of rounds and requests before anything starts.
   **Create project** makes the project without a capture; you can start one at any time on **Capture**.
3. Wait until the strip above the screen disappears: the road network is then ready. The public servers can take
   several minutes; keep ARGUS open meanwhile.
4. Leave the computer on, awake and online. With *Keep capturing in the background* on, you can close the window.
   **Capture** shows the status, the last and the next collection, and buttons to pause, resume, stop or change a capture.
5. Look at the results. **Travel times** shows travel time, delay, speed and reliability per subpath and route. Dashboard,
   Network, Spatial, Hotspots, Wards and Links show the congestion on the traffic map. **Network** shows a snapshot as Google Maps
   showed it at that time, at every zoom; *Compare on Google Maps* opens the same place there, with the traffic of now.
6. The sign ⓘ beside a figure explains it: what it means, how it was calculated with the present values, and its limits.
7. **Export** in the title bar lists the sections of Argus; choose one, then what to save from it: Excel, CSV, GeoJSON and MP4 files,
   the travel times, the study boundary as KML, or the Dashboard as a PDF report.

Past traffic cannot be downloaded, so start capturing before the period you want to study.
The full manual is in the program: press **F1**.

## Keys and online services

ARGUS works without any key. Keys are only needed for these services, and are entered in **Settings** in ARGUS:

| Key | Needed for | Where to get it |
|---|---|---|
| Mapbox access token | Travel times of subpaths. Requests are billed to your Mapbox account; the Start Capture window shows their number beforehand. | <https://console.mapbox.com/account/access-tokens/> |
| TomTom | Traffic map snapshots from TomTom instead of Google | <https://developer.tomtom.com> |
| Google Gemini | Questions in your own words in *Ask Argus*, as an alternative to Anthropic. Some models work with a free key; Google may then use what is sent to improve its products. | <https://aistudio.google.com/apikey> |
| Anthropic | Free questions in *Ask Argus*. Each one is billed to your Anthropic account. Without a key, *Ask Argus* answers the questions listed in the manual on your computer. | <https://console.anthropic.com> |

Keys are stored encrypted for your user account (Windows data protection; on Linux the system keyring). On Linux
without a keyring they are only obfuscated, and Settings says so.

| Service | Used for |
|---|---|
| Google Maps traffic layer (default) or TomTom Traffic Flow | Traffic map snapshots |
| Mapbox Directions | Travel times: sends the start and end coordinates of the subpaths |
| OpenStreetMap: Overpass, Nominatim or Photon, map tiles | Road network, place search, background map |
| ESA WorldCover | Land cover |
| Gemini API or Anthropic API (optional) | *Ask Argus*: sends your question and a text summary of the project (figures of the snapshots and travel times, names and positions of roads and junctions), no images |

> **Licence of the traffic source.** Google's terms do not allow automated capture or storage of its map tiles. Use that
> source only for internal research and evaluation, and switch to a licensed one such as TomTom before commercial use.
> The manual (F1) lists the terms of every source.

## Where your data is

Nothing you create is stored in the ARGUS folder, so updating, reinstalling or deleting it does not touch your work.

| | Windows | Linux |
|---|---|---|
| Projects | `Documents\Replicity Argus\Projects` | `~/Documents/Replicity Argus/Projects` |
| Settings, keys, `argus.env` | `%APPDATA%\Replicity Argus` | `~/.config/Replicity Argus` |
| Logs | `%APPDATA%\Replicity Argus\logs` | `~/.config/Replicity Argus/logs` |
| Exports | The folder you choose when saving | The folder you choose when saving |

The Projects screen shows the projects folder in use; it can be changed in Settings. Your Documents folder may have
another name or be inside OneDrive. To open `%APPDATA%`, type it into the address bar of the file explorer.

The Windows installer version of ARGUS uses the same folders, so both show the same projects. Only one can run at a time.

## Update, move, remove

**Update:** end ARGUS, extract the new ZIP into a new folder, and run its setup. The shortcut then opens the new version, and your
projects, settings and captures are there. Afterwards you can delete the old folder. While captures are active, ARGUS goes on in the system tray
after its window is closed: right-click the icon there → *Quit*. Rounds that are due until the new version runs are missed.

**Move to another computer:** install ARGUS there and copy the projects folder. To move a single project instead, choose
**Export** → *Whole project* → *Complete project data* and tick **Include the whole project folder**. Without that tick the snapshots, travel-time
readings and captures stay behind. On the other computer, open the ZIP with *Import project archive…* on the Projects screen.
Enter keys again: they are encrypted for one user account and cannot be copied.

**Remove:** run `setup.bat --uninstall` or `./setup.sh --uninstall`, then delete the ARGUS folder. Projects, settings
and logs stay in the folders listed above; delete those yourself only if you no longer need them.
The files that setup downloaded also stay, about 120 MB, so that a new installation is quicker. If no other program uses
them, you can delete them: `~/.npm` and `~/.cache/electron` on Linux, `npm-cache` and `electron` in `%LOCALAPPDATA%` on Windows.

## MP4 export

The time-lapse video needs the program ffmpeg. Everything else works without it.

* **Windows:** included in the package.
* **Linux:** setup offers to install it from your distribution. By hand: `sudo apt install ffmpeg` (Ubuntu, Debian),
  `sudo dnf install ffmpeg-free` (Fedora; RHEL, Rocky and Alma need the EPEL repository), `sudo pacman -S ffmpeg` (Arch),
  `sudo zypper install ffmpeg` (openSUSE).
* **Another ffmpeg:** choose it in Settings → Video export.

## Troubleshooting

Running setup again repairs most problems. To see the messages of ARGUS while it runs, start it with
`start-argus.bat --foreground` or `./start-argus.sh --foreground`.

### Windows

| Problem | Solution |
|---|---|
| *Windows protected your PC* | **More info → Run anyway**. The scripts are not signed. |
| Windows blocks `setup.bat` without offering *Run anyway* | Delete the extracted folder. Right-click the ZIP → **Properties** → tick **Unblock** → OK, and extract it again. |
| *ARGUS has to be extracted first* | `setup.bat` was started inside the ZIP. Use **Extract All** and start it in the extracted folder. |
| PowerShell or scripts are blocked by your organisation | Ask your IT department, or use the Windows installer of ARGUS. |
| Errors with `EPERM`, `EBUSY` or *access denied* | Close ARGUS, also in the system tray, and run setup again. A virus scanner can cause this too: wait a minute first. |
| Errors with `ENOENT` or *path too long* | Move the folder to a short path such as `C:\ARGUS` and run setup again. |

### Linux

| Problem | Solution |
|---|---|
| *Permission denied* for `./setup.sh` | Run `sh setup.sh`. |
| *Programs cannot run from this folder* | The drive (USB, network) does not allow programs. Move ARGUS to your home folder. |
| *System libraries are missing* | Install the packages that setup names, then run setup again. |
| No icon in the system tray (GNOME) | GNOME has no tray without the *AppIndicator* extension. Captures continue; open ARGUS again from the applications menu. |
| Settings warns that keys are only obfuscated | Install and unlock a keyring (GNOME Keyring or KDE Wallet), then enter the key again. |

On Ubuntu 23.10 and newer, a system rule blocks the browser sandbox that Electron uses, so ARGUS starts without this extra
protection. It shows only its own pages, plus map images from the internet. To switch the sandbox on, run these commands in the
ARGUS folder (again after an update):

```sh
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

### Both

| Problem | Solution |
|---|---|
| Setup cannot download | `nodejs.org`, `registry.npmjs.org` and `github.com` must be reachable. Setup retries by itself; if it still gives up, check the connection and run it again. The large Electron download then continues where it stopped. |
| Network with a proxy | Set it before setup. Linux: `export HTTPS_PROXY=http://server:port`. Windows: `set HTTPS_PROXY=http://server:port`, then start `setup.bat` in the same window. In ARGUS itself, traffic pictures and Mapbox use the proxy of the system, but the road network, place search and *Ask Argus* connect directly. |
| *This copy of ARGUS is incomplete* | Files are missing. Download the ZIP again and extract all of it into a new folder. |
| *ARGUS was updated* | Run setup once in the new folder. |
| *Replicity Argus … is still running* | Only one version can run at a time, because all versions share the settings and projects. Right-click the ARGUS icon in the system tray → *Quit* (without a tray icon: pause the captures and close the window), then start the new version. |
| *… is not working* on one screen | Only this part has a fault; everything else goes on. *Settings → Parts of the program* names the cause, the file and the line. Run setup again; if that does not help, send this information with `argus.log`. |
| Snapshots look different from Google Maps | Google Maps shows the traffic of now, a snapshot that of its own time. Snapshots taken before 2.8.0, or with the tiles for display switched off, have only the analysed picture, which becomes blurred when it is made larger or smaller. |
| Blank window, flickering, or ARGUS closes at once | Turn off *Use graphics hardware acceleration* in Settings and restart ARGUS. If you cannot get there, remove the `#` before `ARGUS_DISABLE_GPU=1` in `argus.env` (next section). |
| The road network takes long or fails | The public servers are busy. ARGUS tries again by itself; keep it open. A smaller area is faster. |
| Gaps in the captures | The computer was asleep, off or offline. Missed and failed rounds are listed with the reason in the history of the capture; they cannot be added later. |
| A Mapbox capture has the status *Failed* | Its card says why: the token was refused, or the request limit is used up. All readings are kept. Correct the cause and press **Go on**. |
| *The projects folder cannot be reached* | Your projects are on a drive that is not connected, or their folder was moved. Connect the drive, and ARGUS shows them again by itself; or choose the new place of the folder in Settings. Captures go on when the folder is back. |

When asking for help, send `argus.log` and `launcher.log` from the logs folder. ARGUS does not write API keys to them.

## Start-up settings (argus.env)

`argus.env` in your settings folder is optional. Setup creates it with every line switched off; remove the `#` in front
of a line to use it, and restart ARGUS.

| Setting | Effect |
|---|---|
| `ARGUS_DISABLE_GPU=1` | Draws without the graphics card |
| `ARGUS_FFMPEG=…` | Full path of the ffmpeg program to use |
| `ARGUS_MAPBOX_ACCESS_TOKEN=…`, `ARGUS_TOMTOM_API_KEY=…`, `ARGUS_ANTHROPIC_API_KEY=…`, `ARGUS_GEMINI_API_KEY=…` | Keys as plain text, used instead of those in Settings |
| `ARGUS_OVERPASS_URL=…` | Your own Overpass server for the road network |
| `ARGUS_SANDBOX=1`, `ARGUS_NO_SANDBOX=1` | Linux: forces the browser sandbox on or off |
| `HTTPS_PROXY=…` | Proxy for the downloads of setup |
| `ELECTRON_MIRROR=…` | Another download address for Electron when github.com is blocked, for example the server of your organisation. The checksum is still verified. |

Environment variables with the same names work as well, and take precedence.

## For developers

| Path | Content |
|---|---|
| `app/core/` | What all parts share: start of the modules, window, settings, projects, common calculations |
| `app/modules/<module>/` | The 20 modules, for example `trafficmap`, `captures`, `links`. Each has its own work in the background, screens, styles and commands. |
| `scripts/` | Setup, start, packaging and test launchers |
| `test/`, `docs/` | Tests and documentation |
| `build/`, `electron-builder.yml` | ffmpeg for Windows, licences, and the configuration of the Windows installer |

With Node.js 20 or newer installed, after `./setup.sh --dev` or `setup.bat --dev`:

```sh
npm run check       # is the source complete, and are the rules between the modules kept?
npm test            # unit and integration tests
npm run test:module -- links   # the tests of one module
npm run test:e2e    # end-to-end tests in the real window
npm run test:modules           # breaks each module and checks that the others go on
npm run package     # the ZIP for users: dist/ARGUS-<version>.zip
npm run dist:win    # the Windows installer
```

**Working in a team:** each person takes one or more modules and changes only their folders. A module that does not work is switched off
alone. `docs/ARCHITECTURE.md` has the rules, what modules offer each other, and a complete example of a new one.

The end-to-end tests open windows on the screen, with temporary folders. A window that is closed by hand makes its test
fail; on Linux `xvfb-run -a npm run test:e2e` keeps the windows off the screen (package `xvfb`).

`npm run package` stops when a file is missing, and leaves out `lucknow/` (data of a real study), `Mapbox_Script/`
(it can hold an access token) and `tomtom Screenshots/`. For a new
version, change the number in `package.json` and `app/package.json`, and in this file.

What changed in each version is in `CHANGELOG.md`; known limits are in `KNOWN_LIMITATIONS.md`. The errors
found and corrected in 2.7.0, with cause and check, are in `docs/BUG_REPORT_2.7.0.md`. How travel times are
collected and calculated is in `docs/TRAVEL_TIMES.md`. ffmpeg is included under the
GNU GPL v3 (`build/licenses/`).
