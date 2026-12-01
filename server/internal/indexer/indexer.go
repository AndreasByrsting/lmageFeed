package indexer

import (
	"context"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	_ "golang.org/x/image/webp"

	"imagefeed/internal/store"
)

var imageExt = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true, ".gif": true}
var videoExt = map[string]bool{".mp4": true, ".webm": true}

// SupportedType returns "image", "video" or "" for unsupported extensions.
func SupportedType(name string) string {
	ext := strings.ToLower(filepath.Ext(name))
	if imageExt[ext] {
		return "image"
	}
	if videoExt[ext] {
		return "video"
	}
	return ""
}

// Status is the JSON payload served by /api/index-status.
type Status struct {
	State   string `json:"state"`
	Total   int    `json:"total"`
	Scanned int    `json:"scanned"`
	Added   int    `json:"added"`
	Updated int    `json:"updated"`
	Removed int    `json:"removed"`
	Errors  int    `json:"errors"`
	// ProgressAt is the unix second of the last progress write. The console uses
	// it to tell "still working" from "nothing has moved in a minute".
	ProgressAt int64  `json:"progressAt"`
	StartedAt  int64  `json:"startedAt"`
	FinishedAt int64  `json:"finishedAt"`
	Message    string `json:"message,omitempty"`
}

// Indexer is the only writer allowed to touch the media table.
type Indexer struct {
	st  *store.Store
	root string

	mu     sync.Mutex
	status Status
	batch  int

	trigger chan struct{}

	// OnRemoved runs right after rows are flagged deleted so caches (thumbnails)
	// can be dropped with them. Optional.
	OnRemoved func(ids []int64)
	// OnScanDone runs at the end of a completed pass for housekeeping. Optional.
	OnScanDone func()
}

func New(st *store.Store, root string) *Indexer {
	return &Indexer{
		st:      st,
		root:    root,
		status:  Status{State: "idle"},
		batch:   300,
		trigger: make(chan struct{}, 1),
	}
}

// Status returns a copy of the current progress.
func (ix *Indexer) Status() Status {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	return ix.status
}

// Running reports whether a scan is in flight.
func (ix *Indexer) Running() bool {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	return ix.status.State == "scanning"
}

// Rescan queues another full incremental pass. Returns false when busy.
func (ix *Indexer) Rescan() bool {
	ix.mu.Lock()
	busy := ix.status.State == "scanning"
	ix.mu.Unlock()
	if busy {
		return false
	}
	select {
	case ix.trigger <- struct{}{}:
		return true
	default:
		return false
	}
}

// Start runs the initial scan in the background then waits for rescan requests.
func (ix *Indexer) Start(ctx context.Context) {
	go func() {
		ix.Scan(ctx)
		for {
			select {
			case <-ctx.Done():
				return
			case <-ix.trigger:
				ix.Scan(ctx)
			}
		}
	}()
}

func (ix *Indexer) set(fn func(s *Status)) {
	ix.mu.Lock()
	fn(&ix.status)
	ix.mu.Unlock()
}

