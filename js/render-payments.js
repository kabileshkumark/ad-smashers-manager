function normalizeSearchTerm(value) {
  return String(value || "").trim().toLowerCase();
}

function matchesSearch(text, searchTerm) {
  return !searchTerm || normalizeSearchTerm(text).includes(searchTerm);
}

function playerBalanceSearchText(player) {
  const ledger = playerLedger(player.id);
  const roleCovered = playerSessionRoleCoveredAmount(player.id);
  return [
    player.name,
    player.displayName,
    player.paymentMethod,
    player.preferredDays,
    normalizeSkillLevel(player.skillLevel),
    currency(playerBalance(player.id)),
    playerAvailableAdvance(player.id) ? currency(playerAvailableAdvance(player.id)) : "",
    currency(playerCoveredAmount(player.id)),
    roleCovered ? `covered ${currency(roleCovered)}` : "",
    ...ledger.map((item) => `${item.label} ${currency(item.outstanding)}`)
  ].join(" ");
}

function paymentGroupSearchText(group) {
  return [
    group.name,
    getPlayerName(group.payerId),
    paymentGroupMemberNames(group),
    currency(paymentGroupBalance(group))
  ].join(" ");
}

function advanceSearchText(player) {
  const summary = playerAdvanceSummary(player.id);
  return [
    player.name,
    player.displayName,
    "advance",
    currency(summary.received),
    currency(summary.deducted),
    currency(summary.balance)
  ].join(" ");
}

function activitySearchText(activity) {
  const playerNames = (activity.playerIds || []).map((id) => getPlayerName(id)).join(" ");
  const payerNames = activityPayerIds(activity).map((id) => getPlayerName(id)).join(" ");
  return [
    activity.name,
    activity.notes,
    formatDate(activity.date),
    payerNames,
    playerNames,
    currency(activity.totalPaid)
  ].join(" ");
}

function renderPaymentsSearch(value) {
  return `
    <label class="search-field payments-search" aria-label="Search payments">
      ${icon("search")}
      <input class="input" type="search" data-payments-search value="${escapeAttr(value)}" placeholder="Search payments" autocomplete="off" />
    </label>
  `;
}

function paymentStatusVisible(key, defaultVisible = false) {
  return uiState[key] === undefined ? defaultVisible : Boolean(uiState[key]);
}

function renderPaymentVisibility(scope, clearKey, multiple = false) {
  const options = multiple ? [[`show${scope}Due`, "due", "clock", true], [`show${scope}Credit`, "credit", "wallet", true], [clearKey, "cleared", "check", false]] : [[clearKey, "cleared", "check", false]];
  return `<div class="payment-visibility-controls" role="group" aria-label="${scope} visibility">${options.map(([key,label,glyph,defaultVisible]) => {
    const visible = paymentStatusVisible(key,defaultVisible);
    const title = `${visible ? "Hide" : "Show"} ${label}${scope === "Balances" && label === "credit" ? " and advance balances" : ""}`;
    return `<button class="btn icon-only payment-visibility-toggle" type="button" data-action="toggle-cleared-payments" data-filter="${key}" data-default-visible="${defaultVisible}" data-status="${label}" aria-pressed="${visible}" aria-label="${title}" title="${title}">${icon(glyph)}</button>`;
  }).join("")}</div>`;
}

function paymentMatchesVisibility(scope, clearKey, due, credit) {
  return (due > 0 && paymentStatusVisible(`show${scope}Due`,true)) || (credit > 0 && paymentStatusVisible(`show${scope}Credit`,true)) || (due <= 0 && credit <= 0 && paymentStatusVisible(clearKey));
}

function renderDiscontinuedPaymentGroups() {
  const groups = (state.paymentGroups || []).filter(group => group.active !== false && group.discontinuedAt);
  return groups.length ? `<details><summary>Discontinued groups (${groups.length})</summary>${groups.map(group => `<article class="row-card"><h3>${escapeHtml(group.name)}</h3><div class="toolbar"><button class="btn icon-only" data-action="open-group-payment-history" data-payment-group="${escapeAttr(group.id)}" aria-label="History for ${escapeAttr(group.name)}" title="History">${icon("history")}</button><button class="btn icon-only" data-action="restore-payment-group" data-payment-group="${escapeAttr(group.id)}" aria-label="Restore ${escapeAttr(group.name)}" title="Restore">${icon("refresh")}</button></div></article>`).join("")}</details>` : "";
}

