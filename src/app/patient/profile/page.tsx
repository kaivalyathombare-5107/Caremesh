import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Pencil,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  BLOOD_GROUPS,
  CHRONIC_CONDITIONS,
  calculateProfileCompleteness,
  loadStoredUser,
  useStore,
  type HealthProfile,
} from '../../../lib/store';
import { api } from '../../../lib/api';

const BLOOD_GROUP_OPTIONS = [...BLOOD_GROUPS, 'Not sure'] as const;

const EMPTY_PROFILE: HealthProfile = {
  age: '',
  bloodGroup: '',
  allergies: '',
  medications: '',
  chronicConditions: [],
  emergencyContactName: '',
  emergencyContactPhone: '',
  consent: false,
};

interface FieldErrors {
  age?: string;
  emergencyContactPhone?: string;
  consent?: string;
}

function loadGlobalProfile(): HealthProfile | null {
  try {
    const raw = window.localStorage.getItem('caremesh_profile');
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const c = parsed as Record<string, unknown>;
    return {
      age: typeof c.age === 'string' ? c.age : typeof c.age === 'number' ? String(c.age) : '',
      bloodGroup: typeof c.bloodGroup === 'string' ? c.bloodGroup : '',
      allergies: typeof c.allergies === 'string' ? c.allergies : '',
      medications: typeof c.medications === 'string' ? c.medications : '',
      chronicConditions: Array.isArray(c.chronicConditions)
        ? c.chronicConditions.filter((item): item is string => typeof item === 'string')
        : [],
      emergencyContactName:
        typeof c.emergencyContactName === 'string' ? c.emergencyContactName : '',
      emergencyContactPhone:
        typeof c.emergencyContactPhone === 'string' ? c.emergencyContactPhone : '',
      consent: c.consent === true,
    };
  } catch {
    return null;
  }
}

function computeCompleteness(profile: HealthProfile): number {
  return calculateProfileCompleteness(profile);
}

