/**
 * ============================================================================
 * JIGYASHA – Field Staff Attendance Management System
 * Google Apps Script Backend API (Code.gs)
 * ============================================================================
 * Database: Google Sheets (ID: 1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k)
 * Storage:  Google Drive Folder (ID: 1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB)
 * TimeZone: Asia/Kolkata (IST)
 *
 * SETUP INSTRUCTIONS:
 * 1. Open Google Sheet: https://docs.google.com/spreadsheets/d/1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k
 * 2. Go to Extensions -> Apps Script and paste this entire file into Code.gs.
 * 3. In Project Settings -> Script Properties, set:
 *    - APPS_SCRIPT_SECRET : <strong random 32+ char secret matching your Express server>
 *    - SESSION_HMAC_KEY   : <strong random 32+ char key for signing auth tokens>
 *    - SPREADSHEET_ID     : 1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k
 *    - DRIVE_FOLDER_ID    : 1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB
 * 4. Run setupDatabase() once from the Apps Script editor and authorize permissions.
 * 5. Run createInitialAdmin('ADM001', 'JIGYASHA Admin', 'admin', 'YourStrongPassword')
 *    or bootstrap via the app's first-run setup screen.
 * 6. Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone (requests are authenticated via APPS_SCRIPT_SECRET + HMAC Bearer token)
 * 7. Copy the Web App URL into GOOGLE_APPS_SCRIPT_URL in your server environment.
 * ============================================================================
 */

var DEFAULT_SPREADSHEET_ID = '1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k';
var DEFAULT_DRIVE_FOLDER_ID = '1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB';
var TIME_ZONE = 'Asia/Kolkata';
var MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB limit
var TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

var SHEETS = {
  LOGIN: 'Login',
  STAFF: 'Staff_Master',
  ATTENDANCE: 'Attendance_Log'
};

var HEADERS = {
  Login: [
    'User_ID', 'Full_Name', 'Password_Hash', 'Role',
    'Mobile', 'Department', 'Designation', 'Status', 'Created_Date'
  ],
  Staff_Master: [
    'Employee_ID', 'Staff_Name', 'Mobile', 'PIN_Hash',
    'Department', 'Designation', 'Profile_Photo', 'Status', 'Created_Date'
  ],
  Attendance_Log: [
    'Record_ID', 'Employee_ID', 'Staff_Name', 'Attendance_Date',
    'IN_Time', 'IN_Photo_URL', 'IN_Latitude', 'IN_Longitude', 'IN_Accuracy', 'IN_Map_Link',
    'OUT_Time', 'OUT_Photo_URL', 'OUT_Latitude', 'OUT_Longitude', 'OUT_Accuracy', 'OUT_Map_Link',
    'Working_Hours', 'Attendance_Status', 'Created_At'
  ]
};

/**
 * 1. AUTOMATIC DATABASE & DRIVE SETUP
 * Run this once from the Apps Script Editor to create all three required sheets
 * and verify access to the restricted Google Drive folder.
 */
function setupDatabase() {
  var ss = getSpreadsheet_();
  var sheetNames = Object.keys(HEADERS);

  sheetNames.forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    var expectedHeaders = HEADERS[name];
    var currentHeaders = sheet.getLastRow() > 0
      ? sheet.getRange(1, 1, 1, expectedHeaders.length).getValues()[0]
      : [];

    if (currentHeaders.join('|') !== expectedHeaders.join('|')) {
      sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
      sheet.getRange(1, 1, 1, expectedHeaders.length)
        .setFontWeight('bold')
        .setBackground('#E0F2FE')
        .setFontColor('#0F172A');
      sheet.setFrozenRows(1);
    }
    if (name === SHEETS.LOGIN) {
      sheet.getRange('C2:C').setNumberFormat('@');
    }
  });

  // Verify Google Drive Folder exists & keep restricted (no public link sharing)
  var folder = DriveApp.getFolderById(getDriveFolderId_());
  try {
    folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  } catch (err) {
    // Folder owner permissions already restrict access
  }

  // Initialize random HMAC key if not yet set
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SESSION_HMAC_KEY')) {
    props.setProperty('SESSION_HMAC_KEY', Utilities.getUuid() + '-' + Utilities.getUuid());
  }

  return {
    success: true,
    spreadsheetName: ss.getName(),
    spreadsheetId: ss.getId(),
    driveFolderName: folder.getName(),
    driveFolderId: folder.getId(),
    sheetsInitialized: sheetNames
  };
}

/**
 * Helper to create an initial Admin directly from the Apps Script editor.
 */
