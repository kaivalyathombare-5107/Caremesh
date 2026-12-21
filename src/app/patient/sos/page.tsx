import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Ambulance,
  ArrowRight,
  CheckCircle2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
} from 'lucide-react';
import { useStore } from '../../../lib/store';
import { api } from '../../../lib/api';
import {
  AMBULANCE_STATUS_LABELS,
  findPatientCase,
  upsertStoredCase,
  type AmbulanceStatus,
} from '../../../lib/cases';
import type { CaseStatus, FacilityMatch, SosResponse } from '../../../lib/types';
import { TriageBadge } from '../../../components/TriageBadge';
import { FacilityCard } from '../../../components/FacilityCard';
import { CaseTimeline } from '../../../components/CaseTimeline';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

type LocationMode = 'checking' | 'granted' | 'manual';
type InputTab = 'type' | 'speak';

export default function SosPage() {
  const { user, profile } = useStore();
  const isGuest = !user || user.isGuest;
  const senderName = user?.name?.trim() || 'Guest';

  const [locationMode, setLocationMode] = useState<LocationMode>('checking');
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationText, setLocationText] = useState('Current GPS location');

  const [inputTab, setInputTab] = useState<InputTab>('type');
  const [details, setDetails] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState('');

  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');
  const [isolatedAlert, setIsolatedAlert] = useState(false);
  const [queuedCount, setQueuedCount] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem('caremesh_sos_outbox');
      const parsed = raw ? (JSON.parse(raw) as unknown[]) : [];
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  });
  const [response, setResponse] = useState<SosResponse | null>(null);
  const [caseStatus, setCaseStatus] = useState<CaseStatus | null>(null);
  const [selectedFacility, setSelectedFacility] = useState<FacilityMatch | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [ambulanceNumber, setAmbulanceNumber] = useState<string>('Ambulance 108');
  const [ambulanceEta, setAmbulanceEta] = useState<number>(9);
  const [ambulanceStatus, setAmbulanceStatus] = useState<AmbulanceStatus>('dispatched');
  const [lastRefreshed, setLastRefreshed] = useState<string>('');

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const syncFromStoredCases = useCallback(
    (targetCaseId?: string | null) => {
      const stored = findPatientCase(targetCaseId);
      if (!stored) return;

      if (stored.ambulanceNumber) {
        setAmbulanceNumber(stored.ambulanceNumber);
      }
      if (typeof stored.etaMinutes === 'number') {
        setAmbulanceEta(stored.etaMinutes);
      }
      if (stored.token) {
        setToken(stored.token);
      }
      if (stored.caseStatus === 'received') {
        setCaseStatus('RECEIVED');
        setAmbulanceStatus(stored.ambulanceStatus ?? 'arrived');
      } else {
        if (stored.ambulanceStatus) {
          setAmbulanceStatus(stored.ambulanceStatus);
        }
        if (stored.caseStatus === 'accepted') {
          setCaseStatus((prev) => (prev === 'RECEIVED' ? prev : 'ACCEPTED'));
        }
      }
    },
    [],
  );

  const syncCaseFromServer = useCallback(async (targetCaseId?: string | null) => {
    const fallbackId = targetCaseId ?? findPatientCase()?.caseId;
    if (!fallbackId) return;
    try {
      const serverCase = await api.getCase(fallbackId);
      setResponse({
        caseId: serverCase.caseId,
        triage: serverCase.triage,
        matches: serverCase.matches,
      });
      if (serverCase.selectedFacilityId) {
        const chosen = serverCase.matches.find((m) => m.facilityId === serverCase.selectedFacilityId);
        if (chosen) setSelectedFacility(chosen);
      }
      if (serverCase.handoff) {
        setToken(serverCase.handoff.token);
        setAmbulanceNumber(serverCase.handoff.ambulanceNumber);
        setAmbulanceEta(serverCase.handoff.etaMinutes);
        setAmbulanceStatus(serverCase.handoff.ambulanceStatus);
        upsertStoredCase({
          caseId: serverCase.caseId,
          hospitalName: serverCase.handoff.hospitalName,
          caseStatus: serverCase.status === 'RECEIVED' ? 'received' : 'accepted',
          token: serverCase.handoff.token,
          ambulanceNumber: serverCase.handoff.ambulanceNumber,
          etaMinutes: serverCase.handoff.etaMinutes,
          ambulanceStatus: serverCase.handoff.ambulanceStatus,
          updatedAt: new Date(serverCase.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
      }
      if (serverCase.status !== 'REJECTED') {
        setCaseStatus(serverCase.status);
      }
    } catch {
      // Fallback gracefully to localStorage record if server unavailable
      syncFromStoredCases(fallbackId);
    }
  }, [syncFromStoredCases]);

  // Check stored case once on page load and hydrate from backend
  useEffect(() => {
    const stored = findPatientCase();
    if (stored?.caseId) {
      syncFromStoredCases(stored.caseId);
      void syncCaseFromServer(stored.caseId);
    }
  }, [syncFromStoredCases, syncCaseFromServer]);

  // Live poll while a case is awaiting hospital acceptance or handoff completion
  useEffect(() => {
    if (!response?.caseId || caseStatus === 'RECEIVED') return;
    const interval = window.setInterval(() => {
      void syncCaseFromServer(response.caseId);
    }, 3000);
    return () => window.clearInterval(interval);
  }, [response?.caseId, caseStatus, syncCaseFromServer]);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationMode('manual');
      setLocationText('');
      return;
    }

    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (cancelled) return;
        const lat = position.coords.latitude.toFixed(4);
        const lng = position.coords.longitude.toFixed(4);
        setLocationText(`${lat}, ${lng}`);
        setLocationMode('granted');
      },
      () => {
        if (cancelled) return;
        setLocationMode('manual');
        setLocationText('');
      },
      { timeout: 5000, maximumAge: 60000 },
    );

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
    };
  }, []);

  const handleToggleVoice = () => {
    setVoiceMessage('');

    if (!speechSupported) {
      setVoiceMessage('Voice not supported — please type.');
      return;
    }

    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      setIsListening(false);
      return;
    }

    const SpeechCtor =
      (window as SpeechWindow).SpeechRecognition ||
      (window as SpeechWindow).webkitSpeechRecognition;

    if (!SpeechCtor) {
      setVoiceMessage('Voice not supported — please type.');
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const transcriptParts: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const phrase = event.results[i]?.[0]?.transcript;
          if (phrase) transcriptParts.push(phrase);
        }
        const combined = transcriptParts.join(' ').trim();
        if (combined) {
          setDetails((prev) => (prev.trim() ? `${prev.trim()} ${combined}` : combined));
        }
      };

      recognition.onerror = () => {
        setIsListening(false);
        setVoiceMessage('Voice input stopped — please try again or type.');
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceMessage('Voice not supported — please type.');
    }
  };

  const handleSendSos = async () => {
    if (isSending) return;

    setError('');
    setIsSending(true);
    setResponse(null);
    setSelectedFacility(null);
    setToken(null);
    setCaseStatus('REQUESTED');

    const effectiveLocation = locationText.trim() || 'Current location';

    try {
      const result = await api.createSos({
        text: details.trim(),
        profile,
        location: effectiveLocation,
        channel: inputTab === 'speak' ? 'voice' : 'app',
        patientName: senderName,
        patientPhone: user && !user.isGuest ? user.phone : '',
      });
      setIsolatedAlert(Boolean(result.isolated));
      setResponse({
        caseId: result.caseId,
        triage: result.triage,
        matches: result.matches,
      });
      setCaseStatus('MATCHED');
      try {
        window.localStorage.setItem(
          'caremesh_last_case',
          JSON.stringify({
            caseId: result.caseId,
            hospital: result.matches.find((m) => !m.skipped)?.name || 'Pending facility',
            status: 'Matched',
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }),
        );
      } catch {
        // Ignore storage errors
      }
      window.setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch {
      // Queue SOS locally when network/backend is unreachable so it isn't lost in a crisis
      try {
        const raw = window.localStorage.getItem('caremesh_sos_outbox');
        const queue = raw ? (JSON.parse(raw) as Array<Record<string, unknown>>) : [];
        queue.push({
          text: details.trim(),
          location: effectiveLocation,
          channel: inputTab === 'speak' ? 'voice' : 'app',
          patientName: senderName,
          patientPhone: user && !user.isGuest ? user.phone : '',
          queuedAt: new Date().toISOString(),
        });
        window.localStorage.setItem('caremesh_sos_outbox', JSON.stringify(queue));
        setQueuedCount(queue.length);
      } catch {
        // Ignore storage errors
      }
      setError("Offline — SOS saved locally in outbox. Tap Retry when signal returns, or use SMS.");
      setCaseStatus(null);
    } finally {
      setIsSending(false);
    }
  };

  const handleFlushOutbox = async () => {
    try {
      const raw = window.localStorage.getItem('caremesh_sos_outbox');
      const queue = raw ? (JSON.parse(raw) as Array<{ text: string; location: string; channel?: 'app' | 'sms' | 'voice'; patientName?: string; patientPhone?: string }>) : [];
      if (queue.length === 0) return;

      let latestResult: { caseId: string; triage: SosResponse['triage']; matches: SosResponse['matches']; isolated?: boolean } | null = null;
      const remaining = [...queue];
      while (remaining.length > 0) {
        const item = remaining[0];
        const result = await api.createSos({
          text: item.text,
          profile,
          location: item.location,
          channel: item.channel ?? 'app',
          patientName: item.patientName,
          patientPhone: item.patientPhone,
        });
        remaining.shift();
        latestResult = result;
      }

      window.localStorage.setItem('caremesh_sos_outbox', JSON.stringify(remaining));
      setQueuedCount(remaining.length);
      if (latestResult) {
        setIsolatedAlert(Boolean(latestResult.isolated));
        setResponse({ caseId: latestResult.caseId, triage: latestResult.triage, matches: latestResult.matches });
        setCaseStatus('MATCHED');
      }
      setError('');
    } catch {
      setError('Still offline — remaining SOS alerts stay safely queued locally.');
    }
  };

  const handleSelectFacility = async (facility: FacilityMatch) => {
    if (facility.skipped || selectedFacility || !response?.caseId) return;

    setSelectedFacility(facility);
    setError('');
    try {
      await api.selectFacility(response.caseId, facility.facilityId);
      setCaseStatus('MATCHED');
      try {
        window.localStorage.setItem(
          'caremesh_last_case',
          JSON.stringify({
            caseId: response.caseId,
            hospital: facility.name,
            status: 'Waiting for hospital acceptance',
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }),
        );
      } catch {
        // Ignore storage errors
      }
    } catch {
      setError("Couldn't notify the selected hospital. Please try again.");
      setSelectedFacility(null);
    }
  };

  const handleRefreshStatus = () => {
    void syncCaseFromServer(response?.caseId);
    setLastRefreshed(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    );
  };

  const hasEmergencyContact = Boolean(
    profile && (profile.emergencyContactName.trim() || profile.emergencyContactPhone.trim()),
  );
  const contactLabel = profile?.emergencyContactName.trim() || 'Emergency contact';
  const contactPhone = profile?.emergencyContactPhone.trim() || '';
  const targetHospitalName =
    selectedFacility?.name ||
    response?.matches.find((item) => !item.skipped)?.name ||
    'City Hospital';
  const displayLocation = locationText.trim() || 'current location';

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-10">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Emergency SOS
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Send your situation to the nearest hospital with staffed beds ready.
        </p>
      </div>

      {!isGuest && profile ? (
        <section
          aria-label="Sending your profile"
          className="rounded-xl border border-slate-200 bg-white px-4 py-3.5"
        >
          <p className="text-xs font-semibold text-emerald-700">
            Sending your profile
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-800">
            <span className="font-semibold text-slate-900">{senderName}</span>
            {profile.age && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="tabular-nums">{profile.age} yrs</span>
              </>
            )}
            {profile.bloodGroup && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-semibold">{profile.bloodGroup}</span>
              </>
            )}
            {profile.allergies && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>Allergies: {profile.allergies}</span>
              </>
            )}
          </div>
        </section>
      ) : (
        isGuest && (
          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-sm text-slate-700 sm:flex-row sm:items-center sm:justify-between">
            <span>Guest mode — add your details for faster help</span>
            <Link
              to="/patient/profile"
              className="shrink-0 font-semibold text-emerald-700 underline underline-offset-4 hover:text-emerald-800"
            >
              Add profile
            </Link>
          </div>
        )
      )}

      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
        {locationMode !== 'manual' ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"
                />
                <span>
                  {locationMode === 'checking' ? 'Location: checking…' : 'Location: sharing ON'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEditingLocation((prev) => !prev)}
                className="cursor-pointer text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-slate-900"
              >
                {editingLocation ? 'Done' : 'Edit location'}
              </button>
            </div>
            {editingLocation && (
              <input
                type="text"
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="Enter street address or landmark"
                aria-label="Edit location"
                className="block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <label htmlFor="manual-location" className="block text-sm font-medium text-slate-800">
              Location: enter manually
            </label>
            <input
              id="manual-location"
              type="text"
              value={locationText}
              onChange={(e) => setLocationText(e.target.value)}
              placeholder="e.g. MG Road Metro Station, Bengaluru"
              className="block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>
        )}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <button
          type="button"
          onClick={handleSendSos}
          disabled={isSending}
          className="flex min-h-[72px] w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-red-600 px-6 py-4 font-display text-2xl font-bold tracking-tight text-white transition-colors duration-150 hover:bg-red-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
        >
          <AlertCircle className="h-7 w-7 shrink-0" aria-hidden="true" />
          Emergency SOS
        </button>

        <div className="mt-6">
          <div
            role="tablist"
            aria-label="Symptom input mode"
            className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inputTab === 'type'}
              onClick={() => setInputTab('type')}
              className={`min-h-[40px] cursor-pointer rounded-lg text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                inputTab === 'type'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Type
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputTab === 'speak'}
              onClick={() => setInputTab('speak')}
              className={`min-h-[40px] cursor-pointer rounded-lg text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                inputTab === 'speak'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Speak
            </button>
          </div>

          {inputTab === 'type' ? (
            <div className="mt-4">
              <label htmlFor="sos-details" className="sr-only">
                Describe the emergency
              </label>
              <textarea
                id="sos-details"
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="e.g. chest pain, age 65, oxygen 88"
                className="block w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {speechSupported ? (
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`flex min-h-[56px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border px-4 py-3 text-base font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                    isListening
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-slate-400 hover:bg-slate-100'
                  }`}
                >
                  {isListening ? (
                    <>
                      <MicOff className="h-5 w-5" aria-hidden="true" />
                      Listening…
                    </>
                  ) : (
                    <>
                      <Mic className="h-5 w-5" aria-hidden="true" />
                      Tap to speak
                    </>
                  )}
                </button>
              ) : (
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                  Voice not supported — please type.
                </p>
              )}

              {voiceMessage && (
                <p role="status" className="text-sm text-slate-600">
                  {voiceMessage}
                </p>
              )}

              <textarea
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="e.g. chest pain, age 65, oxygen 88"
                aria-label="Emergency transcript"
                className="block w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          )}

          <button
            type="button"
            disabled={isSending}
            onClick={handleSendSos}
            className="mt-4 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-base font-semibold text-white transition-colors duration-150 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {isSending ? 'Finding help…' : 'Send SOS'}
          </button>

          {isSending && (
            <p role="status" className="mt-2.5 text-center text-sm text-slate-600">
              Checking nearby facilities…
            </p>
          )}

          {queuedCount > 0 && (
            <div className="mt-4 flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
              <span><strong>{queuedCount}</strong> SOS alert(s) queued offline — ready to sync.</span>
              <button
                type="button"
                onClick={() => void handleFlushOutbox()}
                className="cursor-pointer rounded-lg bg-amber-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-900"
              >
                Sync now
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="text-sm font-medium text-red-800">{error}</p>
              <button
                type="button"
                onClick={handleSendSos}
                className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-red-300 bg-white px-4 py-1.5 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      </section>

      {response && caseStatus && (
        <div ref={resultsRef} className="space-y-6">
          <TriageBadge triage={response.triage} />

          {isolatedAlert && (
            <section className="rounded-2xl border border-red-300 bg-red-50 p-5 text-sm text-red-950">
              <p className="font-bold">Isolated / Road-Blocked Protocol Active</p>
              <p className="mt-1 leading-relaxed">
                If ambulances cannot reach you, move to safe elevated ground, apply direct pressure to any bleeding, keep conscious patients sipping clean water, and open the{' '}
                <Link to="/patient/guide" className="font-semibold underline">
                  offline first-aid guide
                </Link>{' '}
                or request a doctor callback.
              </p>
            </section>
          )}

          <p className="text-xs text-slate-600">
            Share live tracking link with family:{' '}
            <Link to={`/track/${response.caseId}`} className="font-mono font-semibold text-emerald-800 underline">
              /track/{response.caseId}
            </Link>
          </p>

          {hasEmergencyContact && (
            <section
              aria-label="Family notification preview"
              className="rounded-2xl border border-slate-200 bg-white p-5"
            >
              <p className="text-xs font-semibold text-emerald-700">
                Message sent to {contactLabel}
                {contactPhone ? ` (${contactPhone})` : ''}
              </p>
              <p className="mt-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">
                {senderName} triggered SOS at {displayLocation}. Triage: {response.triage.level}.
                Heading to {targetHospitalName}. Live status: {typeof window !== 'undefined' ? window.location.origin : ''}/track/{response.caseId}
                {(caseStatus === 'ACCEPTED' || caseStatus === 'RECEIVED') && token
                  ? ` · ${ambulanceNumber} assigned · ETA ${ambulanceEta} min · Token ${token}`
                  : ''}
              </p>
            </section>
          )}

          <CaseTimeline status={caseStatus} token={token} />

          {selectedFacility && caseStatus === 'MATCHED' && (
            <section
              role="status"
              className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-display text-base font-bold text-amber-950">
                  Sent to {selectedFacility.name} — waiting for hospital acceptance
                </p>
                <p className="mt-1 text-xs text-amber-900">
                  Case <span className="font-mono font-semibold">{response.caseId}</span> is live on the hospital dashboard. Auto-refreshing every 3s.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRefreshStatus}
                className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Check now
              </button>
            </section>
          )}

          {(caseStatus === 'ACCEPTED' || caseStatus === 'RECEIVED') && token && (
            <section
              aria-label="Ambulance status"
              className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <Ambulance className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Ambulance dispatched
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={handleRefreshStatus}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Refresh status
                </button>
              </div>

              <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900 tabular-nums">
                    {ambulanceNumber} · ETA {ambulanceEta} min
                  </p>
                  {lastRefreshed && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Checked at {lastRefreshed}
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-left sm:text-right">
                  <p className="text-[11px] font-medium text-emerald-800">
                    Handoff token:
                  </p>
                  <p className="font-mono text-base font-bold tracking-wider tabular-nums text-emerald-900">
                    {token}
                  </p>
                </div>
              </div>

              {/* Status progression: Dispatched -> Picked up -> Arrived at hospital */}
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-semibold">
                {(['dispatched', 'picked_up', 'arrived'] as const).map((step, index) => {
                  const order = ['dispatched', 'picked_up', 'arrived'];
                  const currentIdx = order.indexOf(ambulanceStatus);
                  const isReached = index <= currentIdx;
                  const isCurrent = index === currentIdx;
                  return (
                    <div key={step} className="inline-flex items-center gap-2">
                      <span
                        className={`rounded-full border px-3 py-1 transition-colors ${
                          isCurrent
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : isReached
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-white text-slate-400'
                        }`}
                      >
                        {AMBULANCE_STATUS_LABELS[step]}
                      </span>
                      {index < 2 && (
                        <ArrowRight
                          className={`h-3.5 w-3.5 ${isReached ? 'text-emerald-600' : 'text-slate-300'}`}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {caseStatus === 'RECEIVED' && selectedFacility && token && (
            <section
              role="status"
              className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5 sm:p-6"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-display text-lg font-semibold text-emerald-950">
                      You&apos;re expected at {selectedFacility.name}. Show this token at the desk:{' '}
                      <span className="font-mono font-bold tabular-nums">{token}</span>.
                    </p>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-300 bg-emerald-600 px-3 py-1 text-xs font-semibold text-white">
                  Received
                </span>
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
              Ranked facilities
            </h2>
            <div className="space-y-3">
              {response.matches.map((facility, index) => (
                <FacilityCard
                  key={facility.facilityId}
                  facility={facility}
                  rank={index + 1}
                  selected={selectedFacility?.facilityId === facility.facilityId}
                  disabled={Boolean(selectedFacility) && selectedFacility?.facilityId !== facility.facilityId}
                  onSelect={handleSelectFacility}
                />
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