export default function ProfilePage() {
  const { user, profile: storeProfile, saveProfile } = useStore();
  const storedUser = loadStoredUser();
  const activeUser = user ?? storedUser;
  const displayName = activeUser?.name?.trim() || 'Patient';

  const [savedProfile, setSavedProfile] = useState<HealthProfile | null>(() => {
    return storeProfile ?? (activeUser?.isGuest ? loadGlobalProfile() : null);
  });
  const [isEditing, setIsEditing] = useState(
    () => !(storeProfile ?? (activeUser?.isGuest ? loadGlobalProfile() : null)),
  );
  const [form, setForm] = useState<HealthProfile>(() => {
    return storeProfile ?? (activeUser?.isGuest ? loadGlobalProfile() : null) ?? EMPTY_PROFILE;
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 5500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const clearError = (field: keyof FieldErrors) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const toggleCondition = (condition: string) => {
    setForm((prev) => {
      if (condition === 'None') {
        const hasNone = prev.chronicConditions.includes('None');
        return {
          ...prev,
          chronicConditions: hasNone ? [] : ['None'],
        };
      }
      const withoutNone = prev.chronicConditions.filter((item) => item !== 'None');
      const exists = withoutNone.includes(condition);
      return {
        ...prev,
        chronicConditions: exists
          ? withoutNone.filter((item) => item !== condition)
          : [...withoutNone, condition],
      };
    });
  };

  const handleEdit = () => {
    setForm(savedProfile ?? EMPTY_PROFILE);
    setErrors({});
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setForm(savedProfile ?? EMPTY_PROFILE);
    setErrors({});
    setIsEditing(false);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const nextErrors: FieldErrors = {};
    const trimmedAge = form.age.trim();
    const ageNum = Number(trimmedAge);

    if (trimmedAge === '' || !Number.isFinite(ageNum) || ageNum < 0 || ageNum > 120) {
      nextErrors.age = 'Please enter a valid age between 0 and 120.';
    }

    const phoneDigits = form.emergencyContactPhone.replace(/\D/g, '');
    if (phoneDigits.length !== 10) {
      nextErrors.emergencyContactPhone = 'Please enter a valid 10-digit phone number.';
    }

    if (!form.consent) {
      nextErrors.consent =
        'Please confirm consent so CareMesh can share your profile during an emergency.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const normalized: HealthProfile = {
      age: trimmedAge,
      bloodGroup: form.bloodGroup.trim(),
      allergies: form.allergies.trim(),
      medications: form.medications.trim(),
      chronicConditions: form.chronicConditions,
      emergencyContactName: form.emergencyContactName.trim(),
      emergencyContactPhone: phoneDigits,
      consent: form.consent,
    };

    setErrors({});
    saveProfile(normalized);
    if (activeUser && !activeUser.isGuest && activeUser.phone) {
      void api.saveProfile(activeUser.phone, normalized).catch(() => {
        // Offline-first: per-phone localStorage already updated
      });
    } else {
      try {
        window.localStorage.setItem('caremesh_profile', JSON.stringify(normalized));
      } catch {
        // Ignore storage errors
      }
    }

    setSavedProfile(normalized);
    setForm(normalized);
    setIsEditing(false);
    setToast("Profile saved. In an emergency, we'll send this automatically.");
  };

  const activeForCompleteness = isEditing ? form : savedProfile ?? EMPTY_PROFILE;
  const completenessPercent = computeCompleteness(activeForCompleteness);

  return (
    <div className="mx-auto w-full max-w-[700px] space-y-6">
      {/* 1. Back link */}
      <div>
        <Link
          to="/patient"
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </Link>
      </div>

      {/* 2. Heading + live completeness indicator */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl font-bold tracking-[-0.02em] text-slate-900">
            Your health profile
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 sm:text-base">
            This is sent automatically when you press SOS — so you never have to explain it in an emergency.
          </p>
        </div>

        <p className="shrink-0 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-semibold tabular-nums text-emerald-800">
          Profile {completenessPercent}% complete
        </p>
      </div>

      {/* Success toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{toast}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast('')}
            aria-label="Dismiss notification"
            className="cursor-pointer rounded-md p-1 text-emerald-700 transition-colors hover:bg-emerald-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 3. Pre-filled emergency summary card (hospital-style view) */}
      {savedProfile && (
        <section
          aria-label="Pre-filled emergency card"
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md shadow-slate-900/5"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-emerald-700 px-6 py-4 text-white">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-emerald-100" aria-hidden="true" />
              <span className="text-sm font-semibold tracking-wide">
                Emergency Health Card
              </span>
            </div>

            {!isEditing && (
              <button
                type="button"
                onClick={handleEdit}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 px-6 py-5 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Name
              </p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {displayName}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Age
              </p>
              <p className="mt-1 text-base font-bold tabular-nums text-slate-900">
                {savedProfile.age ? `${savedProfile.age} yrs` : 'Not set'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Blood group
              </p>
              <p className="mt-1 text-base font-bold text-emerald-700">
                {savedProfile.bloodGroup || 'Not set'}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 4. Form (hidden when saved profile exists and Edit hasn't been clicked) */}
      {isEditing && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8"
        >
          {/* Age & Blood group */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-age"
                className="block text-sm font-semibold text-slate-900"
              >
                Age
              </label>
              <input
                id="profile-age"
                type="number"
                min={0}
                max={120}
                inputMode="numeric"
                value={form.age}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, age: e.target.value }));
                  clearError('age');
                }}
                placeholder="e.g. 34"
                aria-invalid={Boolean(errors.age)}
                aria-describedby={errors.age ? 'profile-age-error' : undefined}
                className="mt-1.5 block min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              {errors.age && (
                <p id="profile-age-error" className="mt-1.5 text-xs font-medium text-red-600">
                  {errors.age}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="profile-blood-group"
                className="block text-sm font-semibold text-slate-900"
              >
                Blood group
              </label>
              <select
                id="profile-blood-group"
                value={form.bloodGroup}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, bloodGroup: e.target.value }))
                }
                className="mt-1.5 block min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                <option value="">Select blood group</option>
                {BLOOD_GROUP_OPTIONS.map((group) => (
                  <option key={group} value={group}>
                    {group}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Allergies */}
          <div>
            <label
              htmlFor="profile-allergies"
              className="block text-sm font-semibold text-slate-900"
            >
              Allergies
            </label>
            <textarea
              id="profile-allergies"
              rows={2}
              value={form.allergies}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, allergies: e.target.value }))
              }
              placeholder="e.g. penicillin, peanuts — leave blank if none"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          {/* Current medications */}
          <div>
            <label
              htmlFor="profile-medications"
              className="block text-sm font-semibold text-slate-900"
            >
              Current medications
            </label>
            <textarea
              id="profile-medications"
              rows={2}
              value={form.medications}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, medications: e.target.value }))
              }
              placeholder="e.g. metformin 500mg, aspirin"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          {/* Chronic conditions multi-select chips */}
          <div>
            <p className="block text-sm font-semibold text-slate-900">
              Chronic conditions
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {CHRONIC_CONDITIONS.map((condition) => {
                const selected = form.chronicConditions.includes(condition);
                return (
                  <button
                    key={condition}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleCondition(condition)}
                    className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                      selected
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/60'
                    }`}
                  >
                    {condition}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Emergency contact name & phone */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-contact-name"
                className="block text-sm font-semibold text-slate-900"
              >
                Emergency contact name
              </label>
              <input
                id="profile-contact-name"
                type="text"
                value={form.emergencyContactName}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    emergencyContactName: e.target.value,
                  }))
                }
                placeholder="e.g. Rohan Sharma"
                className="mt-1.5 block min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="profile-contact-phone"
                className="block text-sm font-semibold text-slate-900"
              >
                Emergency contact phone
              </label>
              <input
                id="profile-contact-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={form.emergencyContactPhone}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setForm((prev) => ({
                    ...prev,
                    emergencyContactPhone: digits,
                  }));
                  clearError('emergencyContactPhone');
                }}
                placeholder="10-digit mobile number"
                aria-invalid={Boolean(errors.emergencyContactPhone)}
                aria-describedby={
                  errors.emergencyContactPhone ? 'profile-contact-phone-error' : undefined
                }
                className="mt-1.5 block min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              {errors.emergencyContactPhone && (
                <p
                  id="profile-contact-phone-error"
                  className="mt-1.5 text-xs font-medium text-red-600"
                >
                  {errors.emergencyContactPhone}
                </p>
              )}
            </div>
          </div>

          {/* Consent checkbox */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={form.consent}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, consent: e.target.checked }));
                  clearError('consent');
                }}
                aria-invalid={Boolean(errors.consent)}
                aria-describedby={errors.consent ? 'profile-consent-error' : undefined}
                className="mt-0.5 h-4.5 w-4.5 shrink-0 cursor-pointer rounded border-slate-300 text-emerald-600 accent-emerald-600 focus:ring-emerald-600"
              />
              <span className="text-sm leading-snug text-slate-700">
                I allow CareMesh to share my health profile with hospitals during an emergency.
              </span>
            </label>
            {errors.consent && (
              <p id="profile-consent-error" className="mt-2 text-xs font-medium text-red-600">
                {errors.consent}
              </p>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
            <button
              type="submit"
              className="inline-flex min-h-[50px] flex-1 cursor-pointer items-center justify-center rounded-xl bg-emerald-600 px-6 py-3 text-base font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              Save profile
            </button>

            {savedProfile && (
              <button
                type="button"
                onClick={handleCancelEdit}
                className="inline-flex min-h-[50px] cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                Cancel
              </button>
            )}
          </div>

          {/* Skip link only when no profile exists yet */}
          {!savedProfile && (
            <div className="text-center">
              <Link
                to="/patient"
                className="text-sm font-medium text-slate-500 underline decoration-slate-300 underline-offset-4 transition-colors hover:text-slate-800 hover:decoration-slate-500"
              >
                Skip for now
              </Link>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
