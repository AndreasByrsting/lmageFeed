package thumbs

import (
	"context"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/gif"
	_ "image/png"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"sync"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"imagefeed/internal/store"
)

// Generator builds 480px wide JPEG previews on a low priority worker queue so
// indexing and feed queries are never blocked by thumbnail work.
type Generator struct {
	st     *store.Store
	root   string
	dir    string
	ffmpeg string
	queue  chan int64
	mu     sync.Mutex
	queued map[int64]bool
}

func New(st *store.Store, root, dataDir string) *Generator {
	g := &Generator{
		st:     st,
		root:   root,
		dir:    filepath.Join(dataDir, "thumbs"),
		queue:  make(chan int64, 1024),
		queued: make(map[int64]bool),
	}
	if p, err := exec.LookPath("ffmpeg"); err == nil {
		g.ffmpeg = p
		log.Printf("[thumb] ffmpeg found at %s (video posters enabled)", p)
	} else {
		log.Printf("[thumb] ffmpeg not found, video thumbnails fall back to placeholders")
	}
	return g
}

// Start launches the worker pool.
func (g *Generator) Start(ctx context.Context, workers int) {
	for i := 0; i < workers; i++ {
		go func() {
			for {
				select {
				case <-ctx.Done():
					return
				case id := <-g.queue:
					g.generate(id)
					g.mu.Lock()
					delete(g.queued, id)
					g.mu.Unlock()
				}
			}
		}()
	}
}

// File returns the cached thumbnail path for a media row (may not exist yet).
func (g *Generator) File(id, mtime int64) string {
	return filepath.Join(g.dir, fmt.Sprintf("%d_%d.jpg", id, mtime))
}

// Lookup returns the thumbnail path, queueing generation when missing.
func (g *Generator) Lookup(id, mtime int64) (string, bool) {
	p := g.File(id, mtime)
	if st, err := os.Stat(p); err == nil && st.Size() > 0 {
		return p, true
	}
	g.mu.Lock()
	if !g.queued[id] {
		g.queued[id] = true
		select {
		case g.queue <- id:
		default:
			delete(g.queued, id)
		}
	}
	g.mu.Unlock()
	return p, false
}

func (g *Generator) generate(id int64) {
	m, err := g.st.MediaByID(id)
	if err != nil {
		return
	}
	out := g.File(m.ID, m.Mtime)
	if st, err := os.Stat(out); err == nil && st.Size() > 0 {
		return
	}
	src := filepath.Join(g.root, filepath.FromSlash(m.Path))

	var img image.Image
	if m.Type == "video" {
		if g.ffmpeg == "" {
			return
		}
		tmp, err := os.CreateTemp(g.dir, "frame-*.jpg")
		if err != nil {
			return
		}
		tmp.Close()
		defer os.Remove(tmp.Name())
		cmd := exec.Command(g.ffmpeg, "-y", "-loglevel", "error", "-ss", "0.3", "-i", src,
			"-frames:v", "1", "-vf", "scale=480:-1", tmp.Name())
		if err := cmd.Run(); err != nil {
			return
		}
		f, err := os.Open(tmp.Name())
		if err != nil {
			return
		}
		img, _, err = image.Decode(f)
		f.Close()
		if err != nil {
			return
		}
	} else {
		f, err := os.Open(src)
		if err != nil {
			return
		}
		img, _, err = image.Decode(f)
		f.Close()
		if err != nil {
			return
		}
	}

	b := img.Bounds()
	w, h := 480, 480*b.Dy()/max(b.Dx(), 1)
	if h == 0 {
		h = 480
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.CatmullRom.Scale(dst, dst.Bounds(), img, b, draw.Over, nil)

	tmpPath := out + ".tmp"
	file, err := os.Create(tmpPath)
	if err != nil {
		return
	}
	if err := jpeg.Encode(file, dst, &jpeg.Options{Quality: 82}); err != nil {
		file.Close()
		os.Remove(tmpPath)
		return
	}
	file.Close()
	if err := os.Rename(tmpPath, out); err != nil {
		os.Remove(tmpPath)
		return
	}
}

// Warm asks for thumbnails for the first N rows so the sidebar fills quickly.
func (g *Generator) Warm(limit int) {
	rows, err := g.st.Read.Query(`SELECT id, mtime FROM media WHERE deleted = 0 AND indexed_at > 0 ORDER BY rel_path LIMIT ?`, limit)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id, mtime int64
		if rows.Scan(&id, &mtime) == nil {
			g.Lookup(id, mtime)
		}
	}
}
