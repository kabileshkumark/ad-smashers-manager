const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const file = path.join(__dirname, 'regression.test.js');
const source = fs.readFileSync(file, 'utf8').split('\ntest(')[0];
const h = new Function('require', '__dirname', source + '\nreturn {createAppContext,run,setAppState,baseFixture,baseSession,player};')(createRequire(file), __dirname);
function fixture() {
  return h.baseFixture({players:[h.player('a','A'),h.player('b','B')],paymentGroups:[{id:'g',name:'Group',payerId:'a',playerIds:['a','b'],active:true}],sessions:[h.baseSession({id:'old',date:'2026-11-01',perPersonAmount:25,responses:['a','b'].map((playerId,index)=>({id:playerId,playerId,voteOrder:index+1,attendanceChoice:'in',guestCount:0,rawOptions:["I'm in"]}))})]});
}
const value = (c, expression) => JSON.parse(h.run(c, 'JSON.stringify('+expression+')'));
function balances(c) { return value(c,'[...ledgerCoverageSnapshot().players]'); }
test('discontinuing a group preserves coverage and stops sharing funds on new charges',()=>{
  const c=h.createAppContext(); h.setAppState(c,fixture());
  h.run(c,'recordPlayerAdvance("a",100)');
  const before=balances(c);
  h.run(c,'discontinuePaymentGroup(getPaymentGroup("g"))');
  assert.deepEqual(balances(c),before);
  assert.equal(h.run(c,'paymentGroupsList().length'),0);
  h.run(c,'state.sessions.push({...JSON.parse(JSON.stringify(state.sessions[0])),id:"new",date:"2026-11-08",payments:{}});syncSessionPayments(state.sessions[1]);');
  assert.equal(h.run(c,'playerBalance("b")'),25);
  assert.equal(h.run(c,'playerBalance("a")'),0);
  assert.equal(h.run(c,'playerRemainingAdvance("a")'),25);
  const stored=value(c,'state'); h.setAppState(c,stored);
  assert.equal(h.run(c,'playerBalance("b")'),25);
  assert.equal(h.run(c,'getPaymentGroup("g").financialPeriods.length'),1);
});
test('member removal preserves old allocations through reload and restoration',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());h.run(c,'recordPlayerAdvance("a",100)');
  const before=balances(c);
  h.run(c,'closePaymentGroupPeriod(getPaymentGroup("g"));getPaymentGroup("g").playerIds=["a"];getPlayer("b").archivedAt=new Date().toISOString();');
  assert.deepEqual(balances(c),before);
  h.setAppState(c,value(c,'state'));
  assert.deepEqual(balances(c),before);
  h.run(c,'delete getPlayer("b").archivedAt');
  assert.deepEqual(balances(c),before);
  assert.deepEqual(value(c,'getPaymentGroup("g").playerIds'),['a']);
});
test('discontinued group history retains old receipts and excludes later individual receipts',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'applyPlayerPayment("a",10)');
  const ids=value(c,'paymentGroupTransactions("g").map(transaction=>transaction.id)');
  h.run(c,'discontinuePaymentGroup(getPaymentGroup("g"));applyPlayerPayment("b",5)');
  assert.deepEqual(value(c,'paymentGroupTransactions("g").map(transaction=>transaction.id)'),ids);
  h.setAppState(c,value(c,'state'));
  assert.deepEqual(value(c,'paymentGroupTransactions("g").map(transaction=>transaction.id)'),ids);
  assert.equal(h.run(c,'paymentGroupMembershipConflicts(["a","b"],"new","a").length'),0);
});
test('Advance statements explain partial and wholly unfunded charges',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());h.run(c,'recordPlayerAdvance("a",15)');
  for(const mode of ['latest','complete']) {
    const text=h.run(c,`buildPaymentGroupAdvanceSummaryCopy('g','${mode}')`);
    assert.match(text,/Unpaid Items[\s\S]*A due: 10 AED[\s\S]*B due: 25 AED[\s\S]*Amount Due: 35 AED/);
    assert.match(text,/session: 10 AED/);
    assert.match(text,/session: 25 AED/);
  }
});
test('cleared controls hide records by default and expose them on demand',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());h.run(c,'recordPlayerAdvance("a",50)');
  let html=h.run(c,'renderPayments()');
  assert.doesNotMatch(html,/data-form="payment-group-payment"/);
  assert.doesNotMatch(html,/data-form="player-payment"/);
  assert.doesNotMatch(html,/class="row-card advance-row"/);
  h.run(c,'uiState.showClearedGroups=true;uiState.showClearedBalances=true;uiState.showClearedAdvances=true;');
  html=h.run(c,'renderPayments()');
  assert.match(html,/data-form="payment-group-payment"/);
  assert.match(html,/data-form="player-payment"/);
  assert.match(html,/class="row-card advance-row"/);
});
test('activity single-payer form mirrors total and multiple payers remain editable',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'activityDraft=createActivityDraft();activityDraft.totalPaid="120";activityDraft.contributions=[{playerId:"a",amount:"0"}];');
  assert.match(h.run(c,'renderActivityModal()'),/name="contributionAmount"[^>]*readonly[^>]*value="120"/);
  h.run(c,'activityDraft.contributions=[{playerId:"a",amount:"70"},{playerId:"b",amount:"50"}];');
  const html=h.run(c,'renderActivityModal()');
  assert.doesNotMatch(html,/name="contributionAmount"[^>]*readonly/);
  assert.match(html,/name="contributionAmount"[^>]*value="70"/);
  assert.match(html,/name="contributionAmount"[^>]*value="50"/);
});

