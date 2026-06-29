/* ===========================================================
   BPI EXPRESS TELLER — ATM LOGIC
   Built as a single IIFE module. Nearly every behaviour below
   — event handlers, array transforms, timers, fetch callbacks —
   is implemented with an ANONYMOUS function (arrow function
   expressions / function expressions with no name of their own).
   =========================================================== */
(function () {
  "use strict";

  /* -----------------------------------------------------------
     0. CONFIG — paste your Google Apps Script Web App URL here.
        Leave blank to run fully offline (still works perfectly).
  ----------------------------------------------------------- */
  const GAS_ENDPOINT = "https://script.google.com/macros/s/AKfycbxXwPf9OjRtFO-6BSLx4EMbabcsCLlgQ9tvs2AhLMibrTLcBZXYbCSkUAuvZIAhPfJ8/exec";

  /* -----------------------------------------------------------
     1. STORAGE (anonymous getter/setter functions inside an
        object literal — a tiny closures-based "repository")
  ----------------------------------------------------------- */
  const Store = (function () {
    const ACCOUNTS_KEY = "bpi_atm_accounts";
    const WALLET_KEY = "bpi_atm_wallet";

    const seedIfEmpty = function () {
      if (!localStorage.getItem(ACCOUNTS_KEY)) {
        const demo = [{
          cardNumber: "4604120089331122",
          name: "Juan Dela Cruz",
          pin: "1234",
          balance: 25000,
          transactions: []
        }];
        localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(demo));
      }
      if (!localStorage.getItem(WALLET_KEY)) {
        const wallet = { cash: 1200, cards: ["4604120089331122"] };
        localStorage.setItem(WALLET_KEY, JSON.stringify(wallet));
      }
    };
    seedIfEmpty();

    return {
      getAccounts: () => JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]"),
      saveAccounts: (accounts) => localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts)),
      getWallet: () => JSON.parse(localStorage.getItem(WALLET_KEY) || '{"cash":0,"cards":[]}'),
      saveWallet: (wallet) => localStorage.setItem(WALLET_KEY, JSON.stringify(wallet))
    };
  })();

  /* -----------------------------------------------------------
     1b. SOUND — tiny Web Audio beeps for tactile feedback.
         No audio files needed; everything is a synthesized tone.
         Wrapped so it fails silently if audio isn't permitted yet.
  ----------------------------------------------------------- */
  const Sound = (function () {
    let ctx;
    const ensureCtx = () => {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    };
    const tone = (freq, duration, type, peak) => {
      try {
        const c = ensureCtx();
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = type || "square";
        osc.frequency.value = freq;
        gain.gain.value = 0;
        osc.connect(gain);
        gain.connect(c.destination);
        const now = c.currentTime;
        gain.gain.linearRampToValueAtTime(peak || 0.045, now + 0.01);
        gain.gain.linearRampToValueAtTime(0, now + duration);
        osc.start(now);
        osc.stop(now + duration + 0.02);
      } catch (err) { /* audio unavailable — ignore */ }
    };
    return {
      key: () => tone(740, 0.05, "square", 0.04),
      success: () => { tone(880, 0.09, "sine", 0.05); setTimeout(() => tone(1320, 0.12, "sine", 0.05), 100); },
      error: () => tone(220, 0.2, "sawtooth", 0.05),
      bill: (i) => tone(520 + i * 18, 0.07, "square", 0.045),
      eject: () => tone(600, 0.08, "triangle", 0.04)
    };
  })();

  /* Status LED next to the camera — idle (amber breathing),
     active (green breathing), error (red blink). */
  const setLed = (state) => {
    const led = document.querySelector("#kioskLed");
    if (led) led.className = "kiosk__led kiosk__led--" + state;
  };

  /* -----------------------------------------------------------
     2. SESSION STATE
  ----------------------------------------------------------- */
  let session = {
    cardNumber: null,
    pinBuffer: "",
    pendingAmount: 0,
    lastTxn: null
  };

  /* -----------------------------------------------------------
     3. SMALL HELPERS (all anonymous arrow functions)
  ----------------------------------------------------------- */
  const peso = (n) => "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2 });
  const maskCard = (num) => num.slice(0, 4) + " •••• •••• " + num.slice(-4);
  const randomCardNumber = () => "46041" + Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("");
  const findAccount = (cardNumber) => Store.getAccounts().find((a) => a.cardNumber === cardNumber);
  const updateAccount = (cardNumber, mutateFn) => {
    const accounts = Store.getAccounts();
    const idx = accounts.findIndex((a) => a.cardNumber === cardNumber);
    if (idx === -1) return null;
    mutateFn(accounts[idx]);
    Store.saveAccounts(accounts);
    return accounts[idx];
  };

  /* Breaks a cash total into a realistic PH-peso bill stack.
     Uses reduce() with an anonymous function. */
  const breakIntoBills = (total) => {
    const denoms = [1000, 500, 200, 100, 50, 20];
    let remaining = Math.round(total);
    return denoms.reduce((bills, d) => {
      const count = Math.floor(remaining / d);
      remaining -= count * d;
      for (let i = 0; i < count; i++) bills.push(d);
      return bills;
    }, []);
  };

  /* -----------------------------------------------------------
     4. DOM SHORTCUTS
  ----------------------------------------------------------- */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const showScreen = (name) => {
    $$(".scr").forEach((s) => s.classList.toggle("active", s.dataset.screen === name));
  };

  /* -----------------------------------------------------------
     5. SESSION LOG + GOOGLE SHEETS SYNC
  ----------------------------------------------------------- */
  const logToPanel = (title, detail) => {
    const log = $("#sessionLog");
    const empty = log.querySelector(".log-empty");
    if (empty) empty.remove();
    const row = document.createElement("div");
    row.className = "log-entry";
    row.innerHTML = `<span class="log-entry__time">${new Date().toLocaleTimeString()}</span>
      <span class="log-entry__title">${title}</span> —
      <span class="log-entry__detail">${detail}</span>`;
    log.prepend(row);
  };

  const updateSyncIndicator = () => {
    const el = $("#syncIndicator");
    if (GAS_ENDPOINT) {
      el.innerHTML = '<span class="dot dot--on"></span> Connected to Google Sheets';
    } else {
      el.innerHTML = '<span class="dot dot--off"></span> Apps Script not connected yet';
    }
  };

  /* Records a transaction: pushes into the account's own history
     AND (if configured) POSTs to the Apps Script Web App, which
     appends a row into the Google Sheet. */
  const recordTransaction = (cardNumber, type, amount, balanceAfter, extra) => {
    const txn = {
      timestamp: new Date().toISOString(),
      cardNumber,
      type,
      amount,
      balanceAfter,
      extra: extra || ""
    };
    updateAccount(cardNumber, (acc) => acc.transactions.unshift(txn));
    session.lastTxn = txn;
    logToPanel(type, `${maskCard(cardNumber)} · ${peso(amount)}`);

    if (GAS_ENDPOINT) {
      fetch(GAS_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(txn)
      })
        .then(() => logToPanel("Synced", "Row added to Google Sheet"))
        .catch(() => logToPanel("Sync failed", "Check your Apps Script deployment URL"));
    }
    return txn;
  };

  /* -----------------------------------------------------------
     6. WALLET RENDERING
  ----------------------------------------------------------- */
  const renderWallet = () => {
    const wallet = Store.getWallet();

    const cardSlot = $("#walletCardSlot");
    const placeholder = $("#walletCardPlaceholder");
    cardSlot.querySelectorAll(".atm-card").forEach((c) => c.remove());

    if (wallet.cards.length === 0) {
      placeholder.style.display = "block";
      placeholder.textContent = "No card in wallet";
    } else {
      placeholder.style.display = "none";
      const cardNum = wallet.cards[0];
      const acc = findAccount(cardNum);
      const cardEl = document.createElement("div");
      cardEl.className = "atm-card";
      cardEl.innerHTML = `
        <div class="atm-card__brand">BPI</div>
        <div class="atm-card__chip"></div>
        <div class="atm-card__hologram"></div>
        <div class="atm-card__wave"></div>
        <div class="atm-card__number">${maskCard(cardNum)}</div>
        <div class="atm-card__name">${acc ? acc.name : ""}${wallet.cards.length > 1 ? " · +" + (wallet.cards.length - 1) + " more" : ""}</div>`;
      cardSlot.appendChild(cardEl);
    }

    $("#walletCashAmount").textContent = peso(wallet.cash);
    const billsBox = $("#walletBills");
    billsBox.innerHTML = "";
    breakIntoBills(wallet.cash).forEach((d) => {
      const chip = document.createElement("span");
      chip.className = "bill-chip";
      chip.dataset.denom = d;
      chip.textContent = "₱" + d;
      billsBox.appendChild(chip);
    });
  };

  /* -----------------------------------------------------------
     7. RECEIPT
  ----------------------------------------------------------- */
  const buildReceiptLines = (txn, accName) => {
    const lines = [];
    lines.push({ t: "brand", text: "BPI EXPRESS TELLER" });
    lines.push({ t: "rule" });
    lines.push({ t: "line", text: `${new Date(txn.timestamp).toLocaleString()}` });
    lines.push({ t: "line", text: `Card: ${maskCard(txn.cardNumber)}` });
    if (accName) lines.push({ t: "line", text: `Name: ${accName}` });
    lines.push({ t: "line", text: `Txn: ${txn.type}` });
    if (txn.amount) lines.push({ t: "line", text: `Amount: ${peso(txn.amount)}` });
    if (txn.extra) lines.push({ t: "line", text: `${txn.extra}` });
    lines.push({ t: "line", text: `Available Bal: ${peso(txn.balanceAfter)}` });
    lines.push({ t: "rule" });
    lines.push({ t: "line", text: "Thank you for banking with BPI." });
    return lines;
  };

  const printReceipt = (txn) => {
    const acc = findAccount(txn.cardNumber);
    const lines = buildReceiptLines(txn, acc ? acc.name : "");
    const paper = $("#receiptPaper");
    paper.innerHTML = lines
      .map((l) => {
        if (l.t === "rule") return `<div class="receipt__rule"></div>`;
        if (l.t === "brand") return `<div class="receipt__line receipt__brand">${l.text}</div>`;
        return `<div class="receipt__line">${l.text}</div>`;
      })
      .join("");
    paper.classList.remove("printing");
    // force reflow so the animation restarts on repeated prints
    void paper.offsetWidth;
    paper.classList.add("printing");
    logToPanel("Receipt printed", txn.type);
    setTimeout(() => paper.classList.remove("printing"), 6000);
  };

  /* -----------------------------------------------------------
     8. CARD INSERT / PIN FLOW
  ----------------------------------------------------------- */
  const animateCardInsert = (cardNumber, onDone) => {
    showScreen("cardinserting");
    setLed("active");
    Sound.eject();
    const cardEl = $("#kioskCard");
    cardEl.className = "kiosk__card inserting";
    setTimeout(() => {
      cardEl.className = "kiosk__card";
      session.cardNumber = cardNumber;
      onDone();
    }, 1100);
  };

  const startPinEntry = () => {
    session.pinBuffer = "";
    renderPinDots();
    $("#pinError").textContent = "";
    const acc = findAccount(session.cardNumber);
    $("#pinCardName").textContent = maskCard(session.cardNumber);
    showScreen("pin");
  };

  const renderPinDots = () => {
    const dots = $$("#pinDots span");
    dots.forEach((dot, i) => dot.classList.toggle("filled", i < session.pinBuffer.length));
  };

  const handlePinSubmit = () => {
    const acc = findAccount(session.cardNumber);
    if (acc && acc.pin === session.pinBuffer) {
      Sound.success();
      setLed("active");
      $("#menuGreeting").textContent = `Hello, ${acc.name.split(" ")[0]}!`;
      $("#menuCardNum").textContent = maskCard(acc.cardNumber);
      logToPanel("PIN accepted", maskCard(acc.cardNumber));
      session.pinBuffer = "";
      showScreen("menu");
    } else {
      Sound.error();
      setLed("error");
      setTimeout(() => setLed("active"), 600);
      $("#pinError").textContent = "Incorrect PIN. Please try again.";
      session.pinBuffer = "";
      renderPinDots();
    }
  };

  const beginCardSession = (cardNumber) => {
    animateCardInsert(cardNumber, startPinEntry);
  };

  /* -----------------------------------------------------------
     9. EVENT WIRING — virtually every listener below uses an
        anonymous arrow function as its callback.
  ----------------------------------------------------------- */

  // Insert Card button
  $("#btnInsertCard").addEventListener("click", () => {
    const wallet = Store.getWallet();
    if (wallet.cards.length === 0) {
      $("#screen [data-screen='idle'] .scr__welcome-sub").textContent =
        "No card in your wallet yet — open an account first.";
      return;
    }
    if (wallet.cards.length === 1) {
      beginCardSession(wallet.cards[0]);
      return;
    }
    const list = $("#cardChoiceList");
    list.innerHTML = "";
    wallet.cards.forEach((cardNum) => {
      const acc = findAccount(cardNum);
      const btn = document.createElement("button");
      btn.className = "choice-card-btn";
      btn.innerHTML = `<span>${maskCard(cardNum)}</span><span>${acc ? acc.name : ""}</span>`;
      btn.addEventListener("click", () => beginCardSession(cardNum));
      list.appendChild(btn);
    });
    showScreen("choosecard");
  });

  $("#btnNewAccountIdle").addEventListener("click", () => showScreen("newaccount"));
  $("#btnStartNewAccount").addEventListener("click", () => showScreen("newaccount"));

  // generic "back to menu" / "go idle" / "cancel"
  document.body.addEventListener("click", (e) => {
    const action = e.target.dataset.action;
    if (!action) return;
    if (action === "back-to-menu") showScreen("menu");
    if (action === "go-idle") { session = { cardNumber: null, pinBuffer: "", pendingAmount: 0, lastTxn: null }; showScreen("idle"); }
    if (action === "cancel") showScreen("idle");
    if (action === "print-receipt") {
      const acc = findAccount(session.cardNumber);
      printReceipt({
        timestamp: new Date().toISOString(),
        cardNumber: session.cardNumber,
        type: e.target.dataset.type || "Inquiry",
        amount: 0,
        balanceAfter: acc.balance
      });
    }
    if (action === "print-receipt-last" && session.lastTxn) printReceipt(session.lastTxn);
  });

  // Physical keypad — feeds PIN buffer
  $("#keypad").addEventListener("click", (e) => {
    const key = e.target.dataset.key;
    if (!key) return;
    Sound.key();
    if (document.querySelector("[data-screen='pin'].active")) {
      if (key === "clear") { session.pinBuffer = ""; renderPinDots(); return; }
      if (key === "enter") { if (session.pinBuffer.length === 4) handlePinSubmit(); return; }
      if (session.pinBuffer.length < 4) {
        session.pinBuffer += key;
        renderPinDots();
        if (session.pinBuffer.length === 4) setTimeout(() => handlePinSubmit(), 250);
      }
    }
  });

  // Main menu tiles
  $$(".menu-tile").forEach((tile) => {
    tile.addEventListener("click", () => {
      const go = tile.dataset.go;
      if (go === "balance") {
        const acc = findAccount(session.cardNumber);
        $("#balanceAmount").textContent = peso(acc.balance);
        showScreen("balance");
      } else if (go === "withdraw") {
        $("#withdrawCustomBox").hidden = true;
        $("#withdrawError").textContent = "";
        showScreen("withdraw");
      } else if (go === "deposit") {
        $("#depositInput").value = "";
        $("#depositError").textContent = "";
        showScreen("deposit");
      } else if (go === "transfer") {
        $("#transferAccount").value = "";
        $("#transferAmount").value = "";
        $("#transferError").textContent = "";
        showScreen("transfer");
      } else if (go === "statement") {
        renderStatement();
        showScreen("statement");
      } else if (go === "changepin") {
        $("#newPin1").value = "";
        $("#newPin2").value = "";
        $("#changePinError").textContent = "";
        showScreen("changepin");
      }
    });
  });

  // Eject card
  $("#btnEject").addEventListener("click", () => {
    const cardEl = $("#kioskCard");
    cardEl.className = "kiosk__card ejecting";
    Sound.eject();
    setLed("idle");
    logToPanel("Card ejected", maskCard(session.cardNumber));
    setTimeout(() => {
      cardEl.className = "kiosk__card";
      session = { cardNumber: null, pinBuffer: "", pendingAmount: 0, lastTxn: null };
      showScreen("idle");
    }, 1100);
  });

  /* ---------- WITHDRAW ---------- */
  $$(".qa").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.amt === "other") { $("#withdrawCustomBox").hidden = false; return; }
      doWithdraw(Number(btn.dataset.amt));
    });
  });
  $("#withdrawCustomGo").addEventListener("click", () => {
    const amt = Number($("#withdrawCustomInput").value);
    doWithdraw(amt);
  });

  const doWithdraw = (amount) => {
    const acc = findAccount(session.cardNumber);
    const err = $("#withdrawError");
    if (!amount || amount % 100 !== 0) { err.textContent = "Amount must be in multiples of ₱100."; return; }
    if (amount > 20000) { err.textContent = "Maximum ₱20,000 per withdrawal."; return; }
    if (amount > acc.balance) { err.textContent = "Insufficient balance."; return; }

    err.textContent = "";
    showScreen("dispensing");
    const tray = $("#trayBills");
    tray.innerHTML = "";
    const counterEl = $("#billCounter");
    const bills = breakIntoBills(amount);
    let running = 0;
    let i = 0;
    const dispenseNext = () => {
      if (i >= bills.length) {
        const updated = updateAccount(session.cardNumber, (a) => { a.balance -= amount; });
        const wallet = Store.getWallet();
        wallet.cash += amount;
        Store.saveWallet(wallet);
        renderWallet();
        recordTransaction(session.cardNumber, "Cash Withdrawal", amount, updated.balance);
        $("#txnDoneHeading").textContent = "Cash Dispensed";
        $("#txnDoneSub").textContent = `${peso(amount)} withdrawn. New balance: ${peso(updated.balance)}`;
        setTimeout(() => showScreen("txndone"), 600);
        return;
      }
      const bill = document.createElement("div");
      bill.className = "tray-bill";
      tray.appendChild(bill);
      Sound.bill(i);
      running += bills[i];
      counterEl.textContent = peso(running);
      i++;
      setTimeout(dispenseNext, 220);
    };
    dispenseNext();
  };

  /* ---------- DEPOSIT ---------- */
  $("#depositGo").addEventListener("click", () => {
    const amount = Number($("#depositInput").value);
    const err = $("#depositError");
    const wallet = Store.getWallet();
    if (!amount || amount % 100 !== 0) { err.textContent = "Amount must be in multiples of ₱100."; return; }
    if (amount > wallet.cash) { err.textContent = "You don't have that much cash in your wallet."; return; }

    err.textContent = "";
    showScreen("counting");
    const counterEl = $("#depositCounter");
    const bills = breakIntoBills(amount);
    let running = 0;
    let i = 0;
    const countNext = () => {
      if (i >= bills.length) {
        const updated = updateAccount(session.cardNumber, (a) => { a.balance += amount; });
        wallet.cash -= amount;
        Store.saveWallet(wallet);
        renderWallet();
        recordTransaction(session.cardNumber, "Cash Deposit", amount, updated.balance);
        $("#txnDoneHeading").textContent = "Deposit Successful";
        $("#txnDoneSub").textContent = `${peso(amount)} deposited. New balance: ${peso(updated.balance)}`;
        setTimeout(() => showScreen("txndone"), 500);
        return;
      }
      Sound.bill(i);
      running += bills[i];
      counterEl.textContent = peso(running);
      i++;
      setTimeout(countNext, 220);
    };
    countNext();
  });

  /* ---------- TRANSFER ---------- */
  $("#transferGo").addEventListener("click", () => {
    const target = $("#transferAccount").value.trim();
    const amount = Number($("#transferAmount").value);
    const err = $("#transferError");
    const acc = findAccount(session.cardNumber);

    if (!target) { err.textContent = "Enter a receiving account number."; return; }
    if (target === session.cardNumber) { err.textContent = "You can't transfer to your own card."; return; }
    if (!amount || amount % 100 !== 0) { err.textContent = "Amount must be in multiples of ₱100."; return; }
    if (amount > acc.balance) { err.textContent = "Insufficient balance."; return; }

    err.textContent = "";
    const updatedSender = updateAccount(session.cardNumber, (a) => { a.balance -= amount; });
    const receiver = findAccount(target);
    if (receiver) updateAccount(target, (a) => { a.balance += amount; });

    recordTransaction(session.cardNumber, "Fund Transfer (Sent)", amount, updatedSender.balance, `To: ${maskCard(target)}`);
    $("#txnDoneHeading").textContent = "Transfer Sent";
    $("#txnDoneSub").textContent = `${peso(amount)} sent to ${maskCard(target)}.${receiver ? "" : " (external — recorded for your records)"}`;
    showScreen("txndone");
  });

  /* ---------- MINI STATEMENT ---------- */
  const renderStatement = () => {
    const acc = findAccount(session.cardNumber);
    const list = $("#statementList");
    list.innerHTML = "";
    const items = acc.transactions.slice(0, 8);
    if (items.length === 0) {
      list.innerHTML = `<p style="color:#999;text-align:center;">No transactions yet.</p>`;
      return;
    }
    items.forEach((t) => {
      const row = document.createElement("div");
      row.className = "statement-row";
      const isOut = /Withdrawal|Sent/.test(t.type);
      row.innerHTML = `<span>${new Date(t.timestamp).toLocaleDateString()} · ${t.type}</span>
        <span class="${isOut ? "statement-row__amt--out" : "statement-row__amt--in"}">${isOut ? "-" : "+"}${peso(t.amount)}</span>`;
      list.appendChild(row);
    });
  };

  /* ---------- CHANGE PIN ---------- */
  $("#changePinGo").addEventListener("click", () => {
    const p1 = $("#newPin1").value;
    const p2 = $("#newPin2").value;
    const err = $("#changePinError");
    if (!/^\d{4}$/.test(p1)) { err.textContent = "PIN must be exactly 4 digits."; return; }
    if (p1 !== p2) { err.textContent = "PINs do not match."; return; }
    updateAccount(session.cardNumber, (a) => { a.pin = p1; });
    err.textContent = "";
    logToPanel("PIN changed", maskCard(session.cardNumber));
    showScreen("menu");
  });

  /* ---------- NEW ACCOUNT ---------- */
  $("#createAccountGo").addEventListener("click", () => {
    const name = $("#newName").value.trim();
    const deposit = Number($("#newDeposit").value);
    const pin1 = $("#newPinCreate").value;
    const pin2 = $("#newPinConfirm").value;
    const err = $("#newAccountError");

    if (!name) { err.textContent = "Enter your full name."; return; }
    if (!deposit || deposit < 500) { err.textContent = "Minimum initial deposit is ₱500."; return; }
    if (!/^\d{4}$/.test(pin1)) { err.textContent = "PIN must be exactly 4 digits."; return; }
    if (pin1 !== pin2) { err.textContent = "PINs do not match."; return; }

    const cardNumber = randomCardNumber();
    const accounts = Store.getAccounts();
    accounts.push({ cardNumber, name, pin: pin1, balance: deposit, transactions: [] });
    Store.saveAccounts(accounts);

    const wallet = Store.getWallet();
    wallet.cards.push(cardNumber);
    Store.saveWallet(wallet);
    renderWallet();

    recordTransaction(cardNumber, "Account Opened", deposit, deposit, `Welcome, ${name}`);
    $("#createdCardNumber").textContent = maskCard(cardNumber);
    err.textContent = "";
    showScreen("accountcreated");
  });

  /* -----------------------------------------------------------
     10. CLOCK
  ----------------------------------------------------------- */
  setInterval(() => {
    $("#clock").textContent = new Date().toLocaleString("en-PH", {
      weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit"
    });
  }, 1000);

  /* -----------------------------------------------------------
     11. BOOT
  ----------------------------------------------------------- */
  renderWallet();
  updateSyncIndicator();
  setLed("idle");
  showScreen("idle");

})();
