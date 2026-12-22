-- One row per day. Times are minutes after midnight, UK clock time.
-- An Isha after midnight is stored past 1440 so that it still belongs to its day.
CREATE TABLE days (
  date TEXT PRIMARY KEY CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  fajr INTEGER NOT NULL,
  sunrise INTEGER NOT NULL,
  dhuhr INTEGER NOT NULL,
  asr INTEGER NOT NULL,
  maghrib INTEGER NOT NULL,
  isha INTEGER NOT NULL,
  fajr_jamaat INTEGER,
  dhuhr_jamaat INTEGER,
  asr_jamaat INTEGER,
  maghrib_jamaat INTEGER,
  isha_jamaat INTEGER,
  jumuah INTEGER
) WITHOUT ROWID;

-- Every import or hand edit, with the days as they were before, so it can be undone.
CREATE TABLE changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  who TEXT NOT NULL,
  what TEXT NOT NULL,
  added INTEGER NOT NULL,
  changed INTEGER NOT NULL,
  before TEXT NOT NULL,
  undone_at TEXT
);

CREATE TABLE notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tv TEXT NOT NULL DEFAULT '',
  sky TEXT NOT NULL DEFAULT 'day' CHECK (sky IN ('dawn', 'day', 'sunset', 'night')),
  show_from TEXT,
  show_until TEXT
);

-- Single rows of JSON: 'site' holds the mosque details, 'version' counts every
-- change so that open pages and TVs know when to update.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

INSERT INTO settings (key, value) VALUES ('version', '1');
