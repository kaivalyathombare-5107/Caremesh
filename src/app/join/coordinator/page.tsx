import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, HeartPulse, Info } from 'lucide-react';
import { useStore } from '../../../lib/store';
import { api } from '../../../lib/api';

const DEMO_OTP = '1234';

interface FieldErrors {
  name?: string;
  phone?: string;
  region?: string;
  otp?: string;
}

export default function JoinCoordinatorPage() {
  const navigate = useNavigate();
  const { setUser } = useStore();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [region, setRegion] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  const clearError = (field: keyof FieldErrors) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const validateDetails = (): FieldErrors => {
    const nextErrors: FieldErrors = {};
    if (!name.trim()) {
      nextErrors.name = 'Please enter your full name.';
    }
    const digitsOnly = phone.replace(/\D/g, '');
    if (digitsOnly.length !== 10) {
      nextErrors.phone = 'Please enter a valid 10-digit phone number.';
    }
    if (!region.trim()) {
      nextErrors.region = 'Please enter your region.';
    }
    return nextErrors;
  };

  const handleSendOtp = () => {
    const nextErrors = validateDetails();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setPhone(phone.replace(/\D/g, ''));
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

    const nextErrors = validateDetails();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const digitsOnly = phone.replace(/\D/g, '');
    setErrors({});
    void api.verifyAuth({
      name: name.trim(),
      phone: digitsOnly,
      otp: otp.trim() || DEMO_OTP,
      role: 'coordinator',
      region: region.trim(),
    }).catch(() => {
      // Offline-first fallback
    });
    setUser({
      name: name.trim(),
      phone: digitsOnly,
      region: region.trim(),
      role: 'coordinator',
      isGuest: false,
    });
    navigate('/coordinator');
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
              Register as a coordinator
            </h1>
            <p className="mt-2 text-sm text-[#52504A] sm:text-base">
              You&apos;ll see region-wide facility status and supply allocation.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-7 space-y-5">
            {/* Full name */}
            <div>
              <label
                htmlFor="coordinator-name"
                className="block text-sm font-semibold text-[#252627]"
              >
                Full name
              </label>
              <input
                id="coordinator-name"
                type="text"
                autoComplete="name"
                value={name}
                disabled={otpVerified}
                onChange={(e) => {
                  setName(e.target.value);
                  clearError('name');
                }}
                placeholder="e.g. Arjun Mehta"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'coordinator-name-error' : undefined}
                className="mt-1.5 block min-h-[46px] w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2.5 text-sm text-[#252627] placeholder:text-[#8C8373] transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-[#EAE5DB]/60 disabled:text-[#52504A]"
              />
              {errors.name && (
                <p id="coordinator-name-error" className="mt-1.5 text-xs font-medium text-red-600">
                  {errors.name}
                </p>
              )}
            </div>

            {/* Region */}
            <div>
              <label
                htmlFor="coordinator-region"
                className="block text-sm font-semibold text-[#252627]"
              >
                Region
              </label>
              <input
                id="coordinator-region"
                type="text"
                value={region}
                disabled={otpVerified}
                onChange={(e) => {
                  setRegion(e.target.value);
                  clearError('region');
                }}
                placeholder="e.g. Delhi, Mumbai, Karnataka"
                aria-invalid={Boolean(errors.region)}
                aria-describedby={errors.region ? 'coordinator-region-error' : undefined}
                className="mt-1.5 block min-h-[46px] w-full rounded-xl border border-[#D2CBBC] bg-white px-3.5 py-2.5 text-sm text-[#252627] placeholder:text-[#8C8373] transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-[#EAE5DB]/60 disabled:text-[#52504A]"
              />
              {errors.region && (
                <p id="coordinator-region-error" className="mt-1.5 text-xs font-medium text-red-600">
                  {errors.region}
                </p>
              )}
            </div>

            {/* Phone number */}
            <div>
              <label
                htmlFor="coordinator-phone"
                className="block text-sm font-semibold text-[#252627]"
              >
                Phone number
              </label>
              <div className="mt-1.5 flex gap-2.5">
                <input
                  id="coordinator-phone"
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
                  aria-describedby={errors.phone ? 'coordinator-phone-error' : undefined}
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
                <p id="coordinator-phone-error" className="mt-1.5 text-xs font-medium text-red-600">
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
                    htmlFor="coordinator-otp"
                    className="block text-sm font-semibold text-[#252627]"
                  >
                    Enter 4-digit OTP
                  </label>
                  <div className="mt-1.5 flex gap-2.5">
                    <input
                      id="coordinator-otp"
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
                      aria-describedby={errors.otp ? 'coordinator-otp-error' : undefined}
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
                    <p id="coordinator-otp-error" className="mt-1.5 text-xs font-medium text-red-600">
                      {errors.otp}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Verified badge + Final Submit */}
            {otpVerified && (
              <>
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
                  <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>Phone number verified.</span>
                </div>

                <button
                  type="submit"
                  className="inline-flex min-h-[50px] w-full cursor-pointer items-center justify-center rounded-xl bg-emerald-700 px-6 py-3 text-base font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF7F2]"
                >
                  Complete coordinator registration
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
