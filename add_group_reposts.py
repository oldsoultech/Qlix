#!/usr/bin/env python3
"""Adds reposting to Qlix groups.

Usage:  python add_group_reposts.py index.html
Writes the patched page to index.new.html and leaves your original untouched.
Every edit is checked to match exactly once; if any doesn't, nothing is written.
"""
import sys

src_path = sys.argv[1] if len(sys.argv) > 1 else "index.html"
html = open(src_path, encoding="utf-8").read()


def swap(old, new):
    global html
    n = html.count(old)
    if n != 1:
        sys.exit(f"Stopped: expected 1 match, found {n} for:\n{old}")
    html = html.replace(old, new)


# 1. CSS: stop hiding the repost button in groups
swap(".is-group .repost-btn, .is-group .send-dm-btn", ".is-group .send-dm-btn")

# 2. Repost button handler: members only, pass the group id
swap(
    "    openRepostDialog(orig);\n",
    '    if (post.groupId && !(groupCtx && groupCtx.id === post.groupId && groupCtx.role)) return toast("Join the group to repost.");\n'
    "    openRepostDialog(orig, post.groupId || null);\n",
)

# 3. Repost box: no link to the main-feed thread for group posts
swap(
    'data-pid="${esc(rp.id || "")}" style="cursor:pointer;"',
    'data-pid="${esc(rp.id || "")}" style="${post.groupId ? "" : "cursor:pointer;"}"',
)
swap(
    'if (id) location.hash = "#post-" + id;',
    'if (id && !post.groupId) location.hash = "#post-" + id;',
)

# 4. Repost dialog takes a group id
swap("function openRepostDialog(orig) {", "function openRepostDialog(orig, groupId = null) {")
swap(
    "await doRepost(orig, ta.value.trim().slice(0, 500));",
    "await doRepost(orig, ta.value.trim().slice(0, 500), groupId);",
)

# 5. Replace doRepost
start = html.index("async function doRepost(orig, comment) {")
end = html.index("// Shared posts inside chats")
new_fn = '''async function doRepost(orig, comment, groupId = null) {
  try {
    const u = (await getDoc(doc(db, "users", currentUser.uid))).data() || {};
    const ref = doc(collection(db, groupId ? "gposts" : "posts"));
    if (!groupId) newestId = ref.id;
    const data = {
      authorId: currentUser.uid,
      authorName: u.displayName || currentUser.displayName || currentUser.email,
      authorPic: u.photoURL || currentUser.photoURL || "",
      text: comment, tags: extractTags(comment), timestamp: serverTimestamp(),
      repost: { id: orig.id, authorId: orig.authorId, authorName: orig.authorName, text: orig.text }
    };
    if (groupId) data.groupId = groupId;
    await setDoc(ref, data);
    if (comment) notifyMentions(comment, ref.id);
    notify(orig.authorId, "repost", comment || orig.text, groupId ? null : orig.id);
    toast(comment ? "Quote posted!" : "Reposted!");
    if (groupId) {
      if (groupCtx && groupCtx.id === groupId) setGroupTab("posts");
    } else if (feedMode === "all" || feedMode === "following") {
      feedEl.prepend(createPostCard({ id: ref.id, ...data, timestamp: new Date() }));
    }
  } catch (e) { toast("Couldn't repost."); }
}

'''
html = html[:start] + new_fn + html[end:]

out = src_path.rsplit(".", 1)[0] + ".new.html"
open(out, "w", encoding="utf-8").write(html)
print("Done. Wrote", out)