function createInitialAdmin(_adminId, adminName, username, plainPassword) {
  if (!username || !plainPassword || String(plainPassword).length < 6) {
    throw new Error('Username and password (min 6 chars) are required.');
  }
  var ss = getSpreadsheet_();
  var cleanUser = String(username).trim().toLowerCase();
  var cleanName = adminName || 'JIGYASHA Admin';
  var passHash = hashSecret_(String(plainPassword));

  var loginSheet = ss.getSheetByName(SHEETS.LOGIN);
  if (!loginSheet) throw new Error('Run setupDatabase() to create the Login sheet first.');
  var loginRows = loginSheet.getDataRange().getValues();
  for (var i = 1; i < loginRows.length; i++) {
    if (String(loginRows[i][0]).trim().toLowerCase() === cleanUser) {
      throw new Error('User ID already exists in Login sheet.');
    }
  }
  loginSheet.appendRow([
    cleanUser, cleanName, passHash, 'Admin', '', 'Administration', 'Administrator', 'Active', nowIstDate_()
  ]);

  return { success: true, username: cleanUser };
}

/**
 * Utility: Hash any plain PIN/passwords manually typed into the 'Login' sheet.
 */
function hashLoginSheetPasswords() {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getSpreadsheet_().getSheetByName(SHEETS.LOGIN);
    if (!sheet) return { updated: 0 };
    var rows = sheet.getDataRange().getValues();
    var updated = 0;
    for (var i = 1; i < rows.length; i++) {
      var raw = String(rows[i][2]);
      if (raw && raw.indexOf('sha256$') !== 0) {
        sheet.getRange(i + 1, 3).setValue(hashSecret_(raw));
        updated++;
      }
    }
    if (updated) SpreadsheetApp.flush();
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

/**
 * HTTP GET handler (health check only; all mutations & sensitive reads use POST)
 */
function doGet(e) {
  return jsonResponse_({
    ok: true,
    service: 'JIGYASHA Field Attendance API',
    timeZone: TIME_ZONE,
    serverTimeIst: nowIstTime_(),
    serverDateIst: nowIstDate_()
  });
}

/**
 * HTTP POST API Router
 * All requests from server.ts include { secret, action, token, payload }.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Empty request body' });
    }
    var body = JSON.parse(e.postData.contents);
    var configuredSecret = PropertiesService.getScriptProperties().getProperty('APPS_SCRIPT_SECRET');
    if (configuredSecret && body.secret !== configuredSecret) {
      return jsonResponse_({ ok: false, error: 'Unauthorized backend secret' });
    }

    var action = String(body.action || '');
    var payload = body.payload || {};
    var token = String(body.token || '');

    switch (action) {
      case 'status':
        return jsonResponse_(handleStatus_());
      case 'bootstrapAdmin':
        return jsonResponse_(handleBootstrapAdmin_(payload));
      case 'login':
        return jsonResponse_(handleLogin_(payload));
      case 'staffDashboard':
        return jsonResponse_(handleStaffDashboard_(requireAuth_(token, 'staff')));
      case 'checkIn':
        return jsonResponse_(handleAttendanceMark_(requireAuth_(token, 'staff'), 'IN', payload));
      case 'checkOut':
        return jsonResponse_(handleAttendanceMark_(requireAuth_(token, 'staff'), 'OUT', payload));
      case 'adminDashboard':
        return jsonResponse_(handleAdminDashboard_(requireAuth_(token, 'admin'), payload));
      case 'createStaff':
        return jsonResponse_(handleCreateStaff_(requireAuth_(token, 'admin'), payload));
      case 'updateStaff':
        return jsonResponse_(handleUpdateStaff_(requireAuth_(token, 'admin'), payload));
      case 'getPhoto':
        return jsonResponse_(handleGetPhoto_(requireAuth_(token, null), payload));
      default:
        return jsonResponse_({ ok: false, error: 'Unknown API action: ' + action });
    }
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : 'Internal server error'
    });
  }
}

/* ============================================================================
 * AUTHENTICATION & BOOTSTRAP HANDLERS
 * ========================================================================== */

function handleStatus_() {
  var ss = getSpreadsheet_();
  var loginSheet = ss.getSheetByName(SHEETS.LOGIN);
  var settings = getAttendancePolicy_();

  var hasAdmin = false;
  if (loginSheet && loginSheet.getLastRow() > 1) {
    var lRows = loginSheet.getDataRange().getValues();
    for (var i = 1; i < lRows.length; i++) {
      if (String(lRows[i][3]).trim().toLowerCase() === 'admin' && String(lRows[i][7]).trim().toLowerCase() !== 'inactive') {
        hasAdmin = true;
        break;
      }
    }
  }
  return {
    ok: true,
    data: {
      backendMode: 'google_apps_script',
      needsAdminBootstrap: !hasAdmin,
      companyName: settings.companyName,
      timeZone: settings.timeZone,
      sheetId: ss.getId(),
      driveFolderId: settings.googleDriveFolderId
    }
  };
}

function handleBootstrapAdmin_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var statusRes = handleStatus_();
    if (!statusRes.data.needsAdminBootstrap) {
      throw new Error('Admin account already initialized.');
    }
    var adminName = sanitizeText_(payload.adminName || 'JIGYASHA Admin', 80);
    var username = sanitizeText_(payload.username || 'admin', 40).toLowerCase();
    var password = String(payload.password || '');
    if (password.length < 6) {
      throw new Error('Admin password must be at least 6 characters.');
    }
    createInitialAdmin(null, adminName, username, password);
    var user = { role: 'admin', id: username, name: adminName, username: username };
    var session = signToken_(user);
    return { ok: true, data: session };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Unified Login connected directly to the Google Sheet 'Login' tab.
 * Automatically identifies Admin vs Staff from the 'Role' column.
 */
function handleLogin_(payload) {
  var identifier = sanitizeText_(payload.identifier || '', 60);
  var secret = String(payload.secret || '');
  if (!identifier || !secret) {
    throw new Error('User ID and PIN/Password are required.');
  }

  var ss = getSpreadsheet_();
  var loginSheet = ss.getSheetByName(SHEETS.LOGIN);

  // Primary authentication via the 'Login' sheet
  if (loginSheet && loginSheet.getLastRow() > 1) {
    var rows = loginSheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var sheetUserId = String(r[0] || '').trim();
      if (!sheetUserId) continue;
      if (sheetUserId.toLowerCase() === identifier.toLowerCase()) {
        var statusVal = String(r[7] || 'Active').trim();
        if (statusVal.toLowerCase() === 'inactive') {
          throw new Error('Account is inactive. Contact JIGYASHA Admin.');
        }

        var storedSecret = String(r[2]);
        var verifiedHash = storedSecret.indexOf('sha256$') === 0
          ? (verifyHash_(secret, storedSecret) ? storedSecret : '')
          : (storedSecret && constantTimeEqual_(secret, storedSecret)
            ? verifyAndHashLoginSecret_(loginSheet, i + 1, sheetUserId, secret)
            : '');
        if (!verifiedHash) {
          throw new Error('Invalid User ID or PIN/Password.');
        }

        var roleStr = String(r[3] || 'Staff').trim().toLowerCase();
        var fullName = String(r[1] || sheetUserId).trim();

        if (roleStr === 'admin') {
          return {
            ok: true,
            data: signToken_({
              role: 'admin',
              id: sheetUserId,
              name: fullName,
              username: sheetUserId
            })
          };
        }

        var empId = sheetUserId.toUpperCase();
        var mobile = String(r[4] || '').trim();
        var dept = String(r[5] || 'Field Operations').trim();
        var desig = String(r[6] || 'Field Executive').trim();

        // Ensure manually added Staff rows in 'Login' also exist in 'Staff_Master'
        ensureStaffMasterRow_(empId, fullName, mobile, verifiedHash, dept, desig);

        return {
          ok: true,
          data: signToken_({
            role: 'staff',
            id: empId,
            name: fullName,
            mobile: mobile,
            department: dept,
            designation: desig,
            profilePhoto: ''
          })
        };
      }
    }
  }

  // Support existing staff accounts stored only in Staff_Master.
  var staffSheet = ss.getSheetByName(SHEETS.STAFF);
  if (staffSheet && staffSheet.getLastRow() > 1) {
    var sRows = staffSheet.getDataRange().getValues();
    for (var s = 1; s < sRows.length; s++) {
      var sr = sRows[s];
      if (String(sr[0]).toUpperCase() === identifier.toUpperCase()) {
        if (String(sr[7]) !== 'Active') throw new Error('Staff account is deactivated. Contact JIGYASHA Admin.');
        if (!verifyHash_(secret, String(sr[3]))) throw new Error('Invalid User ID or PIN/Password.');
        return {
          ok: true,
          data: signToken_({
            role: 'staff',
            id: String(sr[0]),
            name: String(sr[1]),
            mobile: String(sr[2]),
            department: String(sr[4]),
            designation: String(sr[5]),
            profilePhoto: String(sr[6])
          })
        };
      }
    }
  }

  throw new Error('Invalid User ID or PIN/Password.');
}

