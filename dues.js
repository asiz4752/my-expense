/* ============================================================
   Dues page — money to get and money to give.
   One entry row on top, then two lists: to receive / to pay.
   ============================================================ */
import {
  collection, addDoc, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  db, isConfigured, money, esc, parseDate, formatDay, toDateStr,
  toast, setSyncStatus
} from "./store.js";
import { mountNavigation } from "./nav.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const navigation = mountNavigation({ active: "dues" });

let entries = [];              // { id, kind, amount, person, date, purpose }
let editingId = null;

/* ============================================================
   Helpers
   ============================================================ */
const isGive = (entry) => entry.kind === "give";

const byDateDesc = (a, b) =>
  b.date.localeCompare(a.date) || (b.createdAtMs || 0) - (a.createdAtMs || 0);

const sumOf = (list) => list.reduce((total, entry) => total + (Number(entry.amount) || 0), 0);

const countLabel = (count) => `${count} ${count === 1 ? "entry" : "entries"}`;

/**
 * Compact time elapsed between a stored date and today:
 * "today", "18d ago", "1y 11m 12d ago", or "in 3d" for future dates.
 */
function elapsedLabel(dateStr) {
  const start = parseDate(dateStr);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (start.getTime() === today.getTime()) return "today";

  if (start > today) {
    const ahead = Math.round((start - today) / 86400000);
    return `in ${ahead}d`;
  }

  let years = today.getFullYear() - start.getFullYear();
  let months = today.getMonth() - start.getMonth();
  let days = today.getDate() - start.getDate();

  if (days < 0) {
    months -= 1;
    // Days in the month before today.
    days += new Date(today.getFullYear(), today.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  if (!years && !months && days === 1) return "1d ago";

  const parts = [];
  if (years) parts.push(`${years}y`);
  if (months) parts.push(`${months}m`);
  if (days) parts.push(`${days}d`);

  if (!parts.length) return "today";
  return `${parts.join(" ")} ago`;
}

/* ============================================================
   Rendering
   ============================================================ */
const rowActions = (entry) => `
  <span class="row-actions">
    <button type="button" class="icon-btn" data-edit="${entry.id}" title="Edit entry" aria-label="Edit entry for ${esc(entry.person)}">
      <i class="ti ti-pencil" aria-hidden="true"></i>
    </button>
    <button type="button" class="icon-btn del" data-del="${entry.id}" title="Delete entry" aria-label="Delete entry for ${esc(entry.person)}">
      <i class="ti ti-trash" aria-hidden="true"></i>
    </button>
  </span>`;

const bucketRow = (entry) => `
  <div class="lrow">
    <span class="p-name">${esc(entry.person)}</span>
    <span class="p-purpose">${esc(entry.purpose) || "—"}</span>
    <span class="p-date">${formatDay(entry.date)}<span class="p-ago">${elapsedLabel(entry.date)}</span></span>
    <span class="p-amt">${money(entry.amount)}</span>
    ${rowActions(entry)}
  </div>`;

function render() {
  const getRows = entries.filter((entry) => !isGive(entry)).sort(byDateDesc);
  const giveRows = entries.filter(isGive).sort(byDateDesc);
  const getTotal = sumOf(getRows);
  const giveTotal = sumOf(giveRows);

  $("#bucketGetTotal").textContent = money(getTotal);
  $("#bucketGiveTotal").textContent = money(giveTotal);
  $("#bucketGetCount").textContent = countLabel(getRows.length);
  $("#bucketGiveCount").textContent = countLabel(giveRows.length);

  const fill = (container, rows, emptyMessage) => {
    container.innerHTML = rows.length
      ? rows.map(bucketRow).join("")
      : `<div class="empty-row">${emptyMessage}</div>`;
  };

  fill($("#rowsGet"), getRows, "No amounts to receive.");
  fill($("#rowsGive"), giveRows, "No amounts to pay.");

  navigation.setDuesSummary({ get: getTotal, give: giveTotal, count: entries.length });
}

/* ============================================================
   Form
   ============================================================ */
function setFormDirection(form, kind) {
  form.dataset.kind = kind;
  [...form.querySelectorAll("[data-dir]")].forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dir === kind));
  });
}

function readForm(form) {
  return {
    kind: form.dataset.kind === "give" ? "give" : "get",
    amount: Number(form.elements.amount.value),
    person: form.elements.person.value.trim(),
    date: form.elements.date.value,
    purpose: form.elements.purpose.value.trim()
  };
}