function renderPayments() {
  const activePlayers = activePlayersAlphabetical();
  const financePlayers = ledgerPlayersAlphabetical();
  const balancePlayers = balancePlayersOrder(financePlayers.filter((player) => playerIsSelectable(player) && paymentMatchesVisibility("Balances", "showClearedBalances", playerBalance(player.id), playerRemainingAdvance(player.id) + playerRemainingCredit(player.id))));
  const advancePlayers = advancePlayersOrder(financePlayers).filter(player => playerIsSelectable(player) && (uiState.showClearedAdvances || playerRemainingAdvance(player.id) > 0));
  const totalOwed = financePlayers.reduce((total, player) => total + playerBalance(player.id), 0);
  const activities = [...(state.activities || [])].sort((a, b) => `${b.date}${b.name}`.localeCompare(`${a.date}${a.name}`));
  const shuttleActivities = activities.filter((activity) => activityIsShuttle(activity));
  const sharedActivities = activities.filter((activity) => !activityIsShuttle(activity) && paymentMatchesVisibility("Activities", "showClearedActivities", activityOutstandingAfterCoverage(activity), activityGeneratedCreditTotal(activity)));
  const paymentGroups = paymentGroupsList().filter(group => uiState.showClearedGroups || paymentGroupBalance(group) > 0);
  const paymentsSearch = String(uiState.paymentsSearch || "");
  const searchTerm = normalizeSearchTerm(paymentsSearch);
  const archivedBalancePlayers = balancePlayersOrder(financePlayers.filter(player => player.archivedAt && paymentMatchesVisibility("Balances", "showClearedBalances", playerBalance(player.id), playerRemainingAdvance(player.id) + playerRemainingCredit(player.id)) && (!searchTerm || matchesSearch(playerBalanceSearchText(player), searchTerm))));
  const filteredBalancePlayers = searchTerm ? balancePlayers.filter((player) => matchesSearch(playerBalanceSearchText(player), searchTerm)) : balancePlayers;
  const filteredAdvancePlayers = searchTerm ? advancePlayers.filter((player) => matchesSearch(advanceSearchText(player), searchTerm)) : advancePlayers;
  const filteredPaymentGroups = searchTerm ? paymentGroups.filter((group) => matchesSearch(paymentGroupSearchText(group), searchTerm)) : paymentGroups;
  const filteredShuttleActivities = searchTerm ? shuttleActivities.filter((activity) => matchesSearch(activitySearchText(activity), searchTerm)) : shuttleActivities;
  const filteredActivities = searchTerm ? sharedActivities.filter((activity) => matchesSearch(activitySearchText(activity), searchTerm)) : sharedActivities;
  const filteredOwed = filteredBalancePlayers.reduce((total, player) => total + playerBalance(player.id), 0);
  return `
    <section class="page">
      <div class="page-heading">
        <div>
          <h1>Payments</h1>
          <p class="page-kicker">Player balances, manual payments, and shared activity splits.</p>
        </div>
        <div class="toolbar nowrap">
          <button class="btn icon-only" type="button" data-action="open-group-payment-modal" aria-label="Group payment" title="Group payment">${icon("users")}</button>
          <button class="btn primary icon-only" type="button" data-action="open-activity-modal" aria-label="Add activity" title="Add activity">${icon("plus")}</button>
        </div>
      </div>
      ${renderPaymentsSearch(paymentsSearch)}
      ${renderPaymentGroupsPanel(filteredPaymentGroups, Boolean(searchTerm))}
      ${renderDiscontinuedPaymentGroups()}
      ${renderAdvancePanel(filteredAdvancePlayers, activePlayers, Boolean(searchTerm))}
      <section class="panel">
        <div class="section-heading payment-section-heading">
          <div>
            <h2>Player Balances</h2>
            <p>${searchTerm ? `${currency(filteredOwed)} shown, ${currency(totalOwed)} owed across all players` : `${currency(totalOwed)} owed across all players`}</p>
          </div>
          ${renderPaymentVisibility("Balances", "showClearedBalances", true)}
        </div>
        <div class="payment-ledger-list">
          ${filteredBalancePlayers.length ? filteredBalancePlayers.map((player) => renderPlayerBalanceRow(player)).join("") : `<div class="empty">No player balances match the current filters.</div>`}
        </div>
        ${financePlayers.some(player => player.archivedAt) ? `<details><summary>Discontinued player balances (${archivedBalancePlayers.length})</summary>${archivedBalancePlayers.length ? archivedBalancePlayers.map(renderPlayerBalanceRow).join("") : '<div class="empty">No player balances match the current filters.</div>'}</details>` : ""}
      </section>
      <section class="panel">
        <div class="section-heading payment-section-heading">
          <div>
            <h2>Activities</h2>
            <p>Dinner or other shared costs split across selected players</p>
          </div>
          ${renderPaymentVisibility("Activities", "showClearedActivities", true)}
        </div>
        <div class="activity-list">
          ${filteredActivities.length ? filteredActivities.map((activity) => renderActivityRow(activity)).join("") : `<div class="empty">No activities match the current filters.</div>`}
        </div>
      </section>
      ${renderShuttleSpentPanel(filteredShuttleActivities, Boolean(searchTerm))}
    </section>
  `;
}

function renderShuttleSpentPanel(activities, isFiltered = false) {
  const total = activities.reduce((sum, activity) => sum + Number(activity.totalPaid || 0), 0);
  return `
    <section class="panel shuttle-spent-panel">
      <div class="section-heading">
        <div>
          <h2>Shuttle Spent</h2>
          <p>${currency(total)} ${isFiltered ? "shown" : "logged"} for shuttle purchases.</p>
        </div>
      </div>
      <div class="activity-list">
        ${activities.length || !isFiltered ? renderShuttleSpentSummaryCard(activities, isFiltered) : `<div class="empty">No matching shuttle purchases.</div>`}
      </div>
    </section>
  `;
}

function renderShuttleSpentSummaryCard(activities, isFiltered = false) {
  const total = activities.reduce((sum, activity) => sum + Number(activity.totalPaid || 0), 0);
  const latestActivity = [...activities].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0];
  const payerNames = uniqueIds(activities.map((activity) => activity.paidById).filter(Boolean)).map(getPlayerName).filter(Boolean);
  const payerText = payerNames.length > 2 ? `${payerNames.slice(0, 2).join(", ")} + ${payerNames.length - 2}` : payerNames.join(", ") || "Not set";
  return `
    <article class="row-card activity-row shuttle-spent-summary-card">
      <div class="row-main activity-row-header shuttle-spent-summary-header">
        <div class="activity-row-title-block">
          <div class="activity-title-line">
            <h3 class="row-title">Shuttle Purchases</h3>
            <span class="badge teal">${currency(total)}</span>
          </div>
          <p class="row-subtitle">${activities.length} ${activities.length === 1 ? "purchase" : "purchases"} ${isFiltered ? "shown" : "logged"}</p>
        </div>
        <div class="activity-row-actions shuttle-spent-actions">
          <button class="btn primary icon-only" type="button" data-action="open-shuttle-purchase-modal" aria-label="Add shuttle purchase" title="Add shuttle purchase">${icon("plus")}</button>
          <button class="btn icon-only" type="button" data-action="open-shuttle-spent-history" ${activities.length ? "" : "disabled"} aria-label="Shuttle purchase history" title="Purchase history">${icon("history")}</button>
        </div>
      </div>
      <div class="meta-grid activity-meta-grid">
        <div class="meta"><span>Total Spent</span><strong>${currency(total)}</strong></div>
        <div class="meta"><span>Purchases</span><strong>${activities.length}</strong></div>
        <div class="meta"><span>Last Purchase</span><strong>${latestActivity?.date ? escapeHtml(formatDate(latestActivity.date)) : "Not set"}</strong></div>
        <div class="meta"><span>Paid by</span><strong>${escapeHtml(payerText)}</strong></div>
      </div>
    </article>
  `;
}

