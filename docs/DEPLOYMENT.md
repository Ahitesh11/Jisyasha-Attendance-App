# JIGYASHA – Field Staff Attendance Management System
## Production Deployment & Configuration Guide

### Connected Resources
- **Google Sheet ID**: `1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k`
- **Google Drive Folder ID**: `1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB`
- **Time Zone**: `Asia/Kolkata` (IST)

---

### Step 1: Set Up Google Sheets & Google Apps Script Backend
1. Open your Google Sheet:  
   `https://docs.google.com/spreadsheets/d/1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k`
2. Click **Extensions → Apps Script**.
3. Replace the default `Code.gs` contents with the entire code from `/gas/Code.gs`.
4. In the Apps Script editor, open **Project Settings → Script Properties** and add:
   - `SPREADSHEET_ID`: `1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k`
   - `DRIVE_FOLDER_ID`: `1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB`
   - `APPS_SCRIPT_SECRET`: Generate a strong 32+ character random string.
   - `SESSION_HMAC_KEY`: Generate another strong 32+ character random string.
5. Select the `setupDatabase` function in the toolbar and click **Run**.
   - Approve Google Sheets and Google Drive permissions when prompted.
   - This automatically creates and formats the **`Login`** sheet (`User_ID | Full_Name | Password_Hash | Role | Mobile | Department | Designation | Status | Created_Date`), plus `Staff_Master` and `Attendance_Log`, and sets your Drive folder to private/restricted access.
   - All Staff (`Role = Staff`) and Admin (`Role = Admin`) logins authenticate directly against the **`Login`** sheet. If you manually add a user row in the **`Login`** sheet, the backend automatically upgrades the PIN/password to a salted SHA-256 hash on first sign-in (or you can run `hashLoginSheetPasswords()` in Apps Script).
   - To set a replacement password in the sheet, enter it in column C of that user's existing row. Format the cell as **Plain text** before entering it so Sheets preserves leading zeros. Run `hashLoginSheetPasswords()` to hash it immediately. Use the password you entered to sign in. Column C displays its hash, which stays fixed across sign-ins.

### Step 2: Deploy Google Apps Script as a Web App
1. In Apps Script, click **Deploy → New deployment**.
2. Choose **Web app**:
   - **Description**: `JIGYASHA Attendance API v1`
   - **Execute as**: `Me`
   - **Who has access**: `Anyone` *(Requests are strictly verified by `APPS_SCRIPT_SECRET` from your server and signed HMAC session tokens.)*
3. Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

### Step 3: Configure Server Secrets / Environment Variables
Set the following environment variables in AI Studio **Settings → Secrets** or your hosting provider:
- `GOOGLE_APPS_SCRIPT_URL`: Your deployed Web App URL from Step 2.
- `APPS_SCRIPT_SECRET`: Must exactly match the `APPS_SCRIPT_SECRET` Script Property in Apps Script.
- `VITE_GOOGLE_MAPS_API_KEY`: Your Google Maps JavaScript API key (restricted to HTTP referrers and Maps JavaScript API).
- `GOOGLE_SHEET_ID`: `1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k`
- `GOOGLE_DRIVE_FOLDER_ID`: `1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB`

### Step 4: Initialize Admin & Add Your 20 Field Staff
1. Open the deployed web app and switch to **Admin Login**.
2. On first launch, claim your initial Admin username and password (stored as a salted SHA-256 hash in `Login`).
3. Open **Staff Management** in the Admin Dashboard to create accounts with unique Employee IDs and PINs for your field team.

### Security Notes
- The Google Apps Script URL and `APPS_SCRIPT_SECRET` stay strictly on the Express server (`server.ts`) and are never exposed in browser code.
- Attendance photographs are saved privately in your Google Drive folder (`1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB`) and streamed through authenticated `/api/photos/:id` endpoints so staff can only view their own photos while admins can audit all photos.
- All timestamps, working hours, late flags, and duplicate-prevention locks are enforced server-side in `Asia/Kolkata` timezone.
