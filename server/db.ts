import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  BloodInventory,
  CaseRecord,
  FacilityMatch,
  FacilityRecord,
  HandoffRecord,
  ParsedSymptoms,
  SmsMessageRecord,
  SupplyInventoryItem,
  SupplyKey,
  TriageLevel,
  TriageResult,
} from './types.ts';

// Detect serverless read-only environments (Vercel Services, AWS Lambda, etc.) where /var/task is read-only.
// Note: /tmp SQLite is ephemeral across serverless cold starts — use Postgres (e.g. Neon) for durable cloud persistence.
const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.LAMBDA_TASK_ROOT ||
    process.cwd().startsWith('/var/task'),
);

const DEFAULT_LOCAL_DB_PATH = path.resolve(process.cwd(), 'data', 'caremesh.db');
const TMP_DB_PATH = path.join(os.tmpdir(), 'caremesh.db');

const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : IS_SERVERLESS
    ? TMP_DB_PATH
    : DEFAULT_LOCAL_DB_PATH;

const SUPPLY_META: Record<
  SupplyKey,
  { name: string; label: string; category: 'equipment' | 'medicine'; defaultThreshold: number }
> = {
  oxygenCylinders: { name: 'Oxygen cylinders', label: 'oxygen', category: 'equipment', defaultThreshold: 25 },
  ventilators: { name: 'Ventilators', label: 'ventilators', category: 'equipment', defaultThreshold: 10 },
  ppeKits: { name: 'PPE kits', label: 'PPE kits', category: 'equipment', defaultThreshold: 180 },
  insulin: { name: 'Insulin vials', label: 'insulin vials', category: 'medicine', defaultThreshold: 30 },
  antibiotics: { name: 'Antibiotic courses', label: 'antibiotics', category: 'medicine', defaultThreshold: 50 },
  ivFluids: { name: 'IV / ORS fluids', label: 'IV/ORS fluids', category: 'medicine', defaultThreshold: 80 },
};

const ALL_SUPPLY_KEYS: SupplyKey[] = [
  'oxygenCylinders',
  'ventilators',
  'ppeKits',
  'insulin',
  'antibiotics',
  'ivFluids',
];

export { SUPPLY_META, ALL_SUPPLY_KEYS };

export function minutesAgoIso(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function calcMinutesAgo(iso: string): number {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / 60_000));
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// Default Bengaluru reference coordinate (MG Road Metro Station)
export const DEFAULT_REF_LAT = 12.9756;
export const DEFAULT_REF_LNG = 77.6066;

let dbInstance: DatabaseSync | null = null;

