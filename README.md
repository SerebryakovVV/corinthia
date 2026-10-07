# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

## Repeating tasks

Create a schedule using the **Repeating task** option when adding a task, or
**Add repeating schedule** in the active task view. Select a name, start date,
and weekdays. Each schedule has its own weekly history in the repeating-tasks tab.
The up/down controls slide the week row between the start week and the current week.
Click a scheduled day through today to complete it or undo its completion.

The existing SQLite tables are used without migrations, including the
`repeating_tast_id` column spelling. Weekdays are digits `1`–`7` (Monday–Sunday),
so `356` means Wednesday, Friday, and Saturday. Dates use Unix seconds, following
the app's existing convention, and are compared as local calendar days.
New dates are stored at local midnight; existing history timestamps anywhere
within the same local day count as a match.

## Verification

Run `npm test` for calendar and week-boundary tests, `npm run build` for the frontend,
and `cargo test --offline --lib` from `src-tauri` for SQLite persistence tests.

With `npm run dev` running, open `/tests/repeatingTasks.preview.html` for a browser
fixture covering all four day states, per-task navigation, and schedule creation.
Append `?failCompletion=1` to simulate one failed save and verify recovery.
This fixture uses memory-only test data and does not access the application database.
