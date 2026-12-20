import {
  collection, addDoc, doc, setDoc, updateDoc, deleteDoc,
  onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  db, isConfigured, money, esc, parseDate, toDateStr, toMonthKey, formatDay,
  toast, setSyncStatus
} from "./store.js";
import { mountNavigation } from "./nav.js";

/* ============================================================
   Helpers
   ============================================================ */
const $ = (s) => document.querySelector(s);

/* ============================================================
   Categories (color-coded)
   ============================================================ */
const DEFAULT_CATS = {
  Food:          { color: "#f97316", icon: "🍔" },
  Travel:        { color: "#0ea5e9", icon: "🚗" },
  Bills:         { color: "#8b5cf6", icon: "🧾" },
  Shopping:      { color: "#ec4899", icon: "🛍️" },
  Entertainment: { color: "#eab308", icon: "🎬" },
  Health:        { color: "#10b981", icon: "💊" },
  Savings:       { color: "#22c55e", icon: "💰" },
  Kuri:          { color: "#6366f1", icon: "🤝" },
  Rent:          { color: "#f43f5e", icon: "🏠" },
  Home:          { color: "#14b8a6", icon: "🏡" },
  Wallet:        { color: "#64748b", icon: "👛" },
  Charity:       { color: "#ef4444", icon: "❤️" },
  "Pan shop":    { color: "#84cc16", icon: "🌿" },
};
const PALETTE = ["#14b8a6", "#f43f5e", "#6366f1", "#84cc16", "#d946ef", "#06b6d4", "#fb923c", "#a855f7"];
function hashStr(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
const catColor = (n) => DEFAULT_CATS[n]?.color || PALETTE[hashStr(n.toLowerCase()) % PALETTE.length];
const catIcon = (n) => DEFAULT_CATS[n]?.icon || "🏷️";
const tint = (hex, a = 0.14) => {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a})`;
};

/* ============================================================
   Firebase init + navigation drawer
   ============================================================ */
const navigation = mountNavigation({ active: "dashboard", showBalance: true });

if (!isConfigured) {
  $("#configBanner").classList.remove("hidden");
  setSyncStatus("error", "Not configured");
}

/* ============================================================
   State
   ============================================================ */
let expenses = [];      // { id, category, amount, date, note }
let incomes = {};       // { "YYYY-MM": amount }
let chart = null;
let editingId = null;
let selectedCategory = null;
const currentMonthKey = toMonthKey(new Date());
let selectedMonthKey = currentMonthKey;
const EXPANDED_DATES_KEY = "myExpense.expandedDates";

function loadExpandedDates() {
  try {
    const stored = localStorage.getItem(EXPANDED_DATES_KEY);
    if (!stored) return new Set();
    const dates = JSON.parse(stored);
    if (!Array.isArray(dates) || dates.some((date) => typeof date !== "string")) {
      throw new TypeError("Stored expanded dates must be an array of strings.");
    }
    return new Set(dates);
  } catch (error) {
    console.error("Could not load expanded dates.", error);
    toast("Could not restore expanded dates.", true);
    return new Set();
  }
}

let expandedDates = loadExpandedDates();

function saveExpandedDates() {
  try {
    localStorage.setItem(EXPANDED_DATES_KEY, JSON.stringify([...expandedDates]));
  } catch (error) {
    console.error("Could not save expanded dates.", error);
    toast("Could not save expanded dates.", true);
  }
}

function syncDayGroup(group) {
  const expanded = expandedDates.has(group.dataset.date);
  group.querySelector("[data-day-toggle]").setAttribute("aria-expanded", String(expanded));
  group.querySelector(".day-chevron").textContent = expanded ? "−" : "+";
  group.querySelector(".day-entries").hidden = !expanded;
}

function setDayExpanded(date, expanded) {
  if (expanded) expandedDates.add(date);
  else expandedDates.delete(date);
  saveExpandedDates();

  const group = [...$("#dayList").querySelectorAll(".day-group")]
    .find((item) => item.dataset.date === date);
  if (group) syncDayGroup(group);
}

function setAllDaysExpanded(expanded) {
  const groups = [...$("#dayList").querySelectorAll(".day-group")];
  expandedDates = new Set(expanded ? groups.map((group) => group.dataset.date) : []);
  saveExpandedDates();
  groups.forEach(syncDayGroup);
}

/* ============================================================
   Category <select> handling
   ============================================================ */
function knownCategories() {
  const set = new Set(Object.keys(DEFAULT_CATS));
  expenses.forEach((e) => set.add(e.category));
  return [...set];
}

function fillCategoryOptions() {
  $("#expenseCategories").innerHTML =
    knownCategories().map((category) => `<option value="${esc(category)}"></option>`).join("");
}

function resolveCategory(input) {
  const name = input.value.trim();
  // Re-use existing capitalisation if the category already exists
  const existing = knownCategories().find((c) => c.toLowerCase() === name.toLowerCase());
  return existing || name.charAt(0).toUpperCase() + name.slice(1);
}

/* ============================================================
   Firestore listeners
   ============================================================ */
function startListeners() {
  onSnapshot(collection(db, "expenses"), (snap) => {
    expenses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setSyncStatus("online", "Live · synced");
    fillCategoryOptions();
    refreshMonthOptions();
    renderAll();
  }, (err) => {
    console.error(err);
    setSyncStatus("error", "Sync error");
    toast("Could not read data. Check Firestore rules & config.", true);
  });

  // Dues totals feed the menu strip only — they never touch the summary cards.
  onSnapshot(collection(db, "dues"), (snap) => {
    let getTotal = 0;
    let giveTotal = 0;
    snap.forEach((d) => {
      const data = d.data();
      const amount = Number(data.amount) || 0;
      if (data.kind === "give") giveTotal += amount;
      else getTotal += amount;
    });
    navigation.setDuesSummary({ get: getTotal, give: giveTotal, count: snap.size });
  }, (err) => console.error("Could not read dues for the menu.", err));

  onSnapshot(collection(db, "incomes"), (snap) => {
    incomes = {};
    snap.forEach((d) => { incomes[d.id] = Number(d.data().amount) || 0; });
    syncIncomeInput();
    refreshMonthOptions();
    renderAll();
  }, (err) => console.error(err));
}

/* ============================================================
   Rendering
   ============================================================ */
function sum(list) { return list.reduce((t, e) => t + Number(e.amount || 0), 0); }

function monthLabel(key, options = {}) {
  return parseDate(`${key}-01`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    ...options
  });
}

function monthKeyOffset(key, offset) {
  const [year, month] = key.split("-").map(Number);
  return toMonthKey(new Date(year, month - 1 + offset, 1));
}

function pdfMoney(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })}`;
}

