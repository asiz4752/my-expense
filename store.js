/* ============================================================
   Shared Firebase setup, formatters and small UI helpers
   Used by app.js (dashboard), dues.js (dues page) and nav.js.
   ============================================================ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, CURRENCY, LOCALE } from "./firebase-config.js";

export const isConfigured =
  Boolean(firebaseConfig.apiKey) && !firebaseConfig.apiKey.startsWith("PASTE");

/** Firestore instance, or null when firebase-config.js still holds placeholders. */
export const db = isConfigured ? getFirestore(initializeApp(firebaseConfig)) : null;

/* ---------------- Formatting ---------------- */

export const money = (value) =>
  new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: CURRENCY,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(Number(value) || 0);

const pad = (n) => String(n).padStart(2, "0");

export const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toMonthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** Parse "YYYY-MM-DD" as a local date (avoids timezone shifts). */
export const parseDate = (str) => {
  const [y, m, d] = str.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** "2026-11-28" -> "28 Nov 2026" */
export const formatDay = (str) =>
  parseDate(str).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

/* ---------------- UI helpers ---------------- */

let toastTimer;

export function toast(message, isError = false) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
}

/** Updates the topbar connection pill (#syncStatus / #syncText). */
export function setSyncStatus(state, text) {
  const pill = document.getElementById("syncStatus");
  const label = document.getElementById("syncText");
  if (!pill || !label) return;
  pill.classList.remove("online", "error");
  if (state) pill.classList.add(state);
  label.textContent = text;
}