function renderShuttlePurchaseModal() {
  const playerId = activityDraft.paidById || defaultShuttlePurchasePlayerId();
  const playerName = playerId ? getPlayerName(playerId) : "Kabilesh";
  const isEditing = Boolean(activityDraft.id);
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <form class="modal-card activity-modal shuttle-purchase-modal" data-form="activity" role="dialog" aria-modal="true" aria-labelledby="shuttle-purchase-modal-title">
        <input type="hidden" name="id" value="${escapeAttr(activityDraft.id || "")}" />
        <input type="hidden" name="name" value="Shuttle" />
        <input type="hidden" name="date" value="${escapeAttr(activityDraft.date || new Date().toISOString().slice(0, 10))}" />
        <input type="hidden" name="paidById" value="${escapeAttr(playerId)}" />
        <input type="hidden" name="playerIds" value="${escapeAttr(playerId)}" />
        <input type="hidden" name="shuttlePurchase" value="true" />
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="shuttle-purchase-modal-title">${isEditing ? "Edit Shuttle Purchase" : "Add Shuttle Purchase"}</h2>
            <p>Logged as Shuttle, paid by ${escapeHtml(playerName)}.</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="form-grid">
          <div class="shuttle-purchase-locks">
            <div class="meta"><span>Activity</span><strong>Shuttle</strong></div>
            <div class="meta"><span>Paid by</span><strong>${escapeHtml(playerName)}</strong></div>
            <div class="meta"><span>Players</span><strong>${escapeHtml(playerName)}</strong></div>
          </div>
          <label class="field">
            <span>Total Paid</span>
            <input class="input" type="number" name="totalPaid" min="0" step="0.01" inputmode="decimal" value="${escapeAttr(activityDraft.totalPaid || "")}" autofocus />
          </label>
          <label class="field activity-notes-field">
            <span>Notes</span>
            <textarea class="textarea" name="notes">${escapeHtml(activityDraft.notes || "")}</textarea>
          </label>
        </div>
        <div class="toolbar nowrap confirm-actions">
          <button class="btn" type="button" data-action="cancel-activity-edit">Cancel</button>
          <button class="btn primary" type="submit">${isEditing ? "Save Purchase" : "Add Purchase"}</button>
        </div>
      </form>
    </div>
  `;
}

function renderShuttleSpentHistoryModal() {
  const activities = [...(state.activities || [])]
    .filter((activity) => activityIsShuttle(activity))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }));
  const total = activities.reduce((sum, activity) => sum + Number(activity.totalPaid || 0), 0);
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-card payment-history-modal" role="dialog" aria-modal="true" aria-labelledby="shuttle-spent-history-modal-title">
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="shuttle-spent-history-modal-title">Shuttle Purchase History</h2>
            <p>${currency(total)} across ${activities.length} ${activities.length === 1 ? "purchase" : "purchases"}</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="payment-history-list">
          ${activities.length ? activities.map((activity) => renderShuttleSpentHistoryRow(activity)).join("") : `<div class="empty">No shuttle purchases logged yet.</div>`}
        </div>
      </div>
    </div>
  `;
}

function renderShuttleSpentHistoryRow(activity) {
  const payerName = activityPayerName(activity);
  const notes = String(activity.notes || "").trim();
  return `
    <article class="row-card payment-history-item shuttle-spent-history-row">
      <div class="row-main">
        <div>
          <h3 class="row-title">${escapeHtml(activity.name || "Shuttle")}</h3>
          <p class="row-subtitle">${activity.date ? escapeHtml(formatDate(activity.date)) : "Date not set"} - paid by ${escapeHtml(payerName)}</p>
          ${notes ? `<p class="row-subtitle activity-notes"><strong>Notes:</strong> ${escapeHtml(notes)}</p>` : ""}
        </div>
        <div class="toolbar nowrap">
          <span class="badge teal">${currency(activity.totalPaid)}</span>
          <button class="btn icon-only" type="button" data-action="edit-activity" data-activity="${escapeAttr(activity.id)}" aria-label="Edit ${escapeAttr(activity.name || "shuttle purchase")}" title="Edit">${icon("edit")}</button>
          <button class="btn icon-only danger" type="button" data-action="delete-activity" data-activity="${escapeAttr(activity.id)}" aria-label="Delete ${escapeAttr(activity.name || "shuttle purchase")}" title="Delete">${icon("trash")}</button>
        </div>
      </div>
    </article>
  `;
}

function renderPaymentGroupsPanel(groups, isFiltered = false) {
  return `
    <section class="panel payment-groups-panel">
      <div class="section-heading payment-section-heading">
        <div>
          <h2>Payment Groups</h2>
          <p>Save couples, roommates, or regular split groups for one-click payment.</p>
        </div>
        ${renderPaymentVisibility("Groups", "showClearedGroups")}
      </div>
      <div class="payment-group-grid">
        ${
          groups.length
            ? groups.map((group) => renderPaymentGroupCard(group)).join("")
            : `<div class="empty">No payment groups match the current filters.</div>`
        }
      </div>
    </section>
  `;
}

function renderPaymentGroupCard(group) {
  const summary = paymentGroupCoverageSummary(group);
  const balance = summary.balance;
  const memberCount = paymentGroupMemberCount(group);
  const payerName = group.payerId ? getPlayerName(group.payerId) : "Not set";
  const historyItems = paymentGroupTransactions(group.id);
  const balanceLabel = balance > 0 ? `${currency(balance)} due` : "Clear";
  const balanceClass = balance > 0 ? "gold" : "green";
  return `
    <form class="row-card payment-group-card" data-form="payment-group-payment">
      <input type="hidden" name="groupId" value="${escapeAttr(group.id)}" />
      <div class="row-main payment-group-header">
        <div class="payment-group-info">
          <div class="payment-group-title-line">
            <h3 class="row-title">${escapeHtml(group.name || "Payment Group")}</h3>
            <span class="badge ${balanceClass}">${balanceLabel}</span>
          </div>
          <div class="payment-group-details">
            <p class="row-subtitle">Default payer: ${escapeHtml(payerName)} - ${memberCount} members</p>
            <p class="row-subtitle payment-group-members">${escapeHtml(paymentGroupMemberNames(group))}</p>
          </div>
        </div>
        <div class="payment-group-actions">
          <label class="field compact-field payment-group-amount-field">
            <span class="visually-hidden">Paid Amount</span>
            <input class="input" type="number" name="amountPaid" min="0" step="0.01" inputmode="decimal" autocomplete="off" placeholder="0" />
          </label>
          <button class="btn primary icon-only" type="submit" ${balance > 0 ? "" : "disabled"} aria-label="Apply group payment for ${escapeAttr(group.name || "group")}" title="Apply group payment">${icon("wallet")}</button>
          <button class="btn icon-only" type="button" data-action="open-payment-group-summary" data-payment-group="${escapeAttr(group.id)}" aria-label="View payment summary for ${escapeAttr(group.name || "group")}" title="View Payment Summary">${icon("eye")}</button>
          <button class="btn icon-only" type="button" data-action="open-group-payment-history" data-payment-group="${escapeAttr(group.id)}" ${historyItems.length ? "" : "disabled"} aria-label="Payment history for ${escapeAttr(group.name || "group")}" title="Payment history">${icon("history")}</button>
          <button class="btn icon-only" type="button" data-action="edit-payment-group" data-payment-group="${escapeAttr(group.id)}" aria-label="Edit ${escapeAttr(group.name || "group")}" title="Edit">${icon("edit")}</button>
          <button class="btn icon-only" type="button" data-action="delete-payment-group" data-payment-group="${escapeAttr(group.id)}" aria-label="Discontinue ${escapeAttr(group.name || "group")}" title="Discontinue">${icon("pause")}</button>
        </div>
      </div>
    </form>
  `;
}