function selectedMonthExpenses() {
  const isCurrentMonth = selectedMonthKey === currentMonthKey;
  const todayStr = toDateStr(new Date());
  return expenses
    .filter((expense) =>
      expense.date.startsWith(selectedMonthKey) && (!isCurrentMonth || expense.date <= todayStr)
    )
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAtMs || 0) - (b.createdAtMs || 0));
}

function downloadMonthlyPdf() {
  const jspdf = window.jspdf?.jsPDF;
  if (!jspdf || typeof window.jspdf?.jsPDF !== "function") {
    toast("PDF library could not be loaded. Check your internet connection.", true);
    return;
  }

  const button = $("#downloadMonthlyPdf");
  button.disabled = true;
  try {
    const monthExpenses = selectedMonthExpenses();
    const income = incomes[selectedMonthKey] || 0;
    const spent = sum(monthExpenses);
    const remaining = income - spent;
    const categoryTotals = {};
    monthExpenses.forEach((expense) => {
      categoryTotals[expense.category] = (categoryTotals[expense.category] || 0) + Number(expense.amount);
    });
    const categoryRows = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([category, amount]) => [
        category,
        `${monthExpenses.filter((expense) => expense.category === category).length} entries`,
        pdfMoney(amount)
      ]);
    const expenseRows = monthExpenses.map((expense) => [
      formatDay(expense.date),
      expense.category,
      expense.note || "-",
      pdfMoney(expense.amount)
    ]);

    const doc = new jspdf({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const selectedMonthName = monthLabel(selectedMonthKey);

    doc.setFillColor(91, 108, 255);
    doc.rect(0, 0, pageWidth, 32, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text("ARM Expense Tracker", 14, 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text(`Monthly Expense Report - ${selectedMonthName}`, 14, 23);

    doc.setTextColor(30, 36, 51);
    doc.setFontSize(10);
    doc.text(`Income: ${pdfMoney(income)}`, 14, 43);
    doc.text(`Total expenses: ${pdfMoney(spent)}`, 78, 43);
    doc.text(`Remaining: ${pdfMoney(remaining)}`, 145, 43);
    doc.text(`Entries: ${monthExpenses.length}`, 14, 51);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Spending by Category", 14, 63);
    doc.autoTable({
      startY: 67,
      head: [["Category", "Entries", "Amount"]],
      body: categoryRows.length ? categoryRows : [["No expenses recorded", "-", pdfMoney(0)]],
      foot: [["Total", String(monthExpenses.length), pdfMoney(spent)]],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [91, 108, 255], textColor: [255, 255, 255] },
      footStyles: { fillColor: [238, 240, 255], textColor: [30, 36, 51], fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 90 }, 1: { cellWidth: 35 }, 2: { halign: "right" } }
    });

    const categoryTableEnd = doc.lastAutoTable.finalY;
    if (categoryTableEnd > pageHeight - 45) doc.addPage();
    const detailsHeadingY = categoryTableEnd > pageHeight - 45 ? 20 : categoryTableEnd + 12;
    const detailsTableY = categoryTableEnd > pageHeight - 45 ? 24 : categoryTableEnd + 16;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Expense Details", 14, detailsHeadingY);
    doc.autoTable({
      startY: detailsTableY,
      head: [["Date", "Category", "Note", "Amount"]],
      body: expenseRows.length ? expenseRows : [["-", "No expenses recorded", "-", pdfMoney(0)]],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: [91, 108, 255], textColor: [255, 255, 255] },
      columnStyles: {
        0: { cellWidth: 29 },
        1: { cellWidth: 42 },
        2: { cellWidth: 80 },
        3: { cellWidth: 30, halign: "right" }
      },
      didDrawPage: (data) => {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(122, 130, 150);
        doc.text(
          `Generated on ${new Date().toLocaleDateString("en-IN")} | Page ${data.pageNumber}`,
          14,
          pageHeight - 10
        );
      },
      margin: { top: 14, bottom: 16 }
    });

    doc.save(`monthly-expense-${selectedMonthKey}.pdf`);
    toast("Monthly expense PDF downloaded.");
  } catch (error) {
    console.error("Could not generate monthly expense PDF.", error);
    toast("Could not create the PDF.", true);
  } finally {
    button.disabled = false;
  }
}

