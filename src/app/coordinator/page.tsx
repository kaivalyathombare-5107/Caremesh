import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import type * as LeafletNS from 'leaflet';
import { Download } from 'lucide-react';
import { Navbar } from '../../components/Navbar';
import { type Facility } from '../../lib/mockFacilities';
import { api, type ApiSupplyTransfer } from '../../lib/api';
import type { TriageLevel } from '../../lib/types';

type SupplyTransfer = ApiSupplyTransfer;

const URGENCY_STYLES: Record<TriageLevel, string> = {
  RED: 'border-red-300 bg-red-50 text-red-800',
  AMBER: 'border-amber-300 bg-amber-50 text-amber-800',
  GREEN: 'border-emerald-300 bg-emerald-50 text-emerald-800',
};

function getPinColor(staffedBeds: number): string {
  if (staffedBeds > 3) return '#059669'; // emerald-600
  if (staffedBeds >= 1) return '#d97706'; // amber-600
  return '#dc2626'; // red-600
}

function formatFreshness(minutesAgo: number): string {
  return minutesAgo === 0 ? 'updated just now' : `updated ${minutesAgo} min ago`;
}

function buildPinIcon(L: typeof LeafletNS, staffedBeds: number, accessible = true): LeafletNS.DivIcon {
  const pinColor = accessible ? getPinColor(staffedBeds) : '#475569';
  const border = accessible ? '3px solid #ffffff' : '3px dashed #dc2626';
  return L.divIcon({
    className: '',
    html: `<div style="width:18px;height:18px;border-radius:9999px;background:${pinColor};border:${border};box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    popupAnchor: [0, -10],
  });
}

function buildPopupElement(facility: Facility): HTMLElement {
  const root = document.createElement('div');
  root.style.minWidth = '200px';
  root.style.fontFamily = 'DM Sans, system-ui, sans-serif';
  root.style.color = '#0f172a';

  const statusRow = document.createElement('div');
  statusRow.style.display = 'flex';
  statusRow.style.flexWrap = 'wrap';
  statusRow.style.gap = '6px';
  statusRow.style.marginBottom = '6px';

  const pill = document.createElement('span');
  const isBlocked = facility.accessible === false;
  pill.textContent = isBlocked ? 'Road blocked' : facility.acceptingPatients ? 'Accepting' : 'Not accepting';
  pill.style.fontSize = '11px';
  pill.style.fontWeight = '600';
  pill.style.padding = '2px 8px';
  pill.style.borderRadius = '9999px';
  pill.style.backgroundColor = !isBlocked && facility.acceptingPatients ? '#ecfdf5' : '#fef2f2';
  pill.style.color = !isBlocked && facility.acceptingPatients ? '#065f46' : '#991b1b';
  pill.style.border = `1px solid ${!isBlocked && facility.acceptingPatients ? '#a7f3d0' : '#fecaca'}`;
  statusRow.appendChild(pill);

  const freshness = document.createElement('span');
  freshness.textContent = formatFreshness(facility.updatedMinutesAgo);
  freshness.style.fontSize = '11px';
  freshness.style.color = '#475569';
  freshness.style.padding = '2px 6px';
  freshness.style.borderRadius = '9999px';
  freshness.style.backgroundColor = '#f1f5f9';
  statusRow.appendChild(freshness);

  root.appendChild(statusRow);

  const title = document.createElement('div');
  title.textContent = facility.name;
  title.style.fontWeight = '700';
  title.style.fontSize = '14px';
  title.style.marginBottom = '4px';
  root.appendChild(title);

  const beds = document.createElement('div');
  beds.textContent = `Staffed beds: ${facility.beds.staffed} (total ${facility.beds.total})`;
  beds.style.fontSize = '12px';
  beds.style.fontWeight = '600';
  beds.style.marginBottom = '4px';
  beds.style.color = getPinColor(facility.beds.staffed);
  root.appendChild(beds);

  const blood = document.createElement('div');
  blood.textContent = `Blood: A+${facility.blood['A+']} · B+${facility.blood['B+']} · O+${facility.blood['O+']} · O-${facility.blood['O-']} · AB+${facility.blood['AB+']}`;
  blood.style.fontSize = '11px';
  blood.style.color = '#334155';
  blood.style.marginBottom = '3px';
  root.appendChild(blood);

  const supplies = document.createElement('div');
  supplies.textContent = `O₂: ${facility.supplies.oxygenCylinders} · Vents: ${facility.supplies.ventilators} · Insulin: ${facility.supplies.insulin ?? 0} · Abx: ${facility.supplies.antibiotics ?? 0}`;
  supplies.style.fontSize = '11px';
  supplies.style.color = '#334155';
  root.appendChild(supplies);

  return root;
}

interface CoordinatorPageProps {
  title?: string;
  section?: 'map' | 'allocation' | 'export';
}

export default function CoordinatorPage({
  title = 'Coordinator dashboard',
  section = 'map',
}: CoordinatorPageProps) {
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [transfers, setTransfers] = useState<SupplyTransfer[]>([]);
  const [activeCasesCount, setActiveCasesCount] = useState(0);
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null);
  const [tileError, setTileError] = useState(false);
  const [loadError, setLoadError] = useState('');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LeafletNS.Map | null>(null);
  const leafletRef = useRef<typeof LeafletNS | null>(null);
  const markersRef = useRef<Record<string, LeafletNS.Marker>>({});
  const fittedRef = useRef(false);
  const allocationRef = useRef<HTMLElement | null>(null);

  const loadCoordinatorData = useCallback(async () => {
    try {
      const data = await api.getCoordinator();
      setFacilities(data.facilities);
      setTransfers(data.transfers);
      setActiveCasesCount(data.stats.activeCases);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach CareMesh API.');
    }
  }, []);

  useEffect(() => {
    void loadCoordinatorData();
    const interval = window.setInterval(() => {
      void loadCoordinatorData();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [loadCoordinatorData]);

  useEffect(() => {
    if (section === 'allocation') {
      allocationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [section]);

  useEffect(() => {
    let active = true;

    async function initMap() {
      if (!mapContainerRef.current || mapInstanceRef.current) return;
      try {
        const L = await import('leaflet');
        if (!active || !mapContainerRef.current) return;

        leafletRef.current = L;
        const map = L.map(mapContainerRef.current, {
          center: [12.955, 77.615],
          zoom: 12,
          scrollWheelZoom: false,
        });

        const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 18,
        });

        let tileErrorCount = 0;
        tileLayer.on('tileerror', () => {
          tileErrorCount += 1;
          if (active && tileErrorCount >= 2) {
            setTileError(true);
          }
        });

        tileLayer.addTo(map);
        mapInstanceRef.current = map;
      } catch {
        if (active) {
          setTileError(true);
        }
      }
    }

    void initMap();

    return () => {
      active = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      markersRef.current = {};
      fittedRef.current = false;
    };
  }, []);

  // Create or update markers (including pin colors AND popups) whenever live facilities update
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapInstanceRef.current;
    if (!L || !map || facilities.length === 0) return;

    const bounds: [number, number][] = [];
    facilities.forEach((facility) => {
      const existingMarker = markersRef.current[facility.facilityId];
      if (existingMarker) {
        existingMarker.setIcon(buildPinIcon(L, facility.beds.staffed, facility.accessible !== false));
        existingMarker.setPopupContent(buildPopupElement(facility));
      } else {
        const marker = L.marker([facility.lat, facility.lng], {
          icon: buildPinIcon(L, facility.beds.staffed, facility.accessible !== false),
        })
          .addTo(map)
          .bindPopup(buildPopupElement(facility));

        marker.on('click', () => {
          setSelectedFacilityId(facility.facilityId);
        });
        markersRef.current[facility.facilityId] = marker;
      }
      bounds.push([facility.lat, facility.lng]);
    });

    if (!fittedRef.current && bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36] });
      fittedRef.current = true;
    }
  }, [facilities]);

  const handleFocusFacility = (facilityId: string) => {
    setSelectedFacilityId(facilityId);
    const map = mapInstanceRef.current;
    const marker = markersRef.current[facilityId];
    const target = facilities.find((f) => f.facilityId === facilityId);
    if (map && marker && target) {
      map.setView([target.lat, target.lng], Math.max(map.getZoom(), 13), { animate: true });
      marker.openPopup();
    }
  };

  const handleApproveTransfer = async (transferId: string) => {
    const transfer = transfers.find((t) => t.id === transferId);
    if (!transfer || transfer.approved) return;

    try {
      const result = await api.approveSupplyTransfer({
        requestId: transfer.requestId,
        fromFacilityId: transfer.fromFacilityId,
        toFacilityId: transfer.toFacilityId,
        supplyKey: transfer.supplyKey,
        amount: transfer.transferAmount,
        urgency: transfer.urgency,
      });
      setFacilities(result.facilities);
      setTransfers(result.transfers);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to approve transfer.');
    }
  };

  const handleToggleAccess = async (facility: Facility) => {
    const nextAccessible = facility.accessible === false;
    try {
      const updated = await api.updateFacilityAccess(
        facility.facilityId,
        nextAccessible,
        nextAccessible ? '' : 'Road cut off / flooded — flagged by coordinator',
      );
      setFacilities((prev) => prev.map((f) => (f.facilityId === updated.facilityId ? updated : f)));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to update road accessibility.');
    }
  };

  const handleExportCsv = (type: 'facilities' | 'cases' = 'facilities') => {
    const link = document.createElement('a');
    link.href = `/api/coordinator/export?type=${type}`;
    link.download = type === 'cases' ? 'caremesh-cases.csv' : 'caremesh-facilities.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const stats = useMemo(() => {
    const totalFacilities = facilities.length;
    const totalStaffedBeds = facilities.reduce((sum, f) => sum + f.beds.staffed, 0);
    const notAccepting = facilities.filter((f) => !f.acceptingPatients).length;
    const pendingTransfers = transfers.filter((t) => !t.approved).length;
    return { totalFacilities, totalStaffedBeds, notAccepting, pendingTransfers };
  }, [facilities, transfers]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F1E9] text-[#252627]">
      <Navbar role="coordinator" />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {loadError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {loadError}
          </div>
        )}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-serif text-3xl font-semibold tracking-[-0.02em] text-[#252627]">
              {title}
            </h1>
            <p className="mt-1 text-sm text-[#52504A]">
              Live ground truth · {activeCasesCount} active cases · auto-syncing every 5s.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportCsv('facilities')}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => handleExportCsv('cases')}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors duration-150 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Cases CSV
            </button>
          </div>
        </div>

        <section
          aria-label="Regional summary statistics"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Total facilities</p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-slate-900">
              {stats.totalFacilities}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5">
            <p className="text-xs font-semibold text-emerald-800">Staffed beds available</p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-emerald-700">
              {stats.totalStaffedBeds}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Not accepting</p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-red-700">
              {stats.notAccepting}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Pending transfers</p>
            <p className="mt-2 font-display text-3xl font-bold tabular-nums text-slate-900">
              {stats.pendingTransfers}
            </p>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 text-xs font-medium text-slate-600">
                <span className="font-semibold text-slate-900">Live facility map</span>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden="true" />
                    Staffed &gt; 3
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-600" aria-hidden="true" />
                    1–3
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
                    0
                  </span>
                </div>
              </div>

              <div
                ref={mapContainerRef}
                className="relative z-0 h-[320px] w-full bg-slate-100 lg:h-[460px]"
              />

              {tileError && (
                <div className="border-t border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
                  Map tiles could not be loaded. Full facility details are shown in the table below.
                </div>
              )}
            </div>

            {tileError && (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Facility</th>
                      <th className="px-4 py-3">Staffed</th>
                      <th className="px-4 py-3">Oxygen</th>
                      <th className="px-4 py-3">Ventilators</th>
                      <th className="px-4 py-3">Insulin</th>
                      <th className="px-4 py-3">Abx</th>
                      <th className="px-4 py-3">IV/ORS</th>
                      <th className="px-4 py-3">Access</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {facilities.map((facility) => (
                      <tr key={facility.facilityId}>
                        <td className="px-4 py-3 font-medium text-slate-900">{facility.name}</td>
                        <td className="px-4 py-3 tabular-nums font-semibold">{facility.beds.staffed}</td>
                        <td className="px-4 py-3 tabular-nums">{facility.supplies.oxygenCylinders}</td>
                        <td className="px-4 py-3 tabular-nums">{facility.supplies.ventilators}</td>
                        <td className="px-4 py-3 tabular-nums">{facility.supplies.insulin ?? 0}</td>
                        <td className="px-4 py-3 tabular-nums">{facility.supplies.antibiotics ?? 0}</td>
                        <td className="px-4 py-3 tabular-nums">{facility.supplies.ivFluids ?? 0}</td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          {facility.accessible === false ? 'Blocked' : 'Open'}
                        </td>
                        <td className="px-4 py-3">
                          {facility.acceptingPatients ? 'Accepting' : 'Not accepting'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">
                          {formatFreshness(facility.updatedMinutesAgo)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <aside
            aria-label="Facilities sidebar"
            className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white lg:col-span-4 lg:max-h-[510px]"
          >
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                All facilities ({facilities.length})
              </h2>
            </div>

            <div className="divide-y divide-slate-100 overflow-y-auto">
              {facilities.map((facility) => {
                const isSelected = selectedFacilityId === facility.facilityId;
                const dotColor = getPinColor(facility.beds.staffed);
                return (
                  <button
                    key={facility.facilityId}
                    type="button"
                    onClick={() => handleFocusFacility(facility.facilityId)}
                    className={`w-full cursor-pointer px-4 py-3.5 text-left transition-colors duration-150 ${
                      isSelected ? 'bg-emerald-50/70' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: dotColor }}
                        />
                        <span className="font-display text-sm font-semibold text-slate-900">
                          {facility.name}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          facility.acceptingPatients
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-red-200 bg-red-50 text-red-800'
                        }`}
                      >
                        {facility.acceptingPatients ? 'Accepting' : 'Full'}
                      </span>
                    </div>

                    <div className="mt-1.5 space-y-1 pl-4 text-xs text-slate-600 tabular-nums">
                      <p>
                        Staffed beds: <strong className="text-slate-900">{facility.beds.staffed}</strong> · Oxygen:{' '}
                        <strong className="text-slate-900">{facility.supplies.oxygenCylinders}</strong> · Vents:{' '}
                        <strong className="text-slate-900">{facility.supplies.ventilators}</strong>
                      </p>
                      <p>
                        Blood: A+ {facility.blood['A+']} · O+ {facility.blood['O+']} · O- {facility.blood['O-']}
                      </p>
                      <p>
                        Insulin: <strong className="text-slate-900">{facility.supplies.insulin ?? 0}</strong> · Abx:{' '}
                        <strong className="text-slate-900">{facility.supplies.antibiotics ?? 0}</strong> · IV:{' '}
                        <strong className="text-slate-900">{facility.supplies.ivFluids ?? 0}</strong>
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-slate-500">
                          {formatFreshness(facility.updatedMinutesAgo)}
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleAccess(facility);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              void handleToggleAccess(facility);
                            }
                          }}
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                            facility.accessible === false
                              ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
                              : 'border-slate-300 bg-white text-slate-600 hover:border-amber-400 hover:text-amber-800'
                          }`}
                        >
                          {facility.accessible === false ? 'Road blocked (restore)' : 'Mark road blocked'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        </section>

        <section
          ref={allocationRef}
          aria-label="Supply allocation panel"
          className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
        >
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Supply allocation
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Suggested transfers ranked by urgency. Approving updates both facilities&apos; stock immediately.
            </p>
          </div>

          <div className="divide-y divide-slate-200">
            {transfers.map((transfer) => (
              <div
                key={transfer.id}
                className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${URGENCY_STYLES[transfer.urgency]}`}
                    >
                      {transfer.urgency}
                    </span>
                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      Transfer {transfer.transferAmount} {transfer.supplyLabel}
                    </span>
                    {transfer.category === 'medicine' && (
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-800">
                        Medicine
                      </span>
                    )}
                  </div>

                  <p className="mt-1.5 text-sm text-slate-800">
                    <strong className="font-semibold text-slate-900">{transfer.fromName}</strong>{' '}
                    has surplus {transfer.surplusAmount} {transfer.supplyLabel} →{' '}
                    <strong className="font-semibold text-slate-900">{transfer.toName}</strong>{' '}
                    needs {transfer.transferAmount} {transfer.supplyLabel}.
                  </p>
                </div>

                {transfer.approved ? (
                  <span className="inline-flex min-h-[40px] shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
                    Transfer approved ✓
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleApproveTransfer(transfer.id)}
                    className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                  >
                    Approve transfer
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