function renderAdvancePanel(players, activePlayers, isFiltered = false) {
  const totalReceived = players.reduce((sum, player) => sum + playerAdvanceSummary(player.id).received, 0);
  const totalDeducted = players.reduce((sum, player) => sum + playerAdvanceSummary(player.id).deducted, 0);
  const totalBalance = players.reduce((sum, player) => sum + playerAdvanceSummary(player.id).balance, 0);
  const subtitle = isFiltered
    ? `${currency(totalBalance)} balance shown from ${currency(totalReceived)} advance`
    : `${currency(totalBalance)} balance after ${currency(totalDeducted)} deducted`;
  return `
    <section class="panel advance-panel">
      <div class="section-heading payment-section-heading">
        <div>
          <h2>Advance</h2>
          <p>${subtitle}</p>
        </div>
        ${renderPaymentVisibility("Advances", "showClearedAdvances")}
      </div>
      <form class="row-card advance-payment-form" data-form="advance-payment">
        <div class="row-main advance-payment-grid">
          ${renderPlayerSelectField("playerId", "Player", "", activePlayers)}
          <label class="field advance-amount-field">
            <span>Advance Paid</span>
            <input class="input" type="number" name="amountPaid" min="0" step="0.01" inputmode="decimal" placeholder="0" />
          </label>
          <button class="btn primary icon-only" type="submit" ${activePlayers.length ? "" : "disabled"} aria-label="Add advance" title="Add Advance">${icon("wallet")}</button>
        </div>
      </form>
      <div class="advance-list">
        ${players.length ? players.map((player) => renderAdvanceRow(player)).join("") : `<div class="empty">No advances match the current filters.</div>`}
      </div>
    </section>
  `;
}

function renderAdvanceRow(player) {
  const playerLabel = player.name || player.displayName || "Player";
  const summary = playerAdvanceSummary(player.id);
  return `
    <article class="row-card advance-row">
      <div class="row-main">
        <div>
          <div class="activity-title-line">
            <h3 class="row-title">${escapeHtml(playerLabel)}</h3>
            <span class="badge ${summary.balance ? "teal" : "green"}">${currency(summary.balance)} balance</span>
          </div>
          <div class="meta-grid advance-meta-grid">
            <div class="meta"><span>Advance Paid</span><strong>${currency(summary.received)}</strong></div>
            <div class="meta"><span>Deducted</span><strong>${currency(summary.deducted)}</strong></div>
            <div class="meta"><span>Balance</span><strong>${currency(summary.balance)}</strong></div>
          </div>
        </div>
        <div class="advance-row-actions">
          <button class="btn icon-only" type="button" data-action="open-player-advance-details" data-player="${escapeAttr(player.id)}" aria-label="View advance summary for ${escapeAttr(playerLabel)}" title="View Advance Summary">${icon("eye")}</button>
          <button class="btn icon-only" type="button" data-action="open-player-advance-history" data-player="${escapeAttr(player.id)}" aria-label="Advance history for ${escapeAttr(playerLabel)}" title="Advance History">${icon("history")}</button>
        </div>
      </div>
    </article>
  `;
}

function renderAdvanceDetailsModal(playerId = "", mode = "latest") {
  const group = playerSingleAdvanceGroup(playerId);
  return renderPaymentStatementModal({ playerId: group ? "" : playerId, groupId: group?.id || "", mode, advance: true });
}

function renderAdvanceHistoryModal(playerId = "") {
  const player = getPlayer(playerId);
  const playerName = player?.name || player?.displayName || "Player";
  const summaries = [...playerAdvanceHistorySummaries(playerId)].reverse();
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-card payment-history-modal" role="dialog" aria-modal="true" aria-labelledby="advance-history-modal-title">
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="advance-history-modal-title">Advance History</h2>
            <p>${escapeHtml(playerName)}</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="payment-history-list">
          ${
            summaries.length
              ? summaries.map((summary) => renderAdvanceHistoryRow(summary)).join("")
              : `<div class="empty">No advance payments recorded yet.</div>`
          }
        </div>
      </div>
    </div>
  `;
}

function renderAdvanceHistoryRow(summary) {
  const isActive = !summary.reversed;
  const canPurge = paymentTransactionCanBePurged(summary.transaction);
  const activity = summary.activityId ? state.activities.find((item) => item.id === summary.activityId) : null;
  return `
    <article class="row-card payment-transaction-row advance-history-row">
      <div class="row-main">
        <div>
          <h3 class="row-title">${activity ? escapeHtml(activity.name || "Activity") + " Payment" : "Advance Payment"}</h3>
          <p class="row-subtitle">${summary.date ? escapeHtml(formatDate(summary.date)) : "Date not set"} - Advance received ${currency(summary.received)}${isActive ? "" : ", transaction reversed"}</p>
        </div>
        <div class="toolbar nowrap">
          <span class="badge ${isActive ? "green" : "gold"}">${isActive ? currency(summary.received) : "Reversed"}</span>
          ${
            activity
              ? `<button class="btn icon-only" type="button" data-action="open-activity-details" data-activity="${escapeAttr(activity.id)}" aria-label="View ${escapeAttr(activity.name || "activity")}" title="View Activity">${icon("eye")}</button>`
              : isActive && paymentTransactionCanBeReversed(summary.transaction)
              ? `<button class="btn icon-only danger" type="button" data-action="delete-payment-transaction" data-transaction="${escapeAttr(summary.id)}" aria-label="Delete or reverse advance payment" title="Delete or Reverse">${icon("trash")}</button>`
              : canPurge
                ? `<button class="btn icon-only danger" type="button" data-action="delete-reversed-payment-transaction" data-transaction="${escapeAttr(summary.id)}" aria-label="Permanently delete reversed advance record" title="Delete Reversed Record">${icon("trash")}</button>`
                : ""
          }
        </div>
      </div>
    </article>
  `;
}

function renderGroupPaymentHistoryModal(groupId = "") {
  const group = getPaymentGroup(groupId);
  const transactions = paymentGroupTransactions(groupId);
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-card payment-history-modal" role="dialog" aria-modal="true" aria-labelledby="group-payment-history-modal-title">
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="group-payment-history-modal-title">Payment History</h2>
            <p>${escapeHtml(group?.name || "Payment group")}</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="payment-history-list">
          ${transactions.length ? transactions.map((transaction) => renderGroupPaymentHistoryRow(transaction)).join("") : `<div class="empty">No recorded payment transactions yet.</div>`}
        </div>
      </div>
    </div>
  `;
}

