import { useCallback, useEffect, useRef, useState } from 'react';
import { AdvancedMarker, APILoadingStatus, Map as GoogleMap, Pin, useApiLoadingStatus } from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Crosshair,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, StaffDashboardData } from '../types/attendance';

interface AttendanceCaptureFlowProps {
  mode: 'IN' | 'OUT';
  user: AuthUser;
  onCancel: () => void;
  onSuccess: (updatedDashboard: StaffDashboardData) => void;
}

interface GpsReading {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: string;
}

type CaptureStep = 'location' | 'camera' | 'confirm' | 'done';

const POOR_ACCURACY_THRESHOLD_METERS = 100;
const TARGET_ACCURACY_METERS = 25;
const GPS_REFINEMENT_MS = 6000;

function openStreetMapEmbedUrl({ latitude, longitude, accuracy }: GpsReading) {
  const span = Math.min(0.1, Math.max(0.003, accuracy / 111_000));
  const mapLatitude = Math.max(-85, Math.min(85, latitude));
  const bounds = [
    Math.max(-180, longitude - span),
    Math.max(-85.0511, mapLatitude - span),
    Math.min(180, longitude + span),
    Math.min(85.0511, mapLatitude + span),
  ];
  const params = new URLSearchParams({
    bbox: bounds.join(','),
    layer: 'mapnik',
    marker: `${latitude},${longitude}`,
  });
  return `https://www.openstreetmap.org/export/embed.html?${params}`;
}

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function AttendanceCaptureFlow({
  mode,
  user,
  onCancel,
  onSuccess,
}: AttendanceCaptureFlowProps) {
  const [step, setStep] = useState<CaptureStep>('location');
  const [gps, setGps] = useState<GpsReading | null>(null);
  const [gpsLoading, setGpsLoading] = useState(true);
  const [gpsError, setGpsError] = useState<{ denied: boolean; message: string } | null>(null);
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [address, setAddress] = useState('');

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');

  // Submission state
  const [requestId, setRequestId] = useState(() => generateRequestId());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [completedDashboard, setCompletedDashboard] = useState<StaffDashboardData | null>(null);

  const mapsStatus = useApiLoadingStatus();
  const googleMapsReady = mapsStatus === APILoadingStatus.LOADED;
  const isCheckIn = mode === 'IN';

  const requestLocation = useCallback(() => {
    setGps(null);
    setAddress('');
    setGpsLoading(true);
    setGpsError(null);
    setLocationAttempt((attempt) => attempt + 1);
  }, []);

  useEffect(() => {
    if (!('geolocation' in navigator)) {
      setGpsLoading(false);
      setGpsError({
        denied: true,
        message: 'Geolocation is not supported on this device/browser. Attendance cannot be marked without GPS.',
      });
      return;
    }

    let stopped = false;
    let timer: number | undefined;
    let best: GeolocationPosition | undefined;
    const stop = () => {
      stopped = true;
      window.clearTimeout(timer);
      navigator.geolocation.clearWatch(watchId);
    };
    const finish = (position: GeolocationPosition) => {
      stop();
      setGps({
        latitude: Number(position.coords.latitude.toFixed(6)),
        longitude: Number(position.coords.longitude.toFixed(6)),
        accuracy: Math.max(1, Math.ceil(position.coords.accuracy)),
        capturedAt: new Date(position.timestamp).toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }),
      });
      setGpsLoading(false);
    };
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (stopped) return;
        if (!best || position.coords.accuracy <= best.coords.accuracy) best = position;
        if (best.coords.accuracy <= TARGET_ACCURACY_METERS) {
          finish(best);
        } else if (timer === undefined) {
          timer = window.setTimeout(() => {
            if (!stopped && best) finish(best);
          }, GPS_REFINEMENT_MS);
        }
      },
      (err) => {
        if (stopped) return;
        if (best && err.code !== err.PERMISSION_DENIED) return;
        stop();
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError({
            denied: true,
            message:
              'Location permission was denied. Enable GPS access in browser settings and tap Retry GPS. Attendance cannot be submitted without location.',
          });
        } else if (err.code === err.TIMEOUT) {
          setGpsError({
            denied: false,
            message: 'GPS signal timed out. Step into an open area and tap Retry GPS.',
          });
        } else {
          setGpsError({
            denied: false,
            message: 'Unable to determine your GPS location. Ensure device location services are turned on.',
          });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    );
    return stop;
  }, [locationAttempt]);

  useEffect(() => {
    if (!gps || !googleMapsReady) return;
    let active = true;
    const location = { lat: gps.latitude, lng: gps.longitude };
    void google.maps.importLibrary('geocoding')
      .then(({ Geocoder }) => new Geocoder().geocode({ location }))
      .then(({ results }) => {
        if (active) setAddress(results[0]?.formatted_address || '');
      })
      .catch(() => {
        if (active) setAddress('');
      });
    return () => { active = false; };
  }, [gps, googleMapsReady]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async (preferredFacing: 'user' | 'environment') => {
    stopCamera();
    setCameraError('');
    setCameraReady(false);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not available in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: preferredFacing },
          width: { ideal: 960 },
          height: { ideal: 1280 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    } catch {
      setCameraError(
        'Camera permission was denied or no camera was detected. Allow camera access and tap Retry Camera.',
      );
    }
  }, [stopCamera]);

  useEffect(() => {
    if (step === 'camera') {
      startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [step, facingMode, startCamera, stopCamera]);

  function capturePhoto() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !cameraReady) return;

    const targetWidth = Math.min(video.videoWidth || 720, 960);
    const ratio = (video.videoHeight || 960) / (video.videoWidth || 720);
    const targetHeight = Math.round(targetWidth * ratio);

    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(targetWidth, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);

    stopCamera();
    setPhotoDataUrl(dataUrl);
    setRequestId(generateRequestId());
    setSubmitError('');
    setStep('confirm');
  }

  async function handleConfirmSubmit() {
    if (!gps || !photoDataUrl || submitting) return;
    setSubmitting(true);
    setSubmitError('');

    try {
      const payload = {
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        photoDataUrl,
        clientRequestId: requestId,
      };
      const updated = isCheckIn ? await api.checkIn(payload) : await api.checkOut(payload);
      setCompletedDashboard(updated);
      setStep('done');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to save attendance. Please retry.');
    } finally {
      setSubmitting(false);
    }
  }

  const isPoorAccuracy = gps !== null && gps.accuracy > POOR_ACCURACY_THRESHOLD_METERS;

  /* ============================================================================
   * STEP 1: SCREEN 2 — FULL-BLEED GOOGLE MAP WITH ORANGE PIN & BOTTOM SHEET
   * ========================================================================== */
  if (step === 'location') {
    const center = gps && { lat: gps.latitude, lng: gps.longitude };

    return (
      <div className="fixed inset-0 z-40 h-[100dvh] bg-slate-100 flex flex-col overflow-y-auto">
        {/* Top Floating Back Button matching Screen 2 */}
        <div className="absolute top-4 left-4 right-4 z-20 flex items-center justify-between pointer-events-none pt-safe">
          <button
            type="button"
            onClick={onCancel}
            aria-label="Back to Dashboard"
            className="pointer-events-auto w-11 h-11 rounded-2xl bg-white shadow-md border border-slate-100 flex items-center justify-center text-slate-800 hover:bg-slate-50 active:scale-95 transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="pointer-events-auto px-3.5 py-2 rounded-2xl bg-white/95 backdrop-blur-xs shadow-sm border border-slate-100 text-xs font-semibold text-slate-700">
            {isCheckIn ? 'Check-In Location' : 'Check-Out Location'}
          </div>
        </div>

        {/* Full-Height Interactive Google Map Canvas */}
        <div className="relative flex-1 w-full min-h-[220px]">
          {center && googleMapsReady ? (
            <GoogleMap
              key={`${center.lat},${center.lng}`}
              mapId="DEMO_MAP_ID"
              defaultCenter={center}
              defaultZoom={isPoorAccuracy ? 15 : 17}
              gestureHandling="greedy"
              disableDefaultUI
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              <AdvancedMarker position={center} title="Your Captured GPS Location">
                <Pin background="#F7941D" borderColor="#FFFFFF" glyphColor="#FFFFFF" scale={1.3}>
                  <User className="w-3.5 h-3.5 text-white" />
                </Pin>
              </AdvancedMarker>
            </GoogleMap>
          ) : gps ? (
            <iframe
              src={openStreetMapEmbedUrl(gps)}
              title="Map of your captured GPS location"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full border-0"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-orange-50 via-white to-teal-50 flex flex-col items-center justify-center p-6 text-center">
              <div className="w-16 h-16 rounded-full bg-[#FFF3E0] text-[#F7941D] flex items-center justify-center mb-3">
                <MapPin className="w-8 h-8" />
              </div>
              <p className="text-sm font-semibold text-slate-900">
                {gpsLoading ? 'Finding your location…' : 'Location unavailable'}
              </p>
            </div>
          )}

          {/* Floating Bottom-Right GPS Target Button matching Screen 2 */}
          <button
            type="button"
            onClick={requestLocation}
            disabled={gpsLoading}
            aria-label="Refresh GPS location"
            className="absolute right-4 bottom-8 z-20 w-12 h-12 rounded-2xl bg-white shadow-md border border-slate-100 flex items-center justify-center text-slate-700 hover:text-[#F7941D] active:scale-95 transition-all disabled:opacity-60"
          >
            {gpsLoading ? (
              <Loader2 className="w-5 h-5 animate-spin text-[#F7941D]" />
            ) : (
              <Crosshair className="w-5 h-5" />
            )}
          </button>
        </div>

        {/* Rounded Bottom Sheet matching Screen 2 ("Your Current Location" + Orange CTA) */}
        <div className="relative z-20 -mt-5 bg-white rounded-t-[28px] shadow-[0_-8px_30px_rgba(15,23,42,0.09)] px-5 pt-4 pb-safe max-w-xl w-full mx-auto">
          <div className="w-10 h-1.5 rounded-full bg-slate-200 mx-auto mb-4" aria-hidden="true" />

          <h2 className="text-base font-bold text-slate-900">Your Current Location</h2>

          {gpsLoading ? (
            <div className="mt-3 flex items-center gap-3 text-sm text-slate-600 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#F7941D] shrink-0" />
              <span>Getting the best available location from your device…</span>
            </div>
          ) : gpsError ? (
            <div className="mt-3 p-3.5 rounded-2xl bg-red-50 border border-red-200">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-red-800">
                    {gpsError.denied ? 'GPS Permission Required' : 'GPS Signal Unavailable'}
                  </p>
                  <p className="text-xs text-red-700 mt-1 leading-relaxed">{gpsError.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={requestLocation}
                className="mt-3 w-full h-12 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>RETRY GPS</span>
              </button>
            </div>
          ) : gps ? (
            <div className="mt-2.5 space-y-3.5">
              <div className="flex items-start gap-2.5 text-sm text-slate-700">
                <MapPin className="w-4 h-4 text-[#F7941D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  {address && <p className="font-semibold text-slate-900">{address}</p>}
                  <a
                    href={`https://www.google.com/maps?q=${gps.latitude},${gps.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block text-sm font-semibold text-teal-800 underline underline-offset-2"
                  >
                    Open in Google Maps
                  </a>
                  <p className="font-mono tabular-nums text-xs text-slate-600">
                    {gps.latitude.toFixed(6)}, {gps.longitude.toFixed(6)}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Accuracy ±{gps.accuracy}m · Captured {gps.capturedAt} IST
                  </p>
                </div>
              </div>

              {isPoorAccuracy && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#F7941D] shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-900 leading-relaxed">
                      Low GPS accuracy (±{gps.accuracy}m). Step outdoors and tap Retry for a better
                      lock.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={requestLocation}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-semibold whitespace-nowrap"
                  >
                    Retry
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setStep('camera')}
                className="w-full h-12 rounded-xl bg-[#F7941D] hover:bg-[#E58310] active:scale-[0.98] text-white font-bold text-sm tracking-wide shadow-md shadow-[#F7941D]/25 flex items-center justify-center gap-2 transition-all"
              >
                <span>CONTINUE</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  /* ============================================================================
   * STEP 2: SCREEN 3 — TAKE SELFIE PHOTO WITH TEAL FRAME & ORANGE SHUTTER
   * ========================================================================== */
  if (step === 'camera') {
    return (
      <div className="fixed inset-0 z-40 h-[100dvh] bg-white flex flex-col">
        {/* Clean White Header matching Screen 3 */}
        <header className="px-4 py-3 pt-safe flex items-center justify-between bg-white shrink-0">
          <button
            type="button"
            onClick={() => setStep('location')}
            aria-label="Back to location"
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold text-slate-900">Take Selfie Photo</h2>
          <div className="w-11" />
        </header>

        {/* Camera Viewfinder with Teal Corner Framing Brackets (#1AB3BD) matching Screen 3 */}
        <div className="relative flex-1 bg-slate-900 overflow-hidden flex items-center justify-center">
          {cameraError ? (
            <div className="max-w-sm mx-auto p-6 text-center text-white">
              <div className="w-14 h-14 rounded-2xl bg-red-500/20 text-red-300 flex items-center justify-center mx-auto mb-4">
                <Camera className="w-7 h-7" />
              </div>
              <p className="text-sm font-semibold">Camera Access Required</p>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed">{cameraError}</p>
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="mt-5 px-5 h-11 rounded-xl bg-[#F7941D] hover:bg-[#E58310] text-white text-xs font-bold inline-flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retry Camera</span>
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-900/70 text-white text-sm gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-[#1AB3BD]" />
                  <span>Starting front camera...</span>
                </div>
              )}

              {/* Teal Corner Face-Framing Brackets matching Screen 3 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-8"
              >
                <div className="relative w-64 h-72 sm:w-72 sm:h-80">
                  <span className="absolute top-0 left-0 w-11 h-11 border-t-[4px] border-l-[4px] border-[#1AB3BD] rounded-tl-2xl" />
                  <span className="absolute top-0 right-0 w-11 h-11 border-t-[4px] border-r-[4px] border-[#1AB3BD] rounded-tr-2xl" />
                  <span className="absolute bottom-0 left-0 w-11 h-11 border-b-[4px] border-l-[4px] border-[#1AB3BD] rounded-bl-2xl" />
                  <span className="absolute bottom-0 right-0 w-11 h-11 border-b-[4px] border-r-[4px] border-[#1AB3BD] rounded-br-2xl" />
                </div>
              </div>
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Bottom Camera Controls matching Screen 3 (Flip | Orange Shutter | Cancel X) */}
        <div className="bg-white px-6 pt-4 pb-safe shrink-0">
          <p className="text-center text-xs font-medium text-slate-500 mb-5">
            Make sure your face is clearly visible
          </p>
          <div className="max-w-[280px] mx-auto flex items-center justify-between">
            <button
              type="button"
              onClick={() => setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))}
              aria-label="Switch camera"
              className="w-12 h-12 rounded-2xl text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors"
            >
              <RefreshCw className="w-6 h-6" />
            </button>

            <button
              type="button"
              onClick={capturePhoto}
              disabled={!cameraReady}
              aria-label="Capture live photograph"
              className="w-[68px] h-[68px] rounded-full p-1.5 border-2 border-[#FFD7A3] bg-white shadow-md shadow-[#F7941D]/20 active:scale-95 transition-transform disabled:opacity-40"
            >
              <span className="w-full h-full rounded-full bg-gradient-to-br from-[#FFAA33] to-[#F7941D] flex items-center justify-center text-white">
                <Camera className="w-6 h-6" />
              </span>
            </button>

            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel attendance capture"
              className="w-12 h-12 rounded-2xl text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ============================================================================
   * STEP 3: PREVIEW CAPTURED PHOTO + GPS & CONFIRM SUBMISSION
   * ========================================================================== */
  if (step === 'confirm') {
    return (
      <div className="fixed inset-0 z-40 h-[100dvh] bg-[#FAFAFC] flex flex-col overflow-y-auto">
        <header className="sticky top-0 z-10 px-4 py-3 pt-safe flex items-center justify-between bg-white border-b border-slate-100">
          <button
            type="button"
            onClick={() => setStep('camera')}
            disabled={submitting}
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold text-slate-900">
            {isCheckIn ? 'Confirm Check-In' : 'Confirm Check-Out'}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Cancel"
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex-1 max-w-md w-full mx-auto px-4 py-5 space-y-4">
          <div className="bg-white rounded-3xl border border-slate-100 overflow-hidden shadow-[0_6px_24px_rgba(15,23,42,0.06)]">
            <div className="aspect-[4/4] bg-slate-900 relative">
              <img
                src={photoDataUrl}
                alt="Captured live attendance selfie"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent p-4 text-white">
                <p className="text-sm font-bold">{user.name}</p>
                <p className="text-xs text-slate-200 font-mono tabular-nums mt-0.5">
                  {user.id} · {isCheckIn ? 'Check-In Capture' : 'Check-Out Capture'}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#F7941D] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900">Captured GPS Location</p>
                    {address && <p className="mt-0.5 text-xs text-slate-700">{address}</p>}
                    <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                      {gps?.latitude.toFixed(6)}, {gps?.longitude.toFixed(6)} · ±{gps?.accuracy}m
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    requestLocation();
                    setStep('location');
                  }}
                  disabled={submitting}
                  className="text-xs font-semibold text-[#F7941D] hover:underline whitespace-nowrap"
                >
                  Retry GPS
                </button>
              </div>

              <div className="pt-2.5 border-t border-slate-100 text-xs text-slate-500">
                Exact time will be stamped using server{' '}
                <span className="font-semibold text-slate-700">Asia/Kolkata (IST)</span> time.
                Submitted records cannot be edited.
              </div>
            </div>
          </div>

          {submitError && (
            <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 leading-relaxed">
              {submitError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 pb-safe">
            <button
              type="button"
              onClick={() => setStep('camera')}
              disabled={submitting}
              className="h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retake</span>
            </button>
            <button
              type="button"
              onClick={handleConfirmSubmit}
              disabled={submitting}
              className="h-12 rounded-xl bg-[#1AAEB8] hover:bg-[#14969F] active:scale-[0.98] text-white font-bold text-sm shadow-md shadow-[#1AAEB8]/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isCheckIn ? 'CONFIRM IN' : 'CONFIRM OUT'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ============================================================================
   * STEP 4: CONFIRMATION SCREEN
   * ========================================================================== */
  const today = completedDashboard?.todayRecord;
  return (
    <div className="fixed inset-0 z-40 h-[100dvh] bg-[#FFFBF5] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-3xl border border-orange-100 p-7 text-center shadow-[0_10px_35px_rgba(247,148,29,0.12)]">
        <div className="w-16 h-16 rounded-full mx-auto bg-[#E6F8F2] text-[#14B88A] flex items-center justify-center">
          <CheckCircle2 className="w-9 h-9" />
        </div>

        <h2 className="text-xl font-bold text-slate-900 mt-4">
          {isCheckIn ? 'Check-In Recorded' : 'Check-Out Recorded'}
        </h2>
        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
          {isCheckIn
            ? 'Your Check-In time, GPS location, and live selfie have been saved.'
            : 'Your Check-Out time, fresh GPS location, selfie, and working duration have been saved.'}
        </p>

        <div className="mt-5 rounded-2xl bg-[#F8F9FB] border border-slate-100 p-4 text-left space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500">Staff Name</span>
            <span className="font-semibold text-slate-900">{user.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Employee ID</span>
            <span className="font-mono font-semibold text-slate-900">{user.id}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Server Time (IST)</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {isCheckIn ? today?.inTime : today?.outTime}
            </span>
          </div>
          {!isCheckIn && today?.workingHours && (
            <div className="flex justify-between">
              <span className="text-slate-500">Working Duration</span>
              <span className="font-mono tabular-nums font-bold text-[#14B88A]">
                {today.workingHours}
              </span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-500">GPS Coordinates</span>
            <span className="font-mono tabular-nums text-slate-700">
              {gps?.latitude.toFixed(5)}, {gps?.longitude.toFixed(5)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (completedDashboard) onSuccess(completedDashboard);
            else onCancel();
          }}
          className="mt-6 w-full h-12 rounded-xl bg-[#F7941D] hover:bg-[#E58310] text-white font-bold text-sm shadow-md shadow-[#F7941D]/25"
        >
          DONE
        </button>
      </div>
    </div>
  );
}
