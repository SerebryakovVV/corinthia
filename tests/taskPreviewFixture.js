// Local UI fixture: no calls to Tauri or the user's database.
import { addCalendarDays, completionCount, isScheduled, localDay, mondayOfWeek, scheduleForDate, taskSchedule, timeMinutes } from "../src/repeatingTaskDates.ts";
import { useMainStore } from "../src/store.ts";
export async function mountTaskPreviewFixture(seed = {}) {
  const today = localDay(Date.now() / 1000);
  const monday = mondayOfWeek(today);
  const schedules = structuredClone(seed.schedules ?? [
    { id: 1, name: "Morning exercise", taskId: 1, startDate: addCalendarDays(monday, -12), days: 356,
      completedDates: [addCalendarDays(monday, 2)] },
    { id: 2, name: "Read every day", taskId: 2, startDate: addCalendarDays(monday, -50), days: 1234567,
      schedule: { frequency: "daily", days: [], monthDays: [], target: 1, interval: 1, timesPerDay: 2 },
      completedDates: [addCalendarDays(today, -2)],
      completionCounts: [{ date: addCalendarDays(today, -2), count: 2 }, { date: today, count: 1 }] }
  ]);
  for (const task of schedules) {
    task.schedule ??= taskSchedule(task);
    task.scheduleVersions ??= [{ from: task.startDate, schedule: structuredClone(task.schedule) }];
    task.completionCounts ??= task.completedDates.map(date => ({ date: localDay(date), count: 1 }));
  }
  const tasks = structuredClone(seed.tasks ?? [
    { id: 10, name: "Health", description: "Habits and wellbeing.", parentId: null, position: 0 },
    { id: 1, name: "Exercise", description: "Move for twenty minutes.\nA little progress every day.", parentId: 10, position: 0 },
    { id: 2, name: "Reading", description: "", parentId: null, position: 1 }
  ].map(task => ({ ...task, deadline: null, isDone: false, createdAt: today,
    hasChildren: task.id === 10 })));
  if (!seed.tasks) tasks.find(task => task.id === 1).deadline = addCalendarDays(today, 3) + 10 * 60 * 60;
  const books = structuredClone(seed.books ?? [
    { id: 1, name: "The art of practice", path: "C:/Books/the-art-of-practice.pdf",
      totalPages: 160, currentPages: 32, taskId: 2 },
    { id: 2, name: "Movement and mobility", path: "C:/Books/movement-and-mobility.pdf",
      totalPages: 240, currentPages: 12, taskId: 1 },
    { id: 3, name: "Everyday stretching", path: "C:/Books/everyday-stretching.pdf",
      totalPages: 90, currentPages: 0, taskId: 1 }
  ]);
  const unsortedTasks = structuredClone(seed.unsortedTasks ?? [
    { id: 1, name: "Plan next week's meals" },
    { id: 2, name: "Find a new book" }
  ]);
  const taskGroups = structuredClone(seed.taskGroups ?? [
    { id: 1, name: "Focus", isCollapsed: false, taskIds: tasks.filter(task => task.id === 1).map(task => task.id) },
    { id: 2, name: "Reading list", isCollapsed: false, taskIds: tasks.filter(task => task.id === 2).map(task => task.id) }
  ]).map(group => ({ ...group, isCollapsed: group.isCollapsed ?? false,
    taskIds: group.taskIds ?? (group.tasks ?? []).map(task => typeof task === "number" ? task : task.id) }));
  const params = new URLSearchParams(location.search);
  let failCompletion = params.has("failCompletion");
  let failText = params.has("failText");
  let failBook = params.has("failBook");
  let failAttachment = params.has("failAttachment");
  let failLoad = params.has("failLoad");
  let failDeadlineLoad = params.has("failDeadlineLoad");
  let failSelection = params.has("failSelection");
  let failBookPages = params.has("failBookPages");
  let failGroupLoad = params.has("failGroupLoad");
  let failGroupSave = params.has("failGroupSave");
  let failInboxLoad = params.has("failInboxLoad");
  let failInboxSave = params.has("failInboxSave");
  let failTimer = params.has("failTimer");
  let timer = structuredClone(seed.timer ?? null);
  let pickedFiles = 0;
  const nextId = records => Math.max(0, ...records.map(record => record.id)) + 1;
  const findTask = id => {
    const task = tasks.find(task => task.id === id);
    if (!task) throw new Error("Task no longer exists.");
    return task;
  };
  const refreshChildren = () => {
    for (const task of tasks) task.hasChildren = tasks.some(child => child.parentId === task.id);
  };
  const subtree = taskId => {
    findTask(taskId);
    const ids = new Set([taskId]);
    const queue = [taskId];
    for (let index = 0; index < queue.length; index++) {
      for (const task of tasks.filter(task => task.parentId === queue[index])) {
        if (!ids.has(task.id)) { ids.add(task.id); queue.push(task.id); }
      }
    }
    return tasks.filter(task => ids.has(task.id)).sort((a, b) =>
      Number(b.id === taskId) - Number(a.id === taskId) ||
      (a.parentId ?? -1) - (b.parentId ?? -1) || a.position - b.position || a.id - b.id);
  };
  const checkBook = book => {
    if (books.some(value => value.name === book.name || value.path === book.path)) throw new Error("Book name or path already exists.");
  };
  const checkSchedule = schedule => {
    if (schedules.some(value => value.name === schedule.name)) throw new Error("Schedule name already exists.");
  };
  const findBook = id => {
    const book = books.find(book => book.id === id);
    if (!book) throw new Error("Book no longer exists.");
    return book;
  };
  const findSchedule = id => {
    const schedule = schedules.find(schedule => schedule.id === id);
    if (!schedule) throw new Error("Repeating schedule no longer exists.");
    return schedule;
  };
  const checkAttachmentSave = () => {
    if (failAttachment) { failAttachment = false; throw new Error("Test attachment change could not be saved."); }
  };
  const findUnsorted = id => {
    const task = unsortedTasks.find(task => task.id === id);
    if (!task) throw new Error("Unsorted task no longer exists.");
    return task;
  };
  const findGroup = id => {
    const group = taskGroups.find(group => group.id === id);
    if (!group) throw new Error("Group no longer exists.");
    return group;
  };
  const groupResult = group => structuredClone({ id: group.id, name: group.name, isCollapsed: group.isCollapsed,
    tasks: tasks.filter(task => group.taskIds.includes(task.id)).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id) });
  const requiredName = name => {
    const value = name.trim();
    if (!value) throw new Error("A name is required.");
    return value;
  };
  const groupName = (name, id = null) => {
    const value = requiredName(name);
    if (taskGroups.some(group => group.id !== id && group.name.toLowerCase() === value.toLowerCase())) {
      throw new Error("A group with this name already exists.");
    }
    return value;
  };
  const checkGroupSave = async () => {
    if (params.has("slowSave")) await new Promise(resolve => setTimeout(resolve, 600));
    if (failGroupSave) { failGroupSave = false; throw new Error("Test group change could not be saved."); }
  };
  const checkInboxSave = async () => {
    if (params.has("slowSave")) await new Promise(resolve => setTimeout(resolve, 600));
    if (failInboxSave) { failInboxSave = false; throw new Error("Test unsorted task could not be saved."); }
  };
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  const secondsForDay = (task, date) => Math.max(0, ...(task.timeEntries ?? [])
    .filter(entry => localDay(entry.date) === date)
    .map(entry => entry.seconds ?? entry.minutes * 60));
  const saveSeconds = (task, date, seconds) => {
    task.timeEntries = (task.timeEntries ?? []).filter(entry => localDay(entry.date) !== date);
    if (seconds > 0) task.timeEntries.push({ date, minutes: Math.floor(seconds / 60), seconds });
    task.completedDates = task.completedDates.filter(value => localDay(value) !== date);
    const schedule = scheduleForDate(task, date);
    if (schedule?.durationMinutes && !["weekly", "monthly"].includes(schedule.frequency) && seconds >= schedule.durationMinutes * 60) {
      task.completedDates.push(date);
    }
  };
  const hasTimeGoal = (task, date) => !!scheduleForDate(task, date)?.durationMinutes && isScheduled(task, date);
  const checkpointTimer = (now = nowSeconds()) => {
    if (!timer) return;
    const task = schedules.find(task => task.id === timer.repeatingTaskId);
    if (!task) { timer = null; return; }
    let cursor = timer.checkpointAt;
    if (now < cursor) return; // A clock correction cannot double-count saved time.
    let days = 0;
    while (cursor < now) {
      const date = localDay(cursor);
      if (!hasTimeGoal(task, date) || ++days > 3660) { timer = null; return; }
      const end = Math.min(now, addCalendarDays(date, 1));
      const existing = secondsForDay(task, date);
      const seconds = Math.min(86400, existing + end - cursor);
      saveSeconds(task, date, seconds);
      cursor = end;
      timer.checkpointAt = cursor;
      if (seconds >= 86400) { timer = null; return; }
    }
    if (!hasTimeGoal(task, localDay(now))) timer = null;
  };
  const timerResult = (now = nowSeconds()) => {
    checkpointTimer(now);
    if (timer) {
      const task = findSchedule(timer.repeatingTaskId);
      timer.name = task.name;
      timer.taskId = task.taskId;
    }
    return { timer: structuredClone(timer), tasks: structuredClone(schedules), now };
  };
  const checkTimerSave = async () => {
    if (params.has("slowSave")) await new Promise(resolve => setTimeout(resolve, 600));
    if (failTimer) { failTimer = false; throw new Error("Test timer change could not be saved. Please retry."); }
  };
  window.__TAURI_INTERNALS__ = {
    async invoke(command, args = {}) {
      if (command === "get_repeating_timer_state") return timerResult();
      if (command === "start_repeating_task_timer") {
        await checkTimerSave();
        const now = nowSeconds();
        const task = findSchedule(args.repeatingTaskId);
        if (!hasTimeGoal(task, localDay(now))) throw new Error("This task has no time goal scheduled today.");
        if (secondsForDay(task, localDay(now)) >= 86400) throw new Error("This day's logged time has reached 24 hours.");
        checkpointTimer(now);
        if (timer?.repeatingTaskId !== task.id) {
          timer = { repeatingTaskId: task.id, taskId: task.taskId, name: task.name, startedAt: now, checkpointAt: now };
        }
        return timerResult(now);
      }
      if (command === "pause_repeating_task_timer") {
        await checkTimerSave();
        const now = nowSeconds();
        checkpointTimer(now);
        if (timer?.repeatingTaskId === args.repeatingTaskId) timer = null;
        return timerResult(now);
      }
      if (command === "get_unsorted_tasks") {
        if (failInboxLoad) {
          setTimeout(() => { failInboxLoad = false; }, 0);
          throw new Error("Test unsorted tasks could not be loaded. Retry to continue.");
        }
        return structuredClone(unsortedTasks);
      }
      if (command === "add_unsorted_tasks") {
        await checkInboxSave();
        const names = args.names.map(name => name.trim()).filter(Boolean);
        if (!names.length) throw new Error("Enter at least one task.");
        const firstId = nextId(unsortedTasks);
        const added = names.map((name, index) => ({ id: firstId + index, name }));
        unsortedTasks.push(...added);
        return structuredClone(added);
      }
      if (command === "rename_unsorted_task") {
        await checkInboxSave();
        findUnsorted(args.id).name = requiredName(args.name);
        return;
      }
      if (command === "delete_unsorted_task") {
        await checkInboxSave();
        const task = findUnsorted(args.id);
        unsortedTasks.splice(unsortedTasks.indexOf(task), 1);
        return;
      }
      if (command === "file_unsorted_task") {
        await checkInboxSave();
        findTask(args.parentId);
        const unsorted = findUnsorted(args.id);
        const task = { id: nextId(tasks), name: unsorted.name, description: null, parentId: args.parentId,
          deadline: null, isDone: false, createdAt: Math.floor(Date.now() / 1000),
          position: tasks.filter(task => task.parentId === args.parentId).length, hasChildren: false };
        tasks.push(task);
        unsortedTasks.splice(unsortedTasks.indexOf(unsorted), 1);
        refreshChildren();
        return structuredClone(task);
      }
      if (command === "get_task_groups") {
        if (params.has("slowGroupLoad")) await new Promise(resolve => setTimeout(resolve, 300));
        if (failGroupLoad) {
          setTimeout(() => { failGroupLoad = false; }, 0);
          throw new Error("Test groups could not be loaded. Retry to continue.");
        }
        return taskGroups.map(groupResult);
      }
      if (command === "create_task_group") {
        await checkGroupSave();
        const group = { id: nextId(taskGroups), name: groupName(args.name), isCollapsed: false, taskIds: [] };
        taskGroups.push(group);
        return groupResult(group);
      }
      if (command === "rename_task_group") {
        await checkGroupSave();
        findGroup(args.groupId).name = groupName(args.name, args.groupId);
        return;
      }
      if (command === "delete_task_group") {
        await checkGroupSave();
        const group = findGroup(args.groupId);
        taskGroups.splice(taskGroups.indexOf(group), 1);
        return;
      }
      if (command === "set_task_group_collapsed") {
        await checkGroupSave();
        findGroup(args.groupId).isCollapsed = args.isCollapsed;
        return;
      }
      if (command === "get_task_group_ids") {
        findTask(args.taskId);
        return taskGroups.filter(group => group.taskIds.includes(args.taskId)).map(group => group.id);
      }
      if (command === "set_task_group_membership") {
        await checkGroupSave();
        findTask(args.taskId);
        const group = findGroup(args.groupId);
        group.taskIds = group.taskIds.filter(id => id !== args.taskId);
        if (args.isMember) group.taskIds.push(args.taskId);
        return;
      }
      if (command === "get_task_subtree") {
        if (failLoad) {
          // Both StrictMode effect runs belong to the same failed load attempt.
          setTimeout(() => { failLoad = false; }, 0);
          throw new Error("Test subtree could not be loaded. Retry to continue.");
        }
        refreshChildren();
        return structuredClone(subtree(args.taskId));
      }
      if (command === "get_repeating_tasks") {
        checkpointTimer();
        return structuredClone(schedules);
      }
      if (command === "get_tasks_by_parent_id") return structuredClone(tasks.filter(task => task.parentId === args.parentId));
      if (command === "get_tasks_with_deadlines") {
        if (failDeadlineLoad) {
          setTimeout(() => { failDeadlineLoad = false; }, 0);
          throw new Error("Test deadlines could not be loaded. Retry to continue.");
        }
        return structuredClone(tasks.filter(task => task.deadline !== null)
          .sort((a, b) => a.deadline - b.deadline || a.id - b.id));
      }
      if (command === "search_tasks") {
        if (!args.query.trim()) return [];
        const query = args.query.toLowerCase();
        return structuredClone(tasks.filter(task => task.name.toLowerCase().includes(query))
          .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id));
      }
      if (command === "get_paths") return [];
      if (command === "get_books") return structuredClone(books);
      if (command === "get_books_by_task_id") return structuredClone(books.filter(book => book.taskId === args.taskId));
      if (command === "get_task") return structuredClone(findTask(args.id));
      if (command === "get_task_path") {
        if (params.has("slowSelection")) await new Promise(resolve => setTimeout(resolve, 600));
        if (failSelection) { failSelection = false; throw new Error("Test task could not be opened. Retry to continue."); }
        const path = [];
        let task = findTask(args.taskId);
        while (task) { path.unshift(task.id); task = task.parentId === null ? null : findTask(task.parentId); }
        return path;
      }
      if (command === "plugin:dialog|open") return "C:/Books/selected-book-" + (++pickedFiles) + ".pdf";
      if (command === "plugin:opener|open_path") return;
      if (command === "rename_task" || command === "set_task_description") {
        if (params.has("slowSave")) await new Promise(resolve => setTimeout(resolve, 600));
        if (failText) { failText = false; throw new Error("Test edit could not be saved."); }
        const task = findTask(args.taskId);
        if (command === "rename_task") task.name = args.newName.trim();
        else task.description = args.description;
        return 1;
      }
      if (command === "set_task_deadline") { findTask(args.taskId).deadline = args.deadline; return 1; }
      if (command === "remove_task_deadline") {
        checkAttachmentSave();
        findTask(args.taskId).deadline = null;
        return 1;
      }
      if (command === "set_is_done_value") { findTask(args.taskId).isDone = args.isDone; return 1; }
      if (command === "add_book") {
        if (failBook) { failBook = false; throw new Error("Test book could not be saved."); }
        findTask(args.taskId);
        checkBook(args.book);
        const book = { id: nextId(books), taskId: args.taskId, ...args.book, currentPages: 0 };
        books.push(book);
        return structuredClone(book);
      }
      if (command === "rename_book") {
        checkAttachmentSave();
        const book = findBook(args.bookId);
        const name = args.newName.trim();
        if (!name) throw new Error("Book name is required.");
        if (books.some(value => value.id !== book.id && value.name === name)) throw new Error("Book name already exists.");
        book.name = name;
        return 1;
      }
      if (command === "delete_book") {
        checkAttachmentSave();
        const book = findBook(args.bookId);
        books.splice(books.indexOf(book), 1);
        return 1;
      }
      if (command === "set_book_current_pages") {
        if (failBookPages) { failBookPages = false; throw new Error("Test pages read could not be saved."); }
        const book = findBook(args.bookId);
        if (args.currentPages < 0 || args.currentPages > book.totalPages) throw new Error("Pages read must be between zero and the total pages.");
        book.currentPages = args.currentPages;
        return 1;
      }
      if (command === "set_repeating_task_days") {
        checkAttachmentSave();
        const schedule = findSchedule(args.repeatingTaskId);
        if (!/^[1-7]+$/.test(String(args.days)) || new Set(String(args.days)).size !== String(args.days).length) {
          throw new Error("Choose at least one weekday.");
        }
        schedule.days = args.days;
        return 1;
      }
      if (command === "set_repeating_task_schedule") {
        checkAttachmentSave();
        const task = findSchedule(args.repeatingTaskId);
        const from = Math.max(task.startDate, addCalendarDays(today, 1));
        const active = [...task.scheduleVersions].reverse().find(version => version.from < from);
        task.scheduleVersions = task.scheduleVersions.filter(version => version.from < from);
        if (!active || JSON.stringify(active.schedule) !== JSON.stringify(args.schedule)) {
          task.scheduleVersions.push({ from, schedule: structuredClone(args.schedule) });
        }
        task.schedule = structuredClone(args.schedule);
        return 1;
      }
      if (command === "set_repeating_task_count") {
        if (params.has("slowSave")) await new Promise(resolve => setTimeout(resolve, 600));
        if (failCompletion) { failCompletion = false; throw new Error("Test completion could not be saved."); }
        const task = findSchedule(args.repeatingTaskId);
        const date = localDay(args.date);
        const target = scheduleForDate(task, date)?.timesPerDay ?? 1;
        if (date > today || (!isScheduled(task, date) && completionCount(task, date) === 0)) throw new Error("This task is not scheduled for that date.");
        if (args.count < 0 || args.count > target) throw new Error("Invalid check-in count.");
        task.completedDates = task.completedDates.filter(value => localDay(value) !== date);
        if (args.count >= target) task.completedDates.push(date);
        task.completionCounts = (task.completionCounts ?? []).filter(value => localDay(value.date) !== date);
        if (args.count > 0) task.completionCounts.push({ date, count: args.count });
        return;
      }
      if (command === "set_repeating_task_minutes") {
        if (params.has("slowSave")) await new Promise(resolve => setTimeout(resolve, 600));
        if (failCompletion) { failCompletion = false; throw new Error("Test time entry could not be saved."); }
        if (timer?.repeatingTaskId === args.repeatingTaskId) throw new Error("Pause this timer before adjusting logged time.");
        const task = findSchedule(args.repeatingTaskId);
        const date = localDay(args.date);
        const schedule = scheduleForDate(task, date);
        if (!Number.isInteger(args.minutes) || args.minutes < 0 || args.minutes > 1440) throw new Error("Enter a total between 0 and 24 hours.");
        if (date > today || (args.minutes > timeMinutes(task, date) && (!schedule?.durationMinutes || !isScheduled(task, date)))) throw new Error("This task is not scheduled for that date.");
        saveSeconds(task, date, args.minutes * 60);
        return;
      }
      if (command === "delete_repeating_task") {
        checkAttachmentSave();
        const schedule = findSchedule(args.repeatingTaskId);
        // Completion history belongs to this record, matching the SQLite cascade.
        schedules.splice(schedules.indexOf(schedule), 1);
        if (timer?.repeatingTaskId === schedule.id) timer = null;
        return 1;
      }
      if (command === "set_repeating_task_completed") {
        if (failCompletion) { failCompletion = false; throw new Error("Test completion could not be saved."); }
        const task = findSchedule(args.repeatingTaskId);
        task.completedDates = task.completedDates.filter(date => localDay(date) !== args.date);
        if (args.completed) task.completedDates.push(args.date);
        return;
      }
      if (command === "add_repeating_task") {
        findTask(args.taskId);
        checkSchedule(args.repeating);
        if (schedules.some(schedule => schedule.taskId === args.taskId)) throw new Error("This task already has a repeating schedule.");
        const id = nextId(schedules);
        schedules.push({ id, taskId: args.taskId, ...args.repeating, completedDates: [], completionCounts: [],
          scheduleVersions: [{ from: args.repeating.startDate, schedule: args.repeating.schedule }] });
        return id;
      }
      if (command === "add_task") {
        if (args.parentId !== null) findTask(args.parentId);
        if (args.book) checkBook(args.book);
        if (args.repeating) checkSchedule(args.repeating);
        const id = nextId(tasks);
        tasks.push({ id, name: args.name, description: args.description, parentId: args.parentId,
          deadline: args.deadline, isDone: false, createdAt: today,
          position: tasks.filter(task => task.parentId === args.parentId).length, hasChildren: false });
        if (args.book) books.push({ id: nextId(books), taskId: id, ...args.book, currentPages: 0 });
        if (args.repeating) schedules.push({ id: nextId(schedules), taskId: id,
          ...args.repeating, completedDates: [], completionCounts: [],
          scheduleVersions: [{ from: args.repeating.startDate, schedule: args.repeating.schedule }] });
        refreshChildren();
        return 1;
      }
      if (command === "delete_task") {
        const task = findTask(args.taskId);
        const ids = new Set(subtree(task.id).map(task => task.id));
        for (let index = tasks.length - 1; index >= 0; index--) {
          if (ids.has(tasks[index].id)) tasks.splice(index, 1);
        }
        for (const records of [books, schedules]) {
          for (let index = records.length - 1; index >= 0; index--) {
            if (ids.has(records[index].taskId)) records.splice(index, 1);
          }
        }
        if (timer && !schedules.some(schedule => schedule.id === timer.repeatingTaskId)) timer = null;
        for (const group of taskGroups) group.taskIds = group.taskIds.filter(id => !ids.has(id));
        tasks.filter(sibling => sibling.parentId === task.parentId && sibling.position > task.position)
          .forEach(sibling => { sibling.position--; });
        refreshChildren();
        return;
      }
      throw new Error("Unexpected fixture command: " + command);
    }
  };
  useMainStore.setState(seed.initialState ?? (params.get("view") === "active"
    ? { sidebarTabState: "active_task", activeTask: structuredClone(findTask(1)), activePath: [null, 10, 1] }
    : { sidebarTabState: ["search", "deadlines", "books", "groups"].includes(params.get("view"))
      ? params.get("view") : "repeating_tasks" }));
  await import("../src/main.tsx");
}
