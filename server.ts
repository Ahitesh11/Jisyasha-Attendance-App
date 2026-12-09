import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type {
  AdminDashboardData,
  AppSettings,
  AttendanceRecord,
  AuthSession,
  AuthUser,
  StaffDashboardData,
  StaffMember,
} from './src/types/attendance.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';
const IS_DEMO = !IS_PROD && process.argv.includes('--demo');
const PORT = IS_PROD ? Number(process.env.PORT || 3000) : IS_DEMO ? 3001 : 3000;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const TIME_ZONE = 'Asia/Kolkata';

const DEFAULT_SHEET_ID = process.env.GOOGLE_SHEET_ID || '1mLrvA0vyKtFQOsEYAhlKQ7w6DKaII8RmMzCkw4y186k';
const DEFAULT_DRIVE_FOLDER_ID = process.env.GOOGLE_DRIVE_FOLDER_ID || '1hrObOCdZriwbZCfZhInhHUbQ1jha9nzB';

// Session signing key (never hardcoded; ephemeral random key if env unset)
const SESSION_SIGNING_KEY =
  !IS_DEMO && process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

// Validate optional Google Apps Script Web App URL against strict allowlist (SSRF protection)
function getValidatedAppsScriptUrl(): string | null {
  const raw = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com') {
      console.warn('[JIGYASHA] Ignoring GOOGLE_APPS_SCRIPT_URL: must be https://script.google.com/...');
      return null;
    }
    return parsed.toString();
  } catch {
    console.warn('[JIGYASHA] Invalid GOOGLE_APPS_SCRIPT_URL format.');
    return null;
  }
}

const APPS_SCRIPT_URL = IS_DEMO ? null : getValidatedAppsScriptUrl();
const APPS_SCRIPT_SECRET = (process.env.APPS_SCRIPT_SECRET || '').trim();

/* ============================================================================
 * TIMEZONE (Asia/Kolkata) & CRYPTO UTILITIES
 * ========================================================================== */

