import { useMemo, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import { Clock, ExternalLink, Info, MapPin, User } from 'lucide-react';
import type { AttendanceRecord } from '../types/attendance';
import { SecurePhoto } from './SecurePhoto';

interface AdminFieldMapProps {
  activeStaff: AttendanceRecord[];
}

function validateMapUrl(url: string): string {
  return url && url.startsWith('https://www.google.com/maps') ? url : '#';
}

function StaffMapMarker({
  record,
  isSelected,
  onSelect,
  onClose,
}: {
  record: AttendanceRecord;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  if (record.inLatitude === null || record.inLongitude === null) return null;
  const position = { lat: record.inLatitude, lng: record.inLongitude };
  const isLate = record.attendanceStatus === 'Late';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={position}
        onClick={onSelect}
        title={`${record.staffName} (${record.employeeId})`}
      >
        <Pin
          background={isLate ? '#F7941D' : '#14B88A'}
          borderColor="#ffffff"
          glyphColor="#ffffff"
          scale={isSelected ? 1.3 : 1.1}
        >
          <User className="w-3.5 h-3.5 text-white" />
        </Pin>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={270} onCloseClick={onClose}>
          <div className="p-1 text-slate-900 font-sans">
            <div className="flex items-start gap-2.5">
              <SecurePhoto
                photoUrl={record.inPhotoUrl}
                alt={`${record.staffName} check-in`}
                className="w-14 h-16 rounded-lg object-cover shrink-0 border border-slate-200"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 leading-tight">{record.staffName}</p>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{record.employeeId}</p>
                <p className="text-xs text-slate-700 mt-1.5 font-mono tabular-nums">
                  IN: {record.inTime} IST
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Status: {record.attendanceStatus}
                </p>
              </div>
            </div>
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
              <span className="font-mono tabular-nums text-[11px] text-slate-600">
                {record.inLatitude.toFixed(4)}, {record.inLongitude.toFixed(4)}
                {record.inAccuracy ? ` (±${record.inAccuracy}m)` : ''}
              </span>
              <a
                href={validateMapUrl(record.inMapLink)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#F7941D] hover:underline whitespace-nowrap"
              >
                <span>Open Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function AdminFieldMap({ activeStaff }: AdminFieldMapProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    activeStaff[0]?.recordId || null,
  );
  const hasMapsKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

  const mappableStaff = useMemo(
    () => activeStaff.filter((s) => s.inLatitude !== null && s.inLongitude !== null),
    [activeStaff],
  );

  const selectedRecord = useMemo(
    () => mappableStaff.find((s) => s.recordId === selectedId) || mappableStaff[0] || null,
    [mappableStaff, selectedId],
  );

  const mapCenter = useMemo(() => {
    if (selectedRecord && selectedRecord.inLatitude !== null && selectedRecord.inLongitude !== null) {
      return { lat: selectedRecord.inLatitude, lng: selectedRecord.inLongitude };
    }
    return { lat: 28.6139, lng: 77.209 };
  }, [selectedRecord]);

  return (
    <div className="space-y-4">
      {/* Explicit Attendance Location Disclosure per Section 6 */}
      <div className="rounded-2xl bg-[#FFF8EF] border border-orange-200/80 px-4 py-3 flex items-start gap-3">
        <Info className="w-4 h-4 text-[#F7941D] shrink-0 mt-0.5" />
        <p className="text-xs text-slate-800 leading-relaxed">
          <strong className="font-semibold text-slate-900">Recorded Check-In Attendance Map:</strong> Shows the
          verified GPS coordinates captured when employees marked Check-In today and have not yet
          marked Check-Out. This view reflects recorded attendance locations, not continuous
          background tracking.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Interactive Google Map Viewport */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs h-[360px] sm:h-[460px] lg:h-[580px] relative">
          {mappableStaff.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-center p-8 bg-slate-50">
              <MapPin className="w-9 h-9 text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-800">No Active Checked-In Staff</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                Employees who mark Check-In and have not yet checked out will appear here with their
                recorded Check-In location and photograph.
              </p>
            </div>
          ) : hasMapsKey ? (
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={mapCenter}
              defaultZoom={11}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              {mappableStaff.map((rec) => (
                <StaffMapMarker
                  key={rec.recordId}
                  record={rec}
                  isSelected={selectedId === rec.recordId}
                  onSelect={() => setSelectedId(rec.recordId)}
                  onClose={() => setSelectedId(null)}
                />
              ))}
            </GoogleMap>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-slate-50">
              <MapPin className="w-8 h-8 text-[#F7941D] mb-2" />
              <p className="text-sm font-semibold text-slate-900">
                Google Maps API Key Required for Interactive Map
              </p>
              <p className="text-xs text-slate-600 mt-1 max-w-md">
                Configure VITE_GOOGLE_MAPS_API_KEY in environment secrets. You can still inspect
                every employee&apos;s recorded Google Maps link from the list on the right.
              </p>
            </div>
          )}
        </div>

        {/* Active On-Duty Staff Directory */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-2xs flex flex-col max-h-[580px] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Currently On Duty</h3>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#1AAEB8]">
              {mappableStaff.length} staff
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {mappableStaff.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                All employees have either checked out or have not checked in yet today.
              </div>
            ) : (
              mappableStaff.map((rec) => {
                const active = selectedId === rec.recordId;
                return (
                  <button
                    key={rec.recordId}
                    type="button"
                    onClick={() => setSelectedId(rec.recordId)}
                    className={`w-full p-3.5 text-left flex items-start gap-3 transition-colors ${
                      active ? 'bg-[#FFF8EF]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <SecurePhoto
                      photoUrl={rec.inPhotoUrl}
                      alt={`${rec.staffName} check-in`}
                      className="w-12 h-14 rounded-xl object-cover shrink-0 border border-slate-200"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {rec.staffName}
                        </p>
                        <span className="text-[11px] font-mono text-slate-500 shrink-0">
                          {rec.employeeId}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 flex items-center gap-1 mt-1 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-[#14B88A] shrink-0" />
                        <span>IN {rec.inTime} IST</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            rec.attendanceStatus === 'Late' ? 'text-[#F7941D] font-semibold' : 'text-[#14B88A] font-semibold'
                          }
                        >
                          {rec.attendanceStatus}
                        </span>
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="font-mono tabular-nums truncate">
                          {rec.inLatitude?.toFixed(4)}, {rec.inLongitude?.toFixed(4)}
                        </span>
                        <a
                          href={validateMapUrl(rec.inMapLink)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[#F7941D] font-semibold hover:underline shrink-0"
                        >
                          <span>Maps</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