function verifyAndHashLoginSecret_(sheet, row, userId, secret) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var current = sheet.getRange(row, 1, 1, 8).getValues()[0];
    if (String(current[0]).trim() !== userId ||
        String(current[7]).trim().toLowerCase() === 'inactive') return '';
    var stored = String(current[2]);
    if (stored.indexOf('sha256$') === 0) {
      return verifyHash_(secret, stored) ? stored : '';
    }
    if (!constantTimeEqual_(secret, stored)) return '';
    var hash = hashSecret_(secret);
    sheet.getRange(row, 3).setValue(hash);
    SpreadsheetApp.flush();
    return hash;
  } finally {
    lock.releaseLock();
  }
}

function ensureStaffMasterRow_(empId, fullName, mobile, pinHash, dept, desig) {
  if (findStaffById_(empId)) return;
  var staffSheet = getSpreadsheet_().getSheetByName(SHEETS.STAFF);
  if (staffSheet) {
    staffSheet.appendRow([empId, fullName, mobile, pinHash, dept, desig, '', 'Active', nowIstDate_()]);
  }
}

/* ============================================================================
 * STAFF ATTENDANCE HANDLERS (STRICT SERVER-SIDE VALIDATION & LOCKS)
 * ========================================================================== */

function handleStaffDashboard_(authUser) {
  var staffRecord = findStaffById_(authUser.id);
  if (!staffRecord || staffRecord.status !== 'Active') {
    throw new Error('Staff account is inactive.');
  }

  var settings = getAttendancePolicy_();
  var todayDate = nowIstDate_();
  var monthPrefix = todayDate.substring(0, 7); // YYYY-MM
  var allRecords = readAttendanceRecords_({ employeeId: staffRecord.employeeId });

  var todayRecord = null;
  var presentDays = 0;
  var lateDays = 0;
  var absentDays = 0;
  var totalMinutes = 0;

  allRecords.forEach(function (rec) {
    if (rec.attendanceDate === todayDate) {
      todayRecord = rec;
    }
    if (rec.attendanceDate.indexOf(monthPrefix) === 0) {
      if (rec.attendanceStatus === 'Present' || rec.attendanceStatus === 'Checked In') {
        presentDays++;
      } else if (rec.attendanceStatus === 'Late') {
        presentDays++;
        lateDays++;
      } else if (rec.attendanceStatus === 'Absent') {
        absentDays++;
      }
      totalMinutes += rec.workingMinutes || 0;
    }
  });

  return {
    ok: true,
    data: {
      serverTimeIst: nowIstTime_(),
      serverDateIst: todayDate,
      todayRecord: todayRecord,
      monthlySummary: {
        monthLabel: Utilities.formatDate(new Date(), TIME_ZONE, 'MMMM yyyy'),
        presentDays: presentDays,
        lateDays: lateDays,
        absentDays: absentDays,
        totalMinutes: totalMinutes,
        workingDaysElapsed: Number(todayDate.substring(8, 10))
      },
      history: allRecords.slice(0, 31),
      settings: settings
    }
  };
}

