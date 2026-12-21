import { getCaseById, getDb, getFacilityById, getHandoffByCaseId, getHandoffByToken, recordSms } from '../db.ts';
import { matchFacilities } from './matching.ts';
import type { AmbulanceStatus, CaseRecord, HandoffRecord } from '../types.ts';

function generateUniqueToken(): string {
  const db = getDb();
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const num = Math.floor(1000 + Math.random() * 9000);
    const token = `HND-${num}`;
    const existing = db.prepare(`SELECT 1 FROM handoffs WHERE token = ?`).get(token);
    if (!existing) return token;
  }
  return `HND-${Date.now().toString().slice(-4)}`;
}

function estimateEta(distanceKm: number): number {
  return Math.max(4, Math.min(28, Math.round(distanceKm * 3.2 + 2)));
}

export function acceptCaseHandoff(
  caseId: string,
  facilityId: string,
): { caseRecord: CaseRecord; handoff: HandoffRecord } {
  const db = getDb();
  const existingCase = getCaseById(caseId);
  if (!existingCase) {
    throw new Error(`Case ${caseId} not found`);
  }

  // Idempotent return if already accepted/received by the same facility
  const existingHandoff = getHandoffByCaseId(caseId);
  if (existingHandoff) {
    return { caseRecord: existingCase, handoff: existingHandoff };
  }

  const facility = getFacilityById(
    facilityId,
    existingCase.lat ?? undefined,
    existingCase.lng ?? undefined,
  );
  if (!facility) {
    throw new Error(`Facility ${facilityId} not found`);
  }
  if (facility.beds.staffed <= 0) {
    throw new Error(`${facility.name} has 0 staffed beds available`);
  }

  const now = new Date().toISOString();
  const token = generateUniqueToken();
  const etaMinutes = estimateEta(facility.distanceKm);
  const ambulancePool = ['Ambulance 108', 'Ambulance 102', 'EMRI-44', 'EMRI-19'];
  const ambulanceNumber = ambulancePool[Math.floor(Math.random() * ambulancePool.length)];
  const handoffId = `hnd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  db.exec('BEGIN');
  try {
    // Decrement staffed & ready bed atomically and increment occupied
    db.prepare(`
      UPDATE beds
      SET staffed = MAX(0, staffed - 1),
          occupied = MIN(total, occupied + 1),
          updated_at = ?
      WHERE facility_id = ?
    `).run(now, facilityId);

    db.prepare(`UPDATE facilities SET updated_at = ? WHERE id = ?`).run(now, facilityId);

    db.prepare(`
      INSERT INTO handoffs (id, case_id, facility_id, token, ambulance_number, eta_minutes, ambulance_status, accepted_at, received_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'dispatched', ?, NULL, ?)
    `).run(handoffId, caseId, facilityId, token, ambulanceNumber, etaMinutes, now, now);

    db.prepare(`
      UPDATE cases
      SET selected_facility_id = ?,
          status = 'ACCEPTED',
          updated_at = ?
      WHERE id = ?
    `).run(facilityId, now, caseId);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (existingCase.patientPhone) {
    recordSms(
      existingCase.patientPhone,
      'out',
      `CareMesh [${caseId}] ACCEPTED by ${facility.name}. ${ambulanceNumber} dispatched (ETA ${etaMinutes} min). Show token ${token} at desk.`,
      caseId,
    );
  }

  const updatedCase = getCaseById(caseId)!;
  const handoff = getHandoffByCaseId(caseId)!;
  return { caseRecord: updatedCase, handoff };
}

export function rejectCaseHandoff(
  caseId: string,
  facilityId: string,
): { caseRecord: CaseRecord; reroutedTo: string | null } {
  const db = getDb();
  const existingCase = getCaseById(caseId);
  if (!existingCase) {
    throw new Error(`Case ${caseId} not found`);
  }
  if (existingCase.status === 'ACCEPTED' || existingCase.status === 'RECEIVED') {
    throw new Error(`Case ${caseId} has already been ${existingCase.status.toLowerCase()} and cannot be declined`);
  }

  const rejectedSet = new Set(existingCase.rejectedFacilityIds);
  rejectedSet.add(facilityId);
  const rejectedIds = Array.from(rejectedSet);

  // Re-compute matches excluding rejected facilities
  const nextMatches = matchFacilities(existingCase.parsed, existingCase.triage, {
    lat: existingCase.lat,
    lng: existingCase.lng,
    bloodGroup: existingCase.bloodGroup,
    excludeFacilityIds: rejectedIds,
  });

  const nextBest = nextMatches.find((m) => !m.skipped) ?? null;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE cases
    SET rejected_facility_ids_json = ?,
        matches_json = ?,
        selected_facility_id = ?,
        status = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    JSON.stringify(rejectedIds),
    JSON.stringify(nextMatches),
    nextBest?.facilityId ?? null,
    nextBest ? 'MATCHED' : 'REJECTED',
    now,
    caseId,
  );

  if (existingCase.patientPhone) {
    const msg = nextBest
      ? `CareMesh [${caseId}] previous hospital full. Automatically re-routed to ${nextBest.name} (${nextBest.staffedBeds} staffed beds).`
      : `CareMesh [${caseId}] no accepting hospitals with staffed beds found. Escalated to regional coordinator.`;
    recordSms(existingCase.patientPhone, 'out', msg, caseId);
  }

  return {
    caseRecord: getCaseById(caseId)!,
    reroutedTo: nextBest?.name ?? null,
  };
}

export function updateAmbulanceStatus(
  caseIdOrToken: string,
  nextStatus: AmbulanceStatus,
): { caseRecord: CaseRecord; handoff: HandoffRecord } {
  const db = getDb();
  const existing = getHandoffByCaseId(caseIdOrToken) ?? getHandoffByToken(caseIdOrToken);
  if (!existing) {
    throw new Error(`Handoff for ${caseIdOrToken} not found`);
  }

  const now = new Date().toISOString();
  const isArrived = nextStatus === 'arrived';

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE handoffs
      SET ambulance_status = ?,
          received_at = CASE WHEN ? THEN COALESCE(received_at, ?) ELSE received_at END,
          updated_at = ?
      WHERE case_id = ?
    `).run(nextStatus, isArrived ? 1 : 0, now, now, existing.caseId);

    db.prepare(`
      UPDATE cases
      SET status = ?,
          updated_at = ?
      WHERE id = ?
    `).run(isArrived ? 'RECEIVED' : 'ACCEPTED', now, existing.caseId);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updatedCase = getCaseById(existing.caseId)!;
  const handoff = getHandoffByCaseId(existing.caseId)!;

  if (updatedCase.patientPhone) {
    const label =
      nextStatus === 'arrived'
        ? `RECEIVED at ${handoff.hospitalName}. Show token ${handoff.token} at desk.`
        : nextStatus === 'picked_up'
          ? `${handoff.ambulanceNumber} has picked you up. En route to ${handoff.hospitalName}.`
          : `${handoff.ambulanceNumber} dispatched. ETA ${handoff.etaMinutes} min.`;
    recordSms(updatedCase.patientPhone, 'out', `CareMesh [${handoff.caseId}] ${label}`, handoff.caseId);
  }

  return { caseRecord: updatedCase, handoff };
}
