#!/usr/bin/env python3
"""
PollDesk — Python 3 Polling Management System Backend.
Pure Python standard library (http.server + sqlite3) with REST JSON API,
transactional vote integrity, real-time analytics aggregation, audit logging,
and CSV export with formula-injection neutralization.

Can be run behind the Express/Vite gateway (default port 5055) or standalone
serving built static assets from ../dist (pass --serve-static).
"""

import argparse
import csv
import hashlib
import io
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "polling.db"
DIST_DIR = BASE_DIR / "dist"

VALID_POLL_TYPES = {"single", "multiple", "rating"}
VALID_STATUSES = {"active", "scheduled", "closed", "draft"}
VALID_CATEGORIES = {
    "Product",
    "Engineering",
    "Operations",
    "Community",
    "Policy",
    "Events",
}

MAX_TITLE_LEN = 160
MAX_DESC_LEN = 1200
MAX_OPTION_LEN = 120
MAX_NAME_LEN = 80
MAX_EMAIL_LEN = 120
MAX_OPTIONS = 12

DB_LOCK = threading.Lock()


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_now() -> str:
    return utc_now().strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    cleaned = value.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def hash_voter_key(raw_key: str) -> str:
    normalized = (raw_key or "").strip().lower()
    if not normalized:
        normalized = f"anon-{secrets.token_hex(12)}"
    return hashlib.sha256(f"polldesk-v1::{normalized}".encode("utf-8")).hexdigest()[:32]