test('weekly statements show full charges by player and carry earlier funds into the week',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'state.sessions[0].date="2026-12-11";state.sessions[0].type="Friday";recordPlayerAdvance("a",15).date="2026-11-01";');
  const before=value(c,'state');
  const text=h.run(c,'buildPaymentStatementCopy({groupId:"g",weekEnd:"2026-12-13"})');
  assert.match(text,/Weekly Statement[\s\S]*Amount to pay: 35 AED/);
  assert.equal((text.match(/\*Amount to pay:/g)||[]).length,1);
  assert.equal((h.run(c,'buildPaymentStatementCopy({groupId:"g",advance:true,weekEnd:"2026-12-13"})').match(/\*Amount to pay:/g)||[]).length,1);
  assert.match(text,/Balance carried forward: 15 AED/);
  assert.match(text,/\*A\*[\s\S]*Friday session: 25 AED[\s\S]*\*B\*[\s\S]*Friday session: 25 AED/);
  assert.match(text,/Total expenses: 50 AED/);
  assert.doesNotMatch(text,/Unpaid Items|No usage|Money added|session: 15 AED/);
  assert.deepEqual(value(c,'state'),before);
});

test('same-day deposits are consolidated without merging or changing the receipts',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'state.sessions[0].date="2026-12-11";recordPlayerAdvance("a",100).date="2026-12-11";recordPlayerAdvance("a",25).date="2026-12-11";');
  const text=h.run(c,'buildPaymentStatementCopy({groupId:"g",weekEnd:"2026-12-13"})');
  assert.match(text,/A: 125 AED/);
  assert.equal((text.match(/Dec 11 - A:/g)||[]).length,1);
  assert.match(text,/remaining balance: 75 AED/);
  assert.equal(h.run(c,'state.paymentTransactions.length'),2);
  const complete=h.run(c,'buildPaymentStatementCopy({groupId:"g",mode:"complete"})');
  assert.match(complete,/Original payment records[\s\S]*A: 100 AED - Advance[\s\S]*A: 25 AED - Advance/);
});

