const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

const APP_FILES = [
  "js/config.js",
  "js/core.js",
  "js/messages.js",
  "js/data.js",
  "js/sessions.js",
  "js/payments.js",
  "js/session-stage.js",
  "js/firebase-rest.js",
  "js/browser-runtime.js",
  "js/render-shell.js",
  "js/render-dashboard.js",
  "js/render-sessions.js",
  "js/render-directories.js",
  "js/render-payments.js",
  "js/render-settings-modals.js",
  "js/events.js"
];

function isoDateFromToday(offsetDays) {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function createStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
    clear() {
      values.clear();
    }
  };
}

function createElementStub() {
  return {
    value: "",
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {},
    remove() {},
    select() {},
    setSelectionRange() {},
    addEventListener() {},
    removeEventListener() {}
  };
}

function jsonResponse(status, payload, statusText = "") {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    async json() {
      return payload;
    },
    clone() {
      return jsonResponse(status, payload, statusText);
    }
  };
}

function createAppContext(options = {}) {
  const appElementStub = createElementStub();
  appElementStub.innerHTML = "";
  const documentStub = {
    hidden: false,
    body: {
      scrollTop: 0,
      classList: { add() {}, remove() {}, toggle() {} },
      appendChild() {}
    },
    documentElement: { scrollTop: 0 },
    querySelector(selector) {
      if (selector === "#app") return appElementStub;
      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElement() {
      return createElementStub();
    },
    addEventListener() {},
    removeEventListener() {},
    execCommand() {
      return false;
    }
  };
  const locationStub = { href: "https://adsmashers.web.app/" };
  const windowStub = {
    location: locationStub,
    navigator: null,
    document: documentStub,
    addEventListener() {},
    removeEventListener() {},
    open() {},
    scrollTo() {},
    setTimeout,
    clearTimeout
  };
  const navigatorStub = {
    userAgent: options.userAgent || "",
    platform: options.platform || "",
    maxTouchPoints: options.maxTouchPoints || 0,
    serviceWorker: null
  };
  windowStub.navigator = navigatorStub;

  const context = {
    console,
    AbortController,
    setTimeout,
    clearTimeout,
    URL,
    Intl,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    Map,
    Set,
    Promise,
    TextEncoder,
    document: documentStub,
    window: windowStub,
    navigator: navigatorStub,
    localStorage: createStorage(),
    caches: {
      async keys() {
        return [];
      },
      async delete() {
        return true;
      }
    },
    fetch: async () => jsonResponse(200, {}),
    FormData: class FormDataStub {}
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);

  for (const file of APP_FILES) {
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    vm.runInContext(source, context, { filename: file });
  }
  run(
    context,
    `
      uiState = { dashboardRange: "90", paymentsSearch: "", sessionWeekStart: "", appLastUpdatedAt: "", scrollPositions: {} };
      activeView = DEFAULT_VIEW;
      activeSessionId = null;
      activeSessionTab = DEFAULT_SESSION_TAB;
      modal = null;
      state = emptyState();
      currentUser = { idToken: "test-token", refreshToken: "refresh-token", localId: "test-uid", email: "admin@adsmashers.app", expiresAt: Date.now() + 3600000 };
      currentUserMembership = { uid: "test-uid", email: "admin@adsmashers.app", role: "owner", status: "active" };
      currentUserRole = "owner";
      authLoading = false;
      cloudLoading = false;
      cloudError = "";
      cloudLoadFailed = false;
      cloudSaveTimer = null;
      cloudSaveInFlight = false;
      cloudSavePending = false;
      cloudStateNeedsMigrationSave = false;
      cloudStateExists = false;
      cloudStateVersion = 0;
      cloudStateUpdateTime = "";
      cloudStateRemoteUpdatedAtMs = 0;
      cloudStateClientId = "";
      cloudStateSaveId = "";
      cloudStructuredCollectionIds = null;
      cloudStateBaseSnapshot = null;
      cloudClientId = "";
      cloudSaveConflict = false;
      lastCloudSaveError = "";
      loginError = "";
      serviceWorkerRegistration = null;
      pendingAppReload = false;
    `
  );
  return context;
}

function run(context, code) {
  return vm.runInContext(code, context);
}

function jsonValue(context, expression) {
  return JSON.parse(run(context, `JSON.stringify(${expression})`));
}

function installFakeDate(context, fixedNow) {
  context.__RealDate = Date;
  context.__fixedNow = fixedNow;
  run(
    context,
    `
      Date = class FakeDate extends __RealDate {
        constructor(...args) {
          super(...(args.length ? args : [__fixedNow]));
        }

        static now() {
          return new __RealDate(__fixedNow).getTime();
        }

        static parse(value) {
          return __RealDate.parse(value);
        }

        static UTC(...args) {
          return __RealDate.UTC(...args);
        }
      };
      window.Date = Date;
    `
  );
}

function setAppState(context, fixture) {
  context.__fixture = fixture;
  return run(context, "state = migrateState(__fixture, { useSeedCollections: false }); state");
}

function setCloudBaseState(context, fixture) {
  context.__cloudBaseFixture = fixture;
  return run(context, "setCloudStateBaseSnapshot(migrateState(__cloudBaseFixture, { useSeedCollections: false }))");
}

function player(id, name, skillLevel = "Beginner", paymentMethod = "Bank") {
  return {
    id,
    name,
    displayName: name,
    phone: "",
    whatsapp: "",
    preferredDays: "Friday, Saturday",
    skillLevel,
    paymentMethod,
    racketOwned: "Yes",
    usuallyNeedsRacket: false,
    active: true
  };
}

function court(id, name, area = "Test Area", rate = 50) {
  return {
    id,
    name,
    area,
    aedPerHour: rate,
    location: "https://maps.google.com/maps?q=test",
    phone: "",
    whatsapp: "",
    bookingMethod: "WhatsApp"
  };
}

function baseSession(overrides = {}) {
  return {
    id: "session-1",
    type: "Friday",
    date: isoDateFromToday(-1),
    startTime: "19:00",
    endTime: "21:00",
    courtId: "court-1",
    plannedCourts: 1,
    bookedCourts: 1,
    playersPerCourt: 6,
    expectedPlayers: 6,
    totalPaid: 120,
    shuttleCost: 0,
    waterCost: 0,
    perPersonAmount: 20,
    stage: "Payment Collection",
    bookingStatus: "Booked",
    responses: [],
    payments: {},
    sent: {},
    ...overrides
  };
}

function baseFixture(overrides = {}) {
  return {
    settings: {
      clubName: "AD Smashers Tamil Club",
      defaultPlayersPerCourt: 6,
      defaultShuttleCost: 0,
      currency: "AED",
      pollTemplate: "",
      finalListTemplate: "",
      organizerPlayerId: "",
      coOrganizerPlayerId: "",
      ...overrides.settings
    },
    groups: overrides.groups || [
      { id: "group-friday", name: "Friday", url: "https://chat.whatsapp.com/friday" },
      { id: "group-saturday", name: "Saturday", url: "https://chat.whatsapp.com/saturday" },
      { id: "group-flexiday", name: "FlexiDay", url: "https://chat.whatsapp.com/flexi" }
    ],
    courts: overrides.courts || [court("court-1", "Court One")],
    players: overrides.players || [],
    sessions: overrides.sessions || [],
    activities: overrides.activities || [],
    paymentGroups: overrides.paymentGroups || [],
    paymentTransactions: overrides.paymentTransactions || [],
    advances: overrides.advances || {}
  };
}

function firestoreStateDocument(stateValue, version = 1, updateTime = "2026-07-03T03:00:00.000000Z") {
  return {
    name: "projects/home-kaish/databases/(default)/documents/adSmashers/state",
    fields: {
      stateJson: { stringValue: JSON.stringify(stateValue) },
      version: { integerValue: String(version) },
      updatedAt: { timestampValue: updateTime },
      updatedBy: { stringValue: "admin@adsmashers.app" }
    },
    createTime: updateTime,
    updateTime
  };
}

function firestoreValue(value) {
  if (value === undefined || value === null) return { nullValue: "NULL_VALUE" };
  if (Array.isArray(value)) return { arrayValue: { values: value.map((item) => firestoreValue(item)) } };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "object") return { mapValue: { fields: firestoreFields(value) } };
  return { stringValue: String(value) };
}

function firestoreFields(value) {
  return Object.fromEntries(Object.entries(value || {}).map(([key, item]) => [key, firestoreValue(item)]));
}

function firestoreDocument(name, data, updateTime = "2026-07-03T03:00:00.000000Z") {
  return {
    name,
    fields: firestoreFields(data),
    createTime: updateTime,
    updateTime
  };
}

const TEST_STRUCTURED_COLLECTIONS = [
  { stateKey: "groups", collectionId: "groups", includeItem: isTestSettingsGroup },
  { stateKey: "groups", collectionId: "archivedGroups", includeItem: (item) => !isTestSettingsGroup(item) },
  { stateKey: "courts", collectionId: "courts" },
  { stateKey: "players", collectionId: "players", includeItem: (item) => item?.active !== false && !item?.archivedAt },
  { stateKey: "players", collectionId: "archivedPlayers", includeItem: (item) => item?.active === false || Boolean(item?.archivedAt) },
  { stateKey: "sessions", collectionId: "sessions" },
  { stateKey: "activities", collectionId: "activities" },
  { stateKey: "paymentGroups", collectionId: "paymentGroups", includeItem: (item) => item?.active !== false },
  { stateKey: "paymentGroups", collectionId: "archivedPaymentGroups", includeItem: (item) => item?.active === false },
  { stateKey: "paymentTransactions", collectionId: "paymentTransactions" }
];

const TEST_SETTINGS_GROUP_IDS = ["group-friday", "group-saturday", "group-flexiday"];

function isTestSettingsGroup(item) {
  return TEST_SETTINGS_GROUP_IDS.includes(item?.id);
}

function testCollectionItemsForSpec(stateValue, spec) {
  const items = Array.isArray(stateValue?.[spec.stateKey]) ? stateValue[spec.stateKey] : [];
  return spec.includeItem ? items.filter((item) => spec.includeItem(item)) : items;
}

function structuredWorkspaceDocument(stateValue, version = 1, updateTime = "2026-07-03T03:00:00.000000Z", options = {}) {
  const collections = Object.fromEntries(
    TEST_STRUCTURED_COLLECTIONS.map((spec) => [
      spec.collectionId,
      testCollectionItemsForSpec(stateValue, spec).map((item) => item.id).filter(Boolean)
    ])
  );
  collections.advances = Object.keys(stateValue.advances || {});
  return firestoreDocument(
    "projects/home-kaish/databases/(default)/documents/adSmashers/main",
    {
      appId: "adSmashers",
      name: "AD Smashers Manager",
      schemaVersion: 1,
      version,
      updatedAt: updateTime,
      updatedBy: "admin@adsmashers.app",
      clientId: options.clientId || "",
      saveId: options.saveId || "",
      collections
    },
    updateTime
  );
}

function structuredList(collectionId, items, updateTime = "2026-07-03T03:00:00.000000Z") {
  return {
    documents: (items || []).map((item) =>
      firestoreDocument(`projects/home-kaish/databases/(default)/documents/adSmashers/main/${collectionId}/${item.id}`, item, updateTime)
    )
  };
}

function structuredAdvancesList(advances, updateTime = "2026-07-03T03:00:00.000000Z") {
  return {
    documents: Object.entries(advances || {}).map(([playerId, amount]) =>
      firestoreDocument(`projects/home-kaish/databases/(default)/documents/adSmashers/main/advances/${playerId}`, { playerId, amount }, updateTime)
    )
  };
}

function structuredAuditLogsList(items = [], updateTime = "2026-07-03T03:00:00.000000Z") {
  return {
    documents: (items || []).map((item) =>
      firestoreDocument(`projects/home-kaish/databases/(default)/documents/adSmashers/main/auditLogs/${item.id}`, item, updateTime)
    )
  };
}

function structuredFetchForState(stateValue, version = 1, updateTime = "2026-07-03T03:00:00.000000Z", options = {}) {
  return async (url) => {
    if (url.endsWith("/documents/adSmashers/main")) {
      return jsonResponse(200, structuredWorkspaceDocument(stateValue, version, updateTime, options));
    }
    if (url.endsWith("/documents/adSmashers/main/settings/current")) {
      return jsonResponse(200, firestoreDocument("projects/home-kaish/databases/(default)/documents/adSmashers/main/settings/current", stateValue.settings || {}, updateTime));
    }
    const collectionMap = Object.fromEntries(
      TEST_STRUCTURED_COLLECTIONS.map((spec) => [spec.collectionId, testCollectionItemsForSpec(stateValue, spec)])
    );
    const collectionMatch = url.match(/\/documents\/adSmashers\/main\/([^/?]+)\?pageSize=300/);
    if (collectionMatch) {
      const collectionId = collectionMatch[1];
      if (collectionId === "advances") return jsonResponse(200, structuredAdvancesList(stateValue.advances || {}, updateTime));
      if (collectionId === "auditLogs") return jsonResponse(200, structuredAuditLogsList([], updateTime));
      return jsonResponse(200, structuredList(collectionId, collectionMap[collectionId] || [], updateTime));
    }
    return jsonResponse(404, { error: { status: "NOT_FOUND", message: "Not found" } });
  };
}

test("session dates select the correct WhatsApp group", () => {
  const context = createAppContext();
  setAppState(context, baseFixture());

  assert.equal(run(context, 'sessionGroupIdFor({ date: "2026-07-03" })'), "group-friday");
  assert.equal(run(context, 'sessionGroupIdFor({ date: "2026-07-04" })'), "group-saturday");
  assert.equal(run(context, 'sessionGroupIdFor({ date: "2026-07-05" })'), "group-flexiday");
});

test("saved final list template does not re-add removed no-show copy on refresh", () => {
  const context = createAppContext();
  const finalListTemplate = [
    "List ordered based on timing of the vote.",
    "",
    "In case of cancellation, please update by {{no_show_deadline}}, so players in the waiting list have enough time to join."
  ].join("\n");

  setAppState(context, baseFixture({ settings: { finalListTemplate } }));

  assert.equal(run(context, "state.settings.finalListTemplate"), [
    "List ordered based on timing of the vote.",
    "",
    "{{final_list_cancellation_notice}}"
  ].join("\n"));
  assert.equal(run(context, "state.settings.finalListTemplate.includes('In case of no show')"), false);
});

test("final list message says no waiting list and uses group voting cancellation note", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Confirmed Player")],
      sessions: [
        baseSession({
          id: "no-waiting-session",
          expectedPlayers: 6,
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const message = run(context, "buildFinalListMessage(state.sessions[0])");
  assert.match(message, /Waiting List[\s\S]*No waiting list/);
  assert.doesNotMatch(message, /Waiting List[\s\S]*1\.\s*\n2\.\s*\n3\.\s*\n4\.\s*\n5\./);
  assert.match(message, /so our friends in the group have time to vote and join\./);
  assert.doesNotMatch(message, /players in the waiting list have enough time to join/);
});

test("final list message keeps numbered waiting players and waiting-list cancellation note", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Confirmed Player"), player("p2", "Waiting Player")],
      sessions: [
        baseSession({
          id: "waiting-session",
          expectedPlayers: 1,
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "response-2",
              playerId: "p2",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const message = run(context, "buildFinalListMessage(state.sessions[0])");
  assert.match(message, /Waiting List[\s\S]*1\. Waiting Player/);
  assert.match(message, /our friend in the waiting list has enough time to join\./);
  assert.doesNotMatch(message, /our friends in the group have time to vote and join/);
});

test("final list message uses friends for multiple waiting players", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Confirmed Player"), player("p2", "Waiting One"), player("p3", "Waiting Two")],
      sessions: [
        baseSession({
          id: "multiple-waiting-session",
          expectedPlayers: 1,
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "response-2",
              playerId: "p2",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "response-3",
              playerId: "p3",
              voteOrder: 3,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const message = run(context, "buildFinalListMessage(state.sessions[0])");
  assert.match(message, /Waiting List[\s\S]*1\. Waiting One[\s\S]*2\. Waiting Two/);
  assert.match(message, /our friends in the waiting list have enough time to join\./);
});

test("final list message shows default guests as player plus numbers", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Saravanan")],
      sessions: [
        baseSession({
          id: "guest-session",
          expectedPlayers: 3,
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in_plus_2",
              guestCount: 2,
              racketNeeded: false,
              rawOptions: ["I'm in +2"]
            }
          ]
        })
      ]
    })
  );

  const message = run(context, "buildFinalListMessage(state.sessions[0])");
  assert.match(message, /1\. Saravanan[\s\S]*2\. Saravanan \+1[\s\S]*3\. Saravanan \+2/);
  assert.doesNotMatch(message, /Saravanan Guest 1/);
  assert.doesNotMatch(message, /Saravanan Guest 2/);
});

test("normal booking messages stay unchanged when saved schedule lines migrate", () => {
  const context = createAppContext();
  const pollTemplate = [
    "Hi Makkalae 👋🏻, please vote here to join us on 🗓️ {{date}}.",
    "⏱️{{time}} - {{planned_courts}} courts {{booking_status}}",
    "⚡{{court_name}}",
    "📍{{location_link}}"
  ].join("\n");
  const finalListTemplate = [
    "🏸 {{date}} 🏸",
    "🕗 {{compact_time}} 🕗",
    "",
    "⚡{{court_name}}",
    "📍{{location_link}}",
    "",
    "✅ {{list_title}}",
    "{{court_sections}}",
    "{{final_list_cancellation_notice}}"
  ].join("\n");
  context.__legacyPollTemplate = pollTemplate;
  context.__legacyFinalListTemplate = finalListTemplate;
  setAppState(
    context,
    baseFixture({
      settings: { pollTemplate, finalListTemplate },
      sessions: [
        baseSession({
          id: "normal-message-session",
          bookedCourts: 2,
          plannedCourts: 2,
          expectedPlayers: 12,
          courtBookings: [{ startTime: "19:00", endTime: "21:00", courts: 2 }]
        })
      ]
    })
  );

  const expectedPoll = run(context, "renderTemplate(__legacyPollTemplate, templateData(state.sessions[0]))");
  const expectedFinalList = run(context, "renderTemplate(__legacyFinalListTemplate, templateData(state.sessions[0]))");

  assert.equal(run(context, "buildPollMessage(state.sessions[0])"), expectedPoll);
  assert.equal(run(context, "buildFinalListMessage(state.sessions[0])"), expectedFinalList);
  assert.equal(run(context, "state.settings.pollTemplate.includes('{{poll_schedule}}')"), true);
  assert.equal(run(context, "state.settings.finalListTemplate.includes('{{final_list_schedule}}')"), true);
  assert.equal(run(context, "state.settings.finalListTemplate.includes('{{court_sections}}')"), true);
  assert.equal(run(context, "templateData(state.sessions[0]).court_schedule"), "");
});

test("combination bookings show clear time-by-time schedules in Poll and Final List", () => {
  const context = createAppContext();
  const pollTemplate = [
    "Hi Makkalae 👋🏻, please vote here to join us on 🗓️ {{date}}.",
    "⏱️{{time}} - {{planned_courts}} courts {{booking_status}}",
    "⚡{{court_name}}",
    "📍{{location_link}}"
  ].join("\n");
  const finalListTemplate = [
    "🏸 {{date}} 🏸",
    "🕗 {{compact_time}} 🕗",
    "",
    "⚡{{court_name}}",
    "📍{{location_link}}",
    "",
    "✅ {{list_title}}",
    "{{court_sections}}",
    "{{final_list_cancellation_notice}}"
  ].join("\n");
  setAppState(
    context,
    baseFixture({
      settings: { pollTemplate, finalListTemplate },
      sessions: [
        baseSession({
          id: "combination-message-session",
          expectedPlayers: 18,
          courtBookings: [
            { startTime: "19:00", endTime: "21:00", courts: 2 },
            { startTime: "19:00", endTime: "20:00", courts: 1 }
          ]
        })
      ]
    })
  );

  const expectedSchedule = [
    "🏟️ Courts booked by time:",
    "• 7:00 PM to 8:00 PM: 3 courts",
    "• 8:00 PM to 9:00 PM: 2 courts"
  ].join("\n");
  const pollMessage = run(context, "buildPollMessage(state.sessions[0])");
  const finalListMessage = run(context, "buildFinalListMessage(state.sessions[0])");

  assert.match(pollMessage, /⏱️7:00 to 9:00 PM/);
  assert.match(finalListMessage, /🕗 7:00 to 9:00 PM 🕗/);
  assert.equal(pollMessage.includes(expectedSchedule), true);
  assert.equal(finalListMessage.includes(expectedSchedule), true);
  assert.equal(run(context, "templateData(state.sessions[0]).court_schedule"), expectedSchedule);
  assert.doesNotMatch(pollMessage, /3\s*→\s*2/);
  assert.doesNotMatch(finalListMessage, /3\s*→\s*2/);
  assert.equal((pollMessage.match(/Courts booked by time:/g) || []).length, 1);
  assert.equal((finalListMessage.match(/Courts booked by time:/g) || []).length, 1);
  assert.match(pollMessage, /2 courts\n\n⚡Court One/);
});

test("combination schedule wording follows booking status and court plurality", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      sessions: [
        baseSession({
          id: "prebooked-combination-message-session",
          bookingStatus: "Pre-booked",
          courtBookings: [
            { startTime: "18:00", endTime: "19:00", courts: 1 },
            { startTime: "19:00", endTime: "20:00", courts: 2 }
          ]
        })
      ]
    })
  );

  const schedule = run(context, "templateData(state.sessions[0]).court_schedule");
  assert.match(schedule, /Courts pre-booked by time:/);
  assert.match(schedule, /6:00 PM to 7:00 PM: 1 court/);
  assert.match(schedule, /7:00 PM to 8:00 PM: 2 courts/);
});

test("booking court stays pinned before alphabetical court names", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      courts: [
        court("court-z", "Zeta Sports"),
        court("court-booking", "Booking"),
        court("court-alpha", "Alpha Sports")
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "orderedCourtOptions().map((item) => item.name)"), [
    "Booking",
    "Alpha Sports",
    "Zeta Sports"
  ]);
});

test("activity notes and player list move to the details modal", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "p1" },
      players: [player("p1", "Kabilesh"), player("p2", "Aishu")],
      activities: [
        {
          id: "activity-notes",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 100,
          paidById: "p1",
          playerIds: ["p1", "p2"],
          notes: "Paid by cash after the game.",
          shares: {}
        }
      ]
    })
  );

  assert.equal(run(context, "state.activities[0].notes"), "Paid by cash after the game.");
  assert.match(run(context, "activitySearchText(state.activities[0])"), /Paid by cash/);
  const rowHtml = run(context, "renderActivityRow(state.activities[0])");
  assert.match(rowHtml, /open-activity-details/);
  assert.ok(rowHtml.indexOf("open-activity-details") < rowHtml.indexOf("edit-activity"));
  assert.doesNotMatch(rowHtml, /Notes:/);
  assert.doesNotMatch(rowHtml, /Paid by cash after the game\./);
  assert.doesNotMatch(rowHtml, /Kabilesh, Aishu/);

  const detailsHtml = run(context, 'renderActivityDetailsModal("activity-notes")');
  assert.match(detailsHtml, /Contributions and Split/);
  assert.match(detailsHtml, /Kabilesh/);
  assert.match(detailsHtml, /Aishu/);
  assert.match(detailsHtml, /Notes/);
  assert.match(detailsHtml, /Paid by cash after the game\./);
});

test("activity editor keeps every field editable after payments exist", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "p1" },
      players: [player("p1", "Kabilesh"), player("p2", "Aishu")],
      activities: [
        {
          id: "paid-activity",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 100,
          paidById: "p1",
          playerIds: ["p1", "p2"],
          notes: "Original note",
          shares: {
            p1: { playerId: "p1", amount: 50, paidAmount: 50, paidBySelf: true, status: "Paid" },
            p2: { playerId: "p2", amount: 50, paidAmount: 50, paidBySelf: false, status: "Paid" }
          }
        }
      ]
    })
  );
  run(
    context,
    `
      const activity = state.activities[0];
      activityDraft = {
        id: activity.id,
        name: activity.name,
        date: activity.date,
        totalPaid: String(activity.totalPaid),
        paidById: activity.paidById,
        contributions: activityContributions(activity).map((contribution) => ({
          playerId: contribution.playerId,
          amount: String(contribution.amount)
        })),
        playerIds: [...activity.playerIds],
        splitMode: activity.splitMode,
        splitValues: { ...activity.splitValues },
        notes: activity.notes
      };
    `
  );

  const html = run(context, "renderActivityModal()");
  assert.doesNotMatch(html, /Payments already exist for this activity/);
  assert.doesNotMatch(html, /name="date"[^>]*readonly/);
  assert.doesNotMatch(html, /name="totalPaid"[^>]*readonly/);
  assert.match(html, /name="contributionPlayerId"/);
  assert.match(html, /name="contributionAmount"/);
  assert.match(html, /aria-label="Equal"/);
  assert.match(html, /aria-label="Manual"/);
  assert.match(html, /aria-label="Percentage"/);
  assert.match(html, /aria-label="No\. of Shares"/);
  assert.doesNotMatch(html, /data-action="open-activity-players"[^>]*disabled/);
});

test("legacy activities migrate to one payer, Equal split, and the configured settlement owner", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [player("owner", "Kabilesh"), player("member", "Yogesh")],
      activities: [
        {
          id: "legacy-activity",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 100,
          paidById: "owner",
          playerIds: ["owner", "member"],
          shares: {
            owner: { playerId: "owner", amount: 50, paidAmount: 50, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 50, paidAmount: 20, paidBySelf: false, status: "Partial" }
          }
        }
      ]
    })
  );

  assert.equal(run(context, 'state.activities[0].settlementOwnerId'), "owner");
  assert.equal(run(context, 'state.activities[0].splitMode'), "equal");
  assert.deepEqual(jsonValue(context, 'state.activities[0].contributions'), [{ playerId: "owner", amount: 100 }]);
  assert.equal(run(context, 'state.activities[0].shares.owner.allocatedAmount'), 50);
  assert.equal(run(context, 'state.activities[0].shares.owner.amount'), 0);
  assert.equal(run(context, 'state.activities[0].shares.member.allocatedAmount'), 50);
  assert.equal(run(context, 'state.activities[0].shares.member.paidAmount'), 20);
  assert.equal(run(context, 'playerBalance("member")'), 30);
});

test("activity split modes allocate exact cents and reject invalid values", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [player("owner", "Kabilesh"), player("a", "Aishu"), player("b", "Yogesh")]
    })
  );

  const equal = jsonValue(context, `activitySplitValidation({
    totalPaid: 100,
    playerIds: ["owner", "a", "b"],
    splitMode: "equal",
    splitValues: {},
    settlementOwnerId: "owner",
    shares: {}
  })`);
  assert.deepEqual(equal.amounts, { owner: 33.34, a: 33.33, b: 33.33 });

  const manual = jsonValue(context, `activitySplitValidation({
    totalPaid: 100,
    playerIds: ["owner", "a", "b"],
    splitMode: "manual",
    splitValues: { owner: 10, a: 20, b: 70 },
    settlementOwnerId: "owner",
    shares: {}
  })`);
  assert.equal(manual.valid, true);
  assert.deepEqual(manual.amounts, { owner: 10, a: 20, b: 70 });

  const percentage = jsonValue(context, `activitySplitValidation({
    totalPaid: 99.99,
    playerIds: ["owner", "a", "b"],
    splitMode: "percentage",
    splitValues: { owner: 10, a: 30, b: 60 },
    settlementOwnerId: "owner",
    shares: {}
  })`);
  assert.equal(percentage.valid, true);
  assert.equal(Number(Object.values(percentage.amounts).reduce((total, amount) => total + amount, 0).toFixed(2)), 99.99);
  assert.deepEqual(percentage.amounts, { owner: 10, a: 30, b: 59.99 });

  const shares = jsonValue(context, `activitySplitValidation({
    totalPaid: 100,
    playerIds: ["owner", "a", "b"],
    splitMode: "shares",
    splitValues: { owner: 2, a: 1, b: 1 },
    settlementOwnerId: "owner",
    shares: {}
  })`);
  assert.equal(shares.valid, true);
  assert.deepEqual(shares.amounts, { owner: 50, a: 25, b: 25 });

  assert.equal(run(context, `activitySplitValidation({ totalPaid: 100, playerIds: ["owner", "a"], splitMode: "manual", splitValues: { owner: 40, a: 50 } }).valid`), false);
  assert.equal(run(context, `activitySplitValidation({ totalPaid: 100, playerIds: ["owner", "a"], splitMode: "percentage", splitValues: { owner: 40, a: 50 } }).valid`), false);
  assert.equal(run(context, `activitySplitValidation({ totalPaid: 100, playerIds: ["owner", "a"], splitMode: "shares", splitValues: { owner: 1, a: 0 } }).valid`), false);
});

test("multi-payer activity nets every non-organizer player to Due or Credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [
        player("owner", "Kabilesh"),
        player("payer", "Yogesh"),
        player("member-a", "Aishu"),
        player("member-b", "Danish")
      ],
      activities: [
        {
          id: "multi-payer-activity",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 100,
          contributions: [
            { playerId: "owner", amount: 70 },
            { playerId: "payer", amount: 30 }
          ],
          playerIds: ["owner", "payer", "member-a", "member-b"],
          splitMode: "equal",
          splitValues: {},
          shares: {}
        }
      ]
    })
  );

  assert.deepEqual(jsonValue(context, `Object.fromEntries(Object.entries(state.activities[0].shares).map(([id, share]) => [id, {
    allocatedAmount: share.allocatedAmount,
    contributionAmount: share.contributionAmount,
    amount: share.amount
  }]))`), {
    owner: { allocatedAmount: 25, contributionAmount: 70, amount: 0 },
    payer: { allocatedAmount: 25, contributionAmount: 30, amount: 0 },
    "member-a": { allocatedAmount: 25, contributionAmount: 0, amount: 25 },
    "member-b": { allocatedAmount: 25, contributionAmount: 0, amount: 25 }
  });
  assert.equal(run(context, 'activityGeneratedCreditAmount(state.activities[0], "payer")'), 5);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 5);
  assert.equal(run(context, 'playerNetBalance("payer")'), -5);
  assert.equal(run(context, 'playerBalance("member-a")'), 25);
  assert.equal(run(context, 'playerBalance("member-b")'), 25);
  assert.equal(run(context, 'activityOutstandingAfterCoverage(state.activities[0])'), 50);
});

test("activity-generated Credit covers the payer's own later due", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [
        player("owner", "Kabilesh"),
        player("payer", "Yogesh"),
        player("member", "Aishu"),
        player("other", "Danish"),
        player("source-other", "Kalai")
      ],
      activities: [
        {
          id: "credit-source",
          name: "Dinner",
          date: isoDateFromToday(-2),
          totalPaid: 100,
          contributions: [{ playerId: "owner", amount: 50 }, { playerId: "payer", amount: 50 }],
          playerIds: ["owner", "payer", "other", "source-other"],
          splitMode: "equal",
          shares: {}
        },
        {
          id: "later-due",
          name: "Movie",
          date: isoDateFromToday(-1),
          totalPaid: 60,
          contributions: [{ playerId: "owner", amount: 60 }],
          playerIds: ["owner", "payer"],
          splitMode: "equal",
          shares: {}
        }
      ]
    })
  );

  assert.equal(run(context, 'activityGeneratedCreditAmount(state.activities[0], "payer")'), 25);
  assert.equal(run(context, 'shareCoverageDetails(state.activities[1], state.activities[1].shares.payer).ownCreditApplied'), 25);
  assert.equal(run(context, 'playerBalance("payer")'), 5);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
});

test("activity-generated Credit can cover the payer's payment-group member", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [
        player("owner", "Kabilesh"),
        player("payer", "Yogesh"),
        player("member", "Aishu"),
        player("other", "Danish"),
        player("source-other", "Kalai")
      ],
      paymentGroups: [
        { id: "payer-group", name: "Yogesh", payerId: "payer", playerIds: ["payer", "member"], guests: [], active: true }
      ],
      activities: [
        {
          id: "group-credit-source",
          name: "Dinner",
          date: isoDateFromToday(-2),
          totalPaid: 100,
          contributions: [{ playerId: "owner", amount: 50 }, { playerId: "payer", amount: 50 }],
          playerIds: ["owner", "payer", "other", "source-other"],
          splitMode: "equal",
          shares: {}
        },
        {
          id: "group-member-due",
          name: "Movie",
          date: isoDateFromToday(-1),
          totalPaid: 40,
          contributions: [{ playerId: "owner", amount: 40 }],
          playerIds: ["owner", "member"],
          splitMode: "equal",
          shares: {}
        }
      ]
    })
  );

  assert.equal(run(context, 'shareCoverageDetails(state.activities[1], state.activities[1].shares.member).groupCreditApplied'), 20);
  assert.equal(run(context, 'ledgerCoverageSnapshot().players.get("payer").groupCreditProvided'), 20);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 5);
});

test("deleting an activity removes its derived Credit without creating stored Credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [player("owner", "Kabilesh"), player("payer", "Yogesh"), player("a", "Aishu"), player("b", "Danish")],
      activities: [
        {
          id: "derived-credit-activity",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 100,
          contributions: [{ playerId: "owner", amount: 50 }, { playerId: "payer", amount: 50 }],
          playerIds: ["owner", "payer", "a", "b"],
          splitMode: "equal",
          shares: {}
        }
      ]
    })
  );

  assert.equal(run(context, 'playerRemainingCredit("payer")'), 25);
  run(context, "showToast = () => {}; render = () => {}; saveState = () => {};");
  context.__deleteDerivedCreditActivity = { dataset: { deleteType: "activity", activity: "derived-credit-activity" } };
  assert.equal(run(context, "executeConfirmedDelete(__deleteDerivedCreditActivity)"), true);
  assert.equal(run(context, "state.activities.length"), 0);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'playerAdvance("payer")'), 0);
});

test("activity split selector is icon-only with accessible names", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [player("owner", "Kabilesh"), player("member", "Aishu")]
    })
  );
  run(context, `
    activityDraft = createActivityDraft();
    activityDraft.totalPaid = "100";
    activityDraft.playerIds = ["owner", "member"];
  `);

  const html = run(context, "renderActivitySplitEditor()");
  assert.equal((html.match(/name="splitMode"/g) || []).length, 4);
  assert.match(html, /value="equal"[^>]*aria-label="Equal"/);
  assert.match(html, /value="manual"[^>]*aria-label="Manual"/);
  assert.match(html, /value="percentage"[^>]*aria-label="Percentage"/);
  assert.match(html, /value="shares"[^>]*aria-label="No\. of Shares"/);
  assert.equal((html.match(/activity-split-mode-icon/g) || []).length, 4);
  assert.doesNotMatch(html, />Equal</);
  assert.doesNotMatch(html, />Manual</);
  assert.doesNotMatch(html, />Percentage</);
  assert.doesNotMatch(html, />No\. of Shares</);
});

test("activity edits recalculate shares and return excess receipt cash as payer Credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [player("owner", "Kabilesh"), player("member", "Yogesh"), player("new-payer", "Aishu")],
      activities: [
        {
          id: "editable-activity",
          name: "Movie",
          date: isoDateFromToday(-2),
          totalPaid: 100,
          paidById: "owner",
          playerIds: ["owner", "member"],
          shares: {
            owner: { playerId: "owner", amount: 50, paidAmount: 50, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 50, paidAmount: 50, paidBySelf: false, status: "Paid" }
          }
        }
      ],
      paymentTransactions: [
        {
          id: "member-receipt",
          type: "player-payment",
          date: isoDateFromToday(-1),
          paidById: "member",
          playerIds: ["member"],
          amountPaid: 50,
          appliedAmount: 50,
          advanceAmount: 0,
          allocations: [{ type: "activity", playerId: "member", activityId: "editable-activity", amount: 50 }]
        }
      ]
    })
  );
  context.__updatedActivityDate = isoDateFromToday(-1);

  run(
    context,
    `
      const existing = state.activities[0];
      const updated = normalizeActivity({
        id: existing.id,
        name: "Movie Updated",
        date: __updatedActivityDate,
        totalPaid: 120,
        paidById: "owner",
        contributions: [{ playerId: "owner", amount: 120 }],
        settlementOwnerId: "owner",
        playerIds: ["owner", "member", "new-payer"],
        notes: "Recalculated",
        shares: {}
      });
      reconcileActivityFinancials(existing, updated, "activity-edit");
      state.activities[0] = updated;
    `
  );

  assert.deepEqual(jsonValue(context, 'state.activities[0].playerIds'), ["owner", "member", "new-payer"]);
  assert.equal(run(context, 'state.activities[0].paidById'), "owner");
  assert.equal(run(context, 'state.activities[0].shares.owner.amount'), 0);
  assert.equal(run(context, 'state.activities[0].shares.owner.paidAmount'), 0);
  assert.equal(run(context, 'state.activities[0].shares.member.paidAmount'), 40);
  assert.equal(run(context, 'state.activities[0].shares.member.status'), "Paid");
  assert.equal(run(context, 'state.activities[0].shares["new-payer"].paidBySelf'), false);
  assert.equal(run(context, 'state.activities[0].shares["new-payer"].amount'), 40);
  assert.equal(run(context, 'state.paymentTransactions[0].appliedAmount'), 40);
  assert.equal(run(context, 'state.paymentTransactions[0].advanceAmount'), 10);
  assert.deepEqual(jsonValue(context, 'state.paymentTransactions[0].allocations'), [
    { type: "activity", playerId: "member", sessionId: "", activityId: "editable-activity", amount: 40 },
    { type: "advance", playerId: "member", sessionId: "", activityId: "", amount: 10 }
  ]);
  assert.equal(run(context, 'playerRemainingCredit("member")'), 10);
  assert.equal(run(context, 'playerBalance("owner")'), 0);
  assert.equal(run(context, 'playerBalance("new-payer")'), 40);
});

test("increasing an activity total preserves recorded cash and creates only the new due", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [player("owner", "Kabilesh"), player("member", "Yogesh")],
      activities: [
        {
          id: "increased-activity",
          name: "Dinner",
          date: isoDateFromToday(-2),
          totalPaid: 100,
          paidById: "owner",
          playerIds: ["owner", "member"],
          shares: {
            owner: { playerId: "owner", amount: 50, paidAmount: 50, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 50, paidAmount: 50, paidBySelf: false, status: "Paid" }
          }
        }
      ],
      paymentTransactions: [
        {
          id: "member-receipt",
          type: "player-payment",
          date: isoDateFromToday(-1),
          paidById: "member",
          playerIds: ["member"],
          amountPaid: 50,
          appliedAmount: 50,
          advanceAmount: 0,
          allocations: [{ type: "activity", playerId: "member", activityId: "increased-activity", amount: 50 }]
        }
      ]
    })
  );

  run(
    context,
    `
      const existing = state.activities[0];
      const updated = normalizeActivity({ ...existing, totalPaid: 160, shares: {} });
      reconcileActivityFinancials(existing, updated, "activity-edit");
      state.activities[0] = updated;
    `
  );

  assert.equal(run(context, 'state.activities[0].shares.member.amount'), 80);
  assert.equal(run(context, 'state.activities[0].shares.member.paidAmount'), 50);
  assert.equal(run(context, 'state.activities[0].shares.member.status'), "Partial");
  assert.equal(run(context, 'state.paymentTransactions[0].appliedAmount'), 50);
  assert.equal(run(context, 'state.paymentTransactions[0].advanceAmount'), 0);
  assert.equal(run(context, 'playerRemainingCredit("member")'), 0);
  assert.equal(run(context, 'playerBalance("member")'), 30);
});

test("changing activity contributions recalculates owner-relative Credit and preserves old receipt cash", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "owner" },
      players: [player("owner", "Kabilesh"), player("member", "Yogesh")],
      activities: [
        {
          id: "payer-change-activity",
          name: "Movie",
          date: isoDateFromToday(-2),
          totalPaid: 100,
          paidById: "owner",
          playerIds: ["owner", "member"],
          shares: {
            owner: { playerId: "owner", amount: 50, paidAmount: 50, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 50, paidAmount: 50, paidBySelf: false, status: "Paid" }
          }
        }
      ],
      paymentTransactions: [
        {
          id: "member-receipt",
          type: "player-payment",
          date: isoDateFromToday(-1),
          paidById: "member",
          playerIds: ["member"],
          amountPaid: 50,
          appliedAmount: 50,
          advanceAmount: 0,
          allocations: [{ type: "activity", playerId: "member", activityId: "payer-change-activity", amount: 50 }]
        }
      ]
    })
  );

  run(
    context,
    `
      const existing = state.activities[0];
      const updated = normalizeActivity({
        ...existing,
        paidById: "member",
        contributions: [{ playerId: "member", amount: 100 }],
        shares: {}
      });
      reconcileActivityFinancials(existing, updated, "activity-edit");
      state.activities[0] = updated;
    `
  );

  assert.equal(run(context, 'state.activities[0].shares.member.paidBySelf'), true);
  assert.equal(run(context, 'state.activities[0].shares.owner.paidAmount'), 0);
  assert.equal(run(context, 'state.paymentTransactions[0].appliedAmount'), 0);
  assert.equal(run(context, 'state.paymentTransactions[0].advanceAmount'), 50);
  assert.deepEqual(jsonValue(context, 'state.paymentTransactions[0].allocations'), [
    { type: "advance", playerId: "member", sessionId: "", activityId: "", amount: 50 }
  ]);
  assert.equal(run(context, 'activityGeneratedCreditAmount(state.activities[0], "member")'), 50);
  assert.equal(run(context, 'playerRemainingCredit("member")'), 100);
  assert.equal(run(context, 'playerBalance("owner")'), 0);
});

test("deleting a paid activity returns receipt cash as Credit and retains the receipt", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("owner", "Kabilesh"), player("member", "Yogesh")],
      activities: [
        {
          id: "deletable-activity",
          name: "Movie",
          date: isoDateFromToday(-2),
          totalPaid: 100,
          paidById: "owner",
          playerIds: ["owner", "member"],
          shares: {
            owner: { playerId: "owner", amount: 50, paidAmount: 50, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 50, paidAmount: 50, paidBySelf: false, status: "Paid" }
          }
        }
      ],
      paymentTransactions: [
        {
          id: "member-receipt",
          type: "player-payment",
          date: isoDateFromToday(-1),
          paidById: "member",
          playerIds: ["member"],
          amountPaid: 50,
          appliedAmount: 50,
          advanceAmount: 0,
          allocations: [{ type: "activity", playerId: "member", activityId: "deletable-activity", amount: 50 }]
        }
      ]
    })
  );
  run(context, "showToast = () => {}; render = () => {}; saveState = () => {};");
  context.__deleteActivityTarget = { dataset: { deleteType: "activity", activity: "deletable-activity" } };

  assert.equal(run(context, "executeConfirmedDelete(__deleteActivityTarget)"), true);
  assert.equal(run(context, "state.activities.length"), 0);
  assert.equal(run(context, 'state.paymentTransactions.find((transaction) => transaction.id === "member-receipt").status'), "active");
  assert.equal(run(context, 'state.paymentTransactions.find((transaction) => transaction.id === "member-receipt").appliedAmount'), 0);
  assert.equal(run(context, 'state.paymentTransactions.find((transaction) => transaction.id === "member-receipt").advanceAmount'), 50);
  assert.deepEqual(jsonValue(context, 'state.paymentTransactions.find((transaction) => transaction.id === "member-receipt").allocations'), [
    { type: "advance", playerId: "member", sessionId: "", activityId: "", amount: 50 }
  ]);
  assert.equal(run(context, 'playerRemainingCredit("member")'), 50);
});

test("deleting a legacy paid activity returns direct cash as player Credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("owner", "Kabilesh"), player("member", "Yogesh")],
      activities: [
        {
          id: "legacy-paid-activity",
          name: "Dinner",
          date: isoDateFromToday(-3),
          totalPaid: 100,
          paidById: "owner",
          playerIds: ["owner", "member"],
          shares: {
            owner: { playerId: "owner", amount: 50, paidAmount: 50, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 50, paidAmount: 50, paidBySelf: false, status: "Paid" }
          }
        }
      ],
      paymentTransactions: []
    })
  );
  run(context, "showToast = () => {}; render = () => {}; saveState = () => {};");
  context.__deleteActivityTarget = { dataset: { deleteType: "activity", activity: "legacy-paid-activity" } };

  assert.equal(run(context, "executeConfirmedDelete(__deleteActivityTarget)"), true);
  assert.equal(run(context, "state.activities.length"), 0);
  assert.equal(run(context, 'playerRemainingCredit("member")'), 50);
  assert.equal(run(context, 'state.paymentTransactions.some((transaction) => transaction.type === "activity-payment-adjustment")'), true);
});

test("players with zero attendance move to the end without payment copy action", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "zero" },
      players: [
        player("zero", "Abdul"),
        player("attended", "Aishu"),
        player("later", "Kabilesh")
      ],
      sessions: [
        baseSession({
          responses: [
            {
              id: "response-attended",
              playerId: "attended",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const orderedIds = jsonValue(context, "playersWithRolesFirst().map((item) => item.id)");
  assert.deepEqual(orderedIds, ["attended", "zero", "later"]);
  const html = run(context, "renderPlayers()");
  assert.doesNotMatch(html, /data-action="copy-player-payment-history"/);
  assert.doesNotMatch(html, /Copy Payment History/);
});

test("payment summary previews use current ledger totals and keep history transaction-only", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Aishu"), player("payer", "Kabilesh")],
      sessions: [
        baseSession({
          id: "copy-session",
          responses: [
            {
              id: "copy-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        }),
        baseSession({
          id: "copy-session-extra",
          responses: [
            {
              id: "copy-response-extra",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ],
      activities: [
        {
          id: "dinner",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 30,
          paidById: "payer",
          playerIds: ["p1", "payer"],
          shares: {
            p1: { playerId: "p1", amount: 15, paidAmount: 5, paidBySelf: false, status: "Partial" },
            payer: { playerId: "payer", amount: 15, paidAmount: 15, paidBySelf: true, status: "Paid" }
          }
        }
      ],
      paymentGroups: [
        {
          id: "copy-group",
          name: "Aishu Group",
          payerId: "payer",
          playerIds: ["payer", "p1"],
          guests: [],
          active: true
        }
      ],
      paymentTransactions: [
        {
          id: "copy-player-payment",
          createdAt: "2026-06-01T10:00:00.000Z",
          type: "player-payment",
          date: "2026-06-01",
          paidById: "p1",
          groupId: "",
          playerIds: ["p1"],
          amountPaid: 10,
          appliedAmount: 10,
          advanceAmount: 0,
          allocations: [{ type: "session", playerId: "p1", sessionId: "copy-session", amount: 10 }]
        },
        {
          id: "copy-group-payment",
          createdAt: "2026-06-08T10:00:00.000Z",
          type: "group-payment",
          date: "2026-06-08",
          paidById: "payer",
          groupId: "copy-group",
          playerIds: ["payer", "p1"],
          amountPaid: 15,
          appliedAmount: 15,
          advanceAmount: 0,
          allocations: [
            { type: "session", playerId: "p1", sessionId: "copy-session-extra", amount: 5 },
            { type: "activity", playerId: "p1", activityId: "dinner", amount: 10 }
          ]
        }
      ],
      advances: { p1: 5 }
    })
  );
  run(
    context,
    `
      const session = getSession("copy-session");
      session.payments.p1.paidAmount = 10;
      session.payments.p1.status = "Partial";
    `
  );

  const text = run(context, 'buildPlayerPaymentSummaryCopy("p1")');
  assert.match(text, /\*Payment Summary - Aishu\*/);
  assert.match(text, /\*Payments from the start\*/);
  assert.match(text, /Aishu paid 10 AED \(10 AED applied\)/);
  assert.match(text, /Kabilesh paid 15 AED for Aishu via Aishu Group/);
  assert.ok(text.indexOf("Aishu paid 10 AED") < text.indexOf("Kabilesh paid 15 AED"));
  assert.match(text, /\*Current dues\*/);
  assert.match(text, /Due before adjustments: 40 AED/);
  assert.match(text, /Credit applied: 5 AED/);
  assert.match(text, /\*Amount due: 35 AED\*/);
  assert.match(text, /\*Pending items\*[\s\S]*Dinner: 5 AED/);
  assert.equal((text.match(/session: (?:20|10) AED/g) || []).length, 2);
  assert.doesNotMatch(text, /Advance applied/);
  assert.doesNotMatch(text, /Payment Transactions|Cash recorded|Attendance:/);
  assert.match(text, /_This is an automated message generated via AD Smashers Manager app\._$/);

  const dueText = run(context, 'buildPlayerPaymentReminderCopy("p1")');
  assert.match(dueText, /\*Payment Reminder - Aishu\*/);
  assert.match(dueText, /\*Contributions\*/);
  assert.doesNotMatch(dueText, /\*Usage by member\*|\*Aishu total:/);
  assert.match(dueText, /\*Amount Due: 35 AED\*/);
  assert.match(dueText, /Dinner: 15 AED/);
  assert.doesNotMatch(dueText, /Payments from the start|Pending items|Due before adjustments/);
  assert.match(dueText, /_This is an automated message generated via AD Smashers Manager app\._$/);

  const modalHtml = run(context, 'renderPlayerPaymentSummaryModal("p1")');
  assert.match(modalHtml, /Weekly Statement/);
  assert.match(modalHtml, /Shareable preview/);
  assert.match(modalHtml, /Complete Statement/);
  assert.doesNotMatch(modalHtml, /Due Reminder/);
  assert.ok(modalHtml.indexOf('data-summary-mode="weekly"') < modalHtml.indexOf('data-summary-mode="complete"'));
  assert.match(modalHtml, /summary-mode-option active[^>]*aria-selected="true"[^>]*data-action="set-payment-summary-mode"[^>]*data-summary-mode="weekly"/);
  assert.match(modalHtml, /Copy Weekly Statement/);
  assert.match(modalHtml, /copy-payment-statement/);
  assert.doesNotMatch(modalHtml, /Copy Full History|Copy Due History/);
  const summaryModalHtml = run(context, 'renderPlayerPaymentSummaryModal("p1", "summary")');
  assert.match(summaryModalHtml, /Copy Complete Statement/);
  assert.match(summaryModalHtml, /Original payment records/);

  const groupCardHtml = run(context, 'renderPaymentGroupCard(getPaymentGroup("copy-group"))');
  assert.match(groupCardHtml, /open-payment-group-summary/);
  assert.match(groupCardHtml, /View Payment Summary/);
  assert.match(groupCardHtml, /payment-group-details/);
  const groupAmountInput = groupCardHtml.match(/<input[^>]*name="amountPaid"[^>]*>/)?.[0] || "";
  assert.ok(groupAmountInput);
  assert.doesNotMatch(groupAmountInput, /\svalue=/);
  assert.match(groupAmountInput, /placeholder="0"/);

  const groupModalHtml = run(context, 'renderPaymentGroupSummaryModal("copy-group")');
  assert.match(groupModalHtml, /Weekly Statement/);
  assert.match(groupModalHtml, /Shareable preview/);
  assert.ok(groupModalHtml.indexOf('data-summary-mode="weekly"') < groupModalHtml.indexOf('data-summary-mode="complete"'));
  assert.match(groupModalHtml, /Copy Weekly Statement/);
  assert.match(groupModalHtml, /copy-payment-statement/);

  const groupText = run(context, 'buildPaymentGroupSummaryCopy("copy-group")');
  assert.match(groupText, /\*Payment Summary - Aishu Group\*/);
  assert.match(groupText, /Members: Kabilesh, Aishu/);
  assert.match(groupText, /\*Per-person charges\*/);
  assert.match(groupText, /\*Payments received\*[\s\S]*Aishu paid 10 AED[\s\S]*Kabilesh paid 15 AED/);
  assert.match(groupText, /\*Remaining due: 35 AED\*/);
  assert.doesNotMatch(groupText, /By member|Pending items|Paid by:|Aishu - 35 AED due/);
  assert.match(groupText, /_This is an automated message generated via AD Smashers Manager app\._$/);
  assert.equal(run(context, 'paymentGroupSummaryPlayerIds(getPaymentGroup("copy-group")).reduce((total, id) => total + paymentSummaryCoverage([id]).balance, 0)'), 35);

  const groupReminder = run(context, 'buildPaymentGroupReminderCopy("copy-group")');
  assert.match(groupReminder, /\*Payment Reminder - Aishu Group\*/);
  assert.match(groupReminder, /\*Aishu\*/);
  assert.match(groupReminder, /\*Amount Due: 35 AED\*/);
  assert.doesNotMatch(groupReminder, /Payments from the start|Kabilesh paid 15 AED/);
  assert.match(groupReminder, /_This is an automated message generated via AD Smashers Manager app\._$/);

  const playerHistoryHtml = run(context, 'renderPaymentHistoryModal("p1")');
  assert.match(playerHistoryHtml, /Player Payment/);
  assert.match(playerHistoryHtml, /Aishu Group/);
  assert.doesNotMatch(playerHistoryHtml, /Current Records|Dinner|Pending items/);
  const groupHistoryHtml = run(context, 'renderGroupPaymentHistoryModal("copy-group")');
  assert.match(groupHistoryHtml, /Aishu Group/);
  assert.doesNotMatch(groupHistoryHtml, /Current Allocation|Credit applied|Pending items/);
});

function groupSummaryFixture(ids = ["a", "b", "c"], rate = 100) {
  return baseFixture({
    players: ids.map((id) => player(id, id.toUpperCase())),
    paymentGroups: [{ id: "summary-group", name: "QA Group", payerId: ids[0], playerIds: ids, guests: [], active: true }],
    sessions: [baseSession({
      id: "summary-session",
      perPersonAmount: rate,
      responses: ids.map((id, index) => ({
        id: `response-${id}`, playerId: id, voteOrder: index + 1,
        attendanceChoice: "in", guestCount: 0, rawOptions: ["I'm in"]
      }))
    })]
  });
}

function duePeriodFixture() {
  const fixture = groupSummaryFixture(["a"], 100);
  fixture.sessions[0].id = "last-week";
  fixture.sessions[0].date = "2026-09-18";
  fixture.sessions[0].type = "Last week";
  return fixture;
}

function addThisWeekSession(context) {
  installFakeDate(context, "2026-09-27T12:00:00Z");
  run(context, `
    state.sessions[0].type = "Last week";
    const nextSession = JSON.parse(JSON.stringify(state.sessions[0]));
    nextSession.id = "this-week";
    nextSession.date = "2026-09-25";
    nextSession.type = "This week";
    nextSession.payments = {};
    state.sessions.push(nextSession);
    syncSessionPayments(nextSession);
  `);
}

function assertDueStatementReconciles(context, playerIds) {
  const totals = jsonValue(context, `(() => {
    const ids = ${JSON.stringify(playerIds)};
    const snapshot = ledgerCoverageSnapshot();
    const charges = paymentSummaryChargeItems(ids, { includeDirectActivityPayments: true });
    const period = paymentReminderPeriod(charges, paymentReminderFunding(ids, snapshot, charges));
    const coverage = paymentSummaryCoverage(ids, snapshot);
    return {
      used: ledgerMoney(period.items.reduce((sum, item) => sum + item.charges.reduce((sub, charge) => sub + charge.amount, 0), 0)),
      contributed: ledgerMoney(period.contributions.reduce((sum, row) => sum + row.amount, 0)),
      due: coverage.balance, credit: coverage.remainingCredit, advance: coverage.remainingAdvance
    };
  })()`);
  assert.equal(Number((totals.used - totals.contributed).toFixed(2)), Number((totals.due - totals.credit - totals.advance).toFixed(2)));
}

test("a single unpaid session produces a compact individual reminder without empty or repeated totals", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-27T12:00:00Z");
  const fixture = groupSummaryFixture(["a"], 25);
  fixture.sessions[0].date = "2026-09-25";
  setAppState(context, fixture);
  const before = jsonValue(context, "state");
  const text = run(context, 'buildPlayerPaymentReminderCopy("a")');
  assert.equal(text, [
    "*Payment Reminder - A*", "",
    "- Fri, Sep 25 Friday session: 25 AED", "",
    "*Amount Due: 25 AED*", "",
    "Please share the payment via Aani. If not available, DM me for A/C details.", "",
    "_This is an automated message generated via AD Smashers Manager app._"
  ].join("\n"));
  assert.ok(run(context, 'renderPlayerPaymentSummaryModal("a")').includes(run(context, 'escapeHtml(buildPaymentStatementCopy({playerId:"a"}))')));
  run(context, 'render = () => {}; copyText = value => { globalThis.copiedText = value; }');
  context.__target = {
    dataset: { action: "copy-payment-statement", statementPlayer: "a", statementMode: "weekly" },
    disabled: false, closest: () => null
  };
  run(context, 'handleClick({target: {matches: () => false, closest: selector => selector === "[data-action]" ? __target : null}})');
  assert.equal(run(context, "copiedText"), run(context, 'buildPaymentStatementCopy({playerId:"a"})'));
  assertDueStatementReconciles(context, ["a"]);
  assert.deepEqual(jsonValue(context, "state"), before);
});

test("compact individual reminders retain carried Credit with either remaining due or unused Credit", () => {
  for (const [paid, remainingLine] of [[150, "*Amount Due: 50 AED*"], [250, "*Credit Remaining: 50 AED*"]]) {
    const context = createAppContext();
    installFakeDate(context, "2026-09-19T12:00:00Z");
    setAppState(context, duePeriodFixture());
    run(context, `applyPlayerPayment("a", ${paid})`);
    addThisWeekSession(context);
    const before = jsonValue(context, "state");
    const text = run(context, 'buildPlayerPaymentReminderCopy("a")');
    assert.match(text, /\*Contributions\*/);
    assert.ok(text.includes(`A (Credit carried forward): ${paid - 100} AED`));
    assert.match(text, /Fri, Sep 25 This week session: 100 AED/);
    assert.ok(text.includes(remainingLine));
    assert.doesNotMatch(text, /Last week session|Usage by member|A total:|Total Contributions:|Total Used:/);
    assert.equal(text.includes("Aani"), paid === 150);
    assertDueStatementReconciles(context, ["a"]);
    assert.deepEqual(jsonValue(context, "state"), before);
  }
});

test("compact individual reminders keep multiple-item totals, guest context and contributions", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-27T12:00:00Z");
  const fixture = duePeriodFixture();
  fixture.sessions[0].responses[0].guestCount = 1;
  setAppState(context, fixture);
  addThisWeekSession(context);
  run(context, 'applyPlayerPayment("a", 25); applyPlayerPayment("a", 50)');
  const before = jsonValue(context, "state");
  const text = run(context, 'buildPlayerPaymentReminderCopy("a")');
  assert.match(text, /A \(Payment\): 25 AED[\s\S]*A \(Payment\): 50 AED/);
  assert.match(text, /Total Contributions: 75 AED/);
  assert.match(text, /Last week session: 200 AED \(2 chargeable places, including guests\)/);
  assert.match(text, /This week session: 200 AED \(2 chargeable places, including guests\)/);
  assert.match(text, /Total Used: 400 AED[\s\S]*Amount Due: 325 AED/);
  assert.doesNotMatch(text, /Usage by member|A total:/);
  assertDueStatementReconciles(context, ["a"]);
  assert.deepEqual(jsonValue(context, "state"), before);
});

test("due statements keep the last-cleared period with compact individual and detailed group layouts", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-19T12:00:00Z");
  setAppState(context, duePeriodFixture());
  run(context, 'applyPlayerPayment("a", 100)');
  addThisWeekSession(context);
  const before = jsonValue(context, "state");
  for (const expression of ['buildPlayerPaymentReminderCopy("a")', 'buildPaymentGroupReminderCopy("summary-group")']) {
    const text = run(context, expression);
    assert.doesNotMatch(text, /Last week|Sep 18|\(Payment\): 100 AED/);
    assert.match(text, /Fri, Sep 25 This week session: 100 AED/);
    assert.match(text, /Amount Due: 100 AED/);
    if (expression.includes("buildPlayer")) {
      assert.doesNotMatch(text, /From:|Contributions|Usage by member|A total:|Total Used:/);
    } else {
      assert.match(text, /From: Fri, Sep 25/);
      assert.doesNotMatch(text, /Contributions|No contributions/);
      assert.match(text, /Total Used: 100 AED/);
      const sections = ["*Usage by member*", "*A total:", "*Total Used:", "*Amount Due:"];
      sections.forEach((section, index) => { if (index) assert.ok(text.indexOf(sections[index - 1]) < text.indexOf(section)); });
    }
  }
  assertDueStatementReconciles(context, ["a"]);
  assert.deepEqual(jsonValue(context, "state"), before);
  assert.match(run(context, 'buildPaymentGroupSummaryCopy("summary-group")'), /Last week session[\s\S]*This week session/);
});

test("due statement retains earlier usage when a later partial payment never cleared the running due", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-26T12:00:00Z");
  setAppState(context, duePeriodFixture());
  addThisWeekSession(context);
  run(context, 'applyPlayerPayment("a", 100)');
  const text = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(text, /From: Fri, Sep 18/);
  assert.match(text, /Last week session: 100 AED[\s\S]*This week session: 100 AED/);
  assert.match(text, /A \(Payment\): 100 AED/);
  assert.match(text, /Total Used: 200 AED[\s\S]*Amount Due: 100 AED/);
  assertDueStatementReconciles(context, ["a"]);
});

test("last week's extra payment is carried into this period with either remaining due or Credit", () => {
  for (const [paid, credit, due] of [[150, 0, 50], [250, 50, 0]]) {
    const context = createAppContext();
    installFakeDate(context, "2026-09-19T12:00:00Z");
    setAppState(context, duePeriodFixture());
    run(context, `applyPlayerPayment("a", ${paid})`);
    addThisWeekSession(context);
    const before = jsonValue(context, "state");
    const text = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
    assert.match(text, /From: Fri, Sep 25/);
    assert.doesNotMatch(text, /Last week session|\(Payment\)/);
    assert.ok(text.includes(`A (Credit carried forward): ${paid - 100} AED`));
    assert.match(text, /Total Used: 100 AED/);
    if (due) {
      assert.match(text, /Amount Due: 50 AED/);
      assert.match(text, /Aani/);
      assert.doesNotMatch(text, /Credit Remaining/);
    } else {
      assert.match(text, /Credit Remaining: 50 AED/);
      assert.doesNotMatch(text, /Amount Due:|Aani/);
    }
    assert.equal(run(context, 'playerRemainingCredit("a")'), credit);
    assert.equal(run(context, 'playerBalance("a")'), due);
    assertDueStatementReconciles(context, ["a"]);
    assert.deepEqual(jsonValue(context, "state"), before);
  }
});

test("reversing a clearing payment reopens the earlier due period", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-19T12:00:00Z");
  setAppState(context, duePeriodFixture());
  run(context, 'applyPlayerPayment("a", 100)');
  addThisWeekSession(context);
  assert.doesNotMatch(run(context, 'buildPlayerPaymentReminderCopy("a")'), /Last week session/);
  run(context, 'reversePaymentTransaction(state.paymentTransactions[0].id)');
  const text = run(context, 'buildPlayerPaymentReminderCopy("a")');
  assert.match(text, /Last week session: 100 AED[\s\S]*This week session: 100 AED/);
  assert.match(text, /Amount Due: 200 AED/);
  assert.doesNotMatch(text, /\(Payment\)/);
  assertDueStatementReconciles(context, ["a"]);
});

test("due statement applies any group member's Credit as a contribution to group dues", () => {
  const context = createAppContext();
  setAppState(context, { ...groupSummaryFixture(["a", "b"], 100), advances: { b: 150 } });
  const text = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(text, /Total Used: 200 AED/);
  assert.match(text, /Total Contributions: 150 AED/);
  assert.match(text, /Amount Due: 50 AED/);
  assert.doesNotMatch(text, /Credit Remaining/);
  assertDueStatementReconciles(context, ["a", "b"]);
  const personal = run(context, 'buildPlayerPaymentReminderCopy("a")');
  assert.match(personal, /B \(Credit carried forward\): 100 AED/);
  assert.doesNotMatch(personal, /Credit Remaining/);
});

test("individual payment from any group member settles the group without rewriting the receipt", () => {
  for (const payer of ["a", "b", "c"]) {
    const context = createAppContext();
    setAppState(context, groupSummaryFixture(["a", "b", "c"], 25));
    run(context, `applyPlayerPayment("${payer}", 75)`);
    const before = jsonValue(context, "state");
    const totals = jsonValue(context, `withLedgerCoverageSnapshotCache(() => ({
      due: paymentGroupBalance(getPaymentGroup("summary-group")),
      players: ["a", "b", "c"].map(id => [playerBalance(id), playerRemainingCredit(id)]),
      dashboard: dashboardPaymentTotals(state.sessions),
      sessionDues: Object.values(state.sessions[0].payments).map(p => paymentOutstandingAfterCoverage(p, state.sessions[0]))
    }))`);
    assert.equal(totals.due, 0);
    assert.deepEqual(totals.players, [[0, 0], [0, 0], [0, 0]]);
    assert.deepEqual(totals.sessionDues, [0, 0, 0]);
    assert.equal(totals.dashboard.outstanding, 0);
    assert.equal(totals.dashboard.covered, 75);
    const reminder = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
    assert.match(reminder, /Total Contributions: 75 AED[\s\S]*Total Used: 75 AED[\s\S]*Amount Due: 0 AED/);
    assert.doesNotMatch(reminder, /Credit Remaining|Aani/);
    assert.match(run(context, 'buildPaymentGroupSummaryCopy("summary-group")'), new RegExp(`${payer.toUpperCase()} paid 75 AED`));
    for (const ids of [["a"], ["b"], ["c"], ["a", "b", "c"]]) assertDueStatementReconciles(context, ids);
    assert.deepEqual(jsonValue(context, "state"), before);
    run(context, 'state = restoreStateFromBackup(JSON.parse(JSON.stringify(state)))');
    assert.equal(run(context, 'buildPaymentGroupReminderCopy("summary-group")'), reminder);
  }
});

test("group member contributions handle partial payments and retain unused Credit with the contributor", () => {
  for (const amount of [10, 25, 50, 75, 100, 100.01]) {
    const context = createAppContext();
    setAppState(context, groupSummaryFixture(["a", "b", "c"], 25));
    run(context, `applyPlayerPayment("b", ${amount})`);
    assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), Math.max(0, 75 - amount));
    assert.equal(run(context, 'playerRemainingCredit("b")'), Number(Math.max(0, amount - 75).toFixed(2)));
    assert.equal(run(context, 'playerRemainingCredit("a") + playerRemainingCredit("c")'), 0);
    assert.equal(run(context, 'playerRemainingAdvance("b")'), 0);
    for (const ids of [["a"], ["b"], ["c"], ["a", "b", "c"]]) assertDueStatementReconciles(context, ids);
  }
});

test("reversing or deleting a member contribution reopens the correct group dues", () => {
  for (const action of ["reversePaymentTransaction", "deleteActivePaymentTransaction"]) {
    const context = createAppContext();
    setAppState(context, groupSummaryFixture(["a", "b", "c"], 25));
    run(context, 'applyPlayerPayment("b", 75); applyPlayerPayment("c", 10)');
    assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 0);
    assert.equal(run(context, 'playerRemainingCredit("c")'), 10);
    assert.equal(run(context, `${action}(state.paymentTransactions[0].id)`), true);
    assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 65);
    assert.equal(run(context, 'playerRemainingCredit("b") + playerRemainingCredit("c")'), 0);
    assertDueStatementReconciles(context, ["a", "b", "c"]);
    run(context, 'state = restoreStateFromBackup(JSON.parse(JSON.stringify(state)))');
    assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 65);
    assert.equal(run(context, 'state.paymentTransactions.filter(t => t.status === "reversed").length'), action === "reversePaymentTransaction" ? 1 : 0);
  }
});

test("member Credit is spent once across overlapping groups without covering unrelated players", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c", "d", "e"], 25);
  fixture.paymentGroups = [
    { id: "ab", name: "AB", payerId: "a", playerIds: ["a", "b"], active: true },
    { id: "bc", name: "BC", payerId: "c", playerIds: ["b", "c"], active: true },
    { id: "de", name: "DE", payerId: "d", playerIds: ["d", "e"], active: false }
  ];
  fixture.advances = { e: 100 };
  setAppState(context, fixture);
  run(context, 'applyPlayerPayment("b", 60)');
  assert.deepEqual(jsonValue(context, 'withLedgerCoverageSnapshotCache(() => ["a", "b", "c", "d", "e"].map(id => playerBalance(id)))'), [0, 0, 15, 25, 0]);
  assert.equal(run(context, 'playerRemainingCredit("e")'), 75);
  const sourcesConserved = run(context, `withLedgerCoverageSnapshotCache(() => {
    const snapshot = ledgerCoverageSnapshot();
    return [...snapshot.coverageSourcesByPlayer].every(([owner, sources]) => sources.every(source => {
      const applied = [...snapshot.items.values()].reduce((sum, item) => sum + item.creditSourceAllocations
        .filter(allocation => allocation.payerId === owner && allocation.sourceId === source.id)
        .reduce((total, allocation) => total + allocation.amount, 0), 0);
      return ledgerMoney(source.amount - applied - source.remaining) === 0;
    }));
  })`);
  assert.equal(sourcesConserved, true);
});

test("group history includes member receipts and reversals while excluding unrelated payments and adjustment logs", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c"], 25);
  fixture.players.push(player("outside", "Outside"));
  setAppState(context, fixture);
  run(context, `
    applyPlayerPayment("outside", 100);
    applyPlayerPayment("b", 75);
    recordPlayerAdvance("c", 10);
    state.paymentTransactions.push({id:"audit",type:"session-payment-adjustment",paidById:"b",playerIds:["b"]});
  `);
  const receipts = jsonValue(context, 'paymentGroupTransactions("summary-group")');
  assert.equal(receipts.length, 2);
  assert.deepEqual(receipts.map(t => t.paidById).sort(), ["b", "c"]);
  const html = run(context, 'renderGroupPaymentHistoryModal("summary-group")');
  assert.match(html, /Player Payment[\s\S]*paid by B/);
  assert.match(html, /Advance Payment[\s\S]*Advance received 10 AED/);
  assert.doesNotMatch(html, /Outside|Adjustment|10 AED Credit added/);
  assert.match(run(context, 'renderPaymentGroupCard(getPaymentGroup("summary-group"))'), /Default payer: A - 3 members/);
  run(context, 'reversePaymentTransaction(state.paymentTransactions.find(t => t.paidById === "b").id)');
  assert.equal(run(context, 'paymentGroupTransactions("summary-group").length'), 2);
  assert.match(run(context, 'renderGroupPaymentHistoryModal("summary-group")'), /Reversed/);
  run(context, 'deleteReversedPaymentTransaction(state.paymentTransactions.find(t => t.paidById === "b").id)');
  assert.equal(run(context, 'paymentGroupTransactions("summary-group").length'), 1);
});

test("non-default contributor Credit covers later group dues and survives archival once settled", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c"], 25);
  fixture.sessions[0].date = isoDateFromToday(-2);
  setAppState(context, fixture);
  run(context, 'applyGroupPayment({paidById:"b",playerIds:["a","b","c"],amountPaid:100,groupId:"summary-group"})');
  assert.equal(run(context, 'playerRemainingCredit("b")'), 25);
  context.__next = baseSession({id: "next-session", date: isoDateFromToday(-1), perPersonAmount: 25,
    responses: [{id: "next-a", playerId: "a", attendanceChoice: "in", guestCount: 0}]});
  run(context, 'state.sessions.push(normalizeSession(__next)); syncSessionPayments(state.sessions[1]);');
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 0);
  assert.equal(run(context, 'playerRemainingCredit("b")'), 0);
  const receipts = jsonValue(context, 'state.paymentTransactions');
  run(context, 'saveState = () => {}; showToast = () => {};');
  assert.equal(run(context, 'executeConfirmedDelete({dataset:{deleteType:"player",player:"b"}})'), true);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 0);
  assert.deepEqual(jsonValue(context, 'state.paymentTransactions'), receipts);
});

test("due-period totals reconcile across repeated payments, advances and group members", () => {
  for (const amount of [0, 25, 100, 200, 250, 500]) {
    for (const advance of [false, true]) {
      const context = createAppContext();
      installFakeDate(context, "2026-09-19T12:00:00Z");
      const fixture = groupSummaryFixture(["a", "b"], 100);
      fixture.sessions[0].date = "2026-09-18";
      setAppState(context, fixture);
      if (amount) run(context, advance
        ? `recordPlayerAdvance("b", ${amount})`
        : `applyGroupPayment({paidById:"a",playerIds:["a","b"],amountPaid:${amount},groupId:"summary-group"})`);
      addThisWeekSession(context);
      run(context, 'applyPlayerPayment("b", 15)');
      const before = jsonValue(context, "state");
      for (const ids of [["a"], ["b"], ["a", "b"]]) assertDueStatementReconciles(context, ids);
      assert.deepEqual(jsonValue(context, "state"), before);
    }
  }
});

test("due reminder contributions combine applied Advance and Credit without changing accounting", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-27T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b", "c"], 100);
  fixture.sessions[0].date = "2026-09-25";
  fixture.advances = { a: 75 };
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("b", 50)');
  const before = jsonValue(context, "state");
  const ledgerBefore = jsonValue(context, "[...buildLedgerCoverageSnapshot().players]");
  const group = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(group, /Total Used: 300 AED/);
  assert.match(group, /\*Contributions\*[\s\S]*A \(Credit carried forward\): 75 AED[\s\S]*B \(Advance\): 50 AED/);
  assert.match(group, /Total Contributions: 125 AED/);
  assert.match(group, /\*Amount Due: 175 AED\*/);
  assert.doesNotMatch(group, /Credit applied:|Advance applied:|Credit created:/);
  const personal = run(context, 'buildPlayerPaymentReminderCopy("a")');
  assert.match(personal, /A \(Credit carried forward\): 75 AED/);
  assert.match(personal, /B \(Advance\): 25 AED/);
  assert.match(personal, /Total Contributions: 100 AED/);
  assert.match(personal, /Amount Due: 0 AED/);
  assert.doesNotMatch(personal, /Aani/);
  assert.deepEqual(jsonValue(context, "state"), before);
  assert.deepEqual(jsonValue(context, "[...buildLedgerCoverageSnapshot().players]"), ledgerBefore);
  assert.match(run(context, 'buildPaymentGroupSummaryCopy("summary-group")'), /Credit applied: 75 AED/);
});

test("reminder scopes applied Credit to recipients and shows unused Credit only for its owner", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-27T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions[0].date = "2026-09-25";
  fixture.advances = { a: 100 };
  setAppState(context, fixture);
  const group = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(group, /A \(Credit carried forward\): 100 AED/);
  assert.match(group, /Total Contributions: 100 AED/);
  assert.match(group, /Credit Remaining: 50 AED/);
  assert.doesNotMatch(group, /Aani/);
  const member = run(context, 'buildPlayerPaymentReminderCopy("b")');
  assert.match(member, /A \(Credit carried forward\): 25 AED/);
  assert.doesNotMatch(member, /B \(Credit|Credit Remaining/);
  run(context, 'state.advances = {}');
  const after = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.doesNotMatch(after, /\(Credit\)/);
  assert.doesNotMatch(after, /Contributions|No contributions/);
  assert.match(after, /Amount Due: 50 AED/);
  assert.match(after, /Aani/);
});

test("activity Credit keeps its payer and activity label in due reminder contributions", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-27T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 100);
  fixture.sessions[0].date = "2026-09-25";
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  fixture.activities = [{id:"taxi",name:"Taxi",date:"2026-09-26",totalPaid:60,paidById:"a",contributions:[{playerId:"a",amount:60}],playerIds:["a","b","owner"],splitMode:"equal"}];
  setAppState(context, fixture);
  const text = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(text, /A - Taxi \(Activity payment\): 60 AED/);
  assert.match(text, /Total Contributions: 60 AED/);
  assert.doesNotMatch(text, /Taxi \(Credit\)|Credit applied:|Credit created:/);
  assert.doesNotMatch(text, /Taxi: paid 60 AED|Own share:|Member payments/);
  assert.match(text, /Taxi: 20 AED/);
  assert.match(text, /Total Used: 240 AED/);
  assert.match(text, /Amount Due: 180 AED/);
});

test("activity contribution display keeps separate payers and same-name activities without changing balances", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-27T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 100);
  fixture.sessions[0].date = "2026-09-25";
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  fixture.activities = [
    {id:"taxi-1",name:"Taxi",date:"2026-09-26",totalPaid:60,contributions:[{playerId:"a",amount:60}],playerIds:["a","b","owner"],splitMode:"equal"},
    {id:"taxi-2",name:"Taxi",date:"2026-09-26",totalPaid:60,contributions:[{playerId:"a",amount:30},{playerId:"b",amount:30}],playerIds:["a","b","owner"],splitMode:"equal"}
  ];
  setAppState(context, fixture);
  const before = jsonValue(context, "state");
  const balances = jsonValue(context, "[...buildLedgerCoverageSnapshot().players]");
  const text = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(text, /A - Taxi \(Activity payment\): 60 AED/);
  assert.match(text, /A - Taxi \(Activity payment\): 30 AED/);
  assert.match(text, /B - Taxi \(Activity payment\): 30 AED/);
  assert.equal((text.match(/Taxi \(Activity payment\)/g) || []).length, 3);
  assert.doesNotMatch(text, /Taxi \(Credit\)/);
  assert.match(text, /Total Contributions: 120 AED/);
  assert.match(text, /Total Used: 280 AED/);
  assert.match(text, /Amount Due: 160 AED/);
  for (const ids of [["a"], ["b"], ["a", "b"]]) assertDueStatementReconciles(context, ids);
  assert.deepEqual(jsonValue(context, "state"), before);
  assert.deepEqual(jsonValue(context, "[...buildLedgerCoverageSnapshot().players]"), balances);
});

test("due reminders include Aani instructions once only when payment is due", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-27T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions[0].date = "2026-09-25";
  setAppState(context, fixture);
  const instructions = "Please share the payment via Aani. If not available, DM me for A/C details.";
  const disclaimer = "_This is an automated message generated via AD Smashers Manager app._";
  for (const expression of ['buildPlayerPaymentReminderCopy("a")', 'buildPaymentGroupReminderCopy("summary-group")']) {
    const text = run(context, expression);
    assert.equal(text.split(instructions).length - 1, 1);
    assert.ok(text.endsWith(`${instructions}\n\n${disclaimer}`));
  }
  for (const expression of ['buildPlayerPaymentSummaryCopy("a")', 'buildPaymentGroupSummaryCopy("summary-group")']) {
    assert.doesNotMatch(run(context, expression), /Aani|A\/C details/);
  }
  run(context, 'recordPlayerAdvance("a", 50)');
  for (const expression of ['buildPlayerPaymentReminderCopy("a")', 'buildPaymentGroupReminderCopy("summary-group")', 'buildPaymentGroupAdvanceSummaryCopy("summary-group")']) {
    const text = run(context, expression);
    assert.doesNotMatch(text, /Aani|A\/C details/);
    assert.ok(text.endsWith(disclaimer));
  }
});

test("group summary separates rates, total, payer receipts and remaining due without changing allocations", () => {
  const context = createAppContext();
  setAppState(context, groupSummaryFixture());
  run(context, 'applyGroupPayment({ paidById: "a", playerIds: ["a", "b", "c"], amountPaid: 75, groupId: "summary-group" })');
  const before = jsonValue(context, "state");
  const text = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.match(text, /100 AED per player/);
  for (const name of ["A", "B", "C"]) assert.ok(text.includes(`- ${name}: 100 AED`));
  assert.match(text, /\*Total charges: 300 AED\*/);
  assert.match(text, /A paid 75 AED/);
  assert.match(text, /Payments \/ settlements applied: 75 AED/);
  assert.match(text, /\*Remaining due: 225 AED\*/);
  const sections = ["*Per-person charges*", "*Total charges:", "*Payments received*", "*Remaining due:"];
  sections.forEach((section, i) => { if (i) assert.ok(text.indexOf(sections[i - 1]) < text.indexOf(section)); });
  assert.doesNotMatch(text, /By member|75 AED due|Pending items|Advance applied|Credit applied/);
  assert.deepEqual(jsonValue(context, "state"), before);
  const reminder = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(reminder, /Usage by member/);
  assert.match(reminder, /\*Amount Due: 225 AED\*/);

  run(context, 'applyGroupPayment({ paidById: "b", playerIds: ["b"], amountPaid: 25 })');
  const multiple = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.match(multiple, /A paid 75 AED[\s\S]*B paid 25 AED/);
  assert.match(multiple, /Remaining due: 200 AED/);
  run(context, 'reversePaymentTransaction(state.paymentTransactions[0].id)');
  const reversed = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.doesNotMatch(reversed, /A paid 75 AED/);
  assert.match(reversed, /B paid 25 AED/);
  assert.match(reversed, /Remaining due: 275 AED/);
});

test("group summary scopes outside receipts, keeps overpayment as owner Credit and includes settled charges", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c", "d"]);
  fixture.paymentGroups[0].playerIds = ["a", "b", "c"];
  setAppState(context, fixture);
  run(context, 'applyGroupPayment({ paidById: "d", playerIds: ["c", "d"], amountPaid: 100 })');
  let text = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.match(text, /D paid 50 AED for these members \(full receipt: 100 AED\)/);
  assert.match(text, /Total charges: 300 AED/);
  assert.match(text, /Remaining due: 250 AED/);
  run(context, 'applyGroupPayment({ paidById: "a", playerIds: ["a", "b", "c"], amountPaid: 300, groupId: "summary-group" })');
  text = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.match(text, /Total charges: 300 AED/);
  assert.match(text, /A paid 300 AED/);
  assert.match(text, /Payments \/ settlements applied: 300 AED/);
  assert.match(text, /Remaining due: 0 AED/);
  assert.match(text, /A - Credit remaining: 50 AED/);
  assert.doesNotMatch(text, /Advance/);
  assert.doesNotMatch(run(context, 'renderPaymentGroupSummaryModal("summary-group")'), /data-summary-mode="advances"/);
});

test("group summary scopes older group receipts to current members without changing history", () => {
  const context = createAppContext();
  setAppState(context, groupSummaryFixture());
  run(context, 'applyGroupPayment({ paidById: "a", playerIds: ["a", "b", "c"], amountPaid: 300, groupId: "summary-group" }); getPaymentGroup("summary-group").playerIds = ["a", "b"];');
  const text = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.match(text, /Total charges: 200 AED/);
  assert.match(text, /A paid 200 AED for these members \(full receipt: 300 AED\)/);
  assert.match(text, /Remaining due: 0 AED/);
  assert.equal(run(context, 'paymentGroupTransactions("summary-group")[0].amountPaid'), 300);
});

test("group charges respect guest places, role exemptions, changing rates and future sessions", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture();
  fixture.settings.organizerPlayerId = "a";
  fixture.sessions[0].responses[1].guestCount = 1;
  fixture.sessions.push(baseSession({
    id: "later-rate", date: isoDateFromToday(-2), perPersonAmount: 25,
    responses: [{ id: "c-later", playerId: "c", voteOrder: 1, attendanceChoice: "in", guestCount: 0 }]
  }));
  fixture.sessions.push(baseSession({
    id: "future-rate", date: isoDateFromToday(7), perPersonAmount: 900,
    responses: [{ id: "c-future", playerId: "c", voteOrder: 1, attendanceChoice: "in", guestCount: 0 }]
  }));
  setAppState(context, fixture);
  const text = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.doesNotMatch(text, /- A: 100 AED/);
  assert.match(text, /- B: 200 AED \(2 chargeable places, including guests\)/);
  assert.match(text, /25 AED per player/);
  assert.match(text, /Total charges: 325 AED/);
  assert.match(text, /Remaining due: 325 AED/);
  assert.doesNotMatch(text, /900 AED/);
});

test("group summary uses activity net charges without counting vendor contributions as cash receipts", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture();
  fixture.settings.organizerPlayerId = "a";
  fixture.sessions = [];
  fixture.activities = [{
    id: "dinner-summary", name: "Dinner", date: isoDateFromToday(-1), totalPaid: 90,
    paidById: "a", contributions: [{ playerId: "a", amount: 30 }, { playerId: "b", amount: 60 }],
    playerIds: ["a", "b", "c"], splitMode: "equal"
  }];
  setAppState(context, fixture);
  const text = run(context, 'buildPaymentGroupSummaryCopy("summary-group")');
  assert.match(text, /Total charges: 30 AED/);
  assert.match(text, /30 AED split share; 0 AED payable to organizer/);
  assert.match(text, /No recorded payment receipts/);
  assert.doesNotMatch(text, /B paid 60 AED|A paid 30 AED/);
  assert.match(text, /Credit applied: 30 AED/);
  assert.doesNotMatch(text, /Credit remaining/);
  assert.match(text, /Remaining due: 0 AED/);
  assertDueStatementReconciles(context, ["a", "b", "c"]);
});

test("group advance summaries combine deposits and split usage by member without changing ownership", () => {
  const context = createAppContext();
  setAppState(context, groupSummaryFixture(["w", "x", "y", "z"], 25));
  run(context, `
    getPaymentGroup("summary-group").payerId = "z";
    recordPlayerAdvance("w", 50);
    recordPlayerAdvance("w", 100);
    recordPlayerAdvance("x", 75);
  `);
  const before = jsonValue(context, "state");
  for (const mode of ["latest", "complete"]) {
    const copy = run(context, `buildPaymentGroupAdvanceSummaryCopy("summary-group", "${mode}")`);
    assert.match(copy, /\*Usage by member\*/);
    for (const id of ["W", "X", "Y", "Z"]) assert.ok(copy.includes(`*${id} total:`));
    assert.match(copy, /Remaining Advance: 125 AED/);
    assert.match(copy, /Amount Due: 0 AED/);
    assert.doesNotMatch(copy, /\*Latest Advance - W|\*Complete Advance Summary - W/);
    assert.equal((copy.match(/This is an automated message generated via AD Smashers Manager app/g) || []).length, 1);
    const html = run(context, `renderPaymentGroupSummaryModal("summary-group", "advances", "${mode}")`);
    assert.ok(html.includes(run(context, `escapeHtml(buildPaymentStatementCopy({groupId:"summary-group",mode:"${mode === "latest" ? "weekly" : "complete"}"}))`)));
    assert.match(html, /--summary-mode-count: 2/);
    assert.match(html, /Weekly Statement/);
    assert.match(html, /Complete Statement/);
    assert.ok(html.includes(`data-statement-mode="${mode === "latest" ? "weekly" : "complete"}"`));
  }
  assert.deepEqual(jsonValue(context, "state"), before);
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /W: 100 AED[\s\S]*X: 75 AED[\s\S]*Total Advance: 175 AED/);
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group", "complete")'), /Total Advance: 225 AED/);

  run(context, 'reversePaymentTransaction(state.paymentTransactions.find(t => t.paidById === "w" && t.amountPaid === 100).id)');
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /W: 50 AED[\s\S]*Total Advance: 125 AED/);
  run(context, 'state.paymentTransactions.filter(t => !t.reversedAt).forEach(t => reversePaymentTransaction(t.id))');
  assert.doesNotMatch(run(context, 'renderPaymentGroupSummaryModal("summary-group")'), /data-summary-mode="advances"/);
});

test("two member advances pay all four group members oldest-first and reverse without changing receipts", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c", "d"]);
  fixture.paymentGroups[0].payerId = "d";
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("b", 200); recordPlayerAdvance("a", 300)');
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("b")'), { received: 200, deducted: 200, balance: 0 });
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("a")'), { received: 300, deducted: 200, balance: 100 });
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 0);
  for (const id of ["a", "b", "c", "d"]) assert.equal(run(context, `playerBalance("${id}")`), 0);
  const copy = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.match(copy, /Total Advance: 500 AED/);
  for (const id of ["A", "B", "C", "D"]) assert.ok(copy.includes(`*${id} total: 100 AED*`));
  assert.match(copy, /Total Used: 400 AED/);
  assert.match(copy, /Remaining Advance: 100 AED/);
  const beforeRestore = jsonValue(context, '({ players: [...ledgerCoverageSnapshot().players], receipts: state.paymentTransactions.map(t => normalizePaymentTransaction(t)) })');
  run(context, 'state = restoreStateFromBackup(JSON.parse(JSON.stringify(state)))');
  assert.deepEqual(jsonValue(context, '({ players: [...ledgerCoverageSnapshot().players], receipts: state.paymentTransactions })'), beforeRestore);
  run(context, 'reversePaymentTransaction(state.paymentTransactions[1].id)');
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 200);
  assert.equal(run(context, 'playerAdvanceSummary("b").deducted'), 200);
  assert.equal(run(context, 'state.paymentTransactions[0].amountPaid'), 200);
  assert.doesNotMatch(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /A: 300 AED/);
});

test("interleaved group advances retain exact deposit-to-member usage in latest summaries", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c", "d"], 60);
  fixture.paymentGroups[0].payerId = "d";
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("a", 100); recordPlayerAdvance("b", 100); recordPlayerAdvance("a", 100)');
  const cycles = jsonValue(context, 'playerAdvanceCycleSummaries("a")');
  assert.deepEqual(cycles.map(cycle => ({ received: cycle.received, deducted: cycle.deducted, balance: cycle.balance })), [
    { received: 100, deducted: 100, balance: 0 }, { received: 100, deducted: 40, balance: 60 }
  ]);
  assert.deepEqual(cycles[1].deductions.map(item => ({ player: item.coveredPlayerId, amount: item.amount })), [{ player: "c", amount: 40 }]);
  const copy = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.match(copy, /Total Advance: 200 AED/);
  assert.match(copy, /\*D total: 0 AED\*/);
  assert.match(copy, /\*A total: 20 AED\*/);
  assert.match(copy, /\*B total: 60 AED\*/);
  assert.match(copy, /\*C total: 60 AED\*/);
  assert.match(copy, /Total Used: 140 AED/);
  assert.match(copy, /Remaining Advance: 60 AED/);
  const totalDeductions = run(context, '["a", "b"].reduce((sum, id) => sum + playerAdvanceSummary(id).deducted, 0)');
  assert.equal(totalDeductions, 240);
});

test("oldest group advance is based on deposit time even if stored transaction order changes", () => {
  const context = createAppContext();
  setAppState(context, groupSummaryFixture(["a", "b", "c", "d"]));
  run(context, `
    recordPlayerAdvance("b", 200); recordPlayerAdvance("a", 300);
    state.paymentTransactions[0].createdAt = "2026-09-01T09:00:00Z";
    state.paymentTransactions[1].createdAt = "2026-09-01T10:00:00Z";
    state.paymentTransactions.forEach(t => { t.date = "2026-09-01"; });
    state.paymentTransactions.reverse();
  `);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("b")'), { received: 200, deducted: 200, balance: 0 });
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("a")'), { received: 300, deducted: 200, balance: 100 });
});

test("group advances follow older member Credit and can be permanently deleted", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c", "d"]);
  fixture.paymentGroups[0].payerId = "d";
  fixture.advances = { b: 150 };
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("a", 300)');
  assert.equal(run(context, 'playerRemainingCredit("b")'), 0);
  assert.equal(run(context, 'playerAdvanceSummary("a").deducted'), 250);
  assert.equal(run(context, 'playerRemainingAdvance("a")'), 50);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 0);
  run(context, 'deleteActivePaymentTransaction(state.paymentTransactions[0].id)');
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 250);
  assert.equal(run(context, 'playerRemainingCredit("b")'), 0);
  assert.equal(run(context, 'state.paymentTransactions.length'), 0);
});

test("advances are spent once across overlapping payer groups and do not leak from unrelated members", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b", "c", "d"]);
  fixture.paymentGroups = [
    { id: "ab", name: "AB", payerId: "a", playerIds: ["a", "b"], active: true },
    { id: "ac", name: "AC", payerId: "a", playerIds: ["a", "c"], active: true }
  ];
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("b", 200); recordPlayerAdvance("c", 50); recordPlayerAdvance("d", 400)');
  assert.equal(run(context, 'playerBalance("a")'), 0);
  assert.equal(run(context, 'playerBalance("b")'), 0);
  assert.equal(run(context, 'playerBalance("c")'), 50);
  assert.equal(run(context, 'playerRemainingAdvance("d")'), 300);
  assert.equal(run(context, 'playerAdvanceSummary("b").deducted'), 200);
  assert.equal(run(context, 'playerAdvanceSummary("c").deducted'), 50);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("ac"))'), 50);
});

test("latest group advance summary separates untouched older balances from latest deposits", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture();
  fixture.sessions = [];
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("a", 100); recordPlayerAdvance("a", 200); recordPlayerAdvance("b", 75)');
  const text = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.match(text, /Total Advance: 275 AED/);
  assert.match(text, /Total Used: 0 AED/);
  assert.match(text, /Balance from these advances: 275 AED/);
  assert.match(text, /Earlier advance balance: 100 AED/);
  assert.match(text, /Remaining Advance: 375 AED/);
});

test("all group cards use final balances when an overlapping payer is covered in another group", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture();
  fixture.paymentGroups = [
    { id: "ab", name: "AB", payerId: "a", playerIds: ["a", "b"], active: true },
    { id: "ac", name: "AC", payerId: "a", playerIds: ["a", "c"], active: true }
  ];
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("c", 200)');
  assert.equal(run(context, 'playerBalance("a")'), 0);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("ab"))'), 100);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("ac"))'), 0);
  assert.match(run(context, 'buildPaymentGroupSummaryCopy("ab")'), /Remaining due: 100 AED/);
});

test("archiving a settled advance contributor preserves the shared group coverage", () => {
  const context = createAppContext();
  setAppState(context, groupSummaryFixture());
  run(context, 'recordPlayerAdvance("b", 300); saveState = () => {}; showToast = () => {};');
  const before = jsonValue(context, '({ players: [...ledgerCoverageSnapshot().players], receipts: state.paymentTransactions })');
  assert.equal(run(context, 'executeConfirmedDelete({dataset: {deleteType: "player", player: "b"}})'), true);
  assert.deepEqual(jsonValue(context, '({ players: [...ledgerCoverageSnapshot().players], receipts: state.paymentTransactions })'), before);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 0);
});

test("group advance modal switches and copies the selected member summary mode", () => {
  const context = createAppContext();
  setAppState(context, groupSummaryFixture());
  run(context, `recordPlayerAdvance("b", 200); render = () => {}; copyText = text => { globalThis.copiedText = text; }; modal = {type: "paymentGroupSummary", groupId: "summary-group", mode: "reminder"};`);
  const click = (dataset) => {
    context.__target = { dataset, disabled: false, closest: () => null };
    run(context, 'handleClick({target: {matches: () => false, closest: selector => selector === "[data-action]" ? __target : null}})');
  };
  click({ action: "set-payment-summary-mode", summaryMode: "complete" });
  assert.equal(run(context, "modal.mode"), "complete");
  click({ action: "copy-payment-statement", statementGroup: "summary-group", statementMode: "complete" });
  assert.equal(run(context, "copiedText"), run(context, 'buildPaymentStatementCopy({groupId:"summary-group",mode:"complete"})'));
  click({ action: "set-payment-summary-mode", summaryMode: "weekly" });
  click({ action: "copy-payment-statement", statementGroup: "summary-group", statementMode: "weekly" });
  assert.equal(run(context, "copiedText"), run(context, 'buildPaymentStatementCopy({groupId:"summary-group"})'));
});

test("shared advance adds full taxi payment and shows each member's own usage without double counting", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 20);
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  fixture.sessions[0].date = "2026-09-18";
  fixture.activities = [{
    id: "taxi", name: "Taxi", date: "2026-09-19", totalPaid: 14,
    paidById: "b", contributions: [{ playerId: "b", amount: 14 }],
    playerIds: ["a", "b", "owner"], splitMode: "manual", splitValues: { a: 2, b: 2, owner: 10 }
  }];
  setAppState(context, fixture);
  run(context, `
    const deposit = recordPlayerAdvance("a", 500);
    deposit.date = "2026-09-19"; deposit.createdAt = "2026-09-19T05:00:00Z";
    applyPlayerPayment("b", 2);
  `);
  const before = jsonValue(context, "state");
  const expected = jsonValue(context, '({a: playerAdvanceSummary("a"), credit: playerRemainingCredit("b"), due: playerBalance("b")})');
  assert.deepEqual(expected, { a: {received: 500, deducted: 30, balance: 470}, credit: 0, due: 0 });
  const copies = [
    'buildPlayerLatestAdvanceSummaryCopy("a")', 'buildPlayerCompleteAdvanceSummaryCopy("a")',
    'buildPaymentGroupAdvanceSummaryCopy("summary-group")',
    'buildPaymentGroupAdvanceSummaryCopy("summary-group", "complete")'
  ];
  for (const expression of copies) {
    const copy = run(context, expression);
    assert.match(copy, /B paid for Taxi: 14 AED/);
    assert.match(copy, /Total Advance: 516 AED/);
    assert.match(copy, /A total: 22 AED/);
    assert.match(copy, /B total: 22 AED/);
    assert.match(copy, /Total Used: 44 AED/);
    assert.match(copy, /Remaining Advance: 472 AED/);
    assert.doesNotMatch(copy, /Credit|Paid separately|covered directly/);
    assert.equal((copy.match(/paid for Taxi/g) || []).length, 1);
    assert.equal((copy.match(/Taxi: 2 AED/g) || []).length, 2);
    assert.equal((copy.match(/This is an automated message generated via AD Smashers Manager app/g) || []).length, 1);
  }
  const personal = run(context, 'buildPlayerLatestAdvanceSummaryCopy("a")');
  assert.match(personal, /\*A\*[\s\S]*session: 20 AED[\s\S]*Taxi: 2 AED[\s\S]*\*B\*[\s\S]*session: 20 AED[\s\S]*Taxi: 2 AED/);
  for (const expression of ['buildPaymentGroupReminderCopy("summary-group")', 'buildPlayerPaymentReminderCopy("b")']) {
    const reminder = run(context, expression);
    assert.ok(reminder.includes(`B - Taxi (Advance): ${expression.includes('GroupReminder') ? 14 : 2} AED`));
    assert.match(reminder, /B \(Advance\): 2 AED/);
    assert.match(reminder, /Remaining Advance:/);
    assert.doesNotMatch(reminder, /Credit applied|Credit created/);
  }
  assertDueStatementReconciles(context, ["a", "b"]);
  assertDueStatementReconciles(context, ["b"]);
  const html = run(context, 'renderAdvanceDetailsModal("a", "latest")');
  assert.ok(html.includes(run(context, 'escapeHtml(buildPaymentStatementCopy({groupId:"summary-group",advance:true}))')));
  assert.deepEqual(jsonValue(context, "state"), before);
  assert.deepEqual(jsonValue(context, '({a: playerAdvanceSummary("a"), credit: playerRemainingCredit("b"), due: playerBalance("b")})'), expected);
  run(context, 'reversePaymentTransaction(state.paymentTransactions.find(t => t.type === "player-payment").id)');
  assert.match(run(context, 'buildPlayerLatestAdvanceSummaryCopy("a")'), /Total Advance: 514 AED/);
  run(context, 'state.activities = []');
  assert.doesNotMatch(run(context, 'buildPlayerLatestAdvanceSummaryCopy("a")'), /Taxi|Credit created: 12 AED/);
});

test("latest contribution notes respect own deposit dates and open shared advances for non-depositors", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b", "c"], 10);
  fixture.sessions = [];
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  fixture.activities = [
    ["old", "2026-09-01", "b"], ["b-on", "2026-09-05", "b"],
    ["b-after", "2026-09-06", "b"], ["c-before", "2026-09-08", "c"], ["c-on", "2026-09-10", "c"]
  ].map(([name, date, payer]) => ({ id: name, name, date, totalPaid: 6, paidById: payer,
    contributions: [{playerId: payer, amount: 6}], playerIds: [payer], splitMode: "equal" }));
  setAppState(context, fixture);
  run(context, `
    recordPlayerAdvance("a", 100).date = "2026-09-05";
    recordPlayerAdvance("a", 200).date = "2026-09-15";
    recordPlayerAdvance("c", 100).date = "2026-09-10";
  `);
  const latest = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.match(latest, /paid for b-on: 6 AED/);
  assert.match(latest, /paid for b-after: 6 AED/);
  assert.match(latest, /paid for c-on: 6 AED/);
  assert.doesNotMatch(latest, /paid for old|paid for c-before/);
  const complete = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group", "complete")');
  assert.doesNotMatch(complete, /paid for old/);
  assert.match(complete, /paid for c-before: 6 AED/);
  const reminder = run(context, 'buildPaymentGroupReminderCopy("summary-group")');
  assert.match(reminder, /Usage by member/);
  assert.match(reminder, /Remaining Advance: 400 AED/);
  assert.doesNotMatch(reminder, /old: paid|c-before: paid|b-on: paid/);
  // Reversing the most recent own deposit returns the scope to the remaining active deposits.
  run(context, 'reversePaymentTransaction(state.paymentTransactions.find(t => t.paidById === "c").id)');
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /paid for c-before: 6 AED/);
});

test("contribution notes use actual multiple payers, exclude reversed Credit and do not invent purchases", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b", "c"]);
  fixture.sessions = [];
  fixture.settings.organizerPlayerId = "a";
  fixture.activities = [{ id: "dinner", name: "Dinner", date: "2026-09-19", totalPaid: 60,
    contributions: [{playerId: "a", amount: 20}, {playerId: "b", amount: 40}],
    playerIds: ["a", "c"], splitMode: "equal" }];
  fixture.advances = { c: 7 };
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("a", 100).date = "2026-09-18"');
  const text = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.doesNotMatch(text, /A paid for Dinner/);
  assert.match(text, /B paid for Dinner: 40 AED/);
  assert.match(text, /Total Advance: 140 AED/);
  assert.match(text, /Remaining Advance: 117 AED/);
  assert.doesNotMatch(text, /Credit created:/);
  assert.doesNotMatch(text, /Dinner: paid 30 AED|Payment received: 7 AED|Credit created: 7 AED|Payment received: 100 AED/);
  const sourcesBefore = jsonValue(context, '[...ledgerCoverageSnapshot().players]');
  run(context, 'buildPlayerCompleteAdvanceSummaryCopy("a"); buildPaymentGroupReminderCopy("summary-group")');
  assert.deepEqual(jsonValue(context, '[...ledgerCoverageSnapshot().players]'), sourcesBefore);
});

test("personal complete advance copy groups multi-deposit usage by member once", () => {
  const context = createAppContext();
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions.push(baseSession({ ...fixture.sessions[0], id: "second", date: isoDateFromToday(-2) }));
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("a", 26); recordPlayerAdvance("a", 100)');
  const text = run(context, 'buildPlayerCompleteAdvanceSummaryCopy("a")');
  assert.equal((text.match(/\*A total: 50 AED\*/g) || []).length, 1);
  assert.equal((text.match(/\*B total: 50 AED\*/g) || []).length, 1);
  assert.equal((text.match(/session: 25 AED/g) || []).length, 4);
  assert.match(text, /Total Used: 100 AED/);
  assert.match(text, /Remaining Advance: 26 AED/);
  assert.doesNotMatch(text, /session: 1 AED|session: 24 AED/);
});

test("exhausted shared advances do not convert later cash or activity Credit until a new deposit", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions[0].date = "2026-09-18";
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  setAppState(context, fixture);
  run(context, `
    recordPlayerAdvance("a", 50).date = "2026-09-18";
    applyPlayerPayment("b", 2);
    state.activities.push(normalizeActivity({ id: "closed-taxi", name: "Taxi after closure", date: "2026-09-19", totalPaid: 14,
      contributions: [{playerId: "b", amount: 14}], playerIds: ["b", "owner"], splitMode: "manual", splitValues: {b: 2, owner: 12} }));
  `);
  assert.equal(run(context, 'playerRemainingAdvance("a") + playerRemainingAdvance("b")'), 0);
  assert.equal(run(context, 'playerRemainingCredit("b")'), 14);
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /Other Activity Contributions \(outside Advance\)[\s\S]*paid for Taxi after closure: 14 AED/);
  run(context, `
    recordPlayerAdvance("a", 100).date = "2026-09-20";
    state.activities.push(normalizeActivity({ id: "new-taxi", name: "New Taxi", date: "2026-09-20", totalPaid: 14,
      contributions: [{playerId: "b", amount: 14}], playerIds: ["b", "owner"], splitMode: "manual", splitValues: {b: 2, owner: 12} }));
  `);
  const latest = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.match(latest, /paid for New Taxi: 14 AED/);
  assert.doesNotMatch(latest, /paid for Taxi after closure/);
  assert.equal(run(context, 'playerRemainingCredit("b")'), 14);
  assert.equal(run(context, 'playerRemainingAdvance("a") + playerRemainingAdvance("b")'), 112);
  run(context, 'applyPlayerPayment("b", 3)');
  assert.equal(run(context, 'playerRemainingAdvance("a") + playerRemainingAdvance("b")'), 115);
  assert.equal(run(context, 'playerRemainingCredit("b")'), 14);
});

test("same-day exhausted advance stays closed but an activity can extend a still-positive balance", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions[0].date = "2026-09-19";
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  setAppState(context, fixture);
  run(context, `
    recordPlayerAdvance("a", 50).date = "2026-09-19";
    state.activities.push(normalizeActivity({id: "taxi", name: "Taxi", date: "2026-09-19", totalPaid: 14,
      contributions:[{playerId:"b",amount:14}], playerIds:["a","b","owner"],splitMode:"manual",splitValues:{a:2,b:2,owner:10}}));
  `);
  assert.equal(run(context, 'playerAdvanceAccountSources("b").length'), 0);
  run(context, 'state.paymentTransactions[0].amountPaid = 51; state.paymentTransactions[0].allocations[0].amount = 51; state.paymentTransactions[0].advanceAmount = 51');
  assert.equal(run(context, 'playerAdvanceAccountSources("b").length'), 1);
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /Total Advance: 65 AED[\s\S]*Total Used: 54 AED[\s\S]*Remaining Advance: 11 AED/);
});

test("shared funding keeps receipts immutable through activity edits deletion reversals and backup reload", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions[0].date = "2026-09-18";
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  setAppState(context, fixture);
  run(context, `
    recordPlayerAdvance("a", 100).date = "2026-09-18";
    state.activities.push(normalizeActivity({id:"taxi",name:"Taxi",date:"2026-09-19",totalPaid:14,
      contributions:[{playerId:"b",amount:14}],playerIds:["a","b","owner"],splitMode:"manual",splitValues:{a:2,b:2,owner:10}}));
  `);
  const originalReceipt = jsonValue(context, "normalizePaymentTransaction(state.paymentTransactions[0])");
  const original = run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.match(original, /Total Advance: 114 AED[\s\S]*Total Used: 54 AED[\s\S]*Remaining Advance: 60 AED/);
  run(context, 'state = restoreStateFromBackup(JSON.parse(JSON.stringify(state)))');
  assert.equal(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), original);
  run(context, `
    const oldActivity = state.activities[0];
    const editedActivity = normalizeActivity({...oldActivity,totalPaid:21,contributions:[{playerId:"b",amount:21}],splitValues:{a:3,b:3,owner:15}});
    reconcileActivityFinancials(oldActivity, editedActivity); state.activities[0] = editedActivity;
  `);
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /Total Advance: 121 AED[\s\S]*Total Used: 56 AED[\s\S]*Remaining Advance: 65 AED/);
  assert.deepEqual(jsonValue(context, "state.paymentTransactions[0]"), originalReceipt);
  run(context, 'reconcileActivityFinancials(state.activities[0], null, "activity-delete"); state.activities = []');
  assert.match(run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")'), /Total Advance: 100 AED[\s\S]*Total Used: 50 AED[\s\S]*Remaining Advance: 50 AED/);
  run(context, 'reversePaymentTransaction(state.paymentTransactions[0].id)');
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 50);
  assert.equal(run(context, 'playerAdvanceAccountSources("b").length'), 0);
});

test("shared Advance sources conserve money across overlapping groups and partial own contributions", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b", "c"], 25);
  fixture.sessions[0].date = "2026-09-18";
  fixture.players.push(player("owner", "Organizer"));
  fixture.settings.organizerPlayerId = "owner";
  fixture.paymentGroups.push({id:"other",name:"Other",payerId:"b",playerIds:["b","c"],active:true});
  setAppState(context, fixture);
  run(context, `
    recordPlayerAdvance("a", 100).date = "2026-09-18";
    state.activities.push(normalizeActivity({id:"meal",name:"Meal",date:"2026-09-19",totalPaid:60,
      contributions:[{playerId:"b",amount:10},{playerId:"owner",amount:50}],playerIds:["a","b","c"],splitMode:"equal"}));
  `);
  const conserved = run(context, `withLedgerCoverageSnapshotCache(() => {
    const snapshot=ledgerCoverageSnapshot(); let sourceCount=0;
    snapshot.coverageSourcesByPlayer.forEach((sources,payerId)=>sources.forEach(source=>{
      if(source.type !== "advance") return;
      const used=[...snapshot.items.values()].reduce((sum,detail)=>sum+detail.advanceSourceAllocations.filter(a=>a.payerId===payerId&&a.sourceId===source.id).reduce((s,a)=>s+a.amount,0),0);
      if(ledgerMoney(source.amount-used-Number(source.directUsageAmount||0)-source.remaining)!==0) throw Error("Source counted twice");
      sourceCount++;
    }));
    return sourceCount;
  })`);
  assert.equal(conserved, 2);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("b")'), {received:10,deducted:10,balance:0});
  assert.equal(run(context, 'playerRemainingCredit("b")'), 0);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("summary-group"))'), 25);
  const history = run(context, 'renderAdvanceHistoryModal("b")');
  assert.match(history, /Meal Payment/);
  assert.match(history, /open-activity-details/);
  assert.doesNotMatch(history, /delete-payment-transaction/);
});

test("shared Advance excludes organizer funding shuttle purchases undated credit and outsider payments", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions = [];
  fixture.players.push(player("owner", "Organizer"), player("outsider", "Outsider"));
  fixture.settings.organizerPlayerId = "owner";
  fixture.advances = {b:7};
  fixture.activities = [
    {id:"shuttle",name:"Shuttle purchase",date:"2026-09-19",totalPaid:20,paidById:"b",contributions:[{playerId:"b",amount:20}],playerIds:[],splitMode:"equal"},
    {id:"meal",name:"Meal",date:"2026-09-19",totalPaid:40,paidById:"outsider",contributions:[{playerId:"outsider",amount:40}],playerIds:["a","b"],splitMode:"equal"}
  ];
  setAppState(context, fixture);
  run(context, 'recordPlayerAdvance("a", 100).date = "2026-09-18"');
  assert.equal(run(context, 'playerAdvanceAccountSources("b").length'), 0);
  assert.equal(run(context, 'playerAdvanceAccountSources("outsider").length'), 0);
  assert.equal(run(context, 'playerRemainingCredit("outsider")'), 40);
  const text=run(context, 'buildPaymentGroupAdvanceSummaryCopy("summary-group")');
  assert.doesNotMatch(text, /paid for Shuttle|Outsider:|paid for Meal/);
  assert.match(text, /Total Advance: 100 AED/);
});

test("new session modal defaults from date and selects booking court", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-07-03T10:00:00");
  setAppState(
    context,
    baseFixture({
      courts: [
        court("court-z", "Zeta Sports"),
        court("court-booking", "Booking"),
        court("court-alpha", "Alpha Sports")
      ]
    })
  );

  const html = run(context, "renderSessionModal()");
  assert.ok(html.indexOf(">Date<") < html.indexOf(">Session Type<"));
  assert.match(html, /type="date"[^>]*value="2026-07-10"[^>]*data-session-date-source/);
  assert.match(html, /<option value="Friday" selected>Friday<\/option>/);
  assert.match(html, /name="slotStartTime"[^>]*value="19:00"/);
  assert.match(html, /name="slotEndTime"[^>]*value="21:00"/);
  assert.match(html, /name="slotCourts"[^>]*value="2"/);
  const capacityInput = html.match(/<input[^>]*name="expectedPlayers"[^>]*>/)?.[0] || "";
  assert.match(capacityInput, /value="12"/);
  assert.doesNotMatch(capacityInput, /readonly/);
  assert.match(html, /Court Bookings/);
  assert.match(html, /Booking 1/);
  assert.match(html, /4 court-hours; 2 peak courts/);
  assert.match(html, /data-action="reset-session-capacity"[^>]*disabled/);
  assert.match(html, /<option value="court-booking" selected>Booking<\/option>/);
  assert.match(html, /name="shuttleCost"[^>]*value="0"[^>]*data-session-rate-source/);
  assert.match(html, /name="waterCost"[^>]*value="0"[^>]*data-water-cost-input[^>]*data-manual="true"/);
  assert.match(html, /name="perPersonAmount"[^>]*value="17"/);
});

test("existing session modal keeps water cost at zero when not saved", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession({ id: "existing-water-session" })] }));

  const html = run(context, 'renderSessionModal("existing-water-session")');
  assert.match(html, /name="waterCost"[^>]*value="0"[^>]*data-water-cost-input[^>]*data-manual="true"/);
});

test("existing session modal preserves explicit fee and rate overrides", () => {
  const context = createAppContext();
  const slots = [
    { startTime: "20:00", endTime: "21:00", courts: 3 },
    { startTime: "21:00", endTime: "22:00", courts: 2 }
  ];
  setAppState(
    context,
    baseFixture({
      courts: [court("court-1", "Test Court", "Test Area", 50)],
      sessions: [baseSession({ id: "manual-fee-session", courtSlots: slots, courtId: "court-1", expectedPlayers: 18, totalPaid: 240, perPersonAmount: 20 })]
    })
  );

  const manualHtml = run(context, 'renderSessionModal("manual-fee-session")');
  assert.match(manualHtml, /name="totalPaid"[^>]*value="240"[^>]*data-court-fee-input[^>]*data-manual="true"/);
  assert.match(manualHtml, /name="perPersonAmount"[^>]*value="20"[^>]*data-per-person-input[^>]*data-manual="true"/);

  run(context, "state.sessions[0].totalPaid = 250; state.sessions[0].perPersonAmount = 14");
  const calculatedHtml = run(context, 'renderSessionModal("manual-fee-session")');
  const courtFeeInput = calculatedHtml.match(/<input[^>]*name="totalPaid"[^>]*>/)?.[0] || "";
  const perPersonInput = calculatedHtml.match(/<input[^>]*name="perPersonAmount"[^>]*>/)?.[0] || "";
  assert.doesNotMatch(courtFeeInput, /data-manual="true"/);
  assert.doesNotMatch(perPersonInput, /data-manual="true"/);
});

test("legacy water and recurrence-count defaults are removed without changing session water", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: {
        defaultWaterCostPerTwoCourts: 6,
        autoCalculateWaterCost: true,
        defaultWaterCost: 9,
        defaultRecurrenceWeeks: 5
      },
      sessions: [baseSession({ id: "manual-water-session", waterCost: 12 })]
    })
  );

  assert.equal(run(context, "typeof calculateWaterCost"), "undefined");
  assert.equal(run(context, "state.sessions[0].waterCost"), 12);
  assert.equal(run(context, "Object.hasOwn(state.settings, 'defaultWaterCostPerTwoCourts')"), false);
  assert.equal(run(context, "Object.hasOwn(state.settings, 'autoCalculateWaterCost')"), false);
  assert.equal(run(context, "Object.hasOwn(state.settings, 'defaultWaterCost')"), false);
  assert.equal(run(context, "Object.hasOwn(state.settings, 'defaultRecurrenceWeeks')"), false);
});

test("booked court numbers survive normalization, cloud serialization and session editing", () => {
  const context = createAppContext();
  const bookings = [
    { startTime: "19:00", endTime: "21:00", courts: 2, courtNumbers: [2, 4] },
    { startTime: "19:00", endTime: "20:00", courts: 1, courtNumbers: [6] }
  ];
  setAppState(context, baseFixture({ sessions: [baseSession({ courtBookings: bookings, expectedPlayers: 16 })] }));
  assert.deepEqual(jsonValue(context, "state.sessions[0].courtBookings"), bookings);
  assert.deepEqual(jsonValue(context, "normalizeSession(jsonFromFirestoreValue(firestoreValueFromJson(state.sessions[0]))).courtBookings"), bookings);
  assert.deepEqual(jsonValue(context, "sessionCourtSlots(state.sessions[0])"), [
    { startTime: "19:00", endTime: "20:00", courts: 3, courtNumbers: [2, 4, 6] },
    { startTime: "20:00", endTime: "21:00", courts: 2, courtNumbers: [2, 4] }
  ]);
  assert.equal(run(context, "sessionCourtHours(state.sessions[0])"), 5);
  assert.equal(run(context, "allocateSession(state.sessions[0]).capacity"), 16);
  assert.deepEqual(jsonValue(context, "sessionCourtAllocationDisplay(state.sessions[0]).courts.map(court => court.number)"), [2, 4, 6]);
  assert.equal(run(context, "sessionCourtAllocationDisplay(state.sessions[0]).courts[2].availability"), "7:00 to 8:00 PM");
  assert.deepEqual(jsonValue(context, "allocateSession(state.sessions[0]).courts.map(court => court.number)"), [1, 2, 3]);
  const html = run(context, 'renderSessionModal("session-1")');
  assert.match(html, /name="slotCourtNumbers" value="2, 4"/);
  assert.match(html, /name="slotCourtNumbers" value="6"/);
  assert.match(run(context, "renderSessionCard(state.sessions[0])"), /Courts 2, 4, 6/);
  assert.match(run(context, "renderCourtAllocationTab(state.sessions[0])"), /Court 6/);
});

test("court numbers reject bad values, duplicates, missing rows and overlapping physical courts", () => {
  const context = createAppContext();
  const row = { startTime: "19:00", endTime: "21:00", courts: 2 };
  for (const numbers of ["2", "2, 2", "0, 2", "-1, 2", "2.5, 4", "2, x", "2, <script>", "2, 9007199254740992"]) {
    context.__bookings = [{ ...row, courtNumbers: numbers }];
    assert.equal(run(context, "validateCourtSlots(__bookings).valid"), false, numbers);
    assert.equal(run(context, "courtSlotCourtHours(__bookings)"), 4, "labels must not change the fee while typing");
    assert.equal(run(context, "courtSlotMaxCourts(__bookings)"), 2);
  }
  context.__bookings = [{ ...row, courtNumbers: " 02, 4 " }];
  assert.deepEqual(jsonValue(context, "validateCourtSlots(__bookings).slots[0].courtNumbers"), [2, 4]);
  context.__bookings = [{ ...row, courtNumbers: [2, 4] }, { startTime: "20:00", endTime: "22:00", courts: 1, courtNumbers: [4] }];
  assert.match(run(context, "validateCourtSlots(__bookings).message"), /overlapping/);
  context.__bookings[1].courtNumbers = [];
  assert.match(run(context, "validateCourtSlots(__bookings).message"), /Booking 2/);
  context.__bookings.forEach((booking) => delete booking.courtNumbers);
  assert.equal(run(context, "validateCourtSlots(__bookings).valid"), true, "legacy unnumbered bookings remain supported");
});

test("published court headings omit time suffixes while booking and court details retain times", () => {
  for (const startTime of ["19:00", "20:00"]) {
    const context = createAppContext();
    const endTime = startTime === "19:00" ? "20:00" : "21:00";
    setAppState(context, baseFixture({ sessions: [baseSession({
      expectedPlayers: 15,
      courtBookings: [
        { startTime: "19:00", endTime: "21:00", courts: 2, courtNumbers: [2, 4] },
        { startTime, endTime, courts: 1, courtNumbers: [6] }
      ]
    })] }));
    const before = jsonValue(context, "state");
    const availability = run(context, "sessionCourtAllocationDisplay(state.sessions[0]).courts[2].availability");
    assert.ok(availability);
    assert.ok(run(context, "renderCourtAllocationTab(state.sessions[0])").includes(availability));
    assert.ok(run(context, "templateData(state.sessions[0]).court_bookings").includes(availability));
    const plainSections = run(context, "listCourtSectionsByVoteOrder(sessionCourtAllocationDisplay(state.sessions[0]), 6)");
    assert.match(plainSections, /Court 6\n1\.\n2\.\n3\.$/);
    for (const template of ["", "{{player_list_sections}}", "{{court_sections}}\n{{court_bookings}} "]) {
      context.__template = template;
      run(context, "state.settings.finalListTemplate = __template");
      const message = run(context, "buildFinalListMessage(state.sessions[0])");
      assert.match(message, /Court 6\n1\.\n2\.\n3\./);
      assert.doesNotMatch(message, /Court \d+ \(/);
      assert.ok(message.includes(availability), "separate booking-time breakdown is preserved");
      assert.equal(message.split("\n").filter(line => /^\d+\.$/.test(line)).length, 15);
    }
    context.__template = before.settings.finalListTemplate;
    run(context, "state.settings.finalListTemplate = __template");
    assert.deepEqual(jsonValue(context, "state"), before);
  }
});

test("court identities retain equal-count changes and permit adjacent overnight reuse", () => {
  const context = createAppContext();
  context.__bookings = [
    { startTime: "23:00", endTime: "00:00", courts: 2, courtNumbers: [2, 4] },
    { startTime: "00:00", endTime: "01:00", courts: 2, courtNumbers: [4, 6] }
  ];
  assert.deepEqual(jsonValue(context, "validateCourtSlots(__bookings).slots"), context.__bookings);
  assert.equal(run(context, "courtSlotCourtHours(__bookings)"), 4);
  context.__bookings[1].courtNumbers = [4, 2];
  assert.deepEqual(jsonValue(context, "validateCourtSlots(__bookings).slots"), [
    { startTime: "23:00", endTime: "01:00", courts: 2, courtNumbers: [2, 4] }
  ]);
  context.__bookings[1].startTime = "23:30";
  assert.equal(run(context, "validateCourtSlots(__bookings).valid"), false);
});

test("editing only court numbers does not change financial basis or recurrence duplicate detection", () => {
  const context = createAppContext();
  context.__original = baseSession({ bookedCourts: 2, plannedCourts: 2, payments: { p1: { amount: 20, paidAmount: 20 } } });
  context.__labeled = { ...context.__original, courtBookings: [{ startTime: "19:00", endTime: "21:00", courts: 2, courtNumbers: [2, 4] }] };
  assert.equal(run(context, "sessionFinancialBasisChanged(__original, __labeled)"), false);
  assert.equal(run(context, "sessionScheduleKey(__original) === sessionScheduleKey(__labeled)"), true);
  context.__labeled.courtBookings[0].endTime = "22:00";
  assert.equal(run(context, "sessionFinancialBasisChanged(__original, __labeled)"), true);
});

test("numbered bookings are independent across recurring sessions", () => {
  const context = createAppContext();
  setAppState(context, baseFixture());
  context.__base = baseSession({ date: "2026-10-03", courtBookings: [{ startTime: "19:00", endTime: "21:00", courts: 2, courtNumbers: [2, 4] }] });
  run(context, "globalThis.__created = buildNewSessionRecords(__base, { frequency: 'weekly', endDate: '2026-10-17' }, [])");
  assert.equal(run(context, "__created.valid"), true);
  assert.equal(run(context, "__created.records.length"), 3);
  run(context, "__created.records[0].courtBookings[0].courtNumbers[0] = 8");
  assert.deepEqual(jsonValue(context, "__created.records[1].courtBookings[0].courtNumbers"), [2, 4]);
  assert.deepEqual(context.__base.courtBookings[0].courtNumbers, [2, 4]);
});

test("published lists include actual booked courts for saved templates without changing poll copy", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({
    players: [player("p1", "Player One")],
    sessions: [baseSession({ courtBookings: [{ startTime: "19:00", endTime: "21:00", courts: 1, courtNumbers: [4] }], responses: [{ id: "r1", playerId: "p1", voteOrder: 1, attendanceChoice: "in" }] })]
  }));
  const poll = run(context, "buildPollMessage(state.sessions[0])");
  const originalPlayers = jsonValue(context, "allocateSession(state.sessions[0]).courts.map(court => court.players)");
  for (const template of ["{{player_list_sections}}", "{{court_sections}}", "{{court_bookings}}\n{{player_list_sections}}", "Custom list"]) {
    context.__template = template;
    run(context, "state.settings.finalListTemplate = __template");
    const message = run(context, "buildFinalListMessage(state.sessions[0])");
    assert.match(message, /7:00 to 9:00 PM: Court 4/);
    assert.equal((message.match(/\*Booked Courts\*/g) || []).length, 1);
    assert.doesNotMatch(message, /Court 1\b/);
  }
  run(context, "delete state.sessions[0].courtBookings");
  assert.equal(run(context, "buildPollMessage(state.sessions[0])"), poll);
  assert.deepEqual(jsonValue(context, "allocateSession(state.sessions[0]).courts.map(court => court.players)"), originalPlayers);
});

test("manual capacity beyond booked courts preserves legacy copy without inventing numbered courts", () => {
  const context = createAppContext();
  const players = Array.from({ length: 7 }, (_, index) => player(`p${index}`, `Player ${index}`));
  setAppState(context, baseFixture({ players, sessions: [baseSession({
    expectedPlayers: 7,
    responses: players.map((item, index) => ({ id: `r${index}`, playerId: item.id, voteOrder: index + 1, attendanceChoice: "in" }))
  })] }));
  assert.match(run(context, "buildFinalListMessage(state.sessions[0])"), /Court 2/);
  run(context, "state.sessions[0].courtBookings = [{ startTime: '19:00', endTime: '21:00', courts: 1, courtNumbers: [4] }]");
  const message = run(context, "buildFinalListMessage(state.sessions[0])");
  assert.match(message, /Court 4/);
  assert.match(message, /Player Group 2/);
  assert.doesNotMatch(message, /Court 2/);
  assert.match(message, /Player 6/);
});

test("changing physical court sets uses time breakdown instead of inventing fixed assignments", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({
    players: [player("p1", "Player One")],
    sessions: [baseSession({
      courtBookings: [
        { startTime: "19:00", endTime: "20:00", courts: 1, courtNumbers: [4] },
        { startTime: "20:00", endTime: "21:00", courts: 1, courtNumbers: [6] }
      ], responses: [{ id: "r1", playerId: "p1", voteOrder: 1, attendanceChoice: "in" }]
    })]
  }));
  const message = run(context, "buildFinalListMessage(state.sessions[0])");
  assert.match(message, /7:00 to 8:00 PM: Court 4/);
  assert.match(message, /8:00 to 9:00 PM: Court 6/);
  assert.match(message, /Player Group 1/);
  assert.doesNotMatch(message, /Court 1\b/);
});

test("invalid imported court labels do not change valid booking costs", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession({
    courtBookings: [
      { startTime: "19:00", endTime: "21:00", courts: 2, courtNumbers: [2, 4] },
      { startTime: "19:00", endTime: "20:00", courts: 1, courtNumbers: [4] }
    ]
  })] }));
  assert.equal(run(context, "sessionCourtHours(state.sessions[0])"), 5);
  assert.equal(run(context, "sessionMaxCourts(state.sessions[0])"), 3);
  assert.equal(run(context, "validateCourtSlots(state.sessions[0].courtBookings).valid"), false);
});

test("legacy variable court slots derive operations while preserving explicit capacity", () => {
  const context = createAppContext();
  const slots = [
    { startTime: "20:00", endTime: "21:00", courts: 3 },
    { startTime: "21:00", endTime: "22:00", courts: 2 }
  ];
  setAppState(
    context,
    baseFixture({
      courts: [court("court-1", "Test Court", "Test Area", 50)],
      sessions: [baseSession({ id: "variable-courts", courtSlots: slots, expectedPlayers: 6, totalPaid: 250 })]
    })
  );

  assert.deepEqual(jsonValue(context, "state.sessions[0].courtSlots"), slots);
  assert.equal(run(context, "state.sessions[0].startTime"), "20:00");
  assert.equal(run(context, "state.sessions[0].endTime"), "22:00");
  assert.equal(run(context, "state.sessions[0].bookedCourts"), 3);
  assert.equal(run(context, "state.sessions[0].expectedPlayers"), 6);
  assert.equal(run(context, "sessionCourtHours(state.sessions[0])"), 5);
  assert.equal(run(context, "calculateCourtFeeForSlots('court-1', state.sessions[0].courtSlots)"), 250);
  assert.equal(run(context, "allocateSession(state.sessions[0]).capacity"), 6);
  assert.equal(run(context, "sessionCourtCountLabel(state.sessions[0])"), "3 → 2");
  assert.deepEqual(jsonValue(context, "jsonFromFirestoreValue(firestoreValueFromJson(state.sessions[0].courtSlots))"), slots);

  const card = run(context, "renderSessionCard(state.sessions[0])");
  assert.match(card, /<span>Courts<\/span><strong>3 → 2<\/strong>/);
  assert.match(card, /8:00 to 9:00 PM/);
  assert.match(card, /9:00 to 10:00 PM/);
  assert.match(card, />3 courts</);
  assert.match(card, />2 courts</);
  assert.equal(run(context, "templateData(state.sessions[0]).planned_courts"), "3 → 2");
  assert.match(run(context, "buildBookingRequest(state.courts[0])"), /Total court-hours: 5/);
  assert.equal(
    run(context, "dashboardCourtSpend([{ court: state.courts[0], courtFee: 250, session: state.sessions[0] }])[0].detail"),
    "1 sessions, 5 court-hours"
  );
});

test("court booking validation combines additive overlaps and supports overnight sequences", () => {
  const context = createAppContext();

  assert.equal(run(context, `validateCourtSlots([{ startTime: "20:00", endTime: "20:00", courts: 2 }]).valid`), false);
  context.__additiveBookings = [
    { startTime: "19:00", endTime: "21:00", courts: 2 },
    { startTime: "19:00", endTime: "20:00", courts: 1 }
  ];
  assert.equal(run(context, "validateCourtSlots(__additiveBookings).valid"), true);
  assert.deepEqual(jsonValue(context, "validateCourtSlots(__additiveBookings).slots"), [
    { startTime: "19:00", endTime: "20:00", courts: 3 },
    { startTime: "20:00", endTime: "21:00", courts: 2 }
  ]);
  assert.equal(run(context, "courtSlotCourtHours(__additiveBookings)"), 5);
  assert.equal(run(context, "courtSlotMaxCourts(__additiveBookings)"), 3);
  assert.equal(
    run(context, `courtSlotCourtHours([
      { startTime: "23:00", endTime: "00:00", courts: 2 },
      { startTime: "00:00", endTime: "01:00", courts: 1 }
    ])`),
    3
  );
});

test("original court bookings persist while the session card uses the derived timeline", () => {
  const context = createAppContext();
  const courtBookings = [
    { startTime: "19:00", endTime: "21:00", courts: 2 },
    { startTime: "19:00", endTime: "20:00", courts: 1 }
  ];
  setAppState(
    context,
    baseFixture({
      sessions: [baseSession({ id: "additive-bookings", courtBookings, expectedPlayers: 16, totalPaid: 250 })]
    })
  );

  assert.deepEqual(jsonValue(context, "state.sessions[0].courtBookings"), courtBookings);
  assert.equal(run(context, "Object.hasOwn(state.sessions[0], 'courtSlots')"), false);
  assert.deepEqual(
    jsonValue(context, "jsonFromFirestoreValue(firestoreValueFromJson(state.sessions[0].courtBookings))"),
    courtBookings
  );
  assert.deepEqual(jsonValue(context, "sessionCourtBookings(state.sessions[0])"), courtBookings);
  assert.deepEqual(jsonValue(context, "sessionCourtSlots(state.sessions[0])"), [
    { startTime: "19:00", endTime: "20:00", courts: 3 },
    { startTime: "20:00", endTime: "21:00", courts: 2 }
  ]);
  assert.equal(run(context, "sessionCourtHours(state.sessions[0])"), 5);
  assert.equal(run(context, "sessionMaxCourts(state.sessions[0])"), 3);
  assert.equal(run(context, "sessionCourtCountLabel(state.sessions[0])"), "3 → 2");
  assert.equal(run(context, "allocateSession(state.sessions[0]).capacity"), 16);

  const modalHtml = run(context, 'renderSessionModal("additive-bookings")');
  assert.equal((modalHtml.match(/data-session-court-slot>/g) || []).length, 2);
  assert.match(modalHtml, /name="slotStartTime"[^>]*value="19:00"[\s\S]*name="slotEndTime"[^>]*value="21:00"[\s\S]*name="slotCourts"[^>]*value="2"/);
  assert.match(modalHtml, /name="expectedPlayers"[^>]*value="16"[^>]*data-manual="true"/);
  assert.match(modalHtml, /data-action="reset-session-capacity"(?![^>]*disabled)/);
  assert.match(modalHtml, /5 court-hours; 3 peak courts/);

  const cardHtml = run(context, "renderSessionCard(state.sessions[0])");
  assert.match(cardHtml, /<span>Courts<\/span><strong>3 → 2<\/strong>/);
  assert.match(cardHtml, /7:00 to 8:00 PM/);
  assert.match(cardHtml, /8:00 to 9:00 PM/);
});

test("slot sessions without saved capacity default to peak courts times players per court", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      sessions: [baseSession({
        courtBookings: [
          { startTime: "19:00", endTime: "21:00", courts: 2 },
          { startTime: "19:00", endTime: "20:00", courts: 1 }
        ],
        expectedPlayers: undefined
      })]
    })
  );

  assert.equal(run(context, "state.sessions[0].expectedPlayers"), 18);
  assert.equal(run(context, "allocateSession(state.sessions[0]).capacity"), 18);
});

test("legacy single-allocation sessions keep their stored capacity until edited", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession({ expectedPlayers: 4, bookedCourts: 2, plannedCourts: 2 })] }));

  assert.equal(run(context, "Object.hasOwn(state.sessions[0], 'courtSlots')"), false);
  assert.deepEqual(jsonValue(context, "sessionCourtSlots(state.sessions[0])"), [
    { startTime: "19:00", endTime: "21:00", courts: 2 }
  ]);
  assert.equal(run(context, "allocateSession(state.sessions[0]).capacity"), 4);
});

test("court slot changes are part of the protected session financial basis", () => {
  const context = createAppContext();
  context.__current = baseSession({
    courtSlots: [{ startTime: "20:00", endTime: "22:00", courts: 2 }],
    startTime: "20:00",
    endTime: "22:00",
    bookedCourts: 2,
    plannedCourts: 2
  });
  context.__same = { ...context.__current, courtSlots: [{ startTime: "20:00", endTime: "22:00", courts: 2 }] };
  context.__changed = {
    ...context.__current,
    courtSlots: [
      { startTime: "20:00", endTime: "21:00", courts: 3 },
      { startTime: "21:00", endTime: "22:00", courts: 2 }
    ],
    bookedCourts: 3,
    plannedCourts: 3
  };
  context.__capacityChanged = { ...context.__current, expectedPlayers: context.__current.expectedPlayers + 1 };

  assert.equal(run(context, "sessionFinancialBasisChanged(__current, __same)"), false);
  assert.equal(run(context, "sessionFinancialBasisChanged(__current, __changed)"), true);
  assert.equal(run(context, "sessionFinancialBasisChanged(__current, __capacityChanged)"), true);
});

test("session date defaults choose friday saturday and flexiday timings", () => {
  const context = createAppContext();

  assert.equal(run(context, 'sessionTypeForDate("2026-07-10")'), "Friday");
  assert.deepEqual(jsonValue(context, 'sessionDefaultTimesForDate("2026-07-10")'), { startTime: "19:00", endTime: "21:00" });
  assert.equal(run(context, 'sessionTypeForDate("2026-07-11")'), "Saturday");
  assert.deepEqual(jsonValue(context, 'sessionDefaultTimesForDate("2026-07-11")'), { startTime: "18:00", endTime: "20:00" });
  assert.equal(run(context, 'sessionTypeForDate("2026-07-12")'), "FlexiDay");
  assert.deepEqual(jsonValue(context, 'sessionDefaultTimesForDate("2026-07-12")'), { startTime: "20:00", endTime: "22:00" });
});

test("session date change updates modal type and time defaults", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ courts: [court("court-booking", "Booking")] }));

  const result = jsonValue(
    context,
    `(() => {
      const form = {
        dataset: {},
        elements: {
          date: { value: "2026-07-11" },
          type: { value: "Friday" },
          startTime: { value: "19:00" },
          endTime: { value: "21:00" },
          courts: { value: "2" },
          courtId: { value: "court-booking" },
          expectedPlayers: { value: "", dataset: {} },
          totalPaid: { value: "", dataset: {} },
          shuttleCost: { value: "5" },
          waterCost: { value: "12", dataset: { manual: "true" } },
          perPersonAmount: { value: "", dataset: {} }
        },
        querySelector(selector) {
          return selector === "[data-court-fee-input]" ? this.elements.totalPaid : null;
        }
      };
      applySessionDateDefaults(form);
      return {
        type: form.elements.type.value,
        startTime: form.elements.startTime.value,
        endTime: form.elements.endTime.value,
        expectedPlayers: form.elements.expectedPlayers.value,
        waterCost: form.elements.waterCost.value,
        perPersonAmount: form.elements.perPersonAmount.value
      };
    })()`
  );

  assert.deepEqual(result, { type: "Saturday", startTime: "18:00", endTime: "20:00", expectedPlayers: 12, waterCost: "12", perPersonAmount: 22 });
});

test("manual session capacity stays fixed and reset restores the booking-duration suggestion", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ courts: [court("court-1", "Court One", "Area", 50)] }));

  const result = jsonValue(
    context,
    `(() => {
      const resetButton = { disabled: true };
      const summary = { textContent: "" };
      const form = {
        elements: {
          startTime: { value: "19:00" },
          endTime: { value: "21:00" },
          courts: { value: "3" },
          courtId: { value: "court-1" },
          expectedPlayers: { value: "16", dataset: { manual: "true" } },
          totalPaid: { value: "300", dataset: { manual: "true" } },
          shuttleCost: { value: "0" },
          perPersonAmount: { value: "19", dataset: {} }
        },
        querySelector(selector) {
          if (selector === "[data-court-fee-input]") return this.elements.totalPaid;
          if (selector === "[data-session-court-slot-summary]") return summary;
          if (selector === '[data-action="reset-session-capacity"]') return resetButton;
          return null;
        }
      };
      updateSessionModalCalculations(form);
      const manualCapacity = form.elements.expectedPlayers.value;
      const manualRate = form.elements.perPersonAmount.value;
      const resetEnabled = !resetButton.disabled;
      delete form.elements.expectedPlayers.dataset.manual;
      updateSessionModalCalculations(form);
      return {
        manualCapacity,
        manualRate,
        resetEnabled,
        suggestedCapacity: form.elements.expectedPlayers.value,
        suggestedRate: form.elements.perPersonAmount.value,
        resetDisabled: resetButton.disabled,
        summary: summary.textContent
      };
    })()`
  );

  assert.deepEqual(result, {
    manualCapacity: "16",
    manualRate: 19,
    resetEnabled: true,
    suggestedCapacity: 18,
    suggestedRate: 17,
    resetDisabled: true,
    summary: "6 court-hours; 3 peak courts"
  });
});

test("session defaults validate every configurable schedule and amount", () => {
  const context = createAppContext();

  assert.equal(run(context, "validateSessionSettingsCandidate(emptyState().settings).valid"), true);
  assert.match(
    run(context, 'validateSessionSettingsCandidate({ ...emptyState().settings, defaultFridayStartTime: "18:15" }).message'),
    /30-minute intervals/
  );
  assert.match(
    run(context, "validateSessionSettingsCandidate({ ...emptyState().settings, defaultSaturdayCourts: 0 }).message"),
    /between 1 and 20/
  );
  assert.match(
    run(context, "validateSessionSettingsCandidate({ ...emptyState().settings, defaultShuttleCost: -1 }).message"),
    /zero or more/
  );
});

test("session defaults drive the complete new-session form", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-07-03T10:00:00");
  setAppState(
    context,
    baseFixture({
      courts: [court("court-a", "Alpha", "Area", 45), court("court-b", "Bravo", "Area", 60)],
      settings: {
        defaultSessionWeekday: 6,
        defaultCourtId: "court-b",
        defaultPlayersPerCourt: 5,
        defaultShuttleCost: 7,
        defaultSaturdayStartTime: "18:30",
        defaultSaturdayEndTime: "20:30",
        defaultSaturdayCourts: 3,
        autoCalculateCourtFee: false,
        defaultCourtFee: 180,
        autoCalculatePerPersonRate: false,
        defaultPerPersonAmount: 16,
        defaultRecurrence: "weekly"
      }
    })
  );

  const html = run(context, "renderSessionModal()");
  assert.match(html, /type="date"[^>]*value="2026-07-04"/);
  assert.match(html, /<option value="Saturday" selected>Saturday<\/option>/);
  assert.match(html, /<option value="court-b" selected>Bravo<\/option>/);
  assert.match(html, /name="slotStartTime"[^>]*value="18:30"/);
  assert.match(html, /name="slotEndTime"[^>]*value="20:30"/);
  assert.match(html, /name="slotCourts"[^>]*value="3"/);
  assert.match(html, /name="expectedPlayers"[^>]*value="15"/);
  assert.match(html, /name="totalPaid"[^>]*value="180"[^>]*data-manual="true"/);
  assert.match(html, /name="waterCost"[^>]*value="0"[^>]*data-manual="true"/);
  assert.match(html, /name="shuttleCost"[^>]*value="7"/);
  assert.match(html, /name="perPersonAmount"[^>]*value="16"[^>]*data-manual="true"/);
  assert.match(html, /name="recurrence" value="weekly"[^>]*checked/);
  assert.match(html, /name="recurrenceEndDate"[^>]*value="2026-07-04"/);
  assert.match(html, /data-session-recurrence-summary>1 session/);
  assert.match(html, />Create Sessions<\/button>/);

  const settingsHtml = run(context, "renderSessionDefaultsSettings()");
  assert.match(settingsHtml, /data-form="session-defaults"/);
  assert.match(settingsHtml, /name="defaultSessionWeekday"/);
  assert.match(settingsHtml, /name="defaultCourtId"/);
  assert.match(settingsHtml, /name="defaultSaturdayStartTime"/);
  assert.doesNotMatch(settingsHtml, /name="defaultRecurrenceWeeks"/);
  assert.doesNotMatch(settingsHtml, /Default Weekly Sessions/);
  assert.doesNotMatch(settingsHtml, /Water per 2 Courts/);
  assert.doesNotMatch(settingsHtml, /Calculate Water Cost/);
  assert.match(settingsHtml, /Save Session Defaults/);
});

test("weekly recurrence builds an inclusive bounded date plan", () => {
  const context = createAppContext();

  assert.deepEqual(jsonValue(context, 'buildSessionRecurrencePlan("2026-07-18", "weekly", "2026-08-15").dates'), [
    "2026-07-18",
    "2026-07-25",
    "2026-08-01",
    "2026-08-08",
    "2026-08-15"
  ]);
  assert.equal(run(context, "typeof weeklyRecurrenceEndDate"), "undefined");
  assert.match(
    run(context, 'buildSessionRecurrencePlan("2026-07-18", "weekly", "2026-07-17").message'),
    /cannot be before/
  );
  assert.match(
    run(context, 'buildSessionRecurrencePlan("2026-07-18", "weekly", addDaysIso("2026-07-18", 53 * 7)).message'),
    /at most 53/
  );
});

test("selecting weekly initializes Repeat Until to the selected session date", () => {
  const context = createAppContext();
  const result = jsonValue(
    context,
    `(() => {
      const frequency = { value: "weekly" };
      const fields = { hidden: true };
      const endInput = { value: "", disabled: true, required: false };
      const summary = { textContent: "" };
      const submit = { textContent: "" };
      const form = {
        dataset: {},
        elements: { date: { value: "2026-07-18" } },
        querySelector(selector) {
          if (selector === '[name="recurrence"]:checked') return frequency;
          if (selector === "[data-session-recurrence-fields]") return fields;
          if (selector === "[data-session-recurrence-end]") return endInput;
          if (selector === "[data-session-recurrence-summary]") return summary;
          if (selector === "[data-session-submit-label]") return submit;
          return null;
        }
      };
      updateSessionRecurrenceControls(form);
      return {
        hidden: fields.hidden,
        endDate: endInput.value,
        disabled: endInput.disabled,
        required: endInput.required,
        summary: summary.textContent,
        submit: submit.textContent
      };
    })()`
  );

  assert.deepEqual(result, {
    hidden: false,
    endDate: "2026-07-18",
    disabled: false,
    required: true,
    summary: "1 session",
    submit: "Create Sessions"
  });
});

test("weekly creation produces independent sessions and blocks partial duplicate batches", () => {
  const context = createAppContext();
  setAppState(context, baseFixture());
  context.__recurrenceBase = {
    type: "Saturday",
    date: "2026-07-18",
    startTime: "18:00",
    endTime: "20:00",
    courtId: "court-1",
    courtBookings: [{ startTime: "18:00", endTime: "20:00", courts: 3 }],
    plannedCourts: 3,
    bookedCourts: 3,
    playersPerCourt: 6,
    expectedPlayers: 18,
    totalPaid: 300,
    shuttleCost: 5,
    waterCost: 12,
    perPersonAmount: 18,
    stage: "Draft",
    bookingStatus: "Pre-booked",
    pollStatus: "Draft"
  };
  const creation = jsonValue(
    context,
    '__creation = buildNewSessionRecords(__recurrenceBase, { frequency: "weekly", endDate: "2026-08-15" }, [])'
  );

  assert.equal(creation.valid, true);
  assert.equal(creation.records.length, 5);
  assert.equal(new Set(creation.records.map((session) => session.id)).size, 5);
  assert.equal(new Set(creation.records.map((session) => session.recurrence.id)).size, 1);
  assert.deepEqual(creation.records.map((session) => session.recurrence.sequence), [1, 2, 3, 4, 5]);
  assert.ok(creation.records.every((session) => session.groupId === "group-saturday"));
  assert.deepEqual(
    jsonValue(context, "jsonFromFirestoreValue(firestoreValueFromJson(__creation.records[0].recurrence))"),
    creation.records[0].recurrence
  );

  run(context, "__creation.records[1].courtBookings[0].courts = 2; __creation.records[1].totalPaid = 200");
  assert.equal(run(context, "__creation.records[0].courtBookings[0].courts"), 3);
  assert.equal(run(context, "Object.hasOwn(__creation.records[0], 'courtSlots')"), false);
  assert.equal(run(context, "__creation.records[0].totalPaid"), 300);
  assert.notEqual(run(context, "__creation.records[0].responses === __creation.records[1].responses"), true);

  context.__existingConflict = { ...context.__recurrenceBase, date: "2026-08-01" };
  const duplicate = jsonValue(
    context,
    '__duplicate = buildNewSessionRecords(__recurrenceBase, { frequency: "weekly", endDate: "2026-08-15" }, [__existingConflict])'
  );
  assert.equal(duplicate.valid, false);
  assert.equal(duplicate.records.length, 0);
  assert.match(duplicate.message, /No sessions were created/);
});

test("one recurring occurrence can be edited or cancelled without changing the others", () => {
  const context = createAppContext();
  setAppState(context, baseFixture());
  context.__recurrenceBase = {
    type: "Saturday",
    date: "2026-07-18",
    startTime: "18:00",
    endTime: "20:00",
    courtId: "court-1",
    courtBookings: [{ startTime: "18:00", endTime: "20:00", courts: 3 }],
    plannedCourts: 3,
    bookedCourts: 3,
    playersPerCourt: 6,
    expectedPlayers: 18,
    totalPaid: 300,
    shuttleCost: 5,
    waterCost: 12,
    perPersonAmount: 18,
    stage: "Draft",
    bookingStatus: "Pre-booked",
    pollStatus: "Draft"
  };
  const records = jsonValue(
    context,
    'buildNewSessionRecords(__recurrenceBase, { frequency: "weekly", endDate: "2026-08-15" }, []).records'
  );
  setAppState(context, baseFixture({ sessions: records }));
  const cancelledId = records[1].id;
  const retainedIds = records.filter((session) => session.id !== cancelledId).map((session) => session.id);

  run(context, `state.sessions.find((session) => session.id === ${JSON.stringify(records[2].id)}).totalPaid = 240`);
  assert.equal(run(context, `state.sessions.find((session) => session.id === ${JSON.stringify(records[0].id)}).totalPaid`), 300);
  const editHtml = run(context, `renderSessionModal(${JSON.stringify(records[2].id)})`);
  assert.match(editHtml, /name="editScope" value="single"[^>]*checked/);
  assert.match(editHtml, /data-session-repeat-controls disabled/);
  assert.match(editHtml, /name="recurrence" value="weekly"[^>]*checked/);

  run(context, "showToast = () => {};");
  context.__deleteTarget = { dataset: { deleteType: "session", session: cancelledId } };
  assert.equal(run(context, "executeConfirmedDelete(__deleteTarget)"), true);
  assert.equal(run(context, "state.sessions.length"), 4);
  assert.equal(run(context, `Boolean(state.sessions.find((session) => session.id === ${JSON.stringify(cancelledId)}))`), false);
  assert.deepEqual(jsonValue(context, "state.sessions.map((session) => session.id)"), retainedIds);
});

function recurrenceEditContext() {
  const context = createAppContext();
  installFakeDate(context, "2026-10-01T12:00:00");
  setAppState(context, baseFixture({
    sessions: ["2026-09-25", "2026-10-02", "2026-10-09", "2026-10-16"].map((date, index) => baseSession({
      id: `weekly-${index}`, date, stage: "Draft", totalPaid: 120, perPersonAmount: 20,
      organizerPlayerId: "organizer", coOrganizerPlayerId: "co-organizer",
      courtBookings: [{ startTime: "19:00", endTime: "21:00", courts: 1, courtNumbers: [4] }],
      recurrence: { id: "series-1", frequency: "weekly", startDate: "2026-09-25", endDate: "2026-10-16", sequence: index + 1, count: 4 }
    }))
  }));
  run(context, `
    __original = JSON.stringify(state);
    __data = JSON.parse(JSON.stringify(state.sessions[1]));
    __options = { scope: "series", frequency: "weekly", endDate: "2026-10-16" };
  `);
  return context;
}

test("single recurring edits retain the series and leave every other occurrence unchanged", () => {
  const context = recurrenceEditContext();
  const before = jsonValue(context, "state.sessions");
  run(context, '__data.totalPaid = 180; __data.perPersonAmount = 30; __plan = buildSessionEditPlan(state.sessions[1], __data, {scope:"single", frequency:"none"})');
  assert.equal(run(context, "__plan.valid"), true);
  assert.equal(run(context, "JSON.stringify(state) === __original"), true);
  run(context, "applySessionEditPlan(__plan)");
  assert.equal(run(context, "state.sessions[1].totalPaid"), 180);
  assert.deepEqual(jsonValue(context, "state.sessions[1].recurrence"), before[1].recurrence);
  assert.deepEqual(jsonValue(context, "state.sessions.filter((item) => item.id !== 'weekly-1')"), before.filter((item) => item.id !== "weekly-1"));
});

test("full series edits preserve past history, IDs, rosters and independent capacity", () => {
  const context = recurrenceEditContext();
  run(context, `
    state.sessions[2].expectedPlayers = 10;
    state.sessions[2].perPersonAmount = 17;
    state.sessions[2].notes = "Independent booking";
    state.sessions[2].responses = [{id:"vote", playerId:"player-a", voteOrder:1, attendanceChoice:"in"}];
    state.sessions[2].sent = {poll:"sent"};
    __data.courtBookings[0].courtNumbers = [6];
    __plan = buildSessionEditPlan(state.sessions[1], __data, __options);
  `);
  const past = jsonValue(context, "state.sessions[0]");
  assert.equal(run(context, "__plan.valid"), true);
  assert.equal(run(context, "__plan.updated.length"), 3);
  run(context, "applySessionEditPlan(__plan)");
  assert.deepEqual(jsonValue(context, "state.sessions[0]"), past);
  assert.deepEqual(jsonValue(context, "state.sessions.map(item => item.id)"), ["weekly-0", "weekly-1", "weekly-2", "weekly-3"]);
  assert.equal(run(context, "state.sessions[2].expectedPlayers"), 10);
  assert.equal(run(context, "state.sessions[2].perPersonAmount"), 17);
  assert.equal(run(context, "state.sessions[2].notes"), "Independent booking");
  assert.equal(run(context, "state.sessions[2].responses[0].id"), "vote");
  assert.equal(run(context, "state.sessions[2].sent.poll"), "sent");
  assert.deepEqual(jsonValue(context, "state.sessions.slice(1).map(item => item.courtBookings[0].courtNumbers)"), [[6], [6], [6]]);
  run(context, "state.sessions[1].courtBookings[0].courtNumbers[0] = 9");
  assert.equal(run(context, "state.sessions[2].courtBookings[0].courtNumbers[0]"), 6);
});

test("series extension adds fresh occurrences without restoring an independently cancelled date", () => {
  const context = recurrenceEditContext();
  run(context, `
    state.sessions = state.sessions.filter(item => item.id !== "weekly-2");
    __options.endDate = "2026-10-30";
    __plan = buildSessionEditPlan(state.sessions[1], __data, __options);
  `);
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.created.map(item=>item.date)"), ["2026-10-23", "2026-10-30"]);
  assert.equal(run(context, "__plan.created[0].organizerPlayerId"), "organizer");
  assert.deepEqual(jsonValue(context, "__plan.created.map(item=>[item.responses,item.payments,item.sent,item.notes])"), [[[], {}, {}, ""], [[], {}, {}, ""]]);
  run(context, "applySessionEditPlan(__plan)");
  assert.equal(run(context, 'state.sessions.some(item=>item.date === "2026-10-09")'), false);
  const reloaded = jsonValue(context, "state");
  setAppState(context, reloaded);
  assert.equal(run(context, "state.sessions.at(-1).recurrence.endDate"), "2026-10-30");
  assert.equal(run(context, "state.sessions.at(-1).courtBookings[0].courtNumbers[0]"), 4);
});

test("series shortening removes only empty future occurrences and leaves the past intact", () => {
  const context = recurrenceEditContext();
  run(context, '__options.endDate = "2026-10-09"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.removed.map(item=>item.id)"), ["weekly-3"]);
  assert.equal(run(context, "JSON.stringify(state) === __original"), true);
  run(context, "applySessionEditPlan(__plan)");
  assert.deepEqual(jsonValue(context, "state.sessions.map(item=>item.id)"), ["weekly-0", "weekly-1", "weekly-2"]);
});

test("series extensions retain the original weekday after an occurrence was moved independently", () => {
  const context = recurrenceEditContext();
  run(context, 'state.sessions[1].date = "2026-10-03"; __data.date = "2026-10-03"; __options.endDate = "2026-10-30"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.created.map(item=>item.date)"), ["2026-10-23", "2026-10-30"]);
  assert.equal(run(context, "__plan.updated[0].date"), "2026-10-03");
  run(context, 'applySessionEditPlan(__plan); __data = {...state.sessions[1]}; __options.endDate = "2026-11-06"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.created.map(item=>item.date)"), ["2026-11-06"]);
});

for (const history of [
  'responses = [{id:"vote"}]', 'notes = "Keep this"', 'sent = {poll:"sent"}',
  'manualAttendedPlayerIds = ["player-a"]', 'payments = {"player-a":{paidAmount:1}}'
]) {
  test(`series shortening is atomic with retained ${history.split(" =")[0]}`, () => {
    const context = recurrenceEditContext();
    run(context, `state.sessions[3].${history}; __before = JSON.stringify(state); __options.endDate = "2026-10-09"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)`);
    assert.equal(run(context, "__plan.valid"), false);
    assert.match(run(context, "__plan.message"), /history/);
    assert.equal(run(context, "applySessionEditPlan(__plan)"), false);
    assert.equal(run(context, "JSON.stringify(state) === __before"), true);
  });
}

test("financial conflicts stop the entire series while court-number edits remain allowed", () => {
  const context = recurrenceEditContext();
  run(context, 'state.sessions[2].payments = {payer:{paidAmount:10}}; __before = JSON.stringify(state); __data.totalPaid = 150; __options.feeExplicit = true; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), false);
  assert.match(run(context, "__plan.message"), /recorded payments/);
  assert.equal(run(context, "JSON.stringify(state) === __before"), true);
  run(context, '__data.totalPaid = 120; __data.courtBookings[0].courtNumbers = [6]; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  assert.equal(run(context, "__plan.updated[1].payments.payer.paidAmount"), 10);
});

test("series date shifts retain IDs and weekly spacing without moving past sessions", () => {
  const context = recurrenceEditContext();
  run(context, '__data.date = "2026-10-03"; __options.endDate = "2026-10-17"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.updated.map(item=>[item.id,item.date,item.type])"), [
    ["weekly-1", "2026-10-03", "Saturday"], ["weekly-2", "2026-10-10", "Saturday"], ["weekly-3", "2026-10-17", "Saturday"]
  ]);
  run(context, "applySessionEditPlan(__plan)");
  assert.equal(run(context, "state.sessions[0].date"), "2026-09-25");
});

test("a series can stop repeating while preserving past sessions", () => {
  const context = recurrenceEditContext();
  run(context, '__options.frequency = "none"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.removed.map(item=>item.id)"), ["weekly-2", "weekly-3"]);
  run(context, "applySessionEditPlan(__plan)");
  assert.equal(run(context, "state.sessions.length"), 2);
  assert.equal(run(context, "Boolean(state.sessions[1].recurrence)"), false);
  assert.equal(run(context, "state.sessions[0].recurrence.id"), "series-1");
});

test("editing a one-time session to weekly retains its roster and ID without copying history", () => {
  const context = recurrenceEditContext();
  run(context, `
    state.sessions = [state.sessions[1]];
    delete state.sessions[0].recurrence;
    state.sessions[0].responses = [{id:"original-vote"}];
    __plan = buildSessionEditPlan(state.sessions[0], __data, {frequency:"weekly", endDate:"2026-10-16"});
  `);
  assert.equal(run(context, "__plan.valid"), true);
  assert.equal(run(context, "__plan.updated[0].id"), "weekly-1");
  assert.equal(run(context, "__plan.updated[0].responses[0].id"), "original-vote");
  assert.equal(run(context, "__plan.created.length"), 2);
  assert.deepEqual(jsonValue(context, "__plan.created.map(item=>item.responses)"), [[], []]);
});

test("series duplicate conflicts, invalid end dates and excessive ranges make no changes", () => {
  const context = recurrenceEditContext();
  run(context, 'state.sessions.push({...__data,id:"external",date:"2026-10-23",recurrence:null}); __before = JSON.stringify(state); __options.endDate = "2026-10-30"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), false);
  assert.match(run(context, "__plan.message"), /matching session/);
  assert.equal(run(context, "JSON.stringify(state) === __before"), true);
  for (const endDate of ["", "2026-10-01", "2028-10-01"]) {
    context.__end = endDate;
    assert.equal(run(context, "buildSessionEditPlan(state.sessions[1], __data, {...__options,endDate:__end}).valid"), false);
  }
});

test("full-series editing from a past occurrence still only updates upcoming records", () => {
  const context = recurrenceEditContext();
  const before = jsonValue(context, "state.sessions[0]");
  run(context, '__data.courtBookings[0].courtNumbers = [8]; __plan = buildSessionEditPlan(state.sessions[0], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  run(context, "applySessionEditPlan(__plan)");
  assert.deepEqual(jsonValue(context, "state.sessions[0]"), before);
  assert.equal(run(context, "__plan.selectedId"), "weekly-1");
});

test("recurrence edit UI exposes scope, saved repeat end and one-time conversion", () => {
  const context = recurrenceEditContext();
  const html = run(context, 'renderSessionModal("weekly-2")');
  assert.match(html, /Full series \(3 upcoming\)/);
  assert.match(html, /name="recurrenceEndDate"[^>]*value="2026-10-16"/);
  assert.match(html, /data-session-repeat-controls disabled/);
  run(context, "delete state.sessions[1].recurrence");
  const onceHtml = run(context, 'renderSessionModal("weekly-1")');
  assert.doesNotMatch(onceHtml, /name="editScope"/);
  assert.doesNotMatch(onceHtml, /data-session-repeat-controls disabled/);
  assert.match(onceHtml, /name="recurrence" value="none"[^>]*checked/);
});

test("series booking changes recalculate automatic fees and capacity while keeping manual values", () => {
  const context = recurrenceEditContext();
  run(context, `
    state.sessions[1].totalPaid = 100;
    state.sessions[1].perPersonAmount = 17;
    state.sessions[2].totalPaid = 80;
    state.sessions[2].expectedPlayers = 5;
    state.sessions[2].perPersonAmount = 19;
    __data = {...state.sessions[1],courtBookings:[{startTime:"19:00",endTime:"21:00",courts:2,courtNumbers:[2,4]}],bookedCourts:2,plannedCourts:2,endTime:"21:00",expectedPlayers:12,totalPaid:200,perPersonAmount:17};
    __plan = buildSessionEditPlan(state.sessions[1], __data, __options);
  `);
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.updated[0] && [__plan.updated[0].bookedCourts,__plan.updated[0].totalPaid,__plan.updated[0].expectedPlayers,__plan.updated[0].perPersonAmount]"), [2, 200, 12, 17]);
  assert.deepEqual(jsonValue(context, "[__plan.updated[1].bookedCourts,__plan.updated[1].totalPaid,__plan.updated[1].expectedPlayers,__plan.updated[1].perPersonAmount]"), [2, 80, 5, 19]);
  run(context, '__plan = buildSessionEditPlan(state.sessions[1], __data, {...__options,capacityExplicit:true,feeExplicit:true,rateExplicit:true})');
  assert.deepEqual(jsonValue(context, "[__plan.updated[1].totalPaid,__plan.updated[1].expectedPlayers,__plan.updated[1].perPersonAmount]"), [200, 12, 17]);
});

test("booking capacity counts one-hour and two-hour rows without using peak courts", () => {
  const context = createAppContext();
  for (const extra of [
    { startTime: "19:00", endTime: "20:00", courts: 1, courtNumbers: [6] },
    { startTime: "20:00", endTime: "21:00", courts: 1, courtNumbers: [6] }
  ]) {
    context.__bookings = [{ startTime: "19:00", endTime: "21:00", courts: 2, courtNumbers: [2, 4] }, extra];
    const before = JSON.stringify(context.__bookings);
    assert.equal(run(context, "suggestedBookingCapacity(__bookings, 6)"), 15);
    assert.equal(run(context, "courtSlotMaxCourts(__bookings)"), 3);
    assert.equal(run(context, "courtSlotCourtHours(__bookings)"), 5);
    assert.equal(JSON.stringify(context.__bookings), before);
  }
  assert.equal(run(context, 'suggestedBookingCapacity([{startTime:"23:00",endTime:"01:00",courts:2},{startTime:"00:00",endTime:"01:00",courts:1}],6)'), 15);
  assert.equal(run(context, 'suggestedBookingCapacity([{startTime:"19:00",endTime:"20:00",courts:1},{startTime:"20:00",endTime:"21:00",courts:1}],6)'), 6);
  assert.equal(run(context, 'suggestedBookingCapacity([{startTime:"19:00",endTime:"20:00",courts:4}],6)'), 12);
  assert.equal(run(context, 'suggestedBookingCapacity([{startTime:"19:00",endTime:"21:00",courts:3}],6)'), 18);
});

test("unsupported durations and fractional places require a manual capacity", () => {
  const context = createAppContext();
  for (const endTime of ["19:30", "20:30", "22:00", "19:00"]) {
    context.__booking = [{ startTime: "19:00", endTime, courts: 1 }];
    assert.equal(run(context, "suggestedBookingCapacity(__booking,6)"), null, endTime);
  }
  assert.equal(run(context, 'suggestedBookingCapacity([{startTime:"19:00",endTime:"20:00",courts:1}],5)'), null);
  assert.equal(run(context, 'suggestedBookingCapacity([{startTime:"19:00",endTime:"21:00",courts:2}],5)'), 10);
  for (const courts of [-1, 0, 1.5]) {
    context.__booking = [{ startTime: "19:00", endTime: "21:00", courts }];
    assert.equal(run(context, "suggestedBookingCapacity(__booking,6)"), null);
  }
});

test("capacity modes preserve manual choices equal to the suggestion through reload", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession({ capacityMode: "manual", expectedPlayers: 6 })] }));
  assert.equal(run(context, "sessionCapacityIsManual(state.sessions[0])"), true);
  assert.match(run(context, 'renderSessionModal("session-1")'), /name="expectedPlayers"[^>]*value="6"[^>]*data-manual="true"/);
  const reloaded = jsonValue(context, "normalizeSession(jsonFromFirestoreValue(firestoreValueFromJson(state.sessions[0])))");
  assert.equal(reloaded.capacityMode, "manual");
  assert.equal(reloaded.expectedPlayers, 6);
  run(context, 'state.sessions[0].capacityMode = "auto"');
  assert.equal(run(context, "sessionCapacityIsManual(state.sessions[0])"), false);
});

test("opening legacy mixed bookings preserves saved capacity and financial values", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession({
    courtBookings: [{ startTime: "19:00", endTime: "21:00", courts: 2 }, { startTime: "20:00", endTime: "21:00", courts: 1 }],
    expectedPlayers: 18, totalPaid: 250, perPersonAmount: 19
  })] }));
  const before = jsonValue(context, "state");
  assert.match(run(context, 'renderSessionModal("session-1")'), /name="expectedPlayers"[^>]*value="18"[^>]*data-manual="true"/);
  assert.equal(run(context, "suggestedBookingCapacity(sessionCourtBookings(state.sessions[0]),6)"), 15);
  assert.equal(run(context, "allocateSession(state.sessions[0]).capacity"), 18);
  assert.equal(run(context, "normalizeSession(state.sessions[0]).perPersonAmount"), 19);
  assert.deepEqual(jsonValue(context, "state"), before);
});

function bookingCapacityFormContext() {
  const context = createAppContext();
  setAppState(context, baseFixture());
  run(context, `
    __bookings = [{startTime:"19:00",endTime:"21:00",courts:2},{startTime:"20:00",endTime:"21:00",courts:1}];
    __reset = {disabled:true};
    __capacity = {value:"",dataset:{},setCustomValidity(value){this.error=value;}};
    __form = {dataset:{},elements:{expectedPlayers:__capacity,courtId:{value:"court-1"},shuttleCost:{value:"0"},totalPaid:{value:250,dataset:{manual:"true"}},perPersonAmount:{value:"",dataset:{}}},
      querySelectorAll(){return __bookings.map(booking=>({querySelector(selector){return {value:selector.includes('slotStartTime')?booking.startTime:selector.includes('slotEndTime')?booking.endTime:selector.includes('slotCourts')?booking.courts:""};}}));},
      querySelector(selector){if(selector==='[data-action="reset-session-capacity"]')return __reset;if(selector==='[data-court-fee-input]')return this.elements.totalPaid;return null;}
    };
  `);
  return context;
}

test("form calculations update duration capacity but retain manual values and saved settings", () => {
  const context = bookingCapacityFormContext();
  run(context, "updateSessionModalCalculations(__form)");
  assert.equal(run(context, "__capacity.value"), 15);
  assert.equal(run(context, "__form.elements.perPersonAmount.value"), 17);
  run(context, '__capacity.dataset.manual="true";__capacity.value=16;__bookings[1].startTime="19:00";updateSessionModalCalculations(__form)');
  assert.equal(run(context, "__capacity.value"), 16);
  assert.equal(run(context, "__reset.disabled"), false);
  run(context, 'delete __capacity.dataset.manual;updateSessionModalCalculations(__form)');
  assert.equal(run(context, "__capacity.value"), 18);
  run(context, 'state.sessions=[{id:"saved",playersPerCourt:8}];__form.dataset.editId="saved";state.settings.defaultPlayersPerCourt=6;updateSessionModalCalculations(__form)');
  assert.equal(run(context, "__capacity.value"), 24, "editing uses the session setting, not a changed global default");
});

test("unsupported form durations clear automatic capacity and accept an explicit manual value", () => {
  const context = bookingCapacityFormContext();
  run(context, '__bookings[1].startTime="19:30";updateSessionModalCalculations(__form)');
  assert.equal(run(context, "__capacity.value"), "");
  assert.match(run(context, "__capacity.error"), /manually/);
  assert.equal(run(context, "__reset.disabled"), true);
  run(context, '__capacity.dataset.manual="true";__capacity.value=16;updateSessionModalCalculations(__form)');
  assert.equal(run(context, "__capacity.value"), 16);
  assert.equal(run(context, "__capacity.error"), "");
  assert.equal(run(context, "__reset.disabled"), true);
});

test("series changes apply duration capacity while retaining manual capacity even at the old automatic value", () => {
  const context = recurrenceEditContext();
  run(context, `
    state.sessions[2].capacityMode="manual";
    __data.courtBookings=[{startTime:"19:00",endTime:"21:00",courts:2,courtNumbers:[2,4]},{startTime:"20:00",endTime:"21:00",courts:1,courtNumbers:[6]}];
    __data.capacityMode="auto";__data.expectedPlayers=15;
    __plan=buildSessionEditPlan(state.sessions[1],__data,__options);
  `);
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.updated.map(s=>s.expectedPlayers)"), [15, 6, 15]);
  assert.deepEqual(jsonValue(context, "__plan.updated.map(s=>s.capacityMode)"), ["auto", "manual", "auto"]);
  const before = jsonValue(context, "state");
  run(context, '__plan=buildSessionEditPlan(state.sessions[1],__data,{...__options,capacityExplicit:true})');
  assert.deepEqual(jsonValue(context, "__plan.updated.map(s=>s.expectedPlayers)"), [15, 15, 15]);
  assert.deepEqual(jsonValue(context, "state"), before);
});

test("unsupported series durations require manual capacity atomically", () => {
  const context = recurrenceEditContext();
  run(context, '__data.courtBookings=[{startTime:"19:00",endTime:"22:00",courts:2}];__plan=buildSessionEditPlan(state.sessions[1],__data,__options)');
  assert.equal(run(context, "__plan.valid"), false);
  assert.match(run(context, "__plan.message"), /Capacity manually/);
  assert.equal(run(context, "JSON.stringify(state)===__original"), true);
  run(context, '__data.expectedPlayers=12;__data.capacityMode="manual";__plan=buildSessionEditPlan(state.sessions[1],__data,{...__options,capacityExplicit:true})');
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.updated.map(s=>s.expectedPlayers)"), [12, 12, 12]);
});

test("published list retains joining order and numbers every vacancy up to saved capacity", () => {
  const context = createAppContext();
  const players = Array.from({length:16},(_,i)=>player(`p${i+1}`,`Player ${String(i+1).padStart(2,"0")}`, i % 2 ? "Professional" : "Beginner"));
  setAppState(context, baseFixture({ players, sessions:[baseSession({
    date:isoDateFromToday(7),stage:"Draft",expectedPlayers:15,capacityMode:"auto",
    courtBookings:[{startTime:"19:00",endTime:"21:00",courts:2,courtNumbers:[2,4]},{startTime:"20:00",endTime:"21:00",courts:1,courtNumbers:[6]}],
    responses:players.slice(0,10).map((p,i)=>({id:`r${i}`,playerId:p.id,voteOrder:i+1,attendanceChoice:"in"}))
  })] }));
  const before = jsonValue(context, "state");
  const sections = run(context, "templateData(state.sessions[0]).player_list_sections");
  const numbered = sections.split("\n").filter(line=>/^\d+\./.test(line));
  assert.equal(numbered.length,15);
  assert.equal(numbered.filter(line=>/^\d+\.$/.test(line)).length,5);
  assert.deepEqual(numbered.filter(line=>/Player/.test(line)).map(line=>line.replace(/^\d+\. /,"")),players.slice(0,10).map(p=>p.name));
  assert.match(sections,/Court 6\n1\.\n2\.\n3\.$/);
  assert.equal(run(context, "templateData(state.sessions[0]).list_title"),"Draft List");
  assert.deepEqual(jsonValue(context,"state"),before);
  run(context,'state.sessions[0].responses=[]');
  assert.equal(run(context,"templateData(state.sessions[0]).player_list_sections").split("\n").filter(line=>/^\d+\.$/.test(line)).length,15);
  run(context,'state.sessions[0].expectedPlayers=0');
  assert.equal(run(context,"templateData(state.sessions[0]).player_list_sections").split("\n").filter(line=>/^\d+\./.test(line)).length,0);
});

test("attendance changes preserve waiting-list responses and published joining order", () => {
  const context = createAppContext();
  const players = Array.from({length:17},(_,i)=>player(`p${i+1}`,`Player ${String(i+1).padStart(2,"0")}`));
  setAppState(context,baseFixture({players,sessions:[baseSession({expectedPlayers:15,bookedCourts:3,plannedCourts:3,
    responses:players.map((p,i)=>({id:`r${i}`,playerId:p.id,voteOrder:i+1,attendanceChoice:"in"}))
  })]}));
  const responses = jsonValue(context,"state.sessions[0].responses");
  const copy = run(context,"buildFinalListMessage(state.sessions[0])");
  assert.equal(run(context,'removeAttendedPlayer(state.sessions[0],"p1")'),true);
  assert.deepEqual(jsonValue(context,"allocateSession(state.sessions[0]).waiting.map(p=>p.playerId)"),["p16","p17"]);
  assert.deepEqual(jsonValue(context,"state.sessions[0].responses"),responses);
  assert.equal(run(context,"buildFinalListMessage(state.sessions[0])"),copy);
  assert.equal(run(context,'effectiveAttendedPlayerIds(state.sessions[0]).includes("p16")'),false);
  assert.equal(run(context,'Object.hasOwn(state.sessions[0].payments,"p16")'),false);
});

test("published vacancies honor a manual capacity beyond peak court slots", () => {
  const context = createAppContext();
  const players = Array.from({length:12},(_,i)=>player(`p${i}`,`Player ${i}`));
  setAppState(context,baseFixture({players,sessions:[baseSession({date:isoDateFromToday(7),stage:"Draft",bookedCourts:2,plannedCourts:2,expectedPlayers:14,capacityMode:"manual",
    responses:players.map((p,i)=>({id:`r${i}`,playerId:p.id,voteOrder:i+1,attendanceChoice:"in"}))
  })]}));
  assert.equal(run(context,"templateData(state.sessions[0]).list_title"),"Draft List");
  const lines=run(context,"templateData(state.sessions[0]).player_list_sections").split("\n").filter(line=>/^\d+\./.test(line));
  assert.equal(lines.length,14);
  assert.deepEqual(lines.slice(-2),["1.","2."]);
});

test("in-progress and completed occurrences cannot be moved or removed by Full series", () => {
  const context = recurrenceEditContext();
  run(context, 'state.sessions[1].date = "2026-10-01"; state.sessions[1].startTime = "11:00"; state.sessions[2].stage = "Completed"; __data.date = "2026-10-16"; __data.courtBookings[0].courtNumbers = [9]; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), true);
  assert.deepEqual(jsonValue(context, "__plan.updated.map(item=>item.id)"), ["weekly-3"]);
  assert.equal(run(context, "__plan.removed.length"), 0);
});

test("Full series scope switches dates without discarding single-occurrence date edits", () => {
  const context = recurrenceEditContext();
  const result = jsonValue(context, `(() => {
    const scope = {value:"series"};
    const label = {textContent:"Date"};
    const date = {value:"2026-10-10",closest:()=>({querySelector:()=>label})};
    const controls = {disabled:true};
    const submit = {textContent:"Save Session"};
    const end = {value:"2026-10-16"};
    const form = {dataset:{editId:"weekly-2"},elements:{date},querySelector(selector) {
      if (selector === '[name="editScope"]:checked') return scope;
      if (selector === '[name="recurrence"]:checked') return {value:"weekly"};
      if (selector === '[data-session-repeat-controls]') return controls;
      if (selector === '[data-session-recurrence-end]') return end;
      if (selector === '[data-session-submit-label]') return submit;
      return null;
    }};
    updateSessionEditScope(form);
    const series = {date:date.value,label:label.textContent,locked:controls.disabled,submit:submit.textContent};
    scope.value = "single";
    updateSessionEditScope(form);
    return {series,single:{date:date.value,label:label.textContent,locked:controls.disabled,submit:submit.textContent}};
  })()`);
  assert.deepEqual(result, {
    series:{date:"2026-10-02",label:"First Upcoming Session",locked:false,submit:"Save Full Series"},
    single:{date:"2026-10-10",label:"Date",locked:true,submit:"Save Session"}
  });
});

test("series edits reject moving occurrences into the past and conversion of completed one-time sessions", () => {
  const context = recurrenceEditContext();
  run(context, '__data.date = "2026-09-25"; __plan = buildSessionEditPlan(state.sessions[1], __data, __options)');
  assert.equal(run(context, "__plan.valid"), false);
  assert.match(run(context, "__plan.message"), /future/);
  run(context, 'delete state.sessions[0].recurrence; __data = {...state.sessions[0]}; __plan = buildSessionEditPlan(state.sessions[0], __data, {frequency:"weekly",endDate:"2026-10-30"})');
  assert.equal(run(context, "__plan.valid"), false);
  assert.match(run(context, "__plan.message"), /Past sessions/);
});

test("message court placeholder uses venue suffix after at-sign with area", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      courts: [court("court-1", "Bat & Ball Sports @ ENS", "Al Manaseer")],
      sessions: [baseSession({ courtId: "court-1" })]
    })
  );

  assert.equal(run(context, "templateData(state.sessions[0]).court_name"), "ENS, Al Manaseer");
  assert.match(run(context, "buildPollMessage(state.sessions[0])"), /ENS, Al Manaseer/);
});

test("message court placeholder keeps full venue name when there is no at-sign", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      courts: [court("court-1", "Booking", "Area not set")],
      sessions: [baseSession({ courtId: "court-1" })]
    })
  );

  assert.equal(run(context, "templateData(state.sessions[0]).court_name"), "Booking, Area not set");
});

test("voter list uses stacked up and down arrow controls", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Kabilesh", "Intermediate"), player("p2", "Aishu", "Beginner")],
      sessions: [
        baseSession({
          id: "session-a",
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 1,
              racketNeeded: false,
              rawOptions: ["I'm in +1"]
            },
            {
              id: "response-2",
              playerId: "p2",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const html = run(context, 'renderSessionPlayersModal("session-a")');
  assert.match(html, /data-vote-reorder-list/);
  assert.match(html, /data-vote-response-group/);
  assert.match(html, /quick-vote-reorder/);
  assert.match(html, /data-action="move-response-up"/);
  assert.match(html, /data-action="move-response-down"/);
  assert.match(html, /data-action="move-response-up"[^>]*data-response="response-1"[^>]*disabled/);
  assert.match(html, /data-action="move-response-down"[^>]*data-response="response-2"[^>]*disabled/);
  assert.doesNotMatch(html, /data-vote-drag-handle/);
});

test("modal picker rows keep stable box sizes on iphone widths", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const sessionPlayersModal = css.match(/\.session-players-modal\s*\{[^}]+\}/)?.[0] || "";
  const quickVoteButton = css.match(/\.quick-vote-item \.btn\.icon-only\s*\{[^}]+\}/)?.[0] || "";
  const quickVoteReorder = css.match(/\.quick-vote-reorder\s*\{[^}]+\}/)?.[0] || "";
  const quickVoteReorderButton = css.match(/\.quick-vote-reorder \.btn\.icon-only\s*\{[^}]+\}/)?.[0] || "";

  assert.match(sessionPlayersModal, /var\(--visual-viewport-height/);
  assert.match(quickVoteButton, /width:\s*44px/);
  assert.match(quickVoteButton, /height:\s*44px/);
  assert.match(quickVoteButton, /padding:\s*0/);
  assert.match(quickVoteReorder, /grid-template-rows:\s*repeat\(2,\s*21px\)/);
  assert.match(quickVoteReorder, /gap:\s*2px/);
  assert.match(quickVoteReorderButton, /height:\s*21px/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.modal-card \.btn\.icon-only,[\s\S]*?\.modal-card \.icon-button\s*\{[^}]*padding:\s*0 !important/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.modal-card \.quick-vote-item \.btn\.icon-only\s*\{[^}]*height:\s*44px !important[^}]*min-height:\s*44px !important/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.modal-card \.quick-vote-reorder \.btn\.icon-only\s*\{[^}]*height:\s*21px !important[^}]*min-height:\s*21px !important/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.modal-card \.quick-vote-name-field \.input,[\s\S]*?\.modal-card \.payment-group-guest-item \.input\s*\{[^}]*height:\s*44px !important/);
});

test("compact mobile modals size to content instead of full screen", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const mobileSharedModalBlock = css.match(/@media \(max-width:\s*640px\)[\s\S]*?\.modal-card,\s*\.session-players-modal\s*\{([\s\S]*?)\n\s*\}/);
  assert.ok(mobileSharedModalBlock);
  assert.doesNotMatch(mobileSharedModalBlock[1], /(^|\n)\s*height\s*:/);
  assert.match(css, /@media \(max-width:\s*640px\)[\s\S]*?\.session-players-modal\s*\{[^}]*height:\s*calc\(var\(--visual-viewport-height/);
  assert.match(css, /@media \(max-width:\s*640px\)[\s\S]*?\.confirm-modal,\s*\.stage-picker-modal\s*\{[^}]*align-self:\s*center/);
  const iphoneSharedModalBlock = css.match(/@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.modal-card,\s*\.session-players-modal\s*\{([\s\S]*?)\n\s*\}/);
  assert.ok(iphoneSharedModalBlock);
  assert.doesNotMatch(iphoneSharedModalBlock[1], /(^|\n)\s*height\s*:/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.session-players-modal\s*\{[^}]*height:\s*calc\(var\(--visual-viewport-height[^}]*!important/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.confirm-modal,\s*\.stage-picker-modal\s*\{[^}]*align-self:\s*center !important/);
});

test("move arrow reorder renumbers session responses", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "One"), player("p2", "Two"), player("p3", "Three")],
      sessions: [
        baseSession({
          responses: [
            { id: "response-1", playerId: "p1", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-2", playerId: "p2", voteOrder: 2, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-3", playerId: "p3", voteOrder: 3, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'moveSessionResponse(state.sessions[0], "response-1", -1)'), false);
  assert.equal(run(context, 'moveSessionResponse(state.sessions[0], "response-1", 1)'), true);
  assert.deepEqual(jsonValue(context, "state.sessions[0].responses.map((response) => response.id)"), [
    "response-2",
    "response-1",
    "response-3"
  ]);
  assert.deepEqual(jsonValue(context, "state.sessions[0].responses.map((response) => response.voteOrder)"), [1, 2, 3]);
});

test("auto attendance keeps following confirmed voters after the modal was opened once", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Cancelled"), player("p2", "Still In"), player("p3", "Waitlist In")],
      sessions: [
        baseSession({
          id: "session-a",
          expectedPlayers: 2,
          responses: [
            { id: "response-1", playerId: "p1", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-2", playerId: "p2", voteOrder: 2, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-3", playerId: "p3", voteOrder: 3, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }
          ]
        })
      ]
    })
  );

  run(context, "ensureSessionAttendance(state.sessions[0])");
  assert.deepEqual(jsonValue(context, "state.sessions[0].attendedPlayerIds"), ["p1", "p2"]);

  run(context, `state.sessions[0].responses.find((response) => response.id === "response-1").attendanceChoice = "not_playing"`);
  run(context, "syncSessionPayments(state.sessions[0])");

  assert.deepEqual(jsonValue(context, "effectiveAttendedPlayerIds(state.sessions[0])"), ["p2", "p3"]);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), ["Still In", "Waitlist In"]);
  assert.deepEqual(jsonValue(context, "Object.keys(state.sessions[0].payments).sort()"), ["p2", "p3"]);
});

test("attendance-only players stay while voter-derived attendance resyncs", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [
        player("p1", "Cancelled"),
        player("p2", "Still In"),
        player("p3", "Waitlist In"),
        player("p4", "Walk In")
      ],
      sessions: [
        baseSession({
          id: "session-a",
          expectedPlayers: 2,
          attendedPlayerIds: ["p1", "p2", "p4"],
          responses: [
            { id: "response-1", playerId: "p1", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-2", playerId: "p2", voteOrder: 2, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-3", playerId: "p3", voteOrder: 3, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }
          ]
        })
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "effectiveAttendedPlayerIds(state.sessions[0])"), ["p1", "p2", "p4"]);

  run(context, `state.sessions[0].responses.find((response) => response.id === "response-1").attendanceChoice = "not_playing"`);
  run(context, "syncSessionPayments(state.sessions[0])");

  assert.deepEqual(jsonValue(context, "effectiveAttendedPlayerIds(state.sessions[0])"), ["p2", "p3", "p4"]);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), ["Still In", "Waitlist In", "Walk In"]);
  assert.deepEqual(jsonValue(context, "Object.keys(state.sessions[0].payments).sort()"), ["p2", "p3", "p4"]);
});

test("adding an attendance-only player does not lock voter attendance or add a vote", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [
        player("p1", "Cancelled"),
        player("p2", "Still In"),
        player("p3", "Waitlist In"),
        player("p4", "Walk In")
      ],
      sessions: [
        baseSession({
          id: "session-a",
          expectedPlayers: 2,
          responses: [
            { id: "response-1", playerId: "p1", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-2", playerId: "p2", voteOrder: 2, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-3", playerId: "p3", voteOrder: 3, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'addManualAttendedPlayer(state.sessions[0], "p4")'), true);
  assert.equal(run(context, "state.sessions[0].attendanceManual"), false);
  assert.deepEqual(jsonValue(context, "state.sessions[0].manualAttendedPlayerIds"), ["p4"]);
  assert.deepEqual(jsonValue(context, "state.sessions[0].responses.map((response) => response.playerId)"), ["p1", "p2", "p3"]);

  run(context, `state.sessions[0].responses.find((response) => response.id === "response-1").attendanceChoice = "not_playing"`);
  run(context, "syncSessionPayments(state.sessions[0])");

  assert.deepEqual(jsonValue(context, "effectiveAttendedPlayerIds(state.sessions[0])"), ["p2", "p3", "p4"]);
});

test("extra confirmed players can be added after attendance is manually controlled", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Confirmed Voter"), player("p2", "Removed Voter"), player("p3", "Extra Player")],
      sessions: [
        baseSession({
          id: "session-a",
          expectedPlayers: 2,
          attendanceManual: true,
          attendedPlayerIds: ["p1"],
          responses: [
            { id: "response-1", playerId: "p1", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] },
            { id: "response-2", playerId: "p2", voteOrder: 2, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'addManualAttendedPlayer(state.sessions[0], "p3")'), true);

  assert.deepEqual(jsonValue(context, "state.sessions[0].manualAttendedPlayerIds"), ["p3"]);
  assert.deepEqual(jsonValue(context, "state.sessions[0].attendedPlayerIds"), ["p1", "p3"]);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), ["Confirmed Voter", "Extra Player"]);
  assert.deepEqual(jsonValue(context, "Object.keys(state.sessions[0].payments).sort()"), ["p1", "p3"]);
});

test("poll players can have more than two admin-added guests and payments scale", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Kabilesh", "Intermediate")],
      sessions: [
        baseSession({
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in_plus_2",
              guestCount: 2,
              racketNeeded: false,
              rawOptions: ["I'm in +2"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'addResponseGuest(state.sessions[0], "response-1")'), true);
  assert.equal(run(context, 'addResponseGuest(state.sessions[0], "response-1")'), true);

  assert.equal(run(context, "state.sessions[0].responses[0].guestCount"), 4);
  assert.equal(run(context, "state.sessions[0].responses[0].attendanceChoice"), "in_plus_2");
  assert.equal(run(context, "state.sessions[0].payments.p1.guestCount"), 4);
  assert.equal(run(context, "state.sessions[0].payments.p1.amount"), 100);
});

test("manual confirmed players can add guests without entering the voter list", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("walkin", "Walk In", "Beginner")],
      sessions: [
        baseSession({
          attendanceManual: true,
          attendedPlayerIds: ["walkin"],
          responses: []
        })
      ]
    })
  );

  assert.equal(run(context, 'addManualAttendanceGuest(state.sessions[0], "walkin")'), true);
  assert.equal(run(context, 'addManualAttendanceGuest(state.sessions[0], "walkin")'), true);

  assert.equal(run(context, "state.sessions[0].responses.length"), 0);
  assert.equal(run(context, "state.sessions[0].manualGuestCounts.walkin"), 2);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), [
    "Walk In",
    "Walk In Guest 1",
    "Walk In Guest 2"
  ]);
  assert.equal(run(context, "state.sessions[0].payments.walkin.guestCount"), 2);
  assert.equal(run(context, "state.sessions[0].payments.walkin.amount"), 60);
});

test("attendance-only guests for poll voters do not update voter guest count", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Kabilesh", "Intermediate")],
      sessions: [
        baseSession({
          id: "session-a",
          attendanceManual: true,
          attendedPlayerIds: ["p1"],
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'addManualAttendanceGuest(state.sessions[0], "p1")'), true);

  assert.equal(run(context, "state.sessions[0].responses[0].guestCount"), 0);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), [
    "Kabilesh",
    "Kabilesh Guest 1"
  ]);
  assert.equal(run(context, "state.sessions[0].payments.p1.guestCount"), 1);
  assert.equal(run(context, "state.sessions[0].payments.p1.amount"), 40);
});

test("confirmed poll guests show newly added attendance guests immediately", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("saravanan", "Saravanan", "Intermediate")],
      sessions: [
        baseSession({
          id: "session-saravanan-guests",
          expectedPlayers: 2,
          attendanceManual: true,
          attendedPlayerIds: ["saravanan"],
          responses: [
            {
              id: "response-saravanan",
              playerId: "saravanan",
              voteOrder: 1,
              attendanceChoice: "in_plus_1",
              guestCount: 1,
              racketNeeded: false,
              rawOptions: ["I'm in +1"]
            }
          ]
        })
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), [
    "Saravanan",
    "Saravanan Guest 1"
  ]);

  assert.equal(run(context, 'addManualAttendanceGuest(state.sessions[0], "saravanan")'), true);
  assert.equal(run(context, 'addManualAttendanceGuest(state.sessions[0], "saravanan")'), true);

  assert.equal(run(context, "state.sessions[0].responses[0].guestCount"), 1);
  assert.equal(run(context, "state.sessions[0].manualGuestCounts.saravanan"), 2);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), [
    "Saravanan",
    "Saravanan Guest 1",
    "Saravanan Guest 2",
    "Saravanan Guest 3"
  ]);
  assert.equal(run(context, "state.sessions[0].payments.saravanan.guestCount"), 3);
  assert.equal(run(context, "state.sessions[0].payments.saravanan.amount"), 80);

  const html = run(context, 'renderSessionAttendanceModal("session-saravanan-guests")');
  assert.match(html, />1\. Saravanan</);
  assert.match(html, /value="Saravanan Guest 1"/);
  assert.match(html, /value="Saravanan Guest 2"/);
  assert.match(html, /value="Saravanan Guest 3"/);
});

test("manual attendance does not pull waiting-list guests into payments", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Main", "Intermediate"), player("p2", "Walk In", "Beginner")],
      sessions: [
        baseSession({
          id: "session-a",
          expectedPlayers: 1,
          attendanceManual: true,
          attendedPlayerIds: ["p1", "p2"],
          responses: [
            {
              id: "response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in_plus_1",
              guestCount: 1,
              racketNeeded: false,
              rawOptions: ["I'm in +1"]
            }
          ]
        })
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "allocateSession(state.sessions[0]).waiting.map((entry) => entry.name)"), ["Main Guest 1"]);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).map((entry) => entry.name)"), ["Main", "Walk In"]);
  assert.equal(run(context, "state.sessions[0].payments.p1.guestCount"), 0);
  assert.equal(run(context, "state.sessions[0].payments.p1.amount"), 20);
  assert.equal(run(context, "state.sessions[0].payments.p2.amount"), 20);
});

test("attendance guests are numbered in the displayed attendance sequence", () => {
  const context = createAppContext();
  const players = Array.from({ length: 12 }, (_, index) => player(`p${index + 1}`, index === 11 ? "Savan" : `Player ${index + 1}`));
  const responses = players.map((item, index) => ({
    id: `response-${index + 1}`,
    playerId: item.id,
    voteOrder: index + 1,
    attendanceChoice: "in",
    guestCount: 0,
    racketNeeded: false,
    rawOptions: ["I'm in"]
  }));
  setAppState(
    context,
    baseFixture({
      players,
      sessions: [
        baseSession({
          id: "session-a",
          bookedCourts: 2,
          expectedPlayers: 12,
          attendanceManual: true,
          attendedPlayerIds: players.map((item) => item.id),
          responses
        })
      ]
    })
  );

  assert.equal(run(context, 'addManualAttendanceGuest(state.sessions[0], "p12")'), true);
  assert.equal(run(context, "state.sessions[0].responses[11].guestCount"), 0);
  assert.deepEqual(jsonValue(context, "effectiveAttendedEntries(state.sessions[0]).slice(-2).map((entry) => entry.name)"), [
    "Savan",
    "Savan Guest 1"
  ]);

  const html = run(context, 'renderSessionAttendanceModal("session-a")');
  assert.match(html, />12\. Savan</);
  assert.match(html, /quick-vote-guest-number">13\.<\/span>/);
});

test("poll guest rows use the next participant number instead of decimal numbering", () => {
  const context = createAppContext();
  const players = Array.from({ length: 14 }, (_, index) => player(`p${index + 1}`, `Player ${index + 1}`));
  const responses = players.map((item, index) => {
    const isThirteenthPlayer = index === 12;
    return {
      id: `response-${index + 1}`,
      playerId: item.id,
      voteOrder: index + 1,
      attendanceChoice: isThirteenthPlayer ? "in_plus_1" : "in",
      guestCount: isThirteenthPlayer ? 1 : 0,
      racketNeeded: false,
      rawOptions: [isThirteenthPlayer ? "I'm in +1" : "I'm in"]
    };
  });
  setAppState(
    context,
    baseFixture({
      players,
      sessions: [
        baseSession({
          id: "session-a",
          bookedCourts: 4,
          expectedPlayers: 16,
          responses
        })
      ]
    })
  );

  const html = run(context, "renderPollTab(state.sessions[0])");
  assert.match(html, /<span>13\.<\/span> Player 13/);
  assert.match(html, /poll-vote-card-guest[\s\S]*<span>14\.<\/span>[\s\S]*Player 13 Guest 1/);
  assert.match(html, /<span>15\.<\/span> Player 14/);
  assert.doesNotMatch(html, /13\.1\./);
});

test("organizer free seat still charges organizer guests", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "org" },
      players: [player("org", "Organizer", "Intermediate")],
      sessions: [
        baseSession({
          responses: [
            {
              id: "response-org",
              playerId: "org",
              voteOrder: 1,
              attendanceChoice: "in_plus_1",
              guestCount: 1,
              racketNeeded: false,
              rawOptions: ["I'm in +1"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, "state.sessions[0].payments.org.units"), 2);
  assert.equal(run(context, "state.sessions[0].payments.org.chargeableUnits"), 1);
  assert.equal(run(context, "state.sessions[0].payments.org.amount"), 20);
  assert.equal(run(context, "dashboardFinanceSnapshot(state.sessions).totalDue"), 20);
  assert.equal(run(context, "dashboardFinanceSnapshot(state.sessions).chargedPlayerTotal"), 20);
  assert.equal(run(context, "dashboardFinanceSnapshot(state.sessions).organizerChargeTotal"), -100);
});

test("session role snapshots preserve exemptions and covered totals when Settings roles change", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "org", coOrganizerPlayerId: "co" },
      players: [
        player("org", "Organizer", "Intermediate"),
        player("co", "Co-organizer", "Intermediate"),
        player("next", "Next Organizer", "Intermediate")
      ],
      sessions: [
        baseSession({
          id: "covered-session",
          perPersonAmount: 25,
          responses: [
            {
              id: "response-org",
              playerId: "org",
              voteOrder: 1,
              attendanceChoice: "in_plus_1",
              guestCount: 1,
              racketNeeded: false,
              rawOptions: ["I'm in +1"]
            },
            {
              id: "response-co",
              playerId: "co",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, "state.sessions[0].organizerPlayerId"), "org");
  assert.equal(run(context, "state.sessions[0].coOrganizerPlayerId"), "co");
  assert.equal(run(context, "state.sessions[0].payments.org.amount"), 25);
  assert.equal(run(context, "Boolean(state.sessions[0].payments.co)"), false);
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("org")'), 25);
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("co")'), 25);

  run(
    context,
    `
      state.settings.organizerPlayerId = "next";
      state.settings.coOrganizerPlayerId = "";
      syncSessionPayments(state.sessions[0]);
    `
  );

  assert.equal(run(context, "state.sessions[0].payments.org.amount"), 25);
  assert.equal(run(context, "Boolean(state.sessions[0].payments.co)"), false);
  assert.equal(run(context, "Boolean(state.sessions[0].payments.next)"), false);
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("org")'), 25);
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("co")'), 25);
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("next")'), 0);

  run(context, 'state = migrateState(JSON.parse(JSON.stringify(state)), { useSeedCollections: false })');
  assert.equal(run(context, "state.sessions[0].organizerPlayerId"), "org");
  assert.equal(run(context, "state.sessions[0].coOrganizerPlayerId"), "co");
  assert.equal(run(context, "state.sessions[0].payments.org.amount"), 25);
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("org")'), 25);
});

test("role Covered chip counts only attended collectible session seats", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      settings: { organizerPlayerId: "org" },
      players: [player("org", "Organizer"), player("other", "Other Player")],
      sessions: [
        baseSession({
          id: "past-attended",
          perPersonAmount: 20,
          responses: [{ id: "past-org", playerId: "org", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }]
        }),
        baseSession({
          id: "past-not-attended",
          perPersonAmount: 30,
          responses: [{ id: "past-other", playerId: "other", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }]
        }),
        baseSession({
          id: "future-attended",
          date: isoDateFromToday(7),
          perPersonAmount: 40,
          responses: [{ id: "future-org", playerId: "org", voteOrder: 1, attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"] }]
        })
      ],
      activities: [{
        id: "activity-covered-exclusion",
        name: "Dinner",
        date: isoDateFromToday(-1),
        totalPaid: 50,
        paidById: "other",
        settlementOwnerId: "other",
        playerIds: ["org", "other"],
        shares: {
          org: { playerId: "org", amount: 25, paidAmount: 25, status: "Paid" },
          other: { playerId: "other", amount: 25, paidAmount: 0, status: "Paid" }
        }
      }]
    })
  );

  assert.equal(run(context, 'playerSessionRoleCoveredAmount("org")'), 20);
  assert.equal(run(context, 'playerCoveredAmount("org")'), 25);
  const organizerHtml = run(context, 'renderPlayerBalanceRow(getPlayer("org"))');
  assert.match(organizerHtml, /Settled 25 AED/);
  assert.match(organizerHtml, /badge violet[^>]*>Covered 20 AED/);

  const otherHtml = run(context, 'renderPlayerBalanceRow(getPlayer("other"))');
  assert.doesNotMatch(otherHtml, />Covered /);
});

test("upcoming sessions are excluded from balances and pending payment stats", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      courts: [court("court-1", "Past Court"), court("court-2", "Future Court")],
      players: [player("p1", "Future Proof")],
      sessions: [
        baseSession({
          id: "past-session",
          courtId: "court-1",
          date: isoDateFromToday(-1),
          perPersonAmount: 20,
          responses: [
            {
              id: "past-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        }),
        baseSession({
          id: "future-session",
          courtId: "court-2",
          date: isoDateFromToday(7),
          totalPaid: 140,
          perPersonAmount: 100,
          responses: [
            {
              id: "future-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'playerBalance("p1")'), 20);
  assert.equal(run(context, 'sessionStats(getSession("past-session")).pendingCount'), 1);
  assert.equal(run(context, 'sessionStats(getSession("future-session")).pendingCount'), 0);

  const snapshot = jsonValue(context, "buildDashboardData().financeSnapshot");
  assert.equal(snapshot.billableCourtFee, 120);
  assert.equal(snapshot.allCourtFee, 260);
  assert.equal(snapshot.upcomingCourtFee, 140);
  assert.deepEqual(snapshot.courtRows.map((row) => row.session.id), ["future-session", "past-session"]);

  const html = run(context, "renderDashboardFinancePanel(buildDashboardData())");
  assert.match(html, /Future Court[\s\S]*Pre-Booking[\s\S]*140 AED/);
  assert.match(html, /Past Court[\s\S]*Past[\s\S]*120 AED/);
  assert.doesNotMatch(html, /Player Collections/);
});

test("today sessions become collectible after the game end time", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-07-03T13:00:00");
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Time Keeper")],
      sessions: [
        baseSession({
          id: "ended-today",
          date: "2026-07-03",
          startTime: "10:00",
          endTime: "12:00",
          perPersonAmount: 20,
          responses: [
            {
              id: "ended-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        }),
        baseSession({
          id: "later-today",
          date: "2026-07-03",
          startTime: "14:00",
          endTime: "15:00",
          perPersonAmount: 100,
          responses: [
            {
              id: "later-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'sessionIsCollectible(getSession("ended-today"))'), true);
  assert.equal(run(context, 'sessionIsCollectible(getSession("later-today"))'), false);
  assert.equal(run(context, 'playerBalance("p1")'), 20);
  assert.equal(run(context, 'sessionStats(getSession("ended-today")).pendingCount'), 1);
  assert.equal(run(context, 'sessionStats(getSession("later-today")).pendingCount'), 0);
});

test("advance credit marks covered session payments as paid", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Advance Player")],
      advances: { p1: 20 },
      sessions: [
        baseSession({
          id: "covered-session",
          perPersonAmount: 20,
          responses: [
            {
              id: "covered-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'paymentEffectiveStatus(getSession("covered-session"), getSession("covered-session").payments.p1)'), "Paid");
  assert.equal(run(context, 'paymentOutstandingAfterCoverage(getSession("covered-session").payments.p1, getSession("covered-session"))'), 0);
  assert.equal(run(context, 'sessionStats(getSession("covered-session")).paidCount'), 1);
  assert.equal(run(context, 'sessionStats(getSession("covered-session")).pendingCount'), 0);
  assert.equal(run(context, 'playerBalance("p1")'), 0);
});

test("partial advance leaves the remaining session amount pending", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Partial Advance")],
      advances: { p1: 5 },
      sessions: [
        baseSession({
          id: "partial-session",
          perPersonAmount: 20,
          responses: [
            {
              id: "partial-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'paymentEffectiveStatus(getSession("partial-session"), getSession("partial-session").payments.p1)'), "Partial");
  assert.equal(run(context, 'paymentOutstandingAfterCoverage(getSession("partial-session").payments.p1, getSession("partial-session"))'), 15);
  assert.equal(run(context, 'sessionStats(getSession("partial-session")).pendingAmount'), 15);
  assert.equal(run(context, 'playerBalance("p1")'), 15);
});

test("dashboard separates Advance and Credit coverage from cash collections", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("advance", "Dashboard Advance"), player("credit", "Dashboard Credit")],
      advances: { credit: 20 },
      paymentTransactions: [
        {
          id: "dashboard-advance",
          createdAt: `${isoDateFromToday(-1)}T10:00:00.000Z`,
          type: "advance-payment",
          separateAdvance: true,
          date: isoDateFromToday(-1),
          paidById: "advance",
          playerIds: ["advance"],
          amountPaid: 20,
          appliedAmount: 0,
          advanceAmount: 20,
          allocations: [{ type: "advance", playerId: "advance", amount: 20 }]
        }
      ],
      sessions: [
        baseSession({
          id: "dashboard-session",
          perPersonAmount: 20,
          responses: [
            {
              id: "dashboard-advance-response",
              playerId: "advance",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "dashboard-credit-response",
              playerId: "credit",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "dashboardPaymentTotals(state.sessions)"), {
    due: 40,
    cashApplied: 0,
    advanceApplied: 20,
    creditApplied: 20,
    covered: 40,
    outstanding: 0
  });
  assert.equal(run(context, 'dashboardFinanceSnapshot(state.sessions).totalCollected'), 0);
  assert.equal(run(context, 'dashboardFinanceSnapshot(state.sessions).totalDue'), 0);
  assert.equal(run(context, 'buildDashboardData().advanceTotal'), 0);
  assert.equal(run(context, 'buildDashboardData().creditTotal'), 0);
  const chartHtml = run(context, "renderDashboardCollectionChart(buildDashboardData())");
  assert.match(chartHtml, /Cash Collected[\s\S]*0 AED/);
  assert.match(chartHtml, /Advance Applied[\s\S]*20 AED/);
  assert.match(chartHtml, /Credit Applied[\s\S]*20 AED/);
  assert.equal(run(context, 'normalizeStage(getSession("dashboard-session").stage)'), "Completed");
});

test("dashboard court fee collected card excludes shuttle fees", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Shuttle Split"), player("p2", "Shuttle Pending")],
      sessions: [
        baseSession({
          id: "shuttle-split-session",
          totalPaid: 60,
          perPersonAmount: 25,
          shuttleCost: 5,
          responses: [
            {
              id: "shuttle-split-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "shuttle-split-response-pending",
              playerId: "p2",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );
  run(
    context,
    `
      const session = getSession("shuttle-split-session");
      session.payments.p1.paidAmount = 25;
      session.payments.p1.status = "Paid";
    `
  );

  const snapshot = jsonValue(context, "dashboardFinanceSnapshot(state.sessions)");
  assert.equal(snapshot.totalCollected, 20);
  assert.equal(snapshot.shuttleCollected, 5);
  assert.equal(snapshot.totalDue, 20);
  assert.equal(snapshot.shuttleDue, 5);
  assert.equal(snapshot.chargedPlayerTotal, 50);
  assert.equal(snapshot.organizerChargeTotal, -10);

  const html = run(context, "renderDashboardFinancePanel(buildDashboardData())");
  assert.doesNotMatch(html, /aria-label="Open payments"/);
  assert.doesNotMatch(html, /Total Player Collected/);
  assert.doesNotMatch(html, /Player Due/);
  assert.doesNotMatch(html, /Organizer Share/);
  assert.doesNotMatch(html, /Water Collected/);
  assert.doesNotMatch(html, /Water Spent/);
  assert.doesNotMatch(html, /Activity Dues/);
  assert.doesNotMatch(html, /Organizer Charges/);
  assert.match(html, /Court Cash Collected[\s\S]*20 AED[\s\S]*20 AED pending/);
  assert.match(html, /Shuttle Cash Collected[\s\S]*5 AED[\s\S]*5 AED pending/);
  assert.match(html, /Activity Cash Collected[\s\S]*0 AED[\s\S]*Clear/);
  assert.match(html, /Organizer Net[\s\S]*\(10 AED\)[\s\S]*Charged - Spent/);
  assert.ok(html.indexOf("Court Spent") < html.indexOf("Court Cash Collected"));
  assert.ok(html.indexOf("Court Cash Collected") < html.indexOf("Shuttle Spent"));
  assert.ok(html.indexOf("Shuttle Spent") < html.indexOf("Shuttle Cash Collected"));
  assert.ok(html.indexOf("Shuttle Cash Collected") < html.indexOf("Activity Spent"));
  assert.ok(html.indexOf("Activity Spent") < html.indexOf("Activity Cash Collected"));
  assert.ok(html.indexOf("Activity Cash Collected") < html.indexOf(">Advance<"));
  assert.ok(html.indexOf(">Advance<") < html.indexOf(">Credit<"));
  assert.ok(html.indexOf(">Credit<") < html.indexOf("Organizer Net"));
});

test("dashboard charged court and shuttle split never exceeds player charges", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "One"), player("p2", "Two")],
      sessions: [
        baseSession({
          id: "court-only-extension",
          totalPaid: 10,
          perPersonAmount: 4,
          shuttleCost: 5,
          responses: [
            {
              id: "extension-response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "extension-response-2",
              playerId: "p2",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const charged = jsonValue(context, 'dashboardSessionChargedTotals(getSession("court-only-extension"))');
  const snapshot = jsonValue(context, "dashboardFinanceSnapshot(state.sessions)");
  assert.deepEqual(charged, { court: 0, shuttle: 8, total: 8, units: 2 });
  assert.equal(snapshot.chargedCourtTotal + snapshot.shuttleCharged, snapshot.chargedPlayerTotal);
  assert.equal(snapshot.totalCollected + snapshot.totalDue + snapshot.shuttleCollected + snapshot.shuttleDue, snapshot.chargedPlayerTotal);
});

test("dashboard water cost is organizer-owned", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Water One"), player("p2", "Water Two")],
      sessions: [
        baseSession({
          id: "water-session",
          totalPaid: 10,
          perPersonAmount: 13,
          shuttleCost: 5,
          waterCost: 6,
          responses: [
            {
              id: "water-response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "water-response-2",
              playerId: "p2",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );
  run(
    context,
    `
      const session = getSession("water-session");
      session.payments.p1.paidAmount = 13;
      session.payments.p1.status = "Paid";
      session.payments.p2.paidAmount = 0;
      session.payments.p2.status = "Pending";
    `
  );

  const charged = jsonValue(context, 'dashboardSessionChargedTotals(getSession("water-session"))');
  const snapshot = jsonValue(context, "dashboardFinanceSnapshot(state.sessions)");
  assert.deepEqual(charged, { court: 16, shuttle: 10, total: 26, units: 2 });
  assert.equal(snapshot.billableWaterCost, 6);
  assert.equal(snapshot.totalCollected, 8);
  assert.equal(snapshot.totalDue, 8);
  assert.equal(snapshot.shuttleCollected, 5);
  assert.equal(snapshot.shuttleDue, 5);
  assert.equal(snapshot.organizerChargeTotal, 10);

  run(context, 'getSession("water-session").waterCost = 0');
  const withoutWater = jsonValue(context, "dashboardFinanceSnapshot(state.sessions)");
  assert.equal(withoutWater.billableWaterCost, 0);
  assert.equal(withoutWater.chargedPlayerTotal, snapshot.chargedPlayerTotal);
  assert.equal(withoutWater.organizerChargeTotal - snapshot.organizerChargeTotal, 6);
  run(context, 'getSession("water-session").waterCost = 6');

  const html = run(context, "renderDashboardFinancePanel(buildDashboardData())");
  assert.doesNotMatch(html, /Water Collected/);
  assert.doesNotMatch(html, /Water Spent/);
});

test("dashboard upcoming readiness card estimates pending before game ends", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "One"), player("p2", "Two")],
      sessions: [
        baseSession({
          id: "upcoming-dashboard-session",
          date: isoDateFromToday(1),
          startTime: "18:00",
          endTime: "20:00",
          bookedCourts: 1,
          expectedPlayers: 2,
          perPersonAmount: 25,
          responses: [
            {
              id: "upcoming-response-1",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "upcoming-response-2",
              playerId: "p2",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'sessionStats(getSession("upcoming-dashboard-session")).pendingAmount'), 0);
  assert.equal(run(context, 'dashboardReadinessPendingAmount(getSession("upcoming-dashboard-session"))'), 50);

  const html = run(context, 'renderDashboardReadinessRow(getSession("upcoming-dashboard-session"))');
  assert.match(html, /50 AED<\/strong> pending/);
});

test("dashboard session pipeline includes future sessions", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      sessions: [
        baseSession({
          id: "future-pipeline-session",
          date: isoDateFromToday(5),
          stage: "Player List Published",
          responses: []
        })
      ]
    })
  );

  const data = jsonValue(context, "buildDashboardData().stageBreakdown");
  const playerListPublished = data.find((item) => item.stage === "Player List Published");
  assert.equal(playerListPublished.count, 1);

  const html = run(context, "renderDashboard()");
  assert.match(html, /All sessions, including future sessions, based on the session cards\./);
  assert.match(html, /Player List Published[\s\S]*<strong>1<\/strong>/);
});

test("dashboard court spend by venue includes future sessions", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      courts: [court("court-1", "Court One")],
      sessions: [
        baseSession({
          id: "past-court-spend",
          date: isoDateFromToday(-2),
          courtId: "court-1",
          totalPaid: 100
        }),
        baseSession({
          id: "future-court-spend",
          date: isoDateFromToday(5),
          courtId: "court-1",
          stage: "Player List Published",
          totalPaid: 120
        })
      ]
    })
  );

  const courtSpend = jsonValue(context, "buildDashboardData().courtSpend");
  assert.equal(courtSpend[0].amount, 220);
  assert.equal(courtSpend[0].sessions, 2);

  const html = run(context, "renderDashboard()");
  assert.match(html, /Last 90D plus future session court fees from saved sessions\./);
  assert.match(html, /Court One[\s\S]*220 AED[\s\S]*2 sessions/);
});

test("main dashboard does not render removed summary metric cards", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession()] }));

  const html = run(context, "renderDashboard()");
  assert.doesNotMatch(html, /dashboard-summary-grid/);
  assert.doesNotMatch(html, /Outstanding to Collect/);
  assert.doesNotMatch(html, /Collection Rate/);
  assert.doesNotMatch(html, /Capacity Utilization/);
  assert.doesNotMatch(html, /Court Spend<\/p>/);
  assert.doesNotMatch(html, /Payment Priority/);
  assert.doesNotMatch(html, /Highest current dues after applying any advances/);
  assert.match(html, /Collection Status/);
  assert.match(html, /Player Signals/);
});

test("dashboard shows court and collection snapshot after collection status", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession()] }));

  const html = run(context, "renderDashboard()");
  assert.ok(html.indexOf("Collection Status") < html.indexOf("Court and Collection Snapshot"));
  assert.ok(html.indexOf("Court and Collection Snapshot") < html.indexOf("Attendance Trend"));
});

test("activity dues also respect advance credit in finance views", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { member: 20 },
      activities: [
        {
          id: "dinner",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 40,
          paidById: "payer",
          playerIds: ["payer", "member"],
          shares: {
            payer: { playerId: "payer", amount: 20, paidAmount: 20, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 20, paidAmount: 0, paidBySelf: false, status: "Pending" }
          }
        }
      ]
    })
  );

  assert.equal(run(context, 'activityOutstanding(state.activities[0])'), 20);
  assert.equal(run(context, 'activityOutstandingAfterCoverage(state.activities[0])'), 0);
  assert.deepEqual(jsonValue(context, "dashboardActivityTotals(state.activities)"), {
    spent: 40,
    due: 20,
    cashApplied: 0,
    advanceApplied: 0,
    creditApplied: 20,
    covered: 20,
    outstanding: 0
  });
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'playerRemainingCredit("member")'), 0);
});

test("dashboard activity summary excludes shuttle purchase logs", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer"), player("member", "Member")],
      activities: [
        {
          id: "shuttle-log",
          name: "Shuttle bought",
          date: isoDateFromToday(-1),
          totalPaid: 120,
          paidById: "payer",
          playerIds: ["payer", "member"],
          shares: {
            payer: { playerId: "payer", amount: 60, paidAmount: 60, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 60, paidAmount: 0, paidBySelf: false, status: "Pending" }
          }
        },
        {
          id: "dinner",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 40,
          paidById: "payer",
          playerIds: ["payer", "member"],
          shares: {
            payer: { playerId: "payer", amount: 20, paidAmount: 20, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 20, paidAmount: 5, paidBySelf: false, status: "Pending" }
          }
        }
      ]
    })
  );

  const activityTotals = jsonValue(context, "dashboardActivityTotals(state.activities)");
  assert.deepEqual(activityTotals, {
    spent: 40,
    due: 20,
    cashApplied: 5,
    advanceApplied: 0,
    creditApplied: 0,
    covered: 5,
    outstanding: 15
  });
  assert.equal(run(context, "dashboardShuttleActivitySpent(state.activities)"), 120);

  const html = run(context, "renderDashboardFinancePanel(buildDashboardData())");
  assert.match(html, /Shuttle Spent[\s\S]*120 AED/);
  assert.match(html, /Activity Spent[\s\S]*40 AED/);
  assert.match(html, /Activity Cash Collected[\s\S]*5 AED[\s\S]*15 AED pending/);
  assert.match(html, /Organizer Net[\s\S]*\(120 AED\)[\s\S]*Charged - Spent/);
  assert.doesNotMatch(html, /Player Due/);
  assert.doesNotMatch(html, /Organizer Share/);
  assert.doesNotMatch(html, /Water Collected/);
  assert.doesNotMatch(html, /Water Spent/);
  assert.doesNotMatch(html, /Activity Dues/);
  assert.ok(html.indexOf("Court Spent") < html.indexOf("Court Cash Collected"));
  assert.ok(html.indexOf("Court Cash Collected") < html.indexOf("Shuttle Spent"));
  assert.ok(html.indexOf("Shuttle Spent") < html.indexOf("Activity Spent"));
  assert.ok(html.indexOf("Activity Spent") < html.indexOf("Activity Cash Collected"));
  assert.ok(html.indexOf("Activity Cash Collected") < html.indexOf(">Advance<"));
  assert.ok(html.indexOf(">Advance<") < html.indexOf(">Credit<"));
  assert.ok(html.indexOf(">Credit<") < html.indexOf("Organizer Net"));

  const paymentsHtml = run(context, "renderPayments()");
  assert.ok(paymentsHtml.indexOf("Activities") < paymentsHtml.indexOf("Shuttle Spent"));
  assert.match(paymentsHtml, /Shuttle Spent[\s\S]*120 AED logged for shuttle purchases/);
  assert.match(paymentsHtml, /Shuttle Purchases[\s\S]*120 AED/);
  assert.match(paymentsHtml, /data-action="open-shuttle-purchase-modal"/);
  assert.match(paymentsHtml, /data-action="open-shuttle-spent-history"/);
  assert.equal((paymentsHtml.match(/shuttle-spent-summary-card/g) || []).length, 1);
  assert.doesNotMatch(paymentsHtml, /Shuttle bought/);
  const activitiesSection = paymentsHtml.slice(paymentsHtml.indexOf("<h2>Activities</h2>"), paymentsHtml.indexOf("<h2>Shuttle Spent</h2>"));
  assert.doesNotMatch(activitiesSection, /Shuttle bought/);
  assert.match(activitiesSection, /Dinner/);

  const shuttleHistoryHtml = run(context, "renderShuttleSpentHistoryModal()");
  assert.match(shuttleHistoryHtml, /Shuttle Purchase History[\s\S]*120 AED across 1 purchase/);
  assert.match(shuttleHistoryHtml, /Shuttle bought[\s\S]*120 AED/);

  const memberSummary = run(context, "buildPlayerPaymentSummaryCopy('member')");
  assert.doesNotMatch(memberSummary, /Shuttle bought/);
  assert.match(memberSummary, /Dinner/);
});

test("dashboard financial totals are normalized to currency precision", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer"), player("member", "Member")],
      activities: [
        {
          id: "decimal-a",
          name: "Decimal A",
          date: isoDateFromToday(-2),
          totalPaid: 0.2,
          paidById: "payer",
          playerIds: ["payer", "member"],
          shares: {
            payer: { playerId: "payer", amount: 0.1, paidAmount: 0.1, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 0.1, paidAmount: 0, paidBySelf: false, status: "Pending" }
          }
        },
        {
          id: "decimal-b",
          name: "Decimal B",
          date: isoDateFromToday(-1),
          totalPaid: 0.4,
          paidById: "payer",
          playerIds: ["payer", "member"],
          shares: {
            payer: { playerId: "payer", amount: 0.2, paidAmount: 0.2, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 0.2, paidAmount: 0, paidBySelf: false, status: "Pending" }
          }
        }
      ]
    })
  );

  const totals = jsonValue(context, "dashboardActivityTotals(state.activities)");
  assert.equal(totals.spent, 0.6);
  assert.equal(totals.due, 0.3);
  assert.equal(totals.outstanding, 0.3);
});

test("shuttle purchase modal locks repeated shuttle fields", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("kabilesh", "Kabilesh")] }));

  run(context, 'activityDraft = createShuttleActivityDraft(); modal = { type: "shuttlePurchase" }');
  const html = run(context, "renderModal()");

  assert.match(html, /Add Shuttle Purchase/);
  assert.match(html, /name="name" value="Shuttle"/);
  assert.match(html, /name="paidById" value="kabilesh"/);
  assert.match(html, /name="playerIds" value="kabilesh"/);
  assert.match(html, /name="totalPaid"/);
  assert.match(html, /name="notes"/);
  assert.doesNotMatch(html, /Activity Name/);
  assert.doesNotMatch(html, /Select payer/);
  assert.doesNotMatch(html, /Select players to split/);
});

test("limited advance applies to earlier session dues first", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Advance Order")],
      advances: { p1: 20 },
      sessions: [
        baseSession({
          id: "first-session",
          date: isoDateFromToday(-2),
          perPersonAmount: 20,
          responses: [
            {
              id: "first-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        }),
        baseSession({
          id: "second-session",
          date: isoDateFromToday(-1),
          perPersonAmount: 20,
          responses: [
            {
              id: "second-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'paymentEffectiveStatus(getSession("first-session"), getSession("first-session").payments.p1)'), "Paid");
  assert.equal(run(context, 'paymentEffectiveStatus(getSession("second-session"), getSession("second-session").payments.p1)'), "Pending");
  assert.equal(run(context, 'sessionStats(getSession("first-session")).pendingCount'), 0);
  assert.equal(run(context, 'sessionStats(getSession("second-session")).pendingCount'), 1);
  assert.equal(run(context, 'playerBalance("p1")'), 20);
});

test("player balances show alphabetical dues, available funds high-to-low, then alphabetical clear players", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [
        player("clear-z", "Zed Clear"),
        player("credit-small", "Small Credit"),
        player("due-z", "Zed Due"),
        player("credit-large", "Large Credit"),
        player("advance-medium", "Medium Advance"),
        player("due-a", "Alpha Due"),
        player("clear-a", "Alpha Clear")
      ],
      advances: {
        "credit-small": 10,
        "credit-large": 50
      },
      paymentTransactions: [
        {
          id: "medium-advance",
          type: "advance-payment",
          separateAdvance: true,
          date: isoDateFromToday(-1),
          paidById: "advance-medium",
          playerIds: ["advance-medium"],
          amountPaid: 30,
          appliedAmount: 0,
          advanceAmount: 30,
          allocations: [{ type: "advance", playerId: "advance-medium", amount: 30 }]
        }
      ],
      sessions: [
        baseSession({
          responses: [
            {
              id: "due-z-response",
              playerId: "due-z",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "due-a-response",
              playerId: "due-a",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "balancePlayersOrder(activePlayersAlphabetical()).map((item) => item.id)"), [
    "due-a",
    "due-z",
    "credit-large",
    "advance-medium",
    "credit-small",
    "clear-a",
    "clear-z"
  ]);
});

test("player balance rows hide zero credit and label positive credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("p1", "Chip Player")],
      advances: { p1: 5 },
      sessions: [
        baseSession({
          responses: [
            {
              id: "chip-response",
              playerId: "p1",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );
  run(
    context,
    `
      const payment = getSession("session-1").payments.p1;
      payment.paidAmount = 8;
      payment.status = "Partial";
    `
  );

  assert.equal(run(context, 'playerCoveredAmount("p1")'), 13);
  assert.equal(run(context, 'playerBalance("p1")'), 7);
  assert.equal(run(context, 'playerRemainingAdvance("p1")'), 0);

  const html = run(context, 'renderPlayerBalanceRow(getPlayer("p1"))');
  assert.match(html, /player-balance-title-line/);
  assert.match(html, /Settled 13 AED/);
  assert.match(html, /Due 7 AED/);
  assert.doesNotMatch(html, /Credit/);
  assert.doesNotMatch(html, /Credit 0 AED/);
  assert.match(html, /player-balance-chip-pair[\s\S]*Due 7 AED/);
  assert.match(html, /data-action="open-player-payment-summary"[^>]*data-player="p1"/);
  assert.match(html, /View Payment Summary/);
  assert.doesNotMatch(html, /row-subtitle/);
  assert.doesNotMatch(html, /ledger-list/);
  assert.doesNotMatch(html, /session - 12 AED/);

  run(context, "state.advances.p1 = 30");
  assert.equal(run(context, 'playerRemainingCredit("p1")'), 18);
  const creditHtml = run(context, 'renderPlayerBalanceRow(getPlayer("p1"))');
  assert.match(creditHtml, /Credit 18 AED/);
  assert.doesNotMatch(creditHtml, /Advance/);
});

test("session completion reuses coverage within a check but refreshes it after payment changes", () => {
  const context = createAppContext();
  installFakeDate(context, "2026-09-20T12:00:00Z");
  const fixture = groupSummaryFixture(["a", "b"], 25);
  fixture.sessions[0].date = "2026-09-18";
  setAppState(context, fixture);
  run(context, `
    recordPlayerAdvance("a", 50);
    ledgerSnapshotBuilds = 0;
    originalBuildLedgerCoverageSnapshot = buildLedgerCoverageSnapshot;
    buildLedgerCoverageSnapshot = function () {
      ledgerSnapshotBuilds += 1;
      return originalBuildLedgerCoverageSnapshot();
    };
  `);
  assert.equal(run(context, "allSessionPaymentsPaid(state.sessions[0])"), true);
  assert.equal(run(context, "ledgerSnapshotBuilds"), 1);
  run(context, "state.paymentTransactions[0].status = 'reversed'");
  assert.equal(run(context, "allSessionPaymentsPaid(state.sessions[0])"), false);
  assert.equal(run(context, "ledgerSnapshotBuilds"), 2);
});

test("authenticated renders build one fresh ledger coverage snapshot", () => {
  const context = createAppContext();
  context.requestAnimationFrame = (callback) => callback();
  setAppState(context, {
    players: [player("p1", "Player One")],
    sessions: [],
    activities: [],
    paymentGroups: [],
    paymentTransactions: [],
    advances: {},
    settings: {}
  });

  const firstRender = run(
    context,
    `
      activeView = "payments";
      ledgerSnapshotBuilds = 0;
      originalBuildLedgerCoverageSnapshot = buildLedgerCoverageSnapshot;
      buildLedgerCoverageSnapshot = function countedBuildLedgerCoverageSnapshot() {
        ledgerSnapshotBuilds += 1;
        return originalBuildLedgerCoverageSnapshot();
      };
      render();
      ledgerSnapshotBuilds;
    `
  );
  assert.equal(firstRender, 1);

  const secondRender = run(
    context,
    `
      state.advances.p1 = 50;
      render();
      ledgerSnapshotBuilds;
    `
  );
  assert.equal(secondRender, 2);
});

test("player payment overage is stored as advance credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer")],
      sessions: [
        baseSession({
          responses: [
            {
              id: "payer-response",
              playerId: "payer",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const result = jsonValue(context, 'applyPlayerPayment("payer", 35)');
  assert.equal(result.applied, 20);
  assert.equal(result.remaining, 15);
  assert.equal(result.transaction.type, "player-payment");
  assert.equal(run(context, 'playerBalance("payer")'), 0);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 15);
});

test("overpayment credit stays out of the dedicated advance section", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("payer", "Credit Player")], advances: { payer: 50 } }));

  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 0, deducted: 0, balance: 0 });
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 50);

  const html = run(context, "renderPayments()");
  const advanceSection = html.slice(html.indexOf("<h2>Advance</h2>"), html.indexOf("<h2>Player Balances</h2>"));
  const advanceList = advanceSection.slice(advanceSection.indexOf('<div class="advance-list">'));
  assert.doesNotMatch(advanceList, /Credit Player/);
  assert.match(html, /Credit Player[\s\S]*Credit 50 AED/);
});

test("payments page records player advances and copies deduction summary", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Advance Payer")],
      sessions: [
        baseSession({
          responses: [
            {
              id: "payer-response",
              playerId: "payer",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const transaction = jsonValue(context, 'recordPlayerAdvance("payer", 200)');
  assert.equal(transaction.type, "advance-payment");
  assert.equal(transaction.separateAdvance, true);
  assert.equal(transaction.amountPaid, 200);
  assert.deepEqual(transaction.allocations, [{ type: "advance", playerId: "payer", amount: 200 }]);
  assert.equal(run(context, 'playerAdvance("payer")'), 0);
  assert.equal(run(context, 'playerAvailableAdvance("payer")'), 200);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 200, deducted: 20, balance: 180 });

  const html = run(context, "renderPayments()");
  assert.ok(html.indexOf("<h2>Payment Groups</h2>") < html.indexOf("<h2>Advance</h2>"));
  assert.ok(html.indexOf("<h2>Advance</h2>") < html.indexOf("<h2>Player Balances</h2>"));
  assert.match(html, /data-form="advance-payment"/);
  assert.match(html, /Advance Payer[\s\S]*Advance Paid[\s\S]*200 AED[\s\S]*Deducted[\s\S]*20 AED[\s\S]*Balance[\s\S]*180 AED/);
  assert.match(html, /data-action="open-player-advance-details"[^>]*data-player="payer"/);
  assert.match(html, /data-action="open-player-advance-history"[^>]*data-player="payer"/);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  const playerBalanceHtml = run(context, 'renderPlayerBalanceRow(getPlayer("payer"))');
  assert.match(playerBalanceHtml, /Advance 180 AED/);
  assert.doesNotMatch(playerBalanceHtml, /Credit \d+(?:\.\d+)? AED/);

  const latestCopy = run(context, 'buildPlayerLatestAdvanceSummaryCopy("payer")');
  assert.match(latestCopy, /\*Latest Advance - Advance Payer\*/);
  assert.match(latestCopy, /Advance received: 200 AED/);
  assert.match(latestCopy, /Deducted: 20 AED/);
  assert.match(latestCopy, /\*Balance: 180 AED\*/);
  assert.match(latestCopy, /\*Usage by member\*[\s\S]*\*Advance Payer: 20 AED\*[\s\S]*session: 20 AED/);
  assert.match(latestCopy, /_This is an automated message generated via AD Smashers Manager app\._$/);

  const completeCopy = run(context, 'buildPlayerCompleteAdvanceSummaryCopy("payer")');
  assert.match(completeCopy, /\*Complete Advance Summary - Advance Payer\*/);
  assert.match(completeCopy, /Total received: 200 AED/);
  assert.match(completeCopy, /Total deducted: 20 AED/);
  assert.match(completeCopy, /_This is an automated message generated via AD Smashers Manager app\._$/);

  const detailsHtml = run(context, 'renderAdvanceDetailsModal("payer")');
  assert.match(detailsHtml, /Weekly Statement/);
  assert.match(detailsHtml, /Complete Statement/);
  assert.match(detailsHtml, /Copy Weekly Statement/);
  assert.match(detailsHtml, /copy-payment-statement/);
  const completeDetailsHtml = run(context, 'renderAdvanceDetailsModal("payer", "complete")');
  assert.match(completeDetailsHtml, /Copy Complete Statement/);
  assert.match(completeDetailsHtml, /data-summary-mode="complete"/);

  const historyHtml = run(context, 'renderAdvanceHistoryModal("payer")');
  assert.match(historyHtml, /Advance History/);
  assert.match(historyHtml, /Advance Payment[\s\S]*Advance received 200 AED/);
  assert.doesNotMatch(historyHtml, /deducted|balance 180 AED|Usage|session:/);
  assert.match(historyHtml, /delete-payment-transaction/);

  assert.equal(run(context, 'reversePaymentTransaction(state.paymentTransactions[0].id)'), true);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 0, deducted: 0, balance: 0 });
});

test("advance summary moves to the next payment cycle after the prior advance is consumed", () => {
  const context = createAppContext();
  const response = {
    id: "payer-response",
    playerId: "payer",
    voteOrder: 1,
    attendanceChoice: "in",
    guestCount: 0,
    racketNeeded: false,
    rawOptions: ["I'm in"]
  };
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Cycle Payer")],
      sessions: [
        baseSession({
          id: "advance-cycle-1",
          date: isoDateFromToday(-3),
          perPersonAmount: 120,
          totalPaid: 120,
          responses: [response]
        }),
        baseSession({
          id: "advance-cycle-2",
          date: isoDateFromToday(-2),
          perPersonAmount: 90,
          totalPaid: 90,
          responses: [{ ...response, id: "payer-response-2" }]
        })
      ]
    })
  );

  run(context, 'recordPlayerAdvance("payer", 200)');
  run(context, 'recordPlayerAdvance("payer", 100)');

  assert.equal(run(context, 'playerAvailableAdvance("payer")'), 300);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 300, deducted: 210, balance: 90 });

  const latestCopy = run(context, 'buildPlayerLatestAdvanceSummaryCopy("payer")');
  assert.match(latestCopy, /\*Latest Advance - Cycle Payer\*/);
  assert.match(latestCopy, /Advance received: 100 AED/);
  assert.match(latestCopy, /Deducted: 10 AED/);
  assert.match(latestCopy, /\*Balance: 90 AED\*/);
  assert.doesNotMatch(latestCopy, /200 AED received|Total received: 300 AED/);

  const completeCopy = run(context, 'buildPlayerCompleteAdvanceSummaryCopy("payer")');
  assert.match(completeCopy, /\*Complete Advance Summary - Cycle Payer\*/);
  assert.match(completeCopy, /Total received: 300 AED/);
  assert.match(completeCopy, /Total deducted: 210 AED/);
  assert.match(completeCopy, /100 AED received[\s\S]*200 AED received/);

  const historyHtml = run(context, 'renderAdvanceHistoryModal("payer")');
  assert.match(historyHtml, /Advance received 100 AED/);
  assert.match(historyHtml, /Advance received 200 AED/);
  assert.doesNotMatch(historyHtml, /deducted|balance 90 AED|balance 0 AED/);

  assert.equal(run(context, 'reversePaymentTransaction(state.paymentTransactions.find((transaction) => transaction.amountPaid === 100).id)'), true);
  const latestAfterReverse = run(context, 'buildPlayerLatestAdvanceSummaryCopy("payer")');
  assert.match(latestAfterReverse, /Advance received: 200 AED/);
  assert.doesNotMatch(latestAfterReverse, /Advance received: 100 AED/);
  const completeAfterReverse = run(context, 'buildPlayerCompleteAdvanceSummaryCopy("payer")');
  assert.match(completeAfterReverse, /Total received: 200 AED/);
  assert.doesNotMatch(completeAfterReverse, /100 AED received/);
  assert.match(run(context, 'renderAdvanceHistoryModal("payer")'), /Advance received 100 AED, transaction reversed/);
});

test("advance summary explains when one item is funded by the prior and latest advances", () => {
  const context = createAppContext();
  const response = {
    id: "payer-response",
    playerId: "payer",
    voteOrder: 1,
    attendanceChoice: "in",
    guestCount: 0,
    racketNeeded: false,
    rawOptions: ["I'm in"]
  };
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Rollover Payer")],
      sessions: [
        baseSession({
          id: "advance-rollover-old",
          date: isoDateFromToday(-3),
          perPersonAmount: 99,
          totalPaid: 99,
          responses: [response]
        })
      ]
    })
  );

  run(context, 'recordPlayerAdvance("payer", 100)');
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 100, deducted: 99, balance: 1 });

  const nextSession = baseSession({
    id: "advance-rollover-next",
    date: isoDateFromToday(-2),
    perPersonAmount: 25,
    totalPaid: 25,
    responses: [{ ...response, id: "payer-response-next" }]
  });
  run(context, `state.sessions.push(${JSON.stringify(nextSession)})`);
  run(context, "syncSessionPayments(state.sessions[state.sessions.length - 1])");
  run(context, 'recordPlayerAdvance("payer", 200)');

  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 300, deducted: 124, balance: 176 });

  const latestCopy = run(context, 'buildPlayerLatestAdvanceSummaryCopy("payer")');
  assert.match(latestCopy, /Advance received: 200 AED/);
  assert.match(latestCopy, /Deducted: 24 AED/);
  assert.match(latestCopy, /\*Balance: 176 AED\*/);
  assert.match(
    latestCopy,
    /session: 24 AED from this Advance \(1 AED from an earlier Advance; 25 AED covered by Advances in total\)/
  );

  const completeCopy = run(context, 'buildPlayerCompleteAdvanceSummaryCopy("payer")');
  assert.match(completeCopy, /Total received: 300 AED/);
  assert.match(completeCopy, /Total deducted: 124 AED/);
  assert.match(
    completeCopy,
    /\*Rollover Payer: 124 AED\*[\s\S]*session: 99 AED[\s\S]*session: 25 AED/
  );
  run(context, 'state.paymentGroups.push({id: "rollover-group", name: "Rollover Group", payerId: "payer", playerIds: ["payer"], active: true})');
  const groupLatest = run(context, 'buildPaymentGroupAdvanceSummaryCopy("rollover-group")');
  assert.match(groupLatest, /Total Advance: 200 AED/);
  assert.match(groupLatest, /\*Rollover Payer total: 24 AED\*/);
  assert.match(groupLatest, /24 AED from these advances \(1 AED from other advances; 25 AED covered in total\)/);
  assert.match(groupLatest, /Remaining Advance: 176 AED/);
  const groupComplete = run(context, 'buildPaymentGroupAdvanceSummaryCopy("rollover-group", "complete")');
  assert.match(groupComplete, /Total Advance: 300 AED/);
  assert.match(groupComplete, /\*Rollover Payer total: 124 AED\*/);
});

test("legacy advance section entries are not double counted as credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Legacy Advance")],
      advances: { payer: 200 },
      paymentTransactions: [
        {
          id: "legacy-advance",
          type: "advance-payment",
          date: isoDateFromToday(-1),
          paidById: "payer",
          groupId: "",
          playerIds: ["payer"],
          amountPaid: 200,
          appliedAmount: 0,
          advanceAmount: 200,
          allocations: [{ type: "advance", playerId: "payer", amount: 200 }]
        }
      ],
      sessions: [
        baseSession({
          responses: [
            {
              id: "legacy-response",
              playerId: "payer",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'playerAvailableCredit("payer")'), 0);
  assert.equal(run(context, 'playerAvailableAdvance("payer")'), 200);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 200, deducted: 20, balance: 180 });
  assert.equal(run(context, 'reversePaymentTransaction("legacy-advance")'), true);
  assert.equal(run(context, 'playerAdvance("payer")'), 0);
});

test("group payment overage credit belongs entirely to the payer", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("payer", "Yogesh"), player("member", "Abhineya")] }));

  assert.deepEqual(jsonValue(context, 'applyGroupPayment({ paidById: "payer", playerIds: ["payer", "member"], amountPaid: 100 }).allocations'), [
    { type: "advance", playerId: "payer", amount: 100 }
  ]);
  assert.equal(run(context, 'playerAvailableAdvance("payer")'), 0);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 100);
  assert.equal(run(context, 'playerAvailableAdvance("member")'), 0);
  assert.match(run(context, 'renderPlayerBalanceRow(getPlayer("payer"))'), /Credit 100 AED/);
  assert.doesNotMatch(run(context, 'renderPlayerBalanceRow(getPlayer("member"))'), /Credit/);
  assert.equal(run(context, 'reversePaymentTransaction(state.paymentTransactions[0].id)'), true);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'state.paymentTransactions.length'), 1);
  assert.equal(run(context, 'state.paymentTransactions[0].status'), "reversed");
});

test("payer Credit automatically covers another payment-group member without being written as cash", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { payer: 122 },
      paymentGroups: [
        {
          id: "yogesh-group",
          name: "Yogesh",
          payerId: "payer",
          playerIds: ["payer", "member"],
          guests: [],
          active: true
        }
      ],
      sessions: [
        baseSession({
          id: "payer-session",
          totalPaid: 40,
          perPersonAmount: 40,
          responses: [
            {
              id: "payer-response",
              playerId: "payer",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        }),
        baseSession({
          id: "member-session",
          totalPaid: 40,
          perPersonAmount: 40,
          responses: [
            {
              id: "member-response",
              playerId: "member",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'playerRemainingCredit("payer")'), 42);
  assert.equal(run(context, 'paymentGroupGrossBalance(getPaymentGroup("yogesh-group"))'), 40);
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("yogesh-group"))'), 40);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("yogesh-group"))'), 0);
  const groupCardHtml = run(context, 'renderPaymentGroupCard(getPaymentGroup("yogesh-group"))');
  assert.match(groupCardHtml, /Clear/);
  assert.doesNotMatch(groupCardHtml, /Credit applied|Credit owned|Advance applied/);
  const groupSummaryText = run(context, 'buildPaymentGroupSummaryCopy("yogesh-group")');
  assert.match(groupSummaryText, /Credit applied: 80 AED/);
  assert.match(groupSummaryText, /\*Total charges: 80 AED\*/);
  assert.match(groupSummaryText, /\*Remaining due: 0 AED\*/);
  const groupHistoryHtml = run(context, 'renderGroupPaymentHistoryModal("yogesh-group")');
  assert.match(groupHistoryHtml, /No recorded payment transactions yet/);
  assert.doesNotMatch(groupHistoryHtml, /Current Allocation|Credit owned|Credit applied/);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'paymentEffectiveStatus(getSession("member-session"), getSession("member-session").payments.member)'), "Paid");
  assert.equal(run(context, 'state.sessions.find((session) => session.id === "member-session").payments.member.paidAmount'), 0);
  assert.equal(run(context, 'state.sessions.find((session) => session.id === "member-session").payments.member.status'), "Pending");

  const result = jsonValue(context, 'applyGroupPayment({ paidById: "payer", playerIds: ["payer", "member"], amountPaid: 0, groupId: "yogesh-group" })');
  assert.equal(result.applied, 0);
  assert.equal(result.creditUsed, 0);
  assert.equal(result.remaining, 0);
  assert.deepEqual(result.allocations, []);
  assert.equal(run(context, 'state.advances.payer'), 122);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 42);
  assert.equal(run(context, 'state.paymentTransactions.length'), 0);

  run(context, 'getPaymentGroup("yogesh-group").active = false');
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 82);
  assert.equal(run(context, 'playerBalance("member")'), 40);
  run(context, 'getPaymentGroup("yogesh-group").active = true');
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 42);
  assert.equal(run(context, 'playerBalance("member")'), 0);
});

test("later payer dues do not reclaim Credit already applied to an earlier group due", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { payer: 122 },
      paymentGroups: [
        {
          id: "yogesh-group",
          name: "Yogesh",
          payerId: "payer",
          playerIds: ["payer", "member"],
          guests: [],
          active: true
        }
      ],
      sessions: [
        baseSession({
          id: "earlier-payer-session",
          date: isoDateFromToday(-3),
          totalPaid: 40,
          perPersonAmount: 40,
          responses: [{ id: "payer-1", playerId: "payer", attendanceChoice: "in", guestCount: 0 }]
        }),
        baseSession({
          id: "earlier-member-session",
          date: isoDateFromToday(-3),
          totalPaid: 40,
          perPersonAmount: 40,
          responses: [{ id: "member-1", playerId: "member", attendanceChoice: "in", guestCount: 0 }]
        })
      ]
    })
  );

  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("yogesh-group"))'), 40);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 42);

  context.__laterPayerSession = baseSession({
    id: "later-payer-session",
    date: isoDateFromToday(-1),
    totalPaid: 50,
    perPersonAmount: 50,
    responses: [{ id: "payer-2", playerId: "payer", attendanceChoice: "in", guestCount: 0 }]
  });
  run(
    context,
    `
      const laterPayerSession = normalizeSession(__laterPayerSession);
      syncSessionPayments(laterPayerSession);
      state.sessions.push(laterPayerSession);
    `
  );
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("yogesh-group"))'), 40);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'playerBalance("payer")'), 8);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  const groupSummaryText = run(context, 'buildPaymentGroupSummaryCopy("yogesh-group")');
  assert.match(groupSummaryText, /Credit applied: 122 AED/);
  assert.match(groupSummaryText, /\*Remaining due: 8 AED\*/);
  const reminder = run(context, 'buildPaymentGroupReminderCopy("yogesh-group")');
  assert.match(reminder, /\*Yogesh\*[\s\S]*\*Abhineya\*/);
  assert.match(reminder, /Amount Due: 8 AED/);
  assert.equal(run(context, 'playerRemainingCredit("member")'), 0);
});

test("payer Credit covers future group dues without sharing another player's Credit", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya"), player("other", "Ravi")],
      advances: { payer: 42, other: 60 },
      paymentGroups: [
        {
          id: "yogesh-group",
          name: "Yogesh",
          payerId: "payer",
          playerIds: ["payer", "member"],
          guests: [],
          active: true
        }
      ]
    })
  );

  assert.equal(run(context, 'playerRemainingCredit("payer")'), 42);
  assert.equal(run(context, 'playerRemainingCredit("other")'), 60);

  context.__futureMemberSession = baseSession({
    id: "future-member-session",
    date: isoDateFromToday(-2),
    totalPaid: 25,
    perPersonAmount: 25,
    responses: [{ id: "member-future", playerId: "member", attendanceChoice: "in", guestCount: 0 }]
  });
  context.__unrelatedPayerSession = baseSession({
    id: "unrelated-payer-session",
    date: isoDateFromToday(-1),
    totalPaid: 30,
    perPersonAmount: 30,
    responses: [{ id: "payer-future", playerId: "payer", attendanceChoice: "in", guestCount: 0 }]
  });
  run(
    context,
    `
      const futureMemberSession = normalizeSession(__futureMemberSession);
      syncSessionPayments(futureMemberSession);
      state.sessions.push(futureMemberSession);
      const unrelatedPayerSession = normalizeSession(__unrelatedPayerSession);
      syncSessionPayments(unrelatedPayerSession);
      state.sessions.push(unrelatedPayerSession);
    `
  );

  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("yogesh-group"))'), 25);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'playerBalance("payer")'), 13);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'playerRemainingCredit("other")'), 60);
});

test("payer Credit is consumed before new cash for a payment group", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { payer: 82 },
      paymentGroups: [
        {
          id: "yogesh-group",
          name: "Yogesh",
          payerId: "payer",
          playerIds: ["payer", "member"],
          guests: [],
          active: true
        }
      ],
      sessions: [
        baseSession({
          id: "member-session",
          totalPaid: 100,
          perPersonAmount: 100,
          responses: [
            {
              id: "member-response",
              playerId: "member",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("yogesh-group"))'), 18);
  const result = jsonValue(context, 'applyGroupPayment({ paidById: "payer", playerIds: ["payer", "member"], amountPaid: 18, groupId: "yogesh-group" })');
  assert.equal(result.applied, 18);
  assert.equal(result.creditUsed, 0);
  assert.equal(result.remaining, 0);
  assert.equal(run(context, 'playerAdvance("payer")'), 82);
  assert.equal(run(context, 'state.sessions[0].payments.member.paidAmount'), 18);
  assert.equal(run(context, 'state.sessions[0].payments.member.status'), "Partial");
  assert.equal(run(context, 'paymentEffectiveStatus(state.sessions[0], state.sessions[0].payments.member)'), "Paid");
  assert.deepEqual(result.allocations, [{ type: "session", playerId: "member", sessionId: "member-session", amount: 18 }]);
  assert.equal(result.transaction.amountPaid, 18);
  assert.equal(result.transaction.appliedAmount, 18);
  assert.equal(result.transaction.allocations.some((allocation) => allocation.type === "credit-use"), false);
});

test("payment-group payer Advance covers member dues after the payer's own dues", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      paymentGroups: [
        {
          id: "yogesh-group",
          name: "Yogesh",
          payerId: "payer",
          playerIds: ["payer", "member"],
          guests: [],
          active: true
        }
      ],
      sessions: [
        baseSession({
          id: "member-session",
          totalPaid: 40,
          perPersonAmount: 40,
          responses: [
            {
              id: "member-response",
              playerId: "member",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );
  run(context, 'recordPlayerAdvance("payer", 82)');

  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'paymentGroupAdvanceApplied(getPaymentGroup("yogesh-group"))'), 40);
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("yogesh-group"))'), 0);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("yogesh-group"))'), 0);
  assert.equal(run(context, 'playerRemainingAdvance("payer")'), 42);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'paymentEffectiveStatus(state.sessions[0], state.sessions[0].payments.member)'), "Paid");
  assert.equal(run(context, 'state.sessions[0].payments.member.status'), "Pending");
  assert.match(run(context, 'ledgerCoverageDescription(paymentCoverageDetails(state.sessions[0], state.sessions[0].payments.member))'), /40 AED Advance from Yogesh/);
  assert.doesNotMatch(run(context, 'renderPaymentGroupCard(getPaymentGroup("yogesh-group"))'), /Advance applied/);
  const groupSummaryText = run(context, 'buildPaymentGroupSummaryCopy("yogesh-group")');
  assert.match(groupSummaryText, /Advance applied: 40 AED/);
  assert.match(groupSummaryText, /\*Remaining due: 0 AED\*/);
  assert.match(groupSummaryText, /Yogesh - Advance remaining: 42 AED/);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("payer")'), { received: 82, deducted: 40, balance: 42 });
  assert.match(run(context, 'buildPlayerLatestAdvanceSummaryCopy("payer")'), /\*Abhineya\*[\s\S]*session: 40 AED[\s\S]*\*Abhineya total: 40 AED\*/);
  assert.deepEqual(jsonValue(context, 'applyGroupPayment({ paidById: "payer", playerIds: ["payer", "member"], amountPaid: 0, groupId: "yogesh-group" })'), {
    applied: 0,
    creditUsed: 0,
    remaining: 0,
    allocations: []
  });
  assert.equal(run(context, 'state.sessions[0].payments.member.status'), "Pending");
});

test("Kuberan backup scenario spends older Credit before newer Advance", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("kuberan", "Kuberan"), player("kalai", "Kalai")],
      advances: { kuberan: 35 },
      paymentTransactions: [
        {
          id: "kuberan-credit-receipt",
          type: "group-payment",
          date: isoDateFromToday(-4),
          paidById: "kuberan",
          groupId: "kuberan-group",
          playerIds: ["kuberan", "kalai"],
          amountPaid: 35,
          appliedAmount: 0,
          advanceAmount: 35,
          allocations: [{ type: "advance", playerId: "kuberan", amount: 35 }]
        }
      ],
      paymentGroups: [
        { id: "kuberan-group", name: "Kuberan", payerId: "kuberan", playerIds: ["kuberan", "kalai"], guests: [], active: true }
      ],
      sessions: [
        baseSession({
          id: "kuberan-own-due",
          date: isoDateFromToday(-2),
          totalPaid: 105,
          perPersonAmount: 105,
          responses: [{
            id: "kuberan-response",
            playerId: "kuberan",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        }),
        baseSession({
          id: "kalai-group-due",
          date: isoDateFromToday(-1),
          totalPaid: 75,
          perPersonAmount: 75,
          responses: [{
            id: "kalai-response",
            playerId: "kalai",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );
  run(context, 'recordPlayerAdvance("kuberan", 500)');

  assert.equal(run(context, 'playerBalance("kuberan")'), 0);
  assert.equal(run(context, 'playerBalance("kalai")'), 0);
  assert.equal(run(context, 'paymentGroupGrossBalance(getPaymentGroup("kuberan-group"))'), 75);
  assert.equal(run(context, 'paymentGroupAdvanceApplied(getPaymentGroup("kuberan-group"))'), 75);
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("kuberan-group"))'), 0);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("kuberan-group"))'), 0);
  assert.equal(run(context, 'playerRemainingAdvance("kuberan")'), 355);
  assert.equal(run(context, 'playerRemainingCredit("kuberan")'), 0);
  assert.deepEqual(jsonValue(context, 'playerAdvanceSummary("kuberan")'), { received: 500, deducted: 145, balance: 355 });
  assert.deepEqual(jsonValue(context, 'dashboardPaymentTotals(state.sessions)'), {
    due: 180,
    cashApplied: 0,
    advanceApplied: 145,
    creditApplied: 35,
    covered: 180,
    outstanding: 0
  });
  const kuberanSummaryText = run(context, 'buildPaymentGroupSummaryCopy("kuberan-group")');
  assert.match(kuberanSummaryText, /Advance applied: 145 AED/);
  assert.match(kuberanSummaryText, /Credit applied: 35 AED/);
  assert.match(kuberanSummaryText, /\*Remaining due: 0 AED\*/);
  assert.match(kuberanSummaryText, /Kuberan - Advance remaining: 355 AED/);
  assert.match(run(context, 'renderPlayerBalanceRow(getPlayer("kuberan"))'), /Advance 355 AED/);
  assert.doesNotMatch(run(context, 'renderPlayerBalanceRow(getPlayer("kuberan"))'), /Advance 0 AED|Credit 0 AED/);
  const kuberanCardHtml = run(context, 'renderPaymentGroupCard(getPaymentGroup("kuberan-group"))');
  assert.doesNotMatch(kuberanCardHtml, /Advance applied|Credit applied|Credit owned/);
  const kuberanHistoryHtml = run(context, 'renderGroupPaymentHistoryModal("kuberan-group")');
  assert.match(kuberanHistoryHtml, /Kuberan[\s\S]*35 AED Credit added[\s\S]*35 AED cash/);
  assert.doesNotMatch(kuberanHistoryHtml, /Current Allocation|75 AED Advance applied|Credit owned/);
  assert.doesNotMatch(run(context, 'renderPlayerBalanceRow(getPlayer("kalai"))'), /Due/);
});

test("payer Credit is reserved once across multiple saved payment groups", () => {
  const context = createAppContext();
  const memberSession = (id, playerId) => baseSession({
    id,
    totalPaid: 40,
    perPersonAmount: 40,
    responses: [{
      id: `${id}-response`,
      playerId,
      voteOrder: 1,
      attendanceChoice: "in",
      guestCount: 0,
      racketNeeded: false,
      rawOptions: ["I'm in"]
    }]
  });
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member-a", "Abhineya"), player("member-b", "Ravi")],
      advances: { payer: 60 },
      paymentGroups: [
        { id: "group-a", name: "Group A", payerId: "payer", playerIds: ["payer", "member-a"], guests: [], active: true },
        { id: "group-b", name: "Group B", payerId: "payer", playerIds: ["payer", "member-b"], guests: [], active: true }
      ],
      sessions: [memberSession("session-a", "member-a"), memberSession("session-b", "member-b")]
    })
  );

  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("group-a"))'), 40);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("group-a"))'), 0);
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("group-b"))'), 20);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("group-b"))'), 20);
  assert.equal(run(context, 'playerBalance("member-a")'), 0);
  assert.equal(run(context, 'playerBalance("member-b")'), 20);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'coverageTotalsForPlayers(["member-a", "member-b"]).balance'), 20);

  run(context, 'state = migrateState(JSON.parse(JSON.stringify(state)), { useSeedCollections: false })');
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("group-a"))'), 40);
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("group-b"))'), 20);
  assert.equal(run(context, 'playerBalance("member-b")'), 20);
});

test("payment-group membership conflicts reject shared members but allow the same payer", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer"), player("member-a", "Member A"), player("member-b", "Member B")],
      paymentGroups: [
        { id: "group-a", name: "Group A", payerId: "payer", playerIds: ["payer", "member-a"], guests: [], active: true }
      ]
    })
  );

  assert.deepEqual(jsonValue(context, 'paymentGroupMembershipConflicts(["payer", "member-b"], "", "payer")'), []);
  assert.deepEqual(
    jsonValue(context, 'paymentGroupMembershipConflicts(["member-a", "member-b"], "", "member-b").map((conflict) => ({ groupId: conflict.group.id, playerIds: conflict.playerIds }))'),
    [{ groupId: "group-a", playerIds: ["member-a"] }]
  );
  assert.deepEqual(jsonValue(context, 'paymentGroupMembershipConflicts(["payer", "member-a"], "group-a", "payer")'), []);
});

test("backup migration preserves payment-group coverage from intentional Advance", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      paymentGroups: [
        { id: "advance-group", name: "Advance Group", payerId: "payer", playerIds: ["payer", "member"], guests: [], active: true }
      ],
      paymentTransactions: [
        {
          id: "advance-transaction",
          type: "advance-payment",
          separateAdvance: true,
          date: isoDateFromToday(-2),
          paidById: "payer",
          playerIds: ["payer"],
          amountPaid: 80,
          appliedAmount: 0,
          advanceAmount: 80,
          allocations: [{ type: "advance", playerId: "payer", amount: 80 }]
        }
      ],
      sessions: [
        baseSession({
          id: "advance-member-session",
          totalPaid: 40,
          perPersonAmount: 40,
          responses: [{
            id: "advance-member-response",
            playerId: "member",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );

  assert.equal(run(context, 'state.paymentTransactions[0].separateAdvance'), true);
  assert.equal(run(context, 'playerRemainingAdvance("payer")'), 40);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'paymentGroupAdvanceApplied(getPaymentGroup("advance-group"))'), 40);
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("advance-group"))'), 0);
  assert.equal(run(context, 'paymentGroupBalance(getPaymentGroup("advance-group"))'), 0);

  run(context, 'state = migrateState(JSON.parse(JSON.stringify(state)), { useSeedCollections: false })');
  assert.equal(run(context, 'state.paymentTransactions[0].separateAdvance'), true);
  assert.equal(run(context, 'playerRemainingAdvance("payer")'), 40);
  assert.equal(run(context, 'playerBalance("member")'), 0);
});

test("Version 1.0.3 credit-use records migrate back to derived Credit coverage", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      paymentGroups: [
        { id: "legacy-credit-group", name: "Yogesh", payerId: "payer", playerIds: ["payer", "member"], guests: [], active: true }
      ],
      paymentTransactions: [
        {
          id: "legacy-credit-use",
          type: "group-payment",
          date: isoDateFromToday(-1),
          paidById: "payer",
          groupId: "legacy-credit-group",
          playerIds: ["payer", "member"],
          amountPaid: 0,
          appliedAmount: 40,
          advanceAmount: 0,
          allocations: [
            { type: "session", playerId: "member", sessionId: "legacy-credit-session", amount: 40 },
            { type: "credit-use", playerId: "payer", amount: 40 }
          ]
        }
      ],
      sessions: [
        baseSession({
          id: "legacy-credit-session",
          totalPaid: 40,
          perPersonAmount: 40,
          responses: [{
            id: "legacy-credit-response",
            playerId: "member",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }],
          payments: {
            member: {
              playerId: "member",
              status: "Paid",
              amount: 40,
              paidAmount: 40,
              method: "Bank",
              paidDate: isoDateFromToday(-1),
              notes: ""
            }
          }
        })
      ]
    })
  );

  assert.equal(run(context, 'state.advances.payer'), 40);
  assert.equal(run(context, 'state.sessions[0].payments.member.paidAmount'), 0);
  assert.equal(run(context, 'state.sessions[0].payments.member.status'), "Pending");
  assert.equal(run(context, 'state.paymentTransactions[0].status'), "migrated");
  assert.equal(run(context, 'state.paymentTransactions[0].migratedCreditAmount'), 40);
  assert.deepEqual(jsonValue(context, 'state.paymentTransactions[0].allocations'), []);
  assert.equal(run(context, 'paymentGroupCreditApplied(getPaymentGroup("legacy-credit-group"))'), 40);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'paymentEffectiveStatus(state.sessions[0], state.sessions[0].payments.member)'), "Paid");

  run(context, 'state = migrateState(JSON.parse(JSON.stringify(state)), { useSeedCollections: false })');
  assert.equal(run(context, 'state.advances.payer'), 40);
  assert.equal(run(context, 'state.paymentTransactions[0].migratedCreditAmount'), 40);
  assert.equal(run(context, 'state.sessions[0].payments.member.paidAmount'), 0);
});

test("individual cash receipts keep reversible audit history", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer")],
      sessions: [
        baseSession({
          id: "individual-session",
          responses: [{
            id: "individual-response",
            playerId: "payer",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );

  const result = jsonValue(context, 'applyPlayerPayment("payer", 30)');
  assert.equal(result.applied, 20);
  assert.equal(result.remaining, 10);
  assert.equal(result.transaction.type, "player-payment");
  assert.match(result.transaction.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(run(context, 'state.paymentTransactions.length'), 1);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 10);
  assert.equal(run(context, 'reversePaymentTransaction(state.paymentTransactions[0].id)'), true);
  assert.equal(run(context, 'state.paymentTransactions.length'), 1);
  assert.equal(run(context, 'state.paymentTransactions[0].status'), "reversed");
  assert.equal(run(context, 'state.sessions[0].payments.payer.paidAmount'), 0);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'playerBalance("payer")'), 20);
  const historyHtml = run(context, 'renderPaymentHistoryModal("payer")');
  assert.match(historyHtml, /Player Payment/);
  assert.match(historyHtml, /transaction reversed/);
  assert.doesNotMatch(historyHtml, /Current Records|Pending items/);
});

test("active transaction trash offers Delete and Reverse with distinct audit outcomes", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer")],
      sessions: [
        baseSession({
          id: "transaction-choice-session",
          responses: [{
            id: "transaction-choice-response",
            playerId: "payer",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );
  run(context, 'showToast = () => {}; saveState = () => {}; render = () => {}');

  const transactionId = run(context, 'applyPlayerPayment("payer", 30).transaction.id');
  run(context, 'modal = { type: "paymentHistory", playerId: "payer" }');
  assert.equal(run(context, `openPaymentTransactionActions(state.paymentTransactions.find((transaction) => transaction.id === ${JSON.stringify(transactionId)}))`), true);
  const dialogHtml = run(context, 'renderDeleteConfirmModal(modal)');
  assert.match(dialogHtml, /data-delete-type="payment-transaction"[^>]*>Reverse<\/button>/);
  assert.match(dialogHtml, /data-delete-type="active-payment-transaction"[^>]*>Delete<\/button>/);
  assert.ok(dialogHtml.indexOf(">Reverse</button>") < dialogHtml.indexOf(">Delete</button>"));
  assert.match(dialogHtml, /keeps a reversed audit row/);
  assert.match(dialogHtml, /permanently removes the row/);

  context.__deleteTarget = { dataset: { deleteType: "active-payment-transaction", transaction: transactionId } };
  assert.equal(run(context, 'executeConfirmedDelete(__deleteTarget)'), true);
  assert.equal(run(context, 'state.paymentTransactions.length'), 0);
  assert.equal(run(context, 'state.sessions[0].payments.payer.paidAmount'), 0);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 0);
  assert.equal(run(context, 'playerBalance("payer")'), 20);
  assert.equal(run(context, 'modal.type'), "paymentHistory");
});

test("reversed payment records can be permanently deleted without changing balances", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer")],
      sessions: [
        baseSession({
          id: "purge-session",
          responses: [{
            id: "purge-response",
            playerId: "payer",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );
  run(context, 'showToast = () => {}; saveState = () => {}; render = () => {}');

  const transactionId = run(context, 'applyPlayerPayment("payer", 30).transaction.id');
  assert.equal(run(context, `deleteReversedPaymentTransaction(${JSON.stringify(transactionId)})`), false);
  assert.equal(run(context, `reversePaymentTransaction(${JSON.stringify(transactionId)})`), true);
  const afterReverse = jsonValue(context, `({
    balance: playerBalance("payer"),
    credit: playerRemainingCredit("payer"),
    paidAmount: state.sessions[0].payments.payer.paidAmount,
    status: state.sessions[0].payments.payer.status,
    stage: state.sessions[0].stage
  })`);
  assert.match(run(context, 'renderPaymentHistoryModal("payer")'), /data-action="delete-reversed-payment-transaction"/);

  run(context, 'modal = { type: "confirmDelete", previousModal: { type: "paymentHistory", playerId: "payer" } }');
  context.__deleteTarget = { dataset: { deleteType: "reversed-payment-transaction", transaction: transactionId } };
  assert.equal(run(context, 'executeConfirmedDelete(__deleteTarget)'), true);
  assert.equal(run(context, 'state.paymentTransactions.length'), 0);
  assert.deepEqual(jsonValue(context, `({
    balance: playerBalance("payer"),
    credit: playerRemainingCredit("payer"),
    paidAmount: state.sessions[0].payments.payer.paidAmount,
    status: state.sessions[0].payments.payer.status,
    stage: state.sessions[0].stage
  })`), afterReverse);
  assert.equal(run(context, 'modal.type'), "paymentHistory");
  assert.equal(run(context, `deleteReversedPaymentTransaction(${JSON.stringify(transactionId)})`), false);
});

test("permanent transaction cleanup rejects active, migrated, and non-payment audit records", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer")],
      paymentTransactions: [
        { id: "active-payment", type: "player-payment", date: isoDateFromToday(-1), paidById: "payer", playerIds: ["payer"], amountPaid: 20, allocations: [] },
        { id: "migrated-payment", type: "group-payment", date: isoDateFromToday(-1), paidById: "payer", playerIds: ["payer"], status: "migrated", amountPaid: 0, allocations: [] },
        { id: "reversed-adjustment", type: "session-payment-adjustment", date: isoDateFromToday(-1), paidById: "payer", playerIds: ["payer"], status: "reversed", reversedAt: new Date().toISOString(), allocations: [] }
      ]
    })
  );

  assert.equal(run(context, 'deleteReversedPaymentTransaction("active-payment")'), false);
  assert.equal(run(context, 'deleteReversedPaymentTransaction("migrated-payment")'), false);
  assert.equal(run(context, 'deleteReversedPaymentTransaction("reversed-adjustment")'), false);
  assert.equal(run(context, 'reversePaymentTransaction("migrated-payment")'), false);
  assert.equal(run(context, 'reversePaymentTransaction("reversed-adjustment")'), false);
  assert.equal(run(context, 'state.paymentTransactions.length'), 3);
  assert.doesNotMatch(run(context, 'renderPlayerPaymentTransactionItem("payer", state.paymentTransactions[1])'), /delete-reversed-payment-transaction/);
});

test("derived payment-group Credit recalculates after roster changes", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { payer: 40 },
      paymentGroups: [
        { id: "credit-group", name: "Yogesh", payerId: "payer", playerIds: ["payer", "member"], guests: [], active: true }
      ],
      sessions: [
        baseSession({
          id: "credit-guard-session",
          perPersonAmount: 20,
          responses: [{
            id: "credit-guard-response",
            playerId: "member",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 1,
            racketNeeded: false,
            rawOptions: ["I'm in", "Guest"]
          }]
        })
      ]
    })
  );

  assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), 40);
  assert.equal(run(context, 'sessionPlayerHasActiveFinancialState(state.sessions[0], "member")'), true);
  assert.equal(run(context, 'sessionHasRecordedFinancialState(state.sessions[0])'), false);
  assert.equal(run(context, 'updateSessionPerPersonAmount(state.sessions[0], 25)'), true);
  assert.equal(run(context, 'state.sessions[0].payments.member.amount'), 50);
  assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), 40);
  assert.equal(run(context, 'updateSessionPerPersonAmount(state.sessions[0], 20)'), true);
  assert.equal(run(context, 'removeResponseGuest(state.sessions[0], "credit-guard-response")'), true);
  assert.equal(run(context, 'state.sessions[0].responses[0].guestCount'), 0);
  assert.equal(run(context, 'state.sessions[0].payments.member.amount'), 20);
  assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), 20);
  assert.equal(run(context, 'state.advances.payer'), 40);
  assert.equal(run(context, 'addResponseGuest(state.sessions[0], "credit-guard-response")'), true);
  assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), 40);
});

for (const coverage of ["none", "credit", "advance", "group-credit", "group-advance"]) {
  test(`attendance removals recalculate ${coverage} without losing receipts or restoring no-shows`, () => {
    const context = createAppContext();
    const grouped = coverage.startsWith("group-");
    const ownerId = grouped ? "payer" : "member";
    setAppState(context, baseFixture({
      players: [player("payer", "Payer"), player("member", "Member")],
      advances: coverage.endsWith("credit") ? { [ownerId]: 100 } : {},
      paymentGroups: grouped ? [{ id: "group", name: "Group", payerId: "payer", playerIds: ["payer", "member"], active: true }] : [],
      sessions: [baseSession({
        responses: [{ id: "response", playerId: "member", voteOrder: 1, attendanceChoice: "in_plus_1", guestCount: 1 }],
        manualAttendedPlayerIds: ["member"],
        manualGuestCounts: { member: 1 }
      })]
    }));
    run(context, 'showToast = () => {}; render = () => {}; saveState = () => {}');
    if (coverage.endsWith("advance")) run(context, `recordPlayerAdvance("${ownerId}", 100)`);
    setAppState(context, jsonValue(context, 'state'));
    const receipts = jsonValue(context, 'state.paymentTransactions');
    const poll = jsonValue(context, 'state.sessions[0].responses');
    assert.equal(run(context, 'state.sessions[0].payments.member.amount'), 60);
    assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), coverage === "none" ? 0 : 60);

    assert.equal(run(context, 'executeConfirmedDelete({dataset:{deleteType:"attendance-guest", session:"session-1", player:"member", guestKey:"response-guest-1"}})'), true);
    assert.equal(run(context, 'state.sessions[0].payments.member.amount'), 40);
    assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), coverage === "none" ? 0 : 40);
    assert.equal(run(context, 'addManualAttendanceGuest(state.sessions[0], "member")'), true);
    assert.equal(run(context, 'state.sessions[0].payments.member.amount'), 60);
    assert.equal(run(context, 'executeConfirmedDelete({dataset:{deleteType:"attendance", session:"session-1", player:"member"}})'), true);
    assert.equal(run(context, 'effectiveAttendedEntries(state.sessions[0]).length'), 0);
    assert.equal(run(context, 'Boolean(state.sessions[0].payments.member)'), false);
    assert.equal(run(context, 'manualGuestCount(state.sessions[0], "member")'), 0);
    if (coverage !== "none") {
      const remainingField = coverage.endsWith("advance") ? "remainingAdvance" : "remainingCredit";
      assert.equal(run(context, `ledgerCoverageSnapshot().players.get("${ownerId}").${remainingField}`), 100);
      if (grouped) assert.equal(run(context, `ledgerCoverageSnapshot().players.get("member").${remainingField}`), 0);
    }
    assert.deepEqual(jsonValue(context, 'state.sessions[0].responses'), poll);
    assert.deepEqual(jsonValue(context, 'state.paymentTransactions'), receipts);
    setAppState(context, jsonValue(context, 'state'));
    assert.equal(run(context, 'effectiveAttendedEntries(state.sessions[0]).length'), 0);
    assert.equal(run(context, 'Boolean(state.sessions[0].payments.member)'), false);

    assert.equal(run(context, 'addManualAttendedPlayer(state.sessions[0], "member")'), true);
    assert.equal(run(context, 'state.sessions[0].payments.member.amount'), 20);
    assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), coverage === "none" ? 0 : 20);
    assert.deepEqual(jsonValue(context, 'state.paymentTransactions'), receipts);
  });
}

test("removing an attendance-only player keeps automatic poll syncing", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({
    players: [player("manual", "Manual"), player("voter", "Voter")],
    sessions: [baseSession({ manualAttendedPlayerIds: ["manual"] })]
  }));
  assert.equal(run(context, 'removeAttendedPlayer(state.sessions[0], "manual")'), true);
  assert.equal(run(context, 'state.sessions[0].attendanceManual'), false);
  run(context, 'state.sessions[0].responses.push({id:"vote", playerId:"voter", attendanceChoice:"in", voteOrder:1}); syncSessionPayments(state.sessions[0])');
  assert.deepEqual(jsonValue(context, 'effectiveAttendedPlayerIds(state.sessions[0])'), ["voter"]);
});

test("all attendance and voter mutation paths preserve recorded cash until reversal", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({
    players: [player("member", "Member")],
    sessions: [baseSession({
      responses: [{ id: "response", playerId: "member", voteOrder: 1, attendanceChoice: "in_plus_1", guestCount: 1 }]
    })]
  }));
  run(context, 'showToast = () => {}; render = () => {}; saveState = () => {}');
  const transactionId = run(context, 'applyPlayerPayment("member", 40).transaction.id');
  const before = jsonValue(context, 'state');
  for (const deleteType of ["attendance", "attendance-guest", "response", "response-guest"]) {
    context.__target = { dataset: { deleteType, session: "session-1", player: "member", response: "response", guestKey: "response-guest-1" } };
    assert.equal(run(context, 'executeConfirmedDelete(__target)'), false, deleteType);
    assert.deepEqual(jsonValue(context, 'state'), before, deleteType);
  }
  for (const mutation of [
    'removeAttendedPlayer(state.sessions[0], "member")',
    'addResponseGuest(state.sessions[0], "response")',
    'removeResponseGuest(state.sessions[0], "response")',
    'addManualAttendanceGuest(state.sessions[0], "member")',
    'setManualGuestCount(state.sessions[0], "member", 1)',
    'updateResponseVote("session-1", "response", "in")'
  ]) {
    assert.equal(run(context, mutation), false, mutation);
    assert.deepEqual(jsonValue(context, 'state'), before, mutation);
  }
  run(context, `
    __toasts = [];
    showToast = message => __toasts.push(message);
    modal = { type: "deleteConfirm", previousModal: { type: "sessionAttendance", sessionId: "session-1" } };
    const target = { dataset: { action: "confirm-delete", deleteType: "attendance", session: "session-1", player: "member" } };
    handleClick({ target: { matches: () => false, closest: selector => selector === "[data-action]" ? target : null } });
  `);
  assert.equal(jsonValue(context, '__toasts').length, 1);
  assert.match(run(context, '__toasts[0]'), /Reverse this player's recorded session payment/);
  assert.equal(run(context, 'modal.type'), "sessionAttendance");
  assert.deepEqual(jsonValue(context, 'state'), before);
  context.__transactionId = transactionId;
  assert.equal(run(context, 'reversePaymentTransaction(__transactionId)'), true);
  assert.equal(run(context, 'removeAttendedPlayer(state.sessions[0], "member")'), true);
  assert.equal(run(context, 'effectiveAttendedEntries(state.sessions[0]).length'), 0);
  assert.equal(run(context, 'state.paymentTransactions[0].status'), "reversed");
});

test("unknown delete targets give one fallback error without dismissing the previous view", () => {
  const context = createAppContext();
  run(context, `
    __toasts = [];
    render = () => {};
    showToast = message => __toasts.push(message);
    modal = { type: "deleteConfirm", previousModal: { type: "paymentHistory", playerId: "missing" } };
    const target = { dataset: { action: "confirm-delete", deleteType: "payment-transaction", transaction: "missing" } };
    handleClick({ target: { matches: () => false, closest: selector => selector === "[data-action]" ? target : null } });
  `);
  assert.deepEqual(jsonValue(context, '__toasts'), ["Could not delete."]);
  assert.equal(run(context, 'modal.type'), "paymentHistory");
});

test("derived Advance coverage recalculates when a session financial basis changes", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("member", "Nithish")],
      sessions: [
        baseSession({
          id: "extended-session",
          responses: [{
            id: "member-response",
            playerId: "member",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );
  run(context, 'recordPlayerAdvance("member", 20)');

  assert.equal(run(context, 'sessionHasActiveFinancialState(state.sessions[0])'), true);
  assert.equal(run(context, 'sessionHasRecordedFinancialState(state.sessions[0])'), false);
  assert.equal(run(context, 'paymentCoverageDetails(state.sessions[0], state.sessions[0].payments.member).advanceApplied'), 20);
  assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), 20);
  assert.equal(run(context, 'updateSessionPerPersonAmount(state.sessions[0], 30)'), true);
  assert.equal(run(context, 'state.sessions[0].payments.member.amount'), 30);
  assert.equal(run(context, 'paymentCoverageApplied(state.sessions[0], state.sessions[0].payments.member)'), 20);
  assert.equal(run(context, 'paymentOutstandingAfterCoverage(state.sessions[0].payments.member, state.sessions[0])'), 10);
});

test("recorded session payments still lock financial basis changes", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("member", "Member")],
      sessions: [
        baseSession({
          responses: [{
            id: "member-response",
            playerId: "member",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }],
          payments: {
            member: {
              playerId: "member",
              status: "Paid",
              amount: 20,
              paidAmount: 20,
              advanceAmount: 0,
              method: "Bank",
              paidDate: isoDateFromToday(-1),
              notes: ""
            }
          }
        })
      ]
    })
  );

  assert.equal(run(context, 'sessionPlayerHasRecordedFinancialState(state.sessions[0], "member")'), true);
  assert.equal(run(context, 'sessionHasRecordedFinancialState(state.sessions[0])'), true);
  assert.equal(run(context, 'updateSessionPerPersonAmount(state.sessions[0], 30)'), false);
  assert.equal(run(context, 'state.sessions[0].perPersonAmount'), 20);
});

test("settled group-Credit member can be removed without losing historical coverage", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { payer: 20 },
      paymentGroups: [
        { id: "activity-credit-group", name: "Yogesh", payerId: "payer", playerIds: ["payer", "member"], guests: [], active: true }
      ],
      activities: [
        {
          id: "activity-credit-guard",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 40,
          paidById: "payer",
          playerIds: ["payer", "member"],
          shares: {
            payer: { playerId: "payer", amount: 20, paidAmount: 20, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 20, paidAmount: 0, paidBySelf: false, status: "Pending" }
          }
        }
      ]
    })
  );
  run(context, 'showToast = () => {}; render = () => {}');

  assert.equal(run(context, 'shareCoverageApplied(state.activities[0], state.activities[0].shares.member)'), 20);
  assert.equal(run(context, 'activityPlayerHasActiveFinancialState(state.activities[0], "member")'), true);
  assert.equal(run(context, 'playerHasFinancialHistory("member")'), true);
  context.__deleteTarget = { dataset: { deleteType: "player", player: "member" } };
  const before = jsonValue(context, "({activities: state.activities, groups: state.paymentGroups, advances: state.advances})");
  assert.equal(run(context, 'executeConfirmedDelete(__deleteTarget)'), true);
  assert.equal(run(context, 'getPlayer("member").active'), true);
  assert.equal(run(context, 'playerIsSelectable(getPlayer("member"))'), false);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.deepEqual(jsonValue(context, "({activities: state.activities, groups: state.paymentGroups, advances: state.advances})"), before);

  run(context, 'getPaymentGroup("activity-credit-group").active = false');
  assert.equal(run(context, 'activityPlayerHasActiveFinancialState(state.activities[0], "member")'), false);
  assert.equal(run(context, 'playerHasFinancialHistory("member")'), false);
});

test("payment-group payer Advance covers member activity shares and dashboard totals", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      paymentGroups: [
        { id: "activity-advance-group", name: "Yogesh", payerId: "payer", playerIds: ["payer", "member"], guests: [], active: true }
      ],
      activities: [
        {
          id: "activity-advance-guard",
          name: "Dinner",
          date: isoDateFromToday(-1),
          totalPaid: 40,
          paidById: "payer",
          playerIds: ["payer", "member"],
          shares: {
            payer: { playerId: "payer", amount: 20, paidAmount: 20, paidBySelf: true, status: "Paid" },
            member: { playerId: "member", amount: 20, paidAmount: 0, paidBySelf: false, status: "Pending" }
          }
        }
      ]
    })
  );
  run(context, 'recordPlayerAdvance("payer", 50)');

  const coverage = jsonValue(context, 'shareCoverageDetails(state.activities[0], state.activities[0].shares.member)');
  assert.equal(coverage.groupAdvanceApplied, 20);
  assert.equal(coverage.outstanding, 0);
  assert.equal(run(context, 'playerRemainingAdvance("payer")'), 30);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'activityPlayerHasActiveFinancialState(state.activities[0], "member")'), true);
  assert.deepEqual(jsonValue(context, 'dashboardActivityTotals(state.activities)'), {
    spent: 40,
    due: 20,
    cashApplied: 0,
    advanceApplied: 20,
    creditApplied: 0,
    covered: 20,
    outstanding: 0
  });

  run(context, 'getPaymentGroup("activity-advance-group").active = false');
  assert.equal(run(context, 'playerRemainingAdvance("payer")'), 50);
  assert.equal(run(context, 'playerBalance("member")'), 20);
  assert.equal(run(context, 'activityPlayerHasActiveFinancialState(state.activities[0], "member")'), false);
});

test("transaction-owned records can only be reversed by the payer transaction", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      sessions: [
        baseSession({
          id: "transaction-owned-session",
          perPersonAmount: 20,
          responses: [
            {
              id: "transaction-payer-response",
              playerId: "payer",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "transaction-member-response",
              playerId: "member",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );
  run(context, 'showToast = () => {}; render = () => {}');

  const result = jsonValue(context, 'applyGroupPayment({ paidById: "payer", playerIds: ["payer", "member"], amountPaid: 40 })');
  assert.match(result.transaction.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(run(context, 'paymentHasActiveTransactionAllocation("transaction-owned-session", "member")'), true);
  assert.equal(run(context, 'sessionHasRecordedFinancialState(state.sessions[0])'), true);
  assert.doesNotMatch(run(context, 'renderPaymentHistoryModal("member")'), /data-action="delete-payment-transaction"/);
  assert.doesNotMatch(run(context, 'renderPaymentHistoryModal("member")'), /data-action="delete-payment-history"/);
  assert.match(run(context, 'renderPaymentHistoryModal("payer")'), /data-action="delete-payment-transaction"/);

  context.__deleteTarget = {
    dataset: {
      deleteType: "payment-history",
      historyType: "session",
      player: "member",
      session: "transaction-owned-session"
    }
  };
  assert.equal(run(context, 'executeConfirmedDelete(__deleteTarget)'), false);
  assert.equal(run(context, 'state.sessions[0].payments.member.paidAmount'), 20);
  assert.equal(run(context, 'paymentTransactionIsActive(state.paymentTransactions[0])'), true);

  context.__transactionId = result.transaction.id;
  assert.equal(run(context, 'reversePaymentTransaction(__transactionId)'), true);
  assert.equal(run(context, 'sessionHasRecordedFinancialState(state.sessions[0])'), false);
  assert.equal(run(context, 'state.sessions[0].payments.payer.paidAmount'), 0);
  assert.equal(run(context, 'state.sessions[0].payments.member.paidAmount'), 0);
});

test("reversing a receipt unlocks roster edits while retained history blocks session deletion", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer")],
      sessions: [
        baseSession({
          id: "reversed-history-session",
          perPersonAmount: 20,
          responses: [{
            id: "reversed-history-response",
            playerId: "payer",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 1,
            racketNeeded: false,
            rawOptions: ["I'm in", "Guest"]
          }]
        })
      ]
    })
  );
  run(context, 'showToast = () => {}; render = () => {}');
  const transactionId = run(context, 'applyPlayerPayment("payer", 40).transaction.id');

  assert.equal(run(context, 'sessionPlayerHasActiveFinancialState(state.sessions[0], "payer")'), true);
  assert.equal(run(context, 'removeResponseGuest(state.sessions[0], "reversed-history-response")'), false);
  context.__transactionId = transactionId;
  assert.equal(run(context, 'reversePaymentTransaction(__transactionId)'), true);
  assert.equal(run(context, 'sessionPlayerHasActiveFinancialState(state.sessions[0], "payer")'), false);
  assert.equal(run(context, 'sessionPlayerHasFinancialHistory(state.sessions[0], "payer")'), true);
  assert.equal(run(context, 'removeResponseGuest(state.sessions[0], "reversed-history-response")'), true);

  context.__deleteTarget = { dataset: { deleteType: "session", session: "reversed-history-session" } };
  assert.equal(run(context, 'executeConfirmedDelete(__deleteTarget)'), false);
  assert.equal(run(context, 'state.sessions.length'), 1);
  assert.equal(run(context, 'state.paymentTransactions[0].status'), "reversed");
});

test("financial history blocks destructive session and roster mutations", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Payer")],
      sessions: [
        baseSession({
          id: "guarded-session",
          responses: [{
            id: "guarded-response",
            playerId: "payer",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );
  run(context, 'showToast = () => {}; render = () => {}');
  run(context, 'applyPlayerPayment("payer", 20)');
  run(context, 'state.sessions[0].responses = []; syncSessionPayments(state.sessions[0])');
  assert.equal(run(context, 'Boolean(state.sessions[0].payments.payer)'), true);
  assert.equal(run(context, 'state.sessions[0].payments.payer.paidAmount'), 20);
  assert.equal(run(context, 'setSessionField("guarded-session", "perPersonAmount", 30)'), false);
  assert.equal(run(context, 'state.sessions[0].perPersonAmount'), 20);

  context.__deleteTarget = { dataset: { deleteType: "session", session: "guarded-session" } };
  assert.equal(run(context, 'executeConfirmedDelete(__deleteTarget)'), false);
  assert.equal(run(context, 'state.sessions.length'), 1);
});

test("Advance coverage immediately synchronizes the completed session stage", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Advance Payer")],
      sessions: [
        baseSession({
          id: "advance-stage-session",
          responses: [{
            id: "advance-stage-response",
            playerId: "payer",
            voteOrder: 1,
            attendanceChoice: "in",
            guestCount: 0,
            racketNeeded: false,
            rawOptions: ["I'm in"]
          }]
        })
      ]
    })
  );

  assert.equal(run(context, 'normalizeStage(state.sessions[0].stage)'), "Payment Collection");
  run(context, 'recordPlayerAdvance("payer", 20)');
  assert.equal(run(context, 'paymentEffectiveStatus(state.sessions[0], state.sessions[0].payments.payer)'), "Paid");
  assert.equal(run(context, 'normalizeStage(state.sessions[0].stage)'), "Completed");
});

test("group payment clears member dues before assigning remaining credit to payer", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      sessions: [
        baseSession({
          id: "group-session",
          perPersonAmount: 20,
          responses: [
            {
              id: "payer-response",
              playerId: "payer",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "member-response",
              playerId: "member",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const result = jsonValue(context, 'applyGroupPayment({ paidById: "payer", playerIds: ["payer", "member"], amountPaid: 100 })');
  assert.equal(result.applied, 40);
  assert.equal(result.remaining, 60);
  assert.deepEqual(result.allocations, [
    { type: "session", playerId: "payer", sessionId: "group-session", amount: 20 },
    { type: "session", playerId: "member", sessionId: "group-session", amount: 20 },
    { type: "advance", playerId: "payer", amount: 60 }
  ]);
  assert.equal(run(context, 'state.sessions[0].payments.payer.status'), "Paid");
  assert.equal(run(context, 'state.sessions[0].payments.member.status'), "Paid");
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 60);
  assert.equal(run(context, 'playerAvailableAdvance("payer")'), 0);
  assert.equal(run(context, 'playerAvailableAdvance("member")'), 0);
});

test("partial group payment is split across covered players", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      sessions: [
        baseSession({
          id: "group-session",
          perPersonAmount: 20,
          responses: [
            {
              id: "payer-response",
              playerId: "payer",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            },
            {
              id: "member-response",
              playerId: "member",
              voteOrder: 2,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  const result = jsonValue(context, 'applyGroupPayment({ paidById: "payer", playerIds: ["payer", "member"], amountPaid: 16 })');
  assert.equal(result.applied, 16);
  assert.equal(result.remaining, 0);
  assert.deepEqual(result.allocations, [
    { type: "session", playerId: "payer", sessionId: "group-session", amount: 8 },
    { type: "session", playerId: "member", sessionId: "group-session", amount: 8 }
  ]);
  assert.equal(run(context, 'state.sessions[0].payments.payer.status'), "Partial");
  assert.equal(run(context, 'state.sessions[0].payments.payer.paidAmount'), 8);
  assert.equal(run(context, 'state.sessions[0].payments.member.status'), "Partial");
  assert.equal(run(context, 'state.sessions[0].payments.member.paidAmount'), 8);
});

test("split group payment credits migrate back to the original payer", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { payer: 20, member: 20 },
      paymentTransactions: [
        {
          id: "legacy-group-payment",
          type: "group-payment",
          date: isoDateFromToday(-1),
          paidById: "payer",
          groupId: "yogesh-group",
          playerIds: ["payer", "member"],
          amountPaid: 40,
          appliedAmount: 0,
          advanceAmount: 40,
          allocations: [
            { type: "advance", playerId: "payer", amount: 20 },
            { type: "advance", playerId: "member", amount: 20 }
          ]
        }
      ],
      sessions: [
        baseSession({
          id: "abhineya-session",
          perPersonAmount: 20,
          responses: [
            {
              id: "member-response",
              playerId: "member",
              voteOrder: 1,
              attendanceChoice: "in",
              guestCount: 0,
              racketNeeded: false,
              rawOptions: ["I'm in"]
            }
          ]
        })
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "state.paymentTransactions[0].allocations"), [
    { type: "advance", playerId: "payer", sessionId: "", activityId: "", amount: 40 }
  ]);
  assert.equal(run(context, 'playerRemainingCredit("payer")'), 40);
  assert.equal(run(context, 'playerAvailableAdvance("member")'), 0);
  assert.equal(run(context, 'paymentEffectiveStatus(getSession("abhineya-session"), getSession("abhineya-session").payments.member)'), "Pending");
  assert.equal(run(context, 'playerBalance("member")'), 20);

  run(context, "state = migrateState(state, { useSeedCollections: false })");
  assert.deepEqual(jsonValue(context, "state.advances"), { payer: 40 });
  assert.deepEqual(jsonValue(context, "state.paymentTransactions[0].allocations"), [
    { type: "advance", playerId: "payer", sessionId: "", activityId: "", amount: 40 }
  ]);
});

test("group credit migration preserves unrelated player balances", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      advances: { payer: 30, member: 25 },
      paymentTransactions: [
        {
          id: "split-group-payment",
          type: "group-payment",
          date: "2026-07-12",
          paidById: "payer",
          playerIds: ["payer", "member"],
          amountPaid: 40,
          appliedAmount: 0,
          advanceAmount: 40,
          allocations: [
            { type: "advance", playerId: "payer", amount: 20 },
            { type: "advance", playerId: "member", amount: 20 }
          ]
        }
      ]
    })
  );

  assert.deepEqual(jsonValue(context, "state.advances"), { payer: 50, member: 5 });
  assert.deepEqual(jsonValue(context, "state.paymentTransactions[0].allocations"), [
    { type: "advance", playerId: "payer", sessionId: "", activityId: "", amount: 40 }
  ]);
});

test("saved payment groups can include named guests", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Yogesh"), player("member", "Abhineya")],
      paymentGroups: [
        {
          id: "group-yogesh",
          name: "Yogesh +3",
          payerId: "payer",
          playerIds: ["payer", "member"],
          guests: [{ id: "guest-1", name: "Ravi" }, { id: "guest-2", name: "" }],
          active: true
        }
      ]
    })
  );

  assert.equal(run(context, 'paymentGroupMemberCount(getPaymentGroup("group-yogesh"))'), 4);
  assert.equal(run(context, 'paymentGroupMemberNames(getPaymentGroup("group-yogesh"))'), "Yogesh, Abhineya, Ravi, Guest 2");

  const draft = jsonValue(context, 'createPaymentGroupDraft("group-yogesh")');
  assert.deepEqual(draft.guests.map((guest) => guest.name), ["Ravi", "Guest 2"]);
});

test("payments page shows payment groups before player balances", () => {
  const context = createAppContext();
  setAppState(context, baseFixture());

  const html = run(context, "renderPayments()");
  assert.ok(html.indexOf("<h2>Payment Groups</h2>") < html.indexOf("<h2>Player Balances</h2>"));
});

test("payment group card keeps chip below name and every payment control in one row", () => {
  const context = createAppContext();
  setAppState(
    context,
    baseFixture({
      players: [player("payer", "Kuberan"), player("member", "Kalai")],
      paymentGroups: [{ id: "group-kuberan", name: "Kuberan", payerId: "payer", playerIds: ["payer", "member"], guests: [], active: true }]
    })
  );

  const html = run(context, 'renderPaymentGroupCard(getPaymentGroup("group-kuberan"))');
  const title = html.match(/<div class="payment-group-title-line">[\s\S]*?<\/div>/)?.[0] || "";
  const actions = html.match(/<div class="payment-group-actions">[\s\S]*?<\/div>/)?.[0] || "";
  assert.match(title, /<h3[^>]*>Kuberan<\/h3>[\s\S]*<span class="badge/);
  assert.match(actions, /name="amountPaid"/);
  assert.equal((actions.match(/<button/g) || []).length, 5);
  assert.equal((html.match(/name="amountPaid"/g) || []).length, 1);
  assert.doesNotMatch(html, /payment-group-payment-line/);
  const amountInput = actions.match(/<input[^>]*name="amountPaid"[^>]*>/)?.[0] || "";
  assert.match(amountInput, /placeholder="0"/);
  assert.doesNotMatch(amountInput, /\svalue=/);
});

test("payment group guest draft supports add, rename, and remove", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("payer", "Yogesh")] }));
  run(context, 'paymentGroupDraft = { id: "", name: "Yogesh +1", payerId: "payer", playerIds: ["payer"], guests: [] }');

  run(context, "addPaymentGroupDraftGuest()");
  const guestId = run(context, "paymentGroupDraft.guests[0].id");
  run(context, `updatePaymentGroupDraftGuestName(${JSON.stringify(guestId)}, "Ravi")`);

  assert.deepEqual(jsonValue(context, "paymentGroupDraft.guests"), [{ id: guestId, ownerPlayerId: "", name: "Ravi" }]);

  run(context, `removePaymentGroupDraftGuest(${JSON.stringify(guestId)})`);
  assert.deepEqual(jsonValue(context, "paymentGroupDraft.guests"), []);
});

test("session selection keeps one scroll surface for the Sessions page", () => {
  const context = createAppContext();

  assert.equal(run(context, 'surfaceKey("sessions", "session-a")'), "sessions");
  assert.equal(run(context, 'surfaceKey("sessions", "session-b")'), "sessions");
  assert.equal(run(context, 'surfaceKey("payments")'), "payments");
});

test("fresh app startup defaults to Sessions instead of the last saved page", () => {
  const context = createAppContext();
  const view = run(
    context,
    `
      localStorage.setItem(UI_STATE_KEY, JSON.stringify({ activeView: "payments", activeSessionId: "old-session" }));
      initialActiveView(loadUiState());
    `
  );

  assert.equal(view, "sessions");
});

test("startup and recovery screens hide backend provider details", () => {
  const context = createAppContext();

  run(
    context,
    `
      cloudLoading = true;
      render();
    `
  );

  let html = run(context, 'document.querySelector("#app").innerHTML');
  assert.match(html, /Loading your data/);
  assert.doesNotMatch(html, /Firebase|Firestore/i);

  run(
    context,
    `
      state = emptyState();
      cloudLoading = false;
      cloudLoadFailed = true;
      cloudError = "Firestore request to Firebase failed.";
      render();
    `
  );

  html = run(context, 'document.querySelector("#app").innerHTML');
  assert.match(html, /Your Data Did Not Load/);
  assert.match(html, /app is paused to avoid saving incomplete records/);
  assert.doesNotMatch(html, /Your data is not deleted/);
  assert.match(html, /Could not load your data\. Check your connection and try again\./);
  assert.doesNotMatch(html, /Firestore request to Firebase failed|Firebase|Firestore/i);
  assert.match(html, /data-action="retry-cloud-load"/);
  assert.match(html, /Retry Data Load/);
  assert.match(html, /data-action="check-app-update"/);
  assert.match(html, /data-action="sign-out"/);
  assert.doesNotMatch(html, /Manage poll, booking, allocation, payments, and messages/);

  const settingsHtml = run(context, "renderSettings()");
  assert.doesNotMatch(settingsHtml, /Firebase|Firestore/i);
});

test("quota errors retain their classification without disclosing backend details", async () => {
  const context = createAppContext();
  context.fetch = async () => jsonResponse(429, { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded." } });
  for (const expression of [
    'firebaseRequest("https://example.test")',
    'fetchFirestoreDocument("adSmashers/main", "test")',
    'listFirestoreCollection("adSmashers/main", "players", "test")',
    'commitFirestoreWrites("test", [])'
  ]) {
    await assert.rejects(run(context, expression), error => error.serviceQuotaExceeded && error.status === 429);
  }
  run(context, 'cloudLoadFailed = true; cloudError = userFacingDataLoadError({ serviceQuotaExceeded: true }); render()');
  const html = run(context, 'document.querySelector("#app").innerHTML');
  assert.match(html, /data service has reached its usage limit/);
  assert.match(html, /Pending changes on this device are retained/);
  assert.doesNotMatch(html, /Check your connection|RESOURCE_EXHAUSTED|Firebase|Firestore/);
  assert.match(html, /Retry Data Load/);
  assert.equal(run(context, 'userFacingSignInError({ serviceQuotaExceeded: true })'), run(context, 'SERVICE_LIMIT_MESSAGE'));
});

test("successful authentication followed by a quota failure stays on safe data recovery", async () => {
  const context = createAppContext();
  context.console = { ...console, error() {} };
  context.FormData = class { entries() { return [["email", "admin@adsmashers.app"], ["password", "local-test-only"]]; } };
  run(context, 'currentUser = null; currentUserRole = ""; currentUserMembership = null');
  let requests = 0;
  context.fetch = async (url) => {
    requests += 1;
    if (url.includes("signInWithPassword")) return jsonResponse(200, { idToken: "test-token", refreshToken: "test-refresh", localId: "test-uid", email: "admin@adsmashers.app" });
    return jsonResponse(429, { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded." } });
  };
  context.__loginEvent = { preventDefault() {}, target: { closest() { return { dataset: { form: "login" } }; } } };
  await run(context, "handleSubmit(__loginEvent)");
  assert.equal(requests, 2);
  assert.equal(run(context, "isAuthenticated()"), true);
  assert.equal(run(context, "cloudLoadFailed"), true);
  assert.equal(run(context, "loadFirebaseAuthSession().refreshToken"), "test-refresh");
  assert.equal(run(context, "loginError"), "");
  assert.match(run(context, 'document.querySelector("#app").innerHTML'), /Your Data Did Not Load/);
});

test("invalid passwords still stay on sign-in and never load data", async () => {
  const context = createAppContext();
  context.console = { ...console, error() {} };
  context.FormData = class { entries() { return [["email", "admin@adsmashers.app"], ["password", "invalid"]]; } };
  run(context, 'currentUser = null; currentUserRole = ""');
  context.fetch = async () => jsonResponse(400, { error: { message: "INVALID_LOGIN_CREDENTIALS" } });
  context.__loginEvent = { preventDefault() {}, target: { closest() { return { dataset: { form: "login" } }; } } };
  await run(context, "handleSubmit(__loginEvent)");
  assert.equal(run(context, "isAuthenticated()"), false);
  assert.equal(run(context, "cloudLoadFailed"), false);
  assert.equal(run(context, "loginError"), "Email or password is incorrect.");
});

test("quota during token refresh preserves the saved session and pending journal", async () => {
  const context = createAppContext();
  context.URLSearchParams = URLSearchParams;
  run(context, 'currentUser.expiresAt = 0; saveFirebaseAuthSession(currentUser); persistPendingCloudState(state)');
  context.fetch = async () => jsonResponse(429, { error: { status: "RESOURCE_EXHAUSTED" } });
  await assert.rejects(run(context, "restoreFirebaseAuthSession()"), error => error.serviceQuotaExceeded);
  assert.ok(run(context, "loadFirebaseAuthSession().refreshToken"));
  assert.ok(run(context, "readPendingCloudState()"));
});

test("unknown sign-in failures use a safe public message", () => {
  const context = createAppContext();

  assert.equal(
    run(context, 'userFacingSignInError({ message: "Firebase API quota details" })'),
    "Could not sign in. Check your connection and try again."
  );
  assert.equal(
    run(context, 'userFacingSignInError({ message: "Email or password is incorrect." })'),
    "Email or password is incorrect."
  );
  assert.equal(
    run(context, 'userFacingSignInError({ message: "This account does not have AD Smashers access." })'),
    "This account does not have AD Smashers access."
  );
});

test("loading screen stages a two-player rally with one shuttle and timed VFX", () => {
  const context = createAppContext();
  const shell = fs.readFileSync(path.join(ROOT, "js/render-shell.js"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const html = run(context, 'renderLoading("Loading your data...")');

  assert.equal((html.match(/class="loading-flight-shuttle"/g) || []).length, 1);
  assert.equal((html.match(/class="loading-player-figure loading-player-/g) || []).length, 2);
  assert.match(html, /loading-player-left/);
  assert.match(html, /loading-player-right/);
  assert.match(html, /loading-swing-arm/);
  assert.match(html, /loading-rally-trail-forward/);
  assert.match(html, /loading-rally-trail-return/);
  assert.match(html, /loading-contact-left/);
  assert.match(html, /loading-contact-right/);
  assert.match(html, /loading-court-surface/);
  assert.match(html, /loading-court-boundary/);
  assert.match(html, /loading-vfx-wide/);
  assert.match(html, /loading-vfx-compact/);
  assert.match(html, /loading-player-free-arm/);
  assert.match(html, /loading-player-leg-front/);
  assert.match(html, /loading-player-leg-back/);
  assert.match(html, /loading-court-light/);
  assert.match(html, /loading-progress/);
  assert.doesNotMatch(html, /loading-racket-(?:left|right)|loading-shot-path|loading-shuttle-(?:smash|drop|drive|clear|net)/);
  assert.doesNotMatch(shell, /loadingShotSequence|Math\.random|--shot-delay/);
  assert.match(css, /\.loading-court-scene\s*{[\s\S]*inset:\s*0;/);
  assert.doesNotMatch(css, /\.loading-court-scene\s*{[^}]*rotateX/);
  assert.match(css, /\.loading-player-left\s*{[^}]*left:\s*10%;/);
  assert.match(css, /\.loading-player-right\s*{[^}]*top:\s*12%;[^}]*right:\s*22%;/);
  assert.match(css, /\.loading-swing-arm\s*{[^}]*transform-origin:\s*141px 108px;/);
  assert.match(css, /\.loading-flight-shuttle\s*{[\s\S]*animation:\s*loadingSingleRallyFlight/);
  assert.match(css, /\.loading-card\s*{[^}]*position:\s*relative;/);
  assert.doesNotMatch(css, /\.loading-card\s*{[^}]*bottom:/);
  assert.match(css, /\.loading-card\s*{[\s\S]*width:\s*min\(calc\(100% - 32px\), 420px\)/);
  assert.match(css, /@keyframes loadingSingleRallyFlight/);
  assert.match(css, /@keyframes loadingLeftSwing/);
  assert.match(css, /@keyframes loadingRightSwing/);
  assert.match(css, /@keyframes loadingContactLeft/);
  assert.match(css, /@keyframes loadingContactRight/);
  assert.match(css, /@keyframes loadingTrailForward/);
  assert.match(css, /@keyframes loadingTrailReturn/);
  assert.match(css, /@keyframes loadingCourtReveal/);
  assert.match(css, /@keyframes loadingProgressSweep/);
  assert.doesNotMatch(css, /@keyframes loadingRacket|@keyframes loading(?:Smash|Drive|Drop|Clear|Net)/);
});

test("dashboard logo navigation paints a loading overlay before rendering", () => {
  const context = createAppContext();
  const shell = fs.readFileSync(path.join(ROOT, "js/render-shell.js"), "utf8");
  assert.equal((shell.match(/data-dashboard-logo="true"/g) || []).length, 2);

  run(
    context,
    `
      activeView = "payments";
      __navigationFrames = [];
      __navigationOverlayEvents = [];
      __navigationRenderCount = 0;
      window.requestAnimationFrame = (callback) => {
        __navigationFrames.push(callback);
        return __navigationFrames.length;
      };
      setAppLoadingOverlay = (visible, message) => {
        __navigationOverlayEvents.push({ visible, message });
      };
      render = () => {
        __navigationRenderCount += 1;
      };
    `
  );

  assert.equal(run(context, "navigateToDashboardWithLoading()"), true);
  assert.equal(run(context, "navigateToDashboardWithLoading()"), false);
  assert.deepEqual(jsonValue(context, "__navigationOverlayEvents"), [{ visible: true, message: "Opening Dashboard..." }]);
  assert.equal(run(context, "__navigationRenderCount"), 0);
  assert.equal(run(context, "__navigationFrames.length"), 1);

  run(context, "__navigationFrames.shift()()");
  assert.equal(run(context, "__navigationRenderCount"), 0);
  assert.equal(run(context, "__navigationFrames.length"), 1);

  run(context, "__navigationFrames.shift()()");
  assert.equal(run(context, "activeView"), "dashboard");
  assert.equal(run(context, "__navigationRenderCount"), 1);
  assert.deepEqual(jsonValue(context, "__navigationOverlayEvents"), [
    { visible: true, message: "Opening Dashboard..." },
    { visible: false }
  ]);
  assert.equal(run(context, "viewNavigationPending"), false);
});

test("WhatsApp Business Android targets use the business package", () => {
  const context = createAppContext({ userAgent: "Mozilla/5.0 Android" });

  const numberTarget = run(context, 'whatsappBusinessNumberTarget("+971 50 123 4567")');
  assert.match(numberTarget.url, /^intent:\/\/send\?phone=971501234567#Intent;/);
  assert.match(numberTarget.url, /package=com\.whatsapp\.w4b/);

  const groupTarget = run(context, 'whatsappBusinessGroupTarget("https://chat.whatsapp.com/InviteCode123")');
  assert.match(groupTarget.url, /^intent:\/\/chat\?code=InviteCode123#Intent;/);
  assert.match(groupTarget.url, /package=com\.whatsapp\.w4b/);
});

test("court action icons keep fixed same-size row controls", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const courtActions = css.match(/\.court-card-actions\s*\{[^}]+\}/)?.[0] || "";
  const courtButtons = css.match(/\.court-card-actions \.btn\.icon-only\s*\{[^}]+\}/)?.[0] || "";
  const courtIcons = css.match(/\.court-card-actions \.icon\s*\{[^}]+\}/)?.[0] || "";

  assert.match(courtActions, /grid-template-columns:\s*repeat\(7,\s*44px\)/);
  assert.match(courtActions, /justify-content:\s*start/);
  assert.match(courtButtons, /width:\s*44px/);
  assert.match(courtButtons, /height:\s*44px/);
  assert.match(courtIcons, /width:\s*20px/);
  assert.match(courtIcons, /height:\s*20px/);
  assert.doesNotMatch(courtIcons, /clamp|vw|fr/);
  assert.match(css, /@media \(max-width:\s*640px\)[\s\S]*?\.court-card-actions\s*\{[^}]*grid-template-columns:\s*repeat\(7,\s*40px\)/);
});

test("shared icon actions and compact payment group controls keep stable dimensions", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const block = (pattern) => css.match(pattern)?.[0] || "";
  const assertSquare = (rules, size) => {
    assert.match(rules, new RegExp(`width:\\s*${size}px`));
    assert.match(rules, new RegExp(`height:\\s*${size}px`));
    assert.match(rules, new RegExp(`min-height:\\s*${size}px`));
  };
  const sessionActions = block(/\.session-card-actions\s*\{[^}]+\}/);
  const sessionActionButton = block(/\.session-card-actions \.btn\.icon-only\s*\{[^}]+\}/);
  const responsiveActionIcons = block(/\.session-card-actions \.icon,\s*\.payment-group-actions \.icon\s*\{[^}]+\}/);
  const paymentStatusButton = block(/\.payment-status-actions \.btn\.icon-only\s*\{[^}]+\}/);
  const paymentGroupHeader = block(/\.payment-group-header\s*\{[^}]+\}/);
  const paymentGroupActions = block(/\.payment-group-actions\s*\{[^}]+\}/);
  const paymentGroupAmountField = block(/\.payment-group-amount-field\s*\{[^}]+\}/);
  const paymentGroupAmountInput = block(/\.payment-group-actions \.input\s*\{[^}]+\}/);
  const paymentGroupActionButton = block(/\.payment-group-actions \.btn\.icon-only\s*\{[^}]+\}/);
  const mobilePaymentGroupActions = block(/@media \(max-width:\s*640px\)[\s\S]*?\.payment-group-actions\s*\{[^}]+\}/);
  const mobilePaymentGroupActionButton = block(/@media \(max-width:\s*640px\)[\s\S]*?\.payment-group-actions \.btn\.icon-only\s*\{[^}]+\}/);
  const narrowPaymentGroupLayout = block(/@media \(max-width:\s*374px\)[\s\S]*?\.payment-group-header\s*\{[^}]+\}/);
  const mobileActivityButtons = block(/@media \(max-width:\s*640px\)[\s\S]*?\.activity-row-actions \.btn\.icon-only\s*\{[^}]+\}/);
  const shuttleSpentActions = block(/\.shuttle-spent-actions\s*\{[^}]+\}/);
  const mobileShuttleSpentActions = block(/@media \(max-width:\s*640px\)[\s\S]*?\.shuttle-spent-actions\s*\{[^}]+\}/);
  const playerBalanceActions = block(/\.player-balance-actions\s*\{[^}]+\}/);
  const mobilePlayerBalanceButton = block(/@media \(max-width:\s*640px\)[\s\S]*?\.player-balance-actions \.btn\.icon-only\s*\{[^}]+\}/);
  const mobilePlayerBalanceRow = block(/@media \(max-width:\s*640px\)[\s\S]*?\.player-balance-row \.row-main\s*\{[^}]+\}/);
  const mobilePlayerBalanceActions = block(/@media \(max-width:\s*640px\)[\s\S]*?\.player-balance-actions\s*\{[^}]+\}/);
  const playerBalanceChips = block(/\.player-balance-chips\s*\{[^}]+\}/);
  const playerBalanceChipPair = block(/\.player-balance-chip-pair\s*\{[^}]+\}/);
  const transactionChoiceActions = block(/\.transaction-choice-actions\s*\{[^}]+\}/);
  const transactionChoiceButton = block(/\.transaction-choice-actions \.btn\s*\{[^}]+\}/);
  const narrowTransactionChoiceButton = block(/@media \(max-width:\s*374px\)[\s\S]*?\.transaction-choice-actions \.btn\s*\{[^}]+\}/);

  assertSquare(block(/(?:^|\n)\.btn\.icon-only\s*\{[^}]+\}/), 44);
  assertSquare(block(/(?:^|\n)\.icon-button\s*\{[^}]+\}/), 44);
  assertSquare(block(/\.app-update-button\.btn\.icon-only\s*\{[^}]+\}/), 52);
  assert.match(sessionActions, /grid-template-columns:\s*repeat\(9,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(sessionActionButton, /width:\s*100%/);
  assert.match(sessionActionButton, /height:\s*auto/);
  assert.match(sessionActionButton, /min-width:\s*0/);
  assert.match(sessionActionButton, /min-height:\s*0/);
  assert.match(sessionActionButton, /aspect-ratio:\s*1/);
  assert.match(responsiveActionIcons, /width:\s*clamp\(15px,\s*4\.6vw,\s*20px\)/);
  assert.match(responsiveActionIcons, /height:\s*clamp\(15px,\s*4\.6vw,\s*20px\)/);
  assertSquare(paymentStatusButton, 40);
  assert.match(paymentStatusButton, /flex:\s*0 0 40px/);
  assertSquare(block(/\.player-card-actions \.btn\.icon-only\s*\{[^}]+\}/), 44);
  assert.match(paymentGroupHeader, /grid-template-columns:\s*minmax\(96px,\s*1fr\)\s*clamp\(214px,\s*28vw,\s*274px\)/);
  assert.match(paymentGroupHeader, /"title actions"[\s\S]*"details details"/);
  assert.doesNotMatch(paymentGroupHeader, /"payment payment"/);
  assert.match(paymentGroupActions, /grid-area:\s*actions/);
  assert.match(paymentGroupActions, /grid-template-columns:\s*repeat\(6,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(paymentGroupActions, /gap:\s*clamp\(3px,\s*1vw,\s*4px\)/);
  assert.match(paymentGroupActions, /align-items:\s*start/);
  assert.match(paymentGroupAmountField, /width:\s*100%/);
  assert.match(paymentGroupAmountField, /aspect-ratio:\s*1/);
  assert.match(paymentGroupAmountInput, /height:\s*auto/);
  assert.match(paymentGroupAmountInput, /min-height:\s*0/);
  assert.match(paymentGroupAmountInput, /aspect-ratio:\s*1/);
  assert.match(paymentGroupAmountInput, /padding:\s*2px/);
  assert.match(paymentGroupAmountInput, /font-size:\s*clamp\(0\.68rem,\s*3\.2vw,\s*0\.84rem\)/);
  assert.match(paymentGroupActionButton, /width:\s*100%/);
  assert.match(paymentGroupActionButton, /height:\s*auto/);
  assert.match(paymentGroupActionButton, /min-width:\s*0/);
  assert.match(paymentGroupActionButton, /min-height:\s*0/);
  assert.match(paymentGroupActionButton, /aspect-ratio:\s*1/);
  assert.match(paymentGroupActionButton, /align-self:\s*start/);
  assert.match(mobilePaymentGroupActions, /grid-template-columns:\s*repeat\(6,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(mobilePaymentGroupActionButton, /width:\s*100%/);
  assert.match(mobilePaymentGroupActionButton, /height:\s*auto/);
  assert.match(mobilePaymentGroupActionButton, /aspect-ratio:\s*1/);
  assert.match(narrowPaymentGroupLayout, /grid-template-columns:\s*minmax\(74px,\s*1fr\)\s*clamp\(190px,\s*59\.4vw,\s*214px\)/);
  assert.match(narrowPaymentGroupLayout, /column-gap:\s*4px/);
  assert.match(shuttleSpentActions, /grid-template-columns:\s*repeat\(2,\s*44px\)/);
  assert.match(shuttleSpentActions, /justify-self:\s*end/);
  assert.match(mobileShuttleSpentActions, /grid-template-columns:\s*repeat\(2,\s*40px\)/);
  assertSquare(mobileActivityButtons, 40);
  assert.match(mobileActivityButtons, /flex:\s*0 0 40px/);
  assert.match(playerBalanceActions, /width:\s*clamp\(168px,\s*42vw,\s*212px\)/);
  assert.match(playerBalanceActions, /align-self:\s*start/);
  assert.match(playerBalanceActions, /justify-self:\s*end/);
  assert.match(mobilePlayerBalanceButton, /width:\s*100%/);
  assert.match(mobilePlayerBalanceButton, /height:\s*auto/);
  assert.match(mobilePlayerBalanceButton, /min-width:\s*0/);
  assert.match(mobilePlayerBalanceButton, /min-height:\s*0/);
  assert.match(mobilePlayerBalanceButton, /aspect-ratio:\s*1/);
  assert.match(mobilePlayerBalanceRow, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto/);
  assert.match(mobilePlayerBalanceActions, /justify-self:\s*end/);
  assert.match(playerBalanceChips, /flex:\s*1 1 100%/);
  assert.match(playerBalanceChipPair, /display:\s*inline-flex/);
  assert.match(playerBalanceChipPair, /white-space:\s*nowrap/);
  assert.match(transactionChoiceActions, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(transactionChoiceActions, /width:\s*100%/);
  assert.match(transactionChoiceButton, /min-width:\s*0/);
  assert.match(transactionChoiceButton, /width:\s*100%/);
  assert.match(transactionChoiceButton, /white-space:\s*nowrap/);
  assert.match(narrowTransactionChoiceButton, /padding-right:\s*5px/);
  assert.match(narrowTransactionChoiceButton, /padding-left:\s*5px/);
  assert.match(narrowTransactionChoiceButton, /font-size:\s*0\.86rem/);
  assert.match(css, /@media \(max-width:\s*640px\)[\s\S]*?\.modal-card \.btn:not\(\.icon-only\):not\(\.icon-button\)\s*\{[^}]*min-height:\s*56px/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.modal-card \.btn:not\(\.icon-only\):not\(\.icon-button\)\s*\{[^}]*min-height:\s*56px !important/);
});

test("payment history rows and summary previews stay responsive", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const historyRows = css.match(/\.payment-history-item \.row-main,\s*\.payment-transaction-row \.row-main\s*\{[^}]+\}/)?.[0] || "";
  const historyToolbar = css.match(/\.payment-history-modal \.toolbar\.nowrap\s*\{[^}]+\}/)?.[0] || "";
  const summaryModes = css.match(/\.summary-mode-control\s*\{[^}]+\}/)?.[0] || "";
  const summaryPreview = css.match(/\.payment-summary-preview\s*\{[^}]+\}/)?.[0] || "";
  const summaryActions = css.match(/\.payment-summary-copy-actions\s*\{[^}]+\}/)?.[0] || "";

  assert.match(historyRows, /grid-template-columns:\s*minmax\(0,\s*1fr\) auto/);
  assert.doesNotMatch(historyRows, /minmax\(192px,\s*232px\)/);
  assert.match(historyToolbar, /justify-content:\s*flex-end/);
  assert.match(summaryModes, /grid-template-columns:\s*repeat\(var\(--summary-mode-count, 2\),\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.modal-card\.payment-summary-modal\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/);
  assert.match(css, /\.payment-summary-modal > :not\(\.payment-summary-preview-shell\)\s*\{[^}]*flex-shrink:\s*0/);
  assert.match(css, /\.payment-summary-preview-shell\s*\{[^}]*min-height:\s*0/);
  assert.match(summaryPreview, /max-height:\s*min\(52vh,\s*520px\)/);
  assert.match(summaryPreview, /overflow:\s*auto/);
  assert.match(summaryPreview, /overflow-wrap:\s*anywhere/);
  assert.match(summaryPreview, /white-space:\s*pre-wrap/);
  assert.match(summaryActions, /justify-content:\s*flex-end/);
});

test("modal and page fields stay visible above mobile keyboards", async () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  assert.match(css, /\.modal-card \.field:not\(\.compact-field\) > \.input,[\s\S]*?\.modal-card \.field:not\(\.compact-field\) > \.select\s*\{[^}]*text-align:\s*left/);
  assert.match(css, /\.modal-card \.field:not\(\.compact-field\) > \.select\s*\{[^}]*padding-left:\s*var\(--modal-control-padding-x\)[^}]*text-align-last:\s*left/);
  assert.match(css, /\.modal-card \.field:not\(\.compact-field\) > \.input::-webkit-date-and-time-value\s*\{[^}]*justify-content:\s*flex-start[^}]*text-align:\s*left/);
  assert.match(css, /@media \(max-width:\s*640px\)[\s\S]*?\.modal-backdrop\s*\{[^}]*align-items:\s*start[^}]*overflow-y:\s*auto/);
  assert.match(css, /@media \(min-width:\s*390px\) and \(max-width:\s*430px\)[\s\S]*?\.modal-card \.field:not\(\.compact-field\) > \.select\s*\{[^}]*padding-left:\s*14px !important[^}]*text-align-last:\s*left !important/);
  assert.match(css, /body\.is-keyboard-control-focused \.bottom-nav\s*\{[^}]*opacity:\s*0[^}]*pointer-events:\s*none/);

  const context = createAppContext();
  const modalSelector = run(context, "MODAL_TEXT_CONTROL_SELECTOR");
  context.__modalScrollOptions = [];
  context.window.innerHeight = 800;
  context.window.visualViewport = { height: 360, offsetTop: 0 };
  context.__modalCard = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 8, bottom: 352 }),
    scrollTo: options => context.__modalScrollOptions.push(options)
  };
  context.__modalInput = {
    getBoundingClientRect: () => ({ top: 600, bottom: 644 }),
    matches(selector) {
      return selector === modalSelector;
    },
    closest(selector) {
      if (selector === ".modal-card") return context.__modalCard;
      return null;
    }
  };

  context.document.activeElement = context.__modalInput;
  assert.equal(run(context, "scrollFocusedModalControlIntoView(__modalInput, 0)"), true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(context.__modalScrollOptions.length, 1);
  assert.equal(context.__modalScrollOptions[0].top, 308);
  assert.equal(context.__modalScrollOptions[0].behavior, "auto");

  const pageSelector = run(context, "PAGE_TEXT_CONTROL_SELECTOR");
  assert.match(pageSelector, /#main-content input/);
  context.window.innerHeight = 800;
  context.window.visualViewport = { height: 360, offsetTop: 0 };
  context.__pageScrollOptions = [];
  context.__pageMain = {
    scrollTop: 400,
    getBoundingClientRect() {
      return { top: 72, bottom: 800 };
    },
    scrollTo(options) {
      context.__pageScrollOptions.push(options);
    }
  };
  context.__pageField = {
    getBoundingClientRect() {
      return { top: 600, bottom: 644 };
    }
  };
  context.__pageInput = {
    getBoundingClientRect: () => ({ top: 600, bottom: 644 }),
    matches(selector) {
      return selector === pageSelector;
    },
    closest(selector) {
      if (selector === "#main-content") return context.__pageMain;
      if (selector.includes(".field")) return context.__pageField;
      return null;
    }
  };

  context.document.activeElement = context.__pageInput;
  assert.equal(run(context, "scrollFocusedPageControlIntoView(__pageInput, 0)"), true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(context.__pageScrollOptions.length, 1);
  assert.equal(context.__pageScrollOptions[0].top, 700);
  assert.equal(context.__pageScrollOptions[0].behavior, "auto");
});

test("activity field focus cancels stale mobile keyboard scrolling", async () => {
  const context = createAppContext();
  const modalSelector = run(context, "MODAL_TEXT_CONTROL_SELECTOR");
  context.__activityFocusScrolls = [];
  context.window.visualViewport = { height: 400, offsetTop: 0 };
  let inputBottom = 544;
  context.__activityModalCard = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 8, bottom: 400 }),
    scrollTo(options) {
      context.__activityFocusScrolls.push(options);
      inputBottom = 384;
    }
  };
  context.__firstActivityInput = {
    getBoundingClientRect() { throw new Error("Stale input must not be measured"); },
    matches(selector) {
      return selector === modalSelector;
    },
    closest(selector) {
      if (selector === ".modal-card") return context.__activityModalCard;
      return null;
    }
  };
  context.__secondActivityInput = {
    getBoundingClientRect: () => ({ top: inputBottom - 44, bottom: inputBottom }),
    matches(selector) {
      return selector === modalSelector;
    },
    closest(selector) {
      if (selector === ".modal-card") return context.__activityModalCard;
      return null;
    }
  };

  run(
    context,
    `
      document.activeElement = __firstActivityInput;
      handleKeyboardControlFocusIn({ target: __firstActivityInput });
      document.activeElement = __secondActivityInput;
      handleKeyboardControlFocusIn({ target: __secondActivityInput });
    `
  );
  await new Promise((resolve) => setTimeout(resolve, 560));

  assert.equal(context.__activityFocusScrolls.length, 1);
  assert.equal(context.__activityFocusScrolls[0].top, 160);
  assert.equal(context.__activityFocusScrolls[0].behavior, "auto");
});

function settledPlayerTestContext() {
  const context = createAppContext();
  setAppState(context, baseFixture({
    players: [player("payer", "Payer"), player("member", "Member")],
    sessions: [baseSession({responses: ["payer", "member"].map((id, index) => ({
      id: `response-${id}`, playerId: id, voteOrder: index + 1,
      attendanceChoice: "in", guestCount: 0, racketNeeded: false, rawOptions: ["I'm in"]
    }))})],
    paymentGroups: [{id:"group", name:"Group", payerId:"payer", playerIds:["payer", "member"], active:true}]
  }));
  run(context, 'showToast = () => {}; saveState = () => {};');
  context.__archiveMember = {dataset:{deleteType:"player", player:"member"}};
  context.__archivePayer = {dataset:{deleteType:"player", player:"payer"}};
  return context;
}

test("settled member removal is independent of the other group member's due", () => {
  const context = settledPlayerTestContext();
  run(context, 'applyPlayerPayment("member", 20)');
  assert.equal(run(context, 'playerBalance("payer")'), 20);
  const before = jsonValue(context, '({sessions: state.sessions, groups: state.paymentGroups, receipts: state.paymentTransactions})');
  assert.equal(run(context, 'executeConfirmedDelete(__archiveMember)'), true);
  assert.equal(run(context, 'playerBalance("member")'), 0);
  assert.equal(run(context, 'playerBalance("payer")'), 20);
  assert.deepEqual(jsonValue(context, '({sessions: state.sessions, groups: state.paymentGroups, receipts: state.paymentTransactions})'), before);
  assert.equal(run(context, 'activePlayersAlphabetical().some(p => p.id === "member")'), false);
});

test("removing a fully consumed group Advance payer retains all coverage and receipts", () => {
  const context = settledPlayerTestContext();
  run(context, 'recordPlayerAdvance("payer", 40)');
  const before = jsonValue(context, '({coverage: [...ledgerCoverageSnapshot().players], sessions: state.sessions, advances: state.advances, receipts: state.paymentTransactions, groups: state.paymentGroups, dashboard: dashboardFinanceSnapshot(state.sessions, state.activities)})');
  assert.equal(run(context, 'executeConfirmedDelete(__archivePayer)'), true);
  assert.deepEqual(jsonValue(context, '({coverage: [...ledgerCoverageSnapshot().players], sessions: state.sessions, advances: state.advances, receipts: state.paymentTransactions, groups: state.paymentGroups, dashboard: dashboardFinanceSnapshot(state.sessions, state.activities)})'), before);
  assert.equal(run(context, 'getPaymentGroup("group").payerId'), "payer");
});

test("player removal blocks Due and unspent Advance or Credit without mutation", () => {
  for (const funding of ["due", "advance", "credit"]) {
    const context = settledPlayerTestContext();
    if (funding === "advance") run(context, 'recordPlayerAdvance("payer", 50)');
    if (funding === "credit") run(context, 'applyGroupPayment({groupId:"group", paidById:"payer", playerIds:["payer","member"], amountPaid:50})');
    const before = jsonValue(context, 'state');
    assert.equal(run(context, 'executeConfirmedDelete(__archivePayer)'), false, funding);
    assert.deepEqual(jsonValue(context, 'state'), before, funding);
  }
});

test("removed player backup roundtrip retains shares group coverage and selectable status", () => {
  const context = settledPlayerTestContext();
  run(context, 'recordPlayerAdvance("payer", 40); state=restoreStateFromBackup(JSON.parse(JSON.stringify(state))); executeConfirmedDelete(__archiveMember)');
  const before = jsonValue(context, '({coverage: [...ledgerCoverageSnapshot().players], receipts: state.paymentTransactions, groups:state.paymentGroups, payments:state.sessions[0].payments})');
  run(context, 'state = restoreStateFromBackup(JSON.parse(JSON.stringify(state)))');
  assert.equal(run(context, 'playerIsSelectable(getPlayer("member"))'), false);
  assert.deepEqual(jsonValue(context, '({coverage: [...ledgerCoverageSnapshot().players], receipts: state.paymentTransactions, groups:state.paymentGroups, payments:state.sessions[0].payments})'), before);
  assert.match(run(context, 'renderPlayers()'), /Restore Member/);
  assert.doesNotMatch(run(context, 'renderSessionPlayersModal(state.sessions[0].id)'), /data-action="add-session-player"[^>]*data-player="member"/);
});

test("reversing a removed player's payment reopens a visible balance and permits restoration", () => {
  const context = settledPlayerTestContext();
  run(context, 'applyPlayerPayment("member", 20); executeConfirmedDelete(__archiveMember)');
  const transactionId = run(context, 'state.paymentTransactions[0].id');
  context.__transactionId = transactionId;
  run(context, 'reversePaymentTransaction(__transactionId)');
  assert.equal(run(context, 'playerBalance("member")'), 20);
  assert.match(run(context, 'withLedgerCoverageSnapshotCache(() => renderPayments())'), /Payment summary for Member/);
  assert.match(run(context, 'withLedgerCoverageSnapshotCache(() => renderPlayers())'), /Settlement reopened/);
  run(context, 'render = () => {};');
  context.__restoreTarget = {dataset:{action:"restore-player", player:"member"}};
  run(context, 'handleClick({target:{matches:()=>false,closest:selector=>selector==="[data-action]"?__restoreTarget:null}})');
  assert.equal(run(context, 'playerIsSelectable(getPlayer("member"))'), true);
  assert.equal(run(context, 'playerBalance("member")'), 20);
});

test("archived activity participants and payers stay available when editing their historical activity", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({
    settings:{organizerPlayerId:"owner"}, players:[player("owner","Owner"), player("member","Member")],
    activities:[{id:"dinner",name:"Dinner",date:isoDateFromToday(-2),totalPaid:40,paidById:"member",settlementOwnerId:"owner",playerIds:["owner","member"],contributions:[{playerId:"member",amount:40}],splitMode:"equal"}]
  }));
  run(context, 'getPlayer("member").archivedAt = new Date().toISOString(); activityDraft = {...createActivityDraft(), ...state.activities[0]}');
  const before = jsonValue(context, 'state.activities[0]');
  assert.match(run(context, 'renderActivityModal()'), /value="member"\s+selected/);
  run(context, 'state = restoreStateFromBackup(JSON.parse(JSON.stringify(state)))');
  assert.deepEqual(jsonValue(context, 'state.activities[0]'), before);
  run(context, 'activityDraft = createActivityDraft()');
  assert.doesNotMatch(run(context, 'renderActivityModal()'), /value="member"/);
  assert.doesNotMatch(run(context, 'renderActivityPlayersModal()'), /data-player="member"/);
});

test("archiving a settled organizer preserves historical covered charges", () => {
  const context = settledPlayerTestContext();
  run(context, 'state.settings.organizerPlayerId="member"; state.sessions[0].organizerPlayerId="member"; syncSessionPayments(state.sessions[0])');
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("member")'), 20);
  assert.equal(run(context, 'executeConfirmedDelete(__archiveMember)'), true);
  assert.equal(run(context, 'state.settings.organizerPlayerId'), "");
  assert.equal(run(context, 'state.sessions[0].organizerPlayerId'), "member");
  assert.equal(run(context, 'playerSessionRoleCoveredAmount("member")'), 20);
  assert.equal(run(context, 'playerBalance("member")'), 0);
});

test("removed player structured cloud save and reload retain identity and historical group coverage", async () => {
  const context = settledPlayerTestContext();
  run(context, 'recordPlayerAdvance("payer",40); executeConfirmedDelete(__archiveMember)');
  let writes = [];
  context.fetch = async (url, request = {}) => {
    if (url.includes('/auditLogs?')) return jsonResponse(200, structuredAuditLogsList([]));
    writes = JSON.parse(request.body).writes;
    return jsonResponse(200, {writeResults:[{updateTime:"2026-09-06T04:00:00.000000Z"}]});
  };
  await run(context, 'saveCloudState(state)');
  assert.ok(writes.some(write=>write.update?.name.endsWith('/archivedPlayers/member')));
  assert.ok(!writes.some(write=>write.update?.name.endsWith('/players/member')));
  const saved = jsonValue(context, 'state');
  const loaded = createAppContext();
  loaded.fetch = structuredFetchForState(saved);
  await run(loaded, 'loadCloudState().then(value => {state=value})');
  assert.equal(run(loaded, 'getPlayer("member").archivedAt'), saved.players.find(p=>p.id==="member").archivedAt);
  assert.equal(run(loaded, 'playerIsSelectable(getPlayer("member"))'), false);
  assert.equal(run(loaded, 'playerBalance("member")'), 0);
  assert.equal(run(loaded, 'playerRemainingAdvance("payer")'), 0);
  assert.deepEqual(jsonValue(loaded, 'getPaymentGroup("group").playerIds'), ["payer","member"]);
});

test("activity selection updates exact ids in place without page render or scroll replacement", () => {
  const context = createAppContext();
  setAppState(context, baseFixture({players:[player("a","Alpha"),player("b","Beta"),player("c","Charlie")]}));
  run(context, 'activityDraft=createActivityDraft(); render=()=>{throw new Error("Unexpected full page redraw")};');
  const rows = ["a","b","c"].map(id=>({dataset:{player:id},setAttribute(name,value){this[name]=value;}}));
  const count = {textContent:""};
  const list = {scrollTop:50,innerHTML:""};
  const picker = {querySelectorAll:()=>rows,querySelector:selector=>selector.includes("selected-count")?count:list};
  context.document.querySelector = selector => selector.includes("activity-players-modal-title") ? picker : null;
  for (const id of ["c","a","c","b"]) {
    context.__tap = {dataset:{action:"activity-toggle-player",player:id}};
    run(context, 'handleClick({target:{matches:()=>false,closest:selector=>selector==="[data-action]"?__tap:null}})');
  }
  assert.deepEqual(jsonValue(context, 'activityDraft.playerIds'), ["a","b"]);
  assert.deepEqual(rows.map(row=>row["aria-pressed"]), ["true","true","false"]);
  assert.equal(count.textContent, "2 selected");
  assert.equal(list.scrollTop, 50);
  assert.match(list.innerHTML, /1\. Alpha/);
  assert.match(list.innerHTML, /2\. Beta/);
  const html = run(context, 'renderActivityPlayersModal()');
  assert.equal((html.match(/data-action="activity-toggle-player"/g)||[]).length, 3);
});

test("native activity selectors do not schedule keyboard-driven scrolling", () => {
  const context = createAppContext();
  for (const name of ["MODAL_TEXT_CONTROL_SELECTOR", "PAGE_TEXT_CONTROL_SELECTOR"]) {
    const selector = run(context, name);
    assert.doesNotMatch(selector, /(?:modal-card|main-content) select/);
    for (const type of ["radio","checkbox","date","time","file","range"]) assert.ok(selector.includes(`:not([type='${type}'])`));
  }
  context.__nativeControl = {matches:()=>false};
  run(context, 'handleKeyboardControlFocusIn({target:__nativeControl})');
  assert.equal(run(context, 'keyboardFocusScrollTimers.size'), 0);
});

test("app shell version is consistent with the configured technical build", () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const config = fs.readFileSync(path.join(ROOT, "js", "config.js"), "utf8");
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  const version = packageJson.appVersion || packageJson.version;
  const cacheMatch = sw.match(/CACHE_NAME\s*=\s*"ad-smashers-manager-v([^"]+)"/);
  const appVersionMatch = config.match(/APP_VERSION\s*=\s*"([^"]+)"/);
  assert.ok(cacheMatch, "service worker cache name should include release version");
  assert.ok(appVersionMatch, "config should expose the app release version");

  const indexVersions = [...indexHtml.matchAll(/\?v=([^"']+)/g)].map((match) => decodeURIComponent(match[1]));
  const swVersions = [...sw.matchAll(/\?v=([^"']+)/g)].map((match) => decodeURIComponent(match[1]));
  assert.ok(indexVersions.length > 0, "index.html should version every app asset");
  assert.ok(swVersions.length > 0, "service worker should version every cached app asset");
  assert.equal(cacheMatch[1], version, "service worker cache version should match package.json appVersion");
  assert.equal(appVersionMatch[1], version, "config app version should match package.json appVersion");
  assert.equal(manifest.version, version, "manifest version should match package.json appVersion");
  assert.ok(indexVersions.every((item) => item === version), "index.html asset versions should match package.json appVersion");
  assert.ok(swVersions.every((item) => item === version), "service worker asset versions should match package.json appVersion");
});

test("manual update check clears every app cache and notifies the service worker", async () => {
  const context = createAppContext();
  const deletedCaches = [];
  const serviceWorkerMessages = [];
  const cacheApi = {
    async keys() {
      return ["ad-smashers-manager-v0.9.0", "ad-smashers-manager-v1.0.0-beta.1", "other-runtime-cache"];
    },
    async delete(cacheName) {
      deletedCaches.push(cacheName);
      return true;
    }
  };
  context.caches = cacheApi;
  context.window.caches = cacheApi;
  context.navigator.serviceWorker = {
    async getRegistration() {
      return {
        active: {
          postMessage(message) {
            serviceWorkerMessages.push(JSON.parse(JSON.stringify(message)));
          }
        }
      };
    }
  };

  await run(context, "clearAppShellCaches()");

  assert.deepEqual(deletedCaches.sort(), ["ad-smashers-manager-v0.9.0", "ad-smashers-manager-v1.0.0-beta.1", "other-runtime-cache"].sort());
  assert.deepEqual(serviceWorkerMessages, [{ type: "CLEAR_CACHES" }]);
});

test("cloud load records Firestore document version metadata", async () => {
  const context = createAppContext();
  const cloudState = baseFixture({ players: [player("p1", "Cloud Player")] });
  context.fetch = structuredFetchForState(cloudState, 7, "2026-07-03T04:00:00.000000Z");

  await run(context, "loadCloudState()");

  assert.equal(run(context, "cloudStateExists"), true);
  assert.equal(run(context, "cloudStateVersion"), 7);
  assert.equal(run(context, "cloudStateUpdateTime"), "2026-07-03T04:00:00.000000Z");
  assert.equal(run(context, "cloudStateRemoteUpdatedAtMs"), Date.parse("2026-07-03T04:00:00.000000Z"));
  assert.equal(run(context, "cloudStateClientId"), "");
  assert.equal(run(context, "cloudSaveConflict"), false);
});

test("pending local cloud state survives refresh before debounced save", async () => {
  const context = createAppContext();
  const cloudSessionDate = isoDateFromToday(6);
  const pendingSessionDate = isoDateFromToday(7);
  const cloudState = baseFixture({
    sessions: [baseSession({ id: "session-cloud", date: cloudSessionDate, stage: "Draft" })]
  });
  const pendingState = baseFixture({
    sessions: [baseSession({ id: "session-local", date: pendingSessionDate, stage: "Poll Live" })]
  });
  setCloudBaseState(context, cloudState);
  setAppState(context, pendingState);
  run(
    context,
    `
      cloudStateVersion = 7;
      cloudStateUpdateTime = "2026-07-03T04:00:00.000000Z";
      persistPendingCloudState(state);
      state = emptyState();
    `
  );
  context.fetch = structuredFetchForState(cloudState, 7, "2026-07-03T04:00:00.000000Z");

  const loaded = await run(context, "loadCloudState()");

  assert.deepEqual(Array.from(loaded.sessions, (item) => item.id), ["session-local"]);
  assert.equal(loaded.sessions[0].stage, "Poll Live");
  assert.equal(run(context, "cloudStateNeedsMigrationSave"), true);
  assert.ok(context.localStorage.getItem("ad-smashers-pending-cloud-state-v1"));
});

test("pending cloud restore tolerates null change journals from older saves", async () => {
  const context = createAppContext();
  const cloudSessionDate = isoDateFromToday(6);
  const pendingSessionDate = isoDateFromToday(7);
  const cloudState = baseFixture({
    sessions: [baseSession({ id: "session-cloud", date: cloudSessionDate, stage: "Draft" })]
  });
  const pendingState = baseFixture({
    sessions: [baseSession({ id: "session-local", date: pendingSessionDate, stage: "Poll Live" })]
  });
  context.localStorage.setItem(
    "ad-smashers-pending-cloud-state-v1",
    JSON.stringify({
      appVersion: "1.0.83",
      schemaVersion: 1,
      savedAt: "2026-07-03T04:01:00.000Z",
      savedAtMs: Date.parse("2026-07-03T04:01:00.000Z"),
      baseVersion: 7,
      baseUpdateTime: "2026-07-03T04:00:00.000000Z",
      clientId: "client-local",
      userId: "test-uid",
      email: "admin@adsmashers.app",
      changes: null,
      state: pendingState
    })
  );
  context.fetch = structuredFetchForState(cloudState, 7, "2026-07-03T04:00:00.000000Z");

  const loaded = await run(context, "loadCloudState()");

  assert.deepEqual(Array.from(loaded.sessions, (item) => item.id), ["session-local"]);
  assert.equal(loaded.sessions[0].stage, "Poll Live");
  assert.equal(run(context, "pendingCloudChangesHaveEntries(null)"), false);
  assert.equal(run(context, "patchHasEntries(null)"), false);
  assert.equal(run(context, "cloudStateNeedsMigrationSave"), true);
});

test("pending local change journal replays over newer cloud data from another device", async () => {
  const context = createAppContext();
  const raceDate = isoDateFromToday(7);
  const baseCloudState = baseFixture({
    players: [player("p1", "Original Player")],
    sessions: [baseSession({ id: "session-race", date: raceDate, stage: "Payment Collection" })]
  });
  const newerCloudState = baseFixture({
    players: [player("p1", "Original Player"), player("p2", "Other Device Player")],
    sessions: [baseSession({ id: "session-race", date: raceDate, stage: "Completed" })]
  });
  const pendingState = baseFixture({
    players: [{ ...player("p1", "Locally Renamed Player"), phone: "12345" }],
    sessions: [baseSession({ id: "session-race", date: raceDate, stage: "Payment Collection", waterCost: 12 })]
  });
  setCloudBaseState(context, baseCloudState);
  setAppState(context, pendingState);
  run(
    context,
    `
      cloudStateVersion = 7;
      cloudStateUpdateTime = "2026-07-03T04:00:00.000000Z";
      persistPendingCloudState(state);
      state = emptyState();
    `
  );
  context.fetch = structuredFetchForState(newerCloudState, 8, "2026-07-03T04:05:00.000000Z");

  const loaded = await run(context, "loadCloudState()");

  assert.deepEqual(Array.from(loaded.players, (item) => item.id), ["p1", "p2"]);
  assert.equal(loaded.players.find((item) => item.id === "p1").name, "Locally Renamed Player");
  assert.equal(loaded.players.find((item) => item.id === "p1").phone, "12345");
  assert.equal(loaded.players.find((item) => item.id === "p2").name, "Other Device Player");
  assert.equal(loaded.sessions[0].stage, "Completed");
  assert.equal(loaded.sessions[0].waterCost, 12);
  assert.equal(run(context, "cloudStateNeedsMigrationSave"), true);
  assert.ok(context.localStorage.getItem("ad-smashers-pending-cloud-state-v1"));
  assert.equal(run(context, "lastCloudSaveError"), "");
});

test("same-device pending payment survives refresh after an older save advanced cloud version", async () => {
  const context = createAppContext();
  const p1 = player("p1", "Paid Player");
  const sessionWithPayment = (status, paidAmount) =>
    baseSession({
      id: "session-payment-race",
      date: "2026-07-10",
      stage: "Payment Collection",
      attendanceManual: true,
      attendedPlayerIds: ["p1"],
      manualAttendedPlayerIds: ["p1"],
      payments: {
        p1: {
          playerId: "p1",
          amount: 20,
          method: "Bank",
          status,
          paidAmount,
          paidDate: paidAmount > 0 ? "2026-07-05" : "",
          advanceAmount: 0
        }
      }
    });
  const olderCloudState = baseFixture({
    players: [p1],
    sessions: [sessionWithPayment("Pending", 0)]
  });
  const newerPendingState = baseFixture({
    players: [p1],
    sessions: [sessionWithPayment("Paid", 20)]
  });

  setCloudBaseState(context, olderCloudState);
  setAppState(context, newerPendingState);
  run(
    context,
    `
      cloudClientId = "client-same-device";
      cloudStateVersion = 7;
      cloudStateUpdateTime = "2026-07-03T04:00:00.000000Z";
      persistPendingCloudState(state);
      state = emptyState();
    `
  );
  context.fetch = structuredFetchForState(
    olderCloudState,
    8,
    "2026-07-03T04:05:00.000000Z",
    { clientId: "client-same-device", saveId: "older-save" }
  );

  const loaded = await run(context, "loadCloudState()");

  assert.equal(loaded.sessions[0].payments.p1.status, "Paid");
  assert.equal(loaded.sessions[0].payments.p1.paidAmount, 20);
  assert.equal(run(context, "cloudStateVersion"), 8);
  assert.equal(run(context, "cloudStateClientId"), "client-same-device");
  assert.equal(run(context, "cloudStateNeedsMigrationSave"), true);
  assert.equal(run(context, "lastCloudSaveError"), "");
  assert.ok(context.localStorage.getItem("ad-smashers-pending-cloud-state-v1"));
});

test("successful cloud save clears saved pending local state", async () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ sessions: [baseSession({ id: "session-saved" })] }));
  run(
    context,
    `
      cloudStateExists = true;
      cloudStateVersion = 7;
      cloudStateUpdateTime = "2026-07-03T04:00:00.000000Z";
      persistPendingCloudState(state);
    `
  );
  context.fetch = async (url, request = {}) => {
    if (url.includes("/documents/adSmashers/main/auditLogs?pageSize=300")) {
      return jsonResponse(200, structuredAuditLogsList([]));
    }
    return jsonResponse(200, {
      writeResults: [{ updateTime: "2026-07-03T04:05:00.000000Z" }],
      commitTime: "2026-07-03T04:05:00.000000Z"
    });
  };

  await run(context, "saveCloudState(state)");

  assert.equal(context.localStorage.getItem("ad-smashers-pending-cloud-state-v1"), null);
});

test("owner sign in seeds an RBAC owner membership", async () => {
  const context = createAppContext();
  let memberReadCount = 0;
  let commitBody = null;
  context.fetch = async (url, request = {}) => {
    if (url.includes("/accounts:signInWithPassword")) {
      return jsonResponse(200, {
        idToken: "owner-token",
        refreshToken: "owner-refresh",
        localId: "owner-uid",
        email: "admin@adsmashers.app",
        expiresIn: "3600"
      });
    }
    if (url.endsWith("/documents/adSmashers/main/members/owner-uid")) {
      memberReadCount += 1;
      if (memberReadCount === 1) {
        return jsonResponse(404, { error: { status: "NOT_FOUND" } });
      }
      return jsonResponse(
        200,
        firestoreDocument("projects/home-kaish/databases/(default)/documents/adSmashers/main/members/owner-uid", {
          uid: "owner-uid",
          email: "admin@adsmashers.app",
          role: "owner",
          status: "active",
          permissions: { manageMembers: true }
        })
      );
    }
    if (url.endsWith("/documents:commit")) {
      commitBody = JSON.parse(request.body);
      return jsonResponse(200, {
        writeResults: [{ updateTime: "2026-07-03T05:00:00.000000Z" }],
        commitTime: "2026-07-03T05:00:00.000000Z"
      });
    }
    return jsonResponse(404, { error: { status: "NOT_FOUND" } });
  };

  await run(context, 'signInToFirebase("admin@adsmashers.app", "secret")');

  const memberWrite = commitBody.writes[0].update;
  assert.equal(memberWrite.name, "projects/home-kaish/databases/(default)/documents/adSmashers/main/members/owner-uid");
  assert.equal(memberWrite.fields.email.stringValue, "admin@adsmashers.app");
  assert.equal(memberWrite.fields.role.stringValue, "owner");
  assert.equal(memberWrite.fields.status.stringValue, "active");
  assert.equal(memberWrite.fields.permissions.mapValue.fields.manageMembers.booleanValue, true);
  assert.equal(run(context, "currentUserRole"), "owner");
});

test("restored owner sessions do not wait for RBAC membership refresh", async () => {
  const context = createAppContext();
  const session = {
    idToken: "restored-token",
    refreshToken: "owner-refresh",
    localId: "owner-uid",
    email: "admin@adsmashers.app",
    expiresAt: Date.now() + 3600000
  };
  context.localStorage.setItem("ad-smashers-firebase-auth-v1", JSON.stringify(session));
  run(context, 'currentUser = null; currentUserMembership = null; currentUserRole = "";');
  let memberRequested = false;
  context.fetch = async (url) => {
    if (url.endsWith("/documents/adSmashers/main/members/owner-uid")) {
      memberRequested = true;
      return new Promise(() => {});
    }
    return jsonResponse(404, { error: { status: "NOT_FOUND" } });
  };

  const restored = await run(context, "restoreFirebaseAuthSession()");

  assert.equal(restored.email, "admin@adsmashers.app");
  assert.equal(run(context, "currentUserRole"), "owner");
  assert.equal(memberRequested, true);
});

test("current owner membership is reused without another Firestore write", async () => {
  const context = createAppContext();
  let commitCalled = false;
  context.fetch = async (url) => {
    if (url.endsWith("/documents/adSmashers/main/members/test-uid")) {
      return jsonResponse(
        200,
        firestoreDocument("projects/home-kaish/databases/(default)/documents/adSmashers/main/members/test-uid", {
          uid: "test-uid",
          email: "admin@adsmashers.app",
          role: "owner",
          status: "active",
          permissions: {
            manageMembers: true,
            manageSettings: true,
            manageSessions: true,
            managePayments: true,
            manageDirectories: true,
            viewReports: true
          },
          createdAt: "2026-07-03T04:00:00.000Z",
          updatedAt: "2026-07-03T04:00:00.000Z",
          updatedBy: "admin@adsmashers.app"
        })
      );
    }
    if (url.endsWith("/documents:commit")) {
      commitCalled = true;
      return jsonResponse(200, { writeResults: [], commitTime: "2026-07-03T04:01:00.000000Z" });
    }
    return jsonResponse(404, { error: { status: "NOT_FOUND" } });
  };

  await run(context, 'prepareAdSmashersAccess("test-token")');

  assert.equal(commitCalled, false);
  assert.equal(run(context, "currentUserRole"), "owner");
});

test("Firestore RBAC rules include owner bootstrap and member-gated access", () => {
  const rules = fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8");

  assert.match(rules, /request\.auth\.token\.email == "admin@adsmashers\.app"/);
  assert.match(rules, /adSmashers\/main\/members\/\$\(request\.auth\.uid\)/);
  assert.match(rules, /hasAdSmashersRole\("owner"\)/);
  assert.match(rules, /collection != "members" && canWriteAdSmashers\(\)/);
});

test("structured cloud save deletes stale documents from every collection", async () => {
  const context = createAppContext();
  const currentPlayer = player("p1", "Current Player");
  const cloudState = baseFixture({
    groups: [{ id: "group-current", name: "Current Group", url: "https://chat.whatsapp.com/current", active: true }],
    courts: [court("court-current", "Current Court")],
    players: [currentPlayer],
    sessions: [baseSession({ id: "session-current", courtId: "court-current", payments: { p1: { status: "Paid", amount: 20, paidAmount: 20, method: "Bank" } } })],
    activities: [{ id: "activity-current", name: "Current Activity", date: isoDateFromToday(-1), totalPaid: 20, paidById: "p1", playerIds: ["p1"], shares: { p1: { amount: 20, status: "Paid" } } }],
    paymentGroups: [{ id: "payment-group-current", name: "Current Payment Group", payerId: "p1", playerIds: ["p1"], guests: [], active: true }],
    paymentTransactions: [{ id: "payment-transaction-current", type: "group-payment", date: isoDateFromToday(-1), paidById: "p1", playerIds: ["p1"], amountPaid: 20, appliedAmount: 20, advanceAmount: 0, allocations: [{ type: "session", playerId: "p1", sessionId: "session-current", amount: 20 }] }],
    advances: { p1: 10 }
  });
  const collectionMap = Object.fromEntries(
    TEST_STRUCTURED_COLLECTIONS.map((spec) => [spec.collectionId, testCollectionItemsForSpec(cloudState, spec)])
  );
  const staleByCollection = {
    groups: [{ id: "group-deleted", name: "Deleted Group", url: "https://chat.whatsapp.com/deleted", active: true }],
    archivedGroups: [{ id: "group-archived-deleted", name: "Deleted Archived Group", url: "https://chat.whatsapp.com/archived-deleted", active: false }],
    courts: [court("court-deleted", "Deleted Court")],
    players: [player("p-deleted", "Deleted Player")],
    archivedPlayers: [{ ...player("p-archived-deleted", "Deleted Archived Player"), active: false }],
    sessions: [baseSession({ id: "session-deleted", courtId: "court-current" })],
    activities: [{ id: "activity-deleted", name: "Deleted Activity", date: isoDateFromToday(-1), totalPaid: 20, paidById: "p1", playerIds: ["p1"], shares: { p1: { amount: 20, status: "Paid" } } }],
    paymentGroups: [{ id: "payment-group-deleted", name: "Deleted Payment Group", payerId: "p1", playerIds: ["p1"], guests: [], active: true }],
    archivedPaymentGroups: [{ id: "payment-group-archived-deleted", name: "Deleted Archived Payment Group", payerId: "p1", playerIds: ["p1"], guests: [], active: false }],
    paymentTransactions: [{ id: "payment-transaction-deleted", type: "group-payment", date: isoDateFromToday(-1), paidById: "p1", playerIds: ["p1"], amountPaid: 20, appliedAmount: 20, advanceAmount: 0, allocations: [{ type: "session", playerId: "p1", sessionId: "session-current", amount: 20 }] }]
  };
  context.fetch = async (url) => {
    if (url.endsWith("/documents/adSmashers/main")) {
      return jsonResponse(200, structuredWorkspaceDocument(cloudState, 7, "2026-07-03T04:00:00.000000Z"));
    }
    if (url.endsWith("/documents/adSmashers/main/settings/current")) {
      return jsonResponse(200, firestoreDocument("projects/home-kaish/databases/(default)/documents/adSmashers/main/settings/current", cloudState.settings || {}));
    }
    const collectionMatch = url.match(/\/documents\/adSmashers\/main\/([^/?]+)\?pageSize=300/);
    if (collectionMatch) {
      const collectionId = collectionMatch[1];
      if (collectionId === "advances") return jsonResponse(200, structuredAdvancesList({ ...cloudState.advances, "p-stale-advance": 30 }));
      return jsonResponse(200, structuredList(collectionId, [...(collectionMap[collectionId] || []), ...(staleByCollection[collectionId] || [])]));
    }
    return jsonResponse(404, { error: { status: "NOT_FOUND" } });
  };

  const loaded = await run(context, "loadCloudState()");
  assert.deepEqual(Array.from(loaded.players, (item) => item.id), ["p1"]);
  assert.ok(!loaded.groups.some((item) => item.id === "group-deleted"));
  assert.deepEqual(Array.from(loaded.sessions, (item) => item.id), ["session-current"]);
  assert.deepEqual(Array.from(loaded.activities, (item) => item.id), ["activity-current"]);
  assert.deepEqual(Array.from(loaded.paymentGroups, (item) => item.id), ["payment-group-current"]);
  assert.deepEqual(Array.from(loaded.paymentTransactions, (item) => item.id), ["payment-transaction-current"]);
  assert.deepEqual(Object.keys(JSON.parse(JSON.stringify(loaded.advances))), ["p1"]);

  let captured = null;
  context.fetch = async (url, request = {}) => {
    if (url.includes("/documents/adSmashers/main/auditLogs?pageSize=300")) {
      return jsonResponse(200, structuredAuditLogsList([]));
    }
    captured = JSON.parse(request.body);
    return jsonResponse(200, {
      writeResults: [{ updateTime: "2026-07-03T04:02:00.000000Z" }],
      commitTime: "2026-07-03T04:02:00.000000Z"
    });
  };
  context.__loadedState = loaded;
  await run(context, "saveCloudState(__loadedState)");

  const deletes = captured.writes.map((write) => write.delete).filter(Boolean);
  [
    "groups/group-deleted",
    "archivedGroups/group-archived-deleted",
    "courts/court-deleted",
    "players/p-deleted",
    "archivedPlayers/p-archived-deleted",
    "sessions/session-deleted",
    "activities/activity-deleted",
    "paymentGroups/payment-group-deleted",
    "archivedPaymentGroups/payment-group-archived-deleted",
    "paymentTransactions/payment-transaction-deleted",
    "advances/p-stale-advance"
  ].forEach((path) => {
    assert.ok(deletes.includes(`projects/home-kaish/databases/(default)/documents/adSmashers/main/${path}`), path);
  });
});

test("structured cloud save keeps only settings groups in the live groups collection", async () => {
  const context = createAppContext();
  const archivedPlayer = { ...player("p-archived", "Archived Player"), active: false };
  const fridayGroup = { id: "group-friday", name: "Friday Group", url: "https://chat.whatsapp.com/friday", active: true };
  const flexidayGroup = { id: "group-flexiday", name: "FlexiDay Group", url: "https://chat.whatsapp.com/flexi", active: false };
  const archivedGroup = { id: "group-automation", name: "Automation Group", url: "https://chat.whatsapp.com/automation", active: true };
  const activePaymentGroup = { id: "payment-group-active", name: "Active Payment Group", payerId: "p-active", playerIds: ["p-active"], guests: [], active: true };
  const archivedPaymentGroup = { id: "payment-group-archived", name: "Archived Payment Group", payerId: "p-active", playerIds: ["p-active"], guests: [], active: false };
  setAppState(
    context,
    baseFixture({
      groups: [fridayGroup, flexidayGroup, archivedGroup],
      players: [player("p-active", "Active Player"), archivedPlayer],
      paymentGroups: [activePaymentGroup, archivedPaymentGroup]
    })
  );
  let captured = null;
  context.fetch = async (url, request = {}) => {
    if (url.includes("/documents/adSmashers/main/auditLogs?pageSize=300")) {
      return jsonResponse(200, structuredAuditLogsList([]));
    }
    captured = JSON.parse(request.body);
    return jsonResponse(200, {
      writeResults: [{ updateTime: "2026-07-03T04:03:00.000000Z" }],
      commitTime: "2026-07-03T04:03:00.000000Z"
    });
  };

  await run(context, "saveCloudState(state)");

  const updateNames = captured.writes.map((write) => write.update?.name).filter(Boolean);
  assert.ok(updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/players/p-active"));
  assert.ok(updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/archivedPlayers/p-archived"));
  assert.ok(!updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/players/p-archived"));
  assert.ok(!updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/archivedPlayers/p-active"));
  assert.ok(updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/groups/group-friday"));
  assert.ok(updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/groups/group-flexiday"));
  assert.ok(updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/archivedGroups/group-automation"));
  assert.ok(!updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/groups/group-automation"));
  assert.ok(!updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/archivedGroups/group-friday"));
  assert.ok(!updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/archivedGroups/group-flexiday"));
  assert.ok(updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/paymentGroups/payment-group-active"));
  assert.ok(updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/archivedPaymentGroups/payment-group-archived"));
  assert.ok(!updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/paymentGroups/payment-group-archived"));
  assert.ok(!updateNames.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/archivedPaymentGroups/payment-group-active"));

  const collectionFields = captured.writes[0].update.fields.collections.mapValue.fields;
  const collectionIds = (key) => (collectionFields[key]?.arrayValue?.values || []).map((value) => value.stringValue);
  assert.deepEqual(collectionIds("players"), ["p-active"]);
  assert.deepEqual(collectionIds("archivedPlayers"), ["p-archived"]);
  assert.deepEqual(collectionIds("groups"), ["group-friday", "group-flexiday"]);
  assert.deepEqual(collectionIds("archivedGroups"), ["group-automation"]);
  assert.deepEqual(collectionIds("paymentGroups"), ["payment-group-active"]);
  assert.deepEqual(collectionIds("archivedPaymentGroups"), ["payment-group-archived"]);
});

test("cloud save commits a versioned write with update-time precondition", async () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("p1", "Saved Player")] }));
  run(
    context,
    `
      cloudStateExists = true;
      cloudStateVersion = 7;
      cloudStateUpdateTime = "2026-07-03T04:00:00.000000Z";
    `
  );
  let captured = null;
  context.fetch = async (url, request = {}) => {
    if (url.includes("/documents/adSmashers/main/auditLogs?pageSize=300")) {
      return jsonResponse(
        200,
        structuredAuditLogsList([
          { id: "audit-expired", createdAt: "2026-05-01T00:00:00.000Z", expiresAt: "2026-05-31T00:00:00.000Z" },
          { id: "audit-current", createdAt: "2999-01-01T00:00:00.000Z", expiresAt: "2999-01-31T00:00:00.000Z" }
        ])
      );
    }
    captured = { url, request, body: JSON.parse(request.body) };
    return jsonResponse(200, {
      writeResults: [{ updateTime: "2026-07-03T04:01:00.000000Z" }],
      commitTime: "2026-07-03T04:01:00.000000Z"
    });
  };

  await run(context, "saveCloudState(state)");

  assert.match(captured.url, /documents:commit$/);
  const workspaceWrite = captured.body.writes[0];
  const settingsWrite = captured.body.writes[1];
  const playerWrite = captured.body.writes.find((write) => write.update?.name.endsWith("/adSmashers/main/players/p1"));
  const auditWrite = captured.body.writes.find((write) => write.update?.name.includes("/adSmashers/main/auditLogs/"));
  assert.equal(workspaceWrite.update.name, "projects/home-kaish/databases/(default)/documents/adSmashers/main");
  assert.equal(workspaceWrite.update.fields.version.integerValue, "8");
  assert.equal(workspaceWrite.update.fields.collections.mapValue.fields.players.arrayValue.values[0].stringValue, "p1");
  assert.equal(workspaceWrite.currentDocument.updateTime, "2026-07-03T04:00:00.000000Z");
  assert.deepEqual(workspaceWrite.updateMask.fieldPaths, ["appId", "name", "schemaVersion", "minimumWriteProtocol", "version", "updatedAt", "updatedBy", "clientId", "saveId", "collections"]);
  assert.equal(settingsWrite.update.name, "projects/home-kaish/databases/(default)/documents/adSmashers/main/settings/current");
  assert.equal(playerWrite.update.fields.name.stringValue, "Saved Player");
  assert.ok(auditWrite, "save should write an audit log");
  assert.equal(auditWrite.update.fields.action.stringValue, "cloudSave");
  assert.equal(auditWrite.update.fields.writeProtocol.integerValue, "3");
  assert.equal(auditWrite.update.fields.retentionDays.integerValue, "30");
  assert.equal(auditWrite.update.fields.actor.mapValue.fields.email.stringValue, "admin@adsmashers.app");
  assert.equal(auditWrite.update.fields.actor.mapValue.fields.uid.stringValue, "test-uid");
  assert.equal(auditWrite.update.fields.actor.mapValue.fields.role.stringValue, "owner");
  assert.equal(auditWrite.update.fields.collectionCounts.mapValue.fields.players.integerValue, "1");
  assert.equal(
    Date.parse(auditWrite.update.fields.expiresAt.timestampValue) - Date.parse(auditWrite.update.fields.createdAt.timestampValue),
    30 * 24 * 60 * 60 * 1000
  );
  const deletes = captured.body.writes.map((write) => write.delete).filter(Boolean);
  assert.ok(deletes.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/auditLogs/audit-expired"));
  assert.ok(!deletes.includes("projects/home-kaish/databases/(default)/documents/adSmashers/main/auditLogs/audit-current"));
  assert.equal(run(context, "cloudStateVersion"), 8);
  assert.equal(run(context, "cloudStateUpdateTime"), "2026-07-03T04:01:00.000000Z");
});

test("an in-flight empty save cannot borrow a later load's revision and deletion list", async () => {
  const context = createAppContext();
  const healthy = baseFixture({ players: [player("p1", "Saved Player")] });
  let releaseAudit;
  let reachedAudit;
  const auditStarted = new Promise((resolve) => { reachedAudit = resolve; });
  const auditResponse = new Promise((resolve) => { releaseAudit = resolve; });
  const reads = structuredFetchForState(healthy, 1492, "2026-09-18T18:15:51.128677Z");
  const commits = [];
  context.fetch = async (url, request = {}) => {
    if (url.includes("/auditLogs?")) {
      reachedAudit();
      return auditResponse;
    }
    if (url.endsWith("documents:commit")) {
      commits.push(JSON.parse(request.body));
      return jsonResponse(200, { commitTime: "2026-09-18T18:16:07.683021Z" });
    }
    return reads(url, request);
  };
  const save = run(context, "saveCloudState(state)").catch((error) => error);
  await auditStarted;
  await run(context, "loadCloudState().then((loaded) => { state = loaded; })");
  releaseAudit(jsonResponse(200, structuredAuditLogsList([])));
  const result = await save;
  assert.equal(commits.length, 0, "must not submit version 1 with version 1492's precondition and delete all players");
  assert.ok(result.cloudStateConflict || result.cloudSaveSafety);
  assert.equal(run(context, "cloudStateVersion"), 1492);
});

test("a populated workspace cannot be replaced by an empty normal save", async () => {
  const context = createAppContext();
  const healthy = baseFixture({ players: [player("p1", "Saved Player")], sessions: [baseSession()] });
  context.fetch = structuredFetchForState(healthy, 8);
  await run(context, "loadCloudState()");
  let commits = 0;
  context.fetch = async (url) => {
    if (url.endsWith("documents:commit")) commits += 1;
    return jsonResponse(200, {});
  };
  await assert.rejects(run(context, "saveCloudState(emptyState())"), (error) => Boolean(error.cloudSaveSafety));
  assert.equal(commits, 0);
  assert.equal(run(context, "cloudStateVersion"), 8);
});

test("signing out while a save waits for audit records cancels its commit", async () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("p1", "Saved Player")] }));
  let releaseAudit;
  let reachedAudit;
  const started = new Promise((resolve) => { reachedAudit = resolve; });
  const delayed = new Promise((resolve) => { releaseAudit = resolve; });
  let commits = 0;
  context.fetch = async (url) => {
    if (url.includes("/auditLogs?")) { reachedAudit(); return delayed; }
    commits += 1;
    return jsonResponse(200, {});
  };
  const save = run(context, "saveCloudState(state)").catch((error) => error);
  await started;
  await run(context, "signOutFromFirebase()");
  releaseAudit(jsonResponse(200, {}));
  assert.equal((await save).cloudSessionChanged, true);
  assert.equal(commits, 0);
  assert.equal(run(context, "currentUser"), null);
});

test("token refresh cannot restore a signed-out user's credentials", async () => {
  const context = createAppContext();
  context.URLSearchParams = URLSearchParams;
  run(context, "currentUser.expiresAt = 0");
  let release;
  context.fetch = () => new Promise((resolve) => { release = resolve; });
  const refresh = run(context, "ensureFirebaseIdToken()").catch((error) => error);
  await run(context, "signOutFromFirebase()");
  release(jsonResponse(200, { id_token: "late-token", refresh_token: "late-refresh", user_id: "test-uid" }));
  assert.equal((await refresh).cloudSessionChanged, true);
  assert.equal(run(context, "currentUser"), null);
  assert.equal(run(context, "loadFirebaseAuthSession()"), null);
});

test("a load finishing after sign-out does not repopulate save metadata", async () => {
  const context = createAppContext();
  const healthy = baseFixture({ players: [player("p1", "Saved Player")] });
  const reads = structuredFetchForState(healthy, 12);
  let release;
  let started;
  const waiting = new Promise((resolve) => { started = resolve; });
  context.fetch = async (url, request) => {
    if (url.includes("/players?")) {
      started();
      await new Promise((resolve) => { release = resolve; });
    }
    return reads(url, request);
  };
  const loading = run(context, "loadCloudState()").catch((error) => error);
  await waiting;
  await run(context, "signOutFromFirebase()");
  release();
  assert.equal((await loading).cloudSessionChanged, true);
  assert.equal(run(context, "cloudStateVersion"), 0);
  assert.equal(run(context, "cloudStateExists"), false);
});

test("missing indexed records fail closed instead of loading a deletable partial state", async () => {
  const context = createAppContext();
  const healthy = baseFixture({ players: [player("p1", "Saved Player")] });
  const reads = structuredFetchForState(healthy, 12);
  context.fetch = async (url, request) => url.includes("/players?") ? jsonResponse(200, {}) : reads(url, request);
  await assert.rejects(run(context, "loadCloudState()"), (error) => Boolean(error.cloudSaveSafety));
  assert.equal(run(context, "cloudStateVersion"), 0);
});

test("a root change during collection reads is rejected", async () => {
  const context = createAppContext();
  const healthy = baseFixture({ players: [player("p1", "Saved Player")] });
  const reads = structuredFetchForState(healthy, 12);
  let roots = 0;
  context.fetch = async (url, request) => {
    if (url.endsWith("/documents/adSmashers/main") && ++roots === 2) {
      return jsonResponse(200, structuredWorkspaceDocument(healthy, 13, "2026-09-19T05:00:00Z"));
    }
    return reads(url, request);
  };
  await assert.rejects(run(context, "loadCloudState()"), (error) => Boolean(error.cloudStateConflict));
  assert.equal(run(context, "cloudStateVersion"), 0);
});

test("safety-blocked saves preserve the pending journal and do not schedule retries", async () => {
  const context = createAppContext();
  const healthy = baseFixture({ players: [player("p1", "Saved Player")] });
  context.fetch = structuredFetchForState(healthy, 12);
  await run(context, "loadCloudState()");
  run(context, "state = emptyState(); persistPendingCloudState(state)");
  await run(context, "flushCloudSave()");
  assert.equal(run(context, "cloudSaveConflict"), true);
  assert.equal(run(context, "cloudSavePending"), false);
  assert.equal(run(context, "cloudSaveTimer"), null);
  assert.ok(run(context, "readPendingCloudState()"));
});

test("pre-recovery pending changes are preserved separately and never replayed over restored data", async () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("old", "Old Pending Player")] }));
  run(context, "persistPendingCloudState(state); cloudStateRecoveryId = 'recovery-test'");
  context.__restored = baseFixture({ players: [player("restored", "Restored Player")] });
  const restored = run(context, "restorePendingCloudState(__restored)");
  assert.deepEqual(restored.players.map(x=>x.id), ['restored']);
  assert.equal(run(context, "readPendingCloudState()"), null);
  const retained = JSON.parse(context.localStorage.getItem('ad-smashers-pending-cloud-state-v1-before-recovery-test'));
  assert.equal(retained.state.players[0].id, 'old');
});

test("post-recovery pending changes remain replayable on the same recovered baseline", async () => {
  const context = createAppContext();
  run(context, "cloudStateRecoveryId = 'recovery-test'");
  setAppState(context, baseFixture({ players: [player("new", "New Pending Player")] }));
  run(context, "persistPendingCloudState(state)");
  context.__restored = baseFixture({ players: [player("restored", "Restored Player")] });
  const restored = run(context, "restorePendingCloudState(__restored)");
  assert.ok(restored.players.some(x=>x.id === 'new'));
  assert.ok(run(context, "readPendingCloudState()"));
});

test("cloud save rejects oversized commits before any partial write", async () => {
  const context = createAppContext();
  let fetchCount = 0;
  context.fetch = async () => {
    fetchCount += 1;
    return jsonResponse(200, {});
  };
  context.__oversizedWrites = Array.from({ length: 501 }, (_, index) => ({
    delete: `projects/home-kaish/databases/(default)/documents/adSmashers/main/test/${index}`
  }));

  let error = null;
  try {
    await run(context, 'commitFirestoreWrites("test-token", __oversizedWrites)');
  } catch (caught) {
    error = caught;
  }

  assert.ok(error);
  assert.match(error.message, /atomic limit is 500/);
  assert.match(error.message, /No data was written/);
  assert.equal(fetchCount, 0);
});

test("first cloud save creates the structured workspace only when it does not exist", async () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("p1", "First Save")] }));
  let captured = null;
  context.fetch = async (url, request = {}) => {
    if (url.includes("/documents/adSmashers/main/auditLogs?pageSize=300")) {
      return jsonResponse(200, structuredAuditLogsList([]));
    }
    captured = JSON.parse(request.body);
    return jsonResponse(200, {
      writeResults: [{ updateTime: "2026-07-03T04:02:00.000000Z" }],
      commitTime: "2026-07-03T04:02:00.000000Z"
    });
  };

  await run(context, "saveCloudState(state)");

  assert.deepEqual(captured.writes[0].currentDocument, { exists: false });
  assert.equal(captured.writes[0].update.fields.version.integerValue, "1");
  assert.equal(captured.writes[0].update.name, "projects/home-kaish/databases/(default)/documents/adSmashers/main");
  assert.equal(run(context, "cloudStateExists"), true);
  assert.equal(run(context, "cloudStateVersion"), 1);
});

test("cloud load falls back to the legacy state document and marks it for migration", async () => {
  const context = createAppContext();
  const legacyState = baseFixture({ players: [player("p1", "Legacy Player")] });
  context.fetch = async (url) => {
    if (url.endsWith("/documents/adSmashers/main")) {
      return jsonResponse(404, { error: { status: "NOT_FOUND" } });
    }
    if (url.endsWith("/documents/adSmashers/state")) {
      return jsonResponse(200, firestoreStateDocument(legacyState, 3, "2026-07-03T03:00:00.000000Z"));
    }
    return jsonResponse(404, { error: { status: "NOT_FOUND" } });
  };

  const loaded = await run(context, "loadCloudState()");

  assert.equal(loaded.players[0].name, "Legacy Player");
  assert.equal(run(context, "cloudStateExists"), false);
  assert.equal(run(context, "cloudStateVersion"), 3);
  assert.equal(run(context, "cloudStateNeedsMigrationSave"), true);
});

function installQuotaTestWriter(context, audits = []) {
  const calls = { auditReads: 0, commits: [] };
  context.fetch = async (url, request = {}) => {
    if (url.includes("/auditLogs?")) {
      calls.auditReads += 1;
      return jsonResponse(200, structuredAuditLogsList(audits));
    }
    assert.ok(url.endsWith("documents:commit"), url);
    calls.commits.push(JSON.parse(request.body));
    return jsonResponse(200, { writeResults: [{ updateTime: `2026-10-24T04:00:${String(calls.commits.length).padStart(2, "0")}Z` }] });
  };
  return calls;
}

test("an unchanged workspace save makes no network requests or audit entries", async () => {
  const context = createAppContext();
  const fixture = baseFixture({ players: [player("p1", "Unchanged")] });
  context.fetch = structuredFetchForState(fixture, 8);
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  run(context, "persistPendingCloudState(state)");
  const calls = installQuotaTestWriter(context);
  await run(context, "saveCloudState(state)");
  assert.equal(calls.auditReads, 0);
  assert.equal(calls.commits.length, 0);
  assert.equal(run(context, "cloudStateVersion"), 8);
  assert.equal(run(context, "readPendingCloudState()"), null);
});

test("editing one player writes only that player, the versioned root and its audit", async () => {
  const context = createAppContext();
  const fixture = baseFixture({ players: [player("p1", "First"), player("p2", "Second")], sessions: [baseSession()] });
  context.fetch = structuredFetchForState(fixture, 8, "2026-10-24T03:00:00Z");
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  run(context, 'state.players[0].name = "Edited"; persistPendingCloudState(state)');
  const calls = installQuotaTestWriter(context);
  await run(context, "saveCloudState(state)");
  assert.equal(calls.auditReads, 1);
  assert.equal(calls.commits[0].writes.length, 3);
  assert.equal(calls.commits[0].writes[0].currentDocument.updateTime, "2026-10-24T03:00:00Z");
  assert.ok(calls.commits[0].writes.some(write => write.update?.name.endsWith("/players/p1")));
  assert.ok(calls.commits[0].writes.some(write => write.update?.name.includes("/auditLogs/")));
  assert.equal(run(context, "cloudStateVersion"), 9);
  assert.equal(run(context, "readPendingCloudState()"), null);
  run(context, 'state.players[1].name = "Second edit"');
  await run(context, "saveCloudState(state)");
  assert.equal(calls.auditReads, 1, "reuse audit records between edits");
  assert.equal(calls.commits[1].writes.length, 3);
  assert.ok(calls.commits[1].writes.some(write => write.update?.name.endsWith("/players/p2")));
  assert.ok(!calls.commits[1].writes.some(write => write.update?.name.endsWith("/players/p1")));
});

test("delta saves retain settings, archive moves, deletions and advance changes", async () => {
  const context = createAppContext();
  const fixture = baseFixture({ players: [player("p1", "Archive"), player("p2", "Delete"), player("p3", "Keep")], advances: { p1: 10, p2: 20, p3: 30 } });
  context.fetch = structuredFetchForState(fixture, 8);
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  run(context, 'state.players[0].active = false; state.players = state.players.filter(p => p.id !== "p2"); state.settings.clubName = "Edited club"; state.advances.p1 = 15; delete state.advances.p2; state.players.push({ ...state.players[1], id: "p4", name: "New" })');
  const calls = installQuotaTestWriter(context);
  await run(context, "saveCloudState(state)");
  const writes = calls.commits[0].writes;
  const updated = writes.flatMap(write => write.update ? [write.update.name.split("/adSmashers/main/")[1]] : []);
  const deleted = writes.flatMap(write => write.delete ? [write.delete.split("/adSmashers/main/")[1]] : []);
  for (const name of ["settings/current", "archivedPlayers/p1", "players/p4", "advances/p1"]) assert.ok(updated.includes(name), name);
  for (const name of ["players/p1", "players/p2", "advances/p2"]) assert.ok(deleted.includes(name), name);
  for (const name of ["players/p3", "advances/p3"]) assert.ok(!updated.includes(name), name);
});

test("delta save preserves a pending edit made while the first save is in flight", async () => {
  const context = createAppContext();
  installFakeDate(context, "2026-10-24T04:00:00Z");
  const fixture = baseFixture({ players: [player("p1", "First"), player("p2", "Second")] });
  context.fetch = structuredFetchForState(fixture, 8);
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  let release;
  let started;
  const waiting = new Promise(resolve => { started = resolve; });
  context.fetch = async (url) => {
    if (url.includes("/auditLogs?")) { started(); return new Promise(resolve => { release = resolve; }); }
    return jsonResponse(200, { commitTime: "2026-10-24T04:00:01Z" });
  };
  run(context, 'state.players[0].name = "First edit"; persistPendingCloudState(state)');
  const saving = run(context, "saveCloudState(state)");
  await waiting;
  run(context, 'state.players[1].name = "Later edit"; persistPendingCloudState(state)');
  release(jsonResponse(200, structuredAuditLogsList([])));
  await saving;
  assert.ok(run(context, "readPendingCloudState()"));
  assert.equal(run(context, "cloudStateBaseSnapshot.players[1].name"), "Second");
  const calls = installQuotaTestWriter(context);
  await run(context, "saveCloudState(state)");
  assert.equal(calls.commits[0].writes.length, 3);
  assert.ok(calls.commits[0].writes.some(write => write.update?.name.endsWith("/players/p2")));
});

test("audit cache refreshes after one hour and never crosses a sign-out boundary", async () => {
  const context = createAppContext();
  const calls = installQuotaTestWriter(context);
  await run(context, 'loadCloudSaveAuditLogs("test", captureCloudSession())');
  await run(context, 'loadCloudSaveAuditLogs("test", captureCloudSession())');
  assert.equal(calls.auditReads, 1);
  run(context, "cloudSaveAuditCache.fetchedAt -= AUDIT_LOG_REFRESH_MS");
  await run(context, 'loadCloudSaveAuditLogs("test", captureCloudSession())');
  assert.equal(calls.auditReads, 2);
  await run(context, "signOutFromFirebase()");
  assert.equal(run(context, "cloudSaveAuditCache"), null);
});

test("expired audit pruning is bounded and does not repeat successful deletes", async () => {
  const context = createAppContext();
  const fixture = baseFixture({ players: [player("p1", "Player")] });
  context.fetch = structuredFetchForState(fixture, 8);
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  const calls = installQuotaTestWriter(context, Array.from({ length: 510 }, (_, i) => ({ id: `expired-${i}`, createdAt: "2020-01-01", expiresAt: "2020-02-01" })));
  run(context, 'state.players[0].name = "First edit"');
  await run(context, "saveCloudState(state)");
  assert.equal(calls.commits[0].writes.length, 500);
  assert.equal(calls.commits[0].writes.filter(write => write.delete).length, 497);
  run(context, 'state.players[0].name = "Next edit"');
  await run(context, "saveCloudState(state)");
  assert.equal(calls.auditReads, 1);
  assert.equal(calls.commits[1].writes.filter(write => write.delete).length, 13);
  assert.equal(run(context, "cloudSaveAuditCache.documents.length"), 0);
});

test("quota failures pause retries, retain pending edits and recover after a successful load", async () => {
  for (const failureAt of ["audit", "commit"]) {
    const context = createAppContext();
    const fixture = baseFixture({ players: [player("p1", "Before")] });
    context.fetch = structuredFetchForState(fixture, 8);
    await run(context, "loadCloudState().then(loaded => { state = loaded; })");
    run(context, 'state.players[0].name = "Pending edit"; persistPendingCloudState(state)');
    let requests = 0;
    context.fetch = async (url) => {
      requests += 1;
      if (failureAt === "commit" && url.includes("/auditLogs?")) return jsonResponse(200, structuredAuditLogsList([]));
      return jsonResponse(429, { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded." } });
    };
    await run(context, "flushCloudSave()");
    assert.equal(run(context, "cloudSaveQuotaExceeded"), true);
    assert.equal(run(context, "cloudSaveTimer"), null);
    assert.equal(run(context, "cloudSavePending"), false);
    assert.equal(run(context, "cloudStateVersion"), 8);
    assert.ok(run(context, "readPendingCloudState()"));
    assert.equal(run(context, "cloudLoadFailed"), true);
    const before = requests;
    run(context, "saveState()");
    await run(context, "flushCloudSave()");
    assert.equal(requests, before, "do not hammer exhausted services");
    context.fetch = structuredFetchForState(fixture, 8);
    await run(context, "loadCloudState().then(loaded => { state = loaded; })");
    assert.equal(run(context, "cloudSaveQuotaExceeded"), false);
    assert.equal(run(context, "state.players[0].name"), "Pending edit");
    const calls = installQuotaTestWriter(context);
    await run(context, "flushCloudSave()");
    assert.equal(calls.commits[0].writes.length, 3);
    assert.equal(run(context, "readPendingCloudState()"), null);
  }
});

test("quota exhaustion during conflict recovery retains the quota classification", async () => {
  const context = createAppContext();
  const fixture = baseFixture({ players: [player("p1", "Before")] });
  context.fetch = structuredFetchForState(fixture, 8);
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  run(context, 'state.players[0].name = "Pending"; persistPendingCloudState(state)');
  context.fetch = async (url) => {
    if (url.includes("/auditLogs?")) return jsonResponse(200, structuredAuditLogsList([]));
    if (url.endsWith("documents:commit")) return jsonResponse(409, { error: { status: "ABORTED" } });
    return jsonResponse(429, { error: { status: "RESOURCE_EXHAUSTED" } });
  };
  await run(context, "flushCloudSave()");
  assert.equal(run(context, "cloudSaveQuotaExceeded"), true);
  assert.equal(run(context, "cloudSaveTimer"), null);
  assert.equal(run(context, "cloudSaveConflict"), false);
  assert.ok(run(context, "readPendingCloudState()"));
});

function installSyncClock(context) {
  let now = Date.now();
  let id = 0;
  const timers = new Map();
  context.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  context.setTimeout = (callback, delay = 0) => {
    timers.set(++id, { callback, at: now + delay });
    return id;
  };
  context.clearTimeout = timer => timers.delete(timer);
  return {
    timers,
    now: () => now,
    async advance(ms) {
      const until = now + ms;
      for (let count = 0; count < 100; count += 1) {
        const next = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) { now = until; return; }
        timers.delete(next[0]);
        now = next[1].at;
        await next[1].callback();
      }
      assert.fail("Unexpected unbounded timer loop");
    }
  };
}

async function retryTestContext() {
  const context = createAppContext();
  const fixture = baseFixture({ players: [player("p1", "Before")] });
  context.fetch = structuredFetchForState(fixture, 8);
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  run(context, 'state.players[0].name = "Pending"; persistPendingCloudState(state); render = () => {}');
  const clock = installSyncClock(context);
  return { context, fixture, clock };
}

test("temporary failures stop after three saves with 5s and 15s backoff despite edits or immediate-save calls", async () => {
  for (const status of [408, 500, 502, 503, 504, "network"]) {
    const { context, clock } = await retryTestContext();
    const attempts = [];
    context.fetch = async () => {
      attempts.push(clock.now());
      if (status === "network") throw new TypeError("Failed to fetch");
      return jsonResponse(status, { error: { status: "UNAVAILABLE" } });
    };
    await run(context, "flushCloudSave()");
    assert.equal(attempts.length, 1);
    const scheduled = run(context, "cloudSaveTimer");
    run(context, 'state.players[0].notes = "Newer edit during backoff"; saveState(); queueCloudSave(0)');
    await run(context, "flushCloudSave()");
    await assert.rejects(run(context, "saveStateNow()"));
    assert.equal(run(context, "cloudSaveTimer"), scheduled);
    await clock.advance(4999);
    assert.equal(attempts.length, 1);
    await clock.advance(1);
    assert.equal(attempts.length, 2);
    await clock.advance(14999);
    assert.equal(attempts.length, 2);
    await clock.advance(1);
    assert.equal(attempts.length, 3);
    assert.deepEqual(attempts.map(time => time - attempts[0]), [0, 5000, 20000]);
    assert.equal(run(context, "cloudSavePaused"), true);
    assert.equal(run(context, "cloudSaveAttemptCount"), 3);
    assert.equal(run(context, "lastCloudSaveError"), run(context, "SAVE_PAUSED_MESSAGE"));
    run(context, "saveState(); queueCloudSave(0)");
    await run(context, "flushCloudSave()");
    await clock.advance(86400000);
    assert.equal(attempts.length, 3, "no background retries after exhaustion");
    assert.equal(clock.timers.size, 0);
    assert.equal(run(context, 'readPendingCloudState().state.players[0].notes'), "Newer edit during backoff");
  }
});

test("quota and permanent HTTP errors never retry automatically", async () => {
  for (const status of [400, 401, 403, 422, 429, 501]) {
    const { context, clock } = await retryTestContext();
    let attempts = 0;
    context.fetch = async () => { attempts += 1; return jsonResponse(status, { error: { message: "Internal service detail" } }); };
    await run(context, "flushCloudSave()");
    run(context, "saveState(); queueCloudSave(0)");
    await run(context, "flushCloudSave()");
    await clock.advance(60000);
    assert.equal(attempts, 1, String(status));
    assert.equal(run(context, "cloudSavePaused"), true);
    assert.equal(clock.timers.size, 0);
    assert.ok(run(context, "readPendingCloudState()"));
  }
});

test("invalid response JSON and programming errors do not trigger retries", async () => {
  for (const programmingError of [false, true]) {
    const { context, clock } = await retryTestContext();
    if (programmingError) run(context, 'saveCloudState = async () => { throw new TypeError("bad application state"); }');
    else context.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("bad response"); } });
    await run(context, "flushCloudSave()");
    await clock.advance(60000);
    assert.equal(run(context, "cloudSaveAttemptCount"), 1);
    assert.equal(run(context, "cloudSavePaused"), true);
    assert.equal(clock.timers.size, 0);
  }
});

test("successful retry resets the budget and saves the latest edit once", async () => {
  const { context, clock } = await retryTestContext();
  const calls = installQuotaTestWriter(context);
  const writer = context.fetch;
  let attempts = 0;
  context.fetch = async (...args) => ++attempts === 1 ? jsonResponse(503, {}) : writer(...args);
  await run(context, "flushCloudSave()");
  run(context, 'state.players[0].notes = "Latest note"; saveState()');
  await clock.advance(5000);
  assert.equal(calls.commits.length, 1);
  assert.equal(calls.commits[0].writes.find(write => write.update?.name.endsWith("/players/p1")).update.fields.notes.stringValue, "Latest note");
  assert.equal(run(context, "cloudSaveAttemptCount"), 0);
  assert.equal(run(context, "cloudSavePaused"), false);
  assert.equal(run(context, "lastCloudSaveError"), "");
  assert.equal(run(context, "cloudError"), "");
  assert.equal(run(context, "readPendingCloudState()"), null);
  run(context, 'state.players[0].notes = "Next save"; saveState()');
  await clock.advance(650);
  assert.equal(calls.commits.length, 2);
  assert.equal(clock.timers.size, 0);
});

test("conflict recovery and temporary failures share the same three-attempt budget", async () => {
  const { context, fixture, clock } = await retryTestContext();
  const reads = structuredFetchForState(fixture, 9);
  let commits = 0;
  context.fetch = async (url, request) => {
    if (url.endsWith("documents:commit")) {
      commits += 1;
      return jsonResponse(commits === 2 ? 409 : 503, { error: { status: commits === 2 ? "ABORTED" : "UNAVAILABLE" } });
    }
    return reads(url, request);
  };
  await run(context, "flushCloudSave()");
  assert.equal(commits, 1);
  await clock.advance(5000);
  assert.equal(commits, 3, "one transient retry and one conflict retry, not a new budget");
  assert.equal(run(context, "cloudSaveAttemptCount"), 3);
  assert.equal(run(context, "cloudSavePaused"), true);
  await clock.advance(60000);
  assert.equal(commits, 3);
  assert.equal(clock.timers.size, 0);
  assert.ok(run(context, "readPendingCloudState()"));
});

test("repeated conflicts stop after one recovery instead of reloading indefinitely", async () => {
  const { context, fixture, clock } = await retryTestContext();
  const reads = structuredFetchForState(fixture, 9);
  let commits = 0;
  context.fetch = async (url, request) => {
    if (url.endsWith("documents:commit")) { commits += 1; return jsonResponse(409, { error: { status: "ABORTED" } }); }
    return reads(url, request);
  };
  await run(context, "flushCloudSave()");
  await clock.advance(60000);
  assert.equal(commits, 2);
  assert.equal(run(context, "cloudSaveConflict"), true);
  assert.equal(clock.timers.size, 0);
  assert.ok(run(context, "readPendingCloudState()"));
});

test("failed manual recovery keeps saves paused; only a complete reload restores the budget", async () => {
  const { context, fixture, clock } = await retryTestContext();
  context.fetch = async () => jsonResponse(503, {});
  await run(context, "flushCloudSave()");
  await clock.advance(20000);
  assert.equal(run(context, "cloudSavePaused"), true);
  await assert.rejects(run(context, "loadCloudState()"));
  assert.equal(run(context, "cloudSaveAttemptCount"), 3);
  assert.equal(run(context, "cloudSavePaused"), true);
  assert.equal(clock.timers.size, 0, "manual data load itself never auto-retries");
  context.fetch = structuredFetchForState(fixture, 8);
  await run(context, "loadCloudState().then(loaded => { state = loaded; })");
  assert.equal(run(context, "cloudSaveAttemptCount"), 0);
  assert.equal(run(context, "cloudSavePaused"), false);
  const calls = installQuotaTestWriter(context);
  await run(context, "flushCloudSave()");
  assert.equal(calls.commits.length, 1);
  assert.equal(run(context, "readPendingCloudState()"), null);
});

test("concurrent immediate saves join the in-flight request without polling or duplicate commits", async () => {
  const { context, clock } = await retryTestContext();
  const calls = installQuotaTestWriter(context);
  const writer = context.fetch;
  let release;
  let reached;
  const started = new Promise(resolve => { reached = resolve; });
  context.fetch = async (url, request) => {
    if (url.endsWith("documents:commit")) { reached(); await new Promise(resolve => { release = resolve; }); }
    return writer(url, request);
  };
  const first = run(context, "flushCloudSave()");
  await started;
  const second = run(context, "saveStateNow()");
  const third = run(context, "saveStateNow()");
  assert.equal(clock.timers.size, 1, "only the request deadline, no polling timer");
  release();
  await Promise.all([first, second, third]);
  await clock.advance(650);
  assert.equal(calls.commits.length, 1);
  assert.equal(clock.timers.size, 0);
  assert.equal(run(context, "readPendingCloudState()"), null);
});

test("sign-out cancels scheduled retries and a late old save cannot reset the new session budget", async () => {
  const { context, clock } = await retryTestContext();
  let attempts = 0;
  context.fetch = async () => { attempts += 1; return jsonResponse(503, {}); };
  await run(context, "flushCloudSave()");
  await run(context, "signOutFromFirebase()");
  await clock.advance(60000);
  assert.equal(attempts, 1);
  assert.equal(clock.timers.size, 0);
  assert.ok(run(context, "readPendingCloudState()"));

  const next = await retryTestContext();
  let release;
  let reached;
  const started = new Promise(resolve => { reached = resolve; });
  next.context.fetch = () => { reached(); return new Promise(resolve => { release = resolve; }); };
  const oldSave = run(next.context, "flushCloudSave()");
  await started;
  await run(next.context, "signOutFromFirebase()");
  run(next.context, 'currentUser = { idToken: "new", localId: "new-user" }; cloudSaveInFlight = true; cloudSaveAttemptCount = 2; cloudSaveRetryAt = Date.now() + 15000');
  release(jsonResponse(503, {}));
  await oldSave;
  assert.equal(run(next.context, "cloudSaveInFlight"), true);
  assert.equal(run(next.context, "cloudSaveAttemptCount"), 2);
  assert.ok(run(next.context, "cloudSaveRetryAt > Date.now()"));
});

test("request deadlines abort both hung fetches and hung response bodies without internal retries", async () => {
  for (const hangAt of ["fetch", "body"]) {
    const { context, clock } = await retryTestContext();
    let signal;
    let calls = 0;
    context.fetch = async (url, request) => {
      calls += 1;
      signal = request.signal;
      const never = new Promise(() => {});
      return hangAt === "fetch" ? never : { ok: true, status: 200, json: () => never };
    };
    const pending = run(context, 'firebaseRequest("https://example.invalid")').catch(error => error);
    await Promise.resolve();
    await clock.advance(20000);
    assert.equal((await pending).firebaseRequestTimeout, true);
    assert.equal(signal.aborted, true);
    assert.equal(calls, 1);
    assert.equal(clock.timers.size, 0);
  }
});

test("quota or permission headers remain non-retryable even when the error body stalls", async () => {
  for (const status of [429, 403]) {
    const { context, clock } = await retryTestContext();
    context.fetch = async () => ({ ok: false, status, json: () => new Promise(() => {}) });
    const save = run(context, "flushCloudSave()");
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    await clock.advance(20000);
    await save;
    assert.equal(run(context, "cloudSavePaused"), true);
    assert.equal(run(context, "cloudSaveQuotaExceeded"), status === 429);
    assert.equal(run(context, "cloudSaveAttemptCount"), 1);
    assert.equal(clock.timers.size, 0);
    assert.ok(run(context, "readPendingCloudState()"));
  }
});

test("repeated collection page tokens fail closed instead of requesting the same page forever", async () => {
  const context = createAppContext();
  let calls = 0;
  context.fetch = async () => { calls += 1; return jsonResponse(200, { documents: [], nextPageToken: "repeated" }); };
  await assert.rejects(run(context, 'listFirestoreCollection("adSmashers/main", "players", "token")'), error => error.cloudSaveSafety);
  assert.equal(calls, 2);
});

test("an unconfirmed commit never clears pending edits or advances the saved revision", async () => {
  for (const payload of [{}, { commitTime: "invalid" }]) {
    const { context, clock } = await retryTestContext();
    context.fetch = async url => url.includes("/auditLogs?") ? jsonResponse(200, {}) : jsonResponse(200, payload);
    await run(context, "flushCloudSave()");
    assert.equal(run(context, "cloudSaveConflict"), true);
    assert.equal(run(context, "cloudStateVersion"), 8);
    assert.equal(run(context, "readPendingCloudState().state.players[0].name"), "Pending");
    assert.equal(clock.timers.size, 0);
  }
});

test("a committed save with a lost response is recovered without duplicating receipts or rewriting records", async () => {
  const { context, clock } = await retryTestContext();
  run(context, 'state.paymentTransactions.push({ id: "receipt-once", type: "advance", paidById: "p1", amount: 25, date: "2026-10-24", playerIds: ["p1"], allocations: [] }); persistPendingCloudState(state)');
  let remote = jsonValue(context, "cloudStateBaseSnapshot");
  let revision = 8;
  let stamp = run(context, "cloudStateUpdateTime");
  let attempts = 0;
  let applied = 0;
  context.fetch = async (url, request) => {
    if (!url.endsWith("documents:commit")) return structuredFetchForState(remote, revision, stamp)(url, request);
    attempts += 1;
    const writes = JSON.parse(request.body).writes;
    const root = writes.find(write => write.update?.name.endsWith("/adSmashers/main"));
    if (root.currentDocument.updateTime !== stamp) return jsonResponse(409, { error: { status: "ABORTED" } });
    for (const write of writes) {
      const match = write.update?.name.match(/\/(players|paymentTransactions)\/[^/]+$/);
      if (!match) continue;
      context.__written = write.update;
      const item = jsonValue(context, "firestoreObjectFromDocument(__written)");
      const collection = remote[match[1]];
      const existing = collection.findIndex(entry => entry.id === item.id);
      if (existing >= 0) collection[existing] = item;
      else collection.push(item);
    }
    revision += 1;
    stamp = "2026-10-24T08:01:00.000000Z";
    applied += 1;
    throw new TypeError("Response lost after the atomic commit");
  };
  await run(context, "flushCloudSave()");
  assert.ok(run(context, "readPendingCloudState()"));
  await clock.advance(5000);
  assert.equal(attempts, 2, "uncertain response retried with the old precondition, then reconciled");
  assert.equal(applied, 1, "only one commit applied");
  assert.equal(remote.paymentTransactions.filter(entry => entry.id === "receipt-once").length, 1);
  assert.equal(run(context, 'state.paymentTransactions.filter(entry => entry.id === "receipt-once").length'), 1);
  assert.equal(run(context, "cloudStateVersion"), 9);
  assert.equal(run(context, "readPendingCloudState()"), null);
  assert.equal(run(context, "lastCloudSaveError"), "");
  assert.equal(clock.timers.size, 0);
});

test("pending edits survive exhausted retries and a new browser context while retaining unrelated remote edits", async () => {
  const { context, fixture, clock } = await retryTestContext();
  run(context, 'state.players[0].notes = "Local unsaved note"; persistPendingCloudState(state)');
  context.fetch = async () => jsonResponse(503, {});
  await run(context, "flushCloudSave()");
  await clock.advance(20000);
  const savedJournal = context.localStorage.getItem("ad-smashers-pending-cloud-state-v1");
  assert.ok(savedJournal);
  const refreshed = createAppContext();
  refreshed.localStorage.setItem("ad-smashers-pending-cloud-state-v1", savedJournal);
  const remote = { ...fixture, players: [{ ...fixture.players[0], phone: "remote-phone-edit" }, player("p2", "New remote player")] };
  refreshed.fetch = structuredFetchForState(remote, 9);
  await run(refreshed, "loadCloudState().then(loaded => { state = loaded; })");
  assert.equal(run(refreshed, "state.players[0].name"), "Pending");
  assert.equal(run(refreshed, "state.players[0].notes"), "Local unsaved note");
  assert.equal(run(refreshed, "state.players[0].phone"), "remote-phone-edit");
  assert.equal(run(refreshed, "state.players[1].name"), "New remote player");
  const calls = installQuotaTestWriter(refreshed);
  await run(refreshed, "flushCloudSave()");
  assert.equal(calls.commits.length, 1);
  assert.equal(calls.commits[0].writes.length, 3);
  assert.equal(run(refreshed, "readPendingCloudState()"), null);
});

test("stale cloud saves are rejected and do not advance the local version", async () => {
  const context = createAppContext();
  setAppState(context, baseFixture({ players: [player("p1", "Conflict Player")] }));
  run(
    context,
    `
      cloudStateExists = true;
      cloudStateVersion = 4;
      cloudStateUpdateTime = "2026-07-03T04:00:00.000000Z";
    `
  );
  context.fetch = async (url) => {
    if (url.includes("/documents/adSmashers/main/auditLogs?pageSize=300")) {
      return jsonResponse(200, structuredAuditLogsList([]));
    }
    return jsonResponse(400, {
      error: {
        status: "FAILED_PRECONDITION",
        message: "The document has changed."
      }
    });
  };

  let error = null;
  try {
    await run(context, "saveCloudState(state)");
  } catch (caught) {
    error = caught;
  }

  assert.ok(error);
  assert.equal(error.cloudStateConflict, true);
  assert.equal(error.message, "Cloud data changed on another device. Reload before saving more changes.");
  assert.equal(run(context, "cloudStateVersion"), 4);
  assert.equal(run(context, "cloudStateUpdateTime"), "2026-07-03T04:00:00.000000Z");
});

test("flushCloudSave replays pending journal and retries after a version conflict", async () => {
  const context = createAppContext();
  const baseCloudState = baseFixture({ players: [player("p1", "Cloud Base")] });
  const localState = baseFixture({ players: [player("p1", "Local Winner")] });
  const newerCloudState = baseFixture({ players: [player("p1", "Cloud Base"), player("p2", "Remote Player")] });
  setCloudBaseState(context, baseCloudState);
  setAppState(context, localState);
  run(
    context,
    `
      cloudStateExists = true;
      cloudStateVersion = 2;
      cloudStateUpdateTime = "2026-07-03T04:00:00.000000Z";
      persistPendingCloudState(state);
    `
  );
  const latestCloudFetch = structuredFetchForState(newerCloudState, 3, "2026-07-03T04:05:00.000000Z");
  const commits = [];
  context.fetch = async (url, request = {}) => {
    if (url.includes("/documents:commit")) {
      commits.push(JSON.parse(request.body || "{}"));
      if (commits.length === 1) {
        return jsonResponse(409, {
          error: {
            status: "ABORTED",
            message: "Transaction conflict."
          }
        });
      }
      return jsonResponse(200, {
        writeResults: [{ updateTime: "2026-07-03T04:06:00.000000Z" }],
        commitTime: "2026-07-03T04:06:00.000000Z"
      });
    }
    return latestCloudFetch(url, request);
  };

  await run(context, "flushCloudSave()");

  const players = jsonValue(context, "state.players.map((item) => ({ id: item.id, name: item.name }))");
  assert.deepEqual(players, [
    { id: "p1", name: "Local Winner" },
    { id: "p2", name: "Remote Player" }
  ]);
  assert.equal(commits.length, 2);
  assert.equal(run(context, "cloudSaveConflict"), false);
  assert.equal(run(context, "cloudSavePending"), false);
  assert.equal(run(context, "lastCloudSaveError"), "");
  assert.equal(run(context, "cloudStateVersion"), 4);
  assert.equal(context.localStorage.getItem("ad-smashers-pending-cloud-state-v1"), null);
});