function openSqliteWithFallback(preferredPath: string): DatabaseSync {
  try {
    fs.mkdirSync(path.dirname(preferredPath), { recursive: true });
    return new DatabaseSync(preferredPath);
  } catch (err) {
    if (preferredPath === TMP_DB_PATH) throw err;
    console.warn(`Falling back to ${TMP_DB_PATH} because ${preferredPath} is not writable:`, err);
    fs.mkdirSync(path.dirname(TMP_DB_PATH), { recursive: true });
    return new DatabaseSync(TMP_DB_PATH);
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const db = openSqliteWithFallback(DB_PATH);
  try {
    db.exec('PRAGMA journal_mode = WAL;');
  } catch {
    // Some tmp/overlay filesystems fall back to rollback journal automatically
  }
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  migrateSchema(db);
  seedDatabase(db);
  seedMissingMedicines(db);
  dbInstance = db;
  return db;
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

function migrateSchema(db: DatabaseSync): void {
  if (!hasColumn(db, 'facilities', 'accessible')) {
    db.exec(`ALTER TABLE facilities ADD COLUMN accessible INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!hasColumn(db, 'facilities', 'access_note')) {
    db.exec(`ALTER TABLE facilities ADD COLUMN access_note TEXT NOT NULL DEFAULT '';`);
  }
  if (!hasColumn(db, 'cases', 'isolated')) {
    db.exec(`ALTER TABLE cases ADD COLUMN isolated INTEGER NOT NULL DEFAULT 0;`);
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      capabilities_json TEXT NOT NULL,
      blood_json TEXT NOT NULL,
      accepting_patients INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS beds (
      facility_id TEXT PRIMARY KEY,
      total INTEGER NOT NULL,
      occupied INTEGER NOT NULL,
      staffed INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS supplies (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      key TEXT NOT NULL,
      name TEXT NOT NULL,
      stock INTEGER NOT NULL,
      threshold INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (facility_id, key),
      FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL DEFAULT 'app',
      patient_name TEXT NOT NULL,
      patient_phone TEXT NOT NULL DEFAULT '',
      age INTEGER,
      blood_group TEXT NOT NULL DEFAULT '',
      allergies TEXT NOT NULL DEFAULT '',
      medications TEXT NOT NULL DEFAULT '',
      chronic_conditions_json TEXT NOT NULL DEFAULT '[]',
      symptom_text TEXT NOT NULL,
      parsed_json TEXT NOT NULL,
      location_text TEXT NOT NULL,
      lat REAL,
      lng REAL,
      triage_level TEXT NOT NULL,
      triage_score INTEGER NOT NULL,
      triage_reasons_json TEXT NOT NULL,
      matches_json TEXT NOT NULL,
      selected_facility_id TEXT,
      status TEXT NOT NULL DEFAULT 'MATCHED',
      rejected_facility_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (selected_facility_id) REFERENCES facilities(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS handoffs (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL UNIQUE,
      facility_id TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      ambulance_number TEXT NOT NULL,
      eta_minutes INTEGER NOT NULL,
      ambulance_status TEXT NOT NULL DEFAULT 'dispatched',
      accepted_at TEXT NOT NULL,
      received_at TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
      FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS supply_requests (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      supply_key TEXT NOT NULL,
      supply_label TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      urgency TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      from_facility_id TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
      FOREIGN KEY (from_facility_id) REFERENCES facilities(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      facility_id TEXT,
      hospital_name TEXT,
      region TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      phone TEXT PRIMARY KEY,
      age TEXT NOT NULL DEFAULT '',
      blood_group TEXT NOT NULL DEFAULT '',
      allergies TEXT NOT NULL DEFAULT '',
      medications TEXT NOT NULL DEFAULT '',
      chronic_conditions_json TEXT NOT NULL DEFAULT '[]',
      emergency_contact_name TEXT NOT NULL DEFAULT '',
      emergency_contact_phone TEXT NOT NULL DEFAULT '',
      consent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sms_messages (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      direction TEXT NOT NULL,
      body TEXT NOT NULL,
      case_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doctor_callbacks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      issue TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL
    );
  `);
}

interface SeedFacility {
  id: string;
  name: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
  capabilities: string[];
  beds: { total: number; occupied: number; staffed: number };
  blood: BloodInventory;
  supplies: Record<SupplyKey, { stock: number; threshold: number }>;
  updatedMinutesAgo: number;
  acceptingPatients: boolean;
  accessible?: boolean;
  accessNote?: string;
}

const DEFAULT_MEDICINE_SEED: Record<string, Record<'insulin' | 'antibiotics' | 'ivFluids', { stock: number; threshold: number }>> = {
  'fac-001': { insulin: { stock: 42, threshold: 30 }, antibiotics: { stock: 120, threshold: 60 }, ivFluids: { stock: 210, threshold: 100 } },
  'fac-002': { insulin: { stock: 12, threshold: 30 }, antibiotics: { stock: 28, threshold: 60 }, ivFluids: { stock: 65, threshold: 120 } },
  'fac-003': { insulin: { stock: 95, threshold: 35 }, antibiotics: { stock: 240, threshold: 80 }, ivFluids: { stock: 420, threshold: 120 } },
  'fac-004': { insulin: { stock: 18, threshold: 30 }, antibiotics: { stock: 44, threshold: 50 }, ivFluids: { stock: 92, threshold: 80 } },
  'fac-005': { insulin: { stock: 54, threshold: 25 }, antibiotics: { stock: 135, threshold: 50 }, ivFluids: { stock: 195, threshold: 80 } },
  'fac-006': { insulin: { stock: 0, threshold: 25 }, antibiotics: { stock: 14, threshold: 60 }, ivFluids: { stock: 24, threshold: 100 } },
  'fac-007': { insulin: { stock: 68, threshold: 30 }, antibiotics: { stock: 180, threshold: 60 }, ivFluids: { stock: 310, threshold: 100 } },
  'fac-008': { insulin: { stock: 88, threshold: 35 }, antibiotics: { stock: 210, threshold: 70 }, ivFluids: { stock: 360, threshold: 120 } },
};

const SEED_FACILITIES: SeedFacility[] = [
  {
    id: 'fac-001',
    name: 'St. Martha’s Medical Centre',
    address: 'Nrupathunga Road, Sampangi Rama Nagar, Bengaluru 560001',
    phone: '+91 80 2227 5081',
    lat: 12.9719,
    lng: 77.5872,
    capabilities: ['Emergency & Triage', 'Cardiac Care', 'Trauma Unit', 'ICU', 'CT / MRI'],
    beds: { total: 420, occupied: 368, staffed: 34 },
    blood: { 'A+': 18, 'B+': 24, 'O+': 31, 'O-': 6, 'AB+': 9 },
    supplies: {
      oxygenCylinders: { stock: 64, threshold: 25 },
      ventilators: { stock: 19, threshold: 10 },
      ppeKits: { stock: 420, threshold: 180 },
      ...DEFAULT_MEDICINE_SEED['fac-001'],
    },
    updatedMinutesAgo: 4,
    acceptingPatients: true,
    accessible: true,
  },
  {
    id: 'fac-002',
    name: 'Victoria Government Hospital',
    address: 'Fort Road, Kalasipalya, Bengaluru 560002',
    phone: '+91 80 2670 1150',
    lat: 12.9635,
    lng: 77.5736,
    capabilities: ['Emergency & Triage', 'Trauma Unit', 'Burns Ward', 'General ICU'],
    beds: { total: 650, occupied: 618, staffed: 0 },
    blood: { 'A+': 11, 'B+': 14, 'O+': 8, 'O-': 1, 'AB+': 4 },
    supplies: {
      oxygenCylinders: { stock: 28, threshold: 25 },
      ventilators: { stock: 7, threshold: 10 },
      ppeKits: { stock: 140, threshold: 200 },
      ...DEFAULT_MEDICINE_SEED['fac-002'],
    },
    updatedMinutesAgo: 12,
    acceptingPatients: false,
    accessible: true,
  },
  {
    id: 'fac-003',
    name: 'Manipal Hospital, Old Airport Road',
    address: '98 HAL Old Airport Road, Kodihalli, Bengaluru 560017',
    phone: '+91 80 2502 4444',
    lat: 12.9592,
    lng: 77.648,
    capabilities: ['Emergency & Triage', 'Cardiac Care', 'Neurology', 'Trauma Unit', 'Pediatric ICU'],
    beds: { total: 580, occupied: 492, staffed: 52 },
    blood: { 'A+': 29, 'B+': 35, 'O+': 42, 'O-': 11, 'AB+': 15 },
    supplies: {
      oxygenCylinders: { stock: 112, threshold: 30 },
      ventilators: { stock: 34, threshold: 12 },
      ppeKits: { stock: 860, threshold: 220 },
      ...DEFAULT_MEDICINE_SEED['fac-003'],
    },
    updatedMinutesAgo: 2,
    acceptingPatients: true,
    accessible: true,
  },
  {
    id: 'fac-004',
    name: 'Bowring & Lady Curzon Hospital',
    address: 'Shivaji Nagar, Lady Curzon Road, Bengaluru 560001',
    phone: '+91 80 2559 1362',
    lat: 12.9822,
    lng: 77.6038,
    capabilities: ['Emergency & Triage', 'Maternity', 'General Medicine', 'Dialysis'],
    beds: { total: 310, occupied: 294, staffed: 2 },
    blood: { 'A+': 8, 'B+': 12, 'O+': 14, 'O-': 2, 'AB+': 3 },
    supplies: {
      oxygenCylinders: { stock: 16, threshold: 25 },
      ventilators: { stock: 5, threshold: 10 },
      ppeKits: { stock: 145, threshold: 160 },
      ...DEFAULT_MEDICINE_SEED['fac-004'],
    },
    updatedMinutesAgo: 19,
    acceptingPatients: true,
    accessible: true,
  },
  {
    id: 'fac-005',
    name: 'Fortis Hospital, Cunningham Road',
    address: '14 Cunningham Road, Vasanth Nagar, Bengaluru 560052',
    phone: '+91 80 4199 4444',
    lat: 12.9896,
    lng: 77.5946,
    capabilities: ['Emergency & Triage', 'Cardiac Care', 'Cath Lab', 'ICU', 'Orthopedics'],
    beds: { total: 240, occupied: 201, staffed: 21 },
    blood: { 'A+': 14, 'B+': 16, 'O+': 20, 'O-': 4, 'AB+': 7 },
    supplies: {
      oxygenCylinders: { stock: 45, threshold: 20 },
      ventilators: { stock: 16, threshold: 8 },
      ppeKits: { stock: 310, threshold: 150 },
      ...DEFAULT_MEDICINE_SEED['fac-005'],
    },
    updatedMinutesAgo: 7,
    acceptingPatients: true,
    accessible: true,
  },
  {
    id: 'fac-006',
    name: 'Sanjay Gandhi Trauma & Ortho Centre',
    address: 'Byrasandra, Jayanagar East, Bengaluru 560011',
    phone: '+91 80 2656 4516',
    lat: 12.9378,
    lng: 77.5924,
    capabilities: ['Trauma Unit', 'Orthopedics', 'Spine Surgery', 'Emergency & Triage'],
    beds: { total: 300, occupied: 288, staffed: 0 },
    blood: { 'A+': 6, 'B+': 5, 'O+': 4, 'O-': 0, 'AB+': 2 },
    supplies: {
      oxygenCylinders: { stock: 0, threshold: 25 },
      ventilators: { stock: 3, threshold: 10 },
      ppeKits: { stock: 95, threshold: 180 },
      ...DEFAULT_MEDICINE_SEED['fac-006'],
    },
    updatedMinutesAgo: 26,
    acceptingPatients: false,
    accessible: false,
    accessNote: 'Approach road flooded — ambulance access blocked',
  },
  {
    id: 'fac-007',
    name: 'Sakra World Hospital',
    address: 'SY No 52/2 & 52/3, Devarabeesanahalli, Bengaluru 560103',
    phone: '+91 80 4969 4969',
    lat: 12.9296,
    lng: 77.6844,
    capabilities: ['Emergency & Triage', 'Cardiac Care', 'Neurology', 'Trauma Unit', 'Stroke Unit'],
    beds: { total: 350, occupied: 295, staffed: 29 },
    blood: { 'A+': 21, 'B+': 19, 'O+': 26, 'O-': 7, 'AB+': 10 },
    supplies: {
      oxygenCylinders: { stock: 78, threshold: 25 },
      ventilators: { stock: 24, threshold: 10 },
      ppeKits: { stock: 540, threshold: 180 },
      ...DEFAULT_MEDICINE_SEED['fac-007'],
    },
    updatedMinutesAgo: 5,
    acceptingPatients: true,
    accessible: true,
  },
  {
    id: 'fac-008',
    name: 'Narayana Multispeciality Hospital',
    address: '258/A Bommasandra Industrial Area, Hosur Road, Bengaluru 560099',
    phone: '+91 80 7122 2222',
    lat: 12.8112,
    lng: 77.6948,
    capabilities: ['Emergency & Triage', 'Cardiac Care', 'Transplant Unit', 'Pediatric ICU', 'CT / MRI'],
    beds: { total: 520, occupied: 446, staffed: 41 },
    blood: { 'A+': 32, 'B+': 28, 'O+': 37, 'O-': 9, 'AB+': 14 },
    supplies: {
      oxygenCylinders: { stock: 95, threshold: 30 },
      ventilators: { stock: 30, threshold: 12 },
      ppeKits: { stock: 720, threshold: 200 },
      ...DEFAULT_MEDICINE_SEED['fac-008'],
    },
    updatedMinutesAgo: 9,
    acceptingPatients: true,
    accessible: true,
  },
];

function seedDatabase(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM facilities').get() as { count: number };
  if (countRow.count > 0) return;

  const insertFacility = db.prepare(`
    INSERT INTO facilities (id, name, address, phone, lat, lng, capabilities_json, blood_json, accepting_patients, accessible, access_note, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertBeds = db.prepare(`
    INSERT INTO beds (facility_id, total, occupied, staffed, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertSupply = db.prepare(`
    INSERT INTO supplies (id, facility_id, key, name, stock, threshold, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const f of SEED_FACILITIES) {
      const updatedAt = minutesAgoIso(f.updatedMinutesAgo);
      insertFacility.run(
        f.id,
        f.name,
        f.address,
        f.phone,
        f.lat,
        f.lng,
        JSON.stringify(f.capabilities),
        JSON.stringify(f.blood),
        f.acceptingPatients ? 1 : 0,
        f.accessible === false ? 0 : 1,
        f.accessNote ?? '',
        updatedAt,
      );
      insertBeds.run(f.id, f.beds.total, f.beds.occupied, f.beds.staffed, updatedAt);
      for (const key of ALL_SUPPLY_KEYS) {
        const meta = SUPPLY_META[key];
        const s = f.supplies[key];
        insertSupply.run(`${f.id}-${key}`, f.id, key, meta.name, s.stock, s.threshold, updatedAt);
      }
    }

    // Seed initial hero cases
    const now = minutesAgoIso(6);
    const insertCase = db.prepare(`
      INSERT INTO cases (
        id, channel, patient_name, patient_phone, age, blood_group, allergies, medications,
        chronic_conditions_json, symptom_text, parsed_json, location_text, lat, lng,
        triage_level, triage_score, triage_reasons_json, matches_json, selected_facility_id,
        status, rejected_facility_ids_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertCase.run(
      'CASE-1042',
      'app',
      'Rajesh Nair',
      '9845012345',
      65,
      'O+',
      'Penicillin',
      'Metformin 500mg, Amlodipine 5mg',
      JSON.stringify(['Hypertension', 'Diabetes']),
      'chest pain, age 65, oxygen 88%',
      JSON.stringify({
        age: 65,
        spo2: 88,
        heartRate: null,
        temperatureC: null,
        symptoms: ['chest pain', 'low oxygen saturation'],
        requiredCapabilities: ['Cardiac Care', 'ICU'],
        needsOxygen: true,
        needsVentilator: false,
        needsBlood: false,
        pregnancy: false,
        unconscious: false,
        severeBleeding: false,
        source: 'rules',
      }),
      'MG Road Metro Station, Bengaluru',
      12.9756,
      77.6066,
      'RED',
      92,
      JSON.stringify(['Low oxygen (88%)', 'Chest pain / cardiac warning', 'Age 65 (high-risk)', 'Chronic: Hypertension, Diabetes']),
      JSON.stringify([
        {
          facilityId: 'fac-001',
          name: 'St. Martha’s Medical Centre',
          distanceKm: 2.1,
          staffedBeds: 34,
          score: 94,
          reasons: ['Cardiac Care ready', '34 staffed beds open', 'Oxygen stocked (64)'],
        },
        {
          facilityId: 'fac-004',
          name: 'Bowring & Lady Curzon Hospital',
          distanceKm: 0.8,
          staffedBeds: 2,
          score: 48,
          reasons: ['Only 2 staffed beds', 'No Cardiac Care listed'],
          skipped: true,
          skippedReason: 'Missing Cardiac Care & low oxygen',
        },
        {
          facilityId: 'fac-005',
          name: 'Fortis Hospital, Cunningham Road',
          distanceKm: 2.0,
          staffedBeds: 21,
          score: 88,
          reasons: ['Cardiac Care ready', '21 staffed beds open', 'Oxygen stocked (45)'],
        },
      ]),
      'fac-001',
      'MATCHED',
      '[]',
      now,
      now,
    );

    insertCase.run(
      'CASE-1043',
      'sms',
      'Meera Kulkarni',
      '9880112233',
      41,
      'B+',
      'None reported',
      'Salbutamol inhaler',
      JSON.stringify(['Asthma']),
      'moderate wheezing and persistent cough, breathing a bit tight',
      JSON.stringify({
        age: 41,
        spo2: null,
        heartRate: null,
        temperatureC: null,
        symptoms: ['wheezing', 'cough', 'tight breathing'],
        requiredCapabilities: ['Emergency & Triage'],
        needsOxygen: true,
        needsVentilator: false,
        needsBlood: false,
        pregnancy: false,
        unconscious: false,
        severeBleeding: false,
        source: 'rules',
      }),
      'Indiranagar 100 Feet Road, Bengaluru',
      12.9784,
      77.6408,
      'AMBER',
      68,
      JSON.stringify(['Breathing tightness / wheezing', 'Chronic: Asthma']),
      JSON.stringify([
        {
          facilityId: 'fac-003',
          name: 'Manipal Hospital, Old Airport Road',
          distanceKm: 2.3,
          staffedBeds: 52,
          score: 91,
          reasons: ['52 staffed beds open', 'Oxygen stocked (112)'],
        },
        {
          facilityId: 'fac-001',
          name: 'St. Martha’s Medical Centre',
          distanceKm: 5.8,
          staffedBeds: 34,
          score: 79,
          reasons: ['34 staffed beds open', 'Oxygen stocked (64)'],
        },
      ]),
      'fac-001',
      'MATCHED',
      '[]',
      minutesAgoIso(11),
      minutesAgoIso(11),
    );

    insertCase.run(
      'CASE-1044',
      'app',
      'Arjun Verma',
      '9740998877',
      28,
      'A+',
      'Peanuts',
      'None',
      JSON.stringify(['None']),
      'minor ankle sprain walking in park, stable vitals',
      JSON.stringify({
        age: 28,
        spo2: null,
        heartRate: null,
        temperatureC: null,
        symptoms: ['ankle sprain'],
        requiredCapabilities: ['Emergency & Triage'],
        needsOxygen: false,
        needsVentilator: false,
        needsBlood: false,
        pregnancy: false,
        unconscious: false,
        severeBleeding: false,
        source: 'rules',
      }),
      'Cubbon Park East Gate, Bengaluru',
      12.9763,
      77.5993,
      'GREEN',
      30,
      JSON.stringify(['Minor injury / stable presentation']),
      JSON.stringify([
        {
          facilityId: 'fac-001',
          name: 'St. Martha’s Medical Centre',
          distanceKm: 1.4,
          staffedBeds: 34,
          score: 86,
          reasons: ['Emergency & Triage ready', '34 staffed beds open'],
        },
      ]),
      'fac-001',
      'MATCHED',
      '[]',
      minutesAgoIso(15),
      minutesAgoIso(15),
    );

    insertCase.run(
      'CASE-1039',
      'app',
      'Deepa Krishnan',
      '9900445566',
      54,
      'A+',
      'None reported',
      'Losartan 50mg',
      JSON.stringify(['Hypertension']),
      'dizziness, elevated blood pressure',
      JSON.stringify({
        age: 54,
        spo2: null,
        heartRate: null,
        temperatureC: null,
        symptoms: ['dizziness', 'high blood pressure'],
        requiredCapabilities: ['Emergency & Triage'],
        needsOxygen: false,
        needsVentilator: false,
        needsBlood: false,
        pregnancy: false,
        unconscious: false,
        severeBleeding: false,
        source: 'rules',
      }),
      'Brigade Road Junction, Bengaluru',
      12.9716,
      77.607,
      'AMBER',
      64,
      JSON.stringify(['Dizziness / possible hypotension or hypertension', 'Chronic: Hypertension']),
      JSON.stringify([
        {
          facilityId: 'fac-001',
          name: 'St. Martha’s Medical Centre',
          distanceKm: 2.1,
          staffedBeds: 34,
          score: 89,
          reasons: ['34 staffed beds open', 'Emergency & Triage ready'],
        },
      ]),
      'fac-001',
      'ACCEPTED',
      '[]',
      minutesAgoIso(22),
      minutesAgoIso(18),
    );

    db.prepare(`
      INSERT INTO handoffs (id, case_id, facility_id, token, ambulance_number, eta_minutes, ambulance_status, accepted_at, received_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'hnd-rec-1039',
      'CASE-1039',
      'fac-001',
      'HND-4821',
      'Ambulance 108',
      8,
      'dispatched',
      minutesAgoIso(18),
      null,
      minutesAgoIso(18),
    );

    // Seed supply requests
    const insertReq = db.prepare(`
      INSERT INTO supply_requests (id, facility_id, supply_key, supply_label, quantity, urgency, status, from_facility_id, notes, created_at, resolved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertReq.run('req-001', 'fac-006', 'oxygenCylinders', 'oxygen', 20, 'RED', 'PENDING', 'fac-003', 'Zero oxygen cylinders on site — critical trauma reserve.', minutesAgoIso(20), null);
    insertReq.run('req-002', 'fac-006', 'ventilators', 'ventilators', 4, 'RED', 'PENDING', 'fac-008', 'Trauma ICU running at 3 ventilators.', minutesAgoIso(16), null);
    insertReq.run('req-003', 'fac-004', 'oxygenCylinders', 'oxygen', 15, 'AMBER', 'PENDING', 'fac-007', 'Below reorder threshold of 25 cylinders.', minutesAgoIso(10), null);
    insertReq.run('req-004', 'fac-002', 'ppeKits', 'PPE kits', 60, 'GREEN', 'PENDING', 'fac-001', 'Replenishment for emergency ward.', minutesAgoIso(5), null);

    // Seed sample SMS history
    const insertSms = db.prepare(`
      INSERT INTO sms_messages (id, phone, direction, body, case_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertSms.run(
      'sms-seed-1',
      '9880112233',
      'in',
      'moderate wheezing and persistent cough, breathing a bit tight',
      'CASE-1043',
      minutesAgoIso(11),
    );
    insertSms.run(
      'sms-seed-2',
      '9880112233',
      'out',
      'CareMesh [CASE-1043] AMBER (68/100). Routed to St. Martha’s Medical Centre (34 staffed beds). Reply STATUS CASE-1043 for live updates.',
      'CASE-1043',
      minutesAgoIso(11),
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function seedMissingMedicines(db: DatabaseSync): void {
  const insertSupply = db.prepare(`
    INSERT OR IGNORE INTO supplies (id, facility_id, key, name, stock, threshold, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();
  for (const [facId, meds] of Object.entries(DEFAULT_MEDICINE_SEED)) {
    for (const key of ['insulin', 'antibiotics', 'ivFluids'] as const) {
      const meta = SUPPLY_META[key];
      const s = meds[key];
      insertSupply.run(`${facId}-${key}`, facId, key, meta.name, s.stock, s.threshold, now);
    }
  }
  // Ensure existing DB marks fac-006 access note if empty so cut-off demo is visible
  db.prepare(`
    UPDATE facilities SET accessible = 0, access_note = 'Approach road flooded — ambulance access blocked'
    WHERE id = 'fac-006' AND access_note = '' AND accepting_patients = 0
  `).run();

  // Seed one doctor callback if empty so Hospital Callbacks tab has live data
  const cbCount = (db.prepare(`SELECT COUNT(*) AS c FROM doctor_callbacks`).get() as { c: number }).c;
  if (cbCount === 0) {
    db.prepare(`
      INSERT INTO doctor_callbacks (id, name, phone, issue, status, created_at)
      VALUES (?, ?, ?, ?, 'PENDING', ?)
    `).run(
      'cb-seed-1',
      'Lakshmi Narayan',
      '9845123456',
      'Cut off by flooding in Jayanagar East — diabetic mother running low on insulin vials.',
      minutesAgoIso(14),
    );
  }
}

export function listFacilities(refLat = DEFAULT_REF_LAT, refLng = DEFAULT_REF_LNG): FacilityRecord[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT f.*, b.total, b.occupied, b.staffed, b.updated_at AS beds_updated_at
    FROM facilities f
    JOIN beds b ON b.facility_id = f.id
    ORDER BY f.id ASC
  `).all() as Array<{
    id: string;
    name: string;
    address: string;
    phone: string;
    lat: number;
    lng: number;
    capabilities_json: string;
    blood_json: string;
    accepting_patients: number;
    accessible: number;
    access_note: string;
    updated_at: string;
    total: number;
    occupied: number;
    staffed: number;
    beds_updated_at: string;
  }>;

  const supplyRows = db.prepare(`SELECT * FROM supplies ORDER BY facility_id, key`).all() as Array<{
    id: string;
    facility_id: string;
    key: SupplyKey;
    name: string;
    stock: number;
    threshold: number;
    updated_at: string;
  }>;

  const suppliesByFacility = new Map<string, SupplyInventoryItem[]>();
  for (const s of supplyRows) {
    const meta = SUPPLY_META[s.key];
    if (!meta) continue;
    const list = suppliesByFacility.get(s.facility_id) ?? [];
    list.push({
      id: s.id,
      facilityId: s.facility_id,
      key: s.key,
      name: s.name,
      category: meta.category,
      stock: s.stock,
      threshold: s.threshold,
      updatedAt: s.updated_at,
    });
    suppliesByFacility.set(s.facility_id, list);
  }

  return rows.map((r) => {
    const items = suppliesByFacility.get(r.id) ?? [];
    const supplyMap: Record<SupplyKey, number> = {
      oxygenCylinders: 0,
      ventilators: 0,
      ppeKits: 0,
      insulin: 0,
      antibiotics: 0,
      ivFluids: 0,
    };
    let latestIso = r.updated_at;
    if (Date.parse(r.beds_updated_at) > Date.parse(latestIso)) latestIso = r.beds_updated_at;
    for (const item of items) {
      supplyMap[item.key] = item.stock;
      if (Date.parse(item.updatedAt) > Date.parse(latestIso)) latestIso = item.updatedAt;
    }

    return {
      facilityId: r.id,
      name: r.name,
      distanceKm: haversineKm(refLat, refLng, r.lat, r.lng),
      address: r.address,
      phone: r.phone,
      lat: r.lat,
      lng: r.lng,
      capabilities: JSON.parse(r.capabilities_json) as string[],
      beds: {
        total: r.total,
        occupied: r.occupied,
        staffed: r.staffed,
      },
      blood: JSON.parse(r.blood_json) as BloodInventory,
      supplies: supplyMap,
      supplyItems: items,
      updatedAt: latestIso,
      updatedMinutesAgo: calcMinutesAgo(latestIso),
      acceptingPatients: r.accepting_patients === 1,
      accessible: r.accessible !== 0,
      accessNote: String(r.access_note ?? ''),
    };
  }).sort((a, b) => a.distanceKm - b.distanceKm);
}

export function getFacilityById(id: string, refLat = DEFAULT_REF_LAT, refLng = DEFAULT_REF_LNG): FacilityRecord | null {
  return listFacilities(refLat, refLng).find((f) => f.facilityId === id) ?? null;
}

export function getHandoffByCaseId(caseId: string): HandoffRecord | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT h.*, f.name AS hospital_name
    FROM handoffs h
    JOIN facilities f ON f.id = h.facility_id
    WHERE h.case_id = ?
  `).get(caseId) as {
    id: string;
    case_id: string;
    facility_id: string;
    hospital_name: string;
    token: string;
    ambulance_number: string;
    eta_minutes: number;
    ambulance_status: 'dispatched' | 'picked_up' | 'arrived';
    accepted_at: string;
    received_at: string | null;
    updated_at: string;
  } | undefined;
  if (!row) return null;
  return {
    id: row.id,
    caseId: row.case_id,
    facilityId: row.facility_id,
    hospitalName: row.hospital_name,
    token: row.token,
    ambulanceNumber: row.ambulance_number,
    etaMinutes: row.eta_minutes,
    ambulanceStatus: row.ambulance_status,
    acceptedAt: row.accepted_at,
    receivedAt: row.received_at,
    updatedAt: row.updated_at,
  };
}

export function getHandoffByToken(token: string): HandoffRecord | null {
  const db = getDb();
  const row = db.prepare(`SELECT case_id FROM handoffs WHERE UPPER(token) = UPPER(?)`).get(token) as { case_id: string } | undefined;
  return row ? getHandoffByCaseId(row.case_id) : null;
}

function mapCaseRow(row: Record<string, unknown>): CaseRecord {
  const caseId = String(row.id);
  const triage: TriageResult = {
    level: row.triage_level as TriageLevel,
    score: Number(row.triage_score),
    reasons: JSON.parse(String(row.triage_reasons_json)) as string[],
  };
  return {
    caseId,
    channel: row.channel as CaseRecord['channel'],
    patientName: String(row.patient_name),
    patientPhone: String(row.patient_phone ?? ''),
    age: row.age === null || row.age === undefined ? null : Number(row.age),
    bloodGroup: String(row.blood_group ?? ''),
    allergies: String(row.allergies ?? ''),
    medications: String(row.medications ?? ''),
    chronicConditions: JSON.parse(String(row.chronic_conditions_json ?? '[]')) as string[],
    symptomText: String(row.symptom_text),
    parsed: JSON.parse(String(row.parsed_json)) as ParsedSymptoms,
    locationText: String(row.location_text),
    lat: row.lat === null || row.lat === undefined ? null : Number(row.lat),
    lng: row.lng === null || row.lng === undefined ? null : Number(row.lng),
    triage,
    matches: JSON.parse(String(row.matches_json)) as FacilityMatch[],
    selectedFacilityId: row.selected_facility_id ? String(row.selected_facility_id) : null,
    status: row.status as CaseRecord['status'],
    isolated: Number(row.isolated ?? 0) === 1,
    rejectedFacilityIds: JSON.parse(String(row.rejected_facility_ids_json ?? '[]')) as string[],
    handoff: getHandoffByCaseId(caseId),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getCaseById(caseId: string): CaseRecord | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM cases WHERE UPPER(id) = UPPER(?)`).get(caseId) as Record<string, unknown> | undefined;
  return row ? mapCaseRow(row) : null;
}

export function listCases(filters?: { facilityId?: string; status?: string; phone?: string }): CaseRecord[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string | number> = [];
  if (filters?.facilityId) {
    clauses.push('(selected_facility_id = ? OR EXISTS (SELECT 1 FROM handoffs h WHERE h.case_id = cases.id AND h.facility_id = ?))');
    params.push(filters.facilityId, filters.facilityId);
  }
  if (filters?.status) {
    clauses.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.phone) {
    clauses.push('patient_phone = ?');
    params.push(filters.phone);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  // Crisis-first priority ordering: RED -> AMBER -> GREEN, highest triage score, then longest waiting first
  const rows = db.prepare(`
    SELECT * FROM cases ${where}
    ORDER BY
      CASE triage_level WHEN 'RED' THEN 0 WHEN 'AMBER' THEN 1 ELSE 2 END ASC,
      triage_score DESC,
      created_at ASC
  `).all(...params) as Array<Record<string, unknown>>;
  return rows.map(mapCaseRow);
}

export function generateNextCaseId(): string {
  const db = getDb();
  const rows = db.prepare(`SELECT id FROM cases`).all() as Array<{ id: string }>;
  let maxNum = 1044;
  for (const r of rows) {
    const m = /^CASE-(\d+)$/.exec(r.id);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `CASE-${maxNum + 1}`;
}

export function listSmsMessages(phone?: string): SmsMessageRecord[] {
  const db = getDb();
  const rows = phone
    ? (db.prepare(`SELECT * FROM sms_messages WHERE phone = ? ORDER BY created_at ASC`).all(phone) as Array<Record<string, unknown>>)
    : (db.prepare(`SELECT * FROM sms_messages ORDER BY created_at ASC`).all() as Array<Record<string, unknown>>);
  return rows.map((r) => ({
    id: String(r.id),
    phone: String(r.phone),
    direction: r.direction as 'in' | 'out',
    body: String(r.body),
    caseId: r.case_id ? String(r.case_id) : null,
    createdAt: String(r.created_at),
  }));
}

export function recordSms(phone: string, direction: 'in' | 'out', body: string, caseId: string | null = null): SmsMessageRecord {
  const db = getDb();
  const id = `sms-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO sms_messages (id, phone, direction, body, case_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, phone, direction, body, caseId, createdAt);
  return { id, phone, direction, body, caseId, createdAt };
}
