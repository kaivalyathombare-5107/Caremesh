import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { DEMO_HANDOFF_TOKEN, DEMO_SOS_RESPONSE } from '../../lib/mockSos';

interface PassportStage {
  id: string;
  step: string;
  title: string;
  summary: string;
}

const STAGES: PassportStage[] = [
  {
    id: 'profile',
    step: '01',
    title: 'Health profile saved calmly',
    summary:
      'Age, blood group, allergies, medications, and emergency contact are recorded once before an emergency ever occurs.',
  },
  {
    id: 'triage',
    step: '02',
    title: 'Explainable triage summary',
    summary:
      'Typed or spoken symptoms receive a transparent urgency level and plain clinical triggers — never a hidden diagnosis.',
  },
  {
    id: 'match',
    step: '03',
    title: 'Right staffed hospital matched',
    summary:
      'Full or unstaffed facilities are skipped automatically so patients are routed only to a hospital ready to accept.',
  },
  {
    id: 'handoff',
    step: '04',
    title: 'We dispatch and confirm',
    summary:
      'The hospital accepts. An ambulance is assigned with a handoff token. Your family is notified. You see Received.',
  },
];

export function CasePassportSection() {
  const [activeIndex, setActiveIndex] = useState(3);

  const cityHospital = {
    ...DEMO_SOS_RESPONSE.matches[0],
    name: 'St. Martha’s Medical Centre',
    staffedBeds: 34,
  };
  const metroCare = {
    ...DEMO_SOS_RESPONSE.matches[1],
    name: 'Victoria Government Hospital',
    skippedReason: '0 staffed beds',
  };

  return (
    <section
      id="case-passport"
      className="scroll-mt-16 border-b border-[#D2CBBC] bg-[#FAF7F2] py-16 sm:py-22"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <h2 className="font-serif text-3xl font-semibold tracking-[-0.02em] text-[#252627] sm:text-4xl">
              How every emergency is recorded and handed off
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[#52504A]">
              One shared case record moves cleanly across patient, triage, hospital desk, ambulance, and family — readable and auditable at every step.
            </p>
          </div>

          <Link
            to="/patient/sos"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-emerald-800 underline decoration-emerald-700/40 underline-offset-4 transition-colors hover:text-emerald-900 hover:decoration-emerald-800"
          >
            Open SOS workflow
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-12 grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left: Clean ruled step selector (no thick left accent bar) */}
          <div className="divide-y divide-[#D2CBBC] border-y border-[#D2CBBC] lg:col-span-5">
            {STAGES.map((stage, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setActiveIndex(index)}
                  aria-pressed={isActive}
                  className={`flex w-full cursor-pointer items-start gap-4 px-4 py-5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 ${
                    isActive ? 'bg-[#EAE5DB]/80' : 'bg-transparent hover:bg-[#F5F1E9]'
                  }`}
                >
                  <span
                    className={`mt-0.5 shrink-0 font-mono text-xs font-semibold tabular-nums ${
                      isActive ? 'text-emerald-800' : 'text-[#6E685C]'
                    }`}
                  >
                    {stage.step}
                  </span>

                  <div className="min-w-0 flex-1">
                    <h3
                      className={`text-base font-semibold ${
                        isActive ? 'text-[#252627]' : 'text-[#3D3C38]'
                      }`}
                    >
                      {stage.title}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-[#52504A]">
                      {stage.summary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Flat institutional Case Passport sheet (hairline dividers only, no nested boxes) */}
          <div className="overflow-hidden rounded-md border border-[#CFC7B8] bg-[#F5F1E9] lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#3A3B3C] bg-[#252627] px-6 py-4 text-[#FAF7F2]">
              <div>
                <p className="text-xs text-[#D2CBBC]">Sample Case Passport</p>
                <p className="mt-0.5 font-mono text-lg font-medium tracking-tight tabular-nums text-[#FAF7F2]">
                  {DEMO_SOS_RESPONSE.caseId}
                </p>
              </div>
              <p className="text-xs font-medium text-emerald-300">
                Consent recorded
              </p>
            </div>

            <dl className="divide-y divide-[#D2CBBC]">
              <div
                className={`px-6 py-4 transition-opacity duration-150 ${
                  activeIndex >= 0 ? 'opacity-100' : 'opacity-40'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-sm font-semibold text-[#252627]">
                    01. Patient snapshot
                  </dt>
                  <dd className="text-xs font-medium text-emerald-800">Pre-filled</dd>
                </div>
                <dd className="mt-2 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                  <div>
                    <span className="block text-xs text-[#6E685C]">Age</span>
                    <span className="font-medium tabular-nums text-[#252627]">65 years</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#6E685C]">Blood group</span>
                    <span className="font-medium text-[#252627]">O+</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#6E685C]">Allergies</span>
                    <span className="font-medium text-[#252627]">Penicillin</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#6E685C]">Family contact</span>
                    <span className="font-medium text-[#252627]">Saved</span>
                  </div>
                </dd>
              </div>

              <div
                className={`px-6 py-4 transition-opacity duration-150 ${
                  activeIndex >= 1 ? 'opacity-100' : 'opacity-40'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-sm font-semibold text-[#252627]">
                    02. Triage reasoning
                  </dt>
                  <dd className="font-mono text-xs font-semibold tabular-nums text-red-700">
                    {DEMO_SOS_RESPONSE.triage.level} · {DEMO_SOS_RESPONSE.triage.score}
                  </dd>
                </div>
                <dd className="mt-1.5 text-sm text-[#52504A]">
                  {DEMO_SOS_RESPONSE.triage.reasons.join(' · ')}
                </dd>
              </div>

              <div
                className={`px-6 py-4 transition-opacity duration-150 ${
                  activeIndex >= 2 ? 'opacity-100' : 'opacity-40'
                }`}
              >
                <dt className="text-sm font-semibold text-[#252627]">
                  03. Hospital routing
                </dt>
                <dd className="mt-2 divide-y divide-[#DFD8CA] text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                    <span className="text-[#3D3C38]">
                      {metroCare.name} ({metroCare.distanceKm.toFixed(1)} km)
                    </span>
                    <span className="text-xs font-medium text-[#7A3535]">
                      Skipped — {metroCare.skippedReason}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                    <span className="font-medium text-[#252627]">
                      {cityHospital.name} ({cityHospital.distanceKm.toFixed(1)} km)
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-emerald-800">
                      Matched · {cityHospital.staffedBeds} staffed beds
                    </span>
                  </div>
                </dd>
              </div>

              <div
                className={`bg-[#FAF7F2] px-6 py-5 transition-opacity duration-150 ${
                  activeIndex >= 3 ? 'opacity-100' : 'opacity-40'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between">
                  <div>
                    <dt className="text-sm font-semibold text-[#252627]">
                      04. Ambulance dispatch and receipt
                    </dt>
                    <dd className="mt-1 text-sm text-[#52504A]">
                      Ambulance 108 assigned · ETA 9 min · Family SMS sent · Status: Received
                    </dd>
                  </div>
                  <dd className="shrink-0 font-mono text-base font-semibold tracking-wider tabular-nums text-[#252627]">
                    {DEMO_HANDOFF_TOKEN}
                  </dd>
                </div>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}
