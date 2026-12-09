/**
 * Shared TypeScript types for JIGYASHA Field Staff Attendance Management System.
 * Uses plain interfaces and string literal unions (no TS enums) for Node 22 native TS compatibility.
 */

export type UserRole = 'staff' | 'admin';

export type StaffStatus = 'Active' | 'Inactive';

export type AttendanceStatus =
  | 'Checked In'
  | 'Present'
  | 'Late'
  | 'Not Checked In'
  | 'Absent';

export interface StaffMember {
  employeeId: string;
  staffName: string;
  mobile: string;
  department: string;
  designation: string;
  profilePhoto: string;
  status: StaffStatus;
  createdDate: string;
}

export interface AttendanceRecord {
  recordId: string;
  employeeId: string;
  staffName: string;
  department?: string;
  designation?: string;
  attendanceDate: string; // YYYY-MM-DD in Asia/Kolkata
  inTime: string; // HH:mm:ss or ''
  inPhotoUrl: string; // Authenticated photo URL or Drive file token
  inLatitude: number | null;
  inLongitude: number | null;
  inAccuracy: number | null;
  inMapLink: string;
  outTime: string; // HH:mm:ss or ''
  outPhotoUrl: string;
  outLatitude: number | null;
  outLongitude: number | null;
  outAccuracy: number | null;
  outMapLink: string;
  workingHours: string; // e.g. "08h 35m" or ""
  workingMinutes: number;
  attendanceStatus: AttendanceStatus;
  createdAt: string; // Server IST timestamp
}

export interface AppSettings {
  companyName: string;
  timeZone: string;
  workingStartTime: string; // "09:00"
  lateAfterTime: string; // "09:30"
  attendanceCutoffTime: string; // "18:00"
  googleDriveFolderId: string;
  googleSheetId: string;
  googleMapsApiSettings: string;
}

export interface AuthUser {
  role: UserRole;
  id: string; // employeeId or adminId
  name: string;
  username?: string;
  department?: string;
  designation?: string;
  mobile?: string;
  profilePhoto?: string;
}

export interface AuthSession {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

export interface StaffMonthlySummary {
  monthLabel: string;
  presentDays: number;
  lateDays: number;
  absentDays: number;
  totalMinutes: number;
  workingDaysElapsed: number;
}

export interface StaffDashboardData {
  serverTimeIst: string;
  serverDateIst: string;
  todayRecord: AttendanceRecord | null;
  monthlySummary: StaffMonthlySummary;
  history: AttendanceRecord[];
  settings: AppSettings;
}

export interface AdminStats {
  totalStaff: number;
  presentToday: number;
  notCheckedIn: number;
  checkedIn: number;
  checkedOut: number;
  currentlyWorking: number;
  lateCheckIns: number;
}

export interface AdminDashboardData {
  serverTimeIst: string;
  serverDateIst: string;
  backendMode: 'google_apps_script' | 'local_preview';
  stats: AdminStats;
  records: AttendanceRecord[];
  activeFieldStaff: AttendanceRecord[];
  staffList: StaffMember[];
  settings: AppSettings;
}

export interface AttendanceSubmitPayload {
  latitude: number;
  longitude: number;
  accuracy: number;
  photoDataUrl: string;
  clientRequestId: string;
}

export interface SystemStatusResponse {
  backendMode: 'google_apps_script' | 'local_preview';
  needsAdminBootstrap: boolean;
  companyName: string;
  timeZone: string;
  sheetId: string;
  driveFolderId: string;
}
