# Data Model & Database Design (PostgreSQL)

All timestamps are stored as `TIMESTAMPTZ` in **UTC** and converted to local time only in the dashboard UI. Internal primary keys are `UUID`s (`uuid4`); client-generated identifiers are scoped by `project_id` to prevent cross-tenant collisions (see [ADR-0003](../decisions/0003-id-strategy-and-scoping.md)).

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_sessions : authenticates
    users ||--o{ workspace_members : belongs_to
    workspaces ||--o{ workspace_members : has
    workspaces ||--o{ projects : owns
    projects ||--o{ sdk_keys : issues
    projects ||--o{ sessions : groups
    projects ||--o{ ingestion_batches : receives
    projects ||--o{ events : isolates
    sessions ||--o{ events : contains
    sessions ||--o{ ingestion_batches : belongs_to
    sessions |o--o{ capsules : referenced_by
    capsules ||--o{ capsule_notes : annotates
    capsules ||--o{ capsule_share_links : shares
    capsules ||--o{ replay_plans : defines
    replay_plans ||--o{ replay_runs : executes
    replay_runs ||--o{ replay_steps : records
    workspaces ||--o{ audit_logs : logs

    users {
        uuid id PK
        citext email UK
        text password_hash
        text display_name
        timestamptz created_at
    }
    user_sessions {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }
    workspaces {
        uuid id PK
        text name
        uuid owner_user_id FK
        timestamptz created_at
    }
    workspace_members {
        uuid workspace_id PK,FK
        uuid user_id PK,FK
        text role
        timestamptz created_at
    }
    projects {
        uuid id PK
        uuid workspace_id FK
        text name
        text environment
        jsonb allowed_origins
        int retention_days
        timestamptz archived_at
        timestamptz created_at
        timestamptz updated_at
    }
    sdk_keys {
        uuid id PK
        uuid project_id FK
        text label
        text key_prefix
        text key_hash UK
        timestamptz last_used_at
        timestamptz revoked_at
        timestamptz created_at
    }
    sessions {
        uuid id PK
        uuid project_id FK
        text client_session_id
        text sdk_version
        text reported_environment
        text user_agent_summary
        text browser_family
        text os_family
        text viewport
        text route_summary
        int event_count
        int error_count
        int dropped_events_count
        int rejected_events_count
        text completeness_status
        jsonb capture_warnings
        timestamptz started_at
        timestamptz last_event_at
        timestamptz ended_at
        timestamptz created_at
    }
    ingestion_batches {
        uuid id PK
        uuid project_id FK
        uuid session_id FK
        text client_batch_id
        text sdk_version
        int accepted_count
        int duplicate_count
        int rejected_count
        timestamptz received_at
    }
    events {
        uuid id PK
        uuid project_id FK
        uuid session_id FK
        uuid batch_id FK
        text client_event_id
        int sequence_no
        text event_type
        int payload_version
        timestamptz occurred_at
        timestamptz server_received_at
        boolean timestamp_estimated
        jsonb data_json
        text route
    }
    capsules {
        uuid id PK
        uuid project_id FK
        uuid session_id FK
        text original_session_ref
        timestamptz session_deleted_at
        timestamptz events_purged_at
        text title
        text summary
        text severity
        text status
        jsonb tags
        text ticket_ref
        timestamptz time_start
        timestamptz time_end
        int seq_start
        int seq_end
        text completeness_status
        jsonb completeness_reasons
        jsonb session_snapshot_json
        uuid created_by FK
        timestamptz resolved_at
        timestamptz created_at
        timestamptz updated_at
    }
    capsule_notes {
        uuid id PK
        uuid capsule_id FK
        uuid author_id FK
        text note_type
        text body
        timestamptz created_at
    }
    capsule_share_links {
        uuid id PK
        uuid capsule_id FK
        text token_hash UK
        uuid created_by FK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }
    audit_logs {
        uuid id PK
        uuid workspace_id FK
        uuid project_id FK
        uuid actor_user_id FK
        text action
        text resource_type
        text resource_id
        jsonb metadata_json
        timestamptz created_at
    }
    replay_plans {
        uuid id PK
        uuid capsule_id FK
        text target_base_url
        jsonb steps_json
        int version
        uuid updated_by FK
        timestamptz created_at
        timestamptz updated_at
    }
    replay_runs {
        uuid id PK
        uuid capsule_id FK
        uuid replay_plan_id FK
        text status
        jsonb summary_json
        timestamptz started_at
        timestamptz finished_at
        timestamptz created_at
    }
    replay_steps {
        uuid id PK
        uuid replay_run_id FK
        int step_index
        text action
        text target
        text status
        int duration_ms
        text result_message
        jsonb evidence_json
    }
```

## 2. Phase Ownership of Migrations

- **Phase 2:** `users`, `user_sessions`, `workspaces`, `workspace_members`, `projects`, `sdk_keys`, `audit_logs`
- **Phase 3:** `sessions`, `ingestion_batches`, `events`
- **Phase 6 (MVP):** `capsules`, `capsule_notes`
- **Phase 6b (V1):** `capsule_share_links` (and saved filters table if needed)
- **Phase 9 (Advanced):** `replay_plans`, `replay_runs`, `replay_steps`

## 3. Critical Constraints & Foreign Key Delete Policies

| Constraint | Rule | Rationale |
|---|---|---|
| `UNIQUE (project_id, client_session_id)` on `sessions` | Project-scoped | Prevents cross-project session collisions/poisoning |
| `UNIQUE (project_id, client_event_id)` on `events` | Project-scoped | Guarantees idempotent retry handling isolated per project |
| `UNIQUE (session_id, sequence_no)` on `events` | Session-scoped | Enforces monotonic sequence integrity per session tab (with `sequence_no >= 1`) |
| `CHECK` on `projects.environment` | `local`, `development`, `test`, `staging`, `production` | Keeps labels consistent |
| `CHECK` on `capsules.severity` | `low`, `medium`, `high`, `critical` | Matches PRD |
| `CHECK` on `capsules.status` | `draft`, `open`, `investigating`, `resolved`, `wont_fix` | Matches [PRD](../product/prd.md) |
| `CHECK` on `capsules.time_end >= time_start` | Non-negative window | Prevents invalid time ranges at DB level |
| `capsules.session_id` FK | **`ON DELETE SET NULL`** (nullable) | Deleting or expiring a session **never** silently deletes audit capsules; `original_session_ref`, `session_deleted_at`, and `session_snapshot_json` remain intact |
| `capsules.created_by`, `capsule_notes.author_id` FK | **`ON DELETE SET NULL`** (nullable) | Preserves audit trail if a user account is removed |
| `events.session_id` FK | `ON DELETE CASCADE` | Deleting raw session deletes its raw events deliberately (capsules survive above) |
| `capsule_notes.capsule_id` FK | `ON DELETE CASCADE` | Notes belong strictly to their parent capsule |

## 4. Planned Indexes

- `users(email)` — unique lookup at login (normalized lowercase `TEXT` + unique index, avoiding requiring superuser `citext` extension if unavailable on managed Postgres).
- `user_sessions(token_hash)` — unique O(1) cookie session lookup.
- `sdk_keys(key_hash)` — unique O(1) write-key authentication lookup.
- `projects(workspace_id, created_at DESC)` — project listing.
- `sessions(project_id, last_event_at DESC, id DESC)` — paginated session explorer.
- `events(session_id, sequence_no ASC)` — primary deterministic timeline query.
- `events(project_id, occurred_at DESC)` — cross-session time queries and overview top-error aggregation.
- `events(session_id, event_type, sequence_no ASC)` — filtered timeline queries.
- `ingestion_batches(project_id, received_at DESC)` — ingestion error rate & SDK version breakdown.
- `capsules(project_id, created_at DESC, id DESC)` — capsule list & V1 filtering.
- `capsules(session_id)` — find capsules affected when deleting/purging a session.
- `audit_logs(workspace_id, created_at DESC)` — audit inspection.

> **Implementation note:** Rather than requiring the Postgres `citext` extension, store normalized lowercase `email` (`TEXT`) with a `CHECK (email = lower(email))` and unique index for maximal portability across local and managed PostgreSQL instances.
