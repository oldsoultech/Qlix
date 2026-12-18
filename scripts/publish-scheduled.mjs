// Publishes Qlix scheduled posts whose time has come. Runs from GitHub Actions every 5 minutes.
// Needs one secret: FIREBASE_SERVICE_ACCOUNT (the full service-account JSON).
import admin from "firebase-admin";

const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({ credential: admin.credential.cert(sa) });
const db = admin.firestore();
const FV = admin.firestore.FieldValue;

// No filter on purpose, so no special index is needed; the list of scheduled posts is small.
const all = await db.collectionGroup("scheduled").get();
const due = all.docs.filter(d => d.ref.parent.parent?.parent?.id === "users"
  && d.data().publishAt && d.data().publishAt.toMillis() <= Date.now());
console.log(`${all.size} scheduled, ${due.length} due`);

async function notify(recipientId, senderId, senderName, type, snippet, postId) {
  if (!recipientId || recipientId === senderId) return;
  const blocked = await db.doc(`users/${recipientId}/blocked/${senderId}`).get();
  if (blocked.exists) return;
  await db.collection("notifications").add({
    recipientId, senderId, senderName, type, snippet: snippet || "", postId: postId || null,
    timestamp: FV.serverTimestamp(), read: false
  });
}

for (const d of due) {
  const uid = d.ref.parent.parent.id;
  const { publishAt, createdAt, failed, ...data } = d.data();
  try {
    // skip people who are banned or timed out right now
    const [ban, to] = await Promise.all([db.doc(`banned/${uid}`).get(), db.doc(`timeouts/${uid}`).get()]);
    if (ban.exists || (to.exists && to.data().until.toMillis() > Date.now())) { console.log("skipping (banned/timed out)", uid); continue; }

    const pref = db.doc(`posts/${d.id}`);
    if (!(await pref.get()).exists) {
      await pref.set({ ...data, authorId: uid, timestamp: FV.serverTimestamp() });
      const name = data.authorName || "Someone";
      const text = data.text || "";
      // followers
      const fol = await db.collection(`users/${uid}/followers`).get();
      await Promise.all(fol.docs.map(f => notify(f.id, uid, name, "newpost", text, d.id)));
      // @mentions
      const handles = [...new Set((text.match(/@([a-zA-Z0-9_]+)/g) || []).map(m => m.slice(1).toLowerCase()))].slice(0, 10);
      for (const h of handles) {
        const u = await db.collection("users").where("handle", "==", h).limit(1).get();
        if (!u.empty) await notify(u.docs[0].id, uid, name, "mention", text, d.id);
      }
      // collaborators
      for (const c of (data.collabUids || [])) await notify(c, uid, name, "collab", text, d.id);
    }
    await d.ref.delete();
    console.log("published", d.id);
  } catch (e) { console.error("failed", d.id, e.message); }
}