// Scan performs one incremental pass over MEDIA_ROOT.
func (ix *Indexer) Scan(ctx context.Context) {
	if _, err := os.Stat(ix.root); err != nil {
		ix.set(func(s *Status) {
			s.State = "error"
			s.Message = "媒体目录不可用: " + err.Error()
			s.FinishedAt = time.Now().Unix()
		})
		log.Printf("[index] media root unavailable: %v", err)
		return
	}

	start := time.Now()
	log.Printf("[index] scanning %s", ix.root)

	// The total is seeded from what the database already knows instead of from a
	// preliminary walking pass. That pass used to read the whole tree twice and,
	// while it ran, the console showed a frozen "0 / 0" — on a network mount that
	// window lasts minutes, which looks exactly like a hung scan.
	known := 0
	if live, err := ix.st.CountLive(); err == nil {
		known = live
	}

	ix.set(func(s *Status) {
		*s = Status{
			State:      "scanning",
			StartedAt:  time.Now().Unix(),
			ProgressAt: time.Now().Unix(),
			Total:      known,
		}
	})

	snapshot, err := ix.st.IndexSnapshot()
	if err != nil {
		ix.fail(err)
		return
	}

	var (
		batch   []store.MediaRecord
		missing []int64
		seen    = make(map[string]bool, known+16)
		added   int
		updated int
		scanned int
		errs    int
	)
	lastFlush := time.Now()
	lastProg := time.Time{}

	flush := func() {
		if err := ix.st.UpsertBatch(batch); err != nil {
			errs++
			log.Printf("[index] batch write failed: %v", err)
		}
		batch = batch[:0]
		lastFlush = time.Now()
	}

	walkErr := filepath.WalkDir(ix.root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			errs++
			return nil // skip unreadable entries, keep indexing
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if d.IsDir() || !d.Type().IsRegular() {
			return nil
		}
		kind := SupportedType(d.Name())
		if kind == "" {
			return nil
		}
		rel, relErr := filepath.Rel(ix.root, p)
		if relErr != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		seen[rel] = true

		info, statErr := d.Info()
		if statErr != nil {
			errs++
			return nil
		}
		scanned++

		if prev, ok := snapshot[rel]; ok && !prev.Deleted && prev.Size == info.Size() && prev.Mtime == info.ModTime().Unix() {
			// unchanged: fast skip
		} else {
			rec := store.MediaRecord{
				RelPath: rel,
				Folder:  folderOf(rel),
				Type:    kind,
				Size:    info.Size(),
				Mtime:   info.ModTime().Unix(),
			}
			if kind == "image" {
				rec.Width, rec.Height = imageSize(p)
			}
			if _, ok := snapshot[rel]; ok {
				updated++
			} else {
				added++
			}
			batch = append(batch, rec)
			if len(batch) >= ix.batch {
				flush()
			}
		}

		if time.Since(lastProg) > 300*time.Millisecond || time.Since(lastFlush) > 2*time.Second {
			lastProg = time.Now()
			ix.set(func(s *Status) {
				s.Scanned = scanned
				s.Added = added
				s.Updated = updated
				s.Removed = len(missing)
				// Files that appeared since the last pass push the estimate up;
				// it must never sit below what has already been walked.
				if scanned > s.Total {
					s.Total = scanned
				}
				s.ProgressAt = time.Now().Unix()
			})
		}
		return nil
	})
	flush()

	// A pass that walked nothing while the index still holds live rows is a media
	// mount that is not ready, not an emptied library. Flagging every row would
	// wipe the index and, through OnRemoved, every cached preview with it.
	emptyRoot := scanned == 0 && len(snapshot) > 0

	if !emptyRoot {
		// Rows that vanished from disk get flagged, never hard-deleted.
		for rel, e := range snapshot {
			if !seen[rel] && !e.Deleted {
				missing = append(missing, e.ID)
			}
		}
		flagged := make([]int64, 0, len(missing))
		for i := 0; i < len(missing); i += 500 {
			end := i + 500
			if end > len(missing) {
				end = len(missing)
			}
			if err := ix.st.MarkDeleted(missing[i:end]); err != nil {
				errs++
				log.Printf("[index] mark deleted failed: %v", err)
				continue
			}
			flagged = append(flagged, missing[i:end]...)
		}
		// One call for the whole pass: the callback walks the thumbnail directory,
		// so calling it per 500-row chunk would re-scan it many times over.
		if len(flagged) > 0 && ix.OnRemoved != nil {
			ix.OnRemoved(flagged)
		}
	}

	if walkErr != nil && ctx.Err() != nil {
		ix.set(func(s *Status) {
			s.State = "idle"
			s.Message = "扫描被中断"
			s.FinishedAt = time.Now().Unix()
			s.ProgressAt = time.Now().Unix()
		})
		return
	}

	msg := ""
	if emptyRoot {
		msg = "媒体目录没有扫描到文件，已跳过删除；请检查挂载是否正常"
		log.Printf("[index] media root yielded 0 files while %d rows are known — skipping deletion", len(snapshot))
	}

	ix.set(func(s *Status) {
		s.State = "ready"
		if emptyRoot {
			s.Total = known
		} else {
			s.Total = scanned
		}
		s.Scanned = scanned
		s.Added = added
		s.Updated = updated
		s.Removed = len(missing)
		s.Errors = errs
		s.FinishedAt = time.Now().Unix()
		s.ProgressAt = time.Now().Unix()
		s.Message = msg
	})
	if ix.OnScanDone != nil {
		ix.OnScanDone()
	}
	log.Printf("[index] done in %s: %d scanned, %d added, %d updated, %d removed, %d errors",
		time.Since(start).Round(time.Millisecond), scanned, added, updated, len(missing), errs)
}

func (ix *Indexer) fail(err error) {
	ix.set(func(s *Status) {
		s.State = "error"
		s.Message = err.Error()
		s.FinishedAt = time.Now().Unix()
		s.ProgressAt = time.Now().Unix()
	})
	log.Printf("[index] failed: %v", err)
}

func folderOf(rel string) string {
	dir := filepath.ToSlash(filepath.Dir(rel))
	if dir == "." {
		return ""
	}
	return dir
}

func imageSize(path string) (int, int) {
	f, err := os.Open(path)
	if err != nil {
		return 0, 0
	}
	defer f.Close()
	cfg, _, err := image.DecodeConfig(f)
	if err != nil {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}
