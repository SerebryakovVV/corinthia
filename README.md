# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

## Repeating tasks

Create a schedule using the **Repeating task** option when adding a task, or
**Add repeating schedule** in the active task view. Choose every day, selected
weekdays, a number of days per week, selected month dates (including Last), a
number of days per month, or every X days. Week and month schedules can repeat
every N weeks or months; every mode supports multiple check-ins per day and a
start date. Dates missing from a month are skipped. Flexible day targets count
distinct days after all daily check-ins and are clipped to available days in
partial weeks or months.
The repeating-tasks tab shows weekly check-ins. Click a schedule name to open its
monthly history inside the sidebar, with the tab bar and saved paths still fixed.
Select a past date or today to correct its check-in count. **Open task** reveals
the attached task and its full path in the columns.

On startup, an idempotent SQLite migration adds schedule versions and per-day
counts while preserving existing schedules and history, including the original
`repeating_tast_id` spelling. Dates use Unix seconds and local calendar days;
existing timestamps within a day count as a single legacy completion.

The add-task and active-task screens share styled book, deadline, and repeating
schedule fields. Books and deadlines can also be attached after task creation.
Click a task's name or description to edit it; leaving the field saves it.
Enter saves the name, Ctrl+Enter saves a multiline description, and Escape cancels.
Tasks can have one deadline, one repeating schedule, and multiple books. Use the
trash buttons in the active task view to remove attachments; book files stay on
disk, while removing a schedule also removes its completion history. Click a
book's name to rename it, or a schedule's summary to edit its repeat settings.
Schedule changes begin tomorrow, keeping past settings and completion history.
Selecting a task from search, deadlines, or a schedule's **Open task** action
reveals its full path in the columns.

The deadlines tab groups tasks into **Overdue**, **Today**, **Next 7 days** (tomorrow
through seven days ahead), and **The rest**, in that order. Overdue, today, and
upcoming groups have red, amber, and blue accents. **Open calendar** shows a
full-window monthly calendar with task names on their due dates. Use the arrows
or month picker to browse, **Today** to return to the current month, and
**Back to tasks** or Escape to close it. Clicking a calendar task opens its full
path in the columns. Book names also reveal their associated task's full path.

## Inbox and groups

The **Inbox & groups** tab starts with one continuous unsorted task block.
Type in its empty bottom row; Enter or leaving the field saves the task and
leaves a fresh empty row below. Long names wrap and grow vertically. Existing
rows are editable, with small dividers between tasks. Move and delete buttons
appear over the full-width text on hover or keyboard focus. Open a row's arrow, navigate the columns,
and choose **Select active task** to file it under that task, or search for a
parent directly. The inbox stays open while navigating the columns.
Captured entries remain in the inbox until filed or deleted.

Create groups below the inbox. Each group collapses independently and remembers
its state. Group lists show task names; clicking a name opens the task details
and reveals its full path. Expand **Groups** in task details to add or remove
memberships with its checkboxes. A task can belong to multiple groups while keeping its
existing parent. Inbox entries, groups, and memberships persist in SQLite.
The trash button beside a group deletes the group and its memberships, keeping
the tasks and their parents intact.

## Selecting and moving tasks

Drag a rectangle from empty space in a column to select several tasks. Ctrl-click
(or Cmd-click) toggles individual tasks; Shift-click selects a range. Drag any
selected task to move the entire selection, keeping its order and descendants.
An ordinary click opens a task and clears the selection; it also sets the start
of the next Shift-click range. A task can still be dragged by itself without
selecting it first. Right-clicking an unselected task opens actions for that task.
Drop on a task to change parent, or between rows to reorder. Hover over a parent
while dragging to open its children. Right-click the selection and choose
**Delete** to delete all selected tasks and their descendants. Escape cancels a
drag or clears the selection; clicking empty column space also clears it.

## Task mindmaps

Select a task and click **Open mindmap** in its active-task sidebar to see that
task and every descendant in a full-window view. Branches are balanced across
four directions; connectors use right angles and cards stay in fixed positions.
Drag the background to pan, use the scroll wheel or zoom controls to zoom,
and use **Fit** to show the complete subtree. There is extra space around the
map so even its outermost cards can be brought to the center. **Jump to task** opens any
node at a readable scale. **Back to tasks** restores the columns and sidebar.

Expand **Details & attachments** on a node to edit its title, description,
completion, deadline, books (including pages read), and repeating schedule with
weekly completion history. Details unfold in place with a short animation; only
obstructing cards move aside. Scroll inside an open card to read longer content.
Adding a child opens a separate connected draft card, which becomes the new
task when saved. Nodes also support deleting tasks.
All edits use the same database commands as the sidebar and remain synchronized
when returning to it. Attachments load only when their node is expanded.

## Verification

Run `npm test` for calendar, task navigation, drag/drop, and mindmap layout/camera tests;
`npm run build` for the frontend;
and `cargo test --offline --lib` from `src-tauri` for SQLite persistence tests.

With `npm run dev` running, open `/tests/repeatingTasks.preview.html` for a browser
fixture covering all four day states, per-task navigation, and schedule creation.
Append `?failCompletion=1` to simulate one failed save and verify recovery.
Use `?view=active&failText=1&failBook=1` to check inline editing and book-save recovery.
Use `?view=active&failAttachment=1` for attachment mutation failure and retry,
or `?view=search` / `?view=deadlines` to verify task-path navigation.
This fixture uses memory-only test data and does not access the application database.

Open `/tests/mindmap.preview.html` to check launching the map from the sidebar,
or add `?view=mindmap` to start with a 13-task subtree. `single=1` and `deep=1`
exercise a leaf task and a long descendant chain. `failLoad=1`, `failText=1`,
`failBookPages=1`, and `slowSave=1` exercise error recovery and pending saves.
This fixture also uses only in-memory tasks, books, and schedules.

Open `/tests/navigation.preview.html` for mouse selection, group drag/drop,
context-menu deletion, cancellation, and save/refresh retry checks. Its test
buttons exercise the real handlers against an in-memory task tree.

Open `/tests/deadlines.preview.html` to check deadline grouping and the calendar;
`?view=calendar` starts in the calendar, `dense=1` adds enough tasks to check
sidebar, column, and day-cell scrolling, and `empty=1` checks an empty calendar.
`failDeadlineLoad=1`, `failSelection=1`, and `slowSelection=1` exercise loading,
selection retry, and navigation cancellation. The fixture uses only memory.
Append `?test=1` to check overdue-first ordering, overdue calendar entries, and
search focus when reopening the tab.
Open `/tests/books.preview.html?test=1` to run the book-navigation regression
check against an initially unrelated task path.

Open `/tests/groups.preview.html` for the inbox and groups fixture, or add
`?test=1` to run Enter/blur capture, growing rows, editing, deletion, parent filing,
column navigation, group collapse, and membership checks. Add `&failInboxSave=1&failGroupSave=1&slowSave=1`
to exercise save retry and pending states. `?empty=1` checks the empty view;
`?failInboxLoad=1&failGroupLoad=1` exercises independent load retries.
The fixture uses only memory and never accesses the application database.
