const FIREBASE_AUTH_BASE_URL = "https://identitytoolkit.googleapis.com/v1";
const FIREBASE_TOKEN_URL = "https://securetoken.googleapis.com/v1/token";
const FIRESTORE_DOCUMENTS_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;
const FIRESTORE_COMMIT_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents:commit`;
const FIRESTORE_LEGACY_DOCUMENT_NAME = firestoreDocumentName(FIRESTORE_STATE_PATH);
const FIRESTORE_LEGACY_DOCUMENT_URL = firestoreDocumentUrl(FIRESTORE_STATE_PATH);
const FIRESTORE_WORKSPACE_DOCUMENT_NAME = firestoreDocumentName(FIRESTORE_WORKSPACE_PATH);
const FIRESTORE_WORKSPACE_DOCUMENT_URL = firestoreDocumentUrl(FIRESTORE_WORKSPACE_PATH);
const FIRESTORE_SCHEMA_VERSION = 1;
const FIRESTORE_COMMIT_MAX_WRITES = 500;
const FIRESTORE_AUDIT_LOG_COLLECTION = "auditLogs";
const AUDIT_LOG_RETENTION_DAYS = 30;
const AUDIT_LOG_RETENTION_MS = AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const AUDIT_LOG_REFRESH_MS = 60 * 60 * 1000;
let cloudSaveAuditCache = null;
let cloudSaveQuotaExceeded = false;
let cloudSavePaused = false;
let cloudSaveAttemptCount = 0;
let cloudSaveRetryAt = 0;
let cloudSaveConflictRecoveryUsed = false;
let cloudSaveOperation = null;
const FIRESTORE_STRUCTURED_COLLECTIONS = [
  { stateKey: "groups", collectionId: "groups", includeItem: isSettingsGroup },
  { stateKey: "groups", collectionId: "archivedGroups", includeItem: (item) => !isSettingsGroup(item) },
  { stateKey: "courts", collectionId: "courts" },
  { stateKey: "players", collectionId: "players", includeItem: playerIsSelectable },
  { stateKey: "players", collectionId: "archivedPlayers", includeItem: (item) => !playerIsSelectable(item) },
  { stateKey: "sessions", collectionId: "sessions" },
  { stateKey: "activities", collectionId: "activities" },
  { stateKey: "paymentGroups", collectionId: "paymentGroups", includeItem: (item) => item?.active !== false },
  { stateKey: "paymentGroups", collectionId: "archivedPaymentGroups", includeItem: (item) => item?.active === false },
  { stateKey: "paymentTransactions", collectionId: "paymentTransactions" }
];
const PENDING_JOURNAL_COLLECTIONS = ["groups", "courts", "players", "sessions", "activities", "paymentGroups", "paymentTransactions"];
const CLOUD_SAVE_DEBOUNCE_MS = 650;
const CLOUD_SAVE_MAX_ATTEMPTS = 3;
const CLOUD_SAVE_RETRY_DELAYS_MS = [5000, 15000];
const FIREBASE_REQUEST_TIMEOUT_MS = 20000;
const CLOUD_STATE_CONFLICT_MESSAGE = "Cloud data changed on another device. Reload before saving more changes.";
const CLOUD_PENDING_STALE_MESSAGE = "Cloud data changed on another device. Loaded latest cloud data.";
let cloudSessionGeneration = 0;
let cloudStateRecoveryId = "";
const LEGACY_STORAGE_KEYS = [
  "ad-smashers-webapp-v3-real-data-seeded",
  "ad-smashers-bundled-backup-v1",
  "ad-smashers-manager-auth-v1"
];

function isAuthenticated() {
  return Boolean(currentUser?.idToken);
}

function clearLegacyLocalState() {
  LEGACY_STORAGE_KEYS.forEach((key) => {
    try {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    } catch (error) {
      console.warn("Could not clear legacy app state", error);
    }
  });
}

async function signInToFirebase(email, password) {
  const generation = ++cloudSessionGeneration;
  const payload = await firebaseRequest(`${FIREBASE_AUTH_BASE_URL}/accounts:signInWithPassword?key=${FIREBASE_CONFIG.apiKey}`, {
    method: "POST",
    body: {
      email,
      password,
      returnSecureToken: true
    }
  });
  if (generation !== cloudSessionGeneration) throw cloudSessionChangedError();
  currentUser = normalizeFirebaseSession(payload);
  saveFirebaseAuthSession(currentUser);
  await prepareAdSmashersAccess(currentUser.idToken);
  return currentUser;
}

async function restoreFirebaseAuthSession() {
  const session = loadFirebaseAuthSession();
  if (!session?.refreshToken) return null;
  const generation = ++cloudSessionGeneration;
  currentUser = session;
  try {
    const token = await ensureFirebaseIdToken();
    primeAdSmashersAccessRole();
    refreshAdSmashersAccess(token);
    return currentUser;
  } catch (error) {
    if (generation === cloudSessionGeneration && !error.serviceQuotaExceeded) {
      clearFirebaseAuthSession();
      currentUser = null;
    }
    throw error;
  }
}

async function signOutFromFirebase() {
  cloudSessionGeneration += 1;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
  cloudSavePending = false;
  cloudSaveInFlight = false;
  cloudSaveOperation = null;
  resetCloudSaveRetryState();
  resetCloudStateVersion();
  clearFirebaseAuthSession();
  currentUser = null;
  currentUserMembership = null;
  currentUserRole = "";
  state = emptyState();
}

async function ensureFirebaseIdToken() {
  if (!currentUser?.refreshToken) throw new Error("Sign in again.");
  const session = captureCloudSession();
  const user = currentUser;
  if (currentUser.idToken && Number(currentUser.expiresAt || 0) - Date.now() > 60000) {
    return currentUser.idToken;
  }
  const payload = await firebaseRequest(`${FIREBASE_TOKEN_URL}?key=${FIREBASE_CONFIG.apiKey}`, {
    method: "POST",
    form: {
      grant_type: "refresh_token",
      refresh_token: user.refreshToken
    }
  });
  assertCloudSession(session);
  currentUser = {
    ...user,
    idToken: payload.id_token,
    refreshToken: payload.refresh_token || user.refreshToken,
    localId: payload.user_id || user.localId,
    expiresAt: Date.now() + Number(payload.expires_in || 3600) * 1000
  };
  saveFirebaseAuthSession(currentUser);
  return currentUser.idToken;
}

async function prepareAdSmashersAccess(token) {
  const session = captureCloudSession();
  const membership = (await ensureAdSmashersOwnerMembership(token)) || (await loadCurrentUserMembership(token));
  assertCloudSession(session);
  currentUserMembership = membership;
  currentUserRole = currentUserMembership?.role || (isAdSmashersOwnerEmail(currentUser?.email) ? "owner" : "");
}

function refreshAdSmashersAccess(token) {
  prepareAdSmashersAccess(token).catch((error) => {
    console.warn("Could not refresh RBAC membership", error);
  });
}

function primeAdSmashersAccessRole() {
  if (isAdSmashersOwnerEmail(currentUser?.email)) {
    currentUserRole = "owner";
  }
}

async function ensureAdSmashersOwnerMembership(token) {
  if (!currentUser?.localId || !isAdSmashersOwnerEmail(currentUser.email)) return null;
  const memberPath = adSmashersMemberPath(currentUser.localId);
  const existingPayload = await fetchFirestoreDocument(memberPath, token, { allowMissing: true });
  const existing = existingPayload ? firestoreObjectFromDocument(existingPayload) : {};
  if (ownerMembershipIsCurrent(existing)) {
    return existing;
  }
  const now = new Date().toISOString();
  const member = {
    ...existing,
    uid: currentUser.localId,
    email: AD_SMASHERS_OWNER_EMAIL,
    role: "owner",
    status: "active",
    permissions: AD_SMASHERS_OWNER_PERMISSIONS,
    createdAt: existing.createdAt || now,
    updatedAt: now,
    updatedBy: AD_SMASHERS_OWNER_EMAIL
  };
  await commitFirestoreWrites(token, [
    {
      update: {
        name: firestoreDocumentName(memberPath),
        fields: firestoreFieldsFromObject(member)
      }
    }
  ]);
  return member;
}

function ownerMembershipIsCurrent(member = {}) {
  return member.uid === currentUser?.localId
    && isAdSmashersOwnerEmail(member.email)
    && member.role === "owner"
    && member.status === "active"
    && Boolean(member.createdAt)
    && ownerPermissionsAreCurrent(member.permissions);
}

function ownerPermissionsAreCurrent(permissions = {}) {
  return Object.entries(AD_SMASHERS_OWNER_PERMISSIONS).every(([key, value]) => permissions?.[key] === value);
}

async function loadCurrentUserMembership(token) {
  if (!currentUser?.localId) return null;
  const payload = await fetchFirestoreDocument(adSmashersMemberPath(currentUser.localId), token, { allowMissing: true });
  if (!payload) return null;
  const member = firestoreObjectFromDocument(payload);
  if (!AD_SMASHERS_ROLES.includes(member.role) || member.status !== "active") return null;
  return member;
}

function adSmashersMemberPath(uid) {
  return `${FIRESTORE_WORKSPACE_PATH}/members/${uid}`;
}

function isAdSmashersOwnerEmail(email) {
  return String(email || "").trim().toLowerCase() === AD_SMASHERS_OWNER_EMAIL;
}

function isSettingsGroup(item) {
  return SETTINGS_GROUP_IDS.includes(item?.id);
}

async function loadCloudState({ resetRetries = true } = {}) {
  const session = captureCloudSession();
  const token = await ensureFirebaseIdToken();
  assertCloudSession(session);
  const structuredState = await loadStructuredCloudState(token, session);
  const cloudState = structuredState || (await loadLegacyCloudState(token, session));
  assertCloudSession(session);
  setCloudStateBaseSnapshot(cloudState);
  const restoredState = restorePendingCloudState(cloudState);
  if (resetRetries) resetCloudSaveRetryState();
  return restoredState;
}

async function loadStructuredCloudState(token, session = captureCloudSession()) {
  const workspacePayload = await fetchFirestoreDocument(FIRESTORE_WORKSPACE_PATH, token, { allowMissing: true });
  assertCloudSession(session);
  if (!workspacePayload) {
    if (cloudStateExists) throw cloudSaveSafetyError("The saved workspace could not be found. Saving is paused.");
    return null;
  }

  const workspaceData = firestoreObjectFromDocument(workspacePayload);
  if (workspaceData.appId !== "adSmashers" || !Number.isInteger(workspaceData.version) || workspaceData.version < 1) {
    throw cloudSaveSafetyError("The saved workspace metadata is invalid. Saving is paused.");
  }

  const workspaceCollections = workspaceData.collections || {};
  const collectionIds = normalizeCloudCollectionIds(workspaceCollections);
  const existingCollectionIds = emptyCloudCollectionIds();
  const settingsPromise = fetchFirestoreDocument(`${FIRESTORE_WORKSPACE_PATH}/settings/current`, token, { allowMissing: true });
  const collectionPromises = FIRESTORE_STRUCTURED_COLLECTIONS.map(async (spec) => ({
    spec,
    documents: await listFirestoreCollection(FIRESTORE_WORKSPACE_PATH, spec.collectionId, token)
  }));
  const advanceDocumentsPromise = listFirestoreCollection(FIRESTORE_WORKSPACE_PATH, "advances", token);
  const [settingsPayload, collectionResults, advanceDocuments] = await Promise.all([
    settingsPromise,
    Promise.all(collectionPromises),
    advanceDocumentsPromise
  ]);
  assertCloudSession(session);
  const latestWorkspace = await fetchFirestoreDocument(FIRESTORE_WORKSPACE_PATH, token, { allowMissing: true });
  assertCloudSession(session);
  if (latestWorkspace?.updateTime !== workspacePayload.updateTime) {
    throw cloudStateConflictError("Workspace changed while its collections were loading.");
  }
  for (const { spec, documents } of collectionResults) {
    assertIndexedDocumentsPresent(collectionIds[spec.collectionId], documents);
  }
  assertIndexedDocumentsPresent(collectionIds.advances, advanceDocuments);
  const rawState = {
    settings: settingsPayload ? firestoreObjectFromDocument(settingsPayload) : {},
    groups: [],
    courts: [],
    players: [],
    sessions: [],
    activities: [],
    paymentGroups: [],
    paymentTransactions: [],
    advances: {}
  };

  collectionResults.forEach(({ spec, documents }) => {
    existingCollectionIds[spec.collectionId] = firestoreDocumentIds(documents);
    rawState[spec.stateKey].push(
      ...orderedDocumentsFromCollection(documents, collectionIds[spec.collectionId], {
        useAllWhenNoOrder: !hasCloudCollectionOrder(workspaceCollections, spec.collectionId)
      })
    );
  });

  existingCollectionIds.advances = firestoreDocumentIds(advanceDocuments);
  rawState.advances = advancesFromDocuments(advanceDocuments, collectionIds.advances, {
    useAllWhenNoOrder: !hasCloudCollectionOrder(workspaceCollections, "advances")
  });

  const migratedState = migrateState(rawState, { useSeedCollections: false });
  const loadedIds = cloudCollectionIdsFromState(migratedState);
  cloudStructuredCollectionIds = unionCloudCollectionIds(collectionIds, existingCollectionIds, loadedIds);
  cloudStateNeedsMigrationSave = JSON.stringify(rawState) !== JSON.stringify(migratedState);
  updateCloudStateVersionFromWorkspaceDocument(workspacePayload, workspaceData);
  cloudSaveConflict = false;
  return migratedState;
}

async function loadLegacyCloudState(token, session = captureCloudSession()) {
  const payload = await fetchFirestoreDocument(FIRESTORE_STATE_PATH, token, { allowMissing: true });
  assertCloudSession(session);
  if (!payload) {
    resetCloudStateVersion();
    cloudStateExists = false;
    cloudSaveConflict = false;
    return emptyState();
  }

  const data = firestoreObjectFromDocument(payload);
  const stateJson = data.stateJson || "";
  cloudStateExists = false;
  cloudStateVersion = normalizeFirestoreVersion(data.version);
  cloudStateUpdateTime = "";
  cloudStateRemoteUpdatedAtMs = remoteStateUpdatedAtMs(payload, data);
  cloudStructuredCollectionIds = emptyCloudCollectionIds();
  if (!stateJson) {
    cloudStateNeedsMigrationSave = true;
    cloudSaveConflict = false;
    return emptyState();
  }

  const rawState = JSON.parse(stateJson);
  const migratedState = migrateState(rawState, { useSeedCollections: false });
  cloudStateNeedsMigrationSave = true;
  cloudSaveConflict = false;
  return migratedState;
}

function saveState() {
  if (!isAuthenticated()) return;
  if (cloudSaveConflict) {
    lastCloudSaveError = CLOUD_STATE_CONFLICT_MESSAGE;
    return;
  }
  persistPendingCloudState(state);
  queueCloudSave();
}

function queueCloudSave(delayMs = CLOUD_SAVE_DEBOUNCE_MS) {
  if (!isAuthenticated() || cloudSaveConflict || cloudSavePaused || cloudSaveQuotaExceeded) return;
  if (cloudSaveInFlight) {
    cloudSavePending = true;
    return;
  }
  // New edits must not shorten a retry's backoff or reset its attempt budget.
  if (cloudSaveRetryAt && cloudSaveTimer) return;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    cloudSaveTimer = null;
    return flushCloudSave();
  }, Math.max(delayMs, cloudSaveRetryAt - Date.now()));
}

async function saveStateNow() {
  if (isAuthenticated() && !cloudSaveConflict) persistPendingCloudState(state);
  const session = captureCloudSession();
  if (cloudSaveOperation) {
    cloudSavePending = true;
    await cloudSaveOperation;
    assertCloudSession(session);
    if (lastCloudSaveError) throw new Error(lastCloudSaveError);
  }
  await flushCloudSave();
  assertCloudSession(session);
  if (lastCloudSaveError) throw new Error(lastCloudSaveError);
}

function resetCloudSaveRetryState() {
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
  cloudSaveQuotaExceeded = false;
  cloudSavePaused = false;
  cloudSaveAttemptCount = 0;
  cloudSaveRetryAt = 0;
  cloudSaveConflictRecoveryUsed = false;
}

function isTransientCloudError(error) {
  if (error.serviceQuotaExceeded || error.cloudSaveSafety || error.cloudStateConflict) return false;
  if (error.status >= 400) return [408, 500, 502, 503, 504].includes(error.status);
  return error.firebaseNetworkFailure === true || error.firebaseRequestTimeout === true;
}

async function flushCloudSave() {
  if (!isAuthenticated()) return;
  if (cloudSaveQuotaExceeded || cloudSavePaused) {
    lastCloudSaveError = cloudSaveQuotaExceeded ? SERVICE_LIMIT_MESSAGE : SAVE_PAUSED_MESSAGE;
    return;
  }
  if (cloudSaveConflict) {
    lastCloudSaveError = CLOUD_STATE_CONFLICT_MESSAGE;
    return;
  }
  if (cloudSaveInFlight) {
    cloudSavePending = true;
    return cloudSaveOperation;
  }
  if (cloudSaveRetryAt > Date.now()) {
    queueCloudSave();
    return;
  }
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
  cloudSaveRetryAt = 0;
  cloudSaveInFlight = true;
  const session = captureCloudSession();
  cloudSaveOperation = performCloudSave(session);
  return cloudSaveOperation;
}

async function performCloudSave(session) {
  lastCloudSaveError = "";
  try {
    await saveCloudStateWithJournalRecovery();
    assertCloudSession(session);
    resetCloudSaveRetryState();
    cloudError = "";
  } catch (error) {
    if (error.cloudSessionChanged || session.generation !== cloudSessionGeneration) return;
    lastCloudSaveError = error.message || "Could not save your changes.";
    if (error.serviceQuotaExceeded) {
      cloudSaveQuotaExceeded = true;
      cloudSavePaused = true;
      lastCloudSaveError = SERVICE_LIMIT_MESSAGE;
      cloudError = SERVICE_LIMIT_MESSAGE;
      cloudLoadFailed = true;
      clearTimeout(cloudSaveTimer);
      cloudSaveTimer = null;
      render();
    } else if (error.cloudStateConflict || error.cloudSaveSafety) {
      cloudSaveConflict = true;
      cloudError = lastCloudSaveError;
      cloudLoadFailed = true;
      notifyCloudSyncError(lastCloudSaveError);
      render();
    } else if (isTransientCloudError(error) && cloudSaveAttemptCount < CLOUD_SAVE_MAX_ATTEMPTS) {
      cloudSaveRetryAt = Date.now() + CLOUD_SAVE_RETRY_DELAYS_MS[cloudSaveAttemptCount - 1];
      cloudError = "Changes are pending. A limited sync retry is scheduled.";
      cloudSavePending = true;
    } else {
      cloudSavePaused = true;
      lastCloudSaveError = SAVE_PAUSED_MESSAGE;
      cloudError = SAVE_PAUSED_MESSAGE;
      cloudLoadFailed = true;
      render();
    }
  } finally {
    // A completed request from a signed-out session must not change the new session's queue.
    if (session.generation === cloudSessionGeneration) {
      cloudSaveInFlight = false;
      cloudSaveOperation = null;
      const pending = cloudSavePending;
      cloudSavePending = false;
      if (pending) queueCloudSave();
    }
  }
}

async function saveCloudStateWithJournalRecovery() {
  while (cloudSaveAttemptCount < CLOUD_SAVE_MAX_ATTEMPTS) {
    cloudSaveAttemptCount += 1;
    try {
      await saveCloudState(state);
      return;
    } catch (error) {
      if (!error.cloudStateConflict || cloudSaveConflictRecoveryUsed || cloudSaveAttemptCount >= CLOUD_SAVE_MAX_ATTEMPTS) throw error;
      cloudSaveConflictRecoveryUsed = true;
      await recoverCloudSaveConflict();
    }
  }
  throw new Error(SAVE_PAUSED_MESSAGE);
}

async function recoverCloudSaveConflict() {
  const session = captureCloudSession();
  const mergedState = await loadCloudState({ resetRetries: false });
  assertCloudSession(session);
  state = mergedState;
  cloudSaveConflict = false;
  cloudError = "";
  lastCloudSaveError = "";
}

async function saveCloudState(nextState) {
  // Capture data and its matching revision before any network request can yield.
  const saveStartedAtMs = Date.now();
  const pendingAtStart = readPendingCloudState();
  const cleanState = migrateState(JSON.parse(JSON.stringify(nextState || emptyState())), { useSeedCollections: false });
  const context = captureCloudSaveContext();
  assertNonDestructiveCloudSave(cleanState, context.previousIds);
  const nextVersion = context.baseVersion + 1;
  if (!structuredStateWrites(cleanState, nextVersion, [], context).writes.length) {
    clearSavedPendingCloudState(saveStartedAtMs, pendingAtStart);
    return;
  }
  const token = await ensureFirebaseIdToken();
  assertCloudSaveContext(context);
  const auditLogDocuments = await loadCloudSaveAuditLogs(token, context.session);
  assertCloudSaveContext(context);
  const { writes, collectionIds } = structuredStateWrites(cleanState, nextVersion, auditLogDocuments, context);
  const updateTime = await commitFirestoreWrites(token, writes);
  assertCloudSaveContext(context);
  const deletedNames = new Set(writes.map((write) => write.delete).filter(Boolean));
  if (cloudSaveAuditCache) cloudSaveAuditCache.documents = cloudSaveAuditCache.documents.filter((doc) => !deletedNames.has(doc.name));
  cloudStateVersion = nextVersion;
  cloudStateUpdateTime = updateTime;
  cloudStateExists = true;
  cloudStructuredCollectionIds = collectionIds;
  cloudSaveConflict = false;
  cloudStateNeedsMigrationSave = false;
  setCloudStateBaseSnapshot(cleanState);
  clearSavedPendingCloudState(saveStartedAtMs, pendingAtStart);
}

async function loadCloudSaveAuditLogs(token, session) {
  // Audit retention does not require rereading every audit record on every edit.
  if (cloudSaveAuditCache?.generation === session.generation
    && cloudSaveAuditCache.uid === session.uid
    && Date.now() - cloudSaveAuditCache.fetchedAt < AUDIT_LOG_REFRESH_MS) {
    return cloudSaveAuditCache.documents;
  }
  const documents = await listFirestoreCollection(FIRESTORE_WORKSPACE_PATH, FIRESTORE_AUDIT_LOG_COLLECTION, token);
  assertCloudSession(session);
  cloudSaveAuditCache = { ...session, fetchedAt: Date.now(), documents };
  return documents;
}

function structuredStateWrites(cleanState, nextVersion, auditLogDocuments = [], context = captureCloudSaveContext()) {
  const collectionIds = cloudCollectionIdsFromState(cleanState);
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + AUDIT_LOG_RETENTION_MS);
  const clientId = getCloudClientId();
  const saveId = createId("cloud-save");
  const baseline = context.baseState;
  const writes = [
    {
      update: {
        name: FIRESTORE_WORKSPACE_DOCUMENT_NAME,
        fields: firestoreFieldsFromObject({
          appId: "adSmashers",
          name: cleanState.settings?.clubName || "AD Smashers Manager",
          schemaVersion: FIRESTORE_SCHEMA_VERSION,
          minimumWriteProtocol: (cleanState.paymentGroups || []).some(group => group.financialPeriods?.length) ? 3 : 2,
          version: nextVersion,
          updatedAt: createdAt.toISOString(),
          updatedBy: context.actor.email,
          clientId,
          saveId,
          collections: collectionIds
        })
      },
      updateMask: {
        fieldPaths: ["appId", "name", "schemaVersion", "minimumWriteProtocol", "version", "updatedAt", "updatedBy", "clientId", "saveId", "collections"]
      },
      currentDocument: context.precondition
    }
  ];
  if (!baseline || !valuesAreEqual(baseline.settings, cleanState.settings)) {
    writes.push({
      update: {
        name: firestoreDocumentName(`${FIRESTORE_WORKSPACE_PATH}/settings/current`),
        fields: firestoreFieldsFromObject(cleanState.settings || {})
      }
    });
  }

  FIRESTORE_STRUCTURED_COLLECTIONS.forEach((spec) => {
    const previous = new Map(collectionItemsForSpec(baseline, spec).map((item) => [item.id, item]));
    collectionItemsForSpec(cleanState, spec).forEach((item) => {
      if (!item?.id) return;
      if (baseline && context.previousIds[spec.collectionId]?.includes(item.id) && valuesAreEqual(previous.get(item.id), item)) return;
      writes.push({
        update: {
          name: firestoreDocumentName(`${FIRESTORE_WORKSPACE_PATH}/${spec.collectionId}/${item.id}`),
          fields: firestoreFieldsFromObject(item)
        }
      });
    });
  });

  Object.entries(cleanState.advances || {}).forEach(([playerId, amount]) => {
    if (baseline && context.previousIds.advances?.includes(playerId) && Number(baseline.advances?.[playerId]) === Number(amount)) return;
    writes.push({
      update: {
        name: firestoreDocumentName(`${FIRESTORE_WORKSPACE_PATH}/advances/${playerId}`),
        fields: firestoreFieldsFromObject({
          playerId,
          amount: Number(amount || 0)
        })
      }
    });
  });

  writes.push(...staleStructuredDeleteWrites(context.previousIds, collectionIds));
  if (baseline && writes.length === 1 && valuesAreEqual(context.previousIds, collectionIds)) return { writes: [], collectionIds };
  writes.push(cloudSaveAuditWrite(saveId, clientId, nextVersion, collectionIds, createdAt, expiresAt, context));
  // Retention work must not push an otherwise valid atomic save over its limit.
  writes.push(...expiredAuditLogDeleteWrites(auditLogDocuments, createdAt).slice(0, Math.max(0, FIRESTORE_COMMIT_MAX_WRITES - writes.length)));
  return { writes, collectionIds };
}

function cloudSaveAuditWrite(saveId, clientId, version, collectionIds, createdAt, expiresAt, context) {
  return {
    update: {
      name: firestoreDocumentName(`${FIRESTORE_WORKSPACE_PATH}/${FIRESTORE_AUDIT_LOG_COLLECTION}/${saveId}`),
      fields: firestoreFieldsFromObject({
        id: saveId,
        action: "cloudSave",
        appId: "adSmashers",
        version,
        appVersion: APP_VERSION,
        writeProtocol: 3,
        recoveryId: context.recoveryId,
        baseVersion: context.baseVersion,
        baseUpdateTime: context.updateTime,
        createdAt,
        expiresAt,
        retentionDays: AUDIT_LOG_RETENTION_DAYS,
        actor: context.actor,
        clientId,
        collectionCounts: auditCollectionCounts(collectionIds)
      })
    }
  };
}

function captureCloudSession() {
  return { generation: cloudSessionGeneration, uid: currentUser?.localId || "" };
}

function cloudSessionChangedError() {
  const error = new Error("Your sign-in session changed. This pending operation was stopped.");
  error.cloudSessionChanged = true;
  return error;
}

function assertCloudSession(session) {
  if (session.generation !== cloudSessionGeneration || session.uid !== (currentUser?.localId || "")) {
    throw cloudSessionChangedError();
  }
}

function captureCloudSaveContext() {
  return {
    session: captureCloudSession(),
    baseVersion: Number(cloudStateVersion || 0),
    updateTime: cloudStateUpdateTime || "",
    recoveryId: cloudStateRecoveryId,
    precondition: cloudWritePrecondition(),
    previousIds: cloneCloudStateValue(cloudStructuredCollectionIds || emptyCloudCollectionIds()),
    baseState: cloudStateExists && cloudStateUpdateTime && cloudStateBaseSnapshot ? cloneCloudStateValue(cloudStateBaseSnapshot) : null,
    actor: { uid: currentUser?.localId || "", email: currentUser?.email || "", role: currentUserRole || "" }
  };
}

function assertCloudSaveContext(context) {
  assertCloudSession(context.session);
  if (context.baseVersion !== Number(cloudStateVersion || 0) || context.updateTime !== (cloudStateUpdateTime || "")) {
    throw cloudStateConflictError("The workspace revision changed during a save.");
  }
}

function cloudSaveSafetyError(message) {
  const error = new Error(message);
  error.cloudSaveSafety = true;
  return error;
}

function assertNonDestructiveCloudSave(nextState, previousIds) {
  const count = (ids) => Object.values(ids || {}).reduce((sum, items) => sum + items.length, 0);
  if (count(previousIds) > 0 && count(cloudCollectionIdsFromState(nextState)) === 0) {
    throw cloudSaveSafetyError("Saving was stopped because it would erase all existing records. Your pending changes are retained on this device.");
  }
}

function assertIndexedDocumentsPresent(ids, documents) {
  const found = new Set(firestoreDocumentIds(documents));
  if (ids.some((id) => !found.has(id))) {
    throw cloudSaveSafetyError("Some saved records could not be loaded. Saving is paused to protect your data.");
  }
}

function auditCollectionCounts(collectionIds = {}) {
  return Object.fromEntries(
    Object.entries(collectionIds).map(([collectionId, ids]) => [collectionId, Array.isArray(ids) ? ids.length : 0])
  );
}

function expiredAuditLogDeleteWrites(documents = [], now = new Date()) {
  const nowMs = now.getTime();
  const createdBeforeMs = nowMs - AUDIT_LOG_RETENTION_MS;
  return documents
    .filter((document) => auditLogIsExpired(firestoreObjectFromDocument(document), nowMs, createdBeforeMs))
    .map((document) => ({ delete: document.name }));
}

function auditLogIsExpired(log, nowMs, createdBeforeMs) {
  const expiresAtMs = Date.parse(log.expiresAt || "");
  if (Number.isFinite(expiresAtMs)) return expiresAtMs <= nowMs;
  const createdAtMs = Date.parse(log.createdAt || "");
  return Number.isFinite(createdAtMs) && createdAtMs <= createdBeforeMs;
}

function staleStructuredDeleteWrites(previousIds, nextIds) {
  if (!previousIds) return [];
  const writes = [];
  FIRESTORE_STRUCTURED_COLLECTIONS.forEach((spec) => {
    const next = new Set(nextIds[spec.collectionId] || []);
    (previousIds[spec.collectionId] || []).forEach((id) => {
      if (!next.has(id)) {
        writes.push({ delete: firestoreDocumentName(`${FIRESTORE_WORKSPACE_PATH}/${spec.collectionId}/${id}`) });
      }
    });
  });
  const nextAdvances = new Set(nextIds.advances || []);
  (previousIds.advances || []).forEach((id) => {
    if (!nextAdvances.has(id)) {
      writes.push({ delete: firestoreDocumentName(`${FIRESTORE_WORKSPACE_PATH}/advances/${id}`) });
    }
  });
  return writes;
}

async function commitFirestoreWrites(token, writes) {
  if (writes.length > FIRESTORE_COMMIT_MAX_WRITES) {
    throw new Error(`Cloud save requires ${writes.length} writes; the atomic limit is ${FIRESTORE_COMMIT_MAX_WRITES}. No data was written.`);
  }
  const { response, payload } = await firebaseFetchJson(FIRESTORE_COMMIT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ writes })
  });
  if (!response.ok) {
    if (isCloudVersionConflict(response, payload)) {
      throw cloudStateConflictError(firebaseErrorText(payload, response));
    }
    throw firebaseRequestError(payload, response);
  }
  const rootIndex = writes.findIndex((write) => write.update?.name === FIRESTORE_WORKSPACE_DOCUMENT_NAME);
  const updateTime = payload?.writeResults?.[rootIndex]?.updateTime || payload?.commitTime || "";
  if (rootIndex >= 0 && (typeof updateTime !== "string" || !Number.isFinite(Date.parse(updateTime)))) {
    throw cloudSaveSafetyError("The service did not confirm the saved revision. Pending changes are retained on this device.");
  }
  return updateTime;
}

function resetCloudStateVersion() {
  cloudSaveAuditCache = null;
  cloudSaveQuotaExceeded = false;
  cloudStateRecoveryId = "";
  cloudStateExists = false;
  cloudStateVersion = 0;
  cloudStateUpdateTime = "";
  cloudStateRemoteUpdatedAtMs = 0;
  cloudStateClientId = "";
  cloudStateSaveId = "";
  cloudStructuredCollectionIds = emptyCloudCollectionIds();
  cloudStateBaseSnapshot = null;
  cloudSaveConflict = false;
}

function updateCloudStateVersionFromWorkspaceDocument(payload, data = firestoreObjectFromDocument(payload)) {
  cloudStateRecoveryId = String(data.recoveryId || "");
  cloudStateExists = true;
  cloudStateVersion = normalizeFirestoreVersion(data.version);
  cloudStateUpdateTime = payload.updateTime || "";
  cloudStateRemoteUpdatedAtMs = remoteStateUpdatedAtMs(payload, data);
  cloudStateClientId = String(data.clientId || "");
  cloudStateSaveId = String(data.saveId || "");
}

function remoteStateUpdatedAtMs(payload = {}, data = {}) {
  const candidates = [data.updatedAt, payload.updateTime, payload.createTime];
  const value = candidates.map((item) => Date.parse(item || "")).find((item) => Number.isFinite(item));
  return value || 0;
}

function cloneCloudStateValue(value) {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value));
}

function setCloudStateBaseSnapshot(sourceState) {
  try {
    cloudStateBaseSnapshot = cloneCloudStateValue(sourceState || emptyState());
  } catch (error) {
    cloudStateBaseSnapshot = emptyState();
  }
}

function valuesAreEqual(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function isPlainPatchObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function createObjectPatch(baseValue = {}, nextValue = {}) {
  const patch = { set: [], delete: [] };
  collectObjectPatch(baseValue, nextValue, [], patch);
  return patchHasEntries(patch) ? patch : null;
}

function collectObjectPatch(baseValue, nextValue, path, patch) {
  if (valuesAreEqual(baseValue, nextValue)) return;
  if (isPlainPatchObject(baseValue) && isPlainPatchObject(nextValue)) {
    const keys = new Set([...Object.keys(baseValue), ...Object.keys(nextValue)]);
    keys.forEach((key) => {
      const nextPath = [...path, key];
      const hasBase = Object.prototype.hasOwnProperty.call(baseValue, key);
      const hasNext = Object.prototype.hasOwnProperty.call(nextValue, key);
      if (!hasNext) {
        patch.delete.push(nextPath);
      } else if (!hasBase) {
        patch.set.push({ path: nextPath, value: cloneCloudStateValue(nextValue[key]) });
      } else {
        collectObjectPatch(baseValue[key], nextValue[key], nextPath, patch);
      }
    });
    return;
  }
  patch.set.push({ path, value: cloneCloudStateValue(nextValue) });
}

function patchHasEntries(patch = {}) {
  if (!isPlainPatchObject(patch)) return false;
  return Boolean((patch.set || []).length || (patch.delete || []).length);
}

function applyObjectPatch(targetValue = {}, patch = {}) {
  let nextValue = cloneCloudStateValue(targetValue || {});
  (patch.delete || []).forEach((path) => {
    if (!Array.isArray(path) || !path.length) {
      nextValue = {};
      return;
    }
    deletePatchPath(nextValue, path);
  });
  (patch.set || []).forEach((entry) => {
    const path = Array.isArray(entry?.path) ? entry.path : [];
    if (!path.length) {
      nextValue = cloneCloudStateValue(entry?.value);
      return;
    }
    setPatchPath(nextValue, path, entry?.value);
  });
  return nextValue;
}

function setPatchPath(target, path, value) {
  let cursor = target;
  path.slice(0, -1).forEach((key) => {
    if (!isPlainPatchObject(cursor[key])) cursor[key] = {};
    cursor = cursor[key];
  });
  cursor[path[path.length - 1]] = cloneCloudStateValue(value);
}

function deletePatchPath(target, path) {
  let cursor = target;
  for (let index = 0; index < path.length - 1; index += 1) {
    cursor = cursor?.[path[index]];
    if (!isPlainPatchObject(cursor)) return;
  }
  if (isPlainPatchObject(cursor)) delete cursor[path[path.length - 1]];
}

function createPendingCloudChanges(baseState = emptyState(), nextState = emptyState()) {
  const changes = { schemaVersion: PENDING_CLOUD_JOURNAL_SCHEMA_VERSION, collections: {} };
  const settingsPatch = createObjectPatch(baseState.settings || {}, nextState.settings || {});
  const advancesPatch = createObjectPatch(baseState.advances || {}, nextState.advances || {});
  if (settingsPatch) changes.settings = settingsPatch;
  if (advancesPatch) changes.advances = advancesPatch;
  PENDING_JOURNAL_COLLECTIONS.forEach((collectionKey) => {
    const collectionChange = createCollectionChange(baseState[collectionKey] || [], nextState[collectionKey] || []);
    if (collectionChange) changes.collections[collectionKey] = collectionChange;
  });
  return pendingCloudChangesHaveEntries(changes) ? changes : null;
}

function createCollectionChange(baseItems = [], nextItems = []) {
  const base = collectionIndexById(baseItems);
  const next = collectionIndexById(nextItems);
  const change = { upsert: [], patch: [], delete: [], order: [] };
  base.ids.forEach((id) => {
    if (!next.byId.has(id)) change.delete.push(id);
  });
  next.ids.forEach((id) => {
    const nextItem = next.byId.get(id);
    if (!base.byId.has(id)) {
      change.upsert.push(cloneCloudStateValue(nextItem));
      return;
    }
    const itemPatch = createObjectPatch(base.byId.get(id), nextItem);
    if (itemPatch) {
      change.patch.push({
        id,
        baseItem: cloneCloudStateValue(base.byId.get(id)),
        patch: itemPatch
      });
    }
  });
  if (base.ids.join("|") !== next.ids.join("|")) change.order = [...next.ids];
  return collectionChangeHasEntries(change) ? change : null;
}

function collectionIndexById(items = []) {
  const byId = new Map();
  const ids = [];
  (Array.isArray(items) ? items : []).forEach((item) => {
    const id = String(item?.id || "");
    if (!id) return;
    if (!byId.has(id)) ids.push(id);
    byId.set(id, item);
  });
  return { byId, ids };
}

function collectionChangeHasEntries(change = {}) {
  if (!isPlainPatchObject(change)) return false;
  return Boolean((change.upsert || []).length || (change.patch || []).length || (change.delete || []).length || (change.order || []).length);
}

function pendingCloudChangesHaveEntries(changes = {}) {
  if (!isPlainPatchObject(changes)) return false;
  return Boolean(
    patchHasEntries(changes.settings)
      || patchHasEntries(changes.advances)
      || Object.values(changes.collections || {}).some((change) => collectionChangeHasEntries(change))
  );
}

function replayPendingCloudChanges(cloudState, changes = {}) {
  changes = isPlainPatchObject(changes) ? changes : {};
  const nextState = cloneCloudStateValue(cloudState || emptyState());
  if (patchHasEntries(changes.settings)) {
    nextState.settings = applyObjectPatch(nextState.settings || {}, changes.settings);
  }
  if (patchHasEntries(changes.advances)) {
    nextState.advances = applyObjectPatch(nextState.advances || {}, changes.advances);
  }
  Object.entries(changes.collections || {}).forEach(([collectionKey, collectionChange]) => {
    if (!PENDING_JOURNAL_COLLECTIONS.includes(collectionKey)) return;
    nextState[collectionKey] = applyCollectionChange(nextState[collectionKey] || [], collectionChange);
  });
  return migrateState(nextState, { useSeedCollections: false });
}

function applyCollectionChange(latestItems = [], change = {}) {
  const latest = collectionIndexById(latestItems);
  const byId = new Map(latest.byId);
  const naturalOrder = [...latest.ids];
  (change.delete || []).forEach((id) => byId.delete(String(id || "")));
  (change.upsert || []).forEach((item) => {
    const id = String(item?.id || "");
    if (!id) return;
    if (!naturalOrder.includes(id)) naturalOrder.push(id);
    byId.set(id, cloneCloudStateValue(item));
  });
  (change.patch || []).forEach((entry) => {
    const id = String(entry?.id || "");
    if (!id) return;
    const target = byId.get(id) || entry.baseItem || { id };
    if (!naturalOrder.includes(id)) naturalOrder.push(id);
    byId.set(id, applyObjectPatch(target, entry.patch || {}));
  });
  const requestedOrder = Array.isArray(change.order) ? change.order.map((id) => String(id || "")).filter(Boolean) : [];
  const orderedIds = requestedOrder.length ? [...requestedOrder, ...naturalOrder] : naturalOrder;
  const seen = new Set();
  return orderedIds
    .filter((id) => {
      if (!byId.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((id) => byId.get(id));
}

function persistPendingCloudState(sourceState = state) {
  if (!isAuthenticated()) return;
  try {
    const pendingState = cloneCloudStateValue(sourceState || emptyState());
    const baseState = cloudStateBaseSnapshot || emptyState();
    const changes = createPendingCloudChanges(baseState, pendingState);
    localStorage.setItem(
      PENDING_CLOUD_STATE_STORAGE_KEY,
      JSON.stringify({
        appVersion: APP_VERSION,
        schemaVersion: PENDING_CLOUD_JOURNAL_SCHEMA_VERSION,
        recoveryId: cloudStateRecoveryId,
        savedAt: new Date().toISOString(),
        savedAtMs: Date.now(),
        baseVersion: Number(cloudStateVersion || 0),
        baseUpdateTime: cloudStateUpdateTime || "",
        clientId: getCloudClientId(),
        userId: currentUser.localId || "",
        email: currentUser.email || "",
        baseState,
        changes,
        state: pendingState
      })
    );
  } catch (error) {
    console.warn("Could not keep pending cloud save locally", error);
  }
}

function readPendingCloudState() {
  try {
    const stored = localStorage.getItem(PENDING_CLOUD_STATE_STORAGE_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch (error) {
    console.warn("Could not read pending cloud save", error);
    return null;
  }
}

function removePendingCloudState() {
  try {
    localStorage.removeItem(PENDING_CLOUD_STATE_STORAGE_KEY);
  } catch (error) {
    console.warn("Could not clear pending cloud save", error);
  }
}

function clearSavedPendingCloudState(saveStartedAtMs, pendingAtStart) {
  const pending = readPendingCloudState();
  if (!pending) return;
  const savedAtMs = pendingCloudStateSavedAtMs(pending);
  // An edit can share the save's millisecond but still be absent from its payload.
  if (!valuesAreEqual(pending, pendingAtStart)) return;
  if (!savedAtMs || savedAtMs <= saveStartedAtMs) removePendingCloudState();
}

function pendingCloudStateSavedAtMs(pending) {
  const savedAtMs = Number(pending?.savedAtMs || 0);
  if (Number.isFinite(savedAtMs) && savedAtMs > 0) return savedAtMs;
  const parsed = Date.parse(pending?.savedAt || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function restorePendingCloudState(cloudState) {
  const pending = readPendingCloudState();
  if (!pending?.state && !pending?.changes) return cloudState;
  if (!pendingCloudStateBelongsToCurrentUser(pending)) {
    removePendingCloudState();
    return cloudState;
  }
  if (cloudStateRecoveryId && pending.recoveryId !== cloudStateRecoveryId) {
    // Keep a recoverable local copy, but never replay pre-restore edits automatically.
    try {
      localStorage.setItem(`${PENDING_CLOUD_STATE_STORAGE_KEY}-before-${cloudStateRecoveryId}`, JSON.stringify(pending));
      removePendingCloudState();
    } catch (error) {
      throw cloudSaveSafetyError("Older pending changes could not be preserved. Saving is paused.");
    }
    notifyCloudSyncError("Recovered data loaded. Older pending changes were kept separately on this device.");
    return cloudState;
  }
  if (pendingCloudChangesHaveEntries(pending.changes)) {
    cloudStateNeedsMigrationSave = true;
    cloudSaveConflict = false;
    lastCloudSaveError = "";
    return replayPendingCloudChanges(cloudState, pending.changes);
  }
  if (!pendingCloudStateIsNewer(pending)) {
    discardStalePendingCloudState(pending);
    return cloudState;
  }
  cloudStateNeedsMigrationSave = true;
  cloudSaveConflict = false;
  lastCloudSaveError = "";
  return migrateState(pending.state, { useSeedCollections: false });
}

function pendingCloudStateBelongsToCurrentUser(pending) {
  const pendingUserId = String(pending?.userId || "");
  const currentUserId = String(currentUser?.localId || "");
  if (pendingUserId && currentUserId) return pendingUserId === currentUserId;
  const pendingEmail = String(pending?.email || "").trim().toLowerCase();
  const currentEmail = String(currentUser?.email || "").trim().toLowerCase();
  return !pendingEmail || !currentEmail || pendingEmail === currentEmail;
}

function pendingCloudStateIsNewer(pending) {
  const pendingBaseVersion = normalizeFirestoreVersion(pending?.baseVersion);
  const currentVersion = Number(cloudStateVersion || 0);
  if (pendingBaseVersion === currentVersion) return true;
  return pendingCloudStateFollowsOwnRecentSave(pending, pendingBaseVersion, currentVersion);
}

function pendingCloudStateFollowsOwnRecentSave(pending, pendingBaseVersion, currentVersion) {
  const pendingClientId = String(pending?.clientId || "");
  return Boolean(
    pendingClientId
      && cloudStateClientId
      && pendingClientId === cloudStateClientId
      && pendingBaseVersion + 1 === currentVersion
  );
}

function discardStalePendingCloudState(pending) {
  removePendingCloudState();
  const pendingBaseVersion = normalizeFirestoreVersion(pending?.baseVersion);
  if (pendingBaseVersion !== Number(cloudStateVersion || 0)) {
    lastCloudSaveError = CLOUD_PENDING_STALE_MESSAGE;
    notifyCloudSyncError(CLOUD_PENDING_STALE_MESSAGE);
  }
}

function normalizeFirestoreVersion(value) {
  const version = Number(value || 0);
  return Number.isInteger(version) && version >= 0 ? version : 0;
}

function firestoreNumber(field) {
  if (!field) return 0;
  const value = field.integerValue ?? field.doubleValue ?? field.stringValue ?? 0;
  const number = Number(value || 0);
  return Number.isFinite(number) ? number : 0;
}

function cloudWritePrecondition() {
  if (cloudStateUpdateTime) return { updateTime: cloudStateUpdateTime };
  return { exists: false };
}

function getCloudClientId() {
  if (cloudClientId) return cloudClientId;
  try {
    const stored = localStorage.getItem(FIREBASE_CLIENT_STORAGE_KEY);
    if (stored) {
      cloudClientId = stored;
      return cloudClientId;
    }
    cloudClientId = createId("client");
    localStorage.setItem(FIREBASE_CLIENT_STORAGE_KEY, cloudClientId);
    return cloudClientId;
  } catch (error) {
    cloudClientId = cloudClientId || createId("client");
    return cloudClientId;
  }
}

function byteLength(text) {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(String(text || "")).length;
  if (typeof Blob !== "undefined") return new Blob([String(text || "")]).size;
  return String(text || "").length;
}

function isCloudVersionConflict(response, payload) {
  const status = payload?.error?.status || "";
  return response.status === 409 || response.status === 412 || (response.status === 404 && cloudStateUpdateTime) || status === "ABORTED" || status === "FAILED_PRECONDITION";
}

function cloudStateConflictError(message) {
  const error = new Error(CLOUD_STATE_CONFLICT_MESSAGE);
  error.cloudStateConflict = true;
  error.details = message;
  return error;
}

function notifyCloudSyncError(message) {
  const toast = document.querySelector("#toast");
  if (toast && typeof showToast === "function") {
    showToast(message);
  }
}

async function fetchFirestoreDocument(path, token, options = {}) {
  const { response, payload } = await firebaseFetchJson(firestoreDocumentUrl(path), {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  if (response.status === 404 && options.allowMissing) return null;
  if (!response.ok) {
    throw firebaseRequestError(payload, response);
  }
  return payload;
}

async function listFirestoreCollection(parentPath, collectionId, token) {
  const documents = [];
  const seenPageTokens = new Set();
  let pageToken = "";
  do {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
    const { response, payload } = await firebaseFetchJson(`${FIRESTORE_DOCUMENTS_URL}/${parentPath}/${collectionId}?pageSize=300${tokenParam}`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (response.status === 404) return documents;
    if (!response.ok) {
      throw firebaseRequestError(payload, response);
    }
    documents.push(...(payload.documents || []));
    pageToken = payload.nextPageToken || "";
    if (pageToken && seenPageTokens.has(pageToken)) throw cloudSaveSafetyError("The saved records could not be fully loaded. Saving is paused.");
    seenPageTokens.add(pageToken);
  } while (pageToken);
  return documents;
}

function orderedDocumentsFromCollection(documents, orderedIds = [], options = {}) {
  const byId = new Map();
  documents.forEach((document) => {
    const data = firestoreObjectFromDocument(document);
    const id = data.id || firestoreDocumentId(document.name);
    if (!id) return;
    byId.set(id, { ...data, id });
  });
  const ids = orderedIds.length ? orderedIds : options.useAllWhenNoOrder === false ? [] : [...byId.keys()];
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

function firestoreDocumentIds(documents = []) {
  return documents.map((document) => firestoreDocumentId(document.name)).filter(Boolean);
}

function advancesFromDocuments(documents, orderedIds = [], options = {}) {
  const byId = new Map();
  documents.forEach((document) => {
    const data = firestoreObjectFromDocument(document);
    const id = data.playerId || firestoreDocumentId(document.name);
    if (!id) return;
    byId.set(id, Number(data.amount || 0));
  });
  const ids = orderedIds.length ? orderedIds : options.useAllWhenNoOrder === false ? [] : [...byId.keys()];
  return Object.fromEntries(ids.map((id) => [id, byId.get(id)]).filter(([, amount]) => Number(amount || 0) > 0));
}

function cloudCollectionIdsFromState(sourceState = {}) {
  const ids = emptyCloudCollectionIds();
  FIRESTORE_STRUCTURED_COLLECTIONS.forEach((spec) => {
    ids[spec.collectionId] = collectionItemsForSpec(sourceState, spec).map((item) => item?.id).filter(Boolean);
  });
  ids.advances = Object.keys(sourceState.advances || {}).filter((playerId) => Number(sourceState.advances[playerId] || 0) > 0);
  return ids;
}

function collectionItemsForSpec(sourceState = {}, spec = {}) {
  const items = Array.isArray(sourceState?.[spec.stateKey]) ? sourceState[spec.stateKey] : [];
  return spec.includeItem ? items.filter((item) => spec.includeItem(item)) : items;
}

function normalizeCloudCollectionIds(value = {}) {
  const ids = emptyCloudCollectionIds();
  FIRESTORE_STRUCTURED_COLLECTIONS.forEach((spec) => {
    ids[spec.collectionId] = Array.isArray(value?.[spec.collectionId]) ? value[spec.collectionId].filter(Boolean) : [];
  });
  ids.advances = Array.isArray(value?.advances) ? value.advances.filter(Boolean) : [];
  return ids;
}

function hasCloudCollectionOrder(value = {}, collectionId) {
  return Array.isArray(value?.[collectionId]);
}

function unionCloudCollectionIds(...sources) {
  const merged = emptyCloudCollectionIds();
  FIRESTORE_STRUCTURED_COLLECTIONS.forEach((spec) => {
    merged[spec.collectionId] = uniqueIds(sources.flatMap((source) => source?.[spec.collectionId] || []));
  });
  merged.advances = uniqueIds(sources.flatMap((source) => source?.advances || []));
  return merged;
}

function emptyCloudCollectionIds() {
  return Object.fromEntries([...FIRESTORE_STRUCTURED_COLLECTIONS.map((spec) => [spec.collectionId, []]), ["advances", []]]);
}

function firestoreDocumentName(path) {
  return `projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents/${path}`;
}

function firestoreDocumentUrl(path) {
  return `${FIRESTORE_DOCUMENTS_URL}/${path}`;
}

function firestoreDocumentId(documentName = "") {
  return String(documentName || "").split("/").pop() || "";
}

function firestoreObjectFromDocument(document = {}) {
  return firestoreObjectFromFields(document.fields || {});
}

function firestoreObjectFromFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, jsonFromFirestoreValue(value)]));
}

function jsonFromFirestoreValue(field = {}) {
  if ("nullValue" in field) return null;
  if ("booleanValue" in field) return Boolean(field.booleanValue);
  if ("integerValue" in field) return Number(field.integerValue || 0);
  if ("doubleValue" in field) return Number(field.doubleValue || 0);
  if ("timestampValue" in field) return field.timestampValue || "";
  if ("stringValue" in field) return field.stringValue || "";
  if ("arrayValue" in field) return (field.arrayValue.values || []).map((item) => jsonFromFirestoreValue(item));
  if ("mapValue" in field) return firestoreObjectFromFields(field.mapValue.fields || {});
  return null;
}

function firestoreFieldsFromObject(value = {}) {
  const fields = {};
  Object.entries(value || {}).forEach(([key, fieldValue]) => {
    if (fieldValue !== undefined) fields[key] = firestoreValueFromJson(fieldValue);
  });
  return fields;
}

function firestoreValueFromJson(value) {
  if (value === undefined || value === null) return { nullValue: "NULL_VALUE" };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => firestoreValueFromJson(item))
      }
    };
  }
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { doubleValue: 0 };
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "object") {
    return {
      mapValue: {
        fields: firestoreFieldsFromObject(value)
      }
    };
  }
  return { stringValue: String(value) };
}

function normalizeFirebaseSession(payload) {
  return {
    idToken: payload.idToken,
    refreshToken: payload.refreshToken,
    localId: payload.localId,
    email: payload.email || "",
    expiresAt: Date.now() + Number(payload.expiresIn || 3600) * 1000
  };
}

function loadFirebaseAuthSession() {
  try {
    const stored = localStorage.getItem(FIREBASE_AUTH_STORAGE_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch (error) {
    return null;
  }
}

function saveFirebaseAuthSession(session) {
  try {
    localStorage.setItem(FIREBASE_AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch (error) {
    console.warn("Could not save Firebase session", error);
  }
}

function clearFirebaseAuthSession() {
  try {
    localStorage.removeItem(FIREBASE_AUTH_STORAGE_KEY);
  } catch (error) {
    console.warn("Could not clear Firebase session", error);
  }
}

async function firebaseRequest(url, options = {}) {
  const request = {
    method: options.method || "GET",
    headers: {
      ...(options.headers || {})
    }
  };
  if (options.body) {
    request.headers["Content-Type"] = "application/json";
    request.body = JSON.stringify(options.body);
  }
  if (options.form) {
    request.headers["Content-Type"] = "application/x-www-form-urlencoded";
    request.body = new URLSearchParams(options.form).toString();
  }
  const { response, payload } = await firebaseFetchJson(url, request);
  if (!response.ok) {
    throw firebaseRequestError(payload, response);
  }
  return payload;
}

async function firebaseFetchJson(url, request) {
  const controller = new AbortController();
  let timeout;
  let response;
  const deadline = new Promise((resolve, reject) => {
    timeout = setTimeout(() => {
      const error = new Error("The data request timed out.");
      error.firebaseRequestTimeout = true;
      reject(error);
      controller.abort();
    }, FIREBASE_REQUEST_TIMEOUT_MS);
  });
  try {
    // The deadline covers response-body reads too. This layer never retries requests.
    return await Promise.race([deadline, (async () => {
      response = await fetch(url, { ...request, signal: controller.signal });
      let payload;
      try {
        payload = await response.json();
      } catch (error) {
        if (response.ok || controller.signal.aborted) throw error;
        payload = null;
      }
      return { response, payload };
    })()]);
  } catch (error) {
    if (response) {
      error.status = response.status;
      error.serviceQuotaExceeded = response.status === 429;
    }
    if (error?.name === "TypeError") error.firebaseNetworkFailure = true;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function firebaseRequestError(payload, response) {
  const error = new Error(firebaseErrorText(payload, response));
  error.status = response.status;
  error.code = payload?.error?.status || "";
  error.serviceQuotaExceeded = response.status === 429 || error.code === "RESOURCE_EXHAUSTED";
  return error;
}

function userFacingDataLoadError(error) {
  return error?.serviceQuotaExceeded ? SERVICE_LIMIT_MESSAGE : DATA_LOAD_ERROR_MESSAGE;
}

function firebaseErrorText(payload, response) {
  const message = payload?.error?.message || payload?.error?.status || response.statusText;
  if (message === "EMAIL_NOT_FOUND" || message === "INVALID_PASSWORD" || message === "INVALID_LOGIN_CREDENTIALS") {
    return "Email or password is incorrect.";
  }
  if (message === "PERMISSION_DENIED") {
    return "This account does not have AD Smashers access.";
  }
  return message || "Firebase request failed.";
}
