package store

import (
	"database/sql"
	"fmt"
	"time"

	_ "modernc.org/sqlite"
)

// Store owns two SQLite handles: a multi-connection read pool and a
// single-connection write pool (the indexer and API handlers are the writers).
type Store struct {
	Read  *sql.DB
	Write *sql.DB
}

const schema = `
CREATE TABLE IF NOT EXISTS media (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  rel_path    TEXT    NOT NULL UNIQUE,
  folder      TEXT    NOT NULL DEFAULT '',
  type        TEXT    NOT NULL DEFAULT 'image',
  size        INTEGER NOT NULL DEFAULT 0,
  mtime       INTEGER NOT NULL DEFAULT 0,
  width       INTEGER NOT NULL DEFAULT 0,
  height      INTEGER NOT NULL DEFAULT 0,
  duration    REAL    NOT NULL DEFAULT 0,
  indexed_at  INTEGER NOT NULL DEFAULT 0,
  deleted     INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_media_folder  ON media(folder);
CREATE INDEX IF NOT EXISTS idx_media_indexed ON media(indexed_at);
CREATE INDEX IF NOT EXISTS idx_media_live    ON media(deleted, indexed_at);

CREATE TABLE IF NOT EXISTS path_rule (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  rel_path         TEXT    NOT NULL UNIQUE,
  visible          INTEGER NOT NULL DEFAULT 1,
  require_password INTEGER NOT NULL DEFAULT 0,
  password_hash    TEXT    NOT NULL DEFAULT '',
  inherit          INTEGER NOT NULL DEFAULT 1,
  updated_at       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS session (
  token        TEXT PRIMARY KEY,
  kind         TEXT    NOT NULL DEFAULT 'user',
  unlock_paths TEXT    NOT NULL DEFAULT '',
  gate         INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL DEFAULT 0,
  expires_at   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS favorite (
  media_id   INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS setting (
  key        TEXT PRIMARY KEY,
  value      TEXT    NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);
`

func dsn(path string) string {
	return fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)", path)
}

// Open prepares the database, applies the schema and returns the pool pair.
func Open(path string) (*Store, error) {
	write, err := sql.Open("sqlite", dsn(path))
	if err != nil {
		return nil, err
	}
	write.SetMaxOpenConns(1)
	write.SetMaxIdleConns(1)
	if _, err := write.Exec(schema); err != nil {
		write.Close()
		return nil, fmt.Errorf("schema: %w", err)
	}
	// Older databases predate the site gate: keep them usable by adding the
	// column in place instead of demanding a fresh volume.
	if err := ensureColumn(write, "session", "gate", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		write.Close()
		return nil, err
	}

	read, err := sql.Open("sqlite", dsn(path))
	if err != nil {
		write.Close()
		return nil, err
	}
	read.SetMaxOpenConns(10)
	read.SetMaxIdleConns(10)

	return &Store{Read: read, Write: write}, nil
}

func (s *Store) Close() {
	if s.Read != nil {
		s.Read.Close()
	}
	if s.Write != nil {
		s.Write.Close()
	}
}

// ensureColumn adds a column when an existing table was created without it.
func ensureColumn(db *sql.DB, table, column, decl string) error {
	rows, err := db.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		return fmt.Errorf("table_info %s: %w", table, err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			cid     int
			name    string
			ctype   string
			notnull int
			dflt    sql.NullString
			pk      int
		)
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return err
		}
		if name == column {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if _, err := db.Exec(fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s", table, column, decl)); err != nil {
		return fmt.Errorf("add column %s.%s: %w", table, column, err)
	}
	return nil
}

// Now returns the unix timestamp used for every time column.
func Now() int64 { return time.Now().Unix() }
