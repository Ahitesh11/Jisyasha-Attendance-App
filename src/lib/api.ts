import type {
  AdminDashboardData,
  AttendanceRecord,
  AttendanceSubmitPayload,
  AuthSession,
  StaffDashboardData,
  StaffMember,
  SystemStatusResponse,
} from '../types/attendance';

// In-memory auth token only (never persisted to localStorage or sessionStorage)
let authToken = '';

export function setAuthToken(token: string) {
  authToken = token;
}

export function getAuthToken(): string {
  return authToken;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  let res: Response;
  try {
    res = await fetch(url, { ...options, headers });
  } catch {
    throw new Error('Network connection error. Check your internet and try again.');
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new Error(msg);
  }

  return data as T;
}

export function normalizePhotoEndpoint(photoUrl: string): string {
  if (!photoUrl) return '';
  if (photoUrl.startsWith('drive://')) {
    const fileId = photoUrl.slice('drive://'.length);
    return `/api/photos/${encodeURIComponent(fileId)}`;
  }
  if (photoUrl.startsWith('/api/photos/')) {
    return photoUrl;
  }
  return '';
}

export async function fetchAuthenticatedPhotoUrl(photoUrl: string): Promise<string> {
  const endpoint = normalizePhotoEndpoint(photoUrl);
  if (!endpoint) return '';
  const res = await fetch(endpoint, {
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  });
  if (!res.ok) {
    throw new Error('Unable to load photograph.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export const api = {
  getStatus: () => request<SystemStatusResponse>('/api/status'),

  bootstrapAdmin: (payload: {
    adminName: string;
    username: string;
    password: string;
    initialStaffPin?: string;
  }) =>
    request<AuthSession>('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (identifier: string, secret: string) =>
    request<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, secret }),
    }),

  getStaffDashboard: () => request<StaffDashboardData>('/api/staff/dashboard'),

  checkIn: (payload: AttendanceSubmitPayload) =>
    request<StaffDashboardData>('/api/attendance/check-in', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  checkOut: (payload: AttendanceSubmitPayload) =>
    request<StaffDashboardData>('/api/attendance/check-out', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAdminDashboard: (date?: string) => {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    return request<AdminDashboardData>(`/api/admin/dashboard${query}`);
  },

  createStaff: (payload: {
    employeeId: string;
    staffName: string;
    mobile: string;
    pin: string;
    department: string;
    designation: string;
  }) =>
    request<StaffMember>('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStaff: (
    employeeId: string,
    payload: {
      staffName?: string;
      mobile?: string;
      newPin?: string;
      department?: string;
      designation?: string;
      status?: 'Active' | 'Inactive';
    },
  ) =>
    request<StaffMember>(`/api/admin/staff/${encodeURIComponent(employeeId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};
