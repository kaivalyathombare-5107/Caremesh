import { SUPPLY_META, getDb, listFacilities } from '../db.ts';
import type { FacilityRecord, SupplyKey, SupplyTransferItem, TriageLevel } from '../types.ts';

const URGENCY_ORDER: Record<TriageLevel, number> = {
  RED: 0,
  AMBER: 1,
  GREEN: 2,
};

export function normalizeUrgency(raw: string | undefined): TriageLevel {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'CRITICAL' || upper === 'RED') return 'RED';
  if (upper === 'HIGH' || upper === 'AMBER') return 'AMBER';
  return 'GREEN';
}

function getStockAndThreshold(facility: FacilityRecord, key: SupplyKey): { stock: number; threshold: number } {
  const item = facility.supplyItems.find((s) => s.key === key);
  if (item) return { stock: item.stock, threshold: item.threshold };
  return { stock: facility.supplies[key], threshold: SUPPLY_META[key].defaultThreshold };
}

function findBestDonor(
  facilities: FacilityRecord[],
  excludeId: string,
  supplyKey: SupplyKey,
  neededAmount: number,
  preferredDonorId?: string | null,
): { donor: FacilityRecord; surplus: number } | null {
  if (preferredDonorId && preferredDonorId !== excludeId) {
    const preferred = facilities.find((f) => f.facilityId === preferredDonorId);
    if (preferred) {
      const { stock, threshold } = getStockAndThreshold(preferred, supplyKey);
      const surplus = Math.max(0, stock - threshold);
      if (surplus > 0) return { donor: preferred, surplus };
    }
  }

  let best: { donor: FacilityRecord; surplus: number } | null = null;
  for (const f of facilities) {
    if (f.facilityId === excludeId) continue;
    // Prefer road-accessible donors so supplies aren't stranded behind blocked roads
    if (!f.accessible) continue;
    const { stock, threshold } = getStockAndThreshold(f, supplyKey);
    const surplus = stock - threshold;
    if (surplus <= 0) continue;
    if (!best || (surplus >= neededAmount && best.surplus < neededAmount) || surplus > best.surplus) {
      best = { donor: f, surplus };
    }
  }
  // Fallback to inaccessible donors only if no accessible surplus exists
  if (!best) {
    for (const f of facilities) {
      if (f.facilityId === excludeId) continue;
      const { stock, threshold } = getStockAndThreshold(f, supplyKey);
      const surplus = stock - threshold;
      if (surplus > 0 && (!best || surplus > best.surplus)) {
        best = { donor: f, surplus };
      }
    }
  }
  return best;
}

export function listSupplyAllocations(): {
  requests: SupplyTransferItem[];
  transfers: SupplyTransferItem[];
} {
  const db = getDb();
  const facilities = listFacilities();
  const byId = new Map(facilities.map((f) => [f.facilityId, f]));

  const rows = db.prepare(`SELECT * FROM supply_requests ORDER BY created_at DESC`).all() as Array<{
    id: string;
    facility_id: string;
    supply_key: SupplyKey;
    supply_label: string;
    quantity: number;
    urgency: TriageLevel;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    from_facility_id: string | null;
    notes: string;
    created_at: string;
    resolved_at: string | null;
  }>;

  const requests: SupplyTransferItem[] = [];
  const coveredPairs = new Set<string>();

  for (const r of rows) {
    const recipient = byId.get(r.facility_id);
    if (!recipient) continue;
    const donorMatch = findBestDonor(facilities, r.facility_id, r.supply_key, r.quantity, r.from_facility_id);
    const fallbackDonor = donorMatch?.donor ?? facilities.find((f) => f.facilityId !== r.facility_id) ?? recipient;
    const surplus = donorMatch?.surplus ?? 0;

    if (r.status === 'PENDING') {
      coveredPairs.add(`${r.facility_id}:${r.supply_key}`);
    }

    requests.push({
      id: r.id,
      requestId: r.id,
      urgency: r.urgency,
      supplyKey: r.supply_key,
      supplyLabel: r.supply_label,
      category: SUPPLY_META[r.supply_key]?.category ?? 'equipment',
      fromFacilityId: fallbackDonor.facilityId,
      fromName: fallbackDonor.name,
      surplusAmount: surplus,
      toFacilityId: recipient.facilityId,
      toName: recipient.name,
      transferAmount: r.quantity,
      reason: r.notes || `Requested by ${recipient.name}`,
      status: r.status,
      approved: r.status === 'APPROVED',
      source: 'request',
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    });
  }

  // Also auto-detect critical shortages from live DB stock vs threshold so coordinators always act on ground truth
  const autoSuggestions: SupplyTransferItem[] = [];
  for (const f of facilities) {
    for (const item of f.supplyItems) {
      if (coveredPairs.has(`${f.facilityId}:${item.key}`)) continue;
      if (item.stock >= item.threshold) continue;
      const deficit = item.threshold - item.stock;
      const ratio = item.threshold > 0 ? item.stock / item.threshold : 1;
      const urgency: TriageLevel = item.stock === 0 || ratio <= 0.4 ? 'RED' : ratio <= 0.75 ? 'AMBER' : 'GREEN';
      const donorMatch = findBestDonor(facilities, f.facilityId, item.key, deficit);
      if (!donorMatch) continue;
      const transferAmount = Math.max(1, Math.min(deficit, donorMatch.surplus));
      autoSuggestions.push({
        id: `auto-${f.facilityId}-${item.key}`,
        urgency,
        supplyKey: item.key,
        supplyLabel: SUPPLY_META[item.key].label,
        category: SUPPLY_META[item.key].category,
        fromFacilityId: donorMatch.donor.facilityId,
        fromName: donorMatch.donor.name,
        surplusAmount: donorMatch.surplus,
        toFacilityId: f.facilityId,
        toName: f.name,
        transferAmount,
        reason: `Stock ${item.stock}/${item.threshold} below reorder threshold`,
        status: 'PENDING',
        approved: false,
        source: 'auto',
        createdAt: item.updatedAt,
        resolvedAt: null,
      });
    }
  }

  // Combine pending first, ordered by clinical urgency (RED > AMBER > GREEN), then approved history
  const transfers = [...requests, ...autoSuggestions].sort((a, b) => {
    if (a.approved !== b.approved) return a.approved ? 1 : -1;
    const uDiff = URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency];
    if (uDiff !== 0) return uDiff;
    return b.transferAmount - a.transferAmount;
  });

  return { requests, transfers };
}

