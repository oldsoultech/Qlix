// Run once: deletes stored emails and replaces emails that were used as display names.
import admin from "firebase-admin";

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore(), auth = admin.auth();
const isEmail = v => typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const writer = db.bulkWriter();

function scrub(doc, extra = {}) {
  const d = doc.data(), change = { ...extra };
  for (const k of ["displayName", "authorName", "senderName", "byName", "creatorName", "name", "lastBy"])
    if (isEmail(d[k])) change[k] = "User";
  if (isEmail(d.repost?.authorName)) change["repost.authorName"] = "User";
  for (const [id, n] of Object.entries(d.collabNames || {})) if (isEmail(n)) change[`collabNames.${id}`] = "User";
  if (Object.keys(change).length) writer.update(doc.ref, change);
}

for (const c of ["users", "posts", "gposts", "notifications", "direct_messages", "gchats", "frameTypes", "frameSubmissions", "themeTypes", "themeSubmissions", "appeals"])
  for (const d of (await db.collection(c).get()).docs)
    scrub(d, c === "users" && "email" in d.data() ? { email: admin.firestore.FieldValue.delete() } : {});
for (const g of ["comments", "members", "messages", "scheduled"])
  for (const d of (await db.collectionGroup(g).get()).docs) scrub(d);
await writer.close();

let page;
do {
  const list = await auth.listUsers(1000, page);
  for (const u of list.users) if (isEmail(u.displayName)) await auth.updateUser(u.uid, { displayName: "User" });
  page = list.pageToken;
} while (page);
console.log("done");