function getIstParts(date: Date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${hour}:${parts.minute}:${parts.second}`,
    hmStr: `${hour}:${parts.minute}`,
    monthPrefix: `${parts.year}-${parts.month}`,
    monthLabel: new Intl.DateTimeFormat('en-IN', {
      timeZone: TIME_ZONE,
      month: 'long',
      year: 'numeric',
    }).format(date),
    dayNumber: Number(parts.day),
  };
}

function shiftIstDate(daysOffset: number): string {
  const d = new Date(Date.now() + daysOffset * 86400_000);
  return getIstParts(d).dateStr;
}

function compareHm(a: string, b: string): number {
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  return (ah * 60 + am) - (bh * 60 + bm);
}

function computeMinutesBetween(startHms: string, endHms: string): number {
  const [sh, sm] = startHms.split(':').map(Number);
  const [eh, em] = endHms.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(eh)) return 0;
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

function formatDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
}

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(plain, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

interface TokenPayload {
  role: 'staff' | 'admin';
  id: string;
  name: string;
  exp: number;
}

function signSessionToken(user: AuthUser): AuthSession {
  const exp = Date.now() + TOKEN_TTL_MS;
  const payload: TokenPayload = {
    role: user.role,
    id: user.id,
    name: user.name,
    exp,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
    user,
  };
}

function verifySessionToken(token: string): TokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeString(value: unknown, maxLen = 120): string {
  return String(value ?? '')
    .trim()
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, maxLen);
}

/* ============================================================================
 * GOOGLE APPS SCRIPT PROXY CLIENT (WITH STRICT HOST ALLOWLIST)
 * ========================================================================== */

async function callAppsScript(action: string, payload: Record<string, unknown>, token = '') {
  if (!APPS_SCRIPT_URL) {
    throw new Error('Google Apps Script URL is not configured.');
  }
  const response = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      secret: APPS_SCRIPT_SECRET,
      action,
      token,
      payload,
    }),
  });

  // Ensure redirect destination stayed on Google Apps Script host
  if (response.url) {
    const finalHost = new URL(response.url).hostname;
    if (finalHost !== 'script.google.com' && finalHost !== 'script.googleusercontent.com') {
      throw new Error('Blocked unexpected redirect host from Apps Script endpoint.');
    }
  }

  if (!response.ok) {
    throw new Error(`Google Apps Script returned HTTP ${response.status}`);
  }
  const json = (await response.json()) as { ok: boolean; data?: unknown; error?: string };
  if (!json.ok) {
    throw new Error(json.error || 'Google Apps Script request failed.');
  }
  return json.data;
}

/* ============================================================================
 * LOCAL SHEET-STRUCTURED PREVIEW ENGINE (20 JIGYASHA FIELD STAFF)
 * Used seamlessly until GOOGLE_APPS_SCRIPT_URL is configured in Secrets.
 * Mirrors Sheet 1..4 + Private Photo Store with identical rules.
 * ========================================================================== */

interface StoredStaff extends StaffMember {
  pinHash: string | null;
}

interface StoredAdmin {
  adminId: string;
  adminName: string;
  username: string;
  passwordHash: string;
  status: 'Active' | 'Inactive';
}

interface StoredPhoto {
  id: string;
  ownerEmployeeId: string;
  mimeType: string;
  buffer: Buffer;
  sha256: string;
}

const SEED_STAFF_DIRECTORY: Array<{
  id: string;
  name: string;
  mobile: string;
  dept: string;
  role: string;
  lat: number;
  lng: number;
  area: string;
}> = [
  { id: 'JIG001', name: 'Aarav Sharma', mobile: '+91 98101 11201', dept: 'Field Sales', role: 'Senior Field Executive', lat: 28.6139, lng: 77.2090, area: 'Connaught Place, New Delhi' },
  { id: 'JIG002', name: 'Priya Nair', mobile: '+91 98101 11202', dept: 'Field Survey', role: 'Area Survey Officer', lat: 28.5355, lng: 77.3910, area: 'Sector 62, Noida' },
  { id: 'JIG003', name: 'Rohan Verma', mobile: '+91 98101 11203', dept: 'Technical Service', role: 'Field Service Engineer', lat: 28.4595, lng: 77.0266, area: 'Cyber City, Gurugram' },
  { id: 'JIG004', name: 'Ananya Gupta', mobile: '+91 98101 11204', dept: 'Field Sales', role: 'Territory Representative', lat: 28.6692, lng: 77.4538, area: 'Indirapuram, Ghaziabad' },
  { id: 'JIG005', name: 'Vikram Singh', mobile: '+91 98101 11205', dept: 'Logistics', role: 'Dispatch Coordinator', lat: 28.4089, lng: 77.3178, area: 'NIT, Faridabad' },
  { id: 'JIG006', name: 'Sneha Kulkarni', mobile: '+91 98101 11206', dept: 'Field Survey', role: 'Verification Specialist', lat: 28.5672, lng: 77.2100, area: 'South Extension, New Delhi' },
  { id: 'JIG007', name: 'Karan Mehta', mobile: '+91 98101 11207', dept: 'Technical Service', role: 'Installation Technician', lat: 28.6289, lng: 77.3649, area: 'Sector 18, Noida' },
  { id: 'JIG008', name: 'Meera Iyer', mobile: '+91 98101 11208', dept: 'Field Sales', role: 'Client Acquisition Officer', lat: 28.4950, lng: 77.0895, area: 'DLF Phase 3, Gurugram' },
  { id: 'JIG009', name: 'Arjun Patel', mobile: '+91 98101 11209', dept: 'Logistics', role: 'Route Supervisor', lat: 28.7041, lng: 77.1025, area: 'Rohini Sector 11, New Delhi' },
  { id: 'JIG010', name: 'Divya Joshi', mobile: '+91 98101 11210', dept: 'Field Operations', role: 'Field Auditor', lat: 28.5921, lng: 77.0460, area: 'Dwarka Sector 12, New Delhi' },
  { id: 'JIG011', name: 'Siddharth Rao', mobile: '+91 98101 11211', dept: 'Technical Service', role: 'Maintenance Specialist', lat: 28.6517, lng: 77.2219, area: 'Civil Lines, New Delhi' },
  { id: 'JIG012', name: 'Kavita Deshmukh', mobile: '+91 98101 11212', dept: 'Field Sales', role: 'Field Executive', lat: 28.5245, lng: 77.1855, area: 'Saket, New Delhi' },
  { id: 'JIG013', name: 'Nikhil Choudhary', mobile: '+91 98101 11213', dept: 'Field Survey', role: 'Site Inspector', lat: 28.4744, lng: 77.5040, area: 'Alpha 1, Greater Noida' },
  { id: 'JIG014', name: 'Pooja Banerjee', mobile: '+91 98101 11214', dept: 'Field Operations', role: 'Regional Coordinator', lat: 28.6304, lng: 77.2177, area: 'Barakhamba Road, New Delhi' },
  { id: 'JIG015', name: 'Rahul Tiwari', mobile: '+91 98101 11215', dept: 'Logistics', role: 'Field Delivery Lead', lat: 28.6448, lng: 77.1190, area: 'Rajouri Garden, New Delhi' },
  { id: 'JIG016', name: 'Neha Agarwal', mobile: '+91 98101 11216', dept: 'Field Sales', role: 'Account Executive', lat: 28.5494, lng: 77.2516, area: 'Nehru Place, New Delhi' },
  { id: 'JIG017', name: 'Deepak Yadav', mobile: '+91 98101 11217', dept: 'Technical Service', role: 'Support Technician', lat: 28.4211, lng: 77.0410, area: 'Sohna Road, Gurugram' },
  { id: 'JIG018', name: 'Ritika Malhotra', mobile: '+91 98101 11218', dept: 'Field Survey', role: 'Field Analyst', lat: 28.6095, lng: 77.2912, area: 'Mayur Vihar, New Delhi' },
  { id: 'JIG019', name: 'Manish Kumar', mobile: '+91 98101 11219', dept: 'Field Operations', role: 'Site Supervisor', lat: 28.6863, lng: 77.2217, area: 'Model Town, New Delhi' },
  { id: 'JIG020', name: 'Shreya Sen', mobile: '+91 98101 11220', dept: 'Field Sales', role: 'Field Executive', lat: 28.5706, lng: 77.3260, area: 'Sector 15, Noida' },
];

function buildSamplePhotoSvg(name: string, empId: string, type: 'IN' | 'OUT', timeStr: string, area: string): Buffer {
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const bgA = type === 'IN' ? '#0284C7' : '#0D9488';
  const bgB = type === 'IN' ? '#0EA5E9' : '#10B981';
  const safeName = name.replace(/[<>&"]/g, '');
  const safeArea = area.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="600" viewBox="0 0 480 600">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgA}"/>
        <stop offset="100%" stop-color="${bgB}"/>
      </linearGradient>
    </defs>
    <rect width="480" height="600" fill="#F1F5F9"/>
    <rect width="480" height="430" fill="url(#g)" opacity="0.14"/>
    <circle cx="240" cy="215" r="84" fill="url(#g)"/>
    <text x="240" y="236" text-anchor="middle" font-family="system-ui, sans-serif" font-size="54" font-weight="700" fill="#FFFFFF">${initials}</text>
    <rect x="32" y="452" width="416" height="116" rx="16" fill="#FFFFFF" stroke="#CBD5E1"/>
    <text x="52" y="486" font-family="system-ui, sans-serif" font-size="20" font-weight="700" fill="#0F172A">${safeName} (${empId})</text>
    <text x="52" y="514" font-family="monospace" font-size="15" fill="#0369A1">JIGYASHA ${type} CAPTURE · ${timeStr} IST</text>
    <text x="52" y="542" font-family="system-ui, sans-serif" font-size="14" fill="#475569">${safeArea}</text>
  </svg>`;
  return Buffer.from(svg, 'utf8');
}

