# Lucky Staff Member

The staff party prize draw: a real-time 3D slot machine (Next.js, React Three Fiber, GSAP) whose
name reel stops on a winner drawn fairly by the local server.

It runs on the presentation computer, or on Railway behind a password (see "Deploying to Railway").
The guest workbook, the winners and the backups stay in a private data folder (`data/` here, a
Railway volume there), which is never served to the browser, never built into the page and never
committed to Git.

## Running it on the evening

```
npm install        # once
npm run build      # once, and after any code change
npm start          # then open http://127.0.0.1:3000
```

`npm start` only listens on this computer (`127.0.0.1`) unless it runs on Railway. No internet connection is needed: the font,
the 3D models and the sounds are all part of the app.

Controls:

- **Space** or **Enter**, a click on the lever knob, or dragging the lever down: draw.
- **Escape**: close the winner or the guest list. **M**: sound on or off. In full screen, hold
  Escape to leave it (a short press only closes things, so it cannot end full screen by accident).
- **Full screen** and **Guest list** are in the bottom-right corner.

If the computer is slow, the app lowers its own quality between draws: first the far background
objects, then the resolution, then the glow. To start lower straight away, open
`http://127.0.0.1:3000/?quality=3` (0 is the best, 5 the lightest).

## The guest workbook

Put exactly one `.xlsx` file in `data/` (see `data/` in `.gitignore`). The format is the organisers'
workbook: one sheet per casino (ICT, ACT, GCT, GCD, Administration), a header row with
"Name Surname", "Department" and one column per date written `16.12.2026`, and ✅ where a guest
comes. Repeated names on the same date are counted once.

Check it before the evening:

```
npm run check-data
```

It prints only the number of guests per date and exits with an error if they differ from the
expected 185 (16 Dec), 203 (17 Dec) and 59 (18 Dec). These numbers are never shown on the main
screen; the Guest list panel shows them.

A workbook can also be uploaded from the Guest list panel (Data and backup). It replaces the guest
lists. Winners are kept and stay out of the draw.

### Participant rules

`data/participant-rules.json` (private, next to the workbook) holds the organisers' standing
decisions: departments and people who never take part, and names to show differently. They apply
to every list the app reads (the workbook, an uploaded workbook, an imported backup, a guest added
by hand), so an excluded person can never return to a draw. Names live in this file, never in the
source code.

```json
{ "excludedDepartments": ["Executive Board"], "excludedNames": ["…"], "renames": { "Long Name": "Short Name" } }
```

## The draw

- The winner is drawn on the server with `crypto.randomInt` among the guests still in the draw for
  the chosen date, and recorded **before** the reel moves. The reel is then told where to stop; it
  never decides anything.
- One draw at a time: the lever only works when the machine is idle, the server serializes all
  changes, and a repeated request (for example after a network retry) returns the same winner
  instead of drawing again.
- A winner leaves that date's draw at once and cannot be drawn again on that date until its
  winners are cleared. Dates are independent: each has its own list and its own winners.
- **Clear winners** (Guest list → Winners) asks for confirmation, clears that date's winner history
  and puts those winners back into its draw, once each. People removed by hand and excluded
  people are never brought back by it.
- **Restore to the workbook** (Data and backup) brings back the people removed by hand on that
  date; winners stay out until the winners are cleared.

## Data, history and backups

- `data/state.json` holds the current lists, the winners and who was removed by hand, per date. It is written atomically.
- Before every change that removes information (clearing winners, restoring a list, uploading a
  workbook, importing), the previous state is copied to `data/backups/` (the last 60 are kept).
- Winner history is never reset automatically. If the workbook in `data/` changes, the lists are
  rebuilt from it and the winners are kept (a backup is taken first).
- **Download a backup** (Guest list → Data and backup) saves everything as one JSON file;
  **Import a backup** shows what would change and asks before applying. Imports merge winners,
  never replace them.

### Bringing over the previous single-page version

The previous version kept its history in the browser's storage for that HTML file, which this app
cannot read (a different origin). To move it:

1. In the browser where the old page was used, open `tools/export-previous-version.html`
   (double-click it; it works offline and sends nothing anywhere).
2. Save the file it offers (`lucky-staff-previous-version.json`).
3. Here: Guest list → Data and backup → Import a backup, check the preview, then Import.

## Deploying to Railway

Railway runs `npm run build` and `npm start` (see `railway.json`). `npm start` notices Railway and
listens on `0.0.0.0` and the port Railway assigns in `PORT`.

1. **Volume** (service → Settings → Volumes → Add volume): mount path `/data`. Railway then sets
   `RAILWAY_VOLUME_MOUNT_PATH`, and the app keeps `state.json` and its backups there, so winners and
   list changes survive restarts and redeploys. Without a volume the app refuses to show or change
   any data. Keep the service at one replica: the draw queue is in one process.
2. **Variables** (service → Variables):

   | Variable | Value |
   | --- | --- |
   | `APP_PASSWORD` | the password for the page, at least 10 characters |
   | `SESSION_SECRET` | at least 32 random characters, e.g. `openssl rand -base64 48` |
   | `PARTICIPANT_RULES` | the content of `data/participant-rules.json`, on one line |

   Without `APP_PASSWORD` and `SESSION_SECRET` a Railway deployment shows nothing.
   Changing `SESSION_SECRET` signs everyone out.
3. **Health check**: `/api/health` (set in `railway.json`). It says only `{"ok":true}`.
4. **Guest workbook**: it is never in the repository. After the first deploy, open the site, sign in,
   then Guest list → Data and backup → **Upload a workbook**. The lists are kept on the volume.
   To move the winners recorded on this computer, download a backup here and import it there
   (Data and backup → Import a backup).

## Privacy

- Every page and every data endpoint needs a session: on Railway, the password (a signed,
  HttpOnly cookie for 12 hours; repeated wrong passwords from one address are refused for 15
  minutes); on this computer without `APP_PASSWORD`, a request to `localhost`/`127.0.0.1`.
  Only this app's own pages may send requests; other websites open in the same browser cannot read
  or change anything.
- `data/`, Excel files, exports and backups are ignored by Git (`.gitignore`). Do not commit or
  upload them.
- For tests, point the server at a folder of invented data, for example in PowerShell:
  `$env:LUCKY_DATA_DIR="C:\path\to\test-data"; npm start`. The real `data/` folder and its winner
  history are then not touched.

## Development

```
npm run dev        # http://127.0.0.1:3000
npm run typecheck
npm run lint
npm run build
```

Code layout:

- `src/app/api/*`: local API routes (state, draw, guests, settings, winners, workbook, backup).
- `src/lib/server/*`: workbook parsing (ExcelJS), validation, persistence and the draw.
- `src/components/scene`: canvas, camera, lights, post-processing, adaptive quality.
- `src/components/machine`: the cabinet geometry and materials; `environment`: room, dice,
  coins and chips; `reel`: the HTML name reel laid over the machine's window.
- `src/components/animations`: the director (entrance, lever, spin, landing, winner).
- `src/components/ui`, `src/components/winner`: the page around the scene.
- `src/store`: page state (Zustand). Per-frame motion lives outside React.

The typeface is Manrope (SIL Open Font License, `src/fonts/OFL-Manrope.txt`), bundled locally.
