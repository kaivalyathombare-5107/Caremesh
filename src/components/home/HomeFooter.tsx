import { Link } from 'react-router-dom';
import { HOME_NAV_LINKS } from './HomeNavbar';
import { BrandLogo } from '../BrandLogo';

interface HomeFooterProps {
  onNavigateSection: (sectionId: string) => void;
}

export function HomeFooter({ onNavigateSection }: HomeFooterProps) {
  return (
    <footer className="border-t border-[#CFC7B8] bg-[#EAE5DB] text-[#52504A]">
      <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="md:col-span-5">
            <BrandLogo size="sm" />
            <p className="mt-2.5 max-w-xs text-sm leading-relaxed text-[#52504A]">
              Set up when you&apos;re calm. Get help when you&apos;re not.
            </p>
            <p className="mt-4 text-xs text-[#3D3C38]">
              Emergency dispatch (India):{' '}
              <a
                href="tel:112"
                className="font-mono font-semibold text-[#252627] underline underline-offset-2 hover:text-emerald-800"
              >
                112
              </a>
              {' · '}
              <a
                href="tel:108"
                className="font-mono font-semibold text-[#252627] underline underline-offset-2 hover:text-emerald-800"
              >
                108
              </a>
            </p>
          </div>

          <div className="md:col-span-3">
            <h3 className="text-sm font-semibold text-[#252627]">
              Platform
            </h3>
            <ul className="mt-3 space-y-2 text-sm">
              {HOME_NAV_LINKS.map((link) => (
                <li key={link.id}>
                  <a
                    href={`#${link.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigateSection(link.id);
                    }}
                    className="transition-colors hover:text-[#252627]"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="md:col-span-4">
            <h3 className="text-sm font-semibold text-[#252627]">
              Workspaces &amp; Docs
            </h3>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link to="/patient/sos" className="transition-colors hover:text-[#252627]">
                  Emergency SOS
                </Link>
              </li>
              <li>
                <Link to="/hospital" className="transition-colors hover:text-[#252627]">
                  Hospital dashboard
                </Link>
              </li>
              <li>
                <Link to="/coordinator" className="transition-colors hover:text-[#252627]">
                  Coordinator map
                </Link>
              </li>
              <li>
                <Link to="/sms" className="transition-colors hover:text-[#252627]">
                  SMS Simulator
                </Link>
              </li>
              <li>
                <Link to="/government-integration" className="transition-colors hover:text-[#252627]">
                  Integration specification
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-[#CFC7B8] pt-6 text-xs text-[#52504A] sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 CareMesh · Open-source emergency healthcare coordination.</span>
          <span>Not a substitute for official emergency services.</span>
        </div>
      </div>
    </footer>
  );
}
