package api

import (
	"encoding/json"
	"net/http"
	"path"
	"sort"
	"strings"

	"imagefeed/internal/store"
)

type rulePayload struct {
	Path            string `json:"path"`
	Visible         bool   `json:"visible"`
	RequirePassword bool   `json:"requirePassword"`
	Password        string `json:"password"`
	Inherit         bool   `json:"inherit"`
}

func (s *Server) handleGetRules(w http.ResponseWriter, r *http.Request) {
	rules, err := s.st.Rules()
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	out := make([]map[string]any, 0, len(rules))
	for _, ru := range rules {
		out = append(out, map[string]any{
			"path":            ru.RelPath,
			"visible":         ru.Visible,
			"requirePassword": ru.RequirePassword,
			"hasPassword":     ru.PasswordHash != "",
			"inherit":         ru.Inherit,
			"updatedAt":       ru.UpdatedAt,
		})
	}
	writeJSON(w, 200, map[string]any{"rules": out, "defaultPassword": s.cfg.UsesDefaultPassword()})
}

func (s *Server) handlePutRule(w http.ResponseWriter, r *http.Request) {
	var body rulePayload
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, "bad_request", "无法解析请求")
		return
	}
	p := libPath(body.Path)
	if strings.Contains(p, "..") {
		writeError(w, 400, "bad_path", "非法路径")
		return
	}

	existing, found, err := s.st.RuleFor(p)
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	hash := ""
	if body.RequirePassword {
		if body.Password != "" {
			h, err := store.HashPassword(body.Password)
			if err != nil {
				writeError(w, 500, "hash", err.Error())
				return
			}
			hash = h
		} else if found {
			hash = existing.PasswordHash
		}
		if hash == "" {
			writeError(w, 400, "password_required", "请设置路径密码")
			return
		}
	}

	rule := store.Rule{
		RelPath:         p,
		Visible:         body.Visible,
		RequirePassword: body.RequirePassword,
		PasswordHash:    hash,
		Inherit:         body.Inherit,
	}
	// A fully default rule carries no information: drop it so inheritance works.
	if rule.Visible && !rule.RequirePassword && rule.Inherit {
		_ = s.st.DeleteRule(p)
	} else if err := s.st.UpsertRule(rule); err != nil {
		writeError(w, 500, "write", err.Error())
		return
	}
	s.invalidateRules()
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleDeleteRule(w http.ResponseWriter, r *http.Request) {
	p := libPath(r.URL.Query().Get("path"))
	if err := s.st.DeleteRule(p); err != nil {
		writeError(w, 500, "write", err.Error())
		return
	}
	s.invalidateRules()
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleRescan(w http.ResponseWriter, r *http.Request) {
	if !s.ix.Rescan() {
		writeError(w, 409, "busy", "索引正在进行中")
		return
	}
	writeJSON(w, 202, map[string]any{"ok": true, "state": "scanning"})
}

func (s *Server) handleAdminStatus(w http.ResponseWriter, r *http.Request) {
	st := s.ix.Status()
	stats, err := s.st.Stats()
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	gate := s.gate()
	writeJSON(w, 200, map[string]any{		"index": map[string]any{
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
		},
		"stats":           stats,
		"mediaRoot":       s.cfg.MediaRoot,
		"dataDir":         s.cfg.DataDir,
		"preloadCount":    s.cfg.PreloadCount,
		"defaultPassword": s.cfg.UsesDefaultPassword(),
		"gate": map[string]any{
			"enabled":   gate.Enabled,
			"updatedAt": gate.UpdatedAt,
		},
		"schedule": s.sched.Status(),
	})
}

type adminFolder struct {
	Path            string `json:"path"`
	Name            string `json:"name"`
	Depth           int    `json:"depth"`
	Count           int    `json:"count"`
	Direct          int    `json:"direct"`
	Visible         bool   `json:"visible"`
	RequirePassword bool   `json:"requirePassword"`
	HasPassword     bool   `json:"hasPassword"`
	Inherit         bool   `json:"inherit"`
	RuleExists      bool   `json:"ruleExists"`
	EffectiveHidden bool   `json:"effectiveHidden"`
	Locked          bool   `json:"locked"`
}

// handleAdminFolders returns every folder (including hidden ones) with rules.
func (s *Server) handleAdminFolders(w http.ResponseWriter, r *http.Request) {
	counts, err := s.st.Folders()
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	rules, err := s.st.Rules()
	if err != nil {
		writeError(w, 500, "query", err.Error())
		return
	}
	ruleMap := map[string]store.Rule{}
	for _, ru := range rules {
		ruleMap[ru.RelPath] = ru
	}
	rs := store.BuildRuleSet(rules)

	direct := map[string]int{}
	set := map[string]bool{}
	for _, c := range counts {
		direct[c.Path] += c.Count
		p := c.Path
		for p != "" {
			set[p] = true
			i := strings.LastIndex(p, "/")
			if i < 0 {
				break
			}
			p = p[:i]
		}
	}
	for p := range ruleMap {
		if p == "" {
			continue
		}
		set[p] = true
		q := p
		for q != "" {
			set[q] = true
			i := strings.LastIndex(q, "/")
			if i < 0 {
				break
			}
			q = q[:i]
		}
	}

	paths := make([]string, 0, len(set))
	for p := range set {
		paths = append(paths, p)
	}
	sort.Slice(paths, func(i, j int) bool { return store.NaturalKey(paths[i]) < store.NaturalKey(paths[j]) })

	out := make([]adminFolder, 0, len(paths))
	for _, p := range paths {
		eff := rs.Effective(p)
		ru, has := ruleMap[p]
		total := 0
		for d, n := range direct {
			if d == p || strings.HasPrefix(d, p+"/") {
				total += n
			}
		}
		node := adminFolder{
			Path: p, Name: path.Base(p), Depth: strings.Count(p, "/"),
			Count: total, Direct: direct[p], RuleExists: has,
			Visible: true, Inherit: true,
		}
		if has {
			node.Visible = ru.Visible
			node.RequirePassword = ru.RequirePassword
			node.HasPassword = ru.PasswordHash != ""
			node.Inherit = ru.Inherit
		}
		node.EffectiveHidden = !eff.Visible
		node.Locked = eff.NeedPassword
		out = append(out, node)
	}
	writeJSON(w, 200, map[string]any{"folders": out, "defaultPassword": s.cfg.UsesDefaultPassword()})
}