function renderGroupPaymentHistoryRow(transaction) {
  const payerName = getPlayerName(transaction.paidById);
  const coveredNames = uniqueIds(transaction.playerIds || []).map(getPlayerName).filter(Boolean);
  const coveredLabel = coveredNames.length > 3 ? `${coveredNames.slice(0, 3).join(", ")} + ${coveredNames.length - 3} more` : coveredNames.join(", ");
  const group = getPaymentGroup(transaction.groupId);
  const isAdvance = transaction.type === "advance-payment";
  const title = isAdvance ? "Advance Payment" : transaction.type === "player-payment" ? "Player Payment" : group?.name || "Group Payment";
  const creditUsed = paymentTransactionCreditUsed(transaction);
  const creditUsedText = creditUsed > 0 ? `, ${currency(creditUsed)} Credit used` : "";
  const creditAddedText = Number(transaction.advanceAmount || 0) > 0 ? `, ${currency(transaction.advanceAmount)} Credit added` : "";
  const isActive = paymentTransactionIsActive(transaction);
  const isMigrated = transaction.status === "migrated";
  const canPurge = paymentTransactionCanBePurged(transaction);
  const paymentBadge = !isActive ? "Reversed" : isMigrated ? "Migrated" : `${currency(transaction.amountPaid)} cash`;
  const paymentBadgeClass = isActive && !isMigrated ? "green" : "gold";
  const detail = isAdvance ? `Advance received ${currency(transaction.amountPaid)}`
    : `${currency(Number(transaction.appliedAmount || 0))} applied${creditUsedText}${creditAddedText}`;
  return `
    <article class="row-card payment-transaction-row">
      <div class="row-main">
        <div>
          <h3 class="row-title">${escapeHtml(title)}</h3>
          <p class="row-subtitle">${escapeHtml(formatDate(transaction.date))} - paid by ${escapeHtml(payerName)} for ${escapeHtml(coveredLabel || "players")}</p>
          <p class="row-subtitle">${escapeHtml(detail)}${!isActive ? ", transaction reversed" : isMigrated ? `, ${currency(transaction.migratedCreditAmount)} corrected to canonical Credit` : ""}</p>
        </div>
        <div class="toolbar nowrap">
          <span class="badge ${paymentBadgeClass}">${paymentBadge}</span>
          ${
            isActive && !isMigrated
              ? `<button class="btn icon-only danger" type="button" data-action="delete-payment-transaction" data-transaction="${escapeAttr(transaction.id)}" aria-label="Delete or reverse payment" title="Delete or Reverse">${icon("trash")}</button>`
              : canPurge
                ? `<button class="btn icon-only danger" type="button" data-action="delete-reversed-payment-transaction" data-transaction="${escapeAttr(transaction.id)}" aria-label="Permanently delete reversed payment record" title="Delete Reversed Record">${icon("trash")}</button>`
                : ""
          }
        </div>
      </div>
    </article>
  `;
}

