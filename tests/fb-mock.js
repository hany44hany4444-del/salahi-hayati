// موك بسيط لـ Firestore + auth عشان نشغّل cloud.js في node
function makeEnv(){
  var store = new Map();
  function snapDoc(path){
    return {
      exists: store.has(path),
      id: path.split('/').pop(),
      data: function(){ return store.get(path) },
      ref: docRef(path)
    };
  }
  // سلسلة الآباء زي Firestore: doc.parent = collection، collection.parent = doc، إلخ.
  // cloud.js بيستخدم d.ref.parent.parent.id عشان يجيب gid، وكان ناقص في الموك.
  function parentOf(path, depth){
    var parts = path.split('/');
    var up = parts.slice(0, parts.length - depth);
    if (!up.length) return null;
    var isDoc = (up.length % 2) === 0;
    if (isDoc){
      var p = up.join('/');
      return { id: up[up.length-1], path: p, parent: parentOf(p, 1) };
    }
    var cp = up.join('/');
    return { id: up[up.length-1], path: cp, parent: parentOf(cp, 1) };
  }
  function docRef(path){
    var parts = path.split('/');
    return {
      id: parts[parts.length-1],
      path: path,
      get parent(){ return parentOf(path, 1) },
      get: function(){ return Promise.resolve(snapDoc(path)) },
      set: function(v, opt){ store.set(path, JSON.parse(JSON.stringify(v))); return Promise.resolve() },
      update: function(v){ var cur = store.get(path)||{}; var n = Object.assign({}, cur, v); store.set(path, n); return Promise.resolve() },
      delete: function(){ store.delete(path); return Promise.resolve() },
      collection: function(name){ return colRef(path+'/'+name) }
    };
  }
  function matches(path, filters){
    var id = path.slice(path.lastIndexOf('/')+1);
    if (!store.has(path)) return false;
    var d = store.get(path);
    return filters.every(function(f){
      var v = (f[0]==='id') ? id : d[f[0]];
      if (f[1]==='==') return v === f[2];
      if (f[1]==='>=') return v >= f[2];
      if (f[1]==='<=') return v <= f[2];
      if (f[1]==='>') return v > f[2];
      if (f[1]==='<') return v < f[2];
      if (f[1]==='!=') return v !== f[2];
      return true;
    });
  }
  function colRef(path){
    var filters = [];
    var order = null, take = 0, fromEnd = false, beforeV, desc = false;
    var q = {
      where: function(f,op,v){ filters.push([f,op,v]); return q },
      limit: function(n){ take = n||0; fromEnd = false; return q },
      limitToLast: function(n){ take = n||0; fromEnd = true; return q },
      endBefore: function(v){ beforeV = v; return q },
      startAfter: function(){ return q },
      orderBy: function(f,dir){ order = f; desc = (dir === 'desc'); return q },
      get: function(){
        var depth = path.split('/').length + 1;
        var out = [];
        store.forEach(function(v,k){
          if (k.indexOf(path+'/')!==0) return;
          if (k.split('/').length !== depth) return;
          if (matches(k, filters)) out.push({ id:k.slice(path.length+1), data:function(){ return v }, exists:true, __v:v });
        });
        if (order){
          out.sort(function(a,b){ var x=a.__v[order], y=b.__v[order]; return desc ? (x<y?1:(x>y?-1:0)) : (x>y?1:(x<y?-1:0)) });
          if (beforeV !== undefined) out = out.filter(function(o){ return o.__v[order] < beforeV });
        }
        if (take) out = fromEnd ? out.slice(Math.max(0,out.length-take)) : out.slice(0,take);
        return Promise.resolve({ size: out.length, empty: out.length===0, docs: out,
          forEach: function(f){ out.forEach(f) } });
      }
    };
    q.doc = function(id){ return docRef(path+'/'+(id===undefined?'x'.repeat(12)+Math.random().toString(36).slice(2,10).padEnd(8,'x'):id)) };
    q.add = function(v){ var id = 'auto_'+Math.random().toString(36).slice(2,8); store.set(path+'/'+id, v); return Promise.resolve(docRef(path+'/'+id)) };
    return q;
  }
  var db = {
    collection: function(name){ return colRef(name) },
    batch: function(){
      var ops = [];
      return {
        set: function(ref,v){ ops.push(['set',ref,v]); return this },
        update: function(ref,v){ ops.push(['update',ref,v]); return this },
        delete: function(ref){ ops.push(['del',ref]); return this },
        commit: function(){
          ops.forEach(function(o){
            if (o[0]==='set') store.set(o[1].path, o[2]);
            else if (o[0]==='update') store.set(o[1].path, Object.assign({}, store.get(o[1].path)||{}, o[2]));
            else store.delete(o[1].path);
          });
          return Promise.resolve();
        }
      };
    }
  };
  var CURRENT = {uid:'', email:'', isAnonymous:true, providerData:[], getIdToken:function(){ return Promise.resolve('id-token-'+CURRENT.uid) },
    linkWithCredential:function(){ CURRENT.isAnonymous=false; CURRENT.providerData=[{providerId:'password'}]; return Promise.resolve({user:CURRENT}) },
    updatePassword:function(){ return Promise.resolve() }, updateProfile:function(){ return Promise.resolve() }};
  var auth = {
    currentUser: CURRENT,
    onAuthStateChanged: function(cb){ setTimeout(function(){ cb(CURRENT) },0); return function(){} },
    signInAnonymously: function(){ return Promise.resolve({user:CURRENT}) },
    signOut: function(){ return Promise.resolve() },
    signInWithEmailAndPassword: function(){ return Promise.resolve({user:CURRENT}) },
    createUserWithEmailAndPassword: function(){ return Promise.resolve({user:CURRENT}) },
    sendPasswordResetEmail: function(){ return Promise.resolve() },
    sendEmailVerification: function(){ return Promise.resolve() },
    fetchSignInMethodsForEmail: function(){ return Promise.resolve([]) },
    useDeviceLanguage: function(){},
    setPersistence: function(){ return Promise.resolve() }
  };
  return {
    store: store, db: db, auth: auth,
    setUser: function(u){ CURRENT.uid=u.uid; CURRENT.email=u.email||''; CURRENT.isAnonymous=!!u.isAnonymous; CURRENT.providerData=u.providerData||[] },
    reset: function(){ store.clear() }
  };
}
module.exports = { makeEnv: makeEnv };
