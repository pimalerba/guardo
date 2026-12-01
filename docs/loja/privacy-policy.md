# Privacy Policy — Guardô

> **Last Updated:** December 1, 2026  
> **Developer / Publisher:** Pietro Malerba  
> **Privacy Contact:** contato.guardo@proton.me  

---

This Privacy Policy clearly outlines how the **Guardô** mobile application handles your information.

Our commitment is straightforward: **Guardô is built upon Privacy by Design. We do not collect, do not store on remote servers, and do not share your personal or financial data with third parties.**

---

## 1. 100% Local Device Storage

1. **No Account Required:** Guardô does not require registration, login, email address, passwords, or personal identity verification.
2. **On-Device Database:** All financial records—including transactions, amounts, custom categories, monthly budgets, savings goals, recurring rules, credit cards, installments, and card bill payments—are stored **exclusively in your device's local memory** using an on-device SQLite database.
3. **No Cloud Servers:** The application does not communicate with external servers, cloud synchronizers, or remote APIs. Guardô operates identically whether your device is connected to the internet or completely offline.

---

## 2. Zero Telemetry, Analytics, or Advertising

- **No Analytics / Telemetry:** We do not embed behavioral tracking SDKs (such as Firebase Analytics, Google Analytics, Mixpanel, or Facebook SDK).
- **No Advertising:** Guardô displays no third-party advertisements and accesses no advertising identifiers (such as IDFA on iOS or GAID on Android).
- **No Cookies:** As a native offline mobile application, Guardô does not use browser cookies.

---

## 3. Backups & Data Export (CSV & PDF)

Guardô gives you full data sovereignty:

1. **JSON Database Backups:** You may generate a full copy of your database in structured JSON format.
2. **CSV Spreadsheets & PDF Reports:** You can export transaction logs to CSV spreadsheets (optimized for Microsoft Excel and Google Sheets) or generate printable executive PDF summaries.
3. **User Responsibility for Exported Files:**
   - **SECURITY NOTICE:** Files generated via export or backup **are NOT encrypted by the application** and contain the financial figures you entered.
   - Sharing, sending, or saving these files is conducted solely at your discretion using standard operating system share sheets (AirDrop, email, iCloud Drive, Google Drive, etc.).
   - We recommend storing your backups in secure, password-protected storage.

---

## 4. Operating System Permissions

Guardô does not connect to the internet to send or receive your data. Some default Android permissions (such as internet access and vibration) are declared by technical components of the app, but Guardô does not use them to transmit any information.

Apart from that, the only access Guardô asks you for is minimal and isolated, and is necessary for user-initiated actions:
- **Files / Document Picker:** Triggered strictly when you choose to import a `.json` backup file or save an exported spreadsheet/PDF report.
- **Face ID (iOS) and biometrics (Android):** Used only if you turn on the optional "App lock" feature. On iOS, the app declares its use of Face ID. On Android, the authentication library adds the `USE_BIOMETRIC` and `USE_FINGERPRINT` permissions.

### App lock (optional)

Guardô offers an optional app lock, turned off by default, that uses Face ID, biometrics or the device passcode. The check is performed entirely by the operating system: Guardô only receives an "authenticated" or "not authenticated" answer. **Guardô never receives or stores biometric data** (such as a face image or fingerprint) or your device passcode. Your choice to turn the lock on and the waiting time are saved only on the device and are not included in backup files.

---

## 5. What Would Change if Cloud Sync Is Ever Introduced?

Currently, Guardô is **100% local and offline**.

If an optional cloud sync or remote backup feature is ever created in the future:
1. Such functionality will remain **strictly optional**—offline mode will always remain fully functional.
2. No data will ever be transmitted to any server without your **explicit, informed opt-in consent**.
3. This Privacy Policy will be revised to specify end-to-end encryption standards, data handling procedures, and infrastructure providers.

---

## 6. Policy Updates

We may update this policy periodically to reflect future software enhancements or regulatory standards. Any modifications will be indicated by the updated date at the top of this document.

---

## 7. Contact Us

If you have questions, feedback, or concerns regarding your privacy while using Guardô, please contact:

- **Email:** contato.guardo@proton.me
- **Website:** https://guardo.page/
