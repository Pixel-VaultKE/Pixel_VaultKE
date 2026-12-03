import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, query, where, limit, getDocs, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = (id) => document.getElementById(id);
const say = (el, msg, kind = "") => { el.textContent = msg; el.className = "status " + kind; };

const configured = !Object.values(firebaseConfig).some((v) => String(v).includes("REPLACE_ME"));
let auth, db, user = null;
if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
} else {
  say($("searchStatus"), "Platform not configured: add Firebase keys in firebase-config.js.", "err");
}

/* ---------- Auth ---------- */
const authMsg = $("authMsg");
const errText = (e) => ({
  "auth/invalid-credential": "Wrong email or password.",
  "auth/email-already-in-use": "That email already has an account. Log in instead.",
  "auth/weak-password": "Password must be at least 8 characters.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/too-many-requests": "Too many attempts. Try again later.",
  "auth/network-request-failed": "Network error. Check your connection."
}[e.code] || "Something went wrong: " + (e.code || e.message));

function needConfig() { if (!configured) { say(authMsg, "Platform not configured yet.", "err"); return true; } return false; }
function creds() {
  const email = $("email").value.trim(), password = $("password").value;
  if (!email || password.length < 8) { say(authMsg, "Enter an email and a password of at least 8 characters.", "err"); return null; }
  return { email, password };
}

$("authForm").addEventListener("submit", async (e) => {
  e.preventDefault(); if (needConfig()) return;
  const c = creds(); if (!c) return;
  try { await signInWithEmailAndPassword(auth, c.email, c.password); say(authMsg, "Logged in.", "ok"); }
  catch (err) { say(authMsg, errText(err), "err"); }
});
$("btnSignup").addEventListener("click", async () => {
  if (needConfig()) return;
  const c = creds(); if (!c) return;
  try { await createUserWithEmailAndPassword(auth, c.email, c.password); say(authMsg, "Account created. You are signed in.", "ok"); }
  catch (err) { say(authMsg, errText(err), "err"); }
});
$("btnReset").addEventListener("click", async () => {
  if (needConfig()) return;
  const email = $("email").value.trim();
  if (!email) return say(authMsg, "Enter your email first.", "err");
  try { await sendPasswordResetEmail(auth, email); say(authMsg, "If that account exists, a reset email has been sent.", "ok"); }
  catch (err) { say(authMsg, errText(err), "err"); }
});
$("btnLogout").addEventListener("click", () => auth && signOut(auth));

if (configured) onAuthStateChanged(auth, (u) => {
  user = u;
  $("authState").textContent = u ? "Signed in as " + u.email : "Not signed in.";
  $("btnLogout").hidden = !u;
  $("btnLogin").hidden = !!u; $("btnSignup").hidden = !!u; $("btnReset").hidden = !!u;
  $("bizFields").disabled = !u;
  if (u) { const f = $("bizForm").elements.contactEmail; if (!f.value) f.value = u.email; }
});

/* ---------- Search (published listings only) ---------- */
let listings = null, activeType = "all";

async function loadListings() {
  if (listings) return listings;
  // Single-field filter only: needs no composite index. Text/type filtering is done in the browser.
  const snap = await getDocs(query(collection(db, "listings"), where("status", "==", "published"), limit(200)));
  listings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return listings;
}

function render(items) {
  const box = $("results"); box.replaceChildren();
  for (const it of items) {
    const card = document.createElement("article"); card.className = "card";
    const h = document.createElement("h3"); h.textContent = it.name || "Untitled";
    const tag = document.createElement("div"); tag.className = "tag";
    tag.textContent = [it.type, it.businessName, it.category].filter(Boolean).join(" · ");
    const p = document.createElement("p"); p.textContent = it.description || "";
    card.append(h, tag, p); box.append(card);
  }
}

async function runSearch() {
  const status = $("searchStatus");
  if (!configured) return;
  say(status, "Searching…");
  try {
    const all = await loadListings();
    const terms = $("q").value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = all.filter((it) => {
      if (activeType !== "all" && it.type !== activeType) return false;
      const hay = [it.name, it.description, it.businessName, it.category].join(" ").toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    render(hits);
    say(status, hits.length ? hits.length + " result" + (hits.length > 1 ? "s" : "") + "." : (all.length ? "No matches. Try different words." : "No published listings yet."));
  } catch (err) {
    console.error(err);
    say(status, err.code === "permission-denied" ? "Search is not permitted. Check Firestore rules are deployed." : "Search failed: " + (err.code || err.message), "err");
  }
}

$("searchForm").addEventListener("submit", (e) => { e.preventDefault(); runSearch(); });
document.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === b));
  activeType = b.dataset.type; runSearch();
}));
runSearch();

/* ---------- Business application ---------- */
$("bizForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("bizMsg");
  if (!configured) return say(msg, "Platform not configured yet.", "err");
  if (!user) return say(msg, "Sign in first.", "err");
  const f = e.target.elements;
  const g = (n) => f[n].value.trim();
  if (!f.consent.checked) return say(msg, "Consent is required to submit.", "err");
  try {
    await addDoc(collection(db, "applications"), {
      userId: user.uid,
      status: "REGISTERED",
      consent: true,
      businessName: g("businessName"), contactName: g("contactName"), contactEmail: g("contactEmail"),
      phone: g("phone"), category: g("category"), products: g("products"), description: g("description"),
      offered: g("offered"), onlinePresence: g("onlinePresence"), objectives: g("objectives"),
      problems: g("problems"), digitalServices: g("digitalServices"), notes: g("notes"),
      createdAt: serverTimestamp()
    });
    e.target.reset();
    say(msg, "Application received. It is now under review; no shop is active yet.", "ok");
  } catch (err) {
    console.error(err);
    say(msg, err.code === "permission-denied" ? "Submission rejected. Check required fields and that you are signed in." : "Submit failed: " + (err.code || err.message), "err");
  }
});