def csv_safe(val: Any) -> str:
    text = "" if val is None else str(val)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def get_db_path() -> Path:
    env_path = os.environ.get("POLL_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def get_conn() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    with DB_LOCK:
        conn = get_conn()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS polls (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    category TEXT NOT NULL DEFAULT 'Operations',
                    poll_type TEXT NOT NULL CHECK(poll_type IN ('single', 'multiple', 'rating')),
                    status TEXT NOT NULL CHECK(status IN ('active', 'scheduled', 'closed', 'draft')),
                    allow_anonymous INTEGER NOT NULL DEFAULT 1,
                    require_identifier INTEGER NOT NULL DEFAULT 0,
                    show_results_before_vote INTEGER NOT NULL DEFAULT 1,
                    allow_vote_change INTEGER NOT NULL DEFAULT 1,
                    max_selections INTEGER NOT NULL DEFAULT 1,
                    starts_at TEXT,
                    closes_at TEXT,
                    created_by TEXT NOT NULL DEFAULT 'Workspace Admin',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS options (
                    id TEXT PRIMARY KEY,
                    poll_id TEXT NOT NULL,
                    label TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS votes (
                    id TEXT PRIMARY KEY,
                    poll_id TEXT NOT NULL,
                    voter_key_hash TEXT NOT NULL,
                    voter_name TEXT NOT NULL DEFAULT '',
                    voter_email TEXT NOT NULL DEFAULT '',
                    rating_value INTEGER,
                    submitted_at TEXT NOT NULL,
                    UNIQUE(poll_id, voter_key_hash),
                    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS vote_selections (
                    id TEXT PRIMARY KEY,
                    vote_id TEXT NOT NULL,
                    poll_id TEXT NOT NULL,
                    option_id TEXT NOT NULL,
                    FOREIGN KEY (vote_id) REFERENCES votes(id) ON DELETE CASCADE,
                    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
                    FOREIGN KEY (option_id) REFERENCES options(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS audit_logs (
                    id TEXT PRIMARY KEY,
                    poll_id TEXT,
                    action TEXT NOT NULL,
                    actor TEXT NOT NULL DEFAULT 'System',
                    details TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE SET NULL
                );

                CREATE INDEX IF NOT EXISTS idx_options_poll ON options(poll_id, sort_order);
                CREATE INDEX IF NOT EXISTS idx_votes_poll ON votes(poll_id, submitted_at);
                CREATE INDEX IF NOT EXISTS idx_selections_poll ON vote_selections(poll_id, option_id);
                CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
                """
            )
            conn.commit()
            count = conn.execute("SELECT COUNT(*) FROM polls").fetchone()[0]
            if count == 0:
                seed_database(conn)
        finally:
            conn.close()


def _seed_votes_for_poll(
    conn: sqlite3.Connection,
    poll_id: str,
    poll_type: str,
    option_distribution: List[Tuple[str, int]],
    rating_distribution: Optional[List[Tuple[int, int]]] = None,
    days_span: int = 7,
) -> None:
    sample_voters = [
        ("Aarav Mehta", "aarav.m@company.org"),
        ("Claire Bennett", "claire.b@company.org"),
        ("Daniel Okafor", "daniel.o@company.org"),
        ("Elena Novak", "elena.n@company.org"),
        ("Hannah Sato", "hannah.s@company.org"),
        ("David Alvarez", "david.a@company.org"),
        ("Priya Nair", "priya.n@company.org"),
        ("Lucas Meyer", "lucas.m@company.org"),
        ("Maya Chen", "maya.c@company.org"),
        ("Noah Brooks", "noah.b@company.org"),
        ("Sofia Patel", "sofia.p@company.org"),
        ("Liam Wright", "liam.w@company.org"),
    ]
    now = utc_now()
    counter = 0

    if poll_type == "rating" and rating_distribution:
        for rating_val, count in rating_distribution:
            for _ in range(count):
                counter += 1
                name, email = sample_voters[counter % len(sample_voters)]
                # Spread timestamps realistically across last N days
                hours_ago = (counter * 7 + (counter % 5) * 3) % (days_span * 24)
                submitted_at = (now - timedelta(hours=max(1, hours_ago))).strftime(
                    "%Y-%m-%dT%H:%M:%SZ"
                )
                vote_id = f"vote_{poll_id}_{counter}"
                voter_hash = hash_voter_key(f"seed-{poll_id}-{counter}")
                conn.execute(
                    """
                    INSERT INTO votes (id, poll_id, voter_key_hash, voter_name, voter_email, rating_value, submitted_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (vote_id, poll_id, voter_hash, name, email, rating_val, submitted_at),
                )
        return

    for opt_id, count in option_distribution:
        for _ in range(count):
            counter += 1
            name, email = sample_voters[counter % len(sample_voters)]
            hours_ago = (counter * 9 + (counter % 4) * 5) % (days_span * 24)
            submitted_at = (now - timedelta(hours=max(1, hours_ago))).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            )
            vote_id = f"vote_{poll_id}_{counter}"
            voter_hash = hash_voter_key(f"seed-{poll_id}-{counter}")
            conn.execute(
                """
                INSERT INTO votes (id, poll_id, voter_key_hash, voter_name, voter_email, rating_value, submitted_at)
                VALUES (?, ?, ?, ?, ?, NULL, ?)
                """,
                (vote_id, poll_id, voter_hash, name, email, submitted_at),
            )
            conn.execute(
                """
                INSERT INTO vote_selections (id, vote_id, poll_id, option_id)
                VALUES (?, ?, ?, ?)
                """,
                (f"sel_{vote_id}_{opt_id}", vote_id, poll_id, opt_id),
            )


def seed_database(conn: sqlite3.Connection) -> None:
    now = utc_now()

    def dt_str(days_offset: int, hour: int = 17) -> str:
        target = (now + timedelta(days=days_offset)).replace(
            hour=hour, minute=0, second=0, microsecond=0
        )
        return target.strftime("%Y-%m-%dT%H:%M:%SZ")

    polls_data = [
        {
            "id": "poll-q1-roadmap",
            "title": "Q1 Product Roadmap Priority",
            "description": "Select the single highest-impact capability the product team should ship first next quarter. Results inform sprint allocation across engineering and design.",
            "category": "Product",
            "poll_type": "single",
            "status": "active",
            "allow_anonymous": 0,
            "require_identifier": 0,
            "show_results_before_vote": 1,
            "allow_vote_change": 1,
            "max_selections": 1,
            "starts_at": dt_str(-5, 9),
            "closes_at": dt_str(6, 18),
            "created_by": "Priya Nair",
            "options": [
                ("opt-road-1", "Offline mobile workspace & background sync", "Field teams can review and draft records without connectivity."),
                ("opt-road-2", "Automated CSV & PDF reporting schedules", "Deliver weekly summary reports directly to stakeholders."),
                ("opt-road-3", "Role-based approval workflows", "Multi-step sign-off queues for managers and finance leads."),
                ("opt-road-4", "Custom SSO & enterprise audit exports", "SAML 2.0 integration with downloadable security logs."),
            ],
            "distribution": [
                ("opt-road-1", 18),
                ("opt-road-2", 29),
                ("opt-road-3", 23),
                ("opt-road-4", 14),
            ],
        },
        {
            "id": "poll-hybrid-days",
            "title": "Preferred In-Office Collaboration Days",
            "description": "Choose up to two weekdays that work best for shared studio workshops, architecture reviews, and team lunches.",
            "category": "Operations",
            "poll_type": "multiple",
            "status": "active",
            "allow_anonymous": 1,
            "require_identifier": 0,
            "show_results_before_vote": 1,
            "allow_vote_change": 1,
            "max_selections": 2,
            "starts_at": dt_str(-4, 8),
            "closes_at": dt_str(3, 17),
            "created_by": "Claire Bennett",
            "options": [
                ("opt-day-mon", "Monday", "Weekly kickoff planning"),
                ("opt-day-tue", "Tuesday", "Cross-team syncs"),
                ("opt-day-wed", "Wednesday", "All-hands & lunches"),
                ("opt-day-thu", "Thursday", "Design critiques & demos"),
                ("opt-day-fri", "Friday", "Deep work & wrap-ups"),
            ],
            "distribution": [
                ("opt-day-mon", 9),
                ("opt-day-tue", 24),
                ("opt-day-wed", 31),
                ("opt-day-thu", 21),
                ("opt-day-fri", 5),
            ],
        },
        {
            "id": "poll-docs-rating",
            "title": "Rate the New Developer Documentation Portal",
            "description": "Share a quick 1-to-5 rating on how easily you can find API guides, quickstart examples, and error troubleshooting steps.",
            "category": "Engineering",
            "poll_type": "rating",
            "status": "active",
            "allow_anonymous": 1,
            "require_identifier": 0,
            "show_results_before_vote": 1,
            "allow_vote_change": 1,
            "max_selections": 1,
            "starts_at": dt_str(-6, 10),
            "closes_at": dt_str(10, 20),
            "created_by": "Lucas Meyer",
            "options": [],
            "rating_distribution": [(1, 2), (2, 4), (3, 11), (4, 24), (5, 19)],
        },
        {
            "id": "poll-summit-city",
            "title": "Annual Engineering Summit Location",
            "description": "Help decide the host city for our two-day fall engineering summit based on travel access, workshop venues, and seasonal climate.",
            "category": "Events",
            "poll_type": "single",
            "status": "active",
            "allow_anonymous": 0,
            "require_identifier": 0,
            "show_results_before_vote": 0,
            "allow_vote_change": 1,
            "max_selections": 1,
            "starts_at": dt_str(-2, 9),
            "closes_at": dt_str(2, 18),
            "created_by": "Hannah Sato",
            "options": [
                ("opt-city-chi", "Chicago", "Central hub with direct flights from all offices"),
                ("opt-city-sea", "Seattle", "Waterfront venue near product headquarters"),
                ("opt-city-bos", "Boston", "Historic campus rooms and research panels"),
                ("opt-city-den", "Denver", "Mountain retreat style with breakout lodges"),
            ],
            "distribution": [
                ("opt-city-chi", 16),
                ("opt-city-sea", 12),
                ("opt-city-bos", 19),
                ("opt-city-den", 9),
            ],
        },
        {
            "id": "poll-security-window",
            "title": "Scheduled Database Maintenance Window",
            "description": "Upcoming quarterly maintenance poll to select the lowest-impact weekend slot for primary cluster upgrades.",
            "category": "Policy",
            "poll_type": "single",
            "status": "scheduled",
            "allow_anonymous": 0,
            "require_identifier": 1,
            "show_results_before_vote": 1,
            "allow_vote_change": 0,
            "max_selections": 1,
            "starts_at": dt_str(2, 9),
            "closes_at": dt_str(12, 18),
            "created_by": "Daniel Okafor",
            "options": [
                ("opt-win-1", "Saturday 01:00–03:00 UTC", "Minimal APAC and Americas overlap"),
                ("opt-win-2", "Sunday 02:00–04:00 UTC", "Historically lowest request volume"),
                ("opt-win-3", "Sunday 05:00–07:00 UTC", "After Saturday billing batch completes"),
            ],
            "distribution": [],
        },
        {
            "id": "poll-community-theme",
            "title": "Community Town Hall Discussion Topic",
            "description": "Closed ballot selecting the keynote panel topic for the recent quarterly community town hall.",
            "category": "Community",
            "poll_type": "single",
            "status": "closed",
            "allow_anonymous": 1,
            "require_identifier": 0,
            "show_results_before_vote": 1,
            "allow_vote_change": 0,
            "max_selections": 1,
            "starts_at": dt_str(-14, 9),
            "closes_at": dt_str(-1, 18),
            "created_by": "Elena Novak",
            "options": [
                ("opt-top-1", "Accessibility & Inclusive Design Standards", "Practical audits and WCAG compliance"),
                ("opt-top-2", "Performance Budgets on Low-Bandwidth Networks", "Reducing bundle size and latency"),
                ("opt-top-3", "Open-Source Maintainer Governance", "Contributor onboarding and release cadence"),
            ],
            "distribution": [
                ("opt-top-1", 34),
                ("opt-top-2", 21),
                ("opt-top-3", 17),
            ],
        },
    ]

    for p in polls_data:
        created_at = p["starts_at"]
        conn.execute(
            """
            INSERT INTO polls (
                id, title, description, category, poll_type, status,
                allow_anonymous, require_identifier, show_results_before_vote,
                allow_vote_change, max_selections, starts_at, closes_at,
                created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                p["id"],
                p["title"],
                p["description"],
                p["category"],
                p["poll_type"],
                p["status"],
                p["allow_anonymous"],
                p["require_identifier"],
                p["show_results_before_vote"],
                p["allow_vote_change"],
                p["max_selections"],
                p["starts_at"],
                p["closes_at"],
                p["created_by"],
                created_at,
                iso_now(),
            ),
        )
        for idx, (opt_id, label, desc) in enumerate(p["options"]):
            conn.execute(
                """
                INSERT INTO options (id, poll_id, label, description, sort_order)
                VALUES (?, ?, ?, ?, ?)
                """,
                (opt_id, p["id"], label, desc, idx),
            )
        _seed_votes_for_poll(
            conn,
            p["id"],
            p["poll_type"],
            p.get("distribution", []),
            p.get("rating_distribution"),
            days_span=7,
        )
        conn.execute(
            """
            INSERT INTO audit_logs (id, poll_id, action, actor, details, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                f"aud_{secrets.token_hex(6)}",
                p["id"],
                "Poll created",
                p["created_by"],
                f"Created {p['poll_type']} poll in {p['category']} ({p['status']}).",
                created_at,
            ),
        )

    conn.execute(
        """
        INSERT INTO audit_logs (id, poll_id, action, actor, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            f"aud_{secrets.token_hex(6)}",
            "poll-community-theme",
            "Poll closed",
            "Elena Novak",
            "Final tally locked with 72 total ballots recorded.",
            dt_str(-1, 18),
        ),
    )
    conn.commit()


def effective_status(row: sqlite3.Row) -> str:
    raw = row["status"]
    if raw == "active" and row["closes_at"]:
        closes = parse_iso(row["closes_at"])
        if closes and closes <= utc_now():
            return "closed"
    return raw


def serialize_poll(
    conn: sqlite3.Connection,
    row: sqlite3.Row,
    voter_key_hash: Optional[str] = None,
    include_details: bool = False,
) -> Dict[str, Any]:
    poll_id = row["id"]
    poll_type = row["poll_type"]
    status = effective_status(row)

    total_votes = conn.execute(
        "SELECT COUNT(*) FROM votes WHERE poll_id = ?", (poll_id,)
    ).fetchone()[0]

    options_rows = conn.execute(
        "SELECT id, label, description, sort_order FROM options WHERE poll_id = ? ORDER BY sort_order ASC",
        (poll_id,),
    ).fetchall()

    counts_rows = conn.execute(
        """
        SELECT option_id, COUNT(*) as cnt
        FROM vote_selections
        WHERE poll_id = ?
        GROUP BY option_id
        """,
        (poll_id,),
    ).fetchall()
    counts_map = {r["option_id"]: int(r["cnt"]) for r in counts_rows}
    total_selections = sum(counts_map.values())

    options_payload = []
    for opt in options_rows:
        cnt = counts_map.get(opt["id"], 0)
        denom = total_votes if poll_type == "single" else (total_selections if total_selections > 0 else 0)
        if poll_type == "multiple":
            share_pct = round((cnt / total_votes) * 100, 1) if total_votes > 0 else 0.0
        else:
            share_pct = round((cnt / denom) * 100, 1) if denom > 0 else 0.0
        options_payload.append(
            {
                "id": opt["id"],
                "label": opt["label"],
                "description": opt["description"],
                "sortOrder": opt["sort_order"],
                "votes": cnt,
                "percentage": share_pct,
            }
        )

    rating_summary = None
    if poll_type == "rating":
        dist_rows = conn.execute(
            """
            SELECT rating_value, COUNT(*) as cnt
            FROM votes
            WHERE poll_id = ? AND rating_value IS NOT NULL
            GROUP BY rating_value
            """,
            (poll_id,),
        ).fetchall()
        dist_map = {int(r["rating_value"]): int(r["cnt"]) for r in dist_rows}
        buckets = []
        weighted = 0
        for score in range(1, 6):
            cnt = dist_map.get(score, 0)
            weighted += score * cnt
            buckets.append(
                {
                    "score": score,
                    "label": f"{score} / 5",
                    "votes": cnt,
                    "percentage": round((cnt / total_votes) * 100, 1) if total_votes > 0 else 0.0,
                }
            )
        avg_score = round(weighted / total_votes, 2) if total_votes > 0 else 0.0
        rating_summary = {"average": avg_score, "buckets": buckets}

    has_voted = False
    user_selection: List[str] = []
    user_rating: Optional[int] = None
    if voter_key_hash:
        v_row = conn.execute(
            "SELECT id, rating_value FROM votes WHERE poll_id = ? AND voter_key_hash = ?",
            (poll_id, voter_key_hash),
        ).fetchone()
        if v_row:
            has_voted = True
            user_rating = v_row["rating_value"]
            sel_rows = conn.execute(
                "SELECT option_id FROM vote_selections WHERE vote_id = ?",
                (v_row["id"],),
            ).fetchall()
            user_selection = [sr["option_id"] for sr in sel_rows]

    leading_option = None
    if poll_type == "rating" and rating_summary and total_votes > 0:
        leading_option = f"{rating_summary['average']:.2f} avg"
    elif options_payload and total_votes > 0:
        top = max(options_payload, key=lambda o: o["votes"])
        if top["votes"] > 0:
            leading_option = top["label"]

    data: Dict[str, Any] = {
        "id": poll_id,
        "title": row["title"],
        "description": row["description"],
        "category": row["category"],
        "pollType": poll_type,
        "status": status,
        "allowAnonymous": bool(row["allow_anonymous"]),
        "requireIdentifier": bool(row["require_identifier"]),
        "showResultsBeforeVote": bool(row["show_results_before_vote"]),
        "allowVoteChange": bool(row["allow_vote_change"]),
        "maxSelections": int(row["max_selections"]),
        "startsAt": row["starts_at"],
        "closesAt": row["closes_at"],
        "createdBy": row["created_by"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "totalVotes": int(total_votes),
        "totalSelections": int(total_selections),
        "options": options_payload,
        "ratingSummary": rating_summary,
        "leadingOption": leading_option,
        "hasVoted": has_voted,
        "userSelection": user_selection,
        "userRating": user_rating,
    }

    if include_details:
        # 7-day voting trend
        now = utc_now()
        trend = []
        for offset in range(6, -1, -1):
            day = (now - timedelta(days=offset)).strftime("%Y-%m-%d")
            label = (now - timedelta(days=offset)).strftime("%b %d")
            day_count = conn.execute(
                "SELECT COUNT(*) FROM votes WHERE poll_id = ? AND substr(submitted_at, 1, 10) = ?",
                (poll_id, day),
            ).fetchone()[0]
            trend.append({"date": day, "label": label, "votes": int(day_count)})
        data["trend"] = trend

        # Recent ballots log (privacy-preserving)
        opt_lookup = {o["id"]: o["label"] for o in options_payload}
        recent_rows = conn.execute(
            """
            SELECT id, voter_key_hash, voter_name, voter_email, rating_value, submitted_at
            FROM votes
            WHERE poll_id = ?
            ORDER BY submitted_at DESC
            LIMIT 25
            """,
            (poll_id,),
        ).fetchall()
        ballots = []
        is_anon = bool(row["allow_anonymous"])
        for br in recent_rows:
            sels = conn.execute(
                "SELECT option_id FROM vote_selections WHERE vote_id = ?", (br["id"],)
            ).fetchall()
            sel_labels = [opt_lookup.get(s["option_id"], "Removed option") for s in sels]
            if is_anon or (not br["voter_name"] and not br["voter_email"]):
                display_voter = f"Anonymous #{br['voter_key_hash'][:6]}"
                display_email = ""
            else:
                display_voter = br["voter_name"] or br["voter_email"]
                display_email = br["voter_email"]
            ballots.append(
                {
                    "id": br["id"],
                    "voter": display_voter,
                    "email": display_email,
                    "choices": sel_labels,
                    "ratingValue": br["rating_value"],
                    "submittedAt": br["submitted_at"],
                }
            )
        data["recentBallots"] = ballots

    return data


def record_audit(
    conn: sqlite3.Connection,
    poll_id: Optional[str],
    action: str,
    actor: str,
    details: str,
) -> None:
    conn.execute(
        """
        INSERT INTO audit_logs (id, poll_id, action, actor, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (f"aud_{secrets.token_hex(6)}", poll_id, action, actor, details, iso_now()),
    )


def validate_poll_payload(
    payload: Dict[str, Any], is_create: bool = True
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    title = str(payload.get("title", "")).strip()
    if is_create or "title" in payload:
        if len(title) < 3 or len(title) > MAX_TITLE_LEN:
            return None, f"Title must be between 3 and {MAX_TITLE_LEN} characters."

    description = str(payload.get("description", "")).strip()
    if len(description) > MAX_DESC_LEN:
        return None, f"Description cannot exceed {MAX_DESC_LEN} characters."

    category = str(payload.get("category", "Operations")).strip()
    if category not in VALID_CATEGORIES:
        category = "Operations"

    poll_type = str(payload.get("pollType", "single")).strip().lower()
    if is_create and poll_type not in VALID_POLL_TYPES:
        return None, "Poll type must be single, multiple, or rating."

    status = str(payload.get("status", "active")).strip().lower()
    if status not in VALID_STATUSES:
        return None, "Status must be active, scheduled, closed, or draft."

    options_clean: List[Dict[str, str]] = []
    if "options" in payload or (is_create and poll_type != "rating"):
        raw_opts = payload.get("options", [])
        if not isinstance(raw_opts, list):
            return None, "Options must be a list."
        for item in raw_opts:
            if isinstance(item, str):
                lbl = item.strip()
                desc = ""
                opt_id = ""
            elif isinstance(item, dict):
                lbl = str(item.get("label", "")).strip()
                desc = str(item.get("description", "")).strip()[:200]
                opt_id = str(item.get("id", "")).strip()
            else:
                continue
            if lbl:
                if len(lbl) > MAX_OPTION_LEN:
                    return None, f"Each option label must be under {MAX_OPTION_LEN} characters."
                options_clean.append({"id": opt_id, "label": lbl, "description": desc})
        if poll_type != "rating":
            if len(options_clean) < 2:
                return None, "Choice polls require at least 2 options."
            if len(options_clean) > MAX_OPTIONS:
                return None, f"Maximum {MAX_OPTIONS} options allowed per poll."

    max_sel = payload.get("maxSelections", 1)
    try:
        max_sel = int(max_sel)
    except (TypeError, ValueError):
        max_sel = 1
    if poll_type == "multiple":
        max_sel = max(2, min(max_sel, max(2, len(options_clean) if options_clean else 10)))
    else:
        max_sel = 1

    starts_at = payload.get("startsAt") or iso_now()
    closes_at = payload.get("closesAt") or None
    if closes_at:
        s_dt = parse_iso(starts_at)
        c_dt = parse_iso(closes_at)
        if not c_dt:
            return None, "Invalid closing date format."
        if s_dt and c_dt <= s_dt:
            return None, "Closing date must be after the start date."

    created_by = str(payload.get("createdBy", "Workspace Admin")).strip()[:MAX_NAME_LEN] or "Workspace Admin"

    return (
        {
            "title": title,
            "description": description,
            "category": category,
            "poll_type": poll_type,
            "status": status,
            "allow_anonymous": 1 if payload.get("allowAnonymous", True) else 0,
            "require_identifier": 1 if payload.get("requireIdentifier", False) else 0,
            "show_results_before_vote": 1 if payload.get("showResultsBeforeVote", True) else 0,
            "allow_vote_change": 1 if payload.get("allowVoteChange", True) else 0,
            "max_selections": max_sel,
            "starts_at": starts_at,
            "closes_at": closes_at,
            "created_by": created_by,
            "options": options_clean,
        },
        None,
    )


class PollingHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    serve_static = False

    def log_message(self, format: str, *args: Any) -> None:
        # Suppress noisy per-request logs in stdout while keeping errors visible
        if len(args) >= 2 and str(args[1]).startswith(("4", "5")):
            sys.stderr.write(f"[python-api] {self.address_string()} - {format % args}\n")

    def _send_json(self, code: int, data: Any) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_csv(self, filename: str, content: str) -> None:
        body = content.encode("utf-8-sig")
        self.send_response(200)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None, "Invalid Content-Length header."
        if length > 262_144:
            return None, "Request payload too large."
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                return None, "JSON body must be an object."
            return parsed, None
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None, "Malformed JSON payload."

    def _voter_hash_from_request(self, query: Dict[str, List[str]], body: Optional[Dict[str, Any]] = None) -> Optional[str]:
        raw = self.headers.get("X-Voter-Key", "").strip()
        if not raw and query.get("voter_key"):
            raw = query["voter_key"][0].strip()
        if not raw and body and body.get("voterKey"):
            raw = str(body["voterKey"]).strip()
        if not raw:
            return None
        return hash_voter_key(raw)

    def _serve_static_file(self, rel_path: str) -> None:
        clean = rel_path.lstrip("/") or "index.html"
        target = (DIST_DIR / clean).resolve()
        if not str(target).startswith(str(DIST_DIR.resolve())) or not target.is_file():
            target = DIST_DIR / "index.html"
        if not target.is_file():
            self._send_json(404, {"error": "Static build not found. Run npm run build first."})
            return
        mime, _ = mimetypes.guess_type(str(target))
        content = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Allow", "GET, POST, PATCH, DELETE, OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        query = parse_qs(parsed.query)

        if not path.startswith("/api/"):
            if self.serve_static:
                self._serve_static_file(path)
                return
            self._send_json(404, {"error": "Not found"})
            return

        try:
            if path == "/api/health":
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "engine": "python-sqlite",
                        "pythonVersion": sys.version.split()[0],
                        "dbPath": str(get_db_path().name),
                    },
                )
                return

            if path == "/api/dashboard":
                self._handle_dashboard()
                return

            if path == "/api/polls":
                self._handle_list_polls(query)
                return

            if path == "/api/audit":
                self._handle_audit(query)
                return

            if path == "/api/export/summary":
                self._handle_export_summary()
                return

            match_export = re.fullmatch(r"/api/polls/([A-Za-z0-9_-]+)/export", path)
            if match_export:
                self._handle_export_poll(match_export.group(1))
                return

            match_poll = re.fullmatch(r"/api/polls/([A-Za-z0-9_-]+)", path)
            if match_poll:
                self._handle_get_poll(match_poll.group(1), query)
                return

            self._send_json(404, {"error": "API endpoint not found."})
        except Exception as exc:
            sys.stderr.write(f"[python-api] GET {path} error: {exc}\n")
            self._send_json(500, {"error": "Internal server error."})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        query = parse_qs(parsed.query)

        try:
            if path == "/api/polls":
                self._handle_create_poll()
                return

            if path == "/api/reset-demo":
                self._handle_reset_demo()
                return

            match_vote = re.fullmatch(r"/api/polls/([A-Za-z0-9_-]+)/vote", path)
            if match_vote:
                self._handle_submit_vote(match_vote.group(1), query)
                return

            match_dup = re.fullmatch(r"/api/polls/([A-Za-z0-9_-]+)/duplicate", path)
            if match_dup:
                self._handle_duplicate_poll(match_dup.group(1))
                return

            self._send_json(404, {"error": "API endpoint not found."})
        except Exception as exc:
            sys.stderr.write(f"[python-api] POST {path} error: {exc}\n")
            self._send_json(500, {"error": "Internal server error."})

    def do_PATCH(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        match_poll = re.fullmatch(r"/api/polls/([A-Za-z0-9_-]+)", path)
        if not match_poll:
            self._send_json(404, {"error": "API endpoint not found."})
            return
        try:
            self._handle_update_poll(match_poll.group(1))
        except Exception as exc:
            sys.stderr.write(f"[python-api] PATCH {path} error: {exc}\n")
            self._send_json(500, {"error": "Internal server error."})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        match_poll = re.fullmatch(r"/api/polls/([A-Za-z0-9_-]+)", path)
        if not match_poll:
            self._send_json(404, {"error": "API endpoint not found."})
            return
        try:
            self._handle_delete_poll(match_poll.group(1))
        except Exception as exc:
            sys.stderr.write(f"[python-api] DELETE {path} error: {exc}\n")
            self._send_json(500, {"error": "Internal server error."})

    def _handle_dashboard(self) -> None:
        with DB_LOCK:
            conn = get_conn()
            try:
                rows = conn.execute("SELECT * FROM polls ORDER BY created_at DESC").fetchall()
                total_polls = len(rows)
                active_polls = 0
                scheduled_polls = 0
                closed_polls = 0
                closing_soon = 0
                now = utc_now()

                cat_votes: Dict[str, int] = {}
                cat_polls: Dict[str, int] = {}

                serialized = []
                for r in rows:
                    st = effective_status(r)
                    if st == "active":
                        active_polls += 1
                        if r["closes_at"]:
                            cdt = parse_iso(r["closes_at"])
                            if cdt and 0 < (cdt - now).total_seconds() <= 72 * 3600:
                                closing_soon += 1
                    elif st == "scheduled":
                        scheduled_polls += 1
                    elif st == "closed":
                        closed_polls += 1
                    item = serialize_poll(conn, r)
                    serialized.append(item)
                    cat = item["category"]
                    cat_votes[cat] = cat_votes.get(cat, 0) + item["totalVotes"]
                    cat_polls[cat] = cat_polls.get(cat, 0) + 1

                total_votes = sum(p["totalVotes"] for p in serialized)
                avg_votes = round(total_votes / total_polls, 1) if total_polls > 0 else 0.0

                velocity = []
                for offset in range(6, -1, -1):
                    day = (now - timedelta(days=offset)).strftime("%Y-%m-%d")
                    label = (now - timedelta(days=offset)).strftime("%b %d")
                    cnt = conn.execute(
                        "SELECT COUNT(*) FROM votes WHERE substr(submitted_at, 1, 10) = ?",
                        (day,),
                    ).fetchone()[0]
                    velocity.append({"date": day, "label": label, "votes": int(cnt)})

                categories = [
                    {"category": k, "votes": cat_votes[k], "polls": cat_polls[k]}
                    for k in sorted(cat_votes.keys(), key=lambda c: cat_votes[c], reverse=True)
                ]

                audit_rows = conn.execute(
                    """
                    SELECT a.id, a.poll_id, a.action, a.actor, a.details, a.created_at, p.title as poll_title
                    FROM audit_logs a
                    LEFT JOIN polls p ON a.poll_id = p.id
                    ORDER BY a.created_at DESC
                    LIMIT 8
                    """
                ).fetchall()
                recent_activity = [
                    {
                        "id": ar["id"],
                        "pollId": ar["poll_id"],
                        "pollTitle": ar["poll_title"],
                        "action": ar["action"],
                        "actor": ar["actor"],
                        "details": ar["details"],
                        "createdAt": ar["created_at"],
                    }
                    for ar in audit_rows
                ]

                self._send_json(
                    200,
                    {
                        "kpis": {
                            "totalPolls": total_polls,
                            "activePolls": active_polls,
                            "scheduledPolls": scheduled_polls,
                            "closedPolls": closed_polls,
                            "closingSoon": closing_soon,
                            "totalVotes": total_votes,
                            "avgVotesPerPoll": avg_votes,
                        },
                        "velocity": velocity,
                        "categories": categories,
                        "recentPolls": serialized[:5],
                        "recentActivity": recent_activity,
                    },
                )
            finally:
                conn.close()

    def _handle_list_polls(self, query: Dict[str, List[str]]) -> None:
        status_filter = (query.get("status", [""])[0] or "").strip().lower()
        category_filter = (query.get("category", [""])[0] or "").strip()
        search_filter = (query.get("search", [""])[0] or "").strip().lower()
        sort_by = (query.get("sort", ["newest"])[0] or "newest").strip().lower()
        voter_hash = self._voter_hash_from_request(query)

        with DB_LOCK:
            conn = get_conn()
            try:
                rows = conn.execute("SELECT * FROM polls ORDER BY created_at DESC").fetchall()
                items = [serialize_poll(conn, r, voter_key_hash=voter_hash) for r in rows]

                if status_filter and status_filter != "all":
                    items = [p for p in items if p["status"] == status_filter]
                if category_filter and category_filter.lower() != "all":
                    items = [p for p in items if p["category"].lower() == category_filter.lower()]
                if search_filter:
                    items = [
                        p
                        for p in items
                        if search_filter in p["title"].lower()
                        or search_filter in p["description"].lower()
                        or search_filter in p["category"].lower()
                    ]

                if sort_by == "votes":
                    items.sort(key=lambda p: p["totalVotes"], reverse=True)
                elif sort_by == "closing":
                    items.sort(
                        key=lambda p: (
                            0 if p["status"] == "active" and p["closesAt"] else 1,
                            p["closesAt"] or "9999-12-31T23:59:59Z",
                        )
                    )
                else:
                    items.sort(key=lambda p: p["createdAt"], reverse=True)

                self._send_json(200, {"polls": items, "count": len(items)})
            finally:
                conn.close()

    def _handle_get_poll(self, poll_id: str, query: Dict[str, List[str]]) -> None:
        voter_hash = self._voter_hash_from_request(query)
        with DB_LOCK:
            conn = get_conn()
            try:
                row = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
                if not row:
                    self._send_json(404, {"error": "Poll not found."})
                    return
                self._send_json(
                    200,
                    {"poll": serialize_poll(conn, row, voter_key_hash=voter_hash, include_details=True)},
                )
            finally:
                conn.close()

    def _handle_create_poll(self) -> None:
        payload, err = self._read_json()
        if err or payload is None:
            self._send_json(400, {"error": err or "Invalid request."})
            return
        cleaned, verr = validate_poll_payload(payload, is_create=True)
        if verr or cleaned is None:
            self._send_json(400, {"error": verr or "Validation error."})
            return

        poll_id = f"poll-{secrets.token_hex(4)}"
        now_str = iso_now()

        with DB_LOCK:
            conn = get_conn()
            try:
                conn.execute(
                    """
                    INSERT INTO polls (
                        id, title, description, category, poll_type, status,
                        allow_anonymous, require_identifier, show_results_before_vote,
                        allow_vote_change, max_selections, starts_at, closes_at,
                        created_by, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        poll_id,
                        cleaned["title"],
                        cleaned["description"],
                        cleaned["category"],
                        cleaned["poll_type"],
                        cleaned["status"],
                        cleaned["allow_anonymous"],
                        cleaned["require_identifier"],
                        cleaned["show_results_before_vote"],
                        cleaned["allow_vote_change"],
                        cleaned["max_selections"],
                        cleaned["starts_at"],
                        cleaned["closes_at"],
                        cleaned["created_by"],
                        now_str,
                        now_str,
                    ),
                )
                if cleaned["poll_type"] != "rating":
                    for idx, opt in enumerate(cleaned["options"]):
                        opt_id = f"opt-{secrets.token_hex(4)}"
                        conn.execute(
                            """
                            INSERT INTO options (id, poll_id, label, description, sort_order)
                            VALUES (?, ?, ?, ?, ?)
                            """,
                            (opt_id, poll_id, opt["label"], opt["description"], idx),
                        )
                record_audit(
                    conn,
                    poll_id,
                    "Poll created",
                    cleaned["created_by"],
                    f"Created {cleaned['poll_type']} poll in {cleaned['category']} ({cleaned['status']}).",
                )
                conn.commit()
                row = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
                self._send_json(201, {"poll": serialize_poll(conn, row, include_details=True)})
            finally:
                conn.close()

    def _handle_update_poll(self, poll_id: str) -> None:
        payload, err = self._read_json()
        if err or payload is None:
            self._send_json(400, {"error": err or "Invalid request."})
            return

        with DB_LOCK:
            conn = get_conn()
            try:
                existing = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
                if not existing:
                    self._send_json(404, {"error": "Poll not found."})
                    return

                # Allow lightweight status toggle PATCH
                merged = {
                    "title": payload.get("title", existing["title"]),
                    "description": payload.get("description", existing["description"]),
                    "category": payload.get("category", existing["category"]),
                    "pollType": existing["poll_type"],  # Keep poll type stable once created
                    "status": payload.get("status", existing["status"]),
                    "allowAnonymous": payload.get("allowAnonymous", bool(existing["allow_anonymous"])),
                    "requireIdentifier": payload.get("requireIdentifier", bool(existing["require_identifier"])),
                    "showResultsBeforeVote": payload.get(
                        "showResultsBeforeVote", bool(existing["show_results_before_vote"])
                    ),
                    "allowVoteChange": payload.get("allowVoteChange", bool(existing["allow_vote_change"])),
                    "maxSelections": payload.get("maxSelections", existing["max_selections"]),
                    "startsAt": payload.get("startsAt", existing["starts_at"]),
                    "closesAt": payload["closesAt"] if "closesAt" in payload else existing["closes_at"],
                    "createdBy": existing["created_by"],
                }
                if "options" in payload:
                    merged["options"] = payload["options"]

                cleaned, verr = validate_poll_payload(merged, is_create=False)
                if verr or cleaned is None:
                    self._send_json(400, {"error": verr or "Invalid update payload."})
                    return

                conn.execute(
                    """
                    UPDATE polls SET
                        title = ?, description = ?, category = ?, status = ?,
                        allow_anonymous = ?, require_identifier = ?,
                        show_results_before_vote = ?, allow_vote_change = ?,
                        max_selections = ?, starts_at = ?, closes_at = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        cleaned["title"],
                        cleaned["description"],
                        cleaned["category"],
                        cleaned["status"],
                        cleaned["allow_anonymous"],
                        cleaned["require_identifier"],
                        cleaned["show_results_before_vote"],
                        cleaned["allow_vote_change"],
                        cleaned["max_selections"],
                        cleaned["starts_at"],
                        cleaned["closes_at"],
                        iso_now(),
                        poll_id,
                    ),
                )

                if "options" in payload and existing["poll_type"] != "rating":
                    existing_opts = {
                        r["id"]: r
                        for r in conn.execute(
                            "SELECT id FROM options WHERE poll_id = ?", (poll_id,)
                        ).fetchall()
                    }
                    kept_ids = set()
                    for idx, opt in enumerate(cleaned["options"]):
                        opt_id = opt["id"]
                        if opt_id and opt_id in existing_opts:
                            conn.execute(
                                "UPDATE options SET label = ?, description = ?, sort_order = ? WHERE id = ? AND poll_id = ?",
                                (opt["label"], opt["description"], idx, opt_id, poll_id),
                            )
                            kept_ids.add(opt_id)
                        else:
                            new_opt_id = f"opt-{secrets.token_hex(4)}"
                            conn.execute(
                                "INSERT INTO options (id, poll_id, label, description, sort_order) VALUES (?, ?, ?, ?, ?)",
                                (new_opt_id, poll_id, opt["label"], opt["description"], idx),
                            )
                            kept_ids.add(new_opt_id)
                    for old_id in existing_opts:
                        if old_id not in kept_ids:
                            conn.execute("DELETE FROM options WHERE id = ? AND poll_id = ?", (old_id, poll_id))

                actor = str(payload.get("actor", "Workspace Admin")).strip()[:MAX_NAME_LEN] or "Workspace Admin"
                if "status" in payload and payload["status"] != existing["status"]:
                    record_audit(
                        conn,
                        poll_id,
                        f"Status changed to {cleaned['status']}",
                        actor,
                        f"Updated from {existing['status']} to {cleaned['status']}.",
                    )
                else:
                    record_audit(conn, poll_id, "Poll updated", actor, "Updated poll configuration.")

                conn.commit()
                updated = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
                self._send_json(200, {"poll": serialize_poll(conn, updated, include_details=True)})
            finally:
                conn.close()

    def _handle_delete_poll(self, poll_id: str) -> None:
        with DB_LOCK:
            conn = get_conn()
            try:
                existing = conn.execute("SELECT title FROM polls WHERE id = ?", (poll_id,)).fetchone()
                if not existing:
                    self._send_json(404, {"error": "Poll not found."})
                    return
                title = existing["title"]
                conn.execute("DELETE FROM polls WHERE id = ?", (poll_id,))
                record_audit(conn, None, "Poll deleted", "Workspace Admin", f'Removed "{title}".')
                conn.commit()
                self._send_json(200, {"deleted": True, "id": poll_id})
            finally:
                conn.close()

    def _handle_duplicate_poll(self, poll_id: str) -> None:
        with DB_LOCK:
            conn = get_conn()
            try:
                existing = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
                if not existing:
                    self._send_json(404, {"error": "Poll not found."})
                    return
                new_id = f"poll-{secrets.token_hex(4)}"
                now_str = iso_now()
                new_title = f"{existing['title']} (Copy)"[:MAX_TITLE_LEN]
                conn.execute(
                    """
                    INSERT INTO polls (
                        id, title, description, category, poll_type, status,
                        allow_anonymous, require_identifier, show_results_before_vote,
                        allow_vote_change, max_selections, starts_at, closes_at,
                        created_by, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
                    """,
                    (
                        new_id,
                        new_title,
                        existing["description"],
                        existing["category"],
                        existing["poll_type"],
                        existing["allow_anonymous"],
                        existing["require_identifier"],
                        existing["show_results_before_vote"],
                        existing["allow_vote_change"],
                        existing["max_selections"],
                        now_str,
                        existing["created_by"],
                        now_str,
                        now_str,
                    ),
                )
                opts = conn.execute(
                    "SELECT label, description, sort_order FROM options WHERE poll_id = ? ORDER BY sort_order ASC",
                    (poll_id,),
                ).fetchall()
                for opt in opts:
                    conn.execute(
                        "INSERT INTO options (id, poll_id, label, description, sort_order) VALUES (?, ?, ?, ?, ?)",
                        (f"opt-{secrets.token_hex(4)}", new_id, opt["label"], opt["description"], opt["sort_order"]),
                    )
                record_audit(
                    conn,
                    new_id,
                    "Poll duplicated",
                    "Workspace Admin",
                    f'Created draft copy of "{existing["title"]}".',
                )
                conn.commit()
                created = conn.execute("SELECT * FROM polls WHERE id = ?", (new_id,)).fetchone()
                self._send_json(201, {"poll": serialize_poll(conn, created, include_details=True)})
            finally:
                conn.close()

    def _handle_submit_vote(self, poll_id: str, query: Dict[str, List[str]]) -> None:
        payload, err = self._read_json()
        if err or payload is None:
            self._send_json(400, {"error": err or "Invalid request."})
            return

        voter_hash = self._voter_hash_from_request(query, payload)
        voter_name = str(payload.get("voterName", "")).strip()[:MAX_NAME_LEN]
        voter_email = str(payload.get("voterEmail", "")).strip()[:MAX_EMAIL_LEN]
        if voter_email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", voter_email):
            self._send_json(400, {"error": "Please enter a valid email address."})
            return

        if not voter_hash:
            if voter_email:
                voter_hash = hash_voter_key(voter_email)
            else:
                self._send_json(400, {"error": "Missing voter session token."})
                return

        with DB_LOCK:
            conn = get_conn()
            try:
                poll_row = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
                if not poll_row:
                    self._send_json(404, {"error": "Poll not found."})
                    return

                st = effective_status(poll_row)
                if st != "active":
                    self._send_json(409, {"error": f"This poll is currently {st} and is not accepting ballots."})
                    return

                if poll_row["require_identifier"] and not voter_name and not voter_email:
                    self._send_json(400, {"error": "This poll requires your name or email address."})
                    return

                existing_vote = conn.execute(
                    "SELECT id FROM votes WHERE poll_id = ? AND voter_key_hash = ?",
                    (poll_id, voter_hash),
                ).fetchone()

                if existing_vote and not poll_row["allow_vote_change"]:
                    self._send_json(409, {"error": "You have already submitted a ballot for this poll."})
                    return

                poll_type = poll_row["poll_type"]
                selected_ids: List[str] = []
                rating_value: Optional[int] = None

                if poll_type == "rating":
                    try:
                        rating_value = int(payload.get("ratingValue"))
                    except (TypeError, ValueError):
                        self._send_json(400, {"error": "Please select a rating between 1 and 5."})
                        return
                    if rating_value < 1 or rating_value > 5:
                        self._send_json(400, {"error": "Rating must be between 1 and 5."})
                        return
                else:
                    raw_ids = payload.get("optionIds", [])
                    if not isinstance(raw_ids, list):
                        self._send_json(400, {"error": "Selected options must be a list."})
                        return
                    # Deduplicate preserving order
                    seen = set()
                    for oid in raw_ids:
                        s = str(oid).strip()
                        if s and s not in seen:
                            seen.add(s)
                            selected_ids.append(s)
                    if not selected_ids:
                        self._send_json(400, {"error": "Please select at least one option before submitting."})
                        return
                    if poll_type == "single" and len(selected_ids) > 1:
                        self._send_json(400, {"error": "Only one option may be selected for this poll."})
                        return
                    if poll_type == "multiple" and len(selected_ids) > poll_row["max_selections"]:
                        self._send_json(
                            400,
                            {"error": f"Select up to {poll_row['max_selections']} options for this poll."},
                        )
                        return
                    valid_opt_ids = {
                        r["id"]
                        for r in conn.execute("SELECT id FROM options WHERE poll_id = ?", (poll_id,)).fetchall()
                    }
                    if not all(oid in valid_opt_ids for oid in selected_ids):
                        self._send_json(400, {"error": "One or more selected options are invalid."})
                        return

                now_str = iso_now()
                is_update = existing_vote is not None
                if existing_vote:
                    vote_id = existing_vote["id"]
                    conn.execute(
                        """
                        UPDATE votes
                        SET voter_name = ?, voter_email = ?, rating_value = ?, submitted_at = ?
                        WHERE id = ?
                        """,
                        (voter_name, voter_email, rating_value, now_str, vote_id),
                    )
                    conn.execute("DELETE FROM vote_selections WHERE vote_id = ?", (vote_id,))
                else:
                    vote_id = f"vote_{secrets.token_hex(6)}"
                    conn.execute(
                        """
                        INSERT INTO votes (id, poll_id, voter_key_hash, voter_name, voter_email, rating_value, submitted_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (vote_id, poll_id, voter_hash, voter_name, voter_email, rating_value, now_str),
                    )

                for oid in selected_ids:
                    conn.execute(
                        "INSERT INTO vote_selections (id, vote_id, poll_id, option_id) VALUES (?, ?, ?, ?)",
                        (f"sel_{secrets.token_hex(6)}", vote_id, poll_id, oid),
                    )

                actor_label = (
                    "Anonymous voter"
                    if poll_row["allow_anonymous"] or not (voter_name or voter_email)
                    else (voter_name or voter_email)
                )
                record_audit(
                    conn,
                    poll_id,
                    "Ballot updated" if is_update else "Ballot cast",
                    actor_label,
                    f"Recorded {'rating' if poll_type == 'rating' else str(len(selected_ids)) + ' choice(s)'}.",
                )
                conn.commit()
                self._send_json(
                    200,
                    {
                        "updated": is_update,
                        "poll": serialize_poll(conn, poll_row, voter_key_hash=voter_hash, include_details=True),
                    },
                )
            finally:
                conn.close()

    def _handle_audit(self, query: Dict[str, List[str]]) -> None:
        poll_id = (query.get("poll_id", [""])[0] or "").strip()
        try:
            limit = min(200, max(1, int(query.get("limit", ["60"])[0])))
        except ValueError:
            limit = 60

        with DB_LOCK:
            conn = get_conn()
            try:
                if poll_id:
                    rows = conn.execute(
                        """
                        SELECT a.id, a.poll_id, a.action, a.actor, a.details, a.created_at, p.title as poll_title
                        FROM audit_logs a
                        LEFT JOIN polls p ON a.poll_id = p.id
                        WHERE a.poll_id = ?
                        ORDER BY a.created_at DESC
                        LIMIT ?
                        """,
                        (poll_id, limit),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        """
                        SELECT a.id, a.poll_id, a.action, a.actor, a.details, a.created_at, p.title as poll_title
                        FROM audit_logs a
                        LEFT JOIN polls p ON a.poll_id = p.id
                        ORDER BY a.created_at DESC
                        LIMIT ?
                        """,
                        (limit,),
                    ).fetchall()

                logs = [
                    {
                        "id": r["id"],
                        "pollId": r["poll_id"],
                        "pollTitle": r["poll_title"],
                        "action": r["action"],
                        "actor": r["actor"],
                        "details": r["details"],
                        "createdAt": r["created_at"],
                    }
                    for r in rows
                ]
                self._send_json(200, {"logs": logs})
            finally:
                conn.close()

    def _handle_export_poll(self, poll_id: str) -> None:
        with DB_LOCK:
            conn = get_conn()
            try:
                row = conn.execute("SELECT * FROM polls WHERE id = ?", (poll_id,)).fetchone()
                if not row:
                    self._send_json(404, {"error": "Poll not found."})
                    return
                data = serialize_poll(conn, row, include_details=True)

                buf = io.StringIO()
                writer = csv.writer(buf)
                writer.writerow(["Poll Title", csv_safe(data["title"])])
                writer.writerow(["Category", csv_safe(data["category"])])
                writer.writerow(["Type", csv_safe(data["pollType"])])
                writer.writerow(["Status", csv_safe(data["status"])])
                writer.writerow(["Total Ballots", data["totalVotes"]])
                writer.writerow(["Generated At (UTC)", iso_now()])
                writer.writerow([])

                if data["pollType"] == "rating" and data["ratingSummary"]:
                    writer.writerow(["Rating Score", "Ballots", "Percentage"])
                    writer.writerow(["Average", data["ratingSummary"]["average"], ""])
                    for b in data["ratingSummary"]["buckets"]:
                        writer.writerow([csv_safe(b["label"]), b["votes"], f"{b['percentage']}%"])
                else:
                    writer.writerow(["Option", "Votes", "Share (%)"])
                    for opt in data["options"]:
                        writer.writerow([csv_safe(opt["label"]), opt["votes"], f"{opt['percentage']}%"])

                writer.writerow([])
                writer.writerow(["Ballot Records"])
                writer.writerow(["Submitted At (UTC)", "Voter", "Email", "Selection / Rating"])

                opt_lookup = {o["id"]: o["label"] for o in data["options"]}
                all_votes = conn.execute(
                    "SELECT id, voter_key_hash, voter_name, voter_email, rating_value, submitted_at FROM votes WHERE poll_id = ? ORDER BY submitted_at DESC",
                    (poll_id,),
                ).fetchall()
                is_anon = data["allowAnonymous"]
                for vr in all_votes:
                    if data["pollType"] == "rating":
                        sel_text = f"{vr['rating_value']} / 5"
                    else:
                        sels = conn.execute(
                            "SELECT option_id FROM vote_selections WHERE vote_id = ?", (vr["id"],)
                        ).fetchall()
                        sel_text = "; ".join(opt_lookup.get(s["option_id"], "") for s in sels)
                    voter_str = f"Anonymous #{vr['voter_key_hash'][:6]}" if is_anon else (vr["voter_name"] or vr["voter_email"] or f"Voter #{vr['voter_key_hash'][:6]}")
                    email_str = "" if is_anon else vr["voter_email"]
                    writer.writerow([csv_safe(vr["submitted_at"]), csv_safe(voter_str), csv_safe(email_str), csv_safe(sel_text)])

                safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", data["title"].lower()).strip("-")[:40] or poll_id
                self._send_csv(f"{safe_slug}-report.csv", buf.getvalue())
            finally:
                conn.close()

    def _handle_export_summary(self) -> None:
        with DB_LOCK:
            conn = get_conn()
            try:
                rows = conn.execute("SELECT * FROM polls ORDER BY created_at DESC").fetchall()
                buf = io.StringIO()
                writer = csv.writer(buf)
                writer.writerow(
                    ["Poll ID", "Title", "Category", "Type", "Status", "Total Votes", "Leading Option / Avg", "Created By", "Closes At (UTC)"]
                )
                for r in rows:
                    p = serialize_poll(conn, r)
                    writer.writerow(
                        [
                            csv_safe(p["id"]),
                            csv_safe(p["title"]),
                            csv_safe(p["category"]),
                            csv_safe(p["pollType"]),
                            csv_safe(p["status"]),
                            p["totalVotes"],
                            csv_safe(p["leadingOption"] or "—"),
                            csv_safe(p["createdBy"]),
                            csv_safe(p["closesAt"] or "No deadline"),
                        ]
                    )
                self._send_csv("polldesk-all-polls-summary.csv", buf.getvalue())
            finally:
                conn.close()

    def _handle_reset_demo(self) -> None:
        with DB_LOCK:
            conn = get_conn()
            try:
                conn.executescript(
                    """
                    DELETE FROM vote_selections;
                    DELETE FROM votes;
                    DELETE FROM options;
                    DELETE FROM audit_logs;
                    DELETE FROM polls;
                    """
                )
                seed_database(conn)
                self._send_json(200, {"reset": True})
            finally:
                conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="PollDesk Python SQLite Polling Backend")
    parser.add_argument("--host", default=os.environ.get("POLL_PY_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("POLL_PY_PORT", "5055")))
    parser.add_argument("--serve-static", action="store_true", help="Serve built frontend files from ../dist")
    args = parser.parse_args()

    init_db()
    PollingHandler.serve_static = args.serve_static
    server = ThreadingHTTPServer((args.host, args.port), PollingHandler)
    print(f"PollDesk Python SQLite API listening on http://{args.host}:{args.port} (db: {get_db_path()})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
