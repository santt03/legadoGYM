-- Esquema de Legado Gym para Cloudflare D1 (SQLite).
-- Equivalente a server/schema.sql, pero con tipos y sintaxis de SQLite.
-- Aplicar con: wrangler d1 execute <db> --remote --file=server/schema.sqlite.sql

CREATE TABLE IF NOT EXISTS gyms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  logo_data_url TEXT,
  default_membership_months INTEGER NOT NULL DEFAULT 1 CHECK (default_membership_months IN (1, 3, 6, 12)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  email TEXT UNIQUE,
  username TEXT,
  password_hash TEXT,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'TRAINER')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique_idx ON users (lower(username));

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS admin_sessions_expires_idx ON admin_sessions (expires_at);

-- Bloqueo de fuerza bruta en el login. Vive en la base y no en memoria del
-- proceso, porque en Cloudflare Workers cada isolate es efímero y por región.
CREATE TABLE IF NOT EXISTS login_attempts (
  username TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  blocked_until TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS login_attempts_blocked_until_idx ON login_attempts (blocked_until);

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  dni TEXT,
  phone TEXT NOT NULL,
  birth_date TEXT,
  weight_kg REAL,
  objective TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  inactive INTEGER NOT NULL DEFAULT 0 CHECK (inactive IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CONSTRAINT valid_period CHECK (end_date >= start_date),
  CONSTRAINT valid_weight CHECK (weight_kg IS NULL OR weight_kg > 0),
  CONSTRAINT members_dni_format CHECK (dni IS NULL OR (length(dni) BETWEEN 7 AND 8 AND dni NOT GLOB '*[^0-9]*'))
);
CREATE INDEX IF NOT EXISTS members_gym_name_idx ON members (gym_id, last_name, first_name);
CREATE INDEX IF NOT EXISTS members_gym_end_date_idx ON members (gym_id, end_date);
CREATE UNIQUE INDEX IF NOT EXISTS members_gym_dni_idx ON members (gym_id, dni) WHERE dni IS NOT NULL;

CREATE TABLE IF NOT EXISTS exercises (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  name TEXT NOT NULL,
  muscle_group TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (gym_id, name)
);

CREATE TABLE IF NOT EXISTS muscle_groups (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80 AND name NOT LIKE '%,%')
);
CREATE UNIQUE INDEX IF NOT EXISTS muscle_groups_gym_name_idx ON muscle_groups (gym_id, lower(name));

CREATE TABLE IF NOT EXISTS training_plans (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS training_plans_member_idx ON training_plans (gym_id, member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS training_weeks (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
  week_number INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 12),
  UNIQUE (plan_id, week_number)
);

CREATE TABLE IF NOT EXISTS training_days (
  id TEXT PRIMARY KEY,
  week_id TEXT NOT NULL REFERENCES training_weeks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  muscle_group TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL CHECK (position >= 0),
  UNIQUE (week_id, position)
);

CREATE TABLE IF NOT EXISTS workout_exercises (
  id TEXT PRIMARY KEY,
  day_id TEXT NOT NULL REFERENCES training_days(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL CHECK (position >= 0),
  sets INTEGER NOT NULL CHECK (sets > 0),
  reps TEXT NOT NULL,
  load TEXT NOT NULL DEFAULT '',
  rest_seconds INTEGER CHECK (rest_seconds IS NULL OR rest_seconds >= 0),
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE (day_id, position)
);

CREATE TABLE IF NOT EXISTS food_groups (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (gym_id, name)
);

CREATE TABLE IF NOT EXISTS foods (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  group_id TEXT REFERENCES food_groups(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  calories REAL NOT NULL DEFAULT 0 CHECK (calories >= 0),
  protein REAL NOT NULL DEFAULT 0 CHECK (protein >= 0),
  carbs REAL NOT NULL DEFAULT 0 CHECK (carbs >= 0),
  fat REAL NOT NULL DEFAULT 0 CHECK (fat >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (gym_id, name)
);
CREATE INDEX IF NOT EXISTS foods_gym_name_idx ON foods (gym_id, lower(name));

CREATE TABLE IF NOT EXISTS diets (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL REFERENCES gyms(id),
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS diets_member_idx ON diets (gym_id, member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS diet_weeks (
  id TEXT PRIMARY KEY,
  diet_id TEXT NOT NULL REFERENCES diets(id) ON DELETE CASCADE,
  week_number INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 12),
  UNIQUE (diet_id, week_number)
);

CREATE TABLE IF NOT EXISTS diet_days (
  id TEXT PRIMARY KEY,
  week_id TEXT NOT NULL REFERENCES diet_weeks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  UNIQUE (week_id, position)
);

CREATE TABLE IF NOT EXISTS diet_meals (
  id TEXT PRIMARY KEY,
  day_id TEXT NOT NULL REFERENCES diet_days(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  UNIQUE (day_id, position)
);

CREATE TABLE IF NOT EXISTS diet_items (
  id TEXT PRIMARY KEY,
  meal_id TEXT NOT NULL REFERENCES diet_meals(id) ON DELETE CASCADE,
  food_id TEXT NOT NULL REFERENCES foods(id) ON DELETE RESTRICT,
  quantity TEXT NOT NULL DEFAULT '',
  grams REAL CHECK (grams IS NULL OR grams > 0),
  notes TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL CHECK (position >= 0),
  UNIQUE (meal_id, position)
);
