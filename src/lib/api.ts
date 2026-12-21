import type { AmbulanceStatus } from './cases';
import type { Facility } from './mockFacilities';
import type { HealthProfile, User, UserRole } from './store';
import type { CaseStatus, FacilityMatch, Triage, TriageLevel } from './types';

export type SupplyKey =
  | 'oxygenCylinders'
  | 'ventilators'
  | 'ppeKits'
  | 'insulin'
  | 'antibiotics'
  | 'ivFluids';
export type CallbackStatus = 'PENDING' | 'ASSIGNED' | 'COMPLETED';

export interface ApiCallback {
  id: string;
  name: string;
  phone: string;
  issue: string;
  status: CallbackStatus;
  createdAt: string;
}

export interface ApiSupplyItem {
  id: string;
  facilityId: string;
  key: SupplyKey;
  name: string;
  category?: 'equipment' | 'medicine';
  stock: number;
  threshold: number;
  updatedAt: string;
}

export interface ApiFacility extends Facility {
  supplyItems?: ApiSupplyItem[];
  updatedAt?: string;
}

export interface ApiHandoff {
  id: string;
  caseId: string;
  facilityId: string;
  hospitalName: string;
  token: string;
  ambulanceNumber: string;
  etaMinutes: number;
  ambulanceStatus: AmbulanceStatus;
  acceptedAt: string;
  receivedAt: string | null;
  updatedAt: string;
}

