import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import {
  ALL_SUPPLY_KEYS,
  DEFAULT_REF_LAT,
  DEFAULT_REF_LNG,
  generateNextCaseId,
  getCaseById,
  getDb,
  getFacilityById,
  getHandoffByCaseId,
  getHandoffByToken,
  listCases,
  listFacilities,
  listSmsMessages,
  recordSms,
} from './db.ts';
import { getActiveAiProvider, parseSymptoms, runHealthGuide } from './engines/ai.ts';
import { acceptCaseHandoff, rejectCaseHandoff, updateAmbulanceStatus } from './engines/handoff.ts';
import { matchFacilities } from './engines/matching.ts';
import { approveSupplyTransfer, createSupplyRequest, listSupplyAllocations } from './engines/supply.ts';
import { scoreTriage } from './engines/triage.ts';
import type { AmbulanceStatus, CallbackStatus, CaseChannel, HealthProfileInput, SupplyKey, UserRole } from './types.ts';

const PORT = Number(process.env.PORT || 3001);
const DEMO_OTP = '1234';

const app = express();
app.use(express.json({ limit: '1mb' }));

// Boot DB lazily on first request so cold-start errors return clean JSON instead of crashing module load
app.use('/api', (_req, res, next) => {
  try {
    getDb();
    next();
  } catch (err) {
    console.error('Database initialization failed:', err);
    res.status(503).json({
      error: err instanceof Error ? `Database unavailable: ${err.message}` : 'Database unavailable',
    });
  }
});

// Simple CORS support for local or preview clients
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCoordinates(locationText: string, lat?: unknown, lng?: unknown): { lat: number; lng: number } {
  const numLat = typeof lat === 'number' ? lat : Number(lat);
  const numLng = typeof lng === 'number' ? lng : Number(lng);
  if (Number.isFinite(numLat) && Number.isFinite(numLng) && Math.abs(numLat) <= 90 && Math.abs(numLng) <= 180) {
    return { lat: numLat, lng: numLng };
  }
  const m = /(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.exec(locationText);
  if (m) {
    const pLat = Number(m[1]);
    const pLng = Number(m[2]);
    if (Number.isFinite(pLat) && Number.isFinite(pLng)) return { lat: pLat, lng: pLng };
  }
  return { lat: DEFAULT_REF_LAT, lng: DEFAULT_REF_LNG };
}

function getProfileFromDb(phone: string) {
  const clean = phone.trim();
  if (!clean) return null;
  const db = getDb();
  const row = db.prepare(`SELECT * FROM profiles WHERE phone = ?`).get(clean) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    age: String(row.age ?? ''),
    bloodGroup: String(row.blood_group ?? ''),
    allergies: String(row.allergies ?? ''),
    medications: String(row.medications ?? ''),
    chronicConditions: JSON.parse(String(row.chronic_conditions_json ?? '[]')) as string[],
    emergencyContactName: String(row.emergency_contact_name ?? ''),
    emergencyContactPhone: String(row.emergency_contact_phone ?? ''),
    consent: Number(row.consent) === 1,
  };
}

async function createSosCase(params: {
  text: string;
  profile?: HealthProfileInput | null;
  locationText?: string;
  lat?: unknown;
  lng?: unknown;
  channel?: CaseChannel;
  patientName?: string;
  patientPhone?: string;
}) {
  const db = getDb();
  const text = (params.text ?? '').trim() || 'Emergency assistance requested';
  const channel: CaseChannel =
    params.channel === 'sms' || params.channel === 'voice' ? params.channel : 'app';
  const locationText = (params.locationText ?? '').trim() || 'MG Road Metro Station, Bengaluru';
  const coords = parseCoordinates(locationText, params.lat, params.lng);

  const mergedProfile: HealthProfileInput | null =
    params.profile ?? (params.patientPhone ? getProfileFromDb(params.patientPhone) : null);

  const parsed = await parseSymptoms(text, mergedProfile);
  const triage = scoreTriage(parsed, text, mergedProfile);
  const matches = matchFacilities(parsed, triage, {
    lat: coords.lat,
    lng: coords.lng,
    bloodGroup: mergedProfile?.bloodGroup,
    limit: 5,
  });

  const topMatch = matches.find((m) => !m.skipped) ?? null;
  const caseId = generateNextCaseId();
  const now = new Date().toISOString();

  const patientName = (params.patientName ?? '').trim() || (channel === 'sms' ? `SMS Caller (${params.patientPhone?.slice(-4) || 'anon'})` : 'Guest Patient');
  const patientPhone = (params.patientPhone ?? '').trim();

  // Check FK safety before setting selected_facility_id
  const selectedFacilityId = topMatch ? topMatch.facilityId : null;

  db.prepare(`
    INSERT INTO cases (
      id, channel, patient_name, patient_phone, age, blood_group, allergies, medications,
      chronic_conditions_json, symptom_text, parsed_json, location_text, lat, lng,
      triage_level, triage_score, triage_reasons_json, matches_json, selected_facility_id,
      status, isolated, rejected_facility_ids_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)
  `).run(
    caseId,
    channel,
    patientName,
    patientPhone,
    parsed.age,
    String(mergedProfile?.bloodGroup ?? ''),
    String(mergedProfile?.allergies ?? ''),
    String(mergedProfile?.medications ?? ''),
    JSON.stringify(mergedProfile?.chronicConditions ?? []),
    text,
    JSON.stringify(parsed),
    locationText,
    coords.lat,
    coords.lng,
    triage.level,
    triage.score,
    JSON.stringify(triage.reasons),
    JSON.stringify(matches),
    selectedFacilityId,
    topMatch ? 'MATCHED' : 'REQUESTED',
    parsed.isolated ? 1 : 0,
    now,
    now,
  );

  const created = getCaseById(caseId)!;
  return {
    caseId,
    triage,
    matches,
    parsed,
    isolated: parsed.isolated,
    case: created,
  };
}

