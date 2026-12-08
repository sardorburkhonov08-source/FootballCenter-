-- 031: 🧩 Kombo (egasi talabi bilan, faqat Premium): futbol buyumlarini uchtadan qatorga tizish, 60 soniya.
-- Server seed beradi; o'yinchi yurishlarini yuboradi, natija serverda public/app/combo-engine.js bilan qayta hisoblanadi.
-- Ochko → points: settings.combo_score_per_point, bir o'yinda ko'pi bilan combo_max_points; kuniga combo_daily_games ta.
CREATE TABLE IF NOT EXISTS combo_games (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished')),
  seed         TEXT NOT NULL,
  score        INTEGER,
  detail       JSONB,
  points       INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_combo_user ON combo_games (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_combo_active ON combo_games (user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_combo_finished ON combo_games (finished_at) WHERE status = 'finished';

ALTER TABLE users ADD COLUMN IF NOT EXISTS points_combo INTEGER NOT NULL DEFAULT 0;