export function createSupplyRequest(input: {
  facilityId: string;
  supplyKey: SupplyKey;
  quantity: number;
  urgency?: string;
  notes?: string;
}): SupplyTransferItem {
  const db = getDb();
  const meta = SUPPLY_META[input.supplyKey];
  if (!meta) throw new Error(`Unknown supply key: ${input.supplyKey}`);

  const quantity = Math.max(1, Math.round(Number(input.quantity)));
  const urgency = normalizeUrgency(input.urgency);
  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const now = new Date().toISOString();

  const facilities = listFacilities();
  if (!facilities.some((f) => f.facilityId === input.facilityId)) {
    throw new Error(`Facility ${input.facilityId} not found`);
  }
  const donorMatch = findBestDonor(facilities, input.facilityId, input.supplyKey, quantity);

  db.prepare(`
    INSERT INTO supply_requests (id, facility_id, supply_key, supply_label, quantity, urgency, status, from_facility_id, notes, created_at, resolved_at)
    VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, NULL)
  `).run(
    id,
    input.facilityId,
    input.supplyKey,
    meta.label,
    quantity,
    urgency,
    donorMatch?.donor.facilityId ?? null,
    (input.notes ?? '').trim(),
    now,
  );

  const created = listSupplyAllocations().transfers.find((t) => t.id === id);
  if (!created) throw new Error('Failed to load created supply request');
  return created;
}

export function approveSupplyTransfer(input: {
  requestId?: string;
  fromFacilityId: string;
  toFacilityId: string;
  supplyKey: SupplyKey;
  amount: number;
  urgency?: string;
}): { ok: true; transferId: string; movedAmount: number } {
  const db = getDb();
  const now = new Date().toISOString();
  const requestedAmount = Math.max(1, Math.round(Number(input.amount)));

  if (input.fromFacilityId === input.toFacilityId) {
    throw new Error('Source and destination facilities must differ');
  }

  db.exec('BEGIN');
  try {
    if (input.requestId && !input.requestId.startsWith('auto-')) {
      const reqRow = db.prepare(`SELECT status FROM supply_requests WHERE id = ?`).get(input.requestId) as { status: string } | undefined;
      if (!reqRow) throw new Error(`Supply request ${input.requestId} not found`);
      if (reqRow.status === 'APPROVED') {
        db.exec('COMMIT');
        return { ok: true, transferId: input.requestId, movedAmount: 0 };
      }
    }

    const fromRow = db.prepare(`SELECT stock FROM supplies WHERE facility_id = ? AND key = ?`).get(input.fromFacilityId, input.supplyKey) as { stock: number } | undefined;
    const toRow = db.prepare(`SELECT stock FROM supplies WHERE facility_id = ? AND key = ?`).get(input.toFacilityId, input.supplyKey) as { stock: number } | undefined;
    if (!fromRow || !toRow) {
      throw new Error('Supply record missing for source or destination facility');
    }

    const movedAmount = Math.min(requestedAmount, fromRow.stock);
    if (movedAmount <= 0) {
      throw new Error('Source facility has 0 stock available to transfer');
    }

    db.prepare(`UPDATE supplies SET stock = stock - ?, updated_at = ? WHERE facility_id = ? AND key = ?`).run(
      movedAmount,
      now,
      input.fromFacilityId,
      input.supplyKey,
    );
    db.prepare(`UPDATE supplies SET stock = stock + ?, updated_at = ? WHERE facility_id = ? AND key = ?`).run(
      movedAmount,
      now,
      input.toFacilityId,
      input.supplyKey,
    );
    db.prepare(`UPDATE facilities SET updated_at = ? WHERE id IN (?, ?)`).run(
      now,
      input.fromFacilityId,
      input.toFacilityId,
    );

    let transferId = input.requestId ?? '';
    if (input.requestId && !input.requestId.startsWith('auto-')) {
      db.prepare(`
        UPDATE supply_requests
        SET status = 'APPROVED', from_facility_id = ?, quantity = ?, resolved_at = ?
        WHERE id = ?
      `).run(input.fromFacilityId, movedAmount, now, input.requestId);
    } else {
      transferId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const meta = SUPPLY_META[input.supplyKey];
      db.prepare(`
        INSERT INTO supply_requests (id, facility_id, supply_key, supply_label, quantity, urgency, status, from_facility_id, notes, created_at, resolved_at)
        VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?, ?, ?)
      `).run(
        transferId,
        input.toFacilityId,
        input.supplyKey,
        meta.label,
        movedAmount,
        normalizeUrgency(input.urgency),
        input.fromFacilityId,
        'Auto-detected shortage transfer approved by coordinator',
        now,
        now,
      );
    }

    db.exec('COMMIT');
    return { ok: true, transferId, movedAmount };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
