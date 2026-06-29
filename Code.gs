/**
 * BPI EXPRESS TELLER — Transaction Logger
 * ----------------------------------------------------
 * Deploy this as a Web App (Deploy > New deployment > Web app).
 * - Execute as: Me
 * - Who has access: Anyone
 * Then copy the deployment URL into GAS_ENDPOINT inside js/script.js.
 *
 * The ATM page sends a POST request for every transaction:
 * account creation, withdrawal, deposit, transfer, and PIN changes.
 * This script appends each one as a new row in a "Transactions" sheet.
 */

const SHEET_NAME = "BPI"; // matches the tab name in your existing "Atm" spreadsheet

/**
 * Handles incoming POST requests from the ATM web page.
 * Anonymous arrow-style helpers are used throughout for consistency
 * with the front-end's coding style.
 */
function doPost(e) {
  const sheet = getOrCreateSheet_();

  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonResponse_({ status: "error", message: "Invalid JSON payload" });
  }

  sheet.appendRow([
    new Date(),                 // Server-side received time
    data.timestamp || "",       // Client-side transaction time
    data.cardNumber || "",
    data.type || "",
    data.amount || 0,
    data.balanceAfter || 0,
    data.extra || ""
  ]);

  return jsonResponse_({ status: "success", row: sheet.getLastRow() });
}

/**
 * Simple GET handler so you can sanity-check the deployment URL
 * directly in a browser tab.
 */
function doGet(e) {
  return jsonResponse_({ status: "ok", message: "BPI ATM logger is running." });
}

/**
 * Finds the "Transactions" sheet in the active spreadsheet,
 * creating it (with a header row) if it doesn't exist yet.
 */
function getOrCreateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  // Works whether the tab is brand new OR already exists but is empty
  // (e.g. you already created a "BPI" tab with nothing in it yet).
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      "Received At", "Transaction Time", "Card Number", "Type",
      "Amount", "Balance After", "Notes"
    ]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Optional: run this once manually from the Apps Script editor
 * (select "setupSheet" in the function dropdown, then click ▶ Run)
 * if you want the header row to appear immediately, instead of
 * waiting for the first real transaction from the ATM.
 */
function setupSheet() {
  getOrCreateSheet_();
}

/** Wraps a JS object as a JSON ContentService response. */
function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
