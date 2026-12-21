import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { MOCK_FACILITIES, type Facility } from '../../lib/mockFacilities';
import { api } from '../../lib/api';
import { getRoleHomePath, type User } from '../../lib/store';

interface HeroSectionProps {
  savedUser: User | null;
  onContinueAsGuest: () => void;
}

export function HeroSection({
  savedUser,
  onContinueAsGuest,
}: HeroSectionProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [facilities, setFacilities] = useState<Facility[]>(MOCK_FACILITIES);
  const [isLive, setIsLive] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getFacilities()
      .then((data) => {
        if (!active || data.length === 0) return;
        setFacilities(data);
        setIsLive(true);
      })
      .catch(() => {
        // Fallback silently to preview stats when API is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const stats = useMemo(() => {
    const totalFacilities = facilities.length;
    const totalStaffedBeds = facilities.reduce((sum, f) => sum + f.beds.staffed, 0);
    const acceptingCount = facilities.filter((f) => f.acceptingPatients && f.accessible !== false).length;
    return [
      { value: totalFacilities, label: 'Connected facilities' },
      { value: totalStaffedBeds, label: 'Staffed beds available' },
      { value: acceptingCount, label: 'Accepting emergencies' },
    ];
  }, [facilities]);

  return (
    <section
      aria-label="CareMesh introduction"
      className="relative w-full overflow-hidden border-b border-[#D2CBBC] bg-[#F5F1E9] lg:h-[540px] xl:h-[580px] 2xl:h-[600px]"
    >
      {/* Desktop right-anchored portrait sized to full hero height so the doctor is never cropped */}
      {!heroImgFailed && (
        <div
          aria-hidden="true"
          className="pointer-events-none hidden select-none lg:block lg:absolute lg:inset-y-0 lg:right-[-12px] lg:[mask-image:linear-gradient(to_right,transparent_0%,black_30%)]"
        >
          <img
            src="/assets/media/image_71e2eed8.png"
            alt=""
            onError={() => setHeroImgFailed(true)}
            className="block h-full w-auto max-w-none object-contain object-right-bottom mix-blend-multiply"
          />
        </div>
      )}

      {/* Soft linen backing behind left text column for crisp legibility on narrower laptops */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden lg:block lg:absolute lg:inset-y-0 lg:left-0 lg:w-[54%] lg:bg-gradient-to-r lg:from-[#F5F1E9] lg:via-[#F5F1E9]/88 lg:to-transparent"
      />

      {/* Content locked to the 1200px grid */}
      <div className="relative z-10 mx-auto max-w-[1200px] px-4 sm:px-6 lg:flex lg:h-full lg:items-center lg:px-8">
        <div className="w-full pt-12 pb-6 sm:pt-16 lg:max-w-[540px] lg:py-0">
          <p className="text-sm font-medium text-emerald-800">
            Emergency healthcare coordination · Open source
          </p>

          <h1
            className="mt-4 font-serif font-semibold tracking-[-0.025em] text-[#252627]"
            style={{
              fontSize: 'clamp(2.15rem, 3.8vw, 3.25rem)',
              lineHeight: 1.08,
            }}
          >
            Right care, right away.
          </h1>

          <p className="mt-5 max-w-lg text-base leading-relaxed text-[#52504A] sm:text-[1.0625rem]">
            Save your medical profile once while calm. In an emergency, CareMesh matches you to a verified hospital ready to accept — and dispatches an ambulance with a handoff token.
          </p>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            {savedUser ? (
              <Link
                to={getRoleHomePath(savedUser.role)}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap rounded-md bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E9]"
              >
                Open dashboard
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/join"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap rounded-md bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E9]"
              >
                Create free profile
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}

            <button
              type="button"
              onClick={onContinueAsGuest}
              aria-describedby="guest-sos-note"
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md bg-red-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E9]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Emergency SOS (Guest)
            </button>
          </div>

          <p id="guest-sos-note" className="mt-3 text-xs text-[#5C5549]">
            No sign-up required for Guest SOS. Life-threatening emergency? Call{' '}
            <a href="tel:112" className="font-mono font-semibold text-[#252627] underline underline-offset-2 hover:text-red-700">
              112
            </a>{' '}
            or{' '}
            <a href="tel:108" className="font-mono font-semibold text-[#252627] underline underline-offset-2 hover:text-red-700">
              108
            </a>{' '}
            immediately.
          </p>

          <dl className="mt-8 grid grid-cols-3 gap-4 border-t border-[#D2CBBC] pt-5 sm:gap-6">
            {stats.map((st) => (
              <div key={st.label}>
                <dt className="text-xs font-medium text-[#5C5549]">{st.label}</dt>
                <dd className="mt-1 font-serif text-2xl font-semibold tabular-nums text-[#252627] sm:text-3xl">
                  {st.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[11px] font-medium text-[#6E685C]">
            {isLive ? 'Live regional counts · Bengaluru' : 'Illustrative regional dataset · Bengaluru (preview)'}
          </p>
        </div>
      </div>

      {/* Mobile & Tablet portrait cleanly framed below copy */}
      {!heroImgFailed && (
        <div className="relative mt-2 w-full overflow-hidden lg:hidden">
          <div className="aspect-[16/10] w-full">
            <img
              src="/assets/media/image_71e2eed8.png"
              alt="Doctor wearing a stethoscope standing in a bright hospital corridor"
              onError={() => setHeroImgFailed(true)}
              className="h-full w-full object-cover object-[78%_14%] mix-blend-multiply"
            />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-[#F5F1E9] to-transparent"
          />
        </div>
      )}
    </section>
  );
}
