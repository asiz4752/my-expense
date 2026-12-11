# Daily Expense Tracker

A responsive expense tracker built with plain HTML, CSS and JavaScript, using Firebase Firestore for real-time storage and Chart.js for charts. There is no build step.

## Files

| File | Purpose |
|---|---|
| `index.html` | Dashboard page structure |
| `dues.html` | Dues page (money to get / money to give) |
| `style.css` | Shared styling, design tokens, navigation drawer |
| `dues.css` | Dues page layout (entry row + two buckets) |
| `app.js` | Dashboard logic, Firestore sync, charts |
| `dues.js` | Dues logic: totals, entry form, edit/delete |
| `store.js` | Shared Firebase setup, currency/date formatters, toast |
| `nav.js` | Hamburger menu and slide-out navigation drawer |
| `firebase-config.js` | Firebase project configuration and currency settings |

## Setup

### 1. Create a Firebase project
1. Go to https://console.firebase.google.com and click **Add project**.
2. Open **Build -> Firestore Database -> Create database**. Choose a region near you (e.g. `asia-south1` for Mumbai) and start in **production mode**.

### 2. Get your config keys
1. Click the gear icon, then **Project settings -> General**.
2. Under **Your apps**, click the **</>** (Web) icon and register an app (any nickname).
3. Copy the `firebaseConfig` values shown.

### 3. Configure the app
The Firebase project configuration is in **`firebase-config.js`**. Replace it with your own project values if needed. You can also change `CURRENCY` / `LOCALE` at the bottom of that file.

### 4. Set Firestore rules
In **Firestore Database -> Rules**, paste the following and click **Publish**. The `dues` rule is required for the Dues page and for the totals shown in the menu:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /expenses/{id} { allow read, write: if true; }
    match /incomes/{id}  { allow read, write: if true; }
    match /dues/{id}     { allow read, write: if true; }
  }
}
```

> These rules are open, so anyone who has your app URL and project ID could read or write your data. They are fine for local, private use. If you deploy publicly, add Firebase Authentication and restrict rules to `request.auth.uid == "<your-uid>"`.

### 5. Run it
The app uses ES modules, so it must be served over http. Opening `index.html` by double-click will not work.

- **VS Code:** install the *Live Server* extension, right-click `index.html`, then **Open with Live Server**.
- **Python:** run `python -m http.server 5500` in this folder, then open http://localhost:5500.
- **Free hosting (optional):** `npm i -g firebase-tools`, then `firebase login`, `firebase init hosting` (public dir = this folder), `firebase deploy`.

## How the data is stored

- `expenses/{autoId}` holds `{ category, amount, date: "YYYY-MM-DD", note, createdAtMs }`
- `incomes/{YYYY-MM}` holds `{ month, amount }`. One document per month, so saving again updates it.
- `dues/{autoId}` holds `{ kind, amount, person, date: "YYYY-MM-DD", purpose, createdAtMs }`, where `kind` is `"get"` (money to receive) or `"give"` (money to pay).

The dashboard listens to all expenses and incomes in real time so the analysis month selector can show any month with recorded data. Open it on two devices and changes appear on both instantly. No composite index is needed.

## Features

- Add, edit and delete expenses, synced live with Firestore
- Preset category suggestions, plus custom categories you can type
- Monthly income per month, with remaining balance, a usage bar and a "safe to spend per day" figure
- A month selector beside the live sync status for viewing complete summaries, category analysis and day-by-day expenses from any recorded month
- Download the selected month's income, category totals, and complete expense list as a PDF
- Last month's total, with a same-period comparison so the comparison is fair mid-month
- Highest and lowest spending category, with their share of the total
- Category bar chart with spending amounts displayed above each category, percentages and a colour-coded legend
- Collapsible day-by-day list with saved expanded dates, Expand All / Collapse All controls, and automatic expansion after adding or editing expenses
- Hamburger menu at the top-left of every page, with a slide-out drawer, a to-get / to-give summary, the month's remaining balance and links to Dashboard and Dues
- Dues page (`dues.html`) for money to get and money to give: an always-visible entry row above two side-by-side lists — to receive and to pay — each headed by its running total and entry count
  - Each row shows how long the amount has been outstanding under its date, e.g. "18 days ago", "2 months 15 days ago", "1 year 3 months 10 days ago"
  - Saving clears amount, person and purpose but keeps the date you picked, so you can log several entries dated the same day
  - Entries can be edited and deleted
  - Dues are kept separate from income, spending and the remaining balance
- Mobile-friendly layout
