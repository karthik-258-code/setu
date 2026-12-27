# Setu · సేతు

**Find the learning gap before the lesson starts.**

Setu is an offline-first learning system for Classes 6–10. A short Readiness Check traces mistakes through a prerequisite graph. Students get a path that fits what they know; teachers get a Gap Map and choose what to do next.

**First release:** Class 8 Mathematics, *Linear Equations in One Variable*, in English and Telugu.

[Open the live app](https://setu-3vfo.onrender.com) · [Watch the six-minute walkthrough](docs/DEMO_SCRIPT.md) · [Read the architecture](docs/ARCHITECTURE.md)

## Try the seeded demo

The in-browser demo needs no database. You need Node 22.12 or newer and pnpm 9 (`corepack enable`). From the repository root:

```bash
pnpm install
pnpm content:pack
pnpm --filter @setu/web dev
```

Open [http://localhost:5173/demo](http://localhost:5173/demo). It loads a seeded Class 8B with Anjali, Ravi and 44 synthetic students, then opens the teacher Gap Map.

| Account | Sign-in |
|---|---|
| Teacher | `teacher@demo.setu.app` / `setu-demo` (or open `/demo`) |
| Anjali | `DEMO8B`, roll `1`, PIN `1111` |
| Ravi | `DEMO8B`, roll `2`, PIN `2222` |
| Class 8B, rolls 3–46 | PIN is `3000 + roll number` (roll 3: `3003`) |

### Demo mode and the live database

These are two different data sets:

| Mode | What you see |
|---|---|
| Local `/demo` | 46 students with generated learning history. Runs in the browser without an API or database. |
| API-backed app | Students and classrooms are stored in Postgres. Progress appears as students use the app. Class 8B starts with its chapter launched; Class 9A needs a teacher to launch a chapter first. |

The live database seed creates the roster, but does not create learning history for every student. Empty progress cells mean that student has not sent activity yet. The hosted API runs on free plans: it sleeps when idle, and the free database expires after 30 days, so sign-in on the live app may be unavailable. `/demo` always works.

## Screenshots

Teacher workflow screenshots are in [docs/wireframes](docs/wireframes/).

| Gap Map | Evidence drawer |
|---|---|
| ![Classroom Gap Map](docs/wireframes/screenshots/gapmap.png) | ![Evidence for a student's answer](docs/wireframes/screenshots/evidence.png) |

| Group recommendations | Chapter launch |
|---|---|
| ![Student groups and actions](docs/wireframes/screenshots/groups.png) | ![Choose a chapter and prerequisites](docs/wireframes/screenshots/launch.png) |

| Weekly view | Re-check confirmation |
|---|---|
| ![Weekly classroom activity](docs/wireframes/screenshots/weekly.png) | ![Confirmation that re-checks were scheduled](docs/wireframes/screenshots/mark-taught.png) |

## What Setu does

- **For students:** readiness check, bilingual Learn resources, guided Solve with hints, Test, mastery and re-checks.
- **For teachers:** classroom Gap Map with evidence, suggested groups, paper entry, chapter launch, student actions and weekly progress.
- **Offline-first:** the student PWA stores events on the device and syncs when connected.
- **Safe sign-in on shared phones:** after five wrong tries an account must wait before the next one, and signing out removes the teacher's access from the device.
- **One learning engine:** the same TypeScript engine powers the app, API and simulation.

## Evaluation

The simulation uses 1,000 rule-based learners. These numbers are simulated—not classroom results.

| Planted gaps | Recall | Precision | Gap Map root cause | Median questions |
|---|---:|---:|---:|---:|
| Single | 85.0% | 68.6% | 49.8% | 12 |
| Double | 79.0% | 81.4% | 61.4% | 12 |

See the full [evaluation report](docs/EVALUATION.md) and [known decisions and limits](docs/DECISIONS.md). The Telugu content has been reviewed and approved by the project owner.

## Develop

On Windows, clone into a short path such as `C:\code\setu`; the install can fail in a very long one.

```bash
pnpm install
pnpm content:validate
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

To run the API locally, start Postgres with `docker compose up -d`, then run `pnpm dev`. See [deployment notes](docs/DEPLOYMENT.md) for the API-backed setup.

### Browser and Phase 7 validation

The normal `pnpm test` command runs the Vitest suites. For a real-browser check of the built PWA, install Chromium once and run:

```bash
pnpm --filter @setu/web exec playwright install chromium
pnpm test:e2e
```

`pnpm test:e2e` rebuilds the content packs and production web app, starts a local preview, then uses Playwright Chromium. The Gap Map browser tests expand the demo roster to 120 students at desktop and 390-pixel mobile-sized viewports, checking actual row layout, bounded rendered rows, scrolling to the last student and removal of off-screen rows.

The pyBKT and translation-drafter scripts in `sim/` have their own Python tests. The browser tests do not cover Android WebView or offline service-worker behaviour.

Phase 7 status and validation:

- The pyBKT fit and its input/parameter tests run on synthetic data only; the estimates are not classroom evidence.
- Telugu content was reviewed and approved by the project owner. The IndicTrans2 drafter's six Python tests cover review-queue generation; model inference itself was not run because no local checkpoint or optional model dependencies are installed.
- `pnpm cap:sync` verifies Capacitor web-asset synchronization. Native Android APK packaging remains **unverified**: Gradle 8.11.1 failed under the installed Java 25 (`Unsupported class file major version 69`), and no Android SDK is configured.

## Project map

```text
apps/web          React + Vite student and teacher PWA
apps/api          Fastify API, Prisma and PostgreSQL
packages/engine   Pure TypeScript learning and readiness engine
packages/content  Concept graphs, bilingual questions, resources and pack builder
packages/shared   API types and client interface
docs/             Architecture, decisions, evaluation and demo materials
```

## Further reading

| Document | Purpose |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Engine, content, data model and API |
| [Build plan](docs/BUILD_PLAN.md) | Completed phases and optional stretch work |
| [Decisions](docs/DECISIONS.md) | Product and technical choices, known limits |
| [Demo script](docs/DEMO_SCRIPT.md) | Six-minute walkthrough |
| [Presenter guide](docs/PRESENTER_GUIDE.md) | Setup and presentation notes |
| [Deployment](docs/DEPLOYMENT.md) | Hosting, database, onboarding and support |
| [Scaling](docs/SCALING.md) | Adding chapters, languages, boards and subjects |
| [Wireframes](docs/wireframes/) | Teacher workflows and classroom routine |

## Team

Karthik Chiluveru · Code Kernel '26, X-Kernel, GRIET, with Canvas Classes.
