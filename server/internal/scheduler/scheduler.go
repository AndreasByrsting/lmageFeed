package scheduler

import (
	"context"
	"log"
	"strings"
	"sync"
	"time"

	"imagefeed/internal/indexer"
	"imagefeed/internal/store"
)

// Status is the console view of the recurring scan policy.
type Status struct {
	Cron    string `json:"cron"`
	Enabled bool   `json:"enabled"`
	Valid   bool   `json:"valid"`
	Error   string `json:"error,omitempty"`
	NextRun int64  `json:"nextRun"`
	LastRun int64  `json:"lastRun"`
	Running bool   `json:"running"`
}

// Scheduler fires a full library rescan on a cron schedule. The policy lives in
// the database so it survives restarts and can be changed without one.
type Scheduler struct {
	st *store.Store
	ix *indexer.Indexer

	mu       sync.Mutex
	spec     *Spec
	cron     string
	enabled  bool
	lastRun  time.Time
	lastTick time.Time
	next     time.Time
	parseErr string
}

// New loads the persisted policy; a broken expression leaves the switch on but
// the schedule inert until the admin fixes it.
func New(st *store.Store, ix *indexer.Indexer) *Scheduler {
	s := &Scheduler{st: st, ix: ix}
	sc, err := st.Schedule()
	if err != nil {
		log.Printf("[schedule] cannot read policy: %v", err)
	}
	if sc.LastRun > 0 {
		s.lastRun = time.Unix(sc.LastRun, 0)
	}
	s.mu.Lock()
	s.applyLocked(sc.Cron, sc.Enabled)
	s.mu.Unlock()
	return s
}

func (s *Scheduler) applyLocked(cron string, enabled bool) {
	s.cron = cron
	s.enabled = enabled
	spec, err := Parse(cron)
	if err != nil {
		s.spec = nil
		s.parseErr = err.Error()
		s.next = time.Time{}
		return
	}
	s.spec = spec
	s.parseErr = ""
	if next, ok := spec.Next(time.Now()); ok {
		s.next = next
	} else {
		s.next = time.Time{}
	}
}

// Status reports the current policy and the next/last firing time.
func (s *Scheduler) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := Status{
		Cron:    s.cron,
		Enabled: s.enabled,
		Valid:   s.spec != nil,
		Error:   s.parseErr,
		LastRun: s.lastRun.Unix(),
		Running: s.ix.Running(),
	}
	if s.spec != nil && !s.next.IsZero() {
		out.NextRun = s.next.Unix()
	}
	if s.lastRun.IsZero() {
		out.LastRun = 0
	}
	return out
}

// Set validates and persists a new policy. An invalid expression is rejected
// and leaves the running schedule untouched.
func (s *Scheduler) Set(cron string, enabled bool) error {
	cron = strings.TrimSpace(cron)
	if _, err := Parse(cron); err != nil {
		return err
	}
	if err := s.st.SetSchedule(cron, enabled); err != nil {
		return err
	}
	s.mu.Lock()
	s.applyLocked(cron, enabled)
	s.mu.Unlock()
	log.Printf("[schedule] policy updated: cron=%q enabled=%v", cron, enabled)
	return nil
}

// Start watches the clock and triggers scans. It never blocks the caller.
func (s *Scheduler) Start(ctx context.Context) {
	go func() {
		t := time.NewTicker(20 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-t.C:
				s.tick(now)
			}
		}
	}()
}

// tick fires at most once per matching minute, and catches up on minutes that
// elapsed while the process was busy or asleep.
func (s *Scheduler) tick(now time.Time) {
	minute := now.Truncate(time.Minute)

	s.mu.Lock()
	prev := s.lastTick
	s.lastTick = minute
	spec := s.spec
	enabled := s.enabled
	cron := s.cron
	s.mu.Unlock()

	if !enabled || spec == nil {
		return
	}
	if prev.IsZero() {
		// The startup scan already covers the current minute.
		return
	}
	if !minute.After(prev) {
		return
	}

	hit := false
	for t := prev.Add(time.Minute); !t.After(minute); t = t.Add(time.Minute) {
		if spec.Match(t) {
			hit = true
			break
		}
	}
	if !hit {
		return
	}

	if !s.ix.Rescan() {
		log.Printf("[schedule] cron %q fired but a scan is already running", cron)
		return
	}
	_ = s.st.TouchScanRun(now.Unix())
	s.mu.Lock()
	s.lastRun = now
	if next, ok := spec.Next(minute); ok {
		s.next = next
	}
	s.mu.Unlock()
	log.Printf("[schedule] cron %q triggered a scan", cron)
}
