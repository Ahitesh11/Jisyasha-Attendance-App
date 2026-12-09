import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  KeyRound,
  LogOut,
  Map as MapIcon,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { downloadAttendanceCsv, downloadAttendancePdf } from '../lib/exportReports';
import type {
  AdminDashboardData,
  AttendanceRecord,
  AuthUser,
  StaffMember,
} from '../types/attendance';
import { AdminFieldMap } from './AdminFieldMap';
import { SecurePhoto } from './SecurePhoto';

interface AdminDashboardProps {
  user: AuthUser;
  onLogout: () => void;
}

type AdminTab = 'attendance' | 'map' | 'staff';

const adminNavigation = [
  { id: 'attendance', label: 'Attendance Log', icon: ClipboardList },
  { id: 'map', label: 'Field Map', icon: MapIcon },
  { id: 'staff', label: 'Staff Directory', icon: Users },
] as const;

function validateMapUrl(url: string): string {
  return url && url.startsWith('https://www.google.com/maps') ? url : '#';
}

export function AdminDashboard({ user, onLogout }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('attendance');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Attendance filters
  const [selectedDate, setSelectedDate] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Photo lightbox modal
  const [photoModal, setPhotoModal] = useState<{
    title: string;
    subtitle: string;
    photoUrl: string;
    mapLink: string;
  } | null>(null);

  // Create staff modal
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [newStaffForm, setNewStaffForm] = useState({
    employeeId: '',
    staffName: '',
    mobile: '',
    pin: '',
    department: 'Field Sales',
    designation: 'Field Executive',
  });
  const [savingStaff, setSavingStaff] = useState(false);

  // Reset PIN modal
  const [pinResetTarget, setPinResetTarget] = useState<StaffMember | null>(null);
  const [newPinValue, setNewPinValue] = useState('');

  const loadDashboard = useCallback(async (dateOverride?: string) => {
    setError('');
    try {
      const result = await api.getAdminDashboard(dateOverride);
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(selectedDate || undefined);
  }, [selectedDate, loadDashboard]);

  const filteredRecords = useMemo(() => {
    const list = data?.records || [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((rec) => {
      if (employeeFilter !== 'ALL' && rec.employeeId.toUpperCase() !== employeeFilter.trim().toUpperCase()) return false;
      if (statusFilter !== 'ALL' && rec.attendanceStatus !== statusFilter) return false;
      if (q) {
        const matchName = rec.staffName.toLowerCase().includes(q);
        const matchId = rec.employeeId.toLowerCase().includes(q);
        const matchDept = (rec.department || '').toLowerCase().includes(q);
        if (!matchName && !matchId && !matchDept) return false;
      }
      return true;
    });
  }, [data?.records, searchQuery, employeeFilter, statusFilter]);

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    setSavingStaff(true);
    setError('');
    try {
      await api.createStaff(newStaffForm);
      setShowAddStaff(false);
      setNewStaffForm({
        employeeId: '',
        staffName: '',
        mobile: '',
        pin: '',
        department: 'Field Sales',
        designation: 'Field Executive',
      });
      await loadDashboard(selectedDate || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create staff member.');
    } finally {
      setSavingStaff(false);
    }
  }

  async function handleToggleStaffStatus(member: StaffMember) {
    setError('');
    try {
      await api.updateStaff(member.employeeId, {
        status: member.status === 'Active' ? 'Inactive' : 'Active',
      });
      await loadDashboard(selectedDate || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update staff status.');
    }
  }

  async function handleResetPin(e: FormEvent) {
    e.preventDefault();
    if (!pinResetTarget) return;
    setError('');
    try {
      await api.updateStaff(pinResetTarget.employeeId, { newPin: newPinValue });
      setPinResetTarget(null);
      setNewPinValue('');
      await loadDashboard(selectedDate || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset PIN.');
    }
  }

  const reportPeriodLabel =
    selectedDate === 'ALL' ? 'All_Dates' : selectedDate || data?.serverDateIst || 'Today';

  return (
    <div className="min-h-dvh bg-[#FAFBFD]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 sm:px-6 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:px-8">
          <span className="row-start-1 min-w-0 truncate py-4 text-lg font-extrabold tracking-tight text-slate-900">
            {data?.settings.companyName || 'JIGYASHA'}
          </span>

          <nav aria-label="Admin navigation" className="col-span-2 row-start-2 grid grid-cols-3 gap-1 border-t border-slate-100 py-2 md:col-span-1 md:col-start-2 md:row-start-1 md:flex md:gap-2 md:border-0">
            {adminNavigation.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={'flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl px-1.5 text-center text-xs font-semibold transition-colors sm:flex-row sm:gap-2 sm:px-3 sm:text-sm ' +
                  (tab === id ? 'bg-[#e7efe9] text-[#1c4238]' : 'text-slate-600 hover:bg-slate-100')}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="col-start-2 row-start-1 flex min-h-11 items-center gap-2 justify-self-end rounded-xl px-3 text-sm font-semibold whitespace-nowrap text-slate-600 hover:bg-slate-100 md:col-start-3"
          >
            <LogOut aria-hidden="true" className="size-4 shrink-0" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-6 xl:px-8">
        {/* Contextual Workspace Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500">
              Admin Console · Signed in as {user.name} · Asia/Kolkata ({data?.serverDateIst || 'IST'})
            </p>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">
              {tab === 'attendance' && 'Daily Field Attendance Overview'}
              {tab === 'map' && 'Active Field Attendance Locations'}
              {tab === 'staff' && 'Field Staff Accounts'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => loadDashboard(selectedDate || undefined)}
              className="h-10 px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {tab === 'staff' && (
              <button
                type="button"
                onClick={() => setShowAddStaff(true)}
                className="h-10 px-4 rounded-xl bg-[#1AAEB8] hover:bg-[#14969F] text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add Staff</span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={() => setError('')} className="text-red-800 font-semibold">
              Dismiss
            </button>
          </div>
        )}

        {/* ====================================================================
         * TAB 1: ATTENDANCE OVERVIEW & 12-COLUMN TABLE
         * ================================================================== */}
        {tab === 'attendance' && (
          <div className="space-y-6">
            {/* 7 Required KPI Statistics in a clean hairline-bordered strip */}
            <section className="grid grid-cols-2 sm:grid-cols-4 2xl:grid-cols-7 gap-3">
              {[
                { label: 'Total Staff', value: data?.stats.totalStaff ?? 0, accent: 'text-slate-900' },
                { label: 'Present Today', value: data?.stats.presentToday ?? 0, accent: 'text-[#14B88A]' },
                { label: 'Not Checked In', value: data?.stats.notCheckedIn ?? 0, accent: 'text-slate-500' },
                { label: 'Checked In', value: data?.stats.checkedIn ?? 0, accent: 'text-[#1AAEB8]' },
                { label: 'Checked Out', value: data?.stats.checkedOut ?? 0, accent: 'text-[#14B88A]' },
                { label: 'Currently Working', value: data?.stats.currentlyWorking ?? 0, accent: 'text-[#F7941D]' },
                { label: 'Late Check-Ins', value: data?.stats.lateCheckIns ?? 0, accent: 'text-[#E58310]' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
                >
                  <p className="text-xs font-medium text-slate-500 truncate">{stat.label}</p>
                  <p className={`text-2xl font-bold font-mono tabular-nums mt-1.5 ${stat.accent}`}>
                    {stat.value}
                  </p>
                </div>
              ))}
            </section>

            {/* Filter & Report Export Bar */}
            <section className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 flex-1">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search staff name or ID..."
                    className="w-full h-11 sm:h-10 pl-9 pr-3 rounded-xl border border-slate-300 text-base sm:text-xs text-slate-900 bg-white"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={selectedDate === 'ALL' ? '' : selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value || 'ALL')}
                    aria-label="Filter by date"
                    className="flex-1 h-11 sm:h-10 px-3 rounded-xl border border-slate-300 text-base sm:text-xs font-mono text-slate-900 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedDate(selectedDate === 'ALL' ? data?.serverDateIst || selectedDate : 'ALL')
                    }
                    className={`h-11 sm:h-10 px-3 rounded-xl border text-xs font-semibold whitespace-nowrap ${
                      selectedDate === 'ALL'
                        ? 'bg-[#FFF3E0] border-[#F7941D] text-[#D97706]'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {selectedDate === 'ALL' ? 'Today' : 'All Dates'}
                  </button>
                </div>

                <select
                  value={employeeFilter}
                  onChange={(e) => setEmployeeFilter(e.target.value)}
                  aria-label="Filter by employee"
                  className="h-11 sm:h-10 px-3 rounded-xl border border-slate-300 text-base sm:text-xs text-slate-900 bg-white"
                >
                  <option value="ALL">All Employees</option>
                  {(data?.staffList || []).map((s) => (
                    <option key={s.employeeId} value={s.employeeId}>
                      {s.employeeId} · {s.staffName}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by attendance status"
                  className="h-11 sm:h-10 px-3 rounded-xl border border-slate-300 text-base sm:text-xs text-slate-900 bg-white"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="Present">Present</option>
                  <option value="Checked In">Checked In</option>
                  <option value="Late">Late</option>
                  <option value="Not Checked In">Not Checked In</option>
                  <option value="Absent">Absent</option>
                </select>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadAttendanceCsv(filteredRecords, reportPeriodLabel)}
                  className="h-11 sm:h-10 px-3.5 rounded-xl bg-[#14B88A] hover:bg-[#109F77] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Excel / CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadAttendancePdf(
                      filteredRecords,
                      reportPeriodLabel,
                      data?.settings.companyName || 'JIGYASHA',
                    )
                  }
                  className="h-11 sm:h-10 px-3.5 rounded-xl bg-[#F7941D] hover:bg-[#E58310] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  <span>Download PDF</span>
                </button>
              </div>
            </section>

            {/* 12-Column Staff Attendance Data Table */}
            <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[1160px]">
                  <thead>
                    <tr className="bg-[#FFF8EF] border-b border-orange-100 text-[11px] font-bold text-slate-700">
                      <th className="py-3 px-3.5">S.No.</th>
                      <th className="py-3 px-3.5">Staff Name</th>
                      <th className="py-3 px-3.5">Employee ID</th>
                      <th className="py-3 px-3.5">Date</th>
                      <th className="py-3 px-3.5">IN Time</th>
                      <th className="py-3 px-3.5">IN Photo</th>
                      <th className="py-3 px-3.5">IN Location</th>
                      <th className="py-3 px-3.5">OUT Time</th>
                      <th className="py-3 px-3.5">OUT Photo</th>
                      <th className="py-3 px-3.5">OUT Location</th>
                      <th className="py-3 px-3.5">Working Hours</th>
                      <th className="py-3 px-3.5">Attendance Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {loading ? (
                      <tr>
                        <td colSpan={12} className="p-8 text-center text-slate-500">
                          Loading attendance records...
                        </td>
                      </tr>
                    ) : filteredRecords.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="p-10 text-center text-slate-500">
                          No attendance records match the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredRecords.map((rec, index) => (
                        <tr
                          key={`${rec.recordId}-${index}`}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3 px-3.5 font-mono tabular-nums text-slate-500">
                            {index + 1}
                          </td>
                          <td className="py-3 px-3.5">
                            <p className="font-semibold text-slate-900">{rec.staffName}</p>
                            {rec.department && (
                              <p className="text-[11px] text-slate-500">{rec.department}</p>
                            )}
                          </td>
                          <td className="py-3 px-3.5 font-mono font-medium text-slate-700">
                            {rec.employeeId}
                          </td>
                          <td className="py-3 px-3.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {rec.attendanceDate}
                          </td>
                          <td className="py-3 px-3.5 font-mono tabular-nums font-semibold text-slate-900">
                            {rec.inTime || '--'}
                          </td>
                          <td className="py-3 px-3.5">
                            {rec.inPhotoUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPhotoModal({
                                    title: `${rec.staffName} — Check-In Photo`,
                                    subtitle: `${rec.employeeId} · ${rec.attendanceDate} · ${rec.inTime} IST`,
                                    photoUrl: rec.inPhotoUrl,
                                    mapLink: rec.inMapLink,
                                  })
                                }
                                className="block rounded-lg overflow-hidden border border-slate-200 hover:border-[#F7941D] transition-colors"
                              >
                                <SecurePhoto
                                  photoUrl={rec.inPhotoUrl}
                                  alt={`${rec.staffName} IN`}
                                  className="w-10 h-10 object-cover"
                                />
                              </button>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            {rec.inMapLink ? (
                              <a
                                href={validateMapUrl(rec.inMapLink)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#F7941D] font-semibold hover:underline whitespace-nowrap"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span>View Map</span>
                                {rec.inAccuracy ? (
                                  <span className="text-[11px] font-mono text-slate-500 font-normal">
                                    ±{rec.inAccuracy}m
                                  </span>
                                ) : null}
                              </a>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 font-mono tabular-nums font-semibold text-slate-900">
                            {rec.outTime || '--'}
                          </td>
                          <td className="py-3 px-3.5">
                            {rec.outPhotoUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPhotoModal({
                                    title: `${rec.staffName} — Check-Out Photo`,
                                    subtitle: `${rec.employeeId} · ${rec.attendanceDate} · ${rec.outTime} IST`,
                                    photoUrl: rec.outPhotoUrl,
                                    mapLink: rec.outMapLink,
                                  })
                                }
                                className="block rounded-lg overflow-hidden border border-slate-200 hover:border-[#1AAEB8] transition-colors"
                              >
                                <SecurePhoto
                                  photoUrl={rec.outPhotoUrl}
                                  alt={`${rec.staffName} OUT`}
                                  className="w-10 h-10 object-cover"
                                />
                              </button>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            {rec.outMapLink ? (
                              <a
                                href={validateMapUrl(rec.outMapLink)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#1AAEB8] font-semibold hover:underline whitespace-nowrap"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span>View Map</span>
                                {rec.outAccuracy ? (
                                  <span className="text-[11px] font-mono text-slate-500 font-normal">
                                    ±{rec.outAccuracy}m
                                  </span>
                                ) : null}
                              </a>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 font-mono tabular-nums font-medium text-slate-800 whitespace-nowrap">
                            {rec.workingHours || '--'}
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                rec.attendanceStatus === 'Present'
                                  ? 'text-[#14B88A]'
                                  : rec.attendanceStatus === 'Checked In'
                                    ? 'text-[#1AAEB8]'
                                    : rec.attendanceStatus === 'Late'
                                      ? 'text-[#F7941D]'
                                      : rec.attendanceStatus === 'Absent'
                                        ? 'text-red-600'
                                        : 'text-slate-500'
                              }`}
                            >
                              {rec.attendanceStatus}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* ====================================================================
         * TAB 2: FIELD ATTENDANCE MAP
         * ================================================================== */}
        {tab === 'map' && <AdminFieldMap activeStaff={data?.activeFieldStaff || []} />}

        {/* ====================================================================
         * TAB 3: STAFF MANAGEMENT DIRECTORY
         * ================================================================== */}
        {tab === 'staff' && (
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="bg-[#FFF8EF] border-b border-orange-100 text-[11px] font-bold text-slate-700">
                    <th className="py-3 px-4">Employee ID</th>
                    <th className="py-3 px-4">Staff Name</th>
                    <th className="py-3 px-4">Mobile</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Designation</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Created Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(data?.staffList || []).map((member) => (
                    <tr key={member.employeeId} className="hover:bg-slate-50/80">
                      <td className="py-3.5 px-4 font-mono font-semibold text-slate-900">
                        {member.employeeId}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900">
                        {member.staffName}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600">
                        {member.mobile || '--'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">{member.department}</td>
                      <td className="py-3.5 px-4 text-slate-600">{member.designation}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-semibold ${
                            member.status === 'Active' ? 'text-[#14B88A]' : 'text-slate-400'
                          }`}
                        >
                          {member.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-500">
                        {member.createdDate}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setPinResetTarget(member);
                            setNewPinValue('');
                          }}
                          className="inline-flex items-center gap-1 text-[#F7941D] font-semibold hover:underline"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Reset PIN</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStaffStatus(member)}
                          className="text-slate-600 hover:text-slate-900 font-semibold"
                        >
                          {member.status === 'Active' ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

      </main>

      {/* ====================================================================
       * MODALS: PHOTO LIGHTBOX, ADD STAFF, RESET PIN
       * ================================================================== */}
      {photoModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPhotoModal(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full overflow-hidden border border-slate-200 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{photoModal.title}</h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                  {photoModal.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoModal(null)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-50">
              <SecurePhoto
                photoUrl={photoModal.photoUrl}
                alt={photoModal.title}
                className="w-full max-h-[420px] object-contain rounded-2xl bg-white"
              />
            </div>
            {photoModal.mapLink && (
              <div className="px-5 py-3.5 border-t border-slate-100 flex justify-end">
                <a
                  href={validateMapUrl(photoModal.mapLink)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F7941D] hover:underline"
                >
                  <MapPin className="w-4 h-4" />
                  <span>Open Recorded Location in Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {showAddStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateStaff}
            className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Create Field Staff Account</h3>
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Employee ID
                </label>
                <input
                  type="text"
                  required
                  value={newStaffForm.employeeId}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, employeeId: e.target.value })}
                  placeholder="JIG021"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Initial PIN (4+ digits)
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  inputMode="numeric"
                  value={newStaffForm.pin}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, pin: e.target.value })}
                  placeholder="Enter PIN"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={newStaffForm.staffName}
                onChange={(e) => setNewStaffForm({ ...newStaffForm, staffName: e.target.value })}
                placeholder="e.g. Amit Verma"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile</label>
                <input
                  type="text"
                  value={newStaffForm.mobile}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, mobile: e.target.value })}
                  placeholder="+91 98100 00000"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Department
                </label>
                <input
                  type="text"
                  value={newStaffForm.department}
                  onChange={(e) => setNewStaffForm({ ...newStaffForm, department: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Designation</label>
              <input
                type="text"
                value={newStaffForm.designation}
                onChange={(e) => setNewStaffForm({ ...newStaffForm, designation: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                className="h-10 px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStaff}
                className="h-10 px-4 rounded-xl bg-[#1AAEB8] hover:bg-[#14969F] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{savingStaff ? 'Creating...' : 'Create Staff Account'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {pinResetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPin}
            className="bg-white rounded-3xl max-w-sm w-full p-6 border border-slate-200 shadow-xl space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">Reset Staff PIN</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {pinResetTarget.staffName} ({pinResetTarget.employeeId})
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New PIN (minimum 4 digits)
              </label>
              <input
                type="password"
                required
                minLength={4}
                inputMode="numeric"
                value={newPinValue}
                onChange={(e) => setNewPinValue(e.target.value)}
                placeholder="Enter new PIN"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPinResetTarget(null)}
                className="h-10 px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-[#F7941D] hover:bg-[#E58310] text-white text-xs font-semibold transition-colors"
              >
                Update PIN
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