test('Sunday midnight Dubai closes the preceding week without a reset or background save',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  assert.equal(h.run(c,'selectedStatementWeekEnd(new Date("2026-12-12T19:59:59Z"))'),'2026-12-06');
  assert.equal(h.run(c,'selectedStatementWeekEnd(new Date("2026-12-12T20:00:00Z"))'),'2026-12-13');
  h.run(c,'state.sessions[0].date="2026-12-11";applyPlayerPayment("a",25).transaction.date="2026-12-13";');
  assert.equal(h.run(c,'paymentStatementData({groupId:"g",weekEnd:"2026-12-13"}).due'),50);
  assert.equal(h.run(c,'paymentStatementData({groupId:"g",weekEnd:"2026-12-20"}).due'),25);
});

test('complete statement retains earlier charges and reversed receipt history',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'const receipt=applyPlayerPayment("a",25).transaction;receipt.date="2026-11-02";reversePaymentTransaction(receipt.id);');
  const text=h.run(c,'buildPaymentStatementCopy({groupId:"g",mode:"complete"})');
  assert.match(text,/Complete Statement[\s\S]*Nov 1[\s\S]*Original payment records[\s\S]*Reversed; excluded from totals/);
  assert.match(text,/Amount to pay: 50 AED/);
});

test('all summary entry points share two statement views and a matching copy action',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'recordPlayerAdvance("a",100);uiState.statementWeekEnd="2026-12-13";');
  for(const expression of ['renderPlayerPaymentSummaryModal("a")','renderPaymentGroupSummaryModal("g")','renderAdvanceDetailsModal("a")']) {
    const html=h.run(c,expression);
    assert.match(html,/Weekly Statement/);assert.match(html,/Complete Statement/);
    assert.match(html,/data-action="copy-payment-statement"/);
    assert.doesNotMatch(html,/Due Reminder|Latest Advances|Unpaid Items/);
  }
});

test('player statements contain only their own expenses and identify the member funding them',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'state.sessions[0].date="2026-12-11";recordPlayerAdvance("a",40).date="2026-11-01";');
  const text=h.run(c,'buildPaymentStatementCopy({playerId:"b",weekEnd:"2026-12-13"})');
  assert.match(text,/Weekly Statement - B/);
  assert.match(text,/Paid toward your expenses[\s\S]*A: 15 AED/);
  assert.match(text,/Total expenses: 25 AED/);
  assert.match(text,/Amount to pay: 10 AED/);
  assert.doesNotMatch(text,/Members:|\*A\*|Total expenses: 50 AED/);
  const group=h.run(c,'buildPaymentStatementCopy({groupId:"g",weekEnd:"2026-12-13"})');
  assert.match(group,/Members: A, B/);
  assert.match(group,/\*A\*[\s\S]*\*B\*/);
  assert.match(group,/Total expenses: 50 AED/);
});

test('weekly statements retain earlier unpaid activity details until those charges clear',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'state.sessions[0].date="2026-12-04";applyPlayerPayment("a",10).transaction.date="2026-12-05";');
  const text=h.run(c,'buildPaymentStatementCopy({groupId:"g",weekEnd:"2026-12-13"})');
  assert.match(text,/Dec 4[^\n]*25 AED \(paid earlier: 10 AED; unpaid: 15 AED\)/);
  assert.match(text,/\*B\*\n- Fri, Dec 4[^\n]*25 AED\n/);
  assert.match(text,/Total to account for: 40 AED/);
  assert.match(text,/Amount to pay: 40 AED/);
  assert.doesNotMatch(text,/Unpaid carried forward/);
  h.run(c,'applyPlayerPayment("a",15).transaction.date="2026-12-10";');
  const next=h.run(c,'buildPaymentStatementCopy({groupId:"g",weekEnd:"2026-12-20"})');
  assert.doesNotMatch(next,/\*A\*/);
  assert.match(next,/\*B\*[\s\S]*Dec 4/);
});

