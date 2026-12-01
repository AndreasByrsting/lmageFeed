package api

import (
	"net/http"
	"path"
	"sort"
	"strconv"
	"strings"
	"time"

	"imagefeed/internal/indexer"
	"imagefeed/internal/store"
)

type feedItem struct {
	ID        int64   `json:"id"`
	Path      string  `json:"path"`
	Name      string  `json:"name"`
	Folder    string  `json:"folder"`
	Type      string  `json:"type"`
	W         int     `json:"w"`
	H         int     `json:"h"`
	Duration  float64 `json:"duration,omitempty"`
	Mtime     int64   `json:"mtime"`
	IndexedAt int64   `json:"indexedAt"`
	Favorite  bool    `json:"fav"`
}

func toItem(m store.Media) feedItem {
	return feedItem{
		ID: m.ID, Path: m.Path, Name: path.Base(m.Path), Folder: m.Folder,
		Type: m.Type, W: m.W, H: m.H, Duration: m.Duration,
		Mtime: m.Mtime, IndexedAt: m.IndexedAt, Favorite: m.Favorite,
	}
}

// handleFeed serves the permission filtered, scoped and ordered browse list.
func (s *Server) handleFeed(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	scope := q.Get("scope")
	if scope != "folder" && scope != "fav" {
		scope = "all"
	}
	favOnly := scope == "fav"
	folder := ""
	if !favOnly {
		folder = libPath(q.Get("folder"))
	}
	order := q.Get("order")
	if order != "random" {
		order = "name"
	}
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 {
		limit = 30
	}
	if limit > 120 {
		limit = 120
	}
	seed, _ := strconv.ParseInt(q.Get("seed"), 10, 64)
	sessionStart, _ := strconv.ParseInt(q.Get("session_start"), 10, 64)
	now := time.Now().Unix()
	// Guard against a badly skewed client clock: outside a five minute window we
	// fall back to server time so the feed can never come back empty.
	if sessionStart <= 0 || sessionStart-now > 300 || now-sessionStart > 300 {
		sessionStart = now + 1
	}
	cursor := q.Get("cursor")

	rules := s.rules()
	unlocks := s.unlocksOf(r)

	if scope == "folder" && folder != "" {
		eff := rules.Effective(folder)
		if !eff.Visible {
			writeError(w, 404, "not_found", "文件夹不存在")
			return
		}
		if eff.NeedPassword && !store.Allowed(folder, eff, unlocks) {
			writeError(w, 401, "locked", "该文件夹需要密码")
			return
		}
	}

	var (
		items    = make([]feedItem, 0, limit)
		nextCursor string
		afterPath  string
		afterRank  int64
		afterID    int64
	)
	switch order {
	case "random":
		if parts := strings.SplitN(cursor, ":", 2); len(parts) == 2 && cursor != "" {
			afterRank, _ = strconv.ParseInt(parts[0], 10, 64)
			afterID, _ = strconv.ParseInt(parts[1], 10, 64)
		}
	default:
		afterPath = cursor
	}

	const batchSize = 240
	for pass := 0; pass < 40 && len(items) < limit; pass++ {
		var batch []store.Media
		var err error
		if order == "random" {
			batch, err = s.st.FeedBatchRandom(folder, sessionStart, seed, afterRank, afterID, favOnly, batchSize)
		} else {
			batch, err = s.st.FeedBatchName(folder, sessionStart, afterPath, favOnly, batchSize)
		}
		if err != nil {
			writeError(w, 500, "query", err.Error())
			return
		}
		if len(batch) == 0 {
			break
		}
		for _, m := range batch {
			eff := rules.Effective(m.Path)
			if !store.Allowed(m.Path, eff, unlocks) {
				continue
			}
			items = append(items, toItem(m))
			if len(items) >= limit {
				break
			}
		}
		last := batch[len(batch)-1]
		if order == "random" {
			afterRank, afterID = store.RandomRank(last.ID, seed), last.ID
		} else {
			afterPath = last.Path
		}
		if len(batch) < batchSize {
			break
		}
	}

	// warm previews for what the client is about to show
	for _, it := range items {
		s.thumbs.Lookup(it.ID, it.Mtime)
	}

	if len(items) > 0 {
		last := items[len(items)-1]
		if order == "random" {
			nextCursor = strconv.FormatInt(store.RandomRank(last.ID, seed), 10) + ":" + strconv.FormatInt(last.ID, 10)
		} else {
			nextCursor = last.Path
		}
	}

	status := s.ix.Status()
	stats, _ := s.st.Stats()
	total := stats.Media
	if favOnly {
		total = stats.Favorites
	}
	writeJSON(w, 200, map[string]any{
		"items":      items,
		"nextCursor": nextCursor,
		"hasMore":    len(items) == limit,
		"indexing":   status.State == "scanning" || stats.Media == 0,
		"indexState": status.State,
		"total":      total,
		"scope":      scope,
		"folder":     folder,
		"order":      order,
	})
}

