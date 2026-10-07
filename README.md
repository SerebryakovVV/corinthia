# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

## Repeating tasks

Create a schedule using the **Repeating task** option when adding a task, or
**Add repeating schedule** in the active task view. Select a name and weekdays;
the start date is automatically the local date when saved. Each schedule has its
own weekly history in the repeating-tasks tab. Click its name to open the attached
task and its full path in the columns.
The up/down controls slide the week row between the start week and the current week.
Click a scheduled day through today to complete it or undo its completion.

The existing SQLite tables are used without migrations, including the
`repeating_tast_id` column spelling. Weekdays are digits `1`–`7` (Monday–Sunday),
so `356` means Wednesday, Friday, and Saturday. Dates use Unix seconds, following
the app's existing convention, and are compared as local calendar days.
New dates are stored at local midnight; existing history timestamps anywhere
within the same local day count as a match.

The add-task and active-task screens share styled book, deadline, and repeating
schedule fields. Books and deadlines can also be attached after task creation.
Click a task's name or description to edit it; leaving the field saves it.
Enter saves the name, Ctrl+Enter saves a multiline description, and Escape cancels.
Tasks can have one deadline, one repeating schedule, and multiple books. Use the
trash buttons in the active task view to remove attachments; book files stay on
disk, while removing a schedule also removes its completion history. Click a
book's name to rename it, or a schedule's weekday summary to change its active
days. Weekday changes retain existing completion records and the start date.
Selecting a task from search, deadlines, or repeating schedules reveals its full
path in the columns.

## Verification

Run `npm test` for calendar and week-boundary tests, `npm run build` for the frontend,
and `cargo test --offline --lib` from `src-tauri` for SQLite persistence tests.

With `npm run dev` running, open `/tests/repeatingTasks.preview.html` for a browser
fixture covering all four day states, per-task navigation, and schedule creation.
Append `?failCompletion=1` to simulate one failed save and verify recovery.
Use `?view=active&failText=1&failBook=1` to check inline editing and book-save recovery.
Use `?view=active&failAttachment=1` for attachment mutation failure and retry,
or `?view=search` / `?view=deadlines` to verify task-path navigation.
This fixture uses memory-only test data and does not access the application database.
