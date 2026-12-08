var fs = firebase.firestore();
var gA = 'k2hUiOUKLMQWCrTCyYIb', gB = 'LDAOdVHGgSXomliWM5P3';
var res = [];
function step(l, fn){
  return Promise.resolve().then(fn).then(function(v){ res.push(l + ' = ALLOW' + (v ? ' [' + v + ']' : '')); },
    function(e){ res.push(l + ' = DENY (' + (e.code || e.message) + ')'); });
}
async function main(){
  await firebase.auth().signOut().catch(function(){});
  await firebase.auth().signInAnonymously();
  var c = await Cloud.loginWithCode({code: '596040'});
  res.push('B0 child login = ' + (c.ok ? 'OK [' + c.name + ']' : 'FAIL ' + c.error));
  if (!c.ok) { return res.join('\n'); }
  var uidB = firebase.auth().currentUser.uid;
  await step('B1 read own group', function(){ return fs.collection('groups').doc(gA).get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('B2 read the other group', function(){ return fs.collection('groups').doc(gB).get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('B3 read own group log', function(){ return fs.collection('groups').doc(gA).collection('log').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B4 read the supervisors room', function(){ return fs.collection('groups').doc(gA).collection('supchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B5 read the staff room', function(){ return fs.collection('staffchat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B6 read own kids room', function(){ return fs.collection('groups').doc(gA).collection('chat').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B7 write own prayer', function(){ return fs.collection('groups').doc(gA).collection('log').doc(uidB + '_t').set({uid: uidB, name: 'child test', prayer: 'fajr', time: '05:00', status: 'ontime', date: '2026-12-08'}).then(function(){ return 'written'; }); });
  await step('B8 write a log for another child', function(){ return fs.collection('groups').doc(gA).collection('log').doc('other1').set({uid: 'someone-else', name: 'other child', prayer: 'fajr', time: '05:00', status: 'ontime', date: '2026-12-08'}).then(function(){ return 'written'; }); });
  await step('B9 read another child member doc', function(){ return fs.collection('members').doc('someone-else').get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('B10 list members', function(){ return fs.collection('members').get().then(function(q){ return 'n=' + q.size; }); });
  await step('B11 delete own prayer log', function(){ return fs.collection('groups').doc(gA).collection('log').doc(uidB + '_t').delete().then(function(){ return 'deleted'; }); });
  await step('B12 read own child row', function(){ return fs.collection('groups').doc(gA).collection('children').get().then(function(q){ return 'n=' + q.size; }); });
  return res.join('\n');
}
main().then(function(t){ window.__PERM2 = t; }).catch(function(e){ window.__PERM2 = 'FATAL ' + (e && e.message); });
'started';