function refreshMonthOptions() {
  const select = $("#analysisMonth");
  const months = new Set([currentMonthKey, ...Object.keys(incomes)]);
  expenses.forEach((expense) => {
    if (/^\d{4}-\d{2}$/.test(expense.date?.slice(0, 7))) {
      months.add(expense.date.slice(0, 7));
    }
  });
  const sorted = [...months].sort().reverse();
  select.innerHTML = sorted.map((key) =>
    `<option value="${key}"${key === selectedMonthKey ? " selected" : ""}>${monthLabel(key)}</option>`
  ).join("");
}

function renderAll() {
  const now = new Date();
  const isCurrentMonth = selectedMonthKey === currentMonthKey;
  const selectedDate = parseDate(`${selectedMonthKey}-01`);
  const prevKey = monthKeyOffset(selectedMonthKey, -1);
  const todayStr = toDateStr(now);
  const daysInMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0).getDate();
  const today = now.getDate();
  const elapsedDays = isCurrentMonth ? today : daysInMonth;
  const selectedMonthName = monthLabel(selectedMonthKey);

  $("#monthLabel").textContent =
    isCurrentMonth
      ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : selectedMonthName;

  const cur = expenses.filter((e) =>
    e.date.startsWith(selectedMonthKey) && (!isCurrentMonth || e.date <= todayStr)
  );
  const prev = expenses.filter((e) => e.date.startsWith(prevKey));

  const income = incomes[selectedMonthKey] || 0;
  const spent = sum(cur);
  const remaining = income - spent;
  const lastSpent = sum(prev);
  const lastComparison = isCurrentMonth
    ? sum(prev.filter((e) => Number(e.date.slice(8, 10)) <= today))
    : lastSpent;

  /* ---- Summary cards ---- */
  $("#incomeTitle").textContent = isCurrentMonth ? "Total Monthly Income" : `${selectedMonthName} Income`;
  $("#incomeValue").textContent = money(income);
  $("#incomeSub").textContent = income
    ? `Received in ${selectedMonthName}`
    : isCurrentMonth ? "Add your income below ↓" : "No income recorded for this month";

  $("#spentTitle").textContent = isCurrentMonth ? "Spent This Month" : `Spent in ${selectedMonthName}`;
  $("#spentValue").textContent = money(spent);
  const avg = elapsedDays ? spent / elapsedDays : 0;
  $("#spentSub").textContent = `Avg ${money(avg)}/day · ${cur.length} entr${cur.length === 1 ? "y" : "ies"}`;

  $("#remainingTitle").textContent = isCurrentMonth ? "Remaining Balance" : `${selectedMonthName} Balance`;
  $("#remainingValue").textContent = money(remaining);
  const pct = income > 0 ? (spent / income) * 100 : (spent > 0 ? 100 : 0);
  const bar = $("#progressBar");
  bar.style.width = Math.min(pct, 100) + "%";
  bar.style.background = pct >= 100 ? "var(--red)" : pct >= 75 ? "var(--amber)" : "var(--green)";
  const rc = $("#remainingCard");
  rc.classList.toggle("negative", remaining < 0);
  rc.classList.toggle("warning", remaining >= 0 && income > 0 && pct >= 75);

  const daysLeft = daysInMonth - today + 1;
  if (!income) {
    $("#remainingSub").textContent = isCurrentMonth
      ? "Set income to see your balance"
      : "No income recorded for this month";
  } else if (remaining < 0) {
    $("#remainingSub").innerHTML = `<span class="bad">Over budget by ${money(-remaining)}</span>`;
  } else if (!isCurrentMonth) {
    $("#remainingSub").innerHTML = `${pct.toFixed(0)}% used · <b>${money(remaining)}</b> remaining`;
  } else {
    $("#remainingSub").innerHTML = `${pct.toFixed(0)}% used · safe to spend <b>${money(remaining / daysLeft)}</b>/day`;
  }

  navigation.setBalance({
    remaining,
    income,
    pct,
    monthLabel: isCurrentMonth ? "this month" : `in ${selectedMonthName}`
  });

  $("#lastTitle").textContent = `${monthLabel(prevKey, { month: "short" })} Spent`;
  $("#lastValue").textContent = money(lastSpent);
  if (!prev.length) {
    $("#lastSub").textContent = "No data for previous month";
  } else {
    const diff = spent - lastComparison;
    const comparison = isCurrentMonth ? "than the same period" : "than the previous month";
    if (diff < 0) $("#lastSub").innerHTML = `<span class="good">▼ ${money(-diff)} less</span> ${comparison}`;
    else if (diff > 0) $("#lastSub").innerHTML = `<span class="bad">▲ ${money(diff)} more</span> ${comparison}`;
    else $("#lastSub").textContent = isCurrentMonth ? "Same as this point last month" : "Same as the selected month";
  }

  /* ---- Category analysis ---- */
  const totals = {};
  cur.forEach((e) => { totals[e.category] = (totals[e.category] || 0) + Number(e.amount); });
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  renderHighLow(entries, spent);
  renderChart(entries, spent);
  renderCategoryDetails(cur);
  $("#chartMonthLabel").textContent = isCurrentMonth ? "(this month)" : `(${selectedMonthName})`;

  /* ---- Day list ---- */
  renderDayList(cur, todayStr, spent);
}

