import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { useStore, type UserRole } from '../lib/store';

interface NavItem {
  label: string;
  href: string;
  isEmergency?: boolean;
}

const NAV_BY_ROLE: Record<UserRole, NavItem[]> = {
  patient: [
    { label: 'Home', href: '/patient' },
    { label: 'Nearby', href: '/patient/nearby' },
    { label: 'SMS Sim', href: '/sms' },
    { label: 'Emergency SOS', href: '/patient/sos', isEmergency: true },
    { label: 'Health Guide', href: '/patient/guide' },
    { label: 'Profile', href: '/patient/profile' },
  ],
  hospital: [
    { label: 'Incoming SOS', href: '/hospital' },
    { label: 'Capacity', href: '/hospital/capacity' },
    { label: 'Callbacks', href: '/hospital/callbacks' },
    { label: 'SMS Sim', href: '/sms' },
  ],
  coordinator: [
    { label: 'Live Map', href: '/coordinator' },
    { label: 'Supply Allocation', href: '/coordinator/allocation' },
    { label: 'SMS Sim', href: '/sms' },
    { label: 'Export', href: '/coordinator/export' },
  ],
};

interface NavbarProps {
  role: UserRole;
}

export function Navbar({ role }: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { logout } = useStore();

  const items = NAV_BY_ROLE[role];
  const standardItems = items.filter((item) => !item.isEmergency);
  const emergencyItem = items.find((item) => item.isEmergency);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const handleLogout = () => {
    logout();
    setMenuOpen(false);
    navigate('/');
  };

  const isActive = (href: string) => pathname === href;

  return (
    <header className="sticky top-0 z-40 border-b border-[#D2CBBC] bg-[#FAF7F2]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <Link
          to="/"
          className="shrink-0 whitespace-nowrap rounded-sm font-serif text-[21px] font-bold tracking-[-0.025em] text-[#252627] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF7F2]"
        >
          CareMesh
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-6 md:flex"
        >
          {standardItems.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                to={item.href}
                className={`shrink-0 whitespace-nowrap rounded-sm py-1 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 ${
                  active
                    ? 'text-[#252627] underline decoration-emerald-700 decoration-2 underline-offset-8'
                    : 'text-[#52504A] hover:text-[#252627]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden shrink-0 items-center gap-3 md:flex">
          {emergencyItem && (
            <Link
              to={emergencyItem.href}
              aria-current={isActive(emergencyItem.href) ? 'page' : undefined}
              className="shrink-0 whitespace-nowrap rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF7F2]"
            >
              {emergencyItem.label}
            </Link>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CFC7B8] bg-transparent px-3 py-2 text-sm font-medium text-[#3D3C38] transition-colors duration-150 hover:border-[#ABA393] hover:bg-[#EAE5DB] hover:text-[#252627] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Log out
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-menu"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-md text-[#252627] transition-colors duration-150 hover:bg-[#EAE5DB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 md:hidden"
        >
          {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>

      {menuOpen && (
        <nav
          id="mobile-nav-menu"
          aria-label="Mobile navigation"
          className="border-t border-[#D2CBBC] bg-[#FAF7F2] px-4 py-3 md:hidden"
        >
          <div className="flex flex-col divide-y divide-[#E3DDD0]">
            {items.map((item) => {
              const active = isActive(item.href);
              if (item.isEmergency) {
                return (
                  <Link
                    key={item.href}
                    to={item.href}
                    aria-current={active ? 'page' : undefined}
                    className="my-2 flex min-h-[44px] items-center justify-center rounded-md bg-red-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-800"
                  >
                    {item.label}
                  </Link>
                );
              }
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[44px] items-center text-sm font-medium transition-colors duration-150 ${
                    active ? 'font-semibold text-emerald-800' : 'text-[#3D3C38] hover:text-[#252627]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={handleLogout}
              className="flex min-h-[44px] w-full cursor-pointer items-center gap-2 text-left text-sm font-medium text-[#52504A] transition-colors hover:text-[#252627]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Log out
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