class LocalSheetStore {
  staff: StoredStaff[] = [];
  admins: StoredAdmin[] = [];
  attendance: AttendanceRecord[] = [];
  photos = new Map<string, StoredPhoto>();
  processedRequestIds = new Set<string>();
  inFlightStaffLocks = new Set<string>();
  readonly settings: Readonly<AppSettings> = {
    companyName: 'JIGYASHA',
    timeZone: TIME_ZONE,
    workingStartTime: '09:00',
    lateAfterTime: '09:30',
    attendanceCutoffTime: '18:00',
    googleDriveFolderId: DEFAULT_DRIVE_FOLDER_ID,
    googleSheetId: DEFAULT_SHEET_ID,
    googleMapsApiSettings: 'Maps JavaScript API + AdvancedMarkerElement',
  };

  constructor() {
    this.seedInitialData();
  }

  private registerSamplePhoto(empId: string, name: string, type: 'IN' | 'OUT', dateStr: string, timeStr: string, area: string): string {
    const id = `sample_${empId}_${dateStr.replace(/-/g, '')}_${type}`;
    const buf = buildSamplePhotoSvg(name, empId, type, timeStr, area);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    this.photos.set(id, {
      id,
      ownerEmployeeId: empId,
      mimeType: 'image/svg+xml',
      buffer: buf,
      sha256,
    });
    return `/api/photos/${id}`;
  }