function renderHighLow(entries, spent) {
  const set = (p, name, amt, note) => {
    $(`#${p}Name`).innerHTML = name; $(`#${p}Amount`).textContent = amt; $(`#${p}Note`).textContent = note;
  };
  if (!entries.length) {
    set("high", "—", "", "No spending yet");
    set("low", "—", "", "No spending yet");
    return;
  }
  const [hn, ha] = entries[0];
  const [ln, la] = entries[entries.length - 1];
  set("high", `${catIcon(hn)} ${esc(hn)}`, money(ha), `${((ha / spent) * 100).toFixed(0)}% of selected month's spending — review it first`);
  if (entries.length === 1) set("low", "—", "", "Only one category so far");
  else set("low", `${catIcon(ln)} ${esc(ln)}`, money(la), `${((la / spent) * 100).toFixed(0)}% of selected month's spending`);
}

const valueLabels = {
  id: "valueLabels",
  afterDatasetsDraw(chartInstance) {
    const dataset = chartInstance.data.datasets[0];
    if (!dataset) return;

    const { ctx } = chartInstance;
    const bars = chartInstance.getDatasetMeta(0).data;
    ctx.save();
    ctx.font = "600 11px Inter, sans-serif";
    ctx.fillStyle = "#4a5168";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    bars.forEach((bar, index) => {
      const value = Number(dataset.data[index]);
      if (!Number.isFinite(value)) return;
      const { x, y } = bar.getProps(["x", "y"], true);
      ctx.fillText(money(value), x, y - 6);
    });
    ctx.restore();
  }
};

