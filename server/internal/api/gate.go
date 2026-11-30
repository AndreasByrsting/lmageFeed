package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"imagefeed/internal/store"
)

// gateHook is where a visitor stands relative to the site password.
type gateHook struct {
	Required bool `json:"required"`
	Passed   bool `json:"passed"`
}

// passedGate reports whether the request's session may see the library: admins
// always may (they hold ADMIN_PASSWORD), everyone else needs the gate pass.
func (s *Server) passedGate(r *http.Request) (store.Session, bool, bool) {
	sess, ok := s.current(r)
	if !ok {
		return store.Session{}, false, false
	}
	return sess, true, sess.Kind == "admin" || sess.Gate
}

// gateGuard closes every data route while the site password is enabled and the
// caller has not cleared it. Browsing the shell stays possible so the UI can
// show the password screen.
func (s *Server) gateGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.gate().Enabled {
			next.ServeHTTP(w, r)
			return
		}
		if _, _, ok := s.passedGate(r); ok {
			next.ServeHTTP(w, r)
			return
		}
		writeError(w, 401, "gate_required", "需要访问密码")
	})
}

func (s *Server) handleGateStatus(w http.ResponseWriter, r *http.Request) {
	g := s.gate()
	hook := gateHook{Required: g.Enabled}
	if !g.Enabled {
		hook.Passed = true
	} else if _, _, ok := s.passedGate(r); ok {
		hook.Passed = true
	}
	writeJSON(w, 200, hook)
}

func (s *Server) handleGateUnlock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, "bad_request", "无法解析请求")
		return
	}
	g := s.gate()
	if !g.Enabled {
		writeJSON(w, 200, map[string]any{"ok": true})
		return
	}
	// Re-check inside the request: the admin may have just changed the password.
	if !store.CheckPassword(g.Hash, body.Password) {
		time.Sleep(300 * time.Millisecond)
		writeError(w, 401, "bad_password", "密码不正确")
		return
	}
	sess := s.ensure(w, r)
	if sess.Token == "" {
		writeError(w, 500, "session", "无法建立会话")
		return
	}
	if err := s.st.PassGate(sess.Token); err != nil {
		writeError(w, 500, "session", "无法保存验证状态")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleAdminGate(w http.ResponseWriter, r *http.Request) {
	g := s.gate()
	writeJSON(w, 200, map[string]any{"enabled": g.Enabled, "updatedAt": g.UpdatedAt})
}

// handleAdminSetGate sets or replaces the site password. Changing it never asks
// for the old one, and revokes every visitor's existing pass.
func (s *Server) handleAdminSetGate(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, "bad_request", "无法解析请求")
		return
	}
	if strings.TrimSpace(body.Password) == "" {
		writeError(w, 400, "password_required", "请输入访问密码")
		return
	}
	if len([]rune(body.Password)) < 4 {
		writeError(w, 400, "password_too_short", "访问密码至少 4 位")
		return
	}
	hash, err := store.HashPassword(body.Password)
	if err != nil {
		writeError(w, 500, "hash", err.Error())
		return
	}
	if err := s.st.SetGate(hash); err != nil {
		writeError(w, 500, "write", err.Error())
		return
	}
	s.invalidateGate()
	// Keep this tab usable: the admin session is bound to the new password.
	if sess, ok := s.current(r); ok {
		_ = s.st.PassGate(sess.Token)
	}
	writeJSON(w, 200, map[string]any{"ok": true, "enabled": true})
}

func (s *Server) handleAdminClearGate(w http.ResponseWriter, r *http.Request) {
	if err := s.st.ClearGate(); err != nil {
		writeError(w, 500, "write", err.Error())
		return
	}
	s.invalidateGate()
	writeJSON(w, 200, map[string]any{"ok": true, "enabled": false})
}