type folderNode struct {
	Path     string `json:"path"`
	Name     string `json:"name"`
	Count    int    `json:"count"`
	Cover    int64  `json:"cover,omitempty"`
	Locked   bool   `json:"locked,omitempty"`
	Depth    int    `json:"depth"`
	Visible  bool   `json:"visible"`
	RulePath string `json:"rulePath,omitempty"`
}

// handleFolders returns the accessible folder tree for the folder bar.
func (s *Server) handleFolders(w http.ResponseWriter, r *http.Request) {
	counts, err := s.st.Folders()
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	rules := s.rules()
	unlocks := s.unlocksOf(r)

	direct := map[string]int{}
	all := map[string]bool{}
	for _, c := range counts {
		direct[c.Path] += c.Count
		p := c.Path
		for p != "" {
			all[p] = true
			i := strings.LastIndex(p, "/")
			if i < 0 {
				all[""] = true
				break
			}
			p = p[:i]
		}
	}
	covers := s.folderCovers()

	paths := make([]string, 0, len(all))
	for p := range all {
		if p == "" {
			continue
		}
		paths = append(paths, p)
	}
	sort.Slice(paths, func(i, j int) bool { return store.NaturalKey(paths[i]) < store.NaturalKey(paths[j]) })

	out := make([]folderNode, 0, len(paths))
	for _, p := range paths {
		eff := rules.Effective(p)
		if !eff.Visible {
			continue
		}
		locked := eff.NeedPassword && !store.Allowed(p, eff, unlocks)
		total := 0
		for d, n := range direct {
			if d == p || strings.HasPrefix(d, p+"/") {
				total += n
			}
		}
		node := folderNode{
			Path: p, Name: path.Base(p), Count: total, Depth: strings.Count(p, "/"),
			Locked: locked, Visible: true, RulePath: eff.RulePath,
		}
		if !locked {
			node.Cover = covers[p]
		}
		out = append(out, node)
	}
	stats, _ := s.st.Stats()
	writeJSON(w, 200, map[string]any{"folders": out, "favorites": stats.Favorites})
}

// folderCovers maps a folder to a representative media id for previews.
func (s *Server) folderCovers() map[string]int64 {
	out := map[string]int64{}
	rows, err := s.st.Read.Query(`SELECT folder, id FROM media WHERE deleted = 0 AND indexed_at > 0 ORDER BY folder, rel_path`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var f string
		var id int64
		if rows.Scan(&f, &id) == nil {
			if _, ok := out[f]; !ok {
				out[f] = id
			}
		}
	}
	return out
}

func (s *Server) handleIndexStatus(w http.ResponseWriter, r *http.Request) {
	st := s.ix.Status()
	stats, err := s.st.Stats()
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{
		"state":      st.State,
		"total":      st.Total,
		"scanned":    st.Scanned,
		"added":      st.Added,
		"updated":    st.Updated,
		"removed":    st.Removed,
		"errors":     st.Errors,
		"progressAt": st.ProgressAt,
		"idle":       idleSeconds(st),
		"startedAt":  st.StartedAt,
		"finishedAt": st.FinishedAt,
		"message":    st.Message,
		"indexing":   st.State == "scanning",
		"media":      stats.Media,
		"preload":    s.cfg.PreloadCount,
	})
}

// idleSeconds is how long the running scan has gone without a progress write.
// The console shows it so a genuinely stuck pass is visible instead of looking
// like a progress bar that simply refuses to move.
func idleSeconds(st indexer.Status) int {
	if st.State != "scanning" || st.ProgressAt <= 0 {
		return 0
	}
	d := time.Now().Unix() - st.ProgressAt
	if d < 0 {
		return 0
	}
	return int(d)
}
