package api

import (
	"crypto/subtle"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"time"

	"imagefeed/internal/store"
)

const (
	cookieName = "if_sid"
	sessionTTL = 30 * 24 * 3600
)

func (s *Server) setSessionCookie(w http.ResponseWriter, r *http.Request, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   r.TLS != nil,
		MaxAge:   sessionTTL,
	})
}

func (s *Server) clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: "", Path: "/", HttpOnly: true, MaxAge: -1})
}

// current returns the caller's session when the cookie is valid.
func (s *Server) current(r *http.Request) (store.Session, bool) {
	c, err := r.Cookie(cookieName)
	if err != nil {
		return store.Session{}, false
	}
	return s.st.GetSession(c.Value)
}

// ensure returns a session, creating and setting the cookie when absent.
func (s *Server) ensure(w http.ResponseWriter, r *http.Request) store.Session {
	if sess, ok := s.current(r); ok {
		return sess
	}
	sess, err := s.st.CreateSession("user", sessionTTL)
	if err != nil {
		log.Printf("[auth] create session: %v", err)
		return store.Session{}
	}
	s.setSessionCookie(w, r, sess.Token)
	return sess
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	sess, ok := s.current(r)
	if !ok {
		writeJSON(w, 200, map[string]any{"admin": false, "unlocks": []string{}})
		return
	}
	writeJSON(w, 200, map[string]any{
		"admin":   sess.Kind == "admin",
		"unlocks": append([]string{}, sess.Unlocks...),
	})
}

func (s *Server) handleUnlock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path     string `json:"path"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, "bad_request", "无法解析请求")
		return
	}
	eff := s.rules().Effective(body.Path)
	if !eff.Visible {
		writeError(w, 404, "not_found", "路径不存在")
		return
	}
	if !eff.NeedPassword {
		writeJSON(w, 200, map[string]any{"ok": true})
		return
	}
	rule, ok, err := s.st.RuleFor(eff.RulePath)
	if err != nil || !ok || rule.PasswordHash == "" {
		writeJSON(w, 200, map[string]any{"ok": true})
		return
	}
	if !store.CheckPassword(rule.PasswordHash, body.Password) {
		time.Sleep(250 * time.Millisecond)
		writeError(w, 401, "bad_password", "密码不正确")
		return
	}
	sess := s.ensure(w, r)
	if sess.Token == "" {
		writeError(w, 500, "session", "无法建立会话")
		return
	}
	if err := s.st.AddUnlock(sess.Token, eff.RulePath); err != nil {
		writeError(w, 500, "session", "无法保存解锁状态")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "path": eff.RulePath})
}

func (s *Server) adminOnly(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sess, ok := s.current(r)
		if !ok || sess.Kind != "admin" {
			writeError(w, 401, "admin_required", "需要管理员登录")
			return
		}
		next(w, r)
	}
}

func (s *Server) handleAdminLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, "bad_request", "无法解析请求")
		return
	}
	if subtle.ConstantTimeCompare([]byte(body.Password), []byte(s.cfg.AdminPassword)) != 1 {
		time.Sleep(400 * time.Millisecond)
		writeError(w, 401, "bad_password", "密码不正确")
		return
	}
	sess, ok := s.current(r)
	if ok {
		if err := s.st.SetSessionKind(sess.Token, "admin"); err != nil {
			writeError(w, 500, "session", "无法升级会话")
			return
		}
		// Knowing ADMIN_PASSWORD also clears the site gate, so the owner can
		// always get back in after changing or forgetting the access password.
		_ = s.st.PassGate(sess.Token)
	} else {
		created, err := s.st.CreateSession("admin", sessionTTL)
		if err != nil {
			writeError(w, 500, "session", "无法建立会话")
			return
		}
		_ = s.st.PassGate(created.Token)
		s.setSessionCookie(w, r, created.Token)
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleAdminLogout(w http.ResponseWriter, r *http.Request) {
	if sess, ok := s.current(r); ok {
		if sess.Kind == "admin" {
			// Leaving the console keeps the visitor session (and its gate pass):
			// the browser should not demand the access password again.
			if err := s.st.SetSessionKind(sess.Token, "user"); err == nil {
				writeJSON(w, 200, map[string]any{"ok": true})
				return
			}
		}
		s.st.DeleteSession(sess.Token)
	}
	s.clearSessionCookie(w)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// unlocksOf returns the unlocked path prefixes for the request's session.
func (s *Server) unlocksOf(r *http.Request) []string {
	sess, ok := s.current(r)
	if !ok {
		return nil
	}
	return sess.Unlocks
}

// libPath normalises a client supplied relative folder path.
func libPath(p string) string {
	p = strings.TrimSpace(strings.ReplaceAll(p, "\\", "/"))
	return strings.Trim(p, "/")
}
