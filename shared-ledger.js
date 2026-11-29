import {firebaseConfig} from './firebase-config.js';

const sdk = 'https://www.gstatic.com/firebasejs/12.5.0/';
const changed = (before, after) => JSON.stringify(before) !== JSON.stringify(after);
const debitCardPrefix = '[체크카드]\n';
const mortgagePrefix = '[주택자금대출]\n';

export async function connectLedger({showLedger, hideLedger}) {
  const login = document.querySelector('#google-login');
  const logout = document.querySelector('#google-logout');
  const message = document.querySelector('#login-message');

  if (!firebaseConfig) {
    message.textContent = '두 분의 계정 연결을 준비 중이에요.';
    return;
  }

  const [{initializeApp}, authSDK, store] = await Promise.all([
    import(sdk + 'firebase-app.js'),
    import(sdk + 'firebase-auth.js'),
    import(sdk + 'firebase-firestore.js')
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = authSDK.getAuth(app);
  const db = store.getFirestore(app);
  const records = store.collection(db, 'ledgerRecords');
  const budgets = store.collection(db, 'ledgerBudgets');
  const assets = store.collection(db, 'ledgerAssets');
  const personalBudgets = store.collection(db, 'ledgerPersonalBudgets');
  let cleanup = [];
  let generation = 0;
  let writable = false;

  function reset() {
    generation += 1;
    writable = false;
    for (const unsubscribe of cleanup) unsubscribe();
    cleanup = [];
    hideLedger();
  }

  const provider = new authSDK.GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});
  login.hidden = false;
  login.onclick = async () => {
    login.disabled = true;
    try {
      await authSDK.signInWithPopup(auth, provider);
    } catch (error) {
      if (error.code !== 'auth/popup-closed-by-user') {
        message.textContent = '로그인 창을 열 수 없어요. 브라우저에서 팝업을 허용하고 다시 눌러 주세요.';
      }
    } finally {
      login.disabled = false;
    }
  };
  logout.onclick = () => authSDK.signOut(auth);

  function fail(error) {
    reset();
    message.textContent = error.code === 'permission-denied'
      ? '이 Google 계정에는 가계부 접근 권한이 없어요.'
      : '가계부를 불러오지 못했어요. 연결을 확인하고 페이지를 새로고침해 주세요.';
    login.hidden = false;
  }

  authSDK.onAuthStateChanged(auth, async user => {
    reset();
    const attempt = generation;
    login.hidden = !!user;
    message.textContent = user ? '가계부 접근 권한을 확인하고 있어요.' : '허용된 Google 계정으로 로그인하세요.';
    if (!user) return;
    let names, defaultPerson;
    try {
      const profile = await store.getDocFromServer(store.doc(db, 'ledgerAccess', 'check'));
      const fields = profile.data();
      if (fields) {
        names = {'아내':fields.first,'남편':fields.second};
        const email = user.email?.toLowerCase();
        if (email && email === fields.firstEmail?.toLowerCase()) defaultPerson = '아내';
        if (email && email === fields.secondEmail?.toLowerCase()) defaultPerson = '남편';
      }
    } catch (error) {
      if (attempt === generation) fail(error);
      return;
    }
    if (attempt !== generation) return;
    let currentRecords, currentBudgets, currentAssets=null, currentPersonalBudgets=null;
    function publish() {
      if (attempt !== generation || !currentRecords || !currentBudgets) return;
      writable = true;
      showLedger({records: currentRecords, budgets: currentBudgets, assets: currentAssets, personalBudgets: currentPersonalBudgets, names, defaultPerson});
    }
    const listen = (path, apply, onError) => store.onSnapshot(path, {includeMetadataChanges:true}, snapshot => {
      if (!snapshot.metadata.fromCache || writable) {
        apply(snapshot.docs);
        publish();
      }
    }, error => {
      if (attempt !== generation) return;
      if (onError) {onError();publish();return;}
      fail(error);
    });
    cleanup.push(listen(records, docs => {
      currentRecords = docs.map(doc => doc.data());
    }));
    cleanup.push(listen(budgets, docs => {
      currentBudgets = Object.fromEntries(docs.map(doc => [doc.id, doc.data().values]));
    }));
    cleanup.push(listen(assets, docs => {
      currentAssets = docs.map(doc => {
        const item=doc.data();
        if(item.kind==='other'&&item.amount===0&&item.memo?.startsWith(debitCardPrefix)){
          return {...item,kind:'check',memo:item.memo.slice(debitCardPrefix.length)};
        }
        if(item.kind==='loan'){
          if(item.memo?.startsWith(mortgagePrefix))return {...item,kind:'mortgage',memo:item.memo.slice(mortgagePrefix.length)};
          if(/주택\s*(?:자금|담보)\s*대출|주담대/.test(item.name))return {...item,kind:'mortgage'};
        }
        return item;
      });
    }, () => {currentAssets=null;}));
    cleanup.push(listen(personalBudgets, docs => {
      currentPersonalBudgets = Object.fromEntries(docs.map(doc => [doc.id,doc.data()]));
    }, () => {currentPersonalBudgets=null;}));
  });

  return {
    async savePersonalBudget(period, limits) {
      if (!writable) throw new Error('먼저 허용된 Google 계정으로 로그인해 주세요.');
      await store.setDoc(store.doc(personalBudgets,period),limits,{merge:true});
    },
    async saveAsset(item) {
      if (!writable) throw new Error('sign-in required');
      // Store the additional types within the existing asset schema.
      let stored=item;
      if(item.kind==='check')stored={...item,kind:'other',memo:debitCardPrefix+item.memo};
      if(item.kind==='mortgage')stored={...item,kind:'loan',memo:mortgagePrefix+item.memo};
      await store.setDoc(store.doc(assets,item.id),stored);
    },
    async deleteAsset(id) {
      if (!writable) throw new Error('sign-in required');
      await store.deleteDoc(store.doc(assets,id));
    },
    async save(previous, next) {
      if (!writable) throw new Error('먼저 허용된 Google 계정으로 로그인해 주세요.');
      const batch = store.writeBatch(db);
      const oldRecords = new Map(previous.records.map(record => [record.id, record]));
      const newRecords = new Map(next.records.map(record => [record.id, record]));
      for (const [id, record] of newRecords) {
        if (changed(oldRecords.get(id), record)) batch.set(store.doc(records, id), record);
      }
      for (const id of oldRecords.keys()) {
        if (!newRecords.has(id)) batch.delete(store.doc(records, id));
      }
      for (const [period, values] of Object.entries(next.budgets)) {
        if (changed(previous.budgets[period], values)) batch.set(store.doc(budgets, period), {values});
      }
      await batch.commit();
    }
  };
}
