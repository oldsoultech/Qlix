// Handles "lost my email" requests. Never logs emails or codes (Action logs can be public).
import admin from "firebase-admin";
import crypto from "node:crypto";

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore(), auth = admin.auth();
const sha = t => crypto.createHash("sha256").update(t).digest("hex");

const reqs = await db.collection("recoveryRequests").orderBy("createdAt").limit(200).get();
for (const r of reqs.docs) {
  try {
    const { handle, code, email } = r.data();
    const users = await db.collection("users").where("handle", "==", handle).get();
    for (const u of users.docs) {
      const ref = db.doc(`recoveryCodes/${u.id}`);
      const saved = (await ref.get()).data();
      if (!saved || saved.hash !== sha(code)) continue;
      const user = await auth.getUser(u.id);
      const google = user.providerData.some(p => p.providerId === "google.com");
      await auth.updateUser(u.id, {
        email, emailVerified: false,
        password: crypto.randomBytes(32).toString("base64"), // old password stops working
        ...(google ? { providersToUnlink: ["google.com"] } : {})
      });
      await auth.revokeRefreshTokens(u.id);
      await ref.delete(); // each code works once
      console.log("recovered one account");
      break;
    }
  } catch (e) { console.error("request failed:", e.code || "error"); }
  await r.ref.delete();
}