function handleAttendanceMark_(authUser, type, payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    // 1. Re-verify active staff strictly from Staff_Master (never trust client staffName/employeeId)
    var staff = findStaffById_(authUser.id);
    if (!staff || staff.status !== 'Active') {
      throw new Error('Employee account is inactive or not found.');
    }

    // 2. Validate GPS coordinates & accuracy
    var lat = Number(payload.latitude);
    var lng = Number(payload.longitude);
    var accuracy = Number(payload.accuracy);
    if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new Error('Valid live GPS coordinates are required.');
    }
    if (!isFinite(accuracy) || accuracy <= 0) {
      throw new Error('GPS accuracy measurement is required.');
    }

    // 3. Idempotency check using CacheService
    var reqId = sanitizeText_(payload.clientRequestId || '', 80);
    var cache = CacheService.getScriptCache();
    if (reqId) {
      var cacheKey = 'REQ_' + staff.employeeId + '_' + reqId;
      if (cache.get(cacheKey)) {
        throw new Error('Duplicate attendance request blocked.');
      }
    }

    // 4. Server-generated Asia/Kolkata date & time (never trust client clock)
    var now = new Date();
    var todayDate = Utilities.formatDate(now, TIME_ZONE, 'yyyy-MM-dd');
    var exactTime = Utilities.formatDate(now, TIME_ZONE, 'HH:mm:ss');
    var createdAt = Utilities.formatDate(now, TIME_ZONE, 'yyyy-MM-dd HH:mm:ss') + ' IST';
    var mapLink = 'https://www.google.com/maps?q=' + lat.toFixed(6) + ',' + lng.toFixed(6);

    var sheet = getAttendanceSheet_();
    var rows = sheet.getDataRange().getValues();
    var existingRowIndex = -1;
    var existingRow = null;
    var lastSerial = 0;
    var employeeKey = attendanceEmployeeKey_(staff.employeeId);

    for (var i = 1; i < rows.length; i++) {
      var serial = Number(rows[i][0]);
      if (Number.isSafeInteger(serial) && serial > lastSerial) lastSerial = serial;
      if (!existingRow && attendanceEmployeeKey_(rows[i][1]) === employeeKey &&
          formatCellDate_(rows[i][3]) === todayDate) {
        existingRowIndex = i + 1;
        existingRow = rows[i];
      }
    }
    var inTime = existingRow ? formatCellTime_(existingRow[4]) : '';

    // 5. Enforce IN/OUT business rules BEFORE uploading photo to Drive
    if (type === 'IN') {
      if (inTime) {
        throw new Error('Check-In already recorded for today (' + inTime + '). Only one IN per day is allowed.');
      }
    } else {
      if (!inTime) {
        throw new Error('Check-Out requires a successful Check-In first.');
      }
      if (formatCellTime_(existingRow[10])) {
        throw new Error('Check-Out already recorded for today (' + formatCellTime_(existingRow[10]) + '). Only one OUT per day is allowed.');
      }
    }

    // 6. Validate & upload fresh photograph to restricted Google Drive folder
    var photoDataUrl = String(payload.photoDataUrl || '');
    var uploadedFileId = saveAttendancePhotoToDrive_(photoDataUrl, staff.employeeId, todayDate, type);
    var photoTokenUrl = 'drive://' + uploadedFileId;

    var settings = getAttendancePolicy_();

    if (type === 'IN') {
      var isLate = compareHm_(exactTime.substring(0, 5), settings.lateAfterTime) > 0;
      var status = isLate ? 'Late' : 'Checked In';
      var newRow = [
        (existingRow && existingRow[0]) || lastSerial + 1,
        staff.employeeId,
        staff.staffName,
        todayDate,
        exactTime,
        photoTokenUrl,
        lat.toFixed(6),
        lng.toFixed(6),
        Math.round(accuracy),
        mapLink,
        '', '', '', '', '', '',
        '',
        status,
        createdAt
      ];
      if (existingRowIndex > 0) {
        sheet.getRange(existingRowIndex, 1, 1, newRow.length).setValues([newRow]);
      } else {
        sheet.appendRow(newRow);
      }
    } else {
      // Ensure OUT photo is distinct from IN photo
      if (String(existingRow[5]) === photoTokenUrl) {
        throw new Error('OUT attendance must capture a fresh photograph.');
      }
      var diffMinutes = computeDurationMinutes_(inTime, exactTime);
      var workingHoursStr = formatMinutes_(diffMinutes);
      var wasLate = compareHm_(inTime.substring(0, 5), settings.lateAfterTime) > 0;
      var finalStatus = wasLate ? 'Late' : 'Present';

      sheet.getRange(existingRowIndex, 11, 1, 8).setValues([[
        exactTime,
        photoTokenUrl,
        lat.toFixed(6),
        lng.toFixed(6),
        Math.round(accuracy),
        mapLink,
        workingHoursStr,
        finalStatus
      ]]);
    }

    SpreadsheetApp.flush();
    if (reqId) {
      cache.put('REQ_' + staff.employeeId + '_' + reqId, '1', 600);
    }

    return handleStaffDashboard_(authUser);
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * ADMIN HANDLERS
 * ========================================================================== */