test('Advance weekly output places activities and totals before the closing balance',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'state.sessions[0].date="2026-12-11";recordPlayerAdvance("a",100).date="2026-12-01";');
  const text=h.run(c,'buildPaymentStatementCopy({groupId:"g",advance:true,weekEnd:"2026-12-13"})');
  assert.ok(text.indexOf('*A*') < text.indexOf('*Total expenses:'));
  assert.ok(text.indexOf('*Total expenses:') < text.indexOf('*Balance remaining: 50 AED*'));
  assert.doesNotMatch(text,/Your remaining balance:/);
  const html=h.run(c,'renderAdvanceDetailsModal("a")');
  assert.match(html,/Since Last Advance/);
  assert.match(html,/data-statement-advance="true"/);
});

test('Since Last Advance starts at the latest group deposit and includes older dues it settles',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'state.sessions[0].date="2026-11-01";recordPlayerAdvance("a",10).date="2026-11-02";recordPlayerAdvance("b",100).date="2026-12-01";');
  const data=value(c,'paymentStatementData({groupId:"g",mode:"since-advance"})');
  assert.equal(data.start,'2026-12-01');
  assert.equal(data.carriedTotal,40);
  assert.equal(data.totalAdded,100);
  assert.equal(data.remaining,60);
  const text=h.run(c,'buildPaymentStatementCopy({groupId:"g",mode:"since-advance",advance:true})');
  assert.match(text,/Activities Since Last Advance/);
  assert.match(text,/\*Last Advance\*/);
  assert.doesNotMatch(text,/Money added since last Advance|unpaid from an earlier week|\w{3}, \w{3} \d{1,2} - \w{3}, \w{3} \d{1,2}/);
  assert.match(text,/Nov 1/);
  assert.match(text,/Balance remaining: 60 AED/);
  assert.match(text,/B: 100 AED/);
  assert.doesNotMatch(text,/A: 10 AED/);
});

test('simple due weekly lists unpaid activity history by player without redundant headings',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  h.run(c,'state.sessions[0].date="2026-11-13";state.sessions[0].type="Friday";state.sessions[0].responses=state.sessions[0].responses.filter(row=>row.playerId==="a");syncSessionPayments(state.sessions[0]);state.sessions.push({...JSON.parse(JSON.stringify(state.sessions[0])),id:"new-week",date:"2026-12-11",responses:[...state.sessions[0].responses,{id:"b",playerId:"b",voteOrder:2,attendanceChoice:"in",guestCount:0,rawOptions:["I am in"]}],payments:{}});syncSessionPayments(state.sessions[1]);');
  const text=h.run(c,'buildPaymentStatementCopy({groupId:"g",weekEnd:"2026-12-13"})');
  assert.match(text,/Amount to pay: 75 AED/);
  assert.match(text,/\*A\*[\s\S]*Nov 13[^\n]*25 AED[\s\S]*Dec 11[^\n]*25 AED\nTotal: 50 AED/);
  assert.match(text,/\*B\*[\s\S]*Dec 11[^\n]*25 AED\nTotal: 25 AED/);
  assert.doesNotMatch(text,/This week's expenses|earlier week|Total to account for|Total expenses:|Sun, Dec 6|carried forward/);
});

test('simple Advance weekly shows opening funds before full activity costs and closing balance',()=>{
  const c=h.createAppContext();
  h.setAppState(c,h.baseFixture({players:[h.player('a','A')],sessions:[h.baseSession({date:'2026-10-16',perPersonAmount:20,responses:[{id:'a',playerId:'a',voteOrder:1,attendanceChoice:'in',guestCount:0,rawOptions:["I'm in"]}]} )]}));
  h.run(c,'recordPlayerAdvance("a",380).date="2026-10-01";state.sessions.push({...JSON.parse(JSON.stringify(state.sessions[0])),id:"saturday",date:"2026-10-17",type:"Saturday",perPersonAmount:25,payments:{}});syncSessionPayments(state.sessions[1]);');
  const text=h.run(c,'buildPaymentStatementCopy({playerId:"a",advance:true,weekEnd:"2026-10-18"})');
  assert.match(text,/Weekly Statement - A\*\nAdvance remaining as of last week: 380 AED/);
  assert.match(text,/Total expenses: 45 AED/);
  assert.match(text,/Balance remaining: 335 AED/);
  assert.ok(text.indexOf('Advance remaining as of last week') < text.indexOf("This week's expenses"));
  assert.doesNotMatch(text,/Your remaining balance:|Paid toward|Please share|Balance carried forward|Sun, Oct 11/);
  assert.equal(h.run(c,'buildPaymentStatementCopy({playerId:"a",mode:"complete"})'),h.run(c,'buildPaymentStatementCopy({playerId:"a",mode:"complete",advance:true})'));
});

