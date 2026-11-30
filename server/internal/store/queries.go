package store

import (
	"database/sql"
	"errors"
	"sort"
	"strconv"
	"strings"
)

// Media is one indexed file.
type Media struct {
	ID        int64   `json:"id"`
	Path      string  `json:"path"`
	Folder    string  `json:"folder"`
	Type      string  `json:"type"`
	W         int     `json:"w"`
	H         int     `json:"h"`
	Duration  float64 `json:"duration,omitempty"`
	Size      int64   `json:"size"`
	Mtime     int64   `json:"mtime"`
	IndexedAt int64   `json:"indexedAt"`
	Favorite  bool    `json:"fav"`
}

const mediaCols = `m.id, m.rel_path, m.folder, m.type, m.width, m.height, m.duration, m.size, m.mtime, m.indexed_at,
       EXISTS(SELECT 1 FROM favorite f WHERE f.media_id = m.id)`

func scanMedia(rows interface{ Scan(...any) error }) (Media, error) {
	var m Media
	err := rows.Scan(&m.ID, &m.Path, &m.Folder, &m.Type, &m.W, &m.H, &m.Duration, &m.Size, &m.Mtime, &m.IndexedAt, &m.Favorite)
	return m, err
}

// favClause restricts a feed batch to media that is currently favorited.
const favClause = ` AND EXISTS(SELECT 1 FROM favorite f WHERE f.media_id = m.id)`

func scopeClause(scopeFolder string) (string, []any) {
	scopeFolder = strings.Trim(scopeFolder, "/")
	if scopeFolder == "" {
		return "", nil
	}
	return " AND (m.rel_path = ? OR m.rel_path LIKE ?)", []any{scopeFolder, scopeFolder + "/%"}
}

