-- Classora production database schema (PostgreSQL).
-- The prototype runtime keeps data in memory; this is the design to
-- migrate to for a multi-school production deployment. Every tenant-owned
-- row carries school_id, and every class-owned row carries class_id, so
-- isolation is enforced by queries, not by frontend filtering.

CREATE TABLE schools (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL,
    plan        TEXT NOT NULL DEFAULT 'free',
    storage_quota_bytes BIGINT NOT NULL DEFAULT 1073741824,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id     UUID REFERENCES schools(id) ON DELETE CASCADE,
    role          TEXT NOT NULL CHECK (role IN ('admin', 'school_admin', 'teacher', 'student')),
    display_name  TEXT NOT NULL,
    email         TEXT UNIQUE,
    password_hash TEXT, -- teachers/admins only; students are passwordless
    disabled      BOOLEAN NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE classes (
    id            TEXT PRIMARY KEY, -- random, non-guessable invite id
    school_id     UUID REFERENCES schools(id) ON DELETE CASCADE,
    teacher_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    code          TEXT NOT NULL UNIQUE,
    title         TEXT NOT NULL,
    subject       TEXT,
    description   TEXT,
    grade_level   TEXT,
    starts_at     TIMESTAMPTZ,
    ends_at       TIMESTAMPTZ,
    capacity      INT,
    active        BOOLEAN NOT NULL DEFAULT true,
    invite_revoked BOOLEAN NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_classes_school ON classes(school_id);
CREATE INDEX idx_classes_teacher ON classes(teacher_id);

CREATE TABLE class_members (
    class_id   TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
    guest_name TEXT, -- passwordless students join with a display name
    role       TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
    joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (class_id, user_id)
);

CREATE TABLE messages (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id   TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    sender_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    sender_name TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    body       TEXT NOT NULL,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_messages_class_time ON messages(class_id, created_at DESC);

CREATE TABLE attachments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id    TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    uploader_id UUID REFERENCES users(id) ON DELETE SET NULL,
    uploader_name TEXT NOT NULL,
    file_name   TEXT NOT NULL,
    mime_type   TEXT NOT NULL,
    size_bytes  BIGINT NOT NULL,
    storage_key TEXT NOT NULL, -- S3/MinIO object key, class-scoped prefix
    scan_status TEXT NOT NULL DEFAULT 'pending',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_attachments_class ON attachments(class_id);

CREATE TABLE speaking_requests (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id   TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    student_id UUID REFERENCES users(id) ON DELETE CASCADE,
    status     TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ
);

-- Audio rooms are ephemeral (LiveKit room per class); only metadata lives here.
CREATE TABLE audio_rooms (
    class_id   TEXT PRIMARY KEY REFERENCES classes(id) ON DELETE CASCADE,
    provider   TEXT NOT NULL DEFAULT 'livekit',
    room_name  TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
