/* Local-first database. IndexedDB is the durable offline queue; never silently discard pending sales. */
const POSDB = (() => {
  const NAME = "mwakete-pos-v1", VERSION = 5;
  let db;
  function open(){return new Promise((resolve,reject)=>{const req=indexedDB.open(NAME,VERSION);req.onupgradeneeded=()=>{const d=req.result;
    if(!d.objectStoreNames.contains("products")){const s=d.createObjectStore("products",{keyPath:"id"});s.createIndex("sku","sku",{unique:false});}
    if(!d.objectStoreNames.contains("sales")){const s=d.createObjectStore("sales",{keyPath:"id"});s.createIndex("createdAt","createdAt");}
    if(!d.objectStoreNames.contains("settings"))d.createObjectStore("settings",{keyPath:"key"});
    if(!d.objectStoreNames.contains("customers")){const s=d.createObjectStore("customers",{keyPath:"id"});s.createIndex("name","name");}
    if(!d.objectStoreNames.contains("priceLists"))d.createObjectStore("priceLists",{keyPath:"id"});
    if(!d.objectStoreNames.contains("payments")){const s=d.createObjectStore("payments",{keyPath:"id"});s.createIndex("customerId","customerId");}
    if(!d.objectStoreNames.contains("suppliers")){const s=d.createObjectStore("suppliers",{keyPath:"id"});s.createIndex("name","name");}
    if(!d.objectStoreNames.contains("purchaseOrders")){const s=d.createObjectStore("purchaseOrders",{keyPath:"id"});s.createIndex("supplierId","supplierId");}
    if(!d.objectStoreNames.contains("receipts")){const s=d.createObjectStore("receipts",{keyPath:"id"});s.createIndex("poId","poId");}
    if(!d.objectStoreNames.contains("poEvents")){const s=d.createObjectStore("poEvents",{keyPath:"id"});s.createIndex("poId","poId");}
  };req.onsuccess=()=>{db=req.result;resolve(db)};req.onerror=()=>reject(req.error)});}
  function tx(store,mode="readonly"){return db.transaction(store,mode).objectStore(store)}
  function all(store){return new Promise((res,rej)=>{const r=tx(store).getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
  function get(store,key){return new Promise((res,rej)=>{const r=tx(store).get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
  function put(store,value){return new Promise((res,rej)=>{const r=tx(store,"readwrite").put(value);r.onsuccess=()=>res(value);r.onerror=()=>rej(r.error)})}
  function remove(store,key){return new Promise((res,rej)=>{const r=tx(store,"readwrite").delete(key);r.onsuccess=()=>res();r.onerror=()=>rej(r.error)})}
  /* One IndexedDB transaction: every put/remove inside fn is saved together or not at all. If fn throws, nothing is written. */
  function transact(stores,fn){return new Promise((resolve,reject)=>{let t;try{t=db.transaction(stores,"readwrite")}catch(e){return reject(e)}
    const r=q=>new Promise((res,rej)=>{q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});
    const api={get:(s,k)=>r(t.objectStore(s).get(k)),all:s=>r(t.objectStore(s).getAll()),put:(s,v)=>r(t.objectStore(s).put(v)).then(()=>v),remove:(s,k)=>r(t.objectStore(s).delete(k))};
    let out;t.oncomplete=()=>resolve(out);t.onabort=()=>reject(t.error||new Error("Transaction aborted"));
    Promise.resolve().then(()=>fn(api)).then(v=>{out=v},e=>{try{t.abort()}catch(_){}reject(e)});});}
  return {open,all,get,put,remove,transact};
})();