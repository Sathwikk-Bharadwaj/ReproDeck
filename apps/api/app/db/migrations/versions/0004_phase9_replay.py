"""Phase 9 controlled Playwright replay tables: replay_plans, replay_runs, replay_steps.

Revision ID: 0004_phase9_replay
Revises: 0003_phase6_capsules
Create Date: 2026-12-29 10:15:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_phase9_replay"
down_revision: str | None = "0003_phase6_capsules"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_HONEST_NOTICE = (
    "Controlled Playwright reproduction attempt — not deterministic recreation "
    "of the original browser runtime."
)


def upgrade() -> None:
    op.create_table(
        "replay_plans",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("capsule_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("base_url", sa.Text(), nullable=False),
        sa.Column(
            "allowed_hosts",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "steps_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("expected_error_signature", sa.Text(), nullable=True),
        sa.Column("updated_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["capsule_id"],
            ["capsules.id"],
            name="fk_replay_plans_capsule_id_capsules",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_replay_plans_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"],
            ["users.id"],
            name="fk_replay_plans_updated_by_users",
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint("capsule_id", name="uq_replay_plans_capsule_id"),
    )
    op.create_index("ix_replay_plans_project_id", "replay_plans", ["project_id"])

    op.create_table(
        "replay_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("capsule_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("triggered_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default="queued"),
        sa.Column("target_base_url", sa.Text(), nullable=False),
        sa.Column(
            "allowed_hosts",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("timeout_ms", sa.Integer(), nullable=False, server_default="20000"),
        sa.Column(
            "reproduced_expected_error",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
        sa.Column(
            "observed_errors_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("divergence_summary", sa.Text(), nullable=True),
        sa.Column("has_screenshot", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column(
            "worker_notice",
            sa.Text(),
            nullable=False,
            server_default=_HONEST_NOTICE,
        ),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["capsule_id"],
            ["capsules.id"],
            name="fk_replay_runs_capsule_id_capsules",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["plan_id"],
            ["replay_plans.id"],
            name="fk_replay_runs_plan_id_replay_plans",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_replay_runs_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["triggered_by"],
            ["users.id"],
            name="fk_replay_runs_triggered_by_users",
            ondelete="SET NULL",
        ),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'diverged', "
            "'failed', 'blocked', 'timed_out')",
            name="ck_replay_runs_status_valid",
        ),
        sa.CheckConstraint(
            "timeout_ms BETWEEN 1000 AND 30000", name="ck_replay_runs_timeout_range"
        ),
    )
    op.create_index(
        "ix_replay_runs_capsule_created",
        "replay_runs",
        ["capsule_id", sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index("ix_replay_runs_project_id", "replay_runs", ["project_id"])

    op.create_table(
        "replay_steps",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("step_no", sa.Integer(), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("target", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["run_id"],
            ["replay_runs.id"],
            name="fk_replay_steps_run_id_replay_runs",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint("step_no >= 1", name="ck_replay_steps_step_no_positive"),
        sa.CheckConstraint("action IN ('navigate', 'click')", name="ck_replay_steps_action_valid"),
        sa.CheckConstraint(
            "status IN ('passed', 'failed', 'blocked', 'skipped')",
            name="ck_replay_steps_status_valid",
        ),
        sa.UniqueConstraint("run_id", "step_no", name="uq_replay_steps_run_step_no"),
    )
    op.create_index("ix_replay_steps_run_step_no", "replay_steps", ["run_id", "step_no"])


def downgrade() -> None:
    op.drop_index("ix_replay_steps_run_step_no", table_name="replay_steps")
    op.drop_table("replay_steps")
    op.drop_index("ix_replay_runs_project_id", table_name="replay_runs")
    op.drop_index("ix_replay_runs_capsule_created", table_name="replay_runs")
    op.drop_table("replay_runs")
    op.drop_index("ix_replay_plans_project_id", table_name="replay_plans")
    op.drop_table("replay_plans")
