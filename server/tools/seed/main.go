// Command seed writes a local sample library so the UI can be reviewed without
// mounting real photos. Not shipped in the container image.
package main

import (
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"math"
	"os"
	"path/filepath"
)

type spec struct {
	folder string
	name   string
	w, h   int
	hue    float64
}

func main() {
	root := "media"
	if len(os.Args) > 1 {
		root = os.Args[1]
	}
	specs := []spec{
		{"", "dawn-over-water", 1600, 2000, 20},
		{"", "concrete-notes", 2000, 1400, 200},
		{"", "signal-tower", 1400, 1900, 275},
		{"旅行/海边", "tide-01", 1800, 1200, 195},
		{"旅行/海边", "tide-02", 1200, 1800, 205},
		{"旅行/海边", "long-shore", 2200, 1300, 210},
		{"旅行/海边", "salt-air", 1500, 1500, 190},
		{"旅行/山", "ridge-line", 2400, 1400, 130},
		{"旅行/山", "cloud-sea", 1600, 1900, 150},
		{"旅行/山", "granite", 1300, 1800, 100},
		{"旅行/山", "switchback", 2000, 1200, 110},
		{"日常", "breakfast", 1600, 1600, 35},
		{"日常", "window-light", 1500, 1900, 45},
		{"日常", "desk-07", 1800, 1200, 25},
		{"日常", "evening-bus", 1400, 1800, 260},
		{"Archive 2023", "roll-001", 1800, 1200, 300},
		{"Archive 2023", "roll-002", 1800, 1200, 320},
		{"Archive 2023", "roll-003", 1200, 1600, 340},
		{"Archive 2023/Scan", "plate-a", 1600, 2000, 0},
		{"Archive 2023/Scan", "plate-b", 1600, 2000, 80},
		{"秘密", "hidden-01", 1600, 1200, 290},
		{"秘密", "hidden-02", 1200, 1600, 310},
		{"秘密/私人", "deeper-01", 1600, 1600, 265},
		{"草稿", "wip-01", 1200, 1200, 60},
	}
	for i, s := range specs {
		dir := filepath.Join(root, filepath.FromSlash(s.folder))
		if err := os.MkdirAll(dir, 0o755); err != nil {
			panic(err)
		}
		img := render(s)
		p := filepath.Join(dir, s.name+".jpg")
		f, err := os.Create(p)
		if err != nil {
			panic(err)
		}
		if err := jpeg.Encode(f, img, &jpeg.Options{Quality: 88}); err != nil {
			panic(err)
		}
		f.Close()
		_ = i
	}
	fmt.Printf("seeded %d images into %s\n", len(specs), root)
}

func render(s spec) image.Image {
	img := image.NewRGBA(image.Rect(0, 0, s.w, s.h))
	base := hsv(s.hue, 0.35, 0.55)
	accent := hsv(math.Mod(s.hue+40, 360), 0.55, 0.85)
	dark := hsv(math.Mod(s.hue+180, 360), 0.30, 0.16)
	for y := 0; y < s.h; y++ {
		fy := float64(y) / float64(s.h)
		for x := 0; x < s.w; x++ {
			fx := float64(x) / float64(s.w)
			// diagonal gradient with a soft radial glow
			mix := (fx*0.6 + fy*0.4)
			c := blend(base, dark, mix*0.85)
			dx, dy := fx-0.28, fy-0.32
			d := math.Sqrt(dx*dx + dy*dy)
			glow := math.Max(0, 1-d*2.4)
			c = blend(c, accent, glow*0.75)
			// grain
			v := 0.96 + 0.08*math.Sin(float64(x)*0.35)*math.Cos(float64(y)*0.27)
			img.Set(x, y, color.RGBA{
				R: clamp(float64(c.R) * v),
				G: clamp(float64(c.G) * v),
				B: clamp(float64(c.B) * v),
				A: 255,
			})
		}
	}
	return img
}

func blend(a, b color.RGBA, t float64) color.RGBA {
	if t < 0 {
		t = 0
	}
	if t > 1 {
		t = 1
	}
	return color.RGBA{
		R: clamp(float64(a.R)*(1-t) + float64(b.R)*t),
		G: clamp(float64(a.G)*(1-t) + float64(b.G)*t),
		B: clamp(float64(a.B)*(1-t) + float64(b.B)*t),
		A: 255,
	}
}

func clamp(v float64) uint8 {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return uint8(v)
}

func hsv(h, s, v float64) color.RGBA {
	c := v * s
	hh := math.Mod(h/60, 6)
	x := c * (1 - math.Abs(math.Mod(hh, 2)-1))
	var r, g, b float64
	switch int(hh) {
	case 0:
		r, g, b = c, x, 0
	case 1:
		r, g, b = x, c, 0
	case 2:
		r, g, b = 0, c, x
	case 3:
		r, g, b = 0, x, c
	case 4:
		r, g, b = x, 0, c
	default:
		r, g, b = c, 0, x
	}
	m := v - c
	return color.RGBA{R: clamp((r + m) * 255), G: clamp((g + m) * 255), B: clamp((b + m) * 255), A: 255}
}
