/**
 * TypeScript DTO definitions strictly aligned with Shared Interface Contract v1
 * (interoperable with Task 1 #1808, Task 3 #1806, Task 5 #1804, and local mock-server).
 */

export type JobType = 'fulltime' | 'parttime' | 'undecided';
export type HealthCertStatus = 'none' | 'holding' | 'processing' | 'unknown';
export type CandidateStatus =
  | 'new'
  | 'collecting'
  | 'complete'
  | 'booked'
  | 'interviewed'
  | 'hired'
  | 'rejected'
  | 'handoff';
export type BookingStatus = 'booked' | 'cancelled' | 'done' | 'no_show';
export type AgentAction = 'show_stations' | 'booking_confirmed' | 'handoff' | 'end_minor';
export type ConsentChannel = 'wechat_h5' | 'miniprogram' | 'web' | 'qr_scan';
export type DSARType = 'view' | 'rectify' | 'delete' | 'export_copy';

export interface ContractError {
  code: string;
  message: string;
}

export interface CandidateContractDTO {
  id: string;
  name_token?: string | null;
  phone_token?: string | null;
  name_masked?: string | null;
  phone_masked?: string | null;
  birth_ym?: string | null;
  area_text?: string | null;
  job_type: JobType;
  has_ebike?: boolean | null;
  start_text?: string | null;
  experience_text?: string | null;
  health_cert: HealthCertStatus;
  source_channel: string;
  city_id: string;
  station_id?: string | null;
  status: CandidateStatus;
  consent_version?: string | null;
  consent_at?: string | null;
  retention_until?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SlotDTO {
  station_id: string;
  slot_start: string;
  slot_label?: string;
  remaining_seats: number;
}

export interface StationDTO {
  id: string;
  name: string;
  city_id: string;
  district: string;
  address: string;
  lat: number;
  lng: number;
  open_quota: number;
  distance_km?: number | null;
  manager_name_masked?: string;
  manager_virtual_phone?: string;
  arrival_checklist?: string[];
  slots?: SlotDTO[];
}

export interface BookingDTO {
  id: string;
  candidate_id: string;
  station_id: string;
  slot_start: string;
  slot_label?: string;
  status: BookingStatus;
  station_name?: string;
  station_address?: string;
  lat?: number;
  lng?: number;
  manager_name_masked?: string;
  manager_virtual_phone?: string;
  manager_virtual_phone_display?: string;
  arrival_checklist?: string[];
  created_at: string;
  updated_at?: string;
}

export interface HandoffDTO {
  id: string;
  session_id: string;
  candidate_id: string;
  city_id: string;
  reason: string;
  summary: string;
  status: string;
  hotline?: string;
  estimated_wait_minutes?: number;
  created_at: string;
}

export interface AgentProgress {
  done: number;
  total: number;
  fields: string[];
}

export interface PolicyCitation {
  doc_name: string;
  version: string;
  section: string;
  city_id: string;
  score: number;
  disclaimer?: string;
}

export interface AgentSessionCreateRequest {
  city_id: string;
  source_channel: string;
  consent_version: string;
  consent_at: string;
  channel: ConsentChannel;
}

export interface AgentSessionCreateResponse {
  session_id: string;
  candidate_id: string;
  session_token: string;
  city_id: string;
  source_channel?: string;
  consent_version?: string;
  consent_at?: string;
  welcome_reply: string;
  quick_replies: string[];
  progress: AgentProgress;
  candidate?: CandidateContractDTO;
}

export interface AgentMessageResponse {
  reply: string;
  quick_replies: string[];
  progress: AgentProgress;
  actions: AgentAction[];
  candidate: CandidateContractDTO;
  state: string;
  citations: PolicyCitation[];
  stations: StationDTO[];
  booking?: BookingDTO | null;
  degraded_mode?: boolean;
  guardrail_flags?: string[];
  redacted_input_sent_to_llm?: string;
}

export interface ChatMessage {
  id: string;
  role: 'assistant' | 'user' | 'system';
  text: string;
  quick_replies?: string[];
  actions?: AgentAction[];
  citations?: PolicyCitation[];
  stations?: StationDTO[];
  created_at: string;
  pending?: boolean;
}

export interface AgentSessionDetailResponse {
  session_id: string;
  candidate_id?: string;
  city_id: string;
  source_channel?: string;
  state: string;
  progress: AgentProgress;
  candidate: CandidateContractDTO;
  active_booking?: BookingDTO | null;
  messages: Array<{
    id?: string;
    role: 'assistant' | 'user' | 'system';
    text?: string;
    redacted_text?: string;
    quick_replies?: string[];
    actions?: AgentAction[];
    citations?: PolicyCitation[];
    stations?: StationDTO[];
    created_at: string;
  }>;
}

export interface ConsentRecordItem {
  id: string;
  candidate_id: string;
  consent_version: string;
  channel: string;
  purpose: string;
  status: 'active' | 'withdrawn';
  consented_at: string;
  withdrawn_at?: string | null;
}

export interface ConsentWithdrawResponse {
  receipt_id?: string;
  candidate_id: string;
  status: string;
  shredded_tokens_count?: number;
  deleted_messages_count?: number;
  cancelled_bookings_count?: number;
  executed_at?: string;
  message?: string;
}

export interface DSARItem {
  id: string;
  candidate_id: string;
  request_type: DSARType;
  channel: string;
  status: string;
  due_at: string;
  sla_status: string;
  completed_at?: string | null;
  result?: Record<string, unknown> | null;
  created_at: string;
}

export const SLOT_LABELS: Record<string, string> = {
  name: '称呼',
  birth_ym: '出生年月',
  area_text: '意向区域',
  job_type: '岗位意向',
  has_ebike: '电动车情况',
  start_text: '到岗时间',
  experience_text: '配送经验',
};

export const SLOT_ORDER = [
  'name',
  'birth_ym',
  'area_text',
  'job_type',
  'has_ebike',
  'start_text',
  'experience_text',
] as const;

export const CONSENT_VERSION = 'v1.0';
export const SUPPORT_HOTLINE = '400-800-9527';