// ---------------------------------------------------------------------------
// Health & Meta
// ---------------------------------------------------------------------------
app.get('/api/health', (_req: Request, res: Response) => {
  const db = getDb();
  const facilitiesCount = (db.prepare('SELECT COUNT(*) AS c FROM facilities').get() as { c: number }).c;
  const casesCount = (db.prepare('SELECT COUNT(*) AS c FROM cases').get() as { c: number }).c;
  const handoffsCount = (db.prepare('SELECT COUNT(*) AS c FROM handoffs').get() as { c: number }).c;
  res.json({
    ok: true,
    service: 'caremesh-api',
    aiProvider: getActiveAiProvider(),
    counts: { facilities: facilitiesCount, cases: casesCount, handoffs: handoffsCount },
    timestamp: new Date().toISOString(),
  });
});

// ---------------------------------------------------------------------------
// Facilities
// ---------------------------------------------------------------------------
app.get('/api/facilities', (req: Request, res: Response) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  let facilities = listFacilities(
    Number.isFinite(lat) ? lat : DEFAULT_REF_LAT,
    Number.isFinite(lng) ? lng : DEFAULT_REF_LNG,
  );

  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  if (q) {
    facilities = facilities.filter((f) => f.name.toLowerCase().includes(q) || f.address.toLowerCase().includes(q));
  }
  if (req.query.staffed === '1' || req.query.staffed === 'true') {
    facilities = facilities.filter((f) => f.beds.staffed > 0);
  }
  if (req.query.oxygen === '1' || req.query.oxygen === 'true') {
    facilities = facilities.filter((f) => f.supplies.oxygenCylinders > 0);
  }
  if (req.query.cardiac === '1' || req.query.cardiac === 'true') {
    facilities = facilities.filter((f) => f.capabilities.some((c) => c.toLowerCase().includes('cardiac')));
  }
  if (req.query.trauma === '1' || req.query.trauma === 'true') {
    facilities = facilities.filter((f) => f.capabilities.some((c) => c.toLowerCase().includes('trauma')));
  }
  if (req.query.medicines === '1' || req.query.medicines === 'true') {
    facilities = facilities.filter((f) => f.supplies.insulin > 0 && f.supplies.antibiotics > 0 && f.supplies.ivFluids > 0);
  }
  if (req.query.accessible === '1' || req.query.accessible === 'true') {
    facilities = facilities.filter((f) => f.accessible);
  }

  res.json({ facilities });
});

app.patch('/api/facilities/:id/access', (req: Request, res: Response) => {
  const facilityId = String(req.params.id);
  const existing = getFacilityById(facilityId);
  if (!existing) {
    res.status(404).json({ error: `Facility ${facilityId} not found` });
    return;
  }
  const body = (req.body ?? {}) as { accessible?: boolean; accessNote?: string };
  const accessible = typeof body.accessible === 'boolean' ? body.accessible : !existing.accessible;
  const accessNote =
    typeof body.accessNote === 'string'
      ? body.accessNote.trim()
      : accessible
        ? ''
        : 'Approach road blocked — ambulance access cut off';
  const now = new Date().toISOString();
  getDb().prepare(`UPDATE facilities SET accessible = ?, access_note = ?, updated_at = ? WHERE id = ?`).run(
    accessible ? 1 : 0,
    accessNote,
    now,
    facilityId,
  );
  res.json({ facility: getFacilityById(facilityId) });
});

