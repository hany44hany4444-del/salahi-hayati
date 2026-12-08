var fs = firebase.firestore();
var gA = 'k2hUiOUKLMQWCrTCyYIb', gB = 'LDAOdVHGgSXomliWM5P3';
var res = [];
function step(l, fn){
  return Promise.resolve().then(fn).then(function(v){ res.push(l + ' = ALLOW' + (v ? ' [' + v + ']' : '')); },
    function(e){ res.push(l + ' = DENY (' + (e.code || e.message) + ')'); });
}
function fresh(){
  return firebase.auth().signOut().catch(function(){}).then(function(){
    return firebase.auth().signInAnonymously();
  }).then(function(){ return firebase.auth().currentUser.uid; });
}
async function main(){
  await step('A0 new anonymous user with no code', fresh);
  await step('A1 read group A', function(){ return fs.collection('groups').doc(gA).get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('A2 list groups', function(){ return fs.collection('groups').get().then(function(q){ return 'n=' + q.size; }); });
  await step('A3 read staff room', function(){ return fs.collection('staffchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('A4 write a prayer log', function(){ return fs.collection('groups').doc(gA).collection('log').doc('hack1').set({uid: firebase.auth().currentUser.uid, name: 'hack', prayer: 'fajr', time: '05:00', status: 'ontime', date: '2026-12-08'}).then(function(){ return 'written'; }); });
  await step('A5 read the supervisor code doc', function(){ return fs.collection('codes').doc('544344').get().then(function(d){ return 'exists=' + d.exists; }); });

  await step('B0 child login with code 596040', async function(){
    await fresh();
    var c = await Cloud.loginWithCode({code: '596040'});
    if (!c.ok) throw new Error(c.error);
    return 'ok ' + c.name;
  });
  var uidB = firebase.auth().currentUser.uid;
  await step('B1 read own group', function(){ return fs.collection('groups').doc(gA).get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('B2 read the other group', function(){ return fs.collection('groups').doc(gB).get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('B3 read own group log', function(){ return fs.collection('groups').doc(gA).collection('log').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B4 read the supervisors room', function(){ return fs.collection('groups').doc(gA).collection('supchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B5 read the staff room', function(){ return fs.collection('staffchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B6 read own kids room', function(){ return fs.collection('groups').doc(gA).collection('chat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B7 write own prayer', function(){ return fs.collection('groups').doc(gA).collection('log').doc(uidB + '_t').set({uid: uidB, name: 'child test', prayer: 'fajr', time: '05:00', status: 'ontime', date: '2026-12-08'}).then(function(){ return 'written'; }); });
  await step('B8 write a log for another child', function(){ return fs.collection('groups').doc(gA).collection('log').doc('other1').set({uid: 'someone-else', name: 'other child', prayer: 'fajr', time: '05:00', status: 'ontime', date: '2026-12-08'}).then(function(){ return 'written'; }); });

  await step('C0 supervisor login with code 544344', async function(){
    await fresh();
    var s = await Cloud.inviteLogin({code: '544344', expect: 'supervisor'});
    if (!s.ok) throw new Error(s.error);
    return 'ok ' + s.name;
  });
  var tok = firebase.auth().currentUser.uid;
  await step('C1 read own group A', function(){ return fs.collection('groups').doc(gA).get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('C2 read the other group B', function(){ return fs.collection('groups').doc(gB).get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('C3 list all groups', function(){ return fs.collection('groups').get().then(function(q){ return 'n=' + q.size; }); });
  await step('C4 list codes', function(){ return fs.collection('codes').get().then(function(q){ return 'n=' + q.size; }); });
  await step('C5 list staff', function(){ return fs.collection('staff').get().then(function(q){ return 'n=' + q.size; }); });
  await step('C6 read the supervisors room A', function(){ return fs.collection('groups').doc(gA).collection('supchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('C7 read the supervisors room B', function(){ return fs.collection('groups').doc(gB).collection('supchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('C8 read the staff room', function(){ return fs.collection('staffchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('C9 create a child in group A', async function(){ var r = await Cloud.addChild({token: tok, groupId: gA, name: 'child from supervisor'}); if (!r.ok) throw new Error(r.error); return 'code ' + r.code; });
  await step('C10 create a child in group B', async function(){ var r = await Cloud.addChild({token: tok, groupId: gB, name: 'attempt'}); if (!r.ok) throw new Error(r.error); return 'code ' + r.code; });
  await step('C11 create a group', async function(){ var r = await Cloud.addGroup({token: tok, name: 'supervisor group'}); if (!r.ok) throw new Error(r.error); return r.id; });
  return res.join('\n');
}
main().then(function(t){ window.__PERM = t; }).catch(function(e){ window.__PERM = 'FATAL ' + (e && e.message); });
'started';
