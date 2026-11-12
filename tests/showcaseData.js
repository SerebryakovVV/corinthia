// Fictional, memory-only records for documentation screenshots.
import { addCalendarDays, isScheduled, localDay, mondayOfWeek } from "../src/repeatingTaskDates.ts";

export function createShowcaseData(now = Date.now() / 1000) {
  const today = localDay(now);
  const monday = mondayOfWeek(today);
  const due = days => addCalendarDays(today, days) + 17 * 3600;
  const tasks = [];
  const add = (id, name, parentId, description = "", options = {}) => {
    tasks.push({ id, name, parentId, description,
      position: tasks.filter(task => task.parentId === parentId).length,
      deadline: null, isDone: false, createdAt: addCalendarDays(today, -21),
      hasChildren: false, ...options });
  };

  add(1, "Work", null, "Projects worth making time for.");
  add(2, "Life", null, "A little more room for life outside the screen.");
  add(3, "Learning", null, "Read, experiment, and keep useful notes.");
  add(4, "Creative projects", null);
  add(5, "Someday", null);

  add(10, "Personal website", 1, "A small home on the internet for my work and writing.", { deadline: due(21) });
  add(11, "Monthly newsletter", 1, "Share one useful idea and one thing I made.");
  add(12, "Open-source contributions", 1);
  add(13, "Studio admin", 1);
  add(14, "Client reading list", 1);
  add(15, "Weekly review", 1, "Clear the inbox, review open projects, and choose next week's focus.");

  add(20, "Visual design", 10, "Keep it quiet, readable, and personal.\nUse a warm palette, generous spacing, and a clear type hierarchy.", { deadline: due(5) });
  add(21, "Writing & content", 10, "Tell the story behind the work.", { deadline: due(8) });
  add(22, "Build & accessibility", 10, "Make a fast, comfortable site for everyone.");
  add(23, "Launch checklist", 10, "A few careful checks before sharing it with the world.", { deadline: due(18) });
  add(30, "Choose a color palette", 20, "Warm neutrals with a single blue accent.", { isDone: true });
  add(31, "Set the type scale", 20, "Test headings, body text, and captions together.", { isDone: true });
  add(32, "Sketch the home page", 20, "Lead with the work, then add a short introduction.", { deadline: due(0) });
  add(33, "Design project cards", 20, "A strong image, a useful title, and a short description.", { deadline: due(3) });
  add(34, "Create the mobile layout", 20, "Keep navigation simple and let the work breathe.", { deadline: due(5) });
  add(35, "Review with a friend", 20, "Ask what feels clear and what still needs work.");
  add(40, "Write a short introduction", 21, "A paragraph about what I do and what I care about.", { isDone: true });
  add(41, "Draft two case studies", 21, "Show the process as well as the finished work.", { deadline: due(8) });
  add(42, "Choose project images", 21);
  add(50, "Build reusable components", 22, "Start with the smallest useful set.");
  add(51, "Check keyboard navigation", 22, "Every link and control should work without a mouse.", { deadline: due(11) });
  add(52, "Test contrast & focus", 22, "Check both the quiet details and the obvious ones.");
  add(60, "Connect the domain", 23, "Give the site a permanent home.", { deadline: due(14) });
  add(61, "Check links and metadata", 23, "A clean preview when sharing each page.", { deadline: due(18) });
  add(62, "Share with friends", 23, "Send a link and ask for honest first impressions.", { deadline: due(21) });

  add(70, "Morning movement", 2, "A walk, a stretch, or a short workout. Keep showing up.");
  add(71, "Cook something new", 2, "Try one new recipe each week.", { deadline: due(4) });
  add(72, "Plan a weekend away", 2, "A train ride, a good book, and somewhere to wander.", { deadline: due(24) });
  add(73, "Call family", 2, "Make time for a proper conversation.");
  add(74, "Home & errands", 2);
  add(75, "Read before bed", 2, "Put the phone away and read a few pages.");
  add(76, "Book train tickets", 72, "Leave early enough to enjoy the first afternoon.", { deadline: due(-1) });
  add(77, "Find a small guesthouse", 72);

  add(80, "Design reading", 3, "Notice how good interfaces make everyday things easier.");
  add(81, "Software design", 3, "Practice making complicated things easier to understand.");
  add(82, "Learn a little Spanish", 3, "Ten focused minutes in the morning and evening.");
  add(83, "Reading notes", 3, "Turn a useful idea into something I can use.");
  add(84, "Data & systems", 3);
  add(85, "Build better habits", 3);
  add(90, "Autumn photo journal", 4);
  add(91, "Sketchbook", 4);
  add(92, "Make a tiny game", 5);
  add(93, "Learn pottery", 5);

  for (const task of tasks) task.hasChildren = tasks.some(child => child.parentId === task.id);

  const books = [
    { id: 1, name: "Refactoring UI", path: "C:/DemoBooks/refactoring-ui.pdf", totalPages: 218, currentPages: 94, taskId: 20 },
    { id: 2, name: "The Design of Everyday Things", path: "C:/DemoBooks/design-of-everyday-things.pdf", totalPages: 368, currentPages: 226, taskId: 80 },
    { id: 3, name: "A Philosophy of Software Design", path: "C:/DemoBooks/philosophy-of-software-design.pdf", totalPages: 196, currentPages: 74, taskId: 81 },
    { id: 4, name: "Atomic Habits", path: "C:/DemoBooks/atomic-habits.pdf", totalPages: 320, currentPages: 320, taskId: 85 },
    { id: 5, name: "Designing Data-Intensive Applications", path: "C:/DemoBooks/data-intensive-applications.pdf", totalPages: 616, currentPages: 128, taskId: 84 }
  ];
  const schedule = (frequency, options = {}) => ({ frequency, days: [], monthDays: [], target: 1,
    interval: 1, timesPerDay: 1, ...options });
  const schedules = [
    { id: 1, name: "Morning movement", taskId: 70, schedule: schedule("daily") },
    { id: 2, name: "Read before bed", taskId: 75, schedule: schedule("daily") },
    { id: 3, name: "Practice Spanish", taskId: 82, schedule: schedule("weekdays", { days: [1, 2, 3, 4, 5], timesPerDay: 2 }) },
    { id: 5, name: "Write useful notes", taskId: 83, schedule: schedule("weekly", { target: 3 }) }
  ].map((task, index) => {
    const result = { ...task, startDate: addCalendarDays(monday, -56), days: 1234567,
      completedDates: [], completionCounts: [] };
    // Keep most days complete, with a few honest gaps and partial check-ins.
    for (let offset = -56; offset <= 0; offset++) {
      const date = addCalendarDays(today, offset);
      if (date < result.startDate || !isScheduled(result, date) || (offset + index * 2 + 70) % 7 === 3) continue;
      if (task.schedule.frequency === "weekly" && ![1, 3, 5].includes(new Date(date * 1000).getDay())) continue;
      const count = task.schedule.timesPerDay === 2 && (offset + 70) % 5 === 0 ? 1 : task.schedule.timesPerDay;
      result.completionCounts.push({ date, count });
      if (count === task.schedule.timesPerDay) result.completedDates.push(date);
    }
    return result;
  });

  return { tasks, books, schedules,
    unsortedTasks: [
      { id: 1, name: "Try a simpler navigation on the website" },
      { id: 2, name: "Ask Maya for a book recommendation" },
      { id: 3, name: "Save a few ideas for the next newsletter" },
      { id: 4, name: "Find a good walking route near the station" }
    ],
    taskGroups: [
      { id: 1, name: "This week", isCollapsed: false, taskIds: [32, 33, 71, 76] },
      { id: 2, name: "Small wins", isCollapsed: false, taskIds: [73, 82, 83] },
      { id: 3, name: "Reading list", isCollapsed: true, taskIds: [20, 80, 81, 84] }
    ],
    paths: [
      { id: 1, value: [1, 10, 20] },
      { id: 2, value: [2, 70] },
      { id: 3, value: [3, 80] },
      { id: 4, value: [1, 15] }
    ]
  };
}