app.get('/api/facilities/:id', (req: Request, res: Response) => {
  const facilityId = String(req.params.id);
  const facility = getFacilityById(facilityId);
  if (!facility) {
    res.status(404).json({ error: `Facility ${facilityId} not found` });
    return;
  }
  const cases = listCases({ facilityId });
  res.json({ facility, cases });
});

app.patch('/api/facilities/:id/beds', (req: Request, res: Response) => {
  const facilityId = String(req.params.id);
  const existing = getFacilityById(facilityId);
  if (!existing) {
    res.status(404).json({ error: `Facility ${facilityId} not found` });
    return;
  }
  const body = (req.body ?? {}) as {
    total?: number;
    occupied?: number;
    staffed?: number;
    delta?: { key: 'total' | 'occupied' | 'staffed'; amount: number };
    acceptingPatients?: boolean;
  };

  let nextTotal = existing.beds.total;
  let nextOccupied = existing.beds.occupied;
  let nextStaffed = existing.beds.staffed;

  if (body.delta) {
    const amt = Math.round(Number(body.delta.amount));
    if (Number.isFinite(amt)) {
      if (body.delta.key === 'total') nextTotal = Math.max(0, nextTotal + amt);
      if (body.delta.key === 'occupied') nextOccupied = Math.max(0, nextOccupied + amt);
      if (body.delta.key === 'staffed') nextStaffed = Math.max(0, nextStaffed + amt);
    }
  }
  if (typeof body.total === 'number' && Number.isFinite(body.total)) nextTotal = Math.max(0, Math.round(body.total));
  if (typeof body.occupied === 'number' && Number.isFinite(body.occupied)) nextOccupied = Math.max(0, Math.round(body.occupied));
  if (typeof body.staffed === 'number' && Number.isFinite(body.staffed)) nextStaffed = Math.max(0, Math.round(body.staffed));

  // Keep logical bounds
  if (nextOccupied > nextTotal) nextOccupied = nextTotal;

  const accepting =
    typeof body.acceptingPatients === 'boolean'
      ? body.acceptingPatients
      : nextStaffed <= 0
        ? false
        : existing.beds.staffed <= 0
          ? true
          : existing.acceptingPatients;

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`UPDATE beds SET total = ?, occupied = ?, staffed = ?, updated_at = ? WHERE facility_id = ?`).run(
    nextTotal,
    nextOccupied,
    nextStaffed,
    now,
    facilityId,
  );
  db.prepare(`UPDATE facilities SET accepting_patients = ?, updated_at = ? WHERE id = ?`).run(
    accepting ? 1 : 0,
    now,
    facilityId,
  );

  res.json({ facility: getFacilityById(facilityId) });
});

app.patch('/api/facilities/:id/supplies', (req: Request, res: Response) => {
  const facilityId = String(req.params.id);
  const existing = getFacilityById(facilityId);
  if (!existing) {
    res.status(404).json({ error: `Facility ${facilityId} not found` });
    return;
  }

  const body = (req.body ?? {}) as { key?: SupplyKey; stock?: number; delta?: number };
  const key = body.key;
  if (!key || !ALL_SUPPLY_KEYS.includes(key)) {
    res.status(400).json({ error: `Valid supply key required: ${ALL_SUPPLY_KEYS.join(' | ')}` });
    return;
  }

  const current = existing.supplies[key];
  let nextStock = current;
  if (typeof body.delta === 'number' && Number.isFinite(body.delta)) {
    nextStock = Math.max(0, current + Math.round(body.delta));
  } else if (typeof body.stock === 'number' && Number.isFinite(body.stock)) {
    nextStock = Math.max(0, Math.round(body.stock));
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`UPDATE supplies SET stock = ?, updated_at = ? WHERE facility_id = ? AND key = ?`).run(
    nextStock,
    now,
    facilityId,
    key,
  );
  db.prepare(`UPDATE facilities SET updated_at = ? WHERE id = ?`).run(now, facilityId);

  res.json({ facility: getFacilityById(facilityId) });
});

// ---------------------------------------------------------------------------
// SOS & Cases
// ---------------------------------------------------------------------------
app.post('/api/sos', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      text?: string;
      profile?: HealthProfileInput | null;
      location?: string;
      lat?: number;
      lng?: number;
      channel?: CaseChannel;
      patientName?: string;
      patientPhone?: string;
    };
    const result = await createSosCase({
      text: body.text ?? '',
      profile: body.profile ?? null,
      locationText: body.location ?? '',
      lat: body.lat,
      lng: body.lng,
      channel: body.channel ?? 'app',
      patientName: body.patientName,
      patientPhone: body.patientPhone,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to process SOS' });
  }
});

