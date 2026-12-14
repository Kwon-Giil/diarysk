CREATE TABLE IF NOT EXISTS user_recovery_keys (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  key_lookup_hmac TEXT NOT NULL UNIQUE,
  key_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE user_recovery_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_recovery_keys FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_recovery_keys_self ON user_recovery_keys;
CREATE POLICY user_recovery_keys_self ON user_recovery_keys
  USING (
    user_id = nullif(current_setting('app.current_user_id', true), '')
    OR current_setting('app.recovery_lookup', true) = 'on'
  )
  WITH CHECK (
    user_id = nullif(current_setting('app.current_user_id', true), '')
    OR current_setting('app.recovery_lookup', true) = 'on'
  );
