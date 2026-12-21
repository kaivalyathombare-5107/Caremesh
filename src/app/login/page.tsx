import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, Network, UserRound } from 'lucide-react';
import { getRoleHomePath, useStore, type UserRole } from '../../lib/store';
import { api } from '../../lib/api';

const DEMO_OTP = '1234';

interface RoleOption {
  role: UserRole;
  title: string;
  description: string;
  icon: typeof UserRound;
}

const ROLE_OPTIONS: RoleOption[] = [
  {
    role: 'patient',
    title: 'Patient',
    description: 'Manage your health profile, find nearby hospitals, and use Emergency SOS.',
    icon: UserRound,
  },
  {
    role: 'hospital',
    title: 'Hospital',
    description: 'Receive incoming SOS alerts, track bed capacity, and request supplies.',
    icon: Building2,
  },
  {
    role: 'coordinator',
    title: 'Coordinator',
    description: 'Monitor the live map, allocate medical supplies, and export reports.',
    icon: Network,
  },
];

export default function LoginPage() {
  const navigate = useNavigate();
  const { setUser, login, continueAsGuest, saveProfile } = useStore();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');

  const handleStepOneSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const digitsOnly = phone.replace(/\D/g, '');

    if (!trimmedName) {
      setError('Please enter your full name.');
      return;
    }
    if (digitsOnly.length !== 10) {
      setError('Please enter a valid 10-digit phone number.');
      return;
    }

    setPhone(digitsOnly);
    setError('');
    setStep(2);
  };

  const handleStepTwoSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (otp.trim() !== DEMO_OTP) {
      setError(`Please enter the 4-digit code shown on screen (${DEMO_OTP}).`);
      return;
    }
    setError('');
    setStep(3);
  };

  const handleSelectRole = async (role: UserRole) => {
    try {
      const res = await api.verifyAuth({ name: name.trim(), phone, otp: otp.trim() || DEMO_OTP, role });
      setUser(res.user);
      if (res.profile) {
        saveProfile(res.profile);
      }
      navigate(getRoleHomePath(res.user.role));
    } catch {
      const saved = login(name, phone, role);
      navigate(getRoleHomePath(saved.role));
    }
  };

  const handleContinueAsGuest = () => {
    continueAsGuest();
    navigate('/patient/sos');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F1E9] text-[#252627]">
      <header className="border-b border-[#D2CBBC] bg-[#FAF7F2]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="shrink-0 whitespace-nowrap rounded-sm font-serif text-[21px] font-bold tracking-[-0.025em] text-[#252627] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          >
            CareMesh
          </Link>
          <Link
            to="/"
            className="shrink-0 whitespace-nowrap text-sm font-medium text-[#52504A] transition-colors hover:text-[#252627]"
          >
            Back
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="rounded-lg border border-[#CFC7B8] bg-[#FAF7F2] p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs font-medium text-slate-500">
              Step {step} of 3
            </p>
            {step > 1 && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep(step === 3 ? 2 : 1);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-sm"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </button>
            )}
          </div>

          {step === 1 && (
            <form onSubmit={handleStepOneSubmit} noValidate className="mt-4">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
                Sign in to CareMesh
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Enter your full name and 10-digit phone number to continue.
              </p>

              <div className="mt-6 space-y-4">
                <div>
                  <label htmlFor="full-name" className="block text-sm font-medium text-slate-700">
                    Full name
                  </label>
                  <input
                    id="full-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="Alex Rivera"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>

                <div>
                  <label htmlFor="phone-number" className="block text-sm font-medium text-slate-700">
                    Phone number
                  </label>
                  <input
                    id="phone-number"
                    name="phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                      if (error) setError('');
                    }}
                    placeholder="9876543210"
                    className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-base tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
              </div>

              {error && (
                <p role="alert" className="mt-4 text-sm font-medium text-red-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="mt-6 flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-lg bg-emerald-600 px-6 py-3 text-base font-semibold text-white transition-colors duration-150 hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
              >
                Send verification code
              </button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleStepTwoSubmit} noValidate className="mt-4">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
                Verify your phone
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Enter the 4-digit verification code for <span className="font-mono tabular-nums text-slate-900">{phone}</span>.
              </p>

              <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                Demo OTP: <span className="font-mono font-semibold tabular-nums tracking-widest">{DEMO_OTP}</span>
              </div>

              <div className="mt-5">
                <label htmlFor="otp-code" className="block text-sm font-medium text-slate-700">
                  4-digit code
                </label>
                <input
                  id="otp-code"
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={4}
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, '').slice(0, 4));
                    if (error) setError('');
                  }}
                  placeholder="1234"
                  className="mt-1.5 block min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-center font-mono text-xl font-semibold tracking-[0.4em] tabular-nums text-slate-900 placeholder:text-slate-300 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>

              {error && (
                <p role="alert" className="mt-4 text-sm font-medium text-red-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="mt-6 flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-lg bg-emerald-600 px-6 py-3 text-base font-semibold text-white transition-colors duration-150 hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
              >
                Verify code
              </button>
            </form>
          )}

          {step === 3 && (
            <div className="mt-4">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
                Choose your role
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Select how you&apos;ll use CareMesh, {name.trim()}.
              </p>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
                {ROLE_OPTIONS.map(({ role, title, description, icon: Icon }) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => handleSelectRole(role)}
                    className="flex min-h-[160px] cursor-pointer flex-col items-start rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors duration-150 hover:border-emerald-600 hover:bg-emerald-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="mt-4 font-display text-lg font-semibold text-slate-900">
                      {title}
                    </span>
                    <span className="mt-1.5 text-sm leading-relaxed text-slate-600">
                      {description}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-5 text-center">
            <button
              type="button"
              onClick={handleContinueAsGuest}
              className="cursor-pointer text-sm font-medium text-slate-600 underline underline-offset-4 transition-colors hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-sm"
            >
              In an emergency? Continue as Guest
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