app.get('/api/cases', (req: Request, res: Response) => {
  const cases = listCases({
    facilityId: typeof req.query.facilityId === 'string' ? req.query.facilityId : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    phone: typeof req.query.phone === 'string' ? req.query.phone : undefined,
  });
  res.json({ cases });
});

app.get('/api/cases/:id', (req: Request, res: Response) => {
  const caseRecord = getCaseById(String(req.params.id));
  if (!caseRecord) {
    res.status(404).json({ error: 'Case not found' });
    return;
  }
  res.json({ case: caseRecord });
});

app.post('/api/cases/:id/select', (req: Request, res: Response) => {
  const caseId = String(req.params.id);
  const { facilityId } = (req.body ?? {}) as { facilityId?: string };
  if (!facilityId) {
    res.status(400).json({ error: 'facilityId is required' });
    return;
  }
  const existing = getCaseById(caseId);
  if (!existing) {
    res.status(404).json({ error: 'Case not found' });
    return;
  }
  const facility = getFacilityById(facilityId);
  if (!facility) {
    res.status(404).json({ error: 'Facility not found' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE cases
    SET selected_facility_id = ?,
        status = CASE WHEN status IN ('ACCEPTED', 'RECEIVED') THEN status ELSE 'MATCHED' END,
        updated_at = ?
    WHERE id = ?
  `).run(facilityId, now, caseId);

  res.json({ case: getCaseById(caseId) });
});

// ---------------------------------------------------------------------------
// Handoff
// ---------------------------------------------------------------------------
app.post('/api/handoff/accept', (req: Request, res: Response) => {
  try {
    const { caseId, facilityId } = (req.body ?? {}) as { caseId?: string; facilityId?: string };
    if (!caseId || !facilityId) {
      res.status(400).json({ error: 'caseId and facilityId are required' });
      return;
    }
    const result = acceptCaseHandoff(caseId, facilityId);
    res.json({
      case: result.caseRecord,
      handoff: result.handoff,
      facility: getFacilityById(facilityId),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to accept case' });
  }
});

app.post('/api/handoff/reject', (req: Request, res: Response) => {
  try {
    const { caseId, facilityId } = (req.body ?? {}) as { caseId?: string; facilityId?: string };
    if (!caseId || !facilityId) {
      res.status(400).json({ error: 'caseId and facilityId are required' });
      return;
    }
    const result = rejectCaseHandoff(caseId, facilityId);
    res.json({ case: result.caseRecord, reroutedTo: result.reroutedTo });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to reject case' });
  }
});

app.patch('/api/handoff/:caseId/status', (req: Request, res: Response) => {
  try {
    const caseId = String(req.params.caseId);
    const { ambulanceStatus } = (req.body ?? {}) as { ambulanceStatus?: AmbulanceStatus };
    if (ambulanceStatus !== 'dispatched' && ambulanceStatus !== 'picked_up' && ambulanceStatus !== 'arrived') {
      res.status(400).json({ error: 'ambulanceStatus must be dispatched | picked_up | arrived' });
      return;
    }
    const result = updateAmbulanceStatus(caseId, ambulanceStatus);
    res.json({ case: result.caseRecord, handoff: result.handoff });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update ambulance status' });
  }
});

app.get('/api/handoff/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const handoff = getHandoffByCaseId(id) ?? getHandoffByToken(id);
  if (!handoff) {
    res.status(404).json({ error: 'Handoff not found' });
    return;
  }
  res.json({ handoff, case: getCaseById(handoff.caseId) });
});

// ---------------------------------------------------------------------------
// Supply Allocation
// ---------------------------------------------------------------------------
app.get('/api/supply', (_req: Request, res: Response) => {
  res.json(listSupplyAllocations());
});

app.post('/api/supply', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      facilityId?: string;
      supplyKey?: SupplyKey;
      quantity?: number;
      urgency?: string;
      notes?: string;
    };
    if (!body.facilityId || !body.supplyKey || !body.quantity) {
      res.status(400).json({ error: 'facilityId, supplyKey, and quantity are required' });
      return;
    }
    const request = createSupplyRequest({
      facilityId: body.facilityId,
      supplyKey: body.supplyKey,
      quantity: body.quantity,
      urgency: body.urgency,
      notes: body.notes,
    });
    res.status(201).json({ request });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create supply request' });
  }
});

app.post('/api/supply/approve', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      requestId?: string;
      fromFacilityId?: string;
      toFacilityId?: string;
      supplyKey?: SupplyKey;
      amount?: number;
      urgency?: string;
    };
    if (!body.fromFacilityId || !body.toFacilityId || !body.supplyKey || !body.amount) {
      res.status(400).json({ error: 'fromFacilityId, toFacilityId, supplyKey, and amount are required' });
      return;
    }
    const result = approveSupplyTransfer({
      requestId: body.requestId,
      fromFacilityId: body.fromFacilityId,
      toFacilityId: body.toFacilityId,
      supplyKey: body.supplyKey,
      amount: body.amount,
      urgency: body.urgency,
    });
    res.json({
      ...result,
      facilities: listFacilities(),
      ...listSupplyAllocations(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to approve transfer' });
  }
});

// ---------------------------------------------------------------------------
// Coordinator & CSV Export
// ---------------------------------------------------------------------------
app.get('/api/coordinator', (_req: Request, res: Response) => {
  const facilities = listFacilities();
  const cases = listCases();
  const { requests, transfers } = listSupplyAllocations();

  const stats = {
    totalFacilities: facilities.length,
    totalStaffedBeds: facilities.reduce((sum, f) => sum + f.beds.staffed, 0),
    notAccepting: facilities.filter((f) => !f.acceptingPatients).length,
    pendingTransfers: transfers.filter((t) => !t.approved).length,
    activeCases: cases.filter((c) => c.status !== 'RECEIVED' && c.status !== 'REJECTED').length,
    redCases: cases.filter((c) => c.triage.level === 'RED' && c.status !== 'RECEIVED').length,
  };

  res.json({ stats, facilities, cases, requests, transfers });
});

app.get('/api/coordinator/export', (req: Request, res: Response) => {
  const exportType = req.query.type === 'cases' ? 'cases' : 'facilities';

  if (exportType === 'cases') {
    const cases = listCases();
    const headers = ['Case ID', 'Channel', 'Patient', 'Triage', 'Score', 'Status', 'Facility ID', 'Token', 'Ambulance Status', 'Updated At'];
    const rows = cases.map((c) => [
      escapeCsvCell(c.caseId),
      escapeCsvCell(c.channel),
      escapeCsvCell(c.patientName),
      escapeCsvCell(c.triage.level),
      escapeCsvCell(c.triage.score),
      escapeCsvCell(c.status),
      escapeCsvCell(c.selectedFacilityId ?? ''),
      escapeCsvCell(c.handoff?.token ?? ''),
      escapeCsvCell(c.handoff?.ambulanceStatus ?? ''),
      escapeCsvCell(c.updatedAt),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="caremesh-cases.csv"');
    res.send(csv);
    return;
  }

  const facilities = listFacilities();
  const headers = [
    'Facility ID',
    'Name',
    'Total Beds',
    'Occupied Beds',
    'Staffed Beds',
    'Oxygen Cylinders',
    'Ventilators',
    'PPE Kits',
    'Insulin Vials',
    'Antibiotics',
    'IV/ORS Fluids',
    'Accepting',
    'Accessible',
    'Updated Minutes Ago',
  ];
  const rows = facilities.map((f) => [
    escapeCsvCell(f.facilityId),
    escapeCsvCell(f.name),
    escapeCsvCell(f.beds.total),
    escapeCsvCell(f.beds.occupied),
    escapeCsvCell(f.beds.staffed),
    escapeCsvCell(f.supplies.oxygenCylinders),
    escapeCsvCell(f.supplies.ventilators),
    escapeCsvCell(f.supplies.ppeKits),
    escapeCsvCell(f.supplies.insulin),
    escapeCsvCell(f.supplies.antibiotics),
    escapeCsvCell(f.supplies.ivFluids),
    escapeCsvCell(f.acceptingPatients ? 'Yes' : 'No'),
    escapeCsvCell(f.accessible ? 'Yes' : 'Blocked'),
    escapeCsvCell(f.updatedMinutesAgo),
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="caremesh-facilities.csv"');
  res.send(csv);
});

// ---------------------------------------------------------------------------
// SMS Simulator
// ---------------------------------------------------------------------------
app.get('/api/sms', (req: Request, res: Response) => {
  const phone = typeof req.query.phone === 'string' && req.query.phone.trim() ? req.query.phone.trim() : undefined;
  res.json({ messages: listSmsMessages(phone) });
});

app.post('/api/sms', async (req: Request, res: Response) => {
  try {
    const bodyObj = (req.body ?? {}) as { phone?: string; body?: string; location?: string };
    const phone = (bodyObj.phone ?? '').replace(/\D/g, '').slice(0, 12) || '9876543210';
    const text = (bodyObj.body ?? '').trim();
    if (!text) {
      res.status(400).json({ error: 'SMS body is required' });
      return;
    }

    const inbound = recordSms(phone, 'in', text, null);

    // Handle STATUS lookup command
    const statusMatch = /^status(?:\s+([a-z0-9-]+))?$/i.exec(text);
    if (statusMatch) {
      const ref = statusMatch[1];
      let targetCase = ref ? getCaseById(ref) : listCases({ phone })[0] ?? null;
      if (!targetCase && ref) {
        const handoff = getHandoffByToken(ref);
        if (handoff) targetCase = getCaseById(handoff.caseId);
      }

      const replyText = targetCase
        ? targetCase.handoff
          ? `CareMesh [${targetCase.caseId}] ${targetCase.status}. ${targetCase.handoff.hospitalName} · ${targetCase.handoff.ambulanceNumber} (${targetCase.handoff.ambulanceStatus}) · ETA ${targetCase.handoff.etaMinutes}m · Token ${targetCase.handoff.token}.`
          : `CareMesh [${targetCase.caseId}] ${targetCase.status}. Triage ${targetCase.triage.level} (${targetCase.triage.score}/100). Awaiting hospital acceptance.`
        : 'CareMesh: No active case found. Send your symptoms + location (e.g. "chest pain age 65 oxygen 88 MG Road") to trigger SOS.';

      const outbound = recordSms(phone, 'out', replyText, targetCase?.caseId ?? null);
      res.json({ inbound, outbound, case: targetCase });
      return;
    }

    // Handle HELP command
    if (/^help$/i.test(text)) {
      const outbound = recordSms(
        phone,
        'out',
        'CareMesh SMS: Text symptoms + location for emergency triage (e.g. "chest pain age 65 spo2 88 MG Road"), or text STATUS CASE-1042 for live handoff updates.',
      );
      res.json({ inbound, outbound, case: null });
      return;
    }

    // Distress SOS via SMS
    const sos = await createSosCase({
      text,
      locationText: bodyObj.location || 'SMS Location (Bengaluru Central)',
      channel: 'sms',
      patientPhone: phone,
    });

    // Attach caseId to inbound SMS
    getDb().prepare(`UPDATE sms_messages SET case_id = ? WHERE id = ?`).run(sos.caseId, inbound.id);
    inbound.caseId = sos.caseId;

    const topMatch = sos.matches.find((m) => !m.skipped);
    const skipped = sos.matches.find((m) => m.skipped);
    const skippedNote = skipped ? ` Skipped ${skipped.name} (${skipped.skippedReason}).` : '';
    const isolatedNote = sos.isolated
      ? ' ISOLATED ZONE: Stay elevated/safe, apply direct pressure for bleeding, sip clean water if conscious, remote callback queued.'
      : '';
    const replyText = topMatch
      ? `CareMesh [${sos.caseId}] ${sos.triage.level} (${sos.triage.score}/100). Reasons: ${sos.triage.reasons.slice(0, 2).join(', ')}. Routed to ${topMatch.name} (${topMatch.staffedBeds} staffed beds).${skippedNote}${isolatedNote} Reply STATUS ${sos.caseId}.`
      : `CareMesh [${sos.caseId}] ${sos.triage.level} (${sos.triage.score}/100). Alert escalated to regional coordinator.${isolatedNote}`;

    const outbound = recordSms(phone, 'out', replyText, sos.caseId);
    res.status(201).json({ inbound, outbound, sos });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'SMS processing failed' });
  }
});

// ---------------------------------------------------------------------------
// AI Health Guide & Doctor Callbacks
// ---------------------------------------------------------------------------
app.post('/api/guide', async (req: Request, res: Response) => {
  try {
    const { message } = (req.body ?? {}) as { message?: string };
    if (!message || !message.trim()) {
      res.status(400).json({ error: 'message is required' });
      return;
    }
    const reply = await runHealthGuide(message);
    res.json(reply);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Health guide unavailable' });
  }
});

app.post('/api/callbacks', (req: Request, res: Response) => {
  const { name, phone, issue } = (req.body ?? {}) as { name?: string; phone?: string; issue?: string };
  const cleanName = (name ?? '').trim();
  const cleanPhone = (phone ?? '').replace(/\D/g, '').slice(0, 10);
  const cleanIssue = (issue ?? '').trim();
  if (!cleanName || cleanPhone.length !== 10 || !cleanIssue) {
    res.status(400).json({ error: 'name, 10-digit phone, and issue are required' });
    return;
  }
  const id = `cb-${Date.now()}`;
  const createdAt = new Date().toISOString();
  getDb().prepare(`
    INSERT INTO doctor_callbacks (id, name, phone, issue, status, created_at)
    VALUES (?, ?, ?, ?, 'PENDING', ?)
  `).run(id, cleanName, cleanPhone, cleanIssue, createdAt);
  res.status(201).json({ callback: { id, name: cleanName, phone: cleanPhone, issue: cleanIssue, status: 'PENDING', createdAt } });
});

app.get('/api/callbacks', (_req: Request, res: Response) => {
  const rows = getDb().prepare(`
    SELECT * FROM doctor_callbacks
    ORDER BY
      CASE status WHEN 'PENDING' THEN 0 WHEN 'ASSIGNED' THEN 1 ELSE 2 END ASC,
      created_at ASC
  `).all() as Array<Record<string, unknown>>;
  res.json({
    callbacks: rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      phone: String(r.phone),
      issue: String(r.issue),
      status: r.status as CallbackStatus,
      createdAt: String(r.created_at),
    })),
  });
});

app.patch('/api/callbacks/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { status } = (req.body ?? {}) as { status?: CallbackStatus };
  if (status !== 'PENDING' && status !== 'ASSIGNED' && status !== 'COMPLETED') {
    res.status(400).json({ error: 'status must be PENDING | ASSIGNED | COMPLETED' });
    return;
  }
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM doctor_callbacks WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Callback not found' });
    return;
  }
  db.prepare(`UPDATE doctor_callbacks SET status = ? WHERE id = ?`).run(status, id);
  res.json({
    callback: {
      id: String(existing.id),
      name: String(existing.name),
      phone: String(existing.phone),
      issue: String(existing.issue),
      status,
      createdAt: String(existing.created_at),
    },
  });
});

// Live OpenAPI 3.1 schema matching actual implemented routes
app.get('/api/openapi.json', (_req: Request, res: Response) => {
  res.json({
    openapi: '3.1.0',
    info: {
      title: 'CareMesh Emergency Coordination API',
      version: '1.0.0',
      description: 'Open-source emergency triage, staffed bed capacity, essential medicines, supply redistribution, SMS gateway, and handoff API.',
    },
    servers: [{ url: '/api' }],
    paths: {
      '/health': { get: { summary: 'API health check, DB counts, and active AI provider' } },
      '/facilities': { get: { summary: 'List facilities with staffed beds, blood, equipment, medicines, and road accessibility' } },
      '/facilities/{id}/beds': { patch: { summary: 'Update total, occupied, or staffed & ready bed counters' } },
      '/facilities/{id}/supplies': { patch: { summary: 'Update equipment or medicine stock' } },
      '/facilities/{id}/access': { patch: { summary: 'Mark a facility road-accessible or cut off / flooded' } },
      '/sos': { post: { summary: 'Submit distress SOS for AI parse, rule-based triage, and smart facility matching' } },
      '/cases/{id}': { get: { summary: 'Fetch live case status, triage, matches, and handoff token' } },
      '/cases/{id}/select': { post: { summary: 'Route a matched case to a chosen accepting facility' } },
      '/handoff/accept': { post: { summary: 'Accept case atomically (decrement staffed bed, issue HND-XXXX token, dispatch ambulance)' } },
      '/handoff/reject': { post: { summary: 'Decline case and auto-reroute to next best eligible hospital' } },
      '/handoff/{caseId}/status': { patch: { summary: 'Advance ambulance status: dispatched -> picked_up -> arrived (RECEIVED)' } },
      '/supply': { get: { summary: 'List urgency-ranked supply & medicine requests and auto-detected shortages' }, post: { summary: 'Create a hospital supply or medicine request' } },
      '/supply/approve': { post: { summary: 'Execute atomic inter-facility supply or medicine transfer' } },
      '/coordinator': { get: { summary: 'Aggregated regional stats, facilities, active cases, and pending transfers' } },
      '/coordinator/export': { get: { summary: 'Download CSV snapshot (facilities or ?type=cases)' } },
      '/sms': { get: { summary: 'List SMS simulator message history' }, post: { summary: 'Simulate inbound SMS SOS, STATUS, or HELP command' } },
      '/guide': { post: { summary: 'AI Health Guide with deterministic red-flag emergency escalation' } },
      '/callbacks': { get: { summary: 'List remote patient doctor callback queue' }, post: { summary: 'Request a doctor callback' } },
      '/callbacks/{id}': { patch: { summary: 'Update doctor callback status (PENDING / ASSIGNED / COMPLETED)' } },
    },
  });
});

// ---------------------------------------------------------------------------
// Demo Auth & Health Profiles (single source of truth)
// ---------------------------------------------------------------------------
app.post('/api/auth/send-otp', (req: Request, res: Response) => {
  const phone = String((req.body ?? {}).phone ?? '').replace(/\D/g, '').slice(0, 10);
  if (phone.length !== 10) {
    res.status(400).json({ error: 'Valid 10-digit phone required' });
    return;
  }
  res.json({ ok: true, phone, demoOtp: DEMO_OTP, simulated: true });
});

app.post('/api/auth/verify', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as {
    name?: string;
    phone?: string;
    otp?: string;
    role?: UserRole;
    facilityId?: string;
    hospitalName?: string;
    region?: string;
  };
  const phone = String(body.phone ?? '').replace(/\D/g, '').slice(0, 10);
  const name = String(body.name ?? '').trim();
  const role: UserRole =
    body.role === 'hospital' || body.role === 'coordinator' ? body.role : 'patient';

  if (phone.length !== 10) {
    res.status(400).json({ error: 'Valid 10-digit phone required' });
    return;
  }
  if (body.otp && body.otp.trim() !== DEMO_OTP) {
    res.status(401).json({ error: `Incorrect OTP, try again (${DEMO_OTP})` });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  const existing = db.prepare(`SELECT * FROM users WHERE phone = ?`).get(phone) as Record<string, unknown> | undefined;
  const userId = existing ? String(existing.id) : `usr-${Date.now()}`;

  if (existing) {
    db.prepare(`
      UPDATE users
      SET name = ?, role = ?, facility_id = COALESCE(?, facility_id), hospital_name = COALESCE(?, hospital_name), region = COALESCE(?, region), updated_at = ?
      WHERE phone = ?
    `).run(
      name || String(existing.name),
      role,
      body.facilityId ?? null,
      body.hospitalName ?? null,
      body.region ?? null,
      now,
      phone,
    );
  } else {
    db.prepare(`
      INSERT INTO users (id, phone, name, role, facility_id, hospital_name, region, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      phone,
      name || 'CareMesh User',
      role,
      body.facilityId ?? null,
      body.hospitalName ?? null,
      body.region ?? null,
      now,
      now,
    );
  }

  const user = {
    name: name || (existing ? String(existing.name) : 'CareMesh User'),
    phone,
    role,
    isGuest: false,
    ...(body.facilityId ? { facilityId: body.facilityId } : {}),
    ...(body.hospitalName ? { hospitalName: body.hospitalName } : {}),
    ...(body.region ? { region: body.region } : {}),
  };

  res.json({ user, profile: getProfileFromDb(phone) });
});

app.get('/api/profiles/:phone', (req: Request, res: Response) => {
  const phone = String(req.params.phone).replace(/\D/g, '').slice(0, 10);
  if (phone.length !== 10) {
    res.status(400).json({ error: 'Valid 10-digit phone required' });
    return;
  }
  res.json({ profile: getProfileFromDb(phone) });
});

app.put('/api/profiles/:phone', (req: Request, res: Response) => {
  const phone = String(req.params.phone).replace(/\D/g, '').slice(0, 10);
  if (phone.length !== 10) {
    res.status(400).json({ error: 'Valid 10-digit phone required' });
    return;
  }
  const p = (req.body ?? {}) as HealthProfileInput;
  const normalized = {
    age: String(p.age ?? '').trim(),
    bloodGroup: String(p.bloodGroup ?? '').trim(),
    allergies: String(p.allergies ?? '').trim(),
    medications: String(p.medications ?? '').trim(),
    chronicConditions: Array.isArray(p.chronicConditions) ? p.chronicConditions.map(String) : [],
    emergencyContactName: String(p.emergencyContactName ?? '').trim(),
    emergencyContactPhone: String(p.emergencyContactPhone ?? '').replace(/\D/g, '').slice(0, 10),
    consent: p.consent === true,
  };
  const now = new Date().toISOString();
  getDb().prepare(`
    INSERT INTO profiles (phone, age, blood_group, allergies, medications, chronic_conditions_json, emergency_contact_name, emergency_contact_phone, consent, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(phone) DO UPDATE SET
      age = excluded.age,
      blood_group = excluded.blood_group,
      allergies = excluded.allergies,
      medications = excluded.medications,
      chronic_conditions_json = excluded.chronic_conditions_json,
      emergency_contact_name = excluded.emergency_contact_name,
      emergency_contact_phone = excluded.emergency_contact_phone,
      consent = excluded.consent,
      updated_at = excluded.updated_at
  `).run(
    phone,
    normalized.age,
    normalized.bloodGroup,
    normalized.allergies,
    normalized.medications,
    JSON.stringify(normalized.chronicConditions),
    normalized.emergencyContactName,
    normalized.emergencyContactPhone,
    normalized.consent ? 1 : 0,
    now,
  );
  res.json({ profile: normalized });
});

// API 404 handler MUST run before SPA catch-all
app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found' });
});

// ---------------------------------------------------------------------------
// Serve built Vite SPA in standalone production (Docker / local `npm start`)
// ---------------------------------------------------------------------------
if (!process.env.VERCEL) {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CareMesh API running on http://localhost:${PORT} (AI: ${getActiveAiProvider()})`);
  });
}

export default app;