function validate(value) {
  if (!(value.amount > 0)) return "Enter an amount greater than 0.";
  if (!value.person) return "Enter who this entry is with.";
  if (!value.date) return "Pick a date.";
  return "";
}

async function saveEntry(form) {
  if (!db) return toast("Add your Firebase config first.", true);

  const value = readForm(form);
  const problem = validate(value);
  if (problem) return toast(problem, true);

  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;

  try {
    await addDoc(collection(db, "dues"), {
      ...value,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp()
    });

    // Clear the entry for the next one; the chosen date is kept as typed.
    form.elements.amount.value = "";
    form.elements.person.value = "";
    form.elements.purpose.value = "";
    form.elements.amount.focus();

    render();
    toast("Entry saved ✓");
  } catch (error) {
    console.error(error);
    toast("Failed to save entry.", true);
  } finally {
    submit.disabled = false;
  }
}

function wireEntryForm(form) {
  setFormDirection(form, form.dataset.kind || "get");
  form.elements.date.value = toDateStr(new Date());

  [...form.querySelectorAll("[data-dir]")].forEach((button) => {
    button.addEventListener("click", () => setFormDirection(form, button.dataset.dir));
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    saveEntry(form);
  });
}

/* ============================================================
   Edit / delete
   ============================================================ */
const editForm = $("#editForm");

const closeEdit = () => {
  $("#editModal").classList.add("hidden");
  editingId = null;
};

function openEdit(id) {
  const entry = entries.find((item) => item.id === id);
  if (!entry) return;

  editingId = id;
  setFormDirection(editForm, isGive(entry) ? "give" : "get");
  editForm.elements.amount.value = entry.amount;
  editForm.elements.date.value = entry.date;
  editForm.elements.person.value = entry.person;
  editForm.elements.purpose.value = entry.purpose || "";

  $("#editModal").classList.remove("hidden");
  editForm.elements.amount.focus();
}

async function removeEntry(id) {
  const entry = entries.find((item) => item.id === id);
  if (!entry || !db) return;
  if (!confirm(`Delete the ${money(entry.amount)} entry for ${entry.person}?`)) return;

  try {
    await deleteDoc(doc(db, "dues", id));
    toast("Entry deleted");
  } catch (error) {
    console.error(error);
    toast("Delete failed.", true);
  }
}

/* ============================================================
   Events
   ============================================================ */
$$("[data-add-kind]").forEach((button) => {
  button.addEventListener("click", () => {
    const form = $("#entryForm");
    setFormDirection(form, button.dataset.addKind);
    form.scrollIntoView({ block: "nearest", behavior: "smooth" });
    form.elements.amount.focus();
  });
});

document.addEventListener("click", (event) => {
  const editButton = event.target.closest("[data-edit]");
  if (editButton) {
    openEdit(editButton.dataset.edit);
    return;
  }

  const deleteButton = event.target.closest("[data-del]");
  if (deleteButton) removeEntry(deleteButton.dataset.del);
});

editForm.querySelectorAll("[data-dir]").forEach((button) => {
  button.addEventListener("click", () => setFormDirection(editForm, button.dataset.dir));
});

editForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingId || !db) return;

  const value = readForm(editForm);
  const problem = validate(value);
  if (problem) return toast(problem, true);

  try {
    await updateDoc(doc(db, "dues", editingId), value);
    closeEdit();
    render();
    toast("Entry updated ✓");
  } catch (error) {
    console.error(error);
    toast("Update failed.", true);
  }
});

$("#editCancel").addEventListener("click", closeEdit);
$("#editModal").addEventListener("click", (event) => {
  if (event.target.id === "editModal") closeEdit();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#editModal").classList.contains("hidden")) closeEdit();
});

/* ============================================================
   Boot
   ============================================================ */
$("#duesDate").textContent = new Date().toLocaleDateString("en-GB", {
  weekday: "long", day: "numeric", month: "long", year: "numeric"
});

wireEntryForm($("#entryForm"));

if (!isConfigured) {
  $("#configBanner").classList.remove("hidden");
  setSyncStatus("error", "Not configured");
  render();
} else {
  setSyncStatus("", "Connecting…");
  render();

  onSnapshot(collection(db, "dues"), (snapshot) => {
    entries = snapshot.docs
      .map((document) => ({ id: document.id, ...document.data() }))
      .filter((entry) => entry.date && entry.person);

    setSyncStatus("online", "Live · synced");
    render();
  }, (error) => {
    console.error(error);
    setSyncStatus("error", "Sync failed");
    toast("Could not read dues. Add a Firestore rule for the dues collection.", true);
  });
}
