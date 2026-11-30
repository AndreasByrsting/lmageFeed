package store

import (
	"database/sql"
	"errors"
)

// Gate is the optional site-wide access password. When enabled, every visitor
// has to enter it once; the pass lives in the session row.
type Gate struct {
	Enabled   bool
	Hash      string
	UpdatedAt int64
}

const (
	settingGateHash = "gate.hash"
	settingGateAt   = "gate.updated"
)

// Gate reads the current site password. A missing row means the library is open.
func (s *Store) Gate() (Gate, error) {
	var hash string
	var at int64
	err := s.Read.QueryRow(`SELECT value, updated_at FROM setting WHERE key = ?`, settingGateHash).
		Scan(&hash, &at)
	if errors.Is(err, sql.ErrNoRows) {
		return Gate{}, nil
	}
	if err != nil {
		return Gate{}, err
	}
	return Gate{Enabled: hash != "", Hash: hash, UpdatedAt: at}, nil
}

// SetGate installs (or replaces) the site password and revokes every pass that
// visitors already hold, so a change takes effect immediately everywhere.
func (s *Store) SetGate(hash string) error {
	now := Now()
	tx, err := s.Write.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	for _, row := range []struct {
		key   string
		value string
	}{{settingGateHash, hash}, {settingGateAt, "1"}} {
		if _, err := tx.Exec(
			`INSERT INTO setting(key, value, updated_at) VALUES(?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
			row.key, row.value, now,
		); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`UPDATE session SET gate = 0`); err != nil {
		return err
	}
	return tx.Commit()
}

// ClearGate removes the site password and opens the library again.
func (s *Store) ClearGate() error {
	tx, err := s.Write.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.Exec(`DELETE FROM setting WHERE key IN (?, ?)`, settingGateHash, settingGateAt); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE session SET gate = 0`); err != nil {
		return err
	}
	return tx.Commit()
}
