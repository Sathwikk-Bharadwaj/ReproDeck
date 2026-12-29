export type ProjectEnvironment =
  | "local"
  | "development"
  | "test"
  | "staging"
  | "production";

export interface ApiErrorDetail {
  index?: number;
  event_id?: string | null;
  field?: string;
  reason?: string;
  message?: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    request_id: string;
    details: ApiErrorDetail[];
  };
}

export interface UserOut {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  role: string;
  created_at: string;
}

export interface AuthMeResponse {
  user: UserOut;
  workspaces: WorkspaceSummary[];
}

export interface ProjectOut {
  id: string;
  workspace_id: string;
  name: string;
  environment: ProjectEnvironment;
  allowed_origins: string[];
  retention_days: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SdkKeyOut {
  id: string;
  project_id: string;
  label: string;
  key_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface SdkKeyCreatedResponse {
  key: SdkKeyOut;
  raw_key: string;
  notice: string;
}

export interface SequenceGapSummary {
  missing_count: number;
  missing_sample: number[];
}

export interface SessionOut {
  id: string;
  project_id: string;
  client_session_id: string;
  sdk_version: string | null;
  reported_environment: string | null;
  user_agent_summary: string | null;
  browser_family: string | null;
  os_family: string | null;
  viewport: string | null;
  route_summary: string | null;
  event_count: number;
  error_count: number;
  dropped_events_count: number;
  rejected_events_count: number;
  completeness_status: "complete" | "partial" | "unknown";
  capture_warnings: string[];
  started_at: string;
  last_event_at: string;
  ended_at: string | null;
  created_at: string;
}

export interface SessionDetailOut extends SessionOut {
  sequence_gaps: SequenceGapSummary;
}

export interface EventOut {
  id: string;
  project_id: string;
  session_id: string;
  batch_id: string | null;
  client_event_id: string;
  sequence_no: number;
  event_type: string;
  payload_version: number;
  occurred_at: string;
  server_received_at: string;
  timestamp_estimated: boolean;
  route: string | null;
  data_json: Record<string, unknown>;
}

export interface PaginatedSessionsResponse {
  items: SessionOut[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface PaginatedEventsResponse {
  items: EventOut[];
  next_cursor: string | null;
  has_more: boolean;
  sequence_gaps: SequenceGapSummary;
}

export interface ProjectHealthItem {
  id: string;
  name: string;
  environment: string;
  last_event_at: string | null;
  sessions_24h: number;
  errors_24h: number;
  connected: boolean;
}

export interface TopErrorItem {
  event_type: string;
  error_type: string;
  count: number;
}

export interface RecentCapsuleItem {
  id: string;
  title: string;
  severity: string;
  status: string;
  environment: string;
  completeness_status: string;
  created_at: string;
}

export interface OverviewResponse {
  sessions_last_24h: number;
  ingestion_rejected_last_24h: number;
  active_projects_count: number;
  connected_projects_count: number;
  open_capsules_count: number;
  recent_capsules: RecentCapsuleItem[];
  projects_health: ProjectHealthItem[];
  top_error_types: TopErrorItem[];
}

export type CapsuleSeverity = "low" | "medium" | "high" | "critical";
export type CapsuleStatus = "draft" | "open" | "investigating" | "resolved" | "wont_fix";
export type CapsuleNoteType = "observation" | "hypothesis" | "resolution";

export interface CapsuleNoteOut {
  id: string;
  capsule_id: string;
  author_id: string | null;
  author_name: string | null;
  note_type: CapsuleNoteType;
  body: string;
  created_at: string;
}

export interface CapsuleOut {
  id: string;
  project_id: string;
  project_name: string;
  environment: string;
  session_id: string | null;
  original_session_ref: string;
  session_deleted_at: string | null;
  events_purged_at: string | null;
  title: string;
  summary: string | null;
  severity: CapsuleSeverity;
  status: CapsuleStatus;
  tags: string[];
  ticket_ref: string | null;
  time_start: string;
  time_end: string;
  seq_start: number | null;
  seq_end: number | null;
  completeness_status: "complete" | "partial" | "unknown";
  completeness_reasons: string[];
  session_snapshot_json: Record<string, unknown>;
  created_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CapsuleDetailOut extends CapsuleOut {
  session_unavailable: boolean;
  notes: CapsuleNoteOut[];
  allowed_next_statuses: CapsuleStatus[];
}

export interface PaginatedCapsulesResponse {
  items: CapsuleOut[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface CapsuleEventsResponse {
  items: EventOut[];
  next_cursor: string | null;
  has_more: boolean;
  sequence_gaps: SequenceGapSummary;
  session_unavailable: boolean;
}

export interface ShareLinkOut {
  id: string;
  capsule_id: string;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface ShareLinkCreatedResponse {
  link: ShareLinkOut;
  token: string;
  share_path: string;
  notice: string;
}

export type ReplayAction = "navigate" | "click";
export type ReplayRunStatus =
  | "queued"
  | "running"
  | "completed"
  | "diverged"
  | "failed"
  | "blocked"
  | "timed_out";
export type ReplayStepStatus = "passed" | "failed" | "blocked" | "skipped";

export interface ReplayStepPlanItem {
  step_no?: number;
  action: ReplayAction;
  target: string;
  source_event_seq?: number | null;
  note?: string | null;
}

export interface ReplayPlanOut {
  id: string | null;
  capsule_id: string;
  project_id: string;
  base_url: string;
  allowed_hosts: string[];
  steps: ReplayStepPlanItem[];
  expected_error_signature: string | null;
  is_saved: boolean;
  worker_notice: string;
  updated_at: string | null;
}

export interface ReplayStepOut {
  id: string;
  step_no: number;
  action: ReplayAction;
  target: string;
  status: ReplayStepStatus;
  duration_ms: number | null;
  error_message: string | null;
}

export interface ReplayRunOut {
  id: string;
  capsule_id: string;
  plan_id: string | null;
  project_id: string;
  triggered_by: string | null;
  status: ReplayRunStatus;
  target_base_url: string;
  allowed_hosts: string[];
  timeout_ms: number;
  reproduced_expected_error: boolean;
  observed_errors_json: Array<{ kind?: string; message?: string }>;
  divergence_summary: string | null;
  has_screenshot: boolean;
  worker_notice: string;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface ReplayRunDetailOut extends ReplayRunOut {
  steps: ReplayStepOut[];
}