test('status icons expose independent due credit and cleared visibility with accessible pressed states',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  let html=h.run(c,'renderPaymentVisibility("Balances","showClearedBalances",true)');
  assert.equal((html.match(/<button /g)||[]).length,3);
  assert.match(html,/aria-pressed="true" aria-label="Hide due"/);
  assert.match(html,/aria-label="Hide credit and advance balances"/);
  assert.match(html,/aria-pressed="false" aria-label="Show cleared"/);
  assert.doesNotMatch(html,/type="checkbox"|> Show cleared/);
  for(const scope of ['Balances','Activities']){
    const clearKey=scope==='Balances'?'showClearedBalances':'showClearedActivities';
    assert.equal(h.run(c,`paymentMatchesVisibility('${scope}','${clearKey}',20,0)`),true);
    h.run(c,`uiState.show${scope}Due=false;`);
    assert.equal(h.run(c,`paymentMatchesVisibility('${scope}','${clearKey}',20,0)`),false);
    assert.equal(h.run(c,`paymentMatchesVisibility('${scope}','${clearKey}',0,20)`),true);
    h.run(c,`uiState.show${scope}Credit=false;uiState.${clearKey}=true;`);
    assert.equal(h.run(c,`paymentMatchesVisibility('${scope}','${clearKey}',0,20)`),false);
    assert.equal(h.run(c,`paymentMatchesVisibility('${scope}','${clearKey}',0,0)`),true);
  }
});

test('week ending rounds selected dates forward to Sunday and updates the preview selection',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  for(const [date,expected] of [['2026-12-09','2026-12-13'],['2026-12-12','2026-12-13'],['2026-12-13','2026-12-13'],['2026-12-31','2027-01-03'],['2024-02-29','2024-03-03'],['2026-02-30',''],['','']]) {
    assert.equal(h.run(c,`statementFollowingSunday('${date}')`),expected);
  }
  c.__field={value:'2026-12-09'};
  h.run(c,'saveUiState=()=>{};render=()=>{};handleInput({target:{closest:selector=>selector==="[data-statement-week-end]"?__field:null}});');
  assert.equal(h.run(c,'uiState.statementWeekEnd'),'2026-12-13');
  assert.equal(c.__field.value,'2026-12-13');
  const html=h.run(c,'renderPlayerPaymentSummaryModal("a")');
  assert.match(html,/class="statement-week-field"><input[^>]*aria-label="Week ending"/);
  assert.doesNotMatch(html,/<span>Week ending<\/span>/);
  assert.doesNotMatch(html,/Week ending \(Sunday/);
});

test('membership periods activate the required write protocol and retain it after reload',()=>{
  const c=h.createAppContext();h.setAppState(c,fixture());
  const rootWrite='structuredStateWrites(state,1).writes.find(write=>write.update?.name.endsWith("/adSmashers/main"))';
  assert.equal(h.run(c,`${rootWrite}.update.fields.minimumWriteProtocol.integerValue`),'2');
  h.run(c,'discontinuePaymentGroup(getPaymentGroup("g"))');
  assert.equal(h.run(c,`${rootWrite}.update.fields.minimumWriteProtocol.integerValue`),'3');
  assert.equal(h.run(c,'structuredStateWrites(state,1).writes.find(write=>write.update?.name.includes("/auditLogs/")).update.fields.writeProtocol.integerValue'),'3');
  h.setAppState(c,value(c,'state'));
  assert.equal(h.run(c,`${rootWrite}.update.fields.minimumWriteProtocol.integerValue`),'3');
});
