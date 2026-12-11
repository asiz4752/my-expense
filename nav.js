/* ============================================================
   Navigation drawer — mounted by both index.html and dues.html
   ============================================================ */
import { money } from "./store.js";

const GROUPS = [
  [
    { key: "dashboard", label: "Dashboard", icon: "layout-dashboard", href: "index.html" },
    { key: "dues", label: "Dues", icon: "hand-coins", href: "dues.html", counter: true }
  ]
];

const itemMarkup = (item, active) => {
  const isActive = item.key === active;
  const current = isActive ? ' aria-current="page"' : "";
  const counter = item.counter ? '<span class="nav-count" data-due-count></span>' : "";
  return `<a class="nav-item${isActive ? " active" : ""}" href="${item.href}"${current}>
      <i class="ti ti-${item.icon}"></i>${item.label}${counter}
    </a>`;
};

const navMarkup = (active) =>
  GROUPS.map((group) => group.map((item) => itemMarkup(item, active)).join(""))
    .join('<div class="nav-divider"></div>');

const balanceMarkup = `
  <div class="drawer-foot">
    <div class="foot-top"><span data-balance-label>Remaining this month</span><strong data-balance-value>${money(0)}</strong></div>
    <div class="progress"><div class="progress-bar" data-balance-bar></div></div>
    <div class="foot-sub" data-balance-sub></div>
  </div>`;

const drawerMarkup = (active, showBalance) => `
  <div class="drawer-head">
    <strong>Menu</strong>
    <button type="button" class="drawer-close" aria-label="Close menu"><i class="ti ti-x"></i></button>
  </div>

  <div class="dues-strip">
    <a class="dues-cell" href="dues.html">
      <span class="lbl"><i class="ti ti-arrow-down-left"></i>To get</span>
      <span class="amt get" data-due-get>${money(0)}</span>
    </a>
    <a class="dues-cell" href="dues.html">
      <span class="lbl"><i class="ti ti-arrow-up-right"></i>To give</span>
      <span class="amt give" data-due-give>${money(0)}</span>
    </a>
  </div>

  <nav class="nav" aria-label="Sections">${navMarkup(active)}</nav>

  ${showBalance ? balanceMarkup : ""}`;

/**
 * Injects the drawer + scrim and wires the hamburger button.
 *
 * @param {object} options
 * @param {string} options.active      key of the current page's nav item
 * @param {boolean} options.showBalance render the month balance footer
 * @returns {{ open: Function, close: Function, setDuesSummary: Function, setBalance: Function }}
 */
export function mountNavigation({ active = "", showBalance = false } = {}) {
  const burger = document.querySelector("[data-nav-open]");

  const scrim = document.createElement("div");
  scrim.className = "drawer-scrim";
  scrim.setAttribute("aria-hidden", "true");

  const drawer = document.createElement("aside");
  drawer.className = "drawer";
  drawer.id = "appDrawer";
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-modal", "true");
  drawer.setAttribute("aria-label", "Main menu");
  drawer.innerHTML = drawerMarkup(active, showBalance);

  document.body.append(scrim, drawer);

  const closeButton = drawer.querySelector(".drawer-close");

  const isOpen = () => drawer.classList.contains("open");

  function open() {
    if (isOpen()) return;
    drawer.classList.add("open");
    scrim.classList.add("open");
    document.body.classList.add("nav-open");
    burger?.setAttribute("aria-expanded", "true");
    closeButton.focus();
  }

  function close() {
    if (!isOpen()) return;
    drawer.classList.remove("open");
    scrim.classList.remove("open");
    document.body.classList.remove("nav-open");
    burger?.setAttribute("aria-expanded", "false");
    burger?.focus();
  }

  burger?.addEventListener("click", () => (isOpen() ? close() : open()));
  scrim.addEventListener("click", close);
  closeButton.addEventListener("click", close);

  // Any link inside the drawer navigates away, so drop the open state first.
  drawer.addEventListener("click", (ev) => {
    if (ev.target.closest("a[href]")) close();
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && isOpen()) close();
  });

  // Keep focus inside the drawer while it is open.
  drawer.addEventListener("keydown", (ev) => {
    if (ev.key !== "Tab") return;
    const focusable = [...drawer.querySelectorAll("a[href], button:not([disabled])")];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (ev.shiftKey && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  });

  return {
    open,
    close,

    /** Totals shown in the drawer strip and beside the Dues item. */
    setDuesSummary({ get = 0, give = 0, count = 0 } = {}) {
      drawer.querySelector("[data-due-get]").textContent = money(get);
      drawer.querySelector("[data-due-give]").textContent = money(give);
      const counter = drawer.querySelector("[data-due-count]");
      if (counter) counter.textContent = count > 0 ? String(count) : "";
    },

    /** Month balance footer (dashboard only). */
    setBalance({ remaining = 0, income = 0, pct = 0, monthLabel = "this month" } = {}) {
      const value = drawer.querySelector("[data-balance-value]");
      if (!value) return;
      value.textContent = money(remaining);
      value.classList.toggle("negative", remaining < 0);
      drawer.querySelector("[data-balance-label]").textContent = `Remaining ${monthLabel}`;
      const bar = drawer.querySelector("[data-balance-bar]");
      bar.style.width = `${Math.min(Math.max(pct, 0), 100)}%`;
      bar.style.background =
        pct >= 100 ? "var(--red)" : pct >= 75 ? "var(--amber)" : "var(--green)";
      drawer.querySelector("[data-balance-sub]").textContent = income
        ? `of ${money(income)} income`
        : `No income recorded ${monthLabel}`;
    }
  };
}
