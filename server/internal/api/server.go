package api

import (
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"mime"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"imagefeed/internal/config"
	"imagefeed/internal/indexer"
	"imagefeed/internal/store"
	"imagefeed/internal/thumbs"
)

// Server wires the HTTP API around the store, indexer and thumbnail workers.
type Server struct {
	cfg    config.Config
	st     *store.Store
	ix     *indexer.Indexer
	thumbs *thumbs.Generator
	static fs.FS

	ruleMu  sync.Mutex
	ruleAt  time.Time
	ruleSet *store.RuleSet
}

func NewServer(cfg config.Config, st *store.Store, ix *indexer.Indexer, th *thumbs.Generator, static fs.FS) *Server {
	return &Server{cfg: cfg, st: st, ix: ix, thumbs: th, static: static}
}

// Router builds the full chi tree, API first then SPA fallback.
func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)
	r.Use(s.logRequests)

	r.Route("/api", func(api chi.Router) {
		api.Get("/feed", s.handleFeed)
		api.Get("/folders", s.handleFolders)
		api.Get("/index-status", s.handleIndexStatus)
		api.Get("/media/{id}", s.handleMedia)
		api.Get("/thumb/{id}", s.handleThumb)
		api.Get("/me", s.handleMe)

		api.Post("/unlock", s.handleUnlock)

		api.Get("/favorites", s.handleFavorites)
		api.Post("/favorite/{id}", s.handleFavoriteOn)
		api.Delete("/favorite/{id}", s.handleFavoriteOff)

		api.Post("/admin/login", s.handleAdminLogin)
		api.Post("/admin/logout", s.handleAdminLogout)
		api.Get("/admin/rules", s.adminOnly(s.handleGetRules))
		api.Put("/admin/rules", s.adminOnly(s.handlePutRule))
		api.Delete("/admin/rules", s.adminOnly(s.handleDeleteRule))
		api.Post("/admin/rescan", s.adminOnly(s.handleRescan))
		api.Get("/admin/status", s.adminOnly(s.handleAdminStatus))
		api.Get("/admin/folders", s.adminOnly(s.handleAdminFolders))
	})

	r.Handle("/*", http.HandlerFunc(s.serveSPA))
	return r
}

func (s *Server) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			start := time.Now()
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)
			if d := time.Since(start); d > 250*time.Millisecond {
				log.Printf("[slow] %s %s %d %s", r.Method, r.URL.Path, ww.Status(), d.Round(time.Millisecond))
			}
			return
		}
		next.ServeHTTP(w, r)
	})
}

// serveSPA returns embedded assets, falling back to index.html for client routes.
func (s *Server) serveSPA(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		http.NotFound(w, r)
		return
	}
	upath := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if upath == "" || upath == "." {
		upath = "index.html"
	}
	data, err := fs.ReadFile(s.static, upath)
	if err != nil {
		data, err = fs.ReadFile(s.static, "index.html")
		if err != nil {
			http.Error(w, "frontend not built", http.StatusInternalServerError)
			return
		}
		upath = "index.html"
	}
	if strings.HasPrefix(upath, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	ct := mime.TypeByExtension(path.Ext(upath))
	if ct == "" {
		ct = "text/html; charset=utf-8"
	}
	w.Header().Set("Content-Type", ct)
	_, _ = w.Write(data)
}

/* ---------- helpers ---------- */

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": code, "message": msg})
}

func (s *Server) rules() *store.RuleSet {
	s.ruleMu.Lock()
	defer s.ruleMu.Unlock()
	if s.ruleSet != nil && time.Since(s.ruleAt) < 2*time.Second {
		return s.ruleSet
	}
	rules, err := s.st.Rules()
	if err != nil {
		return store.BuildRuleSet(nil)
	}
	s.ruleSet = store.BuildRuleSet(rules)
	s.ruleAt = time.Now()
	return s.ruleSet
}

func (s *Server) invalidateRules() {
	s.ruleMu.Lock()
	s.ruleSet = nil
	s.ruleMu.Unlock()
}
