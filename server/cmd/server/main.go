package main

import (
	"context"
	"errors"
	"imagefeed/internal/api"
	"imagefeed/internal/config"
	"imagefeed/internal/indexer"
	"imagefeed/internal/scheduler"
	"imagefeed/internal/store"
	"imagefeed/internal/thumbs"
	"imagefeed/internal/web"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

func main() {
	log.SetFlags(log.LstdFlags)
	cfg := config.Load()

	if cfg.UsesDefaultPassword() {
		log.Println("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!")
		log.Println("!!  警告: 管理员密码仍为默认值 123456，请设置 ADMIN_PASSWORD  !!")
		log.Println("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!")
	}

	st, err := store.Open(filepath.Join(cfg.DataDir, "app.db"))
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer st.Close()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	th := thumbs.New(st, cfg.MediaRoot, cfg.DataDir)

	ix := indexer.New(st, cfg.MediaRoot)
	// A file that vanished from disk must take its cached preview with it, and
	// every pass ends with a sweep for previews whose row is gone or outdated.
	ix.OnRemoved = func(ids []int64) { th.Remove(ids) }
	ix.OnScanDone = func() { th.Sweep() }
	ix.Start(ctx)

	sc := scheduler.New(st, ix)
	sc.Start(ctx)

	th.Start(ctx, 2)

	srv := api.NewServer(cfg, st, ix, th, sc, web.Dist())
	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Router(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	log.Printf("Image Feed listening on http://0.0.0.0:%s", cfg.Port)
	log.Printf("media root: %s (read-only)   data dir: %s   preload: %d", cfg.MediaRoot, cfg.DataDir, cfg.PreloadCount)

	errCh := make(chan error, 1)
	go func() {
		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case <-ctx.Done():
		log.Println("shutting down")
	case err := <-errCh:
		log.Fatalf("listen: %v", err)
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
}
