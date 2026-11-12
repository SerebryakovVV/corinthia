# Development

## Screenshot preview

```sh
npm ci
npm run dev
```

Open `http://localhost:1420/tests/showcase.preview.html` for the real React interface with fictional, memory-only records. It never opens a database. Edits reset on reload, and book paths are illustrative; no book files are included.

This fixture is for screenshots and supports a subset of interactions. Column drag/drop, bulk deletion, and opening local files require the native app; saved paths also reset only when reloading rather than being reconciled after task deletion.

Append `?view=` with `columns`, `mindmap`, `repeating`, `history`, `calendar`, `deadlines`, `groups`, or `books` to open a particular feature. Data lives in `tests/showcaseData.js`; the showcase reuses the existing in-memory command fixture.

Documentation screenshots are in `docs/screenshots/`. Capture at a 1280 × 800 viewport with a 2× pixel scale and the Asia/Novosibirsk time zone. Columns, mindmap, and calendar use the full viewport; other images capture the sidebar. For completion history, navigate to the previous month to show a complete month of check-ins.

## Native app

Native development requires Node.js, Rust, and the Tauri prerequisites for your platform. This checkout currently uses Windows-specific SQLite paths in `src-tauri/src/lib.rs`: the debug build uses the repository's `db.db`, and the release build uses a database under the user's local app-data directory.

The existing database and its base schema must be present before starting the native app; startup migrates repeating tasks and groups but does not create the complete base schema. Review those paths and prepare a separate database for a fresh development setup. The screenshot preview above does not need any native setup.

With an existing development database configured:

```sh
npm run tauri dev
```

## Checks

```sh
npm test
npm run build
```

For SQLite persistence tests, run `cargo test --offline --lib` from `src-tauri`. These tests use their own test connections.

## Regression previews

With Vite running, the following pages exercise real handlers against memory-only data:

| Page under `/tests/` | Coverage and useful query parameters |
| --- | --- |
| `repeatingTasks.preview.html` | Scheduling, check-ins, editing, attachments, and navigation. `?failCompletion=1`; `?view=active&failText=1&failBook=1`; `?view=active&failAttachment=1`; `?view=search`; `?view=deadlines`. |
| `mindmap.preview.html` | Launching and editing the map. `?view=mindmap`; `single=1`; `deep=1`; `failLoad=1`; `failText=1`; `failBookPages=1`; `slowSave=1`. |
| `navigation.preview.html` | Selection, group drag/drop, deletion, cancellation, and save/refresh retry. Use its on-screen test buttons. |
| `deadlines.preview.html` | Deadline grouping, calendar, and navigation. `?test=1`; `?view=calendar`; `dense=1`; `empty=1`; `failDeadlineLoad=1`; `failSelection=1`; `slowSelection=1`. |
| `books.preview.html` | Book-to-task navigation. `?test=1`. |
| `groups.preview.html` | Inbox capture/editing/filing, group collapse, and memberships. `?test=1`; `empty=1`; `failInboxSave=1`; `failGroupSave=1`; `slowSave=1`; `failInboxLoad=1`; `failGroupLoad=1`. |

Combine additional parameters with `&`, for example `groups.preview.html?test=1&failInboxSave=1&slowSave=1`.
