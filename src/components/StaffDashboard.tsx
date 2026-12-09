import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  CalendarCheck,
  CalendarDays,
  CalendarX,
  Check,
  ChevronRight,
  Clock,
  ExternalLink,
  LogOut,
  MapPin,
  RefreshCw,
  Timer,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AttendanceRecord, AuthUser, StaffDashboardData } from '../types/attendance';
import { AttendanceCaptureFlow } from './AttendanceCaptureFlow';
import { SecurePhoto } from './SecurePhoto';

interface StaffDashboardProps {
  user: AuthUser;
  onLogout: () => void;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function formatReadableDate(isoDate: string): string {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(Date.UTC(y, m - 1, d, 6, 0, 0));
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

function formatShortTime(hms: string): string {
  if (!hms) return '--:--';
  return hms.slice(0, 5);
}

function getLiveIstClock(): { hm: string; hms: string } {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const hms = fmt.format(now);
  return { hm: hms.slice(0, 5), hms };
}

function computeLiveElapsedMinutes(inTimeHms: string, outTimeHms: string, currentHms: string): number {
  if (!inTimeHms) return 0;
  const endStr = outTimeHms || currentHms;
  const [sh, sm] = inTimeHms.split(':').map(Number);
  const [eh, em] = endStr.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(eh)) return 0;
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

function validateMapUrl(url: string): string {
  return url && url.startsWith('https://www.google.com/maps') ? url : '#';
}

/**
 * Circular Orange Working Duration Ring matching Screen 4 of the attached design.
 */
function WorkingDurationRing({
  elapsedMinutes,
  targetMinutes = 540,
  label,
}: {
  elapsedMinutes: number;
  targetMinutes?: number;
  label: string;
}) {
  const radius = 66;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.min(1, Math.max(0.08, elapsedMinutes / targetMinutes));
  const strokeDashoffset = circumference * (1 - ratio);
  const hours = Math.floor(elapsedMinutes / 60);
  const mins = elapsedMinutes % 60;

  return (
    <div className="flex flex-col items-center">
      <p className="text-sm font-medium text-slate-600 mb-5">{label}</p>
      <div className="relative w-48 h-48 rounded-full bg-white shadow-[0_10px_32px_rgba(15,23,42,0.08)] flex items-center justify-center p-2">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 160 160">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="#F1F3F6"
            strokeWidth="9"
          />
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="#F7941D"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className="transition-all duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <Clock className="w-5 h-5 text-slate-700 mb-1" />
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight">
            {String(hours).padStart(2, '0')} : {String(mins).padStart(2, '0')}
          </div>
          <div className="flex items-center gap-4 text-[11px] text-slate-400 mt-0.5">
            <span>Hours</span>
            <span>Minutes</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StaffDashboard({ user, onLogout }: StaffDashboardProps) {
  const [data, setData] = useState<StaffDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [captureMode, setCaptureMode] = useState<'IN' | 'OUT' | null>(null);
  const [detailRecord, setDetailRecord] = useState<AttendanceRecord | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [clock, setClock] = useState(() => getLiveIstClock());

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const result = await api.getStaffDashboard();
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const timer = setInterval(() => setClock(getLiveIstClock()), 15000);
    return () => clearInterval(timer);
  }, []);

  const today = data?.todayRecord || null;
  const hasCheckedIn = Boolean(today?.inTime);
  const hasCheckedOut = Boolean(today?.outTime);

  const todayElapsedMinutes = useMemo(() => {
    if (!today?.inTime) return 0;
    if (today.outTime && today.workingMinutes > 0) return today.workingMinutes;
    return computeLiveElapsedMinutes(today.inTime, today.outTime, clock.hms);
  }, [today, clock.hms]);

  const firstName = user.name.split(' ')[0] || user.name;
  const visibleHistory = showAllHistory ? data?.history || [] : (data?.history || []).slice(0, 6);

  if (captureMode) {
    return (
      <AttendanceCaptureFlow
        mode={captureMode}
        user={user}
        onCancel={() => setCaptureMode(null)}
        onSuccess={(updated) => {
          setData(updated);
          setCaptureMode(null);
        }}
      />
    );
  }

  /* ============================================================================
   * SCREEN 4: DAILY ATTENDANCE DETAIL & ORANGE WORKING DURATION RING
   * ========================================================================== */
  if (detailRecord) {
    const detailMinutes =
      detailRecord.workingMinutes > 0
        ? detailRecord.workingMinutes
        : computeLiveElapsedMinutes(detailRecord.inTime, detailRecord.outTime, clock.hms);

    return (
      <div className="min-h-[100dvh] bg-white sm:bg-[#FAFAFC] pb-safe">
        <div className="max-w-2xl mx-auto bg-white min-h-[100dvh] sm:min-h-0 sm:my-6 sm:rounded-[28px] sm:shadow-[0_10px_35px_rgba(15,23,42,0.06)] sm:border sm:border-slate-100 overflow-hidden">
          {/* Header matching Screen 4 */}
          <div className="px-5 pt-5 pt-safe pb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setDetailRecord(null)}
                aria-label="Back to home"
                className="w-11 h-11 rounded-full bg-[#F3F4F6] hover:bg-slate-200 flex items-center justify-center text-slate-800 shrink-0 transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base font-bold text-slate-900 truncate">Hello, {firstName}</h1>
                <p className="text-xs text-slate-500 truncate">
                  {data?.settings.companyName || 'JIGYASHA'} · {user.department || 'Field Operations'}
                </p>
              </div>
            </div>
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#FFAE42] to-[#F7941D] text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
              {getInitials(user.name)}
            </div>
          </div>

          <div className="px-5 pb-8 space-y-6">
            {/* Right-aligned Date matching Screen 4 */}
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-mono">{detailRecord.recordId}</span>
              <span className="font-medium text-slate-500">
                {formatReadableDate(detailRecord.attendanceDate)}
              </span>
            </div>

            {/* Side-by-Side Mint Emerald Check-In & Gray/Teal Check-Out Time Cards */}
            <div className="grid grid-cols-2 gap-3.5">
              <div
                className={`rounded-2xl py-4 px-3 text-center ${
                  detailRecord.inTime
                    ? 'bg-[#14B88A] text-white shadow-sm shadow-[#14B88A]/20'
                    : 'bg-[#ECEFF2] text-slate-400'
                }`}
              >
                <Clock className="w-4 h-4 mx-auto opacity-90" />
                <p className="text-[11px] font-medium mt-1.5 opacity-95">Check-In Time</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {detailRecord.inTime
                    ? `${detailRecord.inTime.slice(0, 2)} : ${detailRecord.inTime.slice(3, 5)}`
                    : '-- : --'}
                </p>
              </div>

              <div
                className={`rounded-2xl py-4 px-3 text-center ${
                  detailRecord.outTime
                    ? 'bg-[#1AAEB8] text-white shadow-sm shadow-[#1AAEB8]/20'
                    : 'bg-[#ECEFF2] text-slate-400'
                }`}
              >
                <Clock className="w-4 h-4 mx-auto opacity-90" />
                <p className="text-[11px] font-medium mt-1.5 opacity-95">Check-Out Time</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {detailRecord.outTime
                    ? `${detailRecord.outTime.slice(0, 2)} : ${detailRecord.outTime.slice(3, 5)}`
                    : '-- : --'}
                </p>
              </div>
            </div>

            {/* Working Hours Schedule Card matching Screen 4 */}
            <div>
              <h2 className="text-sm font-bold text-slate-800 mb-2.5">Working Hours</h2>
              <div className="grid grid-cols-2 divide-x divide-slate-200/80 rounded-2xl bg-[#F5F6F8] py-3.5">
                <div className="px-3 text-center">
                  <Briefcase className="w-4 h-4 text-[#F7941D] mx-auto mb-1" />
                  <p className="text-xs font-mono font-semibold text-slate-800 tabular-nums">
                    {data?.settings.workingStartTime || '09:00'} – {data?.settings.attendanceCutoffTime || '18:00'} IST
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Mon – Sat</p>
                </div>
                <div className="px-3 text-center">
                  <Briefcase className="w-4 h-4 text-[#F7941D] mx-auto mb-1" />
                  <p className="text-xs font-mono font-semibold text-slate-800 tabular-nums">
                    Late After {data?.settings.lateAfterTime || '09:30'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{detailRecord.attendanceStatus}</p>
                </div>
              </div>
            </div>

            {/* Centerpiece Orange Duration Ring matching Screen 4 */}
            <div className="py-3">
              <WorkingDurationRing
                elapsedMinutes={detailMinutes}
                label={detailRecord.outTime ? 'Total Working Duration' : 'Working Duration'}
              />
            </div>

            {/* Captured Verification Photos & Maps */}
            <div className="pt-2 border-t border-slate-100">
              <h2 className="text-sm font-bold text-slate-800 mb-3">Captured Photos & Locations</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="rounded-2xl border border-slate-100 bg-[#FAFAFC] p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#14B88A]">Check-In</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {detailRecord.inTime || '--'}
                    </span>
                  </div>
                  <SecurePhoto
                    photoUrl={detailRecord.inPhotoUrl}
                    alt="Check-In photograph"
                    fallbackLabel="No IN photo"
                    className="w-full h-40 object-cover rounded-xl"
                  />
                  {detailRecord.inLatitude !== null && detailRecord.inLongitude !== null && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono tabular-nums text-slate-500">
                        {detailRecord.inLatitude.toFixed(4)}, {detailRecord.inLongitude.toFixed(4)}
                      </span>
                      <a
                        href={validateMapUrl(detailRecord.inMapLink)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#F7941D] hover:underline"
                      >
                        <span>Maps</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-100 bg-[#FAFAFC] p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#1AAEB8]">Check-Out</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {detailRecord.outTime || 'Pending'}
                    </span>
                  </div>
                  <SecurePhoto
                    photoUrl={detailRecord.outPhotoUrl}
                    alt="Check-Out photograph"
                    fallbackLabel="Not checked out yet"
                    className="w-full h-40 object-cover rounded-xl"
                  />
                  {detailRecord.outLatitude !== null && detailRecord.outLongitude !== null && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono tabular-nums text-slate-500">
                        {detailRecord.outLatitude.toFixed(4)}, {detailRecord.outLongitude.toFixed(4)}
                      </span>
                      <a
                        href={validateMapUrl(detailRecord.outMapLink)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#F7941D] hover:underline"
                      >
                        <span>Maps</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ============================================================================
   * SCREEN 1: MOBILE-FIRST HOME DASHBOARD (EXACT ORANGE + TEAL + WHITE DESIGN)
   * ========================================================================== */
  const totalMonthHours = Math.floor((data?.monthlySummary.totalMinutes || 0) / 60);

  return (
    <div className="min-h-[100dvh] bg-white lg:bg-[#FAFAFC] pb-safe">
      {/* Warm Orange Layered Curved Wave Header matching Screen 1 */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#FFBE5C] via-[#F99721] to-[#F3820C] text-white">
        {/* Organic soft wave shapes echoing Screen 1 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -left-16 w-72 h-72 rounded-full bg-[#FFD285]/35"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-12 w-72 h-72 rounded-full bg-[#E06D00]/25"
        />

        <div className="relative z-10 max-w-5xl mx-auto px-5 pt-6 pt-safe pb-24 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate">
              Hello, {firstName}
            </h1>
            <p className="text-xs sm:text-sm text-orange-50/95 mt-0.5 truncate">
              {data?.settings.companyName || 'JIGYASHA'} · {user.department || 'Field Staff'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadDashboard}
              aria-label="Refresh attendance"
              className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="w-10 h-10 sm:w-auto sm:px-3.5 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
            <div className="w-11 h-11 rounded-full bg-white text-[#F3820C] font-bold text-sm flex items-center justify-center border-2 border-white/80 shadow-xs">
              {getInitials(user.name)}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content overlapping Orange Header just like Screen 1 */}
      <main className="relative z-20 -mt-16 max-w-5xl mx-auto px-4 sm:px-6 pb-8">
        {error && (
          <div className="mb-4 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={loadDashboard}
              className="font-bold underline whitespace-nowrap"
            >
              Retry
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT / MOBILE PRIMARY: Floating White Attendance Card + Working Hours */}
          <div className="lg:col-span-5 space-y-6">
            {/* Overlapping White Card matching Screen 1 */}
            <section className="bg-white rounded-[22px] shadow-[0_8px_28px_rgba(15,23,42,0.08)] border border-slate-100 p-5">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <span className="text-xs text-slate-400 font-medium">
                  {data ? formatReadableDate(data.serverDateIst) : 'Loading date...'}
                </span>
                <span className="text-xs font-semibold font-mono tabular-nums text-slate-500">
                  {clock.hm}
                </span>
              </div>

              {/* Check-In (Orange Check) & Check-Out (Neutral/Teal Check) Row */}
              <div className="grid grid-cols-2 gap-3 py-5">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      hasCheckedIn
                        ? 'bg-[#FFF3E0] text-[#F7941D]'
                        : 'bg-[#F3F4F6] text-slate-300'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center ${
                        hasCheckedIn ? 'bg-[#F7941D] text-white' : 'bg-slate-300 text-white'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 font-medium">Check-In</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-slate-800 leading-tight mt-0.5">
                      {formatShortTime(today?.inTime || '')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      hasCheckedOut
                        ? 'bg-[#E6F8F8] text-[#1AAEB8]'
                        : 'bg-[#F3F4F6] text-slate-300'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center ${
                        hasCheckedOut ? 'bg-[#1AAEB8] text-white' : 'bg-slate-300 text-white'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400 font-medium">Check-Out</p>
                    <p
                      className={`text-xl font-bold font-mono tabular-nums leading-tight mt-0.5 ${
                        hasCheckedOut ? 'text-slate-800' : 'text-slate-300'
                      }`}
                    >
                      {formatShortTime(today?.outTime || '')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Signature Teal Full-Width Primary Action Button matching Screen 1 */}
              {!hasCheckedIn ? (
                <button
                  type="button"
                  onClick={() => setCaptureMode('IN')}
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-[#1AAEB8] hover:bg-[#14969F] active:scale-[0.98] text-white font-bold text-sm tracking-wide shadow-md shadow-[#1AAEB8]/30 transition-all disabled:opacity-60"
                >
                  CHECK IN
                </button>
              ) : !hasCheckedOut ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setCaptureMode('OUT')}
                    className="w-full h-12 rounded-xl bg-[#1AAEB8] hover:bg-[#14969F] active:scale-[0.98] text-white font-bold text-sm tracking-wide shadow-md shadow-[#1AAEB8]/30 transition-all"
                  >
                    CHECK OUT
                  </button>
                  <button
                    type="button"
                    onClick={() => today && setDetailRecord(today)}
                    className="w-full h-10 rounded-xl bg-[#FFF6EB] hover:bg-[#FFECD4] text-[#D97706] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Timer className="w-4 h-4" />
                    <span>View Working Duration ({Math.floor(todayElapsedMinutes / 60)}h {todayElapsedMinutes % 60}m)</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="w-full py-3 px-4 rounded-xl bg-[#E6F8F2] text-[#0E8E69] text-xs font-bold flex items-center justify-between">
                    <span>Attendance Completed</span>
                    <span className="font-mono tabular-nums">{today?.workingHours}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => today && setDetailRecord(today)}
                    className="w-full h-10 rounded-xl bg-[#F5F6F8] hover:bg-slate-200/70 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                  >
                    <span>View Today&apos;s Details</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </section>

            {/* Desktop Duration Ring Card (on mobile, accessible via Today's Details / Screen 4) */}
            {hasCheckedIn && (
              <section className="hidden lg:block bg-white rounded-3xl border border-slate-100 shadow-[0_6px_24px_rgba(15,23,42,0.05)] p-6">
                <WorkingDurationRing
                  elapsedMinutes={todayElapsedMinutes}
                  label={hasCheckedOut ? "Today's Total Working Duration" : 'Working Duration'}
                />
              </section>
            )}
          </div>

          {/* RIGHT / MOBILE SCROLL: Monthly Recap 4 Tiles + Working Hours + History */}
          <div className="lg:col-span-7 space-y-6">
            {/* Monthly Recap matching Screen 1's 4 elevated white tiles with soft corner counters */}
            <section>
              <div className="px-0.5 mb-3">
                <h2 className="text-[15px] font-bold text-slate-800">Your Attendance Summary</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {data?.monthlySummary.monthLabel || 'This Month'}
                </p>
              </div>

              <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5">
                {[
                  {
                    label: 'Present',
                    count: data?.monthlySummary.presentDays ?? 0,
                    icon: CalendarCheck,
                    iconBg: 'bg-[#FFF3E0] text-[#F7941D]',
                  },
                  {
                    label: 'Absent',
                    count: data?.monthlySummary.absentDays ?? 0,
                    icon: CalendarX,
                    iconBg: 'bg-[#FEE2E2] text-[#EF4444]',
                  },
                  {
                    label: 'Late',
                    count: data?.monthlySummary.lateDays ?? 0,
                    icon: Clock,
                    iconBg: 'bg-[#FEF3C7] text-[#D97706]',
                  },
                  {
                    label: 'Hours',
                    count: `${totalMonthHours}h`,
                    icon: Timer,
                    iconBg: 'bg-[#E0F7FA] text-[#1AAEB8]',
                  },
                ].map((tile) => {
                  const Icon = tile.icon;
                  return (
                    <div
                      key={tile.label}
                      className="relative bg-white rounded-2xl border border-slate-100 shadow-[0_4px_16px_rgba(15,23,42,0.06)] px-2 py-3.5 text-center"
                    >
                      <span className="absolute top-1.5 right-1.5 min-w-[22px] h-5 px-1.5 rounded-full bg-[#D9F3FA] text-[#118C9E] text-[10px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                        {tile.count}
                      </span>
                      <div
                        className={`w-10 h-10 rounded-xl mx-auto mt-1 flex items-center justify-center ${tile.iconBg}`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <p className="text-[11px] font-medium text-slate-500 mt-2 truncate">
                        {tile.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Working Hours Schedule Card matching Screen 1 */}
            <section>
              <h2 className="text-[15px] font-bold text-slate-800 mb-3 px-0.5">Working Hours</h2>
              <div className="grid grid-cols-2 divide-x divide-slate-200/70 bg-[#F5F6F8] rounded-2xl py-4">
                <div className="px-3 text-center">
                  <Briefcase className="w-4 h-4 text-[#F7941D] mx-auto mb-1.5" />
                  <p className="text-xs font-mono font-semibold text-slate-700 tabular-nums">
                    {data?.settings.workingStartTime || '09:00'} – {data?.settings.attendanceCutoffTime || '18:00'} IST
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Mon – Sat</p>
                </div>
                <div className="px-3 text-center">
                  <Briefcase className="w-4 h-4 text-[#F7941D] mx-auto mb-1.5" />
                  <p className="text-xs font-mono font-semibold text-slate-700 tabular-nums">
                    After {data?.settings.lateAfterTime || '09:30'} IST
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Late Mark</p>
                </div>
              </div>
            </section>

            {/* Attendance History matching Screen 1 bottom with Orange "View All" */}
            <section>
              <div className="flex items-center justify-between px-0.5 mb-3">
                <h2 className="text-[15px] font-bold text-slate-800">Attendance History</h2>
                {(data?.history.length || 0) > 6 && (
                  <button
                    type="button"
                    onClick={() => setShowAllHistory((v) => !v)}
                    className="text-xs font-bold text-[#F7941D] hover:text-[#E07B0A] whitespace-nowrap"
                  >
                    {showAllHistory ? 'Show Less' : 'View All'}
                  </button>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-100 shadow-[0_4px_18px_rgba(15,23,42,0.05)] divide-y divide-slate-100 overflow-hidden">
                {loading ? (
                  <div className="p-5 space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                    ))}
                  </div>
                ) : visibleHistory.length === 0 ? (
                  <div className="p-8 text-center">
                    <CalendarDays className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">No attendance history yet</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Tap Check In above to record today&apos;s shift.
                    </p>
                  </div>
                ) : (
                  visibleHistory.map((rec) => (
                    <button
                      key={rec.recordId}
                      type="button"
                      onClick={() => setDetailRecord(rec)}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FFFBF5] active:bg-[#FFF3E0]/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            rec.attendanceStatus === 'Late'
                              ? 'bg-[#FFF3E0] text-[#F7941D]'
                              : rec.outTime
                                ? 'bg-[#E6F8F2] text-[#14B88A]'
                                : 'bg-[#E0F7FA] text-[#1AAEB8]'
                          }`}
                        >
                          <MapPin className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-800 truncate">
                            {formatReadableDate(rec.attendanceDate)}
                          </p>
                          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                            IN {formatShortTime(rec.inTime)} · OUT {formatShortTime(rec.outTime)}
                            {rec.workingHours ? ` · ${rec.workingHours}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-xs font-semibold ${
                            rec.attendanceStatus === 'Late'
                              ? 'text-[#F7941D]'
                              : rec.attendanceStatus === 'Present'
                                ? 'text-[#14B88A]'
                                : 'text-[#1AAEB8]'
                          }`}
                        >
                          {rec.attendanceStatus}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-300" />
                      </div>
                    </button>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