function handleAdminDashboard_(authAdmin, payload) {
  var settings = getAttendancePolicy_();
  var todayDate = nowIstDate_();
  var targetDate = sanitizeText_(payload.date || todayDate, 10);
  var staffList = readAllStaff_();
  var allRecords = readAttendanceRecords_({});

  var todayMap = Object.create(null);
  allRecords.forEach(function (r) {
    if (r.attendanceDate === todayDate) {
      todayMap[attendanceEmployeeKey_(r.employeeId)] = r;
    }
  });

  var activeStaff = staffList.filter(function (s) { return s.status === 'Active'; });
  var presentToday = 0;
  var checkedIn = 0;
  var checkedOut = 0;
  var currentlyWorking = 0;
  var lateCheckIns = 0;
  var activeFieldStaff = [];

  activeStaff.forEach(function (s) {
    var rec = todayMap[attendanceEmployeeKey_(s.employeeId)];
    if (rec && rec.inTime) {
      presentToday++;
      checkedIn++;
      if (rec.outTime) {
        checkedOut++;
      } else {
        currentlyWorking++;
        activeFieldStaff.push(rec);
      }
      if (rec.attendanceStatus === 'Late') {
        lateCheckIns++;
      }
    }
  });

  var filteredRecords = targetDate === 'ALL'
    ? allRecords
    : allRecords.filter(function (r) { return r.attendanceDate === targetDate; });

  return {
    ok: true,
    data: {
      serverTimeIst: nowIstTime_(),
      serverDateIst: todayDate,
      backendMode: 'google_apps_script',
      stats: {
        totalStaff: activeStaff.length,
        presentToday: presentToday,
        notCheckedIn: Math.max(0, activeStaff.length - presentToday),
        checkedIn: checkedIn,
        checkedOut: checkedOut,
        currentlyWorking: currentlyWorking,
        lateCheckIns: lateCheckIns
      },
      records: filteredRecords,
      activeFieldStaff: activeFieldStaff,
      staffList: staffList,
      settings: settings
    }
  };
}