function renderActivityModal() {
  const players = selectablePlayersIncluding([...activityDraft.playerIds, ...(activityDraft.contributions || []).map((item) => item.playerId)]);
  const isEditing = Boolean(activityDraft.id);
  const ownerId = isEditing
    ? activitySettlementOwnerId((state.activities || []).find((activity) => activity.id === activityDraft.id))
    : state.settings?.organizerPlayerId || "";
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <form class="modal-card activity-modal" data-form="activity" role="dialog" aria-modal="true" aria-labelledby="activity-modal-title">
        <input type="hidden" name="id" value="${escapeAttr(activityDraft.id || "")}" />
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="activity-modal-title">${isEditing ? "Edit Activity" : "Add Activity"}</h2>
            <p>${isEditing ? "Update this shared cost split." : "Split dinner or other shared costs across selected players."}</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="form-grid">
          <div class="session-form-row two">
            ${field("name", "Activity Name", "text", activityDraft.name, "activity")}
            ${field("date", "Date", "date", activityDraft.date || new Date().toISOString().slice(0, 10), "activity")}
          </div>
          <div class="session-form-row two">
            ${numberField("totalPaid", "Total Paid", activityDraft.totalPaid, 0, "activity")}
            <div class="field activity-owner-field">
              <span>Settlement Owner</span>
              <div class="activity-owner-value">${ownerId ? escapeHtml(getPlayerName(ownerId)) : "Select Organizer in Settings"}</div>
            </div>
          </div>
          ${renderActivityContributions(players)}
          ${renderActivityPlayerPicker(players)}
          ${renderActivitySplitEditor()}
          <label class="field activity-notes-field">
            <span>Notes</span>
            <textarea class="textarea" name="notes">${escapeHtml(activityDraft.notes || "")}</textarea>
          </label>
        </div>
        <div class="toolbar nowrap confirm-actions">
          <button class="btn" type="button" data-action="cancel-activity-edit">Cancel</button>
          <button class="btn primary" type="submit">${isEditing ? "Save Activity" : "Add Activity"}</button>
        </div>
      </form>
    </div>
  `;
}

function renderActivityContributions(players) {
  const contributions = activityDraft.contributions?.length
    ? activityDraft.contributions
    : activityDraft.paidById
      ? [{ playerId: activityDraft.paidById, amount: activityDraft.totalPaid || "" }]
      : [{ playerId: "", amount: "" }];
  const selectedIds = contributions.map((contribution) => contribution.playerId).filter(Boolean);
  const contributionTotal = contributions.reduce((total, contribution) => total + Number(contribution.amount || 0), 0);
  return `
    <section class="activity-form-section activity-contributions-section">
      <div class="activity-form-section-heading">
        <span>Paid by</span>
        <div class="toolbar nowrap">
          <span class="badge teal" data-activity-contribution-total>${currency(contributionTotal)}</span>
          <button class="btn icon-only" type="button" data-action="activity-add-contribution" ${players.length ? "" : "disabled"} aria-label="Add payer" title="Add Payer">${icon("plus")}</button>
        </div>
      </div>
      <div class="activity-contribution-list">
        ${contributions.map((contribution, index) => `
          <div class="activity-contribution-row">
            <label class="field compact-field">
              <span class="visually-hidden">Payer ${index + 1}</span>
              <select class="select" name="contributionPlayerId" ${players.length ? "" : "disabled"} aria-label="Payer ${index + 1}">
                <option value="" ${contribution.playerId ? "" : "selected"}>Select payer</option>
                ${players.map((player) => {
                  const isSelected = player.id === contribution.playerId;
                  const usedElsewhere = selectedIds.includes(player.id) && !isSelected;
                  return `<option value="${escapeAttr(player.id)}" ${isSelected ? "selected" : ""} ${usedElsewhere ? "disabled" : ""}>${escapeHtml(player.name || player.displayName || "Player")}</option>`;
                }).join("")}
              </select>
            </label>
            <label class="field compact-field activity-contribution-amount">
              <span class="visually-hidden">Amount paid by payer ${index + 1}</span>
              <input class="input" type="number" name="contributionAmount" min="0" step="0.01" inputmode="decimal" ${contributions.length === 1 ? "readonly" : ""} value="${escapeAttr(contributions.length === 1 ? activityDraft.totalPaid || "" : contribution.amount ?? "")}" placeholder="0" aria-label="Amount paid by payer ${index + 1}" />
            </label>
            <button class="btn icon-only danger" type="button" data-action="activity-remove-contribution" data-contribution-index="${index}" ${contributions.length > 1 ? "" : "disabled"} aria-label="Remove payer ${index + 1}" title="Remove Payer">${icon("trash")}</button>
          </div>
        `).join("")}
      </div>
    </section>
  `;
}

function renderActivitySplitEditor() {
  const mode = normalizeActivitySplitMode(activityDraft.splitMode);
  const playerIds = uniqueIds(activityDraft.playerIds || []);
  const splitValues = activityDraft.splitValues || {};
  const previewActivity = {
    totalPaid: Number(activityDraft.totalPaid || 0),
    playerIds,
    splitMode: mode,
    splitValues,
    settlementOwnerId: state.settings?.organizerPlayerId || "",
    shares: {}
  };
  const preview = activitySplitValidation(previewActivity);
  const equalAmounts = mode === "equal" ? preview.amounts : {};
  const modes = [
    ["equal", "Equal", "equal"],
    ["manual", "Manual", "edit"],
    ["percentage", "Percentage", "percent"],
    ["shares", "No. of Shares", "shares"]
  ];
  return `
    <section class="activity-form-section activity-split-section">
      <div class="activity-form-section-heading"><span>Split</span></div>
      <div class="segmented-control activity-split-modes" role="radiogroup" aria-label="Activity split method">
        ${modes.map(([value, label, iconName]) => `
          <label class="activity-split-mode ${mode === value ? "active" : ""}" title="${escapeAttr(label)}">
            <input type="radio" name="splitMode" value="${value}" ${mode === value ? "checked" : ""} data-activity-split-mode aria-label="${escapeAttr(label)}" />
            <span class="activity-split-mode-icon">${icon(iconName)}</span>
          </label>
        `).join("")}
      </div>
      ${playerIds.length ? `
        <div class="activity-split-list">
          ${playerIds.map((playerId) => {
            const playerName = getPlayerName(playerId);
            if (mode === "equal") {
              return `<div class="activity-split-row activity-split-preview"><strong>${escapeHtml(playerName)}</strong><span data-activity-split-preview-player="${escapeAttr(playerId)}">${currency(equalAmounts[playerId] || 0)}</span></div>`;
            }
            const unit = mode === "manual" ? "AED" : mode === "percentage" ? "%" : "shares";
            const min = mode === "shares" ? 1 : 0;
            const step = mode === "shares" ? 1 : 0.01;
            const max = mode === "percentage" ? ` max="100"` : "";
            return `
              <label class="activity-split-row">
                <strong>${escapeHtml(playerName)}</strong>
                <span class="activity-split-input-wrap">
                  <input type="hidden" name="splitPlayerId" value="${escapeAttr(playerId)}" />
                  <input class="input" type="number" name="splitValue" min="${min}"${max} step="${step}" inputmode="decimal" value="${escapeAttr(splitValues[playerId] ?? "")}" aria-label="${escapeAttr(`${activitySplitLabel({ splitMode: mode })} split for ${playerName}`)}" />
                  <small>${unit}</small>
                </span>
              </label>
            `;
          }).join("")}
        </div>
      ` : ""}
    </section>
  `;
}

function renderActivityPlayerPicker(players) {
  const selectedPlayers = activityDraft.playerIds.map((id) => getPlayer(id)).filter((player) => player && player.active !== false);
  const selectedLabel = selectedPlayers.length
    ? `${selectedPlayers.length} selected: ${selectedPlayers.map((player) => player.name || player.displayName || "Player").join(", ")}`
    : players.length
      ? "Select players to split"
      : "Add players first";
  return `
    <label class="field activity-player-field">
      <span>Players</span>
      <div class="activity-player-control">
        <button class="btn icon-only" type="button" data-action="open-activity-players" ${players.length ? "" : "disabled"} aria-label="Select players for split" title="Players">${icon("users")}</button>
        <p class="activity-player-summary">${escapeHtml(selectedLabel)}</p>
      </div>
      ${activityDraft.playerIds.map((id) => `<input type="hidden" name="playerIds" value="${escapeAttr(id)}" />`).join("")}
    </label>
  `;
}

function renderGroupPaymentModal() {
  const players = selectablePlayersIncluding([...groupPaymentDraft.playerIds, groupPaymentDraft.paidById]);
  const selectedPlayers = groupPaymentDraft.playerIds.map((id) => getPlayer(id)).filter((player) => player && player.active !== false);
  const group = groupPaymentDraft.groupId ? getPaymentGroup(groupPaymentDraft.groupId) : null;
  const amountValue = groupPaymentDraft.amountPaid !== "" ? groupPaymentDraft.amountPaid : group ? String(paymentGroupBalance(group)) : "";
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <form class="modal-card group-payment-modal" data-form="group-payment" role="dialog" aria-modal="true" aria-labelledby="group-payment-modal-title">
        <input type="hidden" name="groupId" value="${escapeAttr(groupPaymentDraft.groupId || "")}" />
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="group-payment-modal-title">Group Payment</h2>
            <p>${group ? `Mark payment for ${escapeHtml(group.name)}.` : "Mark one payment that covers multiple players."}</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="form-grid two">
          ${renderPlayerSelectField("paidById", "Paid By", groupPaymentDraft.paidById, players)}
          <label class="field">
            <span>Amount Paid</span>
            <input class="input" type="number" name="amountPaid" min="0" step="0.01" value="${escapeAttr(amountValue)}" />
          </label>
          ${renderGroupPaymentPlayerPicker(players, selectedPlayers)}
          ${
            group
              ? ""
              : `<label class="field group-save-field">
                  <span>Save as Group</span>
                  <input class="input" type="text" name="saveAsGroupName" value="${escapeAttr(groupPaymentDraft.saveAsGroupName || "")}" placeholder="Optional group name" />
                </label>`
          }
        </div>
        <div class="toolbar nowrap confirm-actions">
          <button class="btn" type="button" data-action="cancel-group-payment">Cancel</button>
          <button class="btn primary" type="submit">Mark Payment</button>
        </div>
      </form>
    </div>
  `;
}

