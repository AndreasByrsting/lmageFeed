package api

import (
	"encoding/json"
	"net/http"
)

type schedulePayload struct {
	Cron    string `json:"cron"`
	Enabled *bool  `json:"enabled"`
}

// handleGetSchedule reports the recurring scan policy.
func (s *Server) handleGetSchedule(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, s.sched.Status())
}

// handlePutSchedule validates and stores a new cron policy. No old value is
// needed: whoever holds the admin session owns the schedule.
func (s *Server) handlePutSchedule(w http.ResponseWriter, r *http.Request) {
	var body schedulePayload
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, "bad_request", "无法解析请求")
		return
	}
	enabled := s.sched.Status().Enabled
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	if err := s.sched.Set(body.Cron, enabled); err != nil {
		writeError(w, 400, "bad_cron", err.Error())
		return
	}
	writeJSON(w, 200, s.sched.Status())
}