function handleCreateStaff_(authAdmin, payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var employeeId = sanitizeText_(payload.employeeId || '', 24).toUpperCase();
    var staffName = sanitizeText_(payload.staffName || '', 80);
    var mobile = sanitizeText_(payload.mobile || '', 20);
    var pin = String(payload.pin || '');
    var department = sanitizeText_(payload.department || 'Field Operations', 60);
    var designation = sanitizeText_(payload.designation || 'Field Executive', 60);

    if (!employeeId || !staffName || pin.length < 4) {
      throw new Error('Employee ID, Staff Name, and PIN (min 4 digits) are required.');
    }
    if (findStaffById_(employeeId)) {
      throw new Error('Employee ID ' + employeeId + ' already exists.');
    }

    var pinHash = hashSecret_(pin);
    var today = nowIstDate_();
    var ss = getSpreadsheet_();
    var sheet = ss.getSheetByName(SHEETS.STAFF);
    sheet.appendRow([
      employeeId,
      staffName,
      mobile,
      pinHash,
      department,
      designation,
      '',
      'Active',
      today
    ]);

    var loginSheet = ss.getSheetByName(SHEETS.LOGIN);
    if (loginSheet) {
      loginSheet.appendRow([
        employeeId,
        staffName,
        pinHash,
        'Staff',
        mobile,
        department,
        designation,
        'Active',
        today
      ]);
    }

    return { ok: true, data: { employeeId: employeeId } };
  } finally {
    lock.releaseLock();
  }
}

function handleUpdateStaff_(authAdmin, payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var employeeId = sanitizeText_(payload.employeeId || '', 24).toUpperCase();
    var ss = getSpreadsheet_();
    var sheet = ss.getSheetByName(SHEETS.STAFF);
    var rows = sheet.getDataRange().getValues();
    var newPinHash = (payload.newPin && String(payload.newPin).length >= 4)
      ? hashSecret_(String(payload.newPin))
      : null;

    var found = false;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).toUpperCase() === employeeId) {
        var rowIdx = i + 1;
        if (payload.staffName) sheet.getRange(rowIdx, 2).setValue(sanitizeText_(payload.staffName, 80));
        if (payload.mobile !== undefined) sheet.getRange(rowIdx, 3).setValue(sanitizeText_(payload.mobile, 20));
        if (newPinHash) sheet.getRange(rowIdx, 4).setValue(newPinHash);
        if (payload.department) sheet.getRange(rowIdx, 5).setValue(sanitizeText_(payload.department, 60));
        if (payload.designation) sheet.getRange(rowIdx, 6).setValue(sanitizeText_(payload.designation, 60));
        if (payload.status === 'Active' || payload.status === 'Inactive') {
          sheet.getRange(rowIdx, 8).setValue(payload.status);
        }
        found = true;
        break;
      }
    }
    if (!found) throw new Error('Staff record not found.');

    // Keep 'Login' sheet synchronized with Staff_Master updates
    var loginSheet = ss.getSheetByName(SHEETS.LOGIN);
    if (loginSheet) {
      var lRows = loginSheet.getDataRange().getValues();
      for (var k = 1; k < lRows.length; k++) {
        if (String(lRows[k][0]).trim().toUpperCase() === employeeId) {
          var lIdx = k + 1;
          if (payload.staffName) loginSheet.getRange(lIdx, 2).setValue(sanitizeText_(payload.staffName, 80));
          if (newPinHash) loginSheet.getRange(lIdx, 3).setValue(newPinHash);
          if (payload.mobile !== undefined) loginSheet.getRange(lIdx, 5).setValue(sanitizeText_(payload.mobile, 20));
          if (payload.department) loginSheet.getRange(lIdx, 6).setValue(sanitizeText_(payload.department, 60));
          if (payload.designation) loginSheet.getRange(lIdx, 7).setValue(sanitizeText_(payload.designation, 60));
          if (payload.status === 'Active' || payload.status === 'Inactive') {
            loginSheet.getRange(lIdx, 8).setValue(payload.status);
          }
          break;
        }
      }
    }

    return { ok: true, data: { employeeId: employeeId } };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Access-controlled photo retrieval:
 * Admin can view all photos; Staff can view only photos belonging to their own Employee_ID.
 */