  private seedInitialData() {
    const today = getIstParts().dateStr;

    // Optional server-configured admin passcode via process.env
    const envAdminPass = (process.env.ADMIN_PASSCODE || '').trim();
    if (envAdminPass) {
      this.admins.push({
        adminId: 'ADM001',
        adminName: 'JIGYASHA Operations Admin',
        username: 'admin',
        passwordHash: hashPassword(envAdminPass),
        status: 'Active',
      });
    }

    // Seed 20 JIGYASHA field staff
    SEED_STAFF_DIRECTORY.forEach((s, idx) => {
      this.staff.push({
        employeeId: s.id,
        staffName: s.name,
        mobile: s.mobile,
        department: s.dept,
        designation: s.role,
        profilePhoto: '',
        status: 'Active',
        createdDate: shiftIstDate(-60 + idx),
        pinHash: null, // Set during first-run bootstrap or Admin staff management
      });
    });

    // Seed today's attendance:
    // - JIG001 (Aarav) left un-checked-in today so user can immediately test fresh Check-In & Check-Out!
    // - JIG002..JIG009: Checked IN and currently working in the field (for Admin Field Map!)
    // - JIG010..JIG012: Late Check-In and currently working
    // - JIG013..JIG015: Completed both IN and OUT today
    // - JIG016..JIG020: Not Checked In yet today
    SEED_STAFF_DIRECTORY.forEach((s, idx) => {
      // Historical records for past 5 working days (including JIG001 so history looks rich!)
      for (let d = 1; d <= 5; d++) {
        const pastDate = shiftIstDate(-d);
        const lateShift = (idx + d) % 7 === 0;
        const inTime = lateShift ? `09:${38 + (idx % 18)}:14` : `08:${45 + (idx % 14)}:${10 + d}`;
        const outTime = `17:${30 + ((idx * 3 + d) % 28)}:${12 + (idx % 40)}`;
        const mins = computeMinutesBetween(inTime, outTime);
        const inPhoto = this.registerSamplePhoto(s.id, s.name, 'IN', pastDate, inTime, s.area);
        const outPhoto = this.registerSamplePhoto(s.id, s.name, 'OUT', pastDate, outTime, s.area);
        this.attendance.push({
          recordId: String(this.attendance.length + 1),
          employeeId: s.id,
          staffName: s.name,
          department: s.dept,
          designation: s.role,
          attendanceDate: pastDate,
          inTime,
          inPhotoUrl: inPhoto,
          inLatitude: s.lat,
          inLongitude: s.lng,
          inAccuracy: 12 + ((idx + d) % 18),
          inMapLink: `https://www.google.com/maps?q=${s.lat.toFixed(6)},${s.lng.toFixed(6)}`,
          outTime,
          outPhotoUrl: outPhoto,
          outLatitude: Number((s.lat + 0.008).toFixed(6)),
          outLongitude: Number((s.lng + 0.006).toFixed(6)),
          outAccuracy: 14 + (idx % 15),
          outMapLink: `https://www.google.com/maps?q=${(s.lat + 0.008).toFixed(6)},${(s.lng + 0.006).toFixed(6)}`,
          workingHours: formatDuration(mins),
          workingMinutes: mins,
          attendanceStatus: lateShift ? 'Late' : 'Present',
          createdAt: `${pastDate} ${inTime} IST`,
        });
      }

      // Today's records
      if (idx >= 1 && idx <= 8) {
        const inTime = `08:${46 + idx}:${15 + idx * 2}`;
        const inPhoto = this.registerSamplePhoto(s.id, s.name, 'IN', today, inTime, s.area);
        this.attendance.push({
          recordId: String(this.attendance.length + 1),
          employeeId: s.id,
          staffName: s.name,
          department: s.dept,
          designation: s.role,
          attendanceDate: today,
          inTime,
          inPhotoUrl: inPhoto,
          inLatitude: s.lat,
          inLongitude: s.lng,
          inAccuracy: 11 + idx * 2,
          inMapLink: `https://www.google.com/maps?q=${s.lat.toFixed(6)},${s.lng.toFixed(6)}`,
          outTime: '',
          outPhotoUrl: '',
          outLatitude: null,
          outLongitude: null,
          outAccuracy: null,
          outMapLink: '',
          workingHours: '',
          workingMinutes: 0,
          attendanceStatus: 'Checked In',
          createdAt: `${today} ${inTime} IST`,
        });
      } else if (idx >= 9 && idx <= 11) {
        const inTime = `09:${36 + (idx - 9) * 8}:22`;
        const inPhoto = this.registerSamplePhoto(s.id, s.name, 'IN', today, inTime, s.area);
        this.attendance.push({
          recordId: String(this.attendance.length + 1),
          employeeId: s.id,
          staffName: s.name,
          department: s.dept,
          designation: s.role,
          attendanceDate: today,
          inTime,
          inPhotoUrl: inPhoto,
          inLatitude: s.lat,
          inLongitude: s.lng,
          inAccuracy: 18 + idx,
          inMapLink: `https://www.google.com/maps?q=${s.lat.toFixed(6)},${s.lng.toFixed(6)}`,
          outTime: '',
          outPhotoUrl: '',
          outLatitude: null,
          outLongitude: null,
          outAccuracy: null,
          outMapLink: '',
          workingHours: '',
          workingMinutes: 0,
          attendanceStatus: 'Late',
          createdAt: `${today} ${inTime} IST`,
        });
      } else if (idx >= 12 && idx <= 14) {
        const inTime = `08:32:10`;
        const outTime = `14:48:35`;
        const mins = computeMinutesBetween(inTime, outTime);
        const inPhoto = this.registerSamplePhoto(s.id, s.name, 'IN', today, inTime, s.area);
        const outPhoto = this.registerSamplePhoto(s.id, s.name, 'OUT', today, outTime, s.area);
        this.attendance.push({
          recordId: String(this.attendance.length + 1),
          employeeId: s.id,
          staffName: s.name,
          department: s.dept,
          designation: s.role,
          attendanceDate: today,
          inTime,
          inPhotoUrl: inPhoto,
          inLatitude: s.lat,
          inLongitude: s.lng,
          inAccuracy: 15,
          inMapLink: `https://www.google.com/maps?q=${s.lat.toFixed(6)},${s.lng.toFixed(6)}`,
          outTime,
          outPhotoUrl: outPhoto,
          outLatitude: Number((s.lat + 0.011).toFixed(6)),
          outLongitude: Number((s.lng - 0.007).toFixed(6)),
          outAccuracy: 19,
          outMapLink: `https://www.google.com/maps?q=${(s.lat + 0.011).toFixed(6)},${(s.lng - 0.007).toFixed(6)}`,
          workingHours: formatDuration(mins),
          workingMinutes: mins,
          attendanceStatus: 'Present',
          createdAt: `${today} ${inTime} IST`,
        });
      }
    });

    this.attendance.sort((a, b) =>
      b.attendanceDate.localeCompare(a.attendanceDate) || b.inTime.localeCompare(a.inTime),
    );
  }

  needsAdminBootstrap(): boolean {
    return this.admins.length === 0;
  }

  bootstrapAdmin(adminName: string, username: string, password: string, initialStaffPin?: string): AuthSession {
    if (this.admins.length > 0) {
      throw new Error('Admin account has already been initialized.');
    }
    const cleanName = sanitizeString(adminName || 'JIGYASHA Admin', 80);
    const cleanUser = sanitizeString(username || 'admin', 40).toLowerCase();
    if (password.length < 6) {
      throw new Error('Admin password must be at least 6 characters.');
    }
    const admin: StoredAdmin = {
      adminId: 'ADM001',
      adminName: cleanName,
      username: cleanUser,
      passwordHash: hashPassword(password),
      status: 'Active',
    };
    this.admins.push(admin);

    // Optional initial PIN applied to seeded preview field staff accounts so user can test immediately
    if (initialStaffPin && initialStaffPin.length >= 4) {
      const pinHash = hashPassword(initialStaffPin);
      for (const s of this.staff) {
        if (!s.pinHash) s.pinHash = pinHash;
      }
    }

    return signSessionToken({
      role: 'admin',
      id: admin.adminId,
      name: admin.adminName,
      username: admin.username,
    });
  }

