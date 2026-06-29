# BPI Express Teller — Virtual ATM Machine
A class activity project: a realistic, fully interactive ATM simulation themed around BPI (Bank of the Philippine Islands), plus a separate inventory management system and a Google Apps Script logger — all built with vanilla HTML/CSS/JS (no frameworks, no build step).

**Live demo:** open `index.html` directly in any browser, or deploy with GitHub Pages (steps below).

---

## 1. What's inside

```
bpi-atm-project/
├── index.html                  → The ATM machine (main deliverable)
├── css/style.css                → BPI red/maroon kiosk theme, animations
├── js/script.js                  → ATM logic (state machine + anonymous functions)
├── inventory-management/
│   └── index.html               → Task 1: standalone "Tindahan Stock" inventory system
├── google-apps-script/
│   └── Code.gs                   → Task 2: logs every transaction into a Google Sheet
├── screenshots/                  → Placeholder images — swap these for your real screenshots
└── README.md                     → This file
```

## 2. How the ATM works (matches the "real life" requirements)

- **Wallet (left panel):** holds your physical card and cash *outside* the machine. A brand-new visitor starts with no card — they must open an account first.
- **New account:** click "Apply for a new BPI card" (or "New Customer?" on the idle screen). Enter a name, an initial deposit (₱500 minimum), and set a 4-digit PIN. A card is generated and dropped straight into your wallet.
- **Insert Card:** animates the card sliding into the slot. If you have more than one card saved, you'll be asked which one to use.
- **PIN entry:** uses the physical on-screen keypad, exactly like a real ATM — no typing on a keyboard.
- **Main menu:** Balance Inquiry, Withdraw, Deposit, Fund Transfer, Mini Statement, Change PIN.
- **Withdraw:** choose a quick amount or a custom one. Cash dispenses bill-by-bill into the tray, then physically appears in your wallet (with a realistic peso bill breakdown — ₱1000/₱500/₱200/₱100/₱50/₱20).
- **Deposit:** requires you to actually *have* that much cash in your wallet — depositing moves cash out of your wallet and into your balance, exactly like feeding bills into a real machine.
- **Receipts:** print as an animated thermal-paper strip sliding out of the receipt slot, with a torn/perforated edge, for every transaction.
- **Eject card:** animates the card sliding back out of the machine into your wallet, ending the session.
- A demo account (Juan Dela Cruz, card ending `1122`, PIN `1234`, ₱25,000 balance) is pre-loaded so you can test everything immediately.

Everything persists in the browser's `localStorage`, so balances and your wallet survive a page refresh.

## 3. Where "anonymous functions" are used

The brief for Task 1 asks for an inventory system built with anonymous functions — `inventory-management/index.html` is built almost entirely out of them: an IIFE as the whole app module, a closure-based ID generator, and `.map() / .filter() / .reduce() / .forEach()` with arrow callbacks for every render and event handler. `js/script.js` for the ATM follows the same style throughout (see the comments at the top of each file).

## 4. Connecting the Google Apps Script (Task 2)

The ATM is already wired to send a log of every transaction to a Google Sheet — you just need to deploy the script and paste in one URL.

1. Open your existing spreadsheet (the one in your screenshot — "Atm", with the "BPI" tab). You don't need to rename anything; the script already targets a tab called **"BPI"**.
2. Go to **Extensions → Apps Script**.
3. Delete the default code and paste in the contents of `google-apps-script/Code.gs`.
4. (Optional) In the function dropdown at the top, select **setupSheet** and click **Run** once — this immediately writes the header row (`Received At`, `Transaction Time`, `Card Number`, `Type`, `Amount`, `Balance After`, `Notes`) into your "BPI" tab so you can see the structure right away. If you skip this, the headers appear automatically the moment the first real transaction comes in.
5. Click **Deploy → New deployment**.
   - Select type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Click **Deploy**, authorize the script when prompted, and copy the **Web app URL** it gives you (ends in `/exec`).
7. Open `js/script.js` and paste that URL into the constant near the top:
   ```js
   const GAS_ENDPOINT = "PASTE_YOUR_DEPLOYMENT_URL_HERE";
   ```
8. Reload the ATM page. The right-hand "Session Log" panel will switch from "Apps Script not connected yet" to "Connected to Google Sheets" (green dot), and every transaction will append a new row to your sheet automatically.

> I'll plug in the actual deployment link once you send it — for now `GAS_ENDPOINT` is left blank so the ATM still works fully offline (transactions are still logged in the on-screen Session Log and in `localStorage`).

## 5. Publishing to GitHub Pages (Task 3)

```bash
# from inside the bpi-atm-project folder
git init
git add .
git commit -m "BPI Express Teller ATM project"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/bpi-atm-project.git
git push -u origin main
```

Then on GitHub:
1. Go to your repo → **Settings → Pages**.
2. Under "Build and deployment", set **Source: Deploy from a branch**, branch: `main`, folder: `/ (root)`.
3. Save. After a minute, your live link will appear at the top of that page (usually `https://YOUR_USERNAME.github.io/bpi-atm-project/`).

That live link plus your repo URL are what you submit for Tasks 3 and 4.

> I don't have access to your GitHub account, so I can't push this for you — but everything above is ready to go as-is; these are just the commands to run in your terminal (or you can drag-and-drop the whole `bpi-atm-project` folder into GitHub's web uploader instead of using git commands).

## 6. Screenshots (Task 5)

Placeholders are sitting in `/screenshots` so the repo structure is already correct:
- `atm-page-placeholder.png` → replace with a screenshot of the live ATM (try capturing the withdraw/dispense animation or the printed receipt).
- `apps-script-placeholder.png` → replace with a screenshot of the Apps Script editor after you've deployed it.
- `sheet-placeholder.png` → replace with a screenshot of the Google Sheet showing logged rows.

Just drop your real screenshots into that folder with the same filenames (or update the names in this README) once you have them.

---

Built for: BS Information Technology (Web Development) — De La Salle University–Dasmariñas.