function handleGetPhoto_(authUser, payload) {
  var fileId = sanitizeText_(payload.fileId || '', 120);
  if (!fileId) throw new Error('File ID is required.');

  var file = DriveApp.getFileById(fileId);
  var fileName = file.getName();
  if (authUser.role !== 'admin' && fileName.indexOf('JIGYASHA_' + authUser.id + '_') !== 0) {
    throw new Error('Forbidden: You can only view your own attendance photographs.');
  }

  var blob = file.getBlob();
  return {
    ok: true,
    data: {
      mimeType: blob.getContentType(),
      base64: Utilities.base64Encode(blob.getBytes())
    }
  };
}

/* ============================================================================
 * GOOGLE DRIVE UPLOAD & SECURITY HELPERS
 * ========================================================================== */

function saveAttendancePhotoToDrive_(dataUrl, employeeId, dateStr, type) {
  var match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid photograph format. Only JPEG, PNG, or WEBP images are allowed.');
  }
  var mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  var bytes = Utilities.base64Decode(match[2]);
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error('Photograph size must be between 1 byte and 3 MB.');
  }
  var ext = mimeType === 'image/png' ? 'png' : (mimeType === 'image/webp' ? 'webp' : 'jpg');
  var ts = Utilities.formatDate(new Date(), TIME_ZONE, 'HHmmss');
  var fileName = 'JIGYASHA_' + employeeId + '_' + dateStr + '_' + type + '_' + ts + '.' + ext;

  var folder = DriveApp.getFolderById(getDriveFolderId_());
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var file = folder.createFile(blob);
  // Keep file private inside restricted folder (served via authenticated proxy)
  try {
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  } catch (err) {
    // Restricted by parent folder
  }
  return file.getId();
}

function hashSecret_(plain) {
  var salt = Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + plain);
  return 'sha256$' + salt + '$' + toHex_(digest);
}

function verifyHash_(plain, stored) {
  var parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'sha256') return false;
  var salt = parts[1];
  var expected = parts[2];
  var actual = toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + plain));
  return constantTimeEqual_(actual, expected);
}

function signToken_(user) {
  var key = PropertiesService.getScriptProperties().getProperty('SESSION_HMAC_KEY') || 'change-me';
  var exp = Date.now() + TOKEN_TTL_MS;
  var payloadObj = {
    role: user.role,
    id: user.id,
    name: user.name,
    exp: exp
  };
  var payloadB64 = Utilities.base64EncodeWebSafe(JSON.stringify(payloadObj));
  var sigBytes = Utilities.computeHmacSha256Signature(payloadB64, key);
  var sigB64 = Utilities.base64EncodeWebSafe(sigBytes);
  return {
    token: payloadB64 + '.' + sigB64,
    expiresAt: new Date(exp).toISOString(),
    user: user
  };
}

function requireAuth_(token, requiredRole) {
  if (!token || token.indexOf('.') === -1) {
    throw new Error('Authentication required.');
  }
  var key = PropertiesService.getScriptProperties().getProperty('SESSION_HMAC_KEY') || 'change-me';
  var parts = token.split('.');
  var expectedSig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(parts[0], key));
  if (!constantTimeEqual_(parts[1], expectedSig)) {
    throw new Error('Invalid session token.');
  }
  var payload = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
  if (!payload.exp || Date.now() > payload.exp) {
    throw new Error('Session expired. Please sign in again.');
  }
  if (requiredRole && payload.role !== requiredRole) {
    throw new Error('Insufficient permissions.');
  }
  return payload;
}

/* ============================================================================
 * SHEET READERS & UTILITIES
 * ========================================================================== */

function getSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || DEFAULT_SPREADSHEET_ID;
  return SpreadsheetApp.openById(id);
}

function getDriveFolderId_() {
  return PropertiesService.getScriptProperties().getProperty('DRIVE_FOLDER_ID') || DEFAULT_DRIVE_FOLDER_ID;
}

function getAttendancePolicy_() {
  return {
    companyName: 'JIGYASHA',
    timeZone: TIME_ZONE,
    workingStartTime: '09:00',
    lateAfterTime: '09:30',
    attendanceCutoffTime: '18:00',
    googleDriveFolderId: getDriveFolderId_(),
    googleSheetId: getSpreadsheet_().getId(),
    googleMapsApiSettings: 'Maps JS API'
  };
}

