# LIVE_FIRESTORE_AUDIT
**Status: NOT PERFORMED.** No Firebase credentials, no console access, no export. A repository inspection is not a live audit and this file does not pretend otherwise.

## What I need (read-only, safe)
1. A **read-only IAM role** (Cloud Datastore Viewer) service account for project `elite-customs-os`, kept on your machine, OR run the script below yourself and send me only the redacted JSON.
2. **Deployed rules text** (Console → Firestore → Rules). The repo copy may differ; compare with `firestore.rules`.
3. **Deployed indexes** (Console → Indexes).

## Read-only inventory script (counts and field names/types only, never values)
```js
// node audit-readonly.js   (FIREBASE_SERVICE_ACCOUNT = viewer key, file path in GOOGLE_APPLICATION_CREDENTIALS)
const admin=require('firebase-admin');admin.initializeApp({projectId:'elite-customs-os'});const db=admin.firestore();
(async()=>{const out={};for(const c of await db.listCollections()){const s=await c.limit(200).get();const f={};
s.forEach(d=>{for(const[k,v]of Object.entries(d.data())){const t=v&&v.toDate?'timestamp':Array.isArray(v)?'array':typeof v;(f[k]=f[k]||{})[t]=((f[k]||{})[t]||0)+1}});
const n=(await c.count().get()).data().count;out[c.id]={count:n,sampledDocs:s.size,idSample:s.docs.slice(0,3).map(d=>d.id.replace(/[0-9]/g,'#')),fields:f}}
console.log(JSON.stringify(out,null,1))})()
```
Questions this answers: does `businesses/*` exist? How many orders lack `phoneKey`? Are there duplicate receipt numbers? Do legacy `orderCounter` docs exist? Is `earningsLedger` real?