  login(identifier: string, secret: string): AuthSession {
    const cleanId = sanitizeString(identifier, 60);
    if (!cleanId || !secret) {
      throw new Error('User ID and PIN/Password are required.');
    }

    // 1. Check Admin accounts first (matches Login sheet Role=Admin)
    const admin = this.admins.find(
      (a) =>
        a.username.toLowerCase() === cleanId.toLowerCase() ||
        a.adminId.toLowerCase() === cleanId.toLowerCase(),
    );
    if (admin) {
      if (admin.status !== 'Active') {
        throw new Error('Admin account is inactive.');
      }
      const envAdminPass = (process.env.ADMIN_PASSCODE || '').trim();
      const validEnv = envAdminPass
        ? crypto.timingSafeEqual(
            crypto.createHash('sha256').update(secret).digest(),
            crypto.createHash('sha256').update(envAdminPass).digest(),
          )
        : false;
      if (!validEnv && !verifyPassword(secret, admin.passwordHash)) {
        throw new Error('Invalid User ID or PIN/Password.');
      }
      return signSessionToken({
        role: 'admin',
        id: admin.adminId,
        name: admin.adminName,
        username: admin.username,
      });
    }

    // 2. Check Field Staff accounts (matches Login sheet Role=Staff)
    const staff = this.staff.find((s) => s.employeeId.toUpperCase() === cleanId.toUpperCase());
    if (!staff) {
      throw new Error('Invalid User ID or PIN/Password.');
    }
    if (staff.status !== 'Active') {
      throw new Error('Staff account is deactivated. Contact JIGYASHA Admin.');
    }
    if (!staff.pinHash) {
      throw new Error('Staff PIN not configured yet. Ask Admin to set your PIN.');
    }
    if (!verifyPassword(secret, staff.pinHash)) {
      throw new Error('Invalid User ID or PIN/Password.');
    }
    return signSessionToken({
      role: 'staff',
      id: staff.employeeId,
      name: staff.staffName,
      mobile: staff.mobile,
      department: staff.department,
      designation: staff.designation,
      profilePhoto: staff.profilePhoto,
    });
  }