function renderPaymentGroupModal() {
  const players = selectablePlayersIncluding([...paymentGroupDraft.playerIds, paymentGroupDraft.payerId]);
  const selectedPlayers = paymentGroupDraft.playerIds.map((id) => getPlayer(id)).filter((player) => player && player.active !== false);
  const selectedGuests = normalizePaymentGroupGuests(paymentGroupDraft.guests || []);
  const isEditing = Boolean(paymentGroupDraft.id);
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <form class="modal-card group-payment-modal" data-form="payment-group" role="dialog" aria-modal="true" aria-labelledby="payment-group-modal-title">
        <input type="hidden" name="id" value="${escapeAttr(paymentGroupDraft.id || "")}" />
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="payment-group-modal-title">${isEditing ? "Edit Payment Group" : "Add Payment Group"}</h2>
            <p>Save regular couples, roommates, or friends who usually pay together.</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="form-grid two">
          <label class="field">
            <span>Group Name</span>
            <input class="input" type="text" name="name" value="${escapeAttr(paymentGroupDraft.name || "")}" />
          </label>
          ${renderPlayerSelectField("payerId", "Default Payer", paymentGroupDraft.payerId, players)}
          ${renderPaymentGroupPlayerPicker(players, selectedPlayers, selectedGuests)}
        </div>
        <div class="toolbar nowrap confirm-actions">
          <button class="btn" type="button" data-action="cancel-payment-group">Cancel</button>
          <button class="btn primary" type="submit">${isEditing ? "Save Group" : "Add Group"}</button>
        </div>
      </form>
    </div>
  `;
}

function renderPlayerSelectField(name, label, value, players) {
  return `
    <label class="field">
      <span>${escapeHtml(label)}</span>
      <select class="select" name="${escapeAttr(name)}" ${players.length ? "" : "disabled"}>
        <option value="" ${value ? "" : "selected"}>${players.length ? "Select player" : "Add players first"}</option>
        ${players.map((player) => `<option value="${escapeAttr(player.id)}" ${player.id === value ? "selected" : ""}>${escapeHtml(player.name || player.displayName || "Player")}</option>`).join("")}
      </select>
    </label>
  `;
}

function selectedPlayersSummary(selectedPlayers, fallback, guests = []) {
  const names = [...selectedPlayers.map((player) => player.name || player.displayName || "Player"), ...paymentGroupGuestNames({ guests })];
  return names.length
    ? `${names.length} selected: ${names.join(", ")}`
    : fallback;
}

function renderGroupPaymentPlayerPicker(players, selectedPlayers) {
  return `
    <label class="field activity-player-field">
      <span>Covers Players</span>
      <div class="activity-player-control">
        <button class="btn icon-only" type="button" data-action="open-group-payment-players" ${players.length ? "" : "disabled"} aria-label="Select covered players" title="Players">${icon("users")}</button>
        <p class="activity-player-summary">${escapeHtml(selectedPlayersSummary(selectedPlayers, players.length ? "Select players covered by this payment" : "Add players first"))}</p>
      </div>
      ${groupPaymentDraft.playerIds.map((id) => `<input type="hidden" name="playerIds" value="${escapeAttr(id)}" />`).join("")}
    </label>
  `;
}

function renderPaymentGroupPlayerPicker(players, selectedPlayers, selectedGuests = []) {
  return `
    <label class="field activity-player-field">
      <span>Group Members</span>
      <div class="activity-player-control">
        <button class="btn icon-only" type="button" data-action="open-payment-group-players" ${players.length ? "" : "disabled"} aria-label="Select group members" title="Players">${icon("users")}</button>
        <p class="activity-player-summary">${escapeHtml(selectedPlayersSummary(selectedPlayers, players.length ? "Select players or add guests" : "Add players first", selectedGuests))}</p>
      </div>
      ${paymentGroupDraft.playerIds.map((id) => `<input type="hidden" name="playerIds" value="${escapeAttr(id)}" />`).join("")}
    </label>
  `;
}

function renderPlayerBalanceRow(player) {
  const playerLabel = player.name || player.displayName || "Player";
  const historyTransactions = playerPaymentTransactions(player.id);
  const covered = playerCoveredAmount(player.id);
  const roleCovered = playerSessionRoleCoveredAmount(player.id);
  const remainingAdvance = playerRemainingAdvance(player.id);
  const remainingCredit = playerRemainingCredit(player.id);
  const due = playerBalance(player.id);
  return `
    <form class="row-card player-balance-row" data-form="player-payment">
      <input type="hidden" name="playerId" value="${escapeAttr(player.id)}" />
      <div class="row-main">
        <div>
          <div class="player-balance-title-line">
            <h3 class="row-title">${escapeHtml(playerLabel)}</h3>
            <div class="player-balance-chips" aria-label="Payment summary for ${escapeAttr(playerLabel)}">
              <span class="badge green">Settled ${currency(covered)}</span>
              ${roleCovered > 0 ? `<span class="badge violet">Covered ${currency(roleCovered)}</span>` : ""}
              ${remainingAdvance > 0 ? `<span class="badge blue">Advance ${currency(remainingAdvance)}</span>` : ""}
              <span class="player-balance-chip-pair">
                <span class="badge ${due ? "gold" : "green"}">${due ? `Due ${currency(due)}` : "Clear"}</span>
                ${remainingCredit > 0 ? `<span class="badge teal">Credit ${currency(remainingCredit)}</span>` : ""}
              </span>
            </div>
          </div>
        </div>
        <div class="player-balance-actions">
          <label class="field compact-field">
            <span class="visually-hidden">Paid amount</span>
            <input class="input" type="number" name="amountPaid" min="0" max="999" step="1" placeholder="0" />
          </label>
          <button class="btn primary icon-only" type="submit" aria-label="Apply payment for ${escapeAttr(playerLabel)}" title="Apply payment">${icon("wallet")}</button>
          <button class="btn icon-only" type="button" data-action="open-player-payment-summary" data-player="${escapeAttr(player.id)}" aria-label="View payment summary for ${escapeAttr(playerLabel)}" title="View Payment Summary">${icon("eye")}</button>
          <button class="btn icon-only" type="button" data-action="open-payment-history" data-player="${escapeAttr(player.id)}" ${historyTransactions.length ? "" : "disabled"} aria-label="Payment history for ${escapeAttr(playerLabel)}" title="Payment history">${icon("history")}</button>
        </div>
      </div>
    </form>
  `;
}

function renderActivityRow(activity) {
  const participantNames = (activity.playerIds || []).map((id) => getPlayerName(id)).filter(Boolean);
  const participantCount = participantNames.length;
  const outstanding = activityOutstandingAfterCoverage(activity);
  const generatedCredit = activityGeneratedCreditTotal(activity);
  const payerSummary = activityPayerSummary(activity);
  return `
    <article class="row-card activity-row">
      <div class="row-main activity-row-header">
        <div class="activity-row-title-block">
          <div class="activity-title-line">
            <h3 class="row-title">${escapeHtml(activity.name || "Activity")}</h3>
            <div class="activity-status-chips">
              <span class="badge ${outstanding ? "gold" : "green"}">${outstanding ? `Due ${currency(outstanding)}` : "Clear"}</span>
              ${generatedCredit > 0 ? `<span class="badge teal">Credit ${currency(generatedCredit)}</span>` : ""}
            </div>
          </div>
          <p class="row-subtitle">${activity.date ? formatDate(activity.date) : "Date not set"} - ${participantCount} players</p>
        </div>
        <div class="activity-row-actions">
          <button class="btn icon-only" type="button" data-action="open-activity-details" data-activity="${escapeAttr(activity.id)}" aria-label="View ${escapeAttr(activity.name || "activity")}" title="View">${icon("eye")}</button>
          <button class="btn icon-only" type="button" data-action="edit-activity" data-activity="${escapeAttr(activity.id)}" aria-label="Edit ${escapeAttr(activity.name || "activity")}" title="Edit">${icon("edit")}</button>
          <button class="btn icon-only danger" type="button" data-action="delete-activity" data-activity="${escapeAttr(activity.id)}" aria-label="Delete ${escapeAttr(activity.name || "activity")}" title="Delete">${icon("trash")}</button>
        </div>
      </div>
      <div class="meta-grid activity-meta-grid">
        <div class="meta"><span>Total Paid</span><strong>${currency(activity.totalPaid)}</strong></div>
        <div class="meta"><span>Split</span><strong>${escapeHtml(activitySplitLabel(activity))}</strong></div>
        <div class="meta"><span>Paid by</span><strong>${escapeHtml(payerSummary)}</strong></div>
        <div class="meta"><span>Players</span><strong>${participantCount}</strong></div>
      </div>
    </article>
  `;
}

function renderActivityDetailsModal(activityId = "") {
  const activity = (state.activities || []).find((item) => item.id === activityId);
  if (!activity) return "";
  const participantCount = (activity.playerIds || []).length;
  const outstanding = activityOutstandingAfterCoverage(activity);
  const generatedCredit = activityGeneratedCreditTotal(activity);
  const payerSummary = activityPayerSummary(activity);
  const settlementRows = activitySettlementRows(activity);
  const notes = String(activity.notes || "").trim();
  return `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-card activity-details-modal" role="dialog" aria-modal="true" aria-labelledby="activity-details-modal-title">
        <div class="section-heading">
          <div>
            <h2 class="modal-title" id="activity-details-modal-title">${escapeHtml(activity.name || "Activity")}</h2>
            <p>${activity.date ? escapeHtml(formatDate(activity.date)) : "Date not set"} - ${participantCount} players</p>
          </div>
          <button class="btn icon-button" type="button" data-action="close-modal" aria-label="Close">X</button>
        </div>
        <div class="meta-grid activity-meta-grid activity-details-meta">
          <div class="meta"><span>Total Paid</span><strong>${currency(activity.totalPaid)}</strong></div>
          <div class="meta"><span>Split</span><strong>${escapeHtml(activitySplitLabel(activity))}</strong></div>
          <div class="meta"><span>Paid by</span><strong>${escapeHtml(payerSummary)}</strong></div>
          <div class="meta"><span>Status</span><strong>${outstanding ? `Due ${currency(outstanding)}` : generatedCredit ? `Credit ${currency(generatedCredit)}` : "Clear"}</strong></div>
        </div>
        <section class="activity-detail-section">
          <h3>Contributions and Split</h3>
          <div class="activity-settlement-list">
            ${settlementRows.map((row) => `
              <article class="activity-settlement-row">
                <div>
                  <strong>${escapeHtml(row.name)}</strong>
                  <span>Allocated ${currency(row.allocatedAmount)} - Paid ${currency(row.contributionAmount)}</span>
                </div>
                ${
                  row.owner
                    ? `<span class="badge blue">Owner</span>`
                    : row.creditAmount > 0
                      ? `<span class="badge teal">Credit ${currency(row.creditAmount)}</span>`
                      : row.outstandingAmount > 0
                        ? `<span class="badge gold">Due ${currency(row.outstandingAmount)}</span>`
                        : `<span class="badge green">Settled</span>`
                }
              </article>
            `).join("")}
          </div>
        </section>
        <section class="activity-detail-section">
          <h3>Notes</h3>
          <p class="activity-detail-note">${notes ? escapeHtml(notes) : "No notes added."}</p>
        </section>
      </div>
    </div>
  `;
}