function readAllStaff_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEETS.STAFF);
  var rows = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue;
    out.push({
      employeeId: String(r[0]),
      staffName: String(r[1]),
      mobile: String(r[2]),
      department: String(r[4]),
      designation: String(r[5]),
      profilePhoto: String(r[6]),
      status: String(r[7] || 'Active'),
      createdDate: String(r[8])
    });
  }
  return out;
}

function findStaffById_(employeeId) {
  var all = readAllStaff_();
  for (var i = 0; i < all.length; i++) {
    if (all[i].employeeId.toUpperCase() === String(employeeId).toUpperCase()) {
      return all[i];
    }
  }
  return null;
}

function getAttendanceSheet_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEETS.ATTENDANCE);
  if (!sheet) throw new Error('Attendance_Log sheet is missing from the configured spreadsheet.');
  return sheet;
}

function readAttendanceRecords_(filter) {
  var rows = getAttendanceSheet_().getDataRange().getValues();
  var out = [];
  var employeeFilter = attendanceEmployeeKey_(filter.employeeId);
  for (var i = rows.length - 1; i >= 1; i--) {
    var r = rows[i];
    var employeeId = String(r[1]).trim();
    var attendanceDate = formatCellDate_(r[3]);
    if (!employeeId || !attendanceDate) continue;
    if (employeeFilter && attendanceEmployeeKey_(employeeId) !== employeeFilter) continue;
    var inTime = formatCellTime_(r[4]);
    var outTime = formatCellTime_(r[10]);
    var workingMinutes = (inTime && outTime) ? computeDurationMinutes_(inTime, outTime) : 0;
    out.push({
      recordId: String(r[0]).trim() || 'row-' + (i + 1),
      employeeId: employeeId,
      staffName: String(r[2]),
      attendanceDate: attendanceDate,
      inTime: inTime,
      inPhotoUrl: String(r[5] || ''),
      inLatitude: r[6] !== '' ? Number(r[6]) : null,
      inLongitude: r[7] !== '' ? Number(r[7]) : null,
      inAccuracy: r[8] !== '' ? Number(r[8]) : null,
      inMapLink: String(r[9] || ''),
      outTime: outTime,
      outPhotoUrl: String(r[11] || ''),
      outLatitude: r[12] !== '' ? Number(r[12]) : null,
      outLongitude: r[13] !== '' ? Number(r[13]) : null,
      outAccuracy: r[14] !== '' ? Number(r[14]) : null,
      outMapLink: String(r[15] || ''),
      workingHours: String(r[16] || (workingMinutes ? formatMinutes_(workingMinutes) : '')),
      workingMinutes: workingMinutes,
      attendanceStatus: String(r[17] || 'Not Checked In'),
      createdAt: String(r[18] || '')
    });
  }
  return out;
}

function nowIstDate_() {
  return Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd');
}

function nowIstTime_() {
  return Utilities.formatDate(new Date(), TIME_ZONE, 'HH:mm:ss');
}

function formatCellDate_(val) {
  if (val instanceof Date) return Utilities.formatDate(val, TIME_ZONE, 'yyyy-MM-dd');
  var value = String(val || '').trim();
  var yearFirst = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
  var dayFirst = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(value);
  if (yearFirst) return yearFirst[1] + '-' + yearFirst[2].padStart(2, '0') + '-' + yearFirst[3].padStart(2, '0');
  if (dayFirst) return dayFirst[3] + '-' + dayFirst[2].padStart(2, '0') + '-' + dayFirst[1].padStart(2, '0');
  return value;
}

function formatCellTime_(val) {
  if (val instanceof Date) return Utilities.formatDate(val, TIME_ZONE, 'HH:mm:ss');
  return String(val || '').trim();
}

function attendanceEmployeeKey_(value) {
  return String(value == null ? '' : value).trim().toUpperCase();
}

function compareHm_(a, b) {
  var pa = String(a || '00:00').split(':');
  var pb = String(b || '00:00').split(':');
  return (Number(pa[0]) * 60 + Number(pa[1])) - (Number(pb[0]) * 60 + Number(pb[1]));
}

function computeDurationMinutes_(startHms, endHms) {
  var s = String(startHms).split(':');
  var e = String(endHms).split(':');
  var startMin = Number(s[0]) * 60 + Number(s[1]);
  var endMin = Number(e[0]) * 60 + Number(e[1]);
  return Math.max(0, endMin - startMin);
}

function formatMinutes_(mins) {
  var h = Math.floor(mins / 60);
  var m = mins % 60;
  return (h < 10 ? '0' : '') + h + 'h ' + (m < 10 ? '0' : '') + m + 'm';
}

function sanitizeText_(val, maxLen) {
  return String(val || '').trim().replace(/[\r\n]+/g, ' ').substring(0, maxLen || 120);
}

function toHex_(bytes) {
  return bytes.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function constantTimeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