  getStaffDashboard(employeeId: string): StaffDashboardData {
    const staff = this.staff.find((s) => s.employeeId === employeeId);
    if (!staff || staff.status !== 'Active') {
      throw new Error('Staff account is inactive or not found.');
    }
    const ist = getIstParts();
    const myRecords = this.attendance
      .filter((r) => r.employeeId === employeeId)
      .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));

    const todayRecord = myRecords.find((r) => r.attendanceDate === ist.dateStr) || null;
    let presentDays = 0;
    let lateDays = 0;
    let absentDays = 0;
    let totalMinutes = 0;

    for (const rec of myRecords) {
      if (rec.attendanceDate.startsWith(ist.monthPrefix)) {
        if (rec.attendanceStatus === 'Present' || rec.attendanceStatus === 'Checked In') {
          presentDays++;
        } else if (rec.attendanceStatus === 'Late') {
          presentDays++;
          lateDays++;
        } else if (rec.attendanceStatus === 'Absent') {
          absentDays++;
        }
        totalMinutes += rec.workingMinutes;
      }
    }

    return {
      serverTimeIst: ist.timeStr,
      serverDateIst: ist.dateStr,
      todayRecord,
      monthlySummary: {
        monthLabel: ist.monthLabel,
        presentDays,
        lateDays,
        absentDays,
        totalMinutes,
        workingDaysElapsed: ist.dayNumber,
      },
      history: myRecords.slice(0, 31),
      settings: this.settings,
    };
  }

  markAttendance(
    employeeId: string,
    type: 'IN' | 'OUT',
    payload: { latitude: number; longitude: number; accuracy: number; photoDataUrl: string; clientRequestId: string },
  ): StaffDashboardData {
    // Mutex lock per employee to block concurrent duplicate requests
    if (this.inFlightStaffLocks.has(employeeId)) {
      throw new Error('Another attendance submission is currently being processed. Please wait.');
    }
    this.inFlightStaffLocks.add(employeeId);

    try {
      const staff = this.staff.find((s) => s.employeeId === employeeId);
      if (!staff || staff.status !== 'Active') {
        throw new Error('Staff account is inactive.');
      }

      const reqId = sanitizeString(payload.clientRequestId, 80);
      if (reqId) {
        const key = `${employeeId}:${reqId}`;
        if (this.processedRequestIds.has(key)) {
          throw new Error('Duplicate attendance submission blocked.');
        }
      }

      const lat = Number(payload.latitude);
      const lng = Number(payload.longitude);
      const accuracy = Number(payload.accuracy);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new Error('Valid GPS latitude and longitude are required.');
      }
      if (!Number.isFinite(accuracy) || accuracy <= 0) {
        throw new Error('GPS location accuracy is required.');
      }

      // Validate uploaded image MIME type and size
      const dataUrl = String(payload.photoDataUrl || '');
      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        throw new Error('Invalid photograph format. Please capture a live JPEG, PNG, or WEBP photo.');
      }
      const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
        throw new Error('Photograph size must be under 3 MB.');
      }
      const photoSha = crypto.createHash('sha256').update(buffer).digest('hex');

      const ist = getIstParts();
      const existing = this.attendance.find(
        (r) => r.employeeId === staff.employeeId && r.attendanceDate === ist.dateStr,
      );

      if (type === 'IN') {
        if (existing && existing.inTime) {
          throw new Error(`Check-In already marked today at ${existing.inTime} IST. Only one IN per day is allowed.`);
        }
      } else {
        if (!existing || !existing.inTime) {
          throw new Error('Check-Out is allowed only after a successful Check-In.');
        }
        if (existing.outTime) {
          throw new Error(`Check-Out already marked today at ${existing.outTime} IST. Only one OUT per day is allowed.`);
        }
        // Verify fresh OUT photo is not identical to IN photo
        const inPhotoId = existing.inPhotoUrl.replace('/api/photos/', '');
        const inPhoto = this.photos.get(inPhotoId);
        if (inPhoto && inPhoto.sha256 === photoSha) {
          throw new Error('Check-Out must capture a fresh photograph separate from Check-In.');
        }
      }

      // Store photo privately with access control
      const photoId = `${staff.employeeId}_${ist.dateStr.replace(/-/g, '')}_${type}_${crypto.randomBytes(4).toString('hex')}`;
      this.photos.set(photoId, {
        id: photoId,
        ownerEmployeeId: staff.employeeId,
        mimeType,
        buffer,
        sha256: photoSha,
      });
      const photoUrl = `/api/photos/${photoId}`;
      const mapLink = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;

      if (type === 'IN') {
        const isLate = compareHm(ist.hmStr, this.settings.lateAfterTime) > 0;
        const newRec: AttendanceRecord = {
          recordId: existing?.recordId ?? String(this.attendance.length + 1),
          employeeId: staff.employeeId,
          staffName: staff.staffName,
          department: staff.department,
          designation: staff.designation,
          attendanceDate: ist.dateStr,
          inTime: ist.timeStr,
          inPhotoUrl: photoUrl,
          inLatitude: Number(lat.toFixed(6)),
          inLongitude: Number(lng.toFixed(6)),
          inAccuracy: Math.round(accuracy),
          inMapLink: mapLink,
          outTime: '',
          outPhotoUrl: '',
          outLatitude: null,
          outLongitude: null,
          outAccuracy: null,
          outMapLink: '',
          workingHours: '',
          workingMinutes: 0,
          attendanceStatus: isLate ? 'Late' : 'Checked In',
          createdAt: `${ist.dateStr} ${ist.timeStr} IST`,
        };
        if (existing) {
          Object.assign(existing, newRec);
        } else {
          this.attendance.unshift(newRec);
        }
      } else if (existing) {
        const mins = computeMinutesBetween(existing.inTime, ist.timeStr);
        const wasLate = compareHm(existing.inTime.slice(0, 5), this.settings.lateAfterTime) > 0;
        existing.outTime = ist.timeStr;
        existing.outPhotoUrl = photoUrl;
        existing.outLatitude = Number(lat.toFixed(6));
        existing.outLongitude = Number(lng.toFixed(6));
        existing.outAccuracy = Math.round(accuracy);
        existing.outMapLink = mapLink;
        existing.workingMinutes = mins;
        existing.workingHours = formatDuration(mins);
        existing.attendanceStatus = wasLate ? 'Late' : 'Present';
      }

      if (reqId) {
        this.processedRequestIds.add(`${employeeId}:${reqId}`);
      }

      return this.getStaffDashboard(employeeId);
    } finally {
      this.inFlightStaffLocks.delete(employeeId);
    }
  }

  getAdminDashboard(targetDate?: string): AdminDashboardData {
    const ist = getIstParts();
    const activeStaff = this.staff.filter((s) => s.status === 'Active');
    const todayByEmp = new Map<string, AttendanceRecord>();
    for (const r of this.attendance) {
      if (r.attendanceDate === ist.dateStr) {
        todayByEmp.set(r.employeeId, r);
      }
    }

    let presentToday = 0;
    let checkedIn = 0;
    let checkedOut = 0;
    let currentlyWorking = 0;
    let lateCheckIns = 0;
    const activeFieldStaff: AttendanceRecord[] = [];
    const pastCutoff = compareHm(ist.hmStr, this.settings.attendanceCutoffTime) >= 0;

    // Build complete rows for the selected date (including staff who have not checked in yet when viewing today)
    const dateFilter = targetDate || ist.dateStr;

    for (const s of activeStaff) {
      const rec = todayByEmp.get(s.employeeId);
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
    }

    let records: AttendanceRecord[];
    if (dateFilter === 'ALL') {
      records = [...this.attendance];
    } else if (dateFilter === ist.dateStr) {
      records = activeStaff.map((s) => {
        const rec = todayByEmp.get(s.employeeId);
        if (rec) return rec;
        return {
          recordId: `ATT-${s.employeeId}-${ist.dateStr.replace(/-/g, '')}`,
          employeeId: s.employeeId,
          staffName: s.staffName,
          department: s.department,
          designation: s.designation,
          attendanceDate: ist.dateStr,
          inTime: '',
          inPhotoUrl: '',
          inLatitude: null,
          inLongitude: null,
          inAccuracy: null,
          inMapLink: '',
          outTime: '',
          outPhotoUrl: '',
          outLatitude: null,
          outLongitude: null,
          outAccuracy: null,
          outMapLink: '',
          workingHours: '',
          workingMinutes: 0,
          attendanceStatus: pastCutoff ? 'Absent' : 'Not Checked In',
          createdAt: '',
        };
      });
    } else {
      records = this.attendance.filter((r) => r.attendanceDate === dateFilter);
    }

    return {
      serverTimeIst: ist.timeStr,
      serverDateIst: ist.dateStr,
      backendMode: 'local_preview',
      stats: {
        totalStaff: activeStaff.length,
        presentToday,
        notCheckedIn: Math.max(0, activeStaff.length - presentToday),
        checkedIn,
        checkedOut,
        currentlyWorking,
        lateCheckIns,
      },
      records,
      activeFieldStaff,
      staffList: this.staff.map(({ pinHash: _ignored, ...pub }) => pub),
      settings: this.settings,
    };
  }

  createStaff(payload: {
    employeeId: string;
    staffName: string;
    mobile: string;
    pin: string;
    department: string;
    designation: string;
  }): StaffMember {
    const employeeId = sanitizeString(payload.employeeId, 24).toUpperCase();
    const staffName = sanitizeString(payload.staffName, 80);
    const mobile = sanitizeString(payload.mobile, 20);
    const pin = String(payload.pin || '');
    const department = sanitizeString(payload.department || 'Field Operations', 60);
    const designation = sanitizeString(payload.designation || 'Field Executive', 60);

    if (!employeeId || !staffName || pin.length < 4) {
      throw new Error('Employee ID, Staff Name, and PIN (min 4 characters) are required.');
    }
    if (this.staff.some((s) => s.employeeId.toUpperCase() === employeeId)) {
      throw new Error(`Employee ID ${employeeId} already exists.`);
    }

    const newStaff: StoredStaff = {
      employeeId,
      staffName,
      mobile,
      department,
      designation,
      profilePhoto: '',
      status: 'Active',
      createdDate: getIstParts().dateStr,
      pinHash: hashPassword(pin),
    };
    this.staff.unshift(newStaff);
    const { pinHash: _ignored, ...pub } = newStaff;
    return pub;
  }

  updateStaff(
    employeeId: string,
    payload: { staffName?: string; mobile?: string; newPin?: string; department?: string; designation?: string; status?: 'Active' | 'Inactive' },
  ): StaffMember {
    const target = this.staff.find((s) => s.employeeId.toUpperCase() === employeeId.toUpperCase());
    if (!target) throw new Error('Staff member not found.');
    if (payload.staffName) target.staffName = sanitizeString(payload.staffName, 80);
    if (payload.mobile !== undefined) target.mobile = sanitizeString(payload.mobile, 20);
    if (payload.department) target.department = sanitizeString(payload.department, 60);
    if (payload.designation) target.designation = sanitizeString(payload.designation, 60);
    if (payload.status === 'Active' || payload.status === 'Inactive') target.status = payload.status;
    if (payload.newPin && String(payload.newPin).length >= 4) {
      target.pinHash = hashPassword(String(payload.newPin));
    }
    const { pinHash: _ignored, ...pub } = target;
    return pub;
  }

}

