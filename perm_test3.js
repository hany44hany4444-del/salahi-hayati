var fs = firebase.firestore();
var res = [];
function step(l, fn){
  return Promise.resolve().then(fn).then(function(v){ res.push(l + ' = ALLOW' + (v ? ' [' + v + ']' : '')); },
    function(e){ res.push(l + ' = DENY (' + (e.code || e.message) + ')'); });
}
async function main(){
  await firebase.auth().signOut().catch(function(){});
  await firebase.auth().signInAnonymously();
  var c = await Cloud.loginWithCode({code: '392541'});
  res.push('child login (code made by supervisor) = ' + (c.ok ? 'OK [' + c.name + ']' : 'FAIL ' + c.error));
  if (!c.ok) return res.join('\n');
  var uid = firebase.auth().currentUser.uid;
  var mem = await fs.collection('members').doc(uid).get();
  var m = mem.data();
  var gid = m.groupId, cid = m.childId;
  await step('read own child row by id', function(){ return fs.collection('groups').doc(gid).collection('children').doc(cid).get().then(function(d){ return 'name=' + (d.data() || {}).name; }); });
  await step('list all children of the group', function(){ return fs.collection('groups').doc(gid).collection('children').get().then(function(q){ return 'n=' + q.size; }); });
  await step('read another child row', function(){ return fs.collection('groups').doc(gid).collection('children').doc('rD2lHjDM3sz7gZQYNnTt').get().then(function(d){ return 'exists=' + d.exists; }); });
  await step('read own prayers today (app query)', function(){ return fs.collection('groups').doc(gid).collection('log').where('date', '==', '2026-12-08').where('uid', '==', uid).get().then(function(q){ return 'n=' + q.size; }); });
  await step('read everyone prayers (no filter)', function(){ return fs.collection('groups').doc(gid).collection('log').get().then(function(q){ return 'n=' + q.size; }); });
  await step('app session() call', function(){ return Cloud.session({token: uid}).then(function(s){ return 'ok prayers=' + (s.prayers ? s.prayers.length : 0); }); });
  return res.join('\n');
}
main().then(function(t){ window.__PERM3 = t; }).catch(function(e){ window.__PERM3 = 'FATAL ' + (e && e.message); });
'started';
