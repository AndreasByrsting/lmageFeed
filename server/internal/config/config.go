package config

import (
	"log"
	"os"
	"strconv"
)

// Config holds runtime configuration, all sourced from environment variables.
type Config struct {
	AdminPassword string
	MediaRoot     string
	DataDir       string
	PreloadCount  int
	Port          string
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// Load reads the environment and prepares writable directories.
func Load() Config {
	preload, err := strconv.Atoi(env("PRELOAD_COUNT", "3"))
	if err != nil || preload < 0 {
		preload = 3
	}
	cfg := Config{
		AdminPassword: env("ADMIN_PASSWORD", "123456"),
		MediaRoot:     env("MEDIA_ROOT", "/media"),
		DataDir:       env("DATA_DIR", "/data"),
		PreloadCount:  preload,
		Port:          env("PORT", "8080"),
	}
	for _, dir := range []string{cfg.DataDir, cfg.DataDir + "/thumbs"} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			log.Fatalf("cannot create %s: %v", dir, err)
		}
	}
	return cfg
}

// UsesDefaultPassword reports whether the admin password is still the shipped default.
func (c Config) UsesDefaultPassword() bool { return c.AdminPassword == "123456" }
