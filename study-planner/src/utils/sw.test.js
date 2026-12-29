const fs = require("fs");
const path = require("path");

const swCode = fs.readFileSync(path.join(__dirname, "../../public/sw.js"), "utf8");

function loadWorker() {
  const handlers = {};
  const shown = [];
  const focused = [];
  const opened = [];
  const posted = [];
  const windows = [];
  const self = {
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: jest.fn(),
    clients: {
      claim: jest.fn(),
      matchAll: jest.fn(() => Promise.resolve(windows)),
      openWindow: jest.fn((url) => { opened.push(url); return Promise.resolve(); }),
    },
    registration: {
      showNotification: jest.fn((title, options) => {
        shown.push({ title, options });
        return Promise.resolve();
      }),
    },
  };
  // eslint-disable-next-line no-new-func
  new Function("self", swCode)(self);
  return { handlers, shown, focused, opened, posted, windows, self };
}

function pushEvent(data) {
  let waited;
  return {
    data,
    waitUntil: (promise) => { waited = promise; },
    get waited() { return waited; },
  };
}

test("push shows a notification with title, body, tag and url", async () => {
  const { handlers, shown } = loadWorker();
  const event = pushEvent({
    json: () => ({ title: "Task due soon", body: "Read chapter 4", tag: "task:1", url: "/" }),
  });
  handlers.push(event);
  await event.waited;
  expect(shown).toHaveLength(1);
  expect(shown[0].title).toBe("Task due soon");
  expect(shown[0].options.body).toBe("Read chapter 4");
  expect(shown[0].options.tag).toBe("task:1");
  expect(shown[0].options.icon).toBe("/logo192.png");
  expect(shown[0].options.data).toEqual({ url: "/", key: "task:1" });
  expect(shown[0].options.actions.map((a) => a.action)).toEqual(["snooze", "done"]);
});

test("push falls back to text and a default title for a plain payload", async () => {
  const { handlers, shown } = loadWorker();
  const event = pushEvent({
    json: () => { throw new Error("not json"); },
    text: () => "Plain text reminder",
  });
  handlers.push(event);
  await event.waited;
  expect(shown[0].title).toBe("AdaptiveStudy reminder");
  expect(shown[0].options.body).toBe("Plain text reminder");
  expect(shown[0].options.data).toEqual({ url: "/", key: "" });
});

test("push with no data still shows a default notification", async () => {
  const { handlers, shown } = loadWorker();
  const event = pushEvent(null);
  handlers.push(event);
  await event.waited;
  expect(shown[0].title).toBe("AdaptiveStudy reminder");
  expect(shown[0].options.body).toBe("");
});

test("notificationclick focuses an open app window", async () => {
  const { handlers, focused, opened, windows } = loadWorker();
  const win = { focus: jest.fn(() => { focused.push("win"); return Promise.resolve(); }) };
  windows.push(win);
  let waited;
  handlers.notificationclick({
    notification: { close: jest.fn(), data: { url: "/" } },
    waitUntil: (p) => { waited = p; },
  });
  await waited;
  expect(win.focus).toHaveBeenCalled();
  expect(opened).toEqual([]);
});

test("notificationclick opens a window when the app is closed", async () => {
  const { handlers, opened, windows } = loadWorker();
  const closedNotification = { close: jest.fn(), data: { url: "/calendar" } };
  let waited;
  handlers.notificationclick({
    notification: closedNotification,
    waitUntil: (p) => { waited = p; },
  });
  await waited;
  expect(windows).toHaveLength(0);
  expect(closedNotification.close).toHaveBeenCalled();
  expect(opened).toEqual(["/calendar"]);
});

test("Snooze action tells the open app tab to snooze the reminder", async () => {
  const { handlers, windows, opened } = loadWorker();
  const win = {
    focus: jest.fn(() => Promise.resolve()),
    postMessage: jest.fn(),
  };
  windows.push(win);
  let waited;
  handlers.notificationclick({
    notification: { close: jest.fn(), data: { url: "/", key: "task:5:x:today" } },
    action: "snooze",
    waitUntil: (p) => { waited = p; },
  });
  await waited;
  expect(win.focus).toHaveBeenCalled();
  expect(win.postMessage).toHaveBeenCalledWith({
    type: "reminder-action", action: "snooze", key: "task:5:x:today",
  });
  expect(opened).toEqual([]);
});

test("Done action opens the app with the action when no tab is open", async () => {
  const { handlers, opened, windows } = loadWorker();
  let waited;
  handlers.notificationclick({
    notification: { close: jest.fn(), data: { url: "/", key: "task:5:x:today" } },
    action: "done",
    waitUntil: (p) => { waited = p; },
  });
  await waited;
  expect(windows).toHaveLength(0);
  expect(opened).toEqual(["/?reminder_action=done&key=task%3A5%3Ax%3Atoday"]);
});
