import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  HeartPulse,
  Info,
} from 'lucide-react';
import {
  BLOOD_GROUPS,
  CHRONIC_CONDITIONS,
  getProfileStorageKey,
  useStore,
  type HealthProfile,
} from '../../../lib/store';
import { api } from '../../../lib/api';

const DEMO_OTP = '1234';

const EMPTY_PROFILE: HealthProfile = {
  age: '',
  bloodGroup: '',
  allergies: '',
  medications: '',
  chronicConditions: [],
  emergencyContactName: '',
  emergencyContactPhone: '',
  consent: true,
};

interface FieldErrors {
  name?: string;
  phone?: string;
  otp?: string;
  age?: string;
  emergencyContactPhone?: string;
}

export default function JoinPatientPage() {
  const navigate = useNavigate();
  const { login } = useStore();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [addProfileNow, setAddProfileNow] = useState(false);
  const [profileForm, setProfileForm] = useState<HealthProfile>(EMPTY_PROFILE);
  const [errors, setErrors] = useState<FieldErrors>({});

  const clearError = (field: keyof FieldErrors) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const handleSendOtp = () => {
    const nextErrors: FieldErrors = {};
    const trimmedName = name.trim();
    const digitsOnly = phone.replace(/\D/g, '');

    if (!trimmedName) {
      nextErrors.name = 'Please enter your full name.';
    }
    if (digitsOnly.length !== 10) {
      nextErrors.phone = 'Please enter a valid 10-digit phone number.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setPhone(digitsOnly);
    setErrors({});
    setOtpSent(true);
  };

  const handleVerifyOtp = () => {
    if (otp.trim() !== DEMO_OTP) {
      setErrors({ otp: 'Incorrect OTP, try again' });
      return;
    }
    setErrors({});
    setOtpVerified(true);
  };

  const toggleCondition = (condition: string) => {
    setProfileForm((prev) => {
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

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (!otpSent) {
      handleSendOtp();
      return;
    }

    if (!otpVerified) {
      handleVerifyOtp();
      return;
    }

    const nextErrors: FieldErrors = {};
    const trimmedName = name.trim();
    const digitsOnly = phone.replace(/\D/g, '');

    if (!trimmedName) {
      nextErrors.name = 'Please enter your full name.';
    }
    if (digitsOnly.length !== 10) {
      nextErrors.phone = 'Please enter a valid 10-digit phone number.';
    }

    if (addProfileNow) {
      const trimmedAge = profileForm.age.trim();
      if (trimmedAge !== '') {
        const ageNum = Number(trimmedAge);
        if (!Number.isFinite(ageNum) || ageNum < 1 || ageNum > 120) {
          nextErrors.age = 'Please enter an age between 1 and 120.';
        }
      }

      const contactDigits = profileForm.emergencyContactPhone.replace(/\D/g, '');
      if (contactDigits !== '' && contactDigits.length !== 10) {
        nextErrors.emergencyContactPhone = 'Please enter a valid 10-digit phone number.';
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});

    if (addProfileNow) {
      const normalizedProfile: HealthProfile = {
        age: profileForm.age.trim(),
        bloodGroup: profileForm.bloodGroup.trim(),
        allergies: profileForm.allergies.trim(),
        medications: profileForm.medications.trim(),
        chronicConditions: profileForm.chronicConditions,
        emergencyContactName: profileForm.emergencyContactName.trim(),
        emergencyContactPhone: profileForm.emergencyContactPhone.replace(/\D/g, '').slice(0, 10),
        consent: true,
      };
      try {
        window.localStorage.setItem(getProfileStorageKey(digitsOnly), JSON.stringify(normalizedProfile));
      } catch {
        // Ignore storage quota errors
      }
      void api.saveProfile(digitsOnly, normalizedProfile).catch(() => {
        // Offline-first fallback
      });
    }

    void api.verifyAuth({
      name: trimmedName,
      phone: digitsOnly,
      otp: otp.trim() || DEMO_OTP,
      role: 'patient',
    }).catch(() => {
      // Offline-first fallback
    });

    login(trimmedName, digitsOnly, 'patient');
    navigate('/patient');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F1E9] text-[#252627]">
      {/* Top minimal bar */}
      <header className="border-b border-[#D2CBBC] bg-[#FAF7F2]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[600px] items-center justify-between px-4 sm:px-6">
          <Link
            to="/join"
            className="inline-flex items-center gap-1.5 rounded-md py-1.5 text-sm font-medium text-[#52504A] transition-colors hover:text-[#252627] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF7F2]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back</span>
          </Link>

          <Link
            to="/"
            className="inline-flex items-center gap-2 font-serif text-lg font-bold tracking-[-0.015em] text-[#252627] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-md"
          >
            <span className="flex h-7.5 w-7.5 items-center justify-center rounded-md bg-emerald-700 text-white">
              <HeartPulse className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>CareMesh</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[600px] flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <div className="rounded-2xl border border-[#D2CBBC] bg-[#FAF7F2] p-6 shadow-xs sm:p-8">
          <div>
            <h1 className="font-serif text-2xl font-bold tracking-[-0.02em] text-[#252627] sm:text-3xl">
              Create your patient account
            </h1>
            <p className="mt-2 text-sm text-[#52504A] sm:text-base">
              We only need your name and phone to get started.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-7 space-y-5">
            {/* Full name */}
            <div>
              <label
                htmlFor="patient-name"
                className="block text-sm font-semibold text-[#252627]"
              >
                Full name
              </label>
              <input
                id="patient-name"
                type="text"
                autoComplete="name"
                value={name}
                disabled={otpVerified}
                onChange={(e) => {
                  setName(e.target.value);
                  clearError('name');
                }}
                placeholder="e.g. Priya Sharma"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'patient-name-error' : undefined}
                className="mt-1.5 block min-h-[46px] w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2.5 text-sm text-[#252627] placeholder:text-[#8C8373] transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-[#EAE5DB]/60 disabled:text-[#52504A]"
              />
              {errors.name && (
                <p id="patient-name-error" className="mt-1.5 text-xs font-medium text-red-600">
                  {errors.name}
                </p>
              )}
            </div>

            {/* Phone number */}
            <div>
              <label
                htmlFor="patient-phone"
                className="block text-sm font-semibold text-[#252627]"
              >
                Phone number
              </label>
              <div className="mt-1.5 flex gap-2.5">
                <input
                  id="patient-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={10}
                  value={phone}
                  disabled={otpVerified}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                    setPhone(digits);
                    clearError('phone');
                    if (otpSent && !otpVerified) {
                      setOtpSent(false);
                      setOtp('');
                    }
                  }}
                  placeholder="10-digit mobile number"
                  aria-invalid={Boolean(errors.phone)}
                  aria-describedby={errors.phone ? 'patient-phone-error' : undefined}
                  className="block min-h-[46px] flex-1 rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2.5 text-sm tabular-nums text-[#252627] placeholder:text-[#8C8373] transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-[#EAE5DB]/60 disabled:text-[#52504A]"
                />
                {!otpVerified && (
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    className="inline-flex min-h-[46px] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF7F2]"
                  >
                    {otpSent ? 'Resend OTP' : 'Send OTP'}
                  </button>
                )}
              </div>
              {errors.phone && (
                <p id="patient-phone-error" className="mt-1.5 text-xs font-medium text-red-600">
                  {errors.phone}
                </p>
              )}
            </div>

            {/* Simulated OTP Step */}
            {otpSent && !otpVerified && (
              <div className="space-y-4 rounded-xl border border-[#D2CBBC] bg-[#F5F1E9] p-4 sm:p-5">
                <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>
                    <strong className="font-semibold">Demo OTP: {DEMO_OTP}</strong> — simulated verification (no real SMS sent).
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="patient-otp"
                    className="block text-sm font-semibold text-[#252627]"
                  >
                    Enter 4-digit OTP
                  </label>
                  <div className="mt-1.5 flex gap-2.5">
                    <input
                      id="patient-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={4}
                      value={otp}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                        setOtp(digits);
                        clearError('otp');
                      }}
                      placeholder="1234"
                      aria-invalid={Boolean(errors.otp)}
                      aria-describedby={errors.otp ? 'patient-otp-error' : undefined}
                      className="block min-h-[46px] flex-1 rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2.5 font-mono text-base tracking-[0.25em] tabular-nums text-[#252627] placeholder:tracking-normal placeholder:text-[#8C8373] transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyOtp}
                      className="inline-flex min-h-[46px] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl bg-[#252627] px-5 py-2.5 text-sm font-semibold text-[#FAF7F2] transition-colors hover:bg-[#3A3B3C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#252627] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E9]"
                    >
                      Verify
                    </button>
                  </div>
                  {errors.otp && (
                    <p id="patient-otp-error" className="mt-1.5 text-xs font-medium text-red-600">
                      {errors.otp}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Verified badge + Optional Health Profile toggle */}
            {otpVerified && (
              <>
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
                  <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>Phone number verified.</span>
                </div>

                {/* Optional profile toggle (default OFF) */}
                <div className="rounded-xl border border-[#D2CBBC] bg-[#F5F1E9] p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-[#252627]">
                        Add my health profile now
                      </p>
                      <p className="mt-0.5 text-xs text-[#52504A]">
                        Optional — you can also complete this later on your dashboard.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={addProfileNow}
                      aria-label="Add my health profile now"
                      onClick={() => setAddProfileNow((prev) => !prev)}
                      className={`relative inline-flex h-6.5 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E9] ${
                        addProfileNow ? 'bg-emerald-700' : 'bg-[#C6BEB0]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                          addProfileNow ? 'translate-x-4.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {addProfileNow && (
                    <div className="mt-5 space-y-4 border-t border-[#D2CBBC] pt-5">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="profile-age"
                            className="block text-sm font-medium text-[#252627]"
                          >
                            Age
                          </label>
                          <input
                            id="profile-age"
                            type="number"
                            min={1}
                            max={120}
                            inputMode="numeric"
                            value={profileForm.age}
                            onChange={(e) => {
                              setProfileForm((prev) => ({ ...prev, age: e.target.value }));
                              clearError('age');
                            }}
                            placeholder="e.g. 34"
                            aria-invalid={Boolean(errors.age)}
                            aria-describedby={errors.age ? 'profile-age-error' : undefined}
                            className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2 text-sm tabular-nums text-[#252627] placeholder:text-[#8C8373] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                          />
                          {errors.age && (
                            <p id="profile-age-error" className="mt-1 text-xs font-medium text-red-600">
                              {errors.age}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="profile-blood"
                            className="block text-sm font-medium text-[#252627]"
                          >
                            Blood group
                          </label>
                          <select
                            id="profile-blood"
                            value={profileForm.bloodGroup}
                            onChange={(e) =>
                              setProfileForm((prev) => ({ ...prev, bloodGroup: e.target.value }))
                            }
                            className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2 text-sm text-[#252627] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                          >
                            <option value="">Select blood group</option>
                            {BLOOD_GROUPS.map((group) => (
                              <option key={group} value={group}>
                                {group}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="profile-allergies"
                          className="block text-sm font-medium text-[#252627]"
                        >
                          Allergies
                        </label>
                        <textarea
                          id="profile-allergies"
                          rows={2}
                          value={profileForm.allergies}
                          onChange={(e) =>
                            setProfileForm((prev) => ({ ...prev, allergies: e.target.value }))
                          }
                          placeholder="e.g. Penicillin, peanuts, or None"
                          className="mt-1.5 block w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2.5 text-sm text-[#252627] placeholder:text-[#8C8373] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="profile-meds"
                          className="block text-sm font-medium text-[#252627]"
                        >
                          Current medications
                        </label>
                        <textarea
                          id="profile-meds"
                          rows={2}
                          value={profileForm.medications}
                          onChange={(e) =>
                            setProfileForm((prev) => ({ ...prev, medications: e.target.value }))
                          }
                          placeholder="e.g. Metformin 500mg, or None"
                          className="mt-1.5 block w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2.5 text-sm text-[#252627] placeholder:text-[#8C8373] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                        />
                      </div>

                      <div>
                        <p className="block text-sm font-medium text-[#252627]">
                          Chronic conditions
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {CHRONIC_CONDITIONS.map((condition) => {
                            const selected = profileForm.chronicConditions.includes(condition);
                            return (
                              <button
                                key={condition}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => toggleCondition(condition)}
                                className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                                  selected
                                    ? 'border-emerald-700 bg-emerald-700 text-white'
                                    : 'border-[#D2CBBC] bg-white text-[#3D3C38] hover:border-emerald-400 hover:bg-emerald-50/60'
                                }`}
                              >
                                {condition}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="profile-contact-name"
                            className="block text-sm font-medium text-[#252627]"
                          >
                            Emergency contact name
                          </label>
                          <input
                            id="profile-contact-name"
                            type="text"
                            value={profileForm.emergencyContactName}
                            onChange={(e) =>
                              setProfileForm((prev) => ({
                                ...prev,
                                emergencyContactName: e.target.value,
                              }))
                            }
                            placeholder="e.g. Rohan Sharma"
                            className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2 text-sm text-[#252627] placeholder:text-[#8C8373] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="profile-contact-phone"
                            className="block text-sm font-medium text-[#252627]"
                          >
                            Emergency contact phone
                          </label>
                          <input
                            id="profile-contact-phone"
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            value={profileForm.emergencyContactPhone}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                              setProfileForm((prev) => ({
                                ...prev,
                                emergencyContactPhone: digits,
                              }));
                              clearError('emergencyContactPhone');
                            }}
                            placeholder="10-digit number"
                            aria-invalid={Boolean(errors.emergencyContactPhone)}
                            aria-describedby={
                              errors.emergencyContactPhone
                                ? 'profile-contact-phone-error'
                                : undefined
                            }
                            className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2 text-sm tabular-nums text-[#252627] placeholder:text-[#8C8373] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                          />
                          {errors.emergencyContactPhone && (
                            <p
                              id="profile-contact-phone-error"
                              className="mt-1 text-xs font-medium text-red-600"
                            >
                              {errors.emergencyContactPhone}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Final Submit Button */}
                <button
                  type="submit"
                  className="inline-flex min-h-[50px] w-full cursor-pointer items-center justify-center rounded-xl bg-emerald-700 px-6 py-3 text-base font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF7F2]"
                >
                  Create patient account
                </button>
              </>
            )}
          </form>
        </div>

        {/* Bottom link */}
        <p className="mt-6 text-center text-sm text-[#52504A]">
          Already registered?{' '}
          <Link
            to="/login"
            className="font-semibold text-emerald-700 underline decoration-emerald-400 underline-offset-4 transition-colors hover:text-emerald-800 hover:decoration-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-sm"
          >
            Login
          </Link>
        </p>
      </main>
    </div>
  );
}
