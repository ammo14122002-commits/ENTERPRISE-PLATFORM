-- Phase 2: Database-backed Authorization Schema
-- Migration 002: Credentials and one-time token persistence for auth-service
-- Run against the 'enterprise' database on the test PostgreSQL instance.
-- Forward-only migration: creates new tables, does not modify existing ones.

-- ============================================================
-- Credentials table (password authentication, replaces in-memory store)
-- Stores password hash, salt, email verification state, and failed-attempt tracking.
-- ============================================================
CREATE TABLE IF NOT EXISTS credentials (
    user_id           VARCHAR(255) PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    username          VARCHAR(255) NOT NULL UNIQUE,
    password_hash     VARCHAR(500) NOT NULL,
    salt              VARCHAR(500) NOT NULL,
    role              VARCHAR(100) NOT NULL DEFAULT 'Customer',
    status            VARCHAR(50) NOT NULL DEFAULT 'pending',
    email             VARCHAR(500),
    email_verified    BOOLEAN NOT NULL DEFAULT FALSE,
    failed_attempts   INTEGER NOT NULL DEFAULT 0,
    locked_until      TIMESTAMPTZ,
    credential_version INTEGER NOT NULL DEFAULT 1,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_credentials_username ON credentials(username);
CREATE INDEX IF NOT EXISTS idx_credentials_user_id ON credentials(user_id);

-- ============================================================
-- One-time tokens table (password reset / email verification)
-- Replaces in-memory resetTokens and verifyTokens Maps.
-- ============================================================
CREATE TABLE IF NOT EXISTS one_time_tokens (
    token_hash   VARCHAR(64) PRIMARY KEY,
    user_id      VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type         VARCHAR(20) NOT NULL, -- 'verify' | 'reset'
    used         BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at   TIMESTAMPTZ NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_one_time_tokens_user_id ON one_time_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_one_time_tokens_type ON one_time_tokens(type);
CREATE INDEX IF NOT EXISTS idx_one_time_tokens_expires_at ON one_time_tokens(expires_at);
