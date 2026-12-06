-- CSDL off-chain (PostgreSQL) cho DocGuard Chain. Nguồn sự thật là sổ cái Fabric;
-- các bảng dưới đây là "read model" có thể dựng lại hoàn toàn từ sổ cái (POST /api/admin/resync).
-- Riêng bảng users là dữ liệu ứng dụng, không nằm trên sổ cái.

CREATE TABLE IF NOT EXISTS users (
  user_id        BIGSERIAL PRIMARY KEY,
  username       VARCHAR(50)  NOT NULL UNIQUE,
  password_hash  TEXT         NOT NULL,
  full_name      VARCHAR(100) NOT NULL,
  role           VARCHAR(10)  NOT NULL CHECK (role IN ('ADMIN', 'AUDITOR')),
  active         BOOLEAN      NOT NULL DEFAULT TRUE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS monitored_directories (
  dir_id                   VARCHAR(16)  PRIMARY KEY,
  name                     VARCHAR(100) NOT NULL,
  path                     TEXT         NOT NULL,
  scan_cron                VARCHAR(64)  NOT NULL,
  enabled                  BOOLEAN      NOT NULL DEFAULT TRUE,
  exclude_patterns         JSONB        NOT NULL,
  active_baseline_version  INTEGER,
  latest_baseline_version  INTEGER      NOT NULL DEFAULT 0,
  created_by               JSONB        NOT NULL,
  created_at               TIMESTAMPTZ  NOT NULL,
  updated_at               TIMESTAMPTZ  NOT NULL
);

CREATE TABLE IF NOT EXISTS baselines (
  dir_id         VARCHAR(16) NOT NULL REFERENCES monitored_directories(dir_id) ON DELETE CASCADE,
  version        INTEGER     NOT NULL,
  status         VARCHAR(12) NOT NULL CHECK (status IN ('DRAFT', 'PROPOSED', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
  ft_hash        CHAR(64)    NOT NULL,
  mt_hash        CHAR(64)    NOT NULL,
  file_count     INTEGER     NOT NULL,
  total_bytes    BIGINT      NOT NULL,
  chunk_size     INTEGER     NOT NULL,
  chunk_count    INTEGER     NOT NULL,
  proposed_by    JSONB       NOT NULL,
  proposed_at    TIMESTAMPTZ NOT NULL,
  decided_by     JSONB,
  decided_at     TIMESTAMPTZ,
  decision_note  TEXT,
  tx_id          VARCHAR(80),
  PRIMARY KEY (dir_id, version)
);

CREATE TABLE IF NOT EXISTS scan_runs (
  scan_id               VARCHAR(48) PRIMARY KEY,
  dir_id                VARCHAR(16) NOT NULL REFERENCES monitored_directories(dir_id) ON DELETE CASCADE,
  baseline_version      INTEGER     NOT NULL,
  started_at            TIMESTAMPTZ NOT NULL,
  finished_at           TIMESTAMPTZ NOT NULL,
  duration_ms           INTEGER     NOT NULL,
  files_scanned         INTEGER     NOT NULL,
  ft_hash               CHAR(64)    NOT NULL,
  mt_hash               CHAR(64)    NOT NULL,
  verdict               VARCHAR(10) NOT NULL CHECK (verdict IN ('CLEAN', 'TAMPERED')),
  summary               JSONB       NOT NULL,
  findings_chunk_count  INTEGER     NOT NULL DEFAULT 0,
  scanner_id            VARCHAR(50) NOT NULL,
  incident_id           VARCHAR(64),
  tx_id                 VARCHAR(80)
);

CREATE TABLE IF NOT EXISTS scan_findings (
  finding_id       BIGSERIAL PRIMARY KEY,
  scan_id          VARCHAR(48)  NOT NULL REFERENCES scan_runs(scan_id) ON DELETE CASCADE,
  seq              INTEGER      NOT NULL,
  path             TEXT         NOT NULL,
  type             VARCHAR(12)  NOT NULL CHECK (type IN ('MODIFIED', 'TIMESTOMPED', 'ADDED', 'DELETED')),
  severity         VARCHAR(10)  NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  expected         JSONB,
  actual           JSONB,
  mtime_forged     BOOLEAN      NOT NULL DEFAULT FALSE,
  mtime_direction  VARCHAR(10),
  UNIQUE (scan_id, seq)
);

CREATE TABLE IF NOT EXISTS incidents (
  incident_id      VARCHAR(64) PRIMARY KEY,
  scan_id          VARCHAR(48) NOT NULL,
  dir_id           VARCHAR(16) NOT NULL REFERENCES monitored_directories(dir_id) ON DELETE CASCADE,
  severity         VARCHAR(10) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status           VARCHAR(12) NOT NULL CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED')),
  finding_count    INTEGER     NOT NULL,
  opened_at        TIMESTAMPTZ NOT NULL,
  ack_by           JSONB,
  ack_at           TIMESTAMPTZ,
  resolved_by      JSONB,
  resolved_at      TIMESTAMPTZ,
  resolution_note  TEXT,
  closed_by        JSONB,
  closed_at        TIMESTAMPTZ,
  close_note       TEXT
);

CREATE TABLE IF NOT EXISTS ledger_events (
  event_id      BIGSERIAL PRIMARY KEY,
  block_number  BIGINT       NOT NULL,
  tx_id         VARCHAR(80)  NOT NULL,
  event_name    VARCHAR(40)  NOT NULL,
  ledger_key    VARCHAR(160) NOT NULL,
  tx_timestamp  TIMESTAMPTZ  NOT NULL,
  actor         JSONB,
  payload       JSONB        NOT NULL,
  app_user      VARCHAR(50),
  UNIQUE (tx_id, event_name, ledger_key)
);

CREATE INDEX IF NOT EXISTS idx_scan_runs_dir_started ON scan_runs (dir_id, started_at);
CREATE INDEX IF NOT EXISTS idx_findings_scan ON scan_findings (scan_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents (status, opened_at);
CREATE INDEX IF NOT EXISTS idx_events_block ON ledger_events (block_number);
CREATE INDEX IF NOT EXISTS idx_events_key ON ledger_events (ledger_key);
