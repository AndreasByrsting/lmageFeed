package store

// IndexEntry is the minimal state needed to decide whether a file changed.
type IndexEntry struct {
	ID        int64
	Size      int64
	Mtime     int64
	IndexedAt int64
	Deleted   bool
}

// MediaRecord is a row produced by the scanner.
type MediaRecord struct {
	RelPath  string
	Folder   string
	Type     string
	Size     int64
	Mtime    int64
	Width    int
	Height   int
	Duration float64
}

// IndexSnapshot loads every known path keyed by rel_path.
func (s *Store) IndexSnapshot() (map[string]IndexEntry, error) {
	rows, err := s.Read.Query(`SELECT id, rel_path, size, mtime, indexed_at, deleted FROM media`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]IndexEntry, 1024)
	for rows.Next() {
		var e IndexEntry
		var p string
		var del int
		if err := rows.Scan(&e.ID, &p, &e.Size, &e.Mtime, &e.IndexedAt, &del); err != nil {
			return nil, err
		}
		e.Deleted = del != 0
		out[p] = e
	}
	return out, rows.Err()
}

// CountLive returns how many rows a visitor can currently see. The indexer uses
// it as the initial total so progress has a denominator from the first tick.
func (s *Store) CountLive() (int, error) {
	var n int
	err := s.Read.QueryRow(`SELECT COUNT(*) FROM media WHERE deleted = 0 AND indexed_at > 0`).Scan(&n)
	return n, err
}

// UpsertBatch writes a batch of scanned records in one transaction so the
// indexer stays the single writer and never blocks readers for long.
func (s *Store) UpsertBatch(recs []MediaRecord) error {
	if len(recs) == 0 {
		return nil
	}
	tx, err := s.Write.Begin()
	if err != nil {
		return err
	}
	stmt, err := tx.Prepare(`INSERT INTO media(rel_path, folder, type, size, mtime, width, height, duration, indexed_at, deleted, created_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
		ON CONFLICT(rel_path) DO UPDATE SET
		  folder = excluded.folder,
		  type = excluded.type,
		  size = excluded.size,
		  mtime = excluded.mtime,
		  width = excluded.width,
		  height = excluded.height,
		  duration = excluded.duration,
		  indexed_at = excluded.indexed_at,
		  deleted = 0`)
	if err != nil {
		tx.Rollback()
		return err
	}
	defer stmt.Close()

	now := Now()
	for _, r := range recs {
		if _, err := stmt.Exec(r.RelPath, r.Folder, r.Type, r.Size, r.Mtime, r.Width, r.Height, r.Duration, now, now); err != nil {
			tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

// MarkDeleted flags rows whose files vanished from disk.
func (s *Store) MarkDeleted(ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	tx, err := s.Write.Begin()
	if err != nil {
		return err
	}
	stmt, err := tx.Prepare(`UPDATE media SET deleted = 1 WHERE id = ?`)
	if err != nil {
		tx.Rollback()
		return err
	}
	defer stmt.Close()
	for _, id := range ids {
		if _, err := stmt.Exec(id); err != nil {
			tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}