// FeedBatchName returns a batch ordered by rel_path, starting strictly after afterPath.
// beforeIndexed pins the session snapshot so freshly indexed files never jump the queue.
func (s *Store) FeedBatchName(scopeFolder string, beforeIndexed int64, afterPath string, favOnly bool, limit int) ([]Media, error) {
	clause, args := scopeClause(scopeFolder)
	if favOnly {
		clause += favClause
	}
	q := `SELECT ` + mediaCols + ` FROM media m
	      WHERE m.deleted = 0 AND m.indexed_at IS NOT NULL AND m.indexed_at > 0 AND m.indexed_at < ?` + clause
	all := []any{beforeIndexed}
	all = append(all, args...)
	if afterPath != "" {
		q += ` AND m.rel_path > ?`
		all = append(all, afterPath)
	}
	q += ` ORDER BY m.rel_path ASC LIMIT ?`
	all = append(all, limit)

	rows, err := s.Read.Query(q, all...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Media
	for rows.Next() {
		m, err := scanMedia(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// RandomRank is the integer LCG hash used for stable random ordering.
func RandomRank(id, seed int64) int64 {
	return (id*1103515245 + seed) & 0x7FFFFFFF
}

func (s *Store) FeedBatchRandom(scopeFolder string, beforeIndexed, seed, afterRank, afterID int64, favOnly bool, limit int) ([]Media, error) {
	clause, args := scopeClause(scopeFolder)
	if favOnly {
		clause += favClause
	}
	rank := `((m.id * 1103515245 + ?) & 0x7FFFFFFF)`
	q := `SELECT ` + mediaCols + ` FROM media m
	      WHERE m.deleted = 0 AND m.indexed_at IS NOT NULL AND m.indexed_at > 0 AND m.indexed_at < ?` + clause
	all := []any{beforeIndexed}
	all = append(all, args...)
	if afterID > 0 {
		q += ` AND (` + rank + ` > ? OR (` + rank + ` = ? AND m.id > ?))`
		all = append(all, seed, afterRank, seed, afterRank, afterID)
	}
	q += ` ORDER BY ` + rank + ` ASC, m.id ASC LIMIT ?`
	all = append(all, seed, limit)

	rows, err := s.Read.Query(q, all...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Media
	for rows.Next() {
		m, err := scanMedia(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) MediaByID(id int64) (Media, error) {
	row := s.Read.QueryRow(`SELECT `+mediaCols+` FROM media m WHERE m.id = ? AND m.deleted = 0`, id)
	return scanMedia(row)
}

// FolderCount is one directory with its direct media count.
type FolderCount struct {
	Path  string `json:"path"`
	Count int    `json:"count"`
}

func (s *Store) Folders() ([]FolderCount, error) {
	rows, err := s.Read.Query(`SELECT folder, COUNT(*) FROM media WHERE deleted = 0 AND indexed_at > 0 GROUP BY folder`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []FolderCount
	for rows.Next() {
		var f FolderCount
		if err := rows.Scan(&f.Path, &f.Count); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// Stats is the admin dashboard payload.
type Stats struct {
	Media      int `json:"media"`
	Folders    int `json:"folders"`
	Favorites  int `json:"favorites"`
	Deleted    int `json:"deleted"`
	IndexedAll int `json:"indexed"`
}

func (s *Store) Stats() (Stats, error) {
	var st Stats
	err := s.Read.QueryRow(`SELECT
		COALESCE(SUM(CASE WHEN deleted = 0 AND indexed_at > 0 THEN 1 ELSE 0 END), 0),
		COALESCE(SUM(CASE WHEN deleted = 1 THEN 1 ELSE 0 END), 0),
		COUNT(*)
		FROM media`).Scan(&st.Media, &st.Deleted, &st.IndexedAll)
	if err != nil {
		return st, err
	}
	_ = s.Read.QueryRow(`SELECT COUNT(DISTINCT folder) FROM media WHERE deleted = 0`).Scan(&st.Folders)
	_ = s.Read.QueryRow(`SELECT COUNT(*) FROM favorite`).Scan(&st.Favorites)
	return st, nil
}

/* ---------- favorites ---------- */

func (s *Store) SetFavorite(mediaID int64, on bool) error {
	if on {
		_, err := s.Write.Exec(`INSERT OR IGNORE INTO favorite(media_id, created_at) VALUES(?, ?)`, mediaID, Now())
		return err
	}
	_, err := s.Write.Exec(`DELETE FROM favorite WHERE media_id = ?`, mediaID)
	return err
}

func (s *Store) Favorites(limit int) ([]Media, error) {
	rows, err := s.Read.Query(`SELECT `+mediaCols+` FROM media m
		JOIN favorite f ON f.media_id = m.id
		WHERE m.deleted = 0 ORDER BY f.created_at DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Media
	for rows.Next() {
		m, err := scanMedia(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

/* ---------- path rules ---------- */

func (s *Store) Rules() ([]Rule, error) {
	rows, err := s.Read.Query(`SELECT rel_path, visible, require_password, password_hash, inherit, updated_at FROM path_rule ORDER BY rel_path`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Rule
	for rows.Next() {
		var r Rule
		var vis, req, inh int
		if err := rows.Scan(&r.RelPath, &vis, &req, &r.PasswordHash, &inh, &r.UpdatedAt); err != nil {
			return nil, err
		}
		r.Visible, r.RequirePassword, r.Inherit = vis != 0, req != 0, inh != 0
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) RuleFor(relPath string) (Rule, bool, error) {
	var r Rule
	var vis, req, inh int
	row := s.Read.QueryRow(`SELECT rel_path, visible, require_password, password_hash, inherit, updated_at FROM path_rule WHERE rel_path = ?`, relPath)
	err := row.Scan(&r.RelPath, &vis, &req, &r.PasswordHash, &inh, &r.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return r, false, nil
	}
	if err != nil {
		return r, false, err
	}
	r.Visible, r.RequirePassword, r.Inherit = vis != 0, req != 0, inh != 0
	return r, true, nil
}

func (s *Store) UpsertRule(r Rule) error {
	_, err := s.Write.Exec(`INSERT INTO path_rule(rel_path, visible, require_password, password_hash, inherit, updated_at)
		VALUES(?, ?, ?, ?, ?, ?)
		ON CONFLICT(rel_path) DO UPDATE SET
		  visible = excluded.visible,
		  require_password = excluded.require_password,
		  password_hash = excluded.password_hash,
		  inherit = excluded.inherit,
		  updated_at = excluded.updated_at`,
		r.RelPath, b2i(r.Visible), b2i(r.RequirePassword), r.PasswordHash, b2i(r.Inherit), Now())
	return err
}

func (s *Store) DeleteRule(relPath string) error {
	_, err := s.Write.Exec(`DELETE FROM path_rule WHERE rel_path = ?`, relPath)
	return err
}

/* ---------- sessions ---------- */

type Session struct {
	Token   string
	Kind    string
	Unlocks []string
	// Gate reports whether this session already cleared the site password.
	Gate    bool
	Expires int64
}

func (s *Store) CreateSession(kind string, ttl int64) (Session, error) {
	token := randToken()
	now := Now()
	_, err := s.Write.Exec(`INSERT INTO session(token, kind, unlock_paths, created_at, expires_at) VALUES(?, ?, '', ?, ?)`,
		token, kind, now, now+ttl)
	if err != nil {
		return Session{}, err
	}
	return Session{Token: token, Kind: kind, Expires: now + ttl}, nil
}

func (s *Store) GetSession(token string) (Session, bool) {
	if token == "" {
		return Session{}, false
	}
	var sess Session
	var unlocks string
	var gate int
	err := s.Read.QueryRow(`SELECT token, kind, unlock_paths, gate, expires_at FROM session WHERE token = ?`, token).
		Scan(&sess.Token, &sess.Kind, &unlocks, &gate, &sess.Expires)
	if err != nil {
		return Session{}, false
	}
	if sess.Expires < Now() {
		s.DeleteSession(token)
		return Session{}, false
	}
	sess.Gate = gate != 0
	for _, p := range strings.Split(unlocks, "\n") {
		if p != "" {
			sess.Unlocks = append(sess.Unlocks, p)
		}
	}
	return sess, true
}

func (s *Store) AddUnlock(token, relPath string) error {
	sess, ok := s.GetSession(token)
	if !ok {
		return errors.New("no session")
	}
	relPath = strings.Trim(relPath, "/")
	for _, p := range sess.Unlocks {
		if p == relPath {
			return nil
		}
	}
	sess.Unlocks = append(sess.Unlocks, relPath)
	_, err := s.Write.Exec(`UPDATE session SET unlock_paths = ? WHERE token = ?`, strings.Join(sess.Unlocks, "\n"), token)
	return err
}

func (s *Store) SetSessionKind(token, kind string) error {
	_, err := s.Write.Exec(`UPDATE session SET kind = ? WHERE token = ?`, kind, token)
	return err
}

// PassGate marks the session as having cleared the site access password.
func (s *Store) PassGate(token string) error {
	_, err := s.Write.Exec(`UPDATE session SET gate = 1 WHERE token = ?`, token)
	return err
}

func (s *Store) DeleteSession(token string) {
	if token == "" {
		return
	}
	_, _ = s.Write.Exec(`DELETE FROM session WHERE token = ?`, token)
}

/* ---------- helpers ---------- */

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// SortFolders returns folder paths sorted naturally.
func SortFolders(fs []string) {
	sort.Slice(fs, func(i, j int) bool { return naturalLess(fs[i], fs[j]) })
}

func naturalLess(a, b string) bool { return NaturalKey(a) < NaturalKey(b) }

// NaturalKey zero-pads digit runs so "2" sorts before "10".
func NaturalKey(s string) string {
	var b strings.Builder
	i := 0
	for i < len(s) {
		if s[i] >= '0' && s[i] <= '9' {
			j := i
			for j < len(s) && s[j] >= '0' && s[j] <= '9' {
				j++
			}
			n, _ := strconv.Atoi(s[i:j])
			b.WriteString(strconv.Itoa(1000000 + n))
			i = j
			continue
		}
		b.WriteByte(s[i])
		i++
	}
	return b.String()
}