function renderChart(entries, spent) {
  const labels = entries.map((e) => e[0]);
  const data = entries.map((e) => e[1]);
  const colors = labels.map(catColor);
  const empty = !entries.length;
  $("#chartEmpty").classList.toggle("hidden", !empty);
  $(".chart-wrap").style.height = "320px";

  if (chart) {
    chart.data.labels = labels;
    chart.data.datasets[0].data = data;
    chart.data.datasets[0].backgroundColor = colors;
    chart.update();
  } else {
    chart = new Chart($("#catChart"), {
      type: "bar",
      data: { labels, datasets: [{ data, backgroundColor: colors, borderRadius: 6, maxBarThickness: 42 }] },
      options: {
        maintainAspectRatio: false,
        layout: { padding: { top: 12 } },
        onClick: (event, elements) => {
          if (!elements.length) return;
          const category = chart.data.labels[elements[0].index];
          if (category) showCategoryDetails(category);
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: true,
            callbacks: {
              label: (ctx) => {
                const total = ctx.dataset.data.reduce((sum, value) => sum + Number(value || 0), 0);
                return ` ${money(ctx.parsed.y)} (${(total ? (ctx.parsed.y / total) * 100 : 0).toFixed(1)}%)`;
              }
            }
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { autoSkip: false, maxRotation: 45, minRotation: 0 }
          },
          y: {
            beginAtZero: true,
            grace: "18%",
            grid: { color: "#eef0f6" },
            ticks: { callback: (value) => money(value) }
          }
        }
      },
      plugins: [valueLabels]
    });
  }

  $("#legend").innerHTML = entries.map(([n, v]) =>
    `<li><button type="button" class="legend-button${selectedCategory === n ? " active" : ""}" data-category="${esc(n)}" aria-label="Show expenses for ${esc(n)}" aria-pressed="${selectedCategory === n}">
      <span class="sw" style="background:${catColor(n)}"></span>
      <span class="legend-info">
        <span class="nm">${catIcon(n)} ${esc(n)}</span>
        <span class="pc">${money(v)} · ${((v / spent) * 100).toFixed(0)}%</span>
      </span>
    </button></li>`
  ).join("");
}

