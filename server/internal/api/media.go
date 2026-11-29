package api

import (
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"imagefeed/internal/store"
)

func (s *Server) mediaByParam(w http.ResponseWriter, r *http.Request) (store.Media, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, 400, "bad_id", "无效的媒体 ID")
		return store.Media{}, false
	}
	m, err := s.st.MediaByID(id)
	if err != nil {
		writeError(w, 404, "not_found", "媒体不存在")
		return store.Media{}, false
	}
	eff := s.rules().Effective(m.Path)
	if !store.Allowed(m.Path, eff, s.unlocksOf(r)) {
		writeError(w, 403, "forbidden", "无权访问")
		return store.Media{}, false
	}
	return m, true
}

// handleMedia streams the original file, with Range support for video.
func (s *Server) handleMedia(w http.ResponseWriter, r *http.Request) {
	m, ok := s.mediaByParam(w, r)
	if !ok {
		return
	}
	abs := filepath.Join(s.cfg.MediaRoot, filepath.FromSlash(m.Path))
	f, err := os.Open(abs)
	if err != nil {
		writeError(w, 404, "missing", "文件已不存在")
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		writeError(w, 404, "missing", "文件已不存在")
		return
	}
	if ct := mime.TypeByExtension(strings.ToLower(filepath.Ext(abs))); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeContent(w, r, filepath.Base(abs), info.ModTime(), f)
}

// handleThumb serves a cached preview; on a miss it queues generation and 404s
// quickly so the UI can show a placeholder or the original file instead.
func (s *Server) handleThumb(w http.ResponseWriter, r *http.Request) {
	m, ok := s.mediaByParam(w, r)
	if !ok {
		return
	}
	p, ready := s.thumbs.Lookup(m.ID, m.Mtime)
	if !ready {
		if st, err := os.Stat(p); err == nil && st.Size() > 0 {
			ready = true
		}
	}
	if !ready {
		w.Header().Set("Cache-Control", "no-store")
		writeError(w, 404, "pending", "缩略图生成中")
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, max-age=604800")
	http.ServeFile(w, r, p)
}

func (s *Server) handleFavorites(w http.ResponseWriter, r *http.Request) {
	items, err := s.st.Favorites(300)
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	rules := s.rules()
	unlocks := s.unlocksOf(r)
	out := make([]feedItem, 0, len(items))
	for _, m := range items {
		if store.Allowed(m.Path, rules.Effective(m.Path), unlocks) {
			out = append(out, toItem(m))
		}
	}
	writeJSON(w, 200, map[string]any{"items": out})
}

func (s *Server) handleFavoriteOn(w http.ResponseWriter, r *http.Request) {
	s.toggleFavorite(w, r, true)
}

func (s *Server) handleFavoriteOff(w http.ResponseWriter, r *http.Request) {
	s.toggleFavorite(w, r, false)
}

func (s *Server) toggleFavorite(w http.ResponseWriter, r *http.Request, on bool) {
	m, ok := s.mediaByParam(w, r)
	if !ok {
		return
	}
	if err := s.st.SetFavorite(m.ID, on); err != nil {
		writeError(w, 500, "write", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "fav": on, "id": m.ID})
}
