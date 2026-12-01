package store

import "strconv"

// DefaultCron walks the library once a day at 01:00, when nobody is browsing.
const DefaultCron = "0 1 * * *"

// Schedule is the recurring full scan policy configured from the console.
type Schedule struct {
	Cron    string
	Enabled bool
	LastRun int64
}

const (
	settingScanCron    = "scan.cron"
	settingScanEnabled = "scan.enabled"
	settingScanLastRun = "scan.lastRun"
)

// Schedule reads the persisted cron policy, falling back to the defaults when
// the admin never touched it.
func (s *Store) Schedule() (Schedule, error) {
	out := Schedule{Cron: DefaultCron, Enabled: true}

	rows, err := s.Read.Query(
		`SELECT key, value FROM setting WHERE key IN (?, ?, ?)`,
		settingScanCron, settingScanEnabled, settingScanLastRun,
	)
	if err != nil {
		return out, err
	}
	defer rows.Close()

	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return out, err
		}
		switch k {
		case settingScanCron:
			if v != "" {
				out.Cron = v
			}
		case settingScanEnabled:
			out.Enabled = v != "0"
		case settingScanLastRun:
			if n, err := strconv.ParseInt(v, 10, 64); err == nil {
				out.LastRun = n
			}
		}
	}
	return out, rows.Err()
}

// SetSchedule stores a validated cron expression together with its switch.
func (s *Store) SetSchedule(cron string, enabled bool) error {
	now := Now()
	flag := "0"
	if enabled {
		flag = "1"
	}
	tx, err := s.Write.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	for _, row := range []struct{ key, value string }{
		{settingScanCron, cron},
		{settingScanEnabled, flag},
	} {
		if _, err := tx.Exec(
			`INSERT INTO setting(key, value, updated_at) VALUES(?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
			row.key, row.value, now,
		); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// TouchScanRun records when the scheduler last kicked off a scan.
func (s *Store) TouchScanRun(at int64) error {
	_, err := s.Write.Exec(
		`INSERT INTO setting(key, value, updated_at) VALUES(?, ?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
		settingScanLastRun, strconv.FormatInt(at, 10), at,
	)
	return err
}
