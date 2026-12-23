# QA KPI Command Center

A leadership scorecard for **Raul Barrios**, QA Manager and quality engineering leader. It shows whether the quality system is on track, and the department goals behind the numbers.

The figures are **mock data** for a hiring review. They are not a live quality system and they are not a customer's production metrics.

Static demo (GitHub Pages, read-only):

https://raulbarrios23-git.github.io/qa-kpi-command-center/

Companion dashboard: [Production Defect Leakage, 2026](https://raulbarrios23-git.github.io/defect-leakage-dashboard/).

![Desktop scorecard](screenshots/desktop-scorecard.png)

![KPI detail](screenshots/desktop-drawer.png)

![Department goals](screenshots/desktop-goals.png)

![Admin](screenshots/desktop-admin.png)

![Phone scorecard](screenshots/mobile-scorecard.png)

![Phone KPI detail](screenshots/mobile-drawer.png)

![Phone department goals](screenshots/mobile-goals.png)

![Phone admin](screenshots/mobile-admin.png)

## What a reviewer can do

- Filter the scorecard by year (2026 or 2027), quarter, and KPI category (Quality, Velocity, Automation, Process). The summary sentence, cards, sparklines, and table follow the filter.
- Open a KPI. The drawer shows the monthly trend, the annual target, the baseline, notes, and the department goals linked to that KPI.
- Open **Department goals**. Each goal has an owner, dates, a status the owner set, percent progress, milestones, and the current calculated status of any linked KPIs.
- Use **Admin** on the hosted app to add or edit KPIs, enter monthly actuals, set next year's targets, update goals, add a year, and import or export JSON.

Color is never the only cue. On track, at risk, off track, done, not started, and no data each use an icon and a label. Orange is only the selected filter, the open KPI, or the primary action.

Status compares the latest actual in the selected period with the **annual** target:

- Higher is better: on track at or above the target. Within 15% below it is at risk.
- Lower is better: on track at or below the target. Within 15% above it is at risk.
- A target of 0 has no relative width, so the at-risk band is 0.15 in the KPI's unit.
- A blank month is missing. Zero is a real actual. A period with no actuals is "No data", not off track.
- Progress is how far the current value has moved from the baseline toward the annual target, clamped from 0 to 100. Missing baseline, target, or actual leaves progress blank.

Goal status is separate. It is the owner's judgment (Not started, On track, At risk, Off track, Done). Linked KPI chips show the calculated KPI status for that goal's year.

The 2026 story closes under the escape-rate target and short on flakes, detection time, and traceability. 2027 is a plan year: targets are set and actuals are blank.

## Architecture

```text
Browser
  Scorecard, Department goals, Admin   React, hash routes
        |
        |  /api when a Node server is present
        v
Node server (src/server)
  writes: Grok Build identity when hosted, local dev viewer otherwise
  store: Postgres if DATABASE_URL is set, otherwise data/scorecard.json
        ^
        |  seed when the store is empty
config/kpis.json

Static GitHub Pages
  docs/ from Vite, reads docs/config/kpis.json
  Admin explains how to edit; it does not save
```

GitHub Pages serves the **`docs/` folder on the `main` branch**. The site root is `docs/index.html`, with the seed copied to `docs/config/kpis.json`. Vite writes both when you run `npm run build`.

The hosted Grok Build app is the same UI plus the API. `cursor-app.json` asks for Postgres, and `migrations/001_init.sql` creates `scorecard_document` and `app_access`. On an empty database the server loads `config/kpis.json`. Later saves stay in Postgres. Restarting does not reseed a database that already has a document.

There is no password in this repo. When `CURSOR_APP_ID` or `VERCEL` is set, writes require a Grok Build identity token (`x-cursor-identity-v2` or `x-cursor-identity`), verified against the platform issuer. Only the signed-in owner account can save. An API key owned by that account can save after the owner has claimed the scorecard. Anonymous visitors can read. Locally, with neither variable set, the server allows writes so you can try Admin, and it says so on the page.

## Data model

`config/kpis.json` is the whole document. `config/scorecard.schema.json` is the JSON Schema (draft 2020-12).

| Field | Meaning |
| --- | --- |
| `meta` | Title, owner, introduction, as-of date, companion link, and reporting years |
| `kpis[]` | Name, category, owner, unit, direction (`higher` or `lower`), decimals, definition, notes |
| `kpis[].series["2026"]` | `baseline`, `target`, and `actuals` (12 months, January through December) |
| `goals[]` | Department goal: year, title, description, category, owner, start, due, status, progress, `kpiIds`, `keyResults` |

KPI categories are Quality, Velocity, Automation, and Process. Goal categories add People/Team and Compliance. A blank month is `null`. Do not use `0` for "not reported".

Colleague names other than Raul Barrios are illustrative roles in the mock story.

## Update KPIs and goals for next year

### In Admin (hosted app, or `npm start` locally)

1. Open **Admin → Years and data** and add the year. Every KPI gets twelve blank months. Existing goals stay on their own year.
2. Open **Admin → KPIs**. For each KPI, choose the new year, set the baseline (usually last year's close) and the target, and save. During the year, type each month's actual. Leave future months blank.
3. Open **Admin → Department goals**. Add that year's goals, link the KPIs they should move, and update status, progress, and key results as the year goes on.
4. Use **Export JSON** for a backup. **Import and replace** loads a whole document. **Restore seed file** puts back the `config/kpis.json` shipped with that deployment. None of these clear the signed-in editor.

### By editing the seed file

1. Edit `config/kpis.json`.
2. Add the year to `meta.years`.
3. Add a `series` entry on every KPI with `baseline`, `target`, and twelve `actuals`.
4. Add objects to `goals` for that year.
5. Run `npm test` and `npm run build`.
6. Commit `config/kpis.json` and `docs/`.

On a hosted app that already has data, importing the JSON in Admin is what updates the database. An empty database loads this file on its own.

## Run locally

Node 22 or newer.

```bash
npm install
npm run dev
```

The API listens on port 8787 and Vite on port 5173. Edits are stored in `data/scorecard.json` (gitignored).

Production-style server, including the static files:

```bash
npm run build
npm start
```

`npm start` listens on `PORT` (8787 if unset). Set `DATABASE_URL` to use Postgres instead of the file. Set `SEED_PATH` or `DATA_DIR` only if those files live somewhere else.

## Tests

```bash
npm test
```

That runs the KPI math (direction, the 15% band, a zero target, progress, empty months, and a real zero) and the API (CRUD, years, import/export, file persistence, and signed-in write protection).

```bash
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser test clicks every year, quarter, and category, opens the KPI drawer, filters department goals, and exercises add, edit, and remove in Admin. It also loads the built site with the API blocked, which is the static-demo path.

`npm run check` is the TypeScript compile. `npm run verify` runs the typecheck, unit tests, production build, and browser tests.

Footer on every page: **Built by Raul Barrios · QA Leadership · Mock data**.