export interface ApiCase {
  caseId: string;
  channel: 'app' | 'sms' | 'voice';
  patientName: string;
  patientPhone: string;
  age: number | null;
  bloodGroup: string;
  allergies: string;
  medications: string;
  chronicConditions: string[];
  symptomText: string;
  locationText: string;
  triage: Triage;
  matches: FacilityMatch[];
  selectedFacilityId: string | null;
  status: CaseStatus | 'REJECTED';
  isolated?: boolean;
  rejectedFacilityIds: string[];
  handoff: ApiHandoff | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiSupplyTransfer {
  id: string;
  requestId?: string;
  urgency: TriageLevel;
  supplyKey: SupplyKey;
  supplyLabel: string;
  fromFacilityId: string;
  fromName: string;
  surplusAmount: number;
  toFacilityId: string;
  toName: string;
  transferAmount: number;
  category?: 'equipment' | 'medicine';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  approved: boolean;
  source: 'request' | 'auto';
  createdAt: string;
  resolvedAt: string | null;
}

export interface ApiSmsMessage {
  id: string;
  phone: string;
  direction: 'in' | 'out';
  body: string;
  caseId: string | null;
  createdAt: string;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }
  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string'
        ? data.error
        : res.status === 500 && !text
          ? 'CareMesh API server is not running on port 3001. Run `npm run dev` to start both frontend and backend.'
          : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  // Facilities
  async getFacilities(params?: {
    q?: string;
    staffed?: boolean;
    oxygen?: boolean;
    cardiac?: boolean;
    trauma?: boolean;
  }): Promise<ApiFacility[]> {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.staffed) sp.set('staffed', '1');
    if (params?.oxygen) sp.set('oxygen', '1');
    if (params?.cardiac) sp.set('cardiac', '1');
    if (params?.trauma) sp.set('trauma', '1');
    const qs = sp.toString();
    const res = await apiJson<{ facilities: ApiFacility[] }>(`/api/facilities${qs ? `?${qs}` : ''}`);
    return res.facilities;
  },

  async getFacilityDetail(facilityId: string): Promise<{ facility: ApiFacility; cases: ApiCase[] }> {
    return apiJson(`/api/facilities/${encodeURIComponent(facilityId)}`);
  },

  async updateBedDelta(
    facilityId: string,
    key: 'total' | 'occupied' | 'staffed',
    amount: number,
  ): Promise<ApiFacility> {
    const res = await apiJson<{ facility: ApiFacility }>(`/api/facilities/${encodeURIComponent(facilityId)}/beds`, {
      method: 'PATCH',
      body: JSON.stringify({ delta: { key, amount } }),
    });
    return res.facility;
  },

  async updateSupplyDelta(facilityId: string, key: SupplyKey, delta: number): Promise<ApiFacility> {
    const res = await apiJson<{ facility: ApiFacility }>(
      `/api/facilities/${encodeURIComponent(facilityId)}/supplies`,
      {
        method: 'PATCH',
        body: JSON.stringify({ key, delta }),
      },
    );
    return res.facility;
  },

  async updateFacilityAccess(
    facilityId: string,
    accessible: boolean,
    accessNote?: string,
  ): Promise<ApiFacility> {
    const res = await apiJson<{ facility: ApiFacility }>(
      `/api/facilities/${encodeURIComponent(facilityId)}/access`,
      {
        method: 'PATCH',
        body: JSON.stringify({ accessible, accessNote }),
      },
    );
    return res.facility;
  },

  // SOS & Cases
  async createSos(payload: {
    text: string;
    profile: HealthProfile | null;
    location: string;
    channel?: 'app' | 'sms' | 'voice';
    patientName?: string;
    patientPhone?: string;
  }): Promise<{ caseId: string; triage: Triage; matches: FacilityMatch[]; isolated?: boolean; case: ApiCase }> {
    return apiJson('/api/sos', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getCase(caseId: string): Promise<ApiCase> {
    const res = await apiJson<{ case: ApiCase }>(`/api/cases/${encodeURIComponent(caseId)}`);
    return res.case;
  },

  async getCases(params?: { facilityId?: string; status?: string; phone?: string }): Promise<ApiCase[]> {
    const sp = new URLSearchParams();
    if (params?.facilityId) sp.set('facilityId', params.facilityId);
    if (params?.status) sp.set('status', params.status);
    if (params?.phone) sp.set('phone', params.phone);
    const qs = sp.toString();
    const res = await apiJson<{ cases: ApiCase[] }>(`/api/cases${qs ? `?${qs}` : ''}`);
    return res.cases;
  },

  async selectFacility(caseId: string, facilityId: string): Promise<ApiCase> {
    const res = await apiJson<{ case: ApiCase }>(`/api/cases/${encodeURIComponent(caseId)}/select`, {
      method: 'POST',
      body: JSON.stringify({ facilityId }),
    });
    return res.case;
  },

  // Handoff
  async acceptCase(
    caseId: string,
    facilityId: string,
  ): Promise<{ case: ApiCase; handoff: ApiHandoff; facility: ApiFacility }> {
    return apiJson('/api/handoff/accept', {
      method: 'POST',
      body: JSON.stringify({ caseId, facilityId }),
    });
  },

  async rejectCase(
    caseId: string,
    facilityId: string,
  ): Promise<{ case: ApiCase; reroutedTo: string | null }> {
    return apiJson('/api/handoff/reject', {
      method: 'POST',
      body: JSON.stringify({ caseId, facilityId }),
    });
  },

  async updateAmbulanceStatus(
    caseId: string,
    ambulanceStatus: AmbulanceStatus,
  ): Promise<{ case: ApiCase; handoff: ApiHandoff }> {
    return apiJson(`/api/handoff/${encodeURIComponent(caseId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ ambulanceStatus }),
    });
  },

  // Supply
  async getSupplies(): Promise<{ requests: ApiSupplyTransfer[]; transfers: ApiSupplyTransfer[] }> {
    return apiJson('/api/supply');
  },

  async createSupplyRequest(payload: {
    facilityId: string;
    supplyKey: SupplyKey;
    quantity: number;
    urgency: string;
    notes?: string;
  }): Promise<ApiSupplyTransfer> {
    const res = await apiJson<{ request: ApiSupplyTransfer }>('/api/supply', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.request;
  },

  async approveSupplyTransfer(payload: {
    requestId?: string;
    fromFacilityId: string;
    toFacilityId: string;
    supplyKey: SupplyKey;
    amount: number;
    urgency?: string;
  }): Promise<{
    ok: true;
    transferId: string;
    movedAmount: number;
    facilities: ApiFacility[];
    transfers: ApiSupplyTransfer[];
  }> {
    return apiJson('/api/supply/approve', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Coordinator
  async getCoordinator(): Promise<{
    stats: {
      totalFacilities: number;
      totalStaffedBeds: number;
      notAccepting: number;
      pendingTransfers: number;
      activeCases: number;
      redCases: number;
    };
    facilities: ApiFacility[];
    cases: ApiCase[];
    requests: ApiSupplyTransfer[];
    transfers: ApiSupplyTransfer[];
  }> {
    return apiJson('/api/coordinator');
  },

  // SMS Simulator
  async getSmsMessages(phone?: string): Promise<ApiSmsMessage[]> {
    const qs = phone ? `?phone=${encodeURIComponent(phone)}` : '';
    const res = await apiJson<{ messages: ApiSmsMessage[] }>(`/api/sms${qs}`);
    return res.messages;
  },

  async sendSms(payload: { phone: string; body: string; location?: string }): Promise<{
    inbound: ApiSmsMessage;
    outbound: ApiSmsMessage;
    sos?: { caseId: string; triage: Triage; matches: FacilityMatch[]; case: ApiCase };
    case?: ApiCase | null;
  }> {
    return apiJson('/api/sms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Guide & Callbacks
  async askGuide(message: string): Promise<{ escalate: boolean; message: string; source: string }> {
    return apiJson('/api/guide', {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
  },

  async createCallback(payload: { name: string; phone: string; issue: string }): Promise<void> {
    await apiJson('/api/callbacks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getCallbacks(): Promise<ApiCallback[]> {
    const res = await apiJson<{ callbacks: ApiCallback[] }>('/api/callbacks');
    return res.callbacks;
  },

  async updateCallbackStatus(id: string, status: CallbackStatus): Promise<ApiCallback> {
    const res = await apiJson<{ callback: ApiCallback }>(`/api/callbacks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    return res.callback;
  },

  // Auth & Profile
  async verifyAuth(payload: {
    name: string;
    phone: string;
    otp: string;
    role: UserRole;
    facilityId?: string;
    hospitalName?: string;
    region?: string;
  }): Promise<{ user: User; profile: HealthProfile | null }> {
    return apiJson('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async saveProfile(phone: string, profile: HealthProfile): Promise<HealthProfile> {
    const res = await apiJson<{ profile: HealthProfile }>(`/api/profiles/${encodeURIComponent(phone)}`, {
      method: 'PUT',
      body: JSON.stringify(profile),
    });
    return res.profile;
  },
};