function showCategoryDetails(category) {
  selectedCategory = category;
  renderCategoryDetails(selectedMonthExpenses());
  $("#categoryDetails").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderCategoryDetails(cur) {
  const panel = $("#categoryDetails");
  if (!selectedCategory) {
    panel.classList.add("hidden");
    return;
  }

  const filtered = cur
    .filter((expense) => expense.category === selectedCategory)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAtMs || 0) - (a.createdAtMs || 0));

  if (!filtered.length) {
    selectedCategory = null;
    panel.classList.add("hidden");
    return;
  }

  $("#categoryDetailsTitle").innerHTML =
    `${catIcon(selectedCategory)} ${esc(selectedCategory)} · ${monthLabel(selectedMonthKey)}`;
  $("#categoryDetailsList").innerHTML = filtered.map((expense) => {
    const c = catColor(expense.category);
    return `
      <div class="category-detail-row">
        <div class="category-detail-date">
          <span class="category-detail-dot" style="background:${c}"></span>
          <span>${formatDay(expense.date)}</span>
        </div>
        <div class="category-detail-note">${esc(expense.note) || "Expense"}</div>
        <div class="category-detail-amount">${money(expense.amount)}</div>
      </div>`;
  }).join("");
  panel.classList.remove("hidden");

  $("#legend").querySelectorAll("[data-category]").forEach((button) => {
    const active = button.dataset.category === selectedCategory;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function renderDayList(cur, todayStr, spent) {
  const box = $("#dayList");
  $("#listSummary").textContent = cur.length ? `${cur.length} expense${cur.length === 1 ? "" : "s"} · ${money(spent)}` : "";
  if (!cur.length) {
    box.innerHTML = `<div class="empty-state"><div class="big">🗒️</div>No expenses recorded for this month.</div>`;
    return;
  }
  const groups = {};
  cur.forEach((e) => (groups[e.date] = groups[e.date] || []).push(e));
  const days = Object.keys(groups).sort().reverse();

  box.innerHTML = days.map((d) => {
    const list = groups[d].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    const label = parseDate(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    const expanded = expandedDates.has(d);
    const rows = list.map((e) => {
      const c = catColor(e.category);
      return `
        <div class="exp-row">
          <div class="exp-icon" style="background:${tint(c)}">${catIcon(e.category)}</div>
          <div class="exp-main">
            <div class="exp-cat">${esc(e.category)}<span class="tag" style="background:${tint(c, .15)};color:${c}">${esc(e.category)}</span></div>
            <div class="exp-note">${esc(e.note) || "—"}</div>
          </div>
          <div class="exp-amount">${money(e.amount)}</div>
          <div class="exp-actions">
            <button class="icon-btn" data-edit="${e.id}" title="Edit">✏️</button>
            <button class="icon-btn del" data-del="${e.id}" title="Delete">🗑️</button>
          </div>
        </div>`;
    }).join("");
    return `
      <div class="day-group" data-date="${esc(d)}">
        <button type="button" class="day-head" data-day-toggle aria-expanded="${expanded}">
          <span class="day-title">
            <span>${label}${d === todayStr ? '<span class="today-tag">TODAY</span>' : ""}</span>
            <span class="day-chevron" aria-hidden="true">${expanded ? "−" : "+"}</span>
          </span>
          <span class="day-total">${money(sum(list))}</span>
        </button>
        <div class="day-entries" ${expanded ? "" : "hidden"}>${rows}</div>
      </div>`;
  }).join("");
}

$("#expandAllDays").addEventListener("click", () => setAllDaysExpanded(true));
$("#collapseAllDays").addEventListener("click", () => setAllDaysExpanded(false));
$("#analysisMonth").addEventListener("change", (event) => {
  selectedMonthKey = event.target.value;
  renderAll();
});
$("#legend").addEventListener("click", (event) => {
  const button = event.target.closest("[data-category]");
  if (button) showCategoryDetails(button.dataset.category);
});
$("#categoryDetailsClose").addEventListener("click", () => {
  selectedCategory = null;
  $("#categoryDetails").classList.add("hidden");
  $("#legend").querySelectorAll("[data-category]").forEach((button) => button.classList.remove("active"));
});
$("#downloadMonthlyPdf").addEventListener("click", downloadMonthlyPdf);

/* ============================================================
   Add expense
   ============================================================ */
const expCat = $("#expCategory");

function resetExpenseForm() {
  $("#expAmount").value = "";
  $("#expNote").value = "";
  $("#expDate").max = toDateStr(new Date());
  fillCategoryOptions();
}
$("#expDate").value = toDateStr(new Date());
resetExpenseForm();

$("#expenseForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (!db) return toast("Add your Firebase config first.", true);
  const category = resolveCategory(expCat);
  const amount = parseFloat($("#expAmount").value);
  const expenseDate = $("#expDate").value;
  if (!category || !(amount > 0)) return toast("Enter a valid category and amount.", true);

  const btn = $("#expSubmit"); btn.disabled = true;
  try {
    await addDoc(collection(db, "expenses"), {
      category, amount,
      date: expenseDate,
      note: $("#expNote").value.trim(),
      createdAtMs: Date.now(),
      createdAt: serverTimestamp()
    });
    setDayExpanded(expenseDate, true);
    toast("Expense added ✓");
    resetExpenseForm();
  } catch (e) {
    console.error(e); toast("Failed to save expense.", true);
  } finally { btn.disabled = false; }
});

/* ============================================================
   Monthly income
   ============================================================ */
$("#incMonth").value = toMonthKey(new Date());
function syncIncomeInput() {
  const key = $("#incMonth").value;
  if (document.activeElement !== $("#incAmount")) $("#incAmount").value = incomes[key] ?? "";
}
$("#incMonth").addEventListener("change", () => { $("#incAmount").value = incomes[$("#incMonth").value] ?? ""; });

$("#incomeForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (!db) return toast("Add your Firebase config first.", true);
  const month = $("#incMonth").value;
  const amount = parseFloat($("#incAmount").value);
  if (!month || !(amount >= 0)) return toast("Enter a valid month and amount.", true);
  try {
    await setDoc(doc(db, "incomes", month), { month, amount, updatedAt: serverTimestamp() });
    toast("Income saved ✓");
  } catch (e) {
    console.error(e); toast("Failed to save income.", true);
  }
});

/* ============================================================
   Edit / delete
   ============================================================ */
const editCat = $("#editCategory");

$("#dayList").addEventListener("click", async (ev) => {
  const dayToggle = ev.target.closest("[data-day-toggle]");
  const editBtn = ev.target.closest("[data-edit]");
  const delBtn = ev.target.closest("[data-del]");
  if (dayToggle) {
    const date = dayToggle.closest(".day-group").dataset.date;
    setDayExpanded(date, !expandedDates.has(date));
    return;
  }
  if (editBtn) openEdit(editBtn.dataset.edit);
  if (delBtn) {
    const e = expenses.find((x) => x.id === delBtn.dataset.del);
    if (!e) return;
    if (!confirm(`Delete this ${e.category} expense of ${money(e.amount)}?`)) return;
    try { await deleteDoc(doc(db, "expenses", e.id)); toast("Deleted"); }
    catch (err) { console.error(err); toast("Delete failed.", true); }
  }
});

function openEdit(id) {
  const e = expenses.find((x) => x.id === id);
  if (!e) return;
  editingId = id;
  fillCategoryOptions();
  editCat.value = e.category;
  $("#editAmount").value = e.amount;
  $("#editDate").value = e.date;
  $("#editDate").max = toDateStr(new Date());
  $("#editNote").value = e.note || "";
  $("#editModal").classList.remove("hidden");
}
const closeEdit = () => { $("#editModal").classList.add("hidden"); editingId = null; };
$("#editCancel").addEventListener("click", closeEdit);
$("#editModal").addEventListener("click", (ev) => { if (ev.target.id === "editModal") closeEdit(); });
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeEdit(); });

$("#editForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (!editingId) return;
  const category = resolveCategory(editCat);
  const amount = parseFloat($("#editAmount").value);
  const expenseDate = $("#editDate").value;
  if (!category || !(amount > 0)) return toast("Enter a valid category and amount.", true);
  try {
    await updateDoc(doc(db, "expenses", editingId), {
      category, amount, date: expenseDate, note: $("#editNote").value.trim()
    });
    setDayExpanded(expenseDate, true);
    toast("Expense updated ✓");
    closeEdit();
  } catch (e) { console.error(e); toast("Update failed.", true); }
});

/* ============================================================
   Go
   ============================================================ */
refreshMonthOptions();
renderAll();
if (db) { setSyncStatus("", "Connecting…"); startListeners(); }
