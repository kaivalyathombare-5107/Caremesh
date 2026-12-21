import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown } from 'lucide-react';

const INTEGRATION_PILLARS = [
  {
    title: 'Open API and CSV export',
    description: 'Plugs directly into existing district and state health dashboards with open schemas.',
  },
  {
    title: 'SMS and IVR first',
    description: 'Runs on existing telecom infrastructure without requiring citizens to install an app.',
  },
  {
    title: 'Self-hostable and audit-logged',
    description: 'No vendor lock-in. Every dispatch, token, and supply transfer leaves a traceable record.',
  },
] as const;

const SAFETY_COMMITMENTS = [
  {
    label: '01',
    title: 'Non-diagnostic guidance',
    description:
      'Triage scores explain their clinical triggers, never diagnose conditions, never name prescription medicines, and escalate red-flag symptoms immediately.',
  },
  {
    label: '02',
    title: 'Consent-bound health data',
    description:
      'Profiles are shared solely with the receiving facility during an emergency after explicit patient consent — or bypassed cleanly in guest SOS mode.',
  },
  {
    label: '03',
    title: 'End-to-end traceable handoffs',
    description:
      'Every case ID, hospital acceptance, desk token, and supply transfer maintains a structured record for rapid desk confirmation and review.',
  },
] as const;

const FAQ_ITEMS = [
  {
    question: 'Do I need an account to trigger Emergency SOS?',
    answer:
      'No. Anyone in an emergency can continue as a guest directly to Emergency SOS without signing up. Creating a profile simply lets CareMesh send your blood group, allergies, and emergency contact automatically.',
  },
  {
    question: 'How does ambulance coordination work after I pick a hospital?',
    answer:
      'Once the receiving hospital accepts your case, an ambulance is assigned with an estimated arrival time and a handoff token. You see status updates from Dispatched to Picked up to Arrived at hospital.',
  },
  {
    question: 'Does the AI Health Guide diagnose medical conditions?',
    answer:
      'No. The guide only offers calm general next steps and immediately escalates potential emergencies to Emergency SOS. It never diagnoses illness or recommends prescription medicines.',
  },
  {
    question: 'Is the data shown in this preview live?',
    answer:
      'Yes. Patient SOS alerts, SMS simulator messages, bed/medicine counts, road-block flags, callbacks, and supply transfers are backed by the CareMesh API and SQLite database — with an automatic local outbox if connectivity drops.',
  },
] as const;

export function StandardsSection() {
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  return (
    <>
      {/* Public Health Infrastructure Band */}
      <section
        id="for-governments"
        className="scroll-mt-16 bg-[#252627] py-16 text-[#FAF7F2] sm:py-22"
      >
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-emerald-300">
                Public health infrastructure
              </p>
              <h2 className="mt-2 font-serif text-3xl font-semibold tracking-[-0.02em] text-[#FAF7F2] sm:text-4xl">
                Built to plug into what governments already have
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[#D2CBBC]">
                CareMesh operates as a lightweight coordination layer over existing hospital desks, ambulances, and telecom lines.
              </p>
            </div>

            <Link
              to="/government-integration"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#4A4B48] px-4 py-2.5 text-sm font-medium text-[#FAF7F2] transition-colors duration-150 hover:border-emerald-400 hover:text-emerald-300"
            >
              Read integration spec
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-12 grid grid-cols-1 divide-y divide-[#3E3E3B] border-t border-[#3E3E3B] md:grid-cols-3 md:divide-x md:divide-y-0">
            {INTEGRATION_PILLARS.map(({ title, description }) => (
              <div key={title} className="py-7 md:px-8 md:first:pl-0 md:last:pr-0">
                <h3 className="text-base font-semibold text-[#FAF7F2]">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#D2CBBC]">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Clinical Safety & Governance */}
      <section
        aria-label="Clinical safety and governance"
        className="border-b border-[#D2CBBC] bg-[#FAF7F2] py-16 sm:py-22"
      >
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-serif text-3xl font-semibold tracking-[-0.02em] text-[#252627] sm:text-4xl">
              Clear rules for clinical safety and patient trust
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[#52504A]">
              Emergency tools require predictable behavior, transparent reasoning, and strict privacy boundaries.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-8 border-t border-[#D2CBBC] pt-8 md:grid-cols-3">
            {SAFETY_COMMITMENTS.map(({ label, title, description }) => (
              <div key={label}>
                <p className="font-mono text-xs text-[#6E685C]">{label}</p>
                <h3 className="mt-2 text-base font-semibold text-[#252627]">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#52504A]">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Frequently Asked Questions — clean hairline list directly on canvas */}
      <section
        id="faq"
        aria-label="Frequently asked questions"
        className="scroll-mt-16 bg-[#F5F1E9] py-16 sm:py-22"
      >
        <div className="mx-auto max-w-[820px] px-4 sm:px-6 lg:px-8">
          <h2 className="font-serif text-3xl font-semibold tracking-[-0.02em] text-[#252627] sm:text-4xl">
            Frequently asked questions
          </h2>

          <div className="mt-8 divide-y divide-[#CFC7B8] border-y border-[#CFC7B8]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={item.question}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left transition-colors hover:text-emerald-800"
                  >
                    <span className="text-base font-semibold text-[#252627] sm:text-[17px]">
                      {item.question}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#6E685C] transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-emerald-700' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="pb-5 pr-8 text-sm leading-relaxed text-[#52504A]">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
}