const localStore = new LocalSheetStore();

/* ============================================================================
 * EXPRESS SERVER & AUTH MIDDLEWARE
 * ========================================================================== */

interface AuthedRequest extends Request {
  authToken?: string;
  authUser?: TokenPayload;
}

function extractBearer(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return '';
}

function requireAuth(requiredRole?: 'staff' | 'admin') {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (APPS_SCRIPT_URL) {
      // Apps Script verifies HMAC token on every upstream request
      req.authToken = token;
      next();
      return;
    }

    const user = verifySessionToken(token);
    if (!user) {
      res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
      return;
    }
    if (requiredRole && user.role !== requiredRole) {
      res.status(403).json({ error: 'You do not have permission to access this resource.' });
      return;
    }
    req.authToken = token;
    req.authUser = user;
    next();
  };
}

export function createApp() {
  const app = express();
  if (process.env.VERCEL === '1' && !APPS_SCRIPT_URL) {
    app.use('/api', (_req, res) => {
      res.status(503).json({ error: 'Set GOOGLE_APPS_SCRIPT_URL in the Vercel project to connect Google Sheets.' });
    });
    return app;
  }
  app.use(express.json({ limit: '5mb' }));

  // Public system status (no secrets exposed)
  app.get('/api/status', async (_req: Request, res: Response) => {
    try {
      if (APPS_SCRIPT_URL) {
        const data = await callAppsScript('status', {});
        res.json(data);
        return;
      }
      res.json({
        backendMode: 'local_preview',
        needsAdminBootstrap: localStore.needsAdminBootstrap(),
        companyName: localStore.settings.companyName,
        timeZone: localStore.settings.timeZone,
        sheetId: localStore.settings.googleSheetId,
        driveFolderId: localStore.settings.googleDriveFolderId,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach backend.' });
    }
  });

  // One-time first-run Admin account setup
  app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
    try {
      const { adminName, username, password, initialStaffPin } = req.body || {};
      if (APPS_SCRIPT_URL) {
        const session = await callAppsScript('bootstrapAdmin', { adminName, username, password });
        res.json(session);
        return;
      }
      const session = localStore.bootstrapAdmin(
        String(adminName || 'JIGYASHA Admin'),
        String(username || 'admin'),
        String(password || ''),
        initialStaffPin ? String(initialStaffPin) : undefined,
      );
      res.json(session);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Admin setup failed.' });
    }
  });

  // Unified Login connected to Google Sheet 'Login' tab (auto-detects Admin or Staff role)
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { identifier, secret } = req.body || {};
      if (APPS_SCRIPT_URL) {
        const session = await callAppsScript('login', { identifier, secret });
        res.json(session);
        return;
      }
      const session = localStore.login(String(identifier || ''), String(secret || ''));
      res.json(session);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Login failed.' });
    }
  });

  // Staff Dashboard (restricted strictly to authenticated employee's own records)
  app.get('/api/staff/dashboard', requireAuth('staff'), async (req: AuthedRequest, res: Response) => {
    try {
      if (APPS_SCRIPT_URL) {
        const data = await callAppsScript('staffDashboard', {}, req.authToken);
        res.json(data);
        return;
      }
      res.json(localStore.getStaffDashboard(req.authUser!.id));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to load dashboard.' });
    }
  });

  // Staff Check-In
  app.post('/api/attendance/check-in', requireAuth('staff'), async (req: AuthedRequest, res: Response) => {
    try {
      const { latitude, longitude, accuracy, photoDataUrl, clientRequestId } = req.body || {};
      if (APPS_SCRIPT_URL) {
        const data = await callAppsScript(
          'checkIn',
          { latitude, longitude, accuracy, photoDataUrl, clientRequestId },
          req.authToken,
        );
        res.json(data);
        return;
      }
      const data = localStore.markAttendance(req.authUser!.id, 'IN', {
        latitude: Number(latitude),
        longitude: Number(longitude),
        accuracy: Number(accuracy),
        photoDataUrl: String(photoDataUrl || ''),
        clientRequestId: String(clientRequestId || ''),
      });
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Check-In failed.' });
    }
  });

  // Staff Check-Out
  app.post('/api/attendance/check-out', requireAuth('staff'), async (req: AuthedRequest, res: Response) => {
    try {
      const { latitude, longitude, accuracy, photoDataUrl, clientRequestId } = req.body || {};
      if (APPS_SCRIPT_URL) {
        const data = await callAppsScript(
          'checkOut',
          { latitude, longitude, accuracy, photoDataUrl, clientRequestId },
          req.authToken,
        );
        res.json(data);
        return;
      }
      const data = localStore.markAttendance(req.authUser!.id, 'OUT', {
        latitude: Number(latitude),
        longitude: Number(longitude),
        accuracy: Number(accuracy),
        photoDataUrl: String(photoDataUrl || ''),
        clientRequestId: String(clientRequestId || ''),
      });
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Check-Out failed.' });
    }
  });

  // Admin Dashboard (all staff, stats, active field locations)
  app.get('/api/admin/dashboard', requireAuth('admin'), async (req: AuthedRequest, res: Response) => {
    try {
      const dateParam = typeof req.query.date === 'string' ? sanitizeString(req.query.date, 12) : undefined;
      if (APPS_SCRIPT_URL) {
        const data = await callAppsScript('adminDashboard', { date: dateParam || '' }, req.authToken) as AdminDashboardData & { auditLogs?: unknown };
        delete data.auditLogs;
        res.json(data);
        return;
      }
      res.json(localStore.getAdminDashboard(dateParam));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to load admin dashboard.' });
    }
  });

  // Admin: Create Staff
  app.post('/api/admin/staff', requireAuth('admin'), async (req: AuthedRequest, res: Response) => {
    try {
      if (APPS_SCRIPT_URL) {
        const data = await callAppsScript('createStaff', req.body || {}, req.authToken);
        res.json(data);
        return;
      }
      const staff = localStore.createStaff(req.body || {});
      res.json(staff);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create staff account.' });
    }
  });

  // Admin: Update Staff / Reset PIN / Toggle Status
  app.patch('/api/admin/staff/:employeeId', requireAuth('admin'), async (req: AuthedRequest, res: Response) => {
    try {
      const employeeId = sanitizeString(req.params.employeeId, 24);
      if (APPS_SCRIPT_URL) {
        const data = await callAppsScript('updateStaff', { ...(req.body || {}), employeeId }, req.authToken);
        res.json(data);
        return;
      }
      const staff = localStore.updateStaff(employeeId, req.body || {});
      res.json(staff);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update staff account.' });
    }
  });

  // Access-Controlled Attendance Photograph Viewer (Admin or owning employee only)
  app.get('/api/photos/:photoId', requireAuth(), async (req: AuthedRequest, res: Response) => {
    try {
      const photoId = sanitizeString(req.params.photoId, 140);
      if (APPS_SCRIPT_URL) {
        const result = (await callAppsScript('getPhoto', { fileId: photoId }, req.authToken)) as {
          mimeType: string;
          base64: string;
        };
        const buf = Buffer.from(result.base64, 'base64');
        res.setHeader('Content-Type', result.mimeType || 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.send(buf);
        return;
      }

      const photo = localStore.photos.get(photoId);
      if (!photo) {
        res.status(404).json({ error: 'Photograph not found.' });
        return;
      }
      if (req.authUser!.role !== 'admin' && photo.ownerEmployeeId !== req.authUser!.id) {
        res.status(403).json({ error: 'You are not authorized to view this photograph.' });
        return;
      }
      res.setHeader('Content-Type', photo.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(photo.buffer);
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Unable to load photograph.' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  // Mount Vite dev middleware in development or static dist in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, ...(IS_DEMO ? { hmr: { port: 24679 } } : {}) },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, IS_DEMO ? '127.0.0.1' : '0.0.0.0', () => {
    console.log(`[JIGYASHA] Server running on http://localhost:${PORT} (${APPS_SCRIPT_URL ? 'Google Apps Script Mode' : 'Local Preview Mode'})`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('[JIGYASHA] Failed to start server:', err);
    process.exit(1);
  });
}
