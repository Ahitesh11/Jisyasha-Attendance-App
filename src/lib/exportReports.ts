import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AttendanceRecord } from '../types/attendance';

/**
 * Neutralize Excel/CSV formula injection characters (=, +, -, @, tab, carriage return).
 */
function safeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function downloadAttendanceCsv(records: AttendanceRecord[], reportLabel: string) {
  const headers = [
    'S.No.',
    'Staff Name',
    'Employee ID',
    'Department',
    'Date',
    'IN Time (IST)',
    'IN Latitude',
    'IN Longitude',
    'IN Accuracy (m)',
    'IN Google Maps Link',
    'OUT Time (IST)',
    'OUT Latitude',
    'OUT Longitude',
    'OUT Accuracy (m)',
    'OUT Google Maps Link',
    'Working Hours',
    'Attendance Status',
  ];

  const rows = records.map((r, index) => [
    index + 1,
    r.staffName,
    r.employeeId,
    r.department || '',
    r.attendanceDate,
    r.inTime || '--',
    r.inLatitude ?? '',
    r.inLongitude ?? '',
    r.inAccuracy ?? '',
    r.inMapLink || '',
    r.outTime || '--',
    r.outLatitude ?? '',
    r.outLongitude ?? '',
    r.outAccuracy ?? '',
    r.outMapLink || '',
    r.workingHours || '--',
    r.attendanceStatus,
  ]);

  // UTF-8 BOM ensures Microsoft Excel opens Indian names and symbols cleanly
  const csvContent =
    '\uFEFF' +
    [headers, ...rows]
      .map((line) => line.map(safeCsvCell).join(','))
      .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `JIGYASHA_Attendance_${reportLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadAttendancePdf(records: AttendanceRecord[], reportLabel: string, companyName = 'JIGYASHA') {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(`${companyName} — Field Staff Attendance Report`, 40, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Period: ${reportLabel}   |   Time Zone: Asia/Kolkata (IST)   |   Total Records: ${records.length}`, 40, 60);

  const tableRows = records.map((r, i) => [
    String(i + 1),
    r.staffName,
    r.employeeId,
    r.attendanceDate,
    r.inTime || '--',
    r.inLatitude !== null && r.inLongitude !== null
      ? `${r.inLatitude.toFixed(4)}, ${r.inLongitude.toFixed(4)}`
      : '--',
    r.outTime || '--',
    r.outLatitude !== null && r.outLongitude !== null
      ? `${r.outLatitude.toFixed(4)}, ${r.outLongitude.toFixed(4)}`
      : '--',
    r.workingHours || '--',
    r.attendanceStatus,
  ]);

  autoTable(doc, {
    startY: 76,
    head: [[
      'S.No.',
      'Staff Name',
      'Employee ID',
      'Date',
      'IN Time',
      'IN Coordinates',
      'OUT Time',
      'OUT Coordinates',
      'Working Hrs',
      'Status',
    ]],
    body: tableRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [2, 132, 199],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 40, right: 40 },
  });

  doc.save(`JIGYASHA_Attendance_${reportLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}
