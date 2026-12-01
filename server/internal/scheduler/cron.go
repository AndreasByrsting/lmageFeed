package scheduler

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Spec is a parsed five-field cron expression: minute hour day-of-month month
// day-of-week. Lists, ranges and steps are supported; names are not.
type Spec struct {
	minute uint64
	hour   uint64
	dom    uint64
	month  uint64
	dow    uint64

	domStar bool
	dowStar bool

	expr string
}

// String returns the expression the spec was built from.
func (s *Spec) String() string { return s.expr }

var aliases = map[string]string{
	"@hourly":   "0 * * * *",
	"@daily":    "0 0 * * *",
	"@midnight": "0 0 * * *",
	"@weekly":   "0 0 * * 0",
	"@monthly":  "0 0 1 * *",
	"@yearly":   "0 0 1 1 *",
	"@annually": "0 0 1 1 *",
}

// Parse validates a cron expression and returns its compiled form.
func Parse(expr string) (*Spec, error) {
	e := strings.TrimSpace(expr)
	if e == "" {
		return nil, fmt.Errorf("请输入 cron 表达式")
	}
	if a, ok := aliases[strings.ToLower(e)]; ok {
		e = a
	}
	fields := strings.Fields(e)
	if len(fields) != 5 {
		return nil, fmt.Errorf("需要 5 个字段（分 时 日 月 周），当前 %d 个", len(fields))
	}

	spec := &Spec{expr: strings.Join(fields, " ")}
	var err error

	if spec.minute, _, err = parseField(fields[0], 0, 59); err != nil {
		return nil, fmt.Errorf("分钟字段：%w", err)
	}
	if spec.hour, _, err = parseField(fields[1], 0, 23); err != nil {
		return nil, fmt.Errorf("小时字段：%w", err)
	}
	if spec.dom, spec.domStar, err = parseField(fields[2], 1, 31); err != nil {
		return nil, fmt.Errorf("日期字段：%w", err)
	}
	if spec.month, _, err = parseField(fields[3], 1, 12); err != nil {
		return nil, fmt.Errorf("月份字段：%w", err)
	}
	if spec.dow, spec.dowStar, err = parseField(fields[4], 0, 7); err != nil {
		return nil, fmt.Errorf("星期字段：%w", err)
	}
	// Both 0 and 7 mean Sunday.
	if spec.dow&(1<<7) != 0 {
		spec.dow = spec.dow&^(1<<7) | 1
	}
	return spec, nil
}

// parseField compiles one field into a bitset and reports whether it was "*".
func parseField(field string, min, max int) (uint64, bool, error) {
	star := field == "*"
	var bits uint64

	for _, part := range strings.Split(field, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			return 0, star, fmt.Errorf("存在空项")
		}

		step := 1
		rng := part
		if i := strings.Index(part, "/"); i >= 0 {
			n, err := strconv.Atoi(part[i+1:])
			if err != nil || n <= 0 {
				return 0, star, fmt.Errorf("步长 %q 无效", part[i+1:])
			}
			step = n
			rng = part[:i]
		}

		lo, hi := min, max
		switch {
		case rng == "*" || rng == "?":
			// full range
		case strings.Contains(rng, "-"):
			a, b, ok := cutRange(rng)
			if !ok {
				return 0, star, fmt.Errorf("区间 %q 无效", rng)
			}
			lo, hi = a, b
		default:
			n, err := strconv.Atoi(rng)
			if err != nil {
				return 0, star, fmt.Errorf("数值 %q 无效", rng)
			}
			lo, hi = n, n
		}

		if lo < min || hi > max || lo > hi {
			return 0, star, fmt.Errorf("%d-%d 超出范围 %d-%d", lo, hi, min, max)
		}
		for v := lo; v <= hi; v += step {
			bits |= 1 << uint(v)
		}
	}
	return bits, star, nil
}

func cutRange(s string) (int, int, bool) {
	i := strings.Index(s, "-")
	a, err1 := strconv.Atoi(s[:i])
	b, err2 := strconv.Atoi(s[i+1:])
	if err1 != nil || err2 != nil {
		return 0, 0, false
	}
	return a, b, true
}

// dayMatch applies the classic cron rule: when both day fields are restricted,
// either of them may match.
func (s *Spec) dayMatch(t time.Time) bool {
	domOK := s.dom&(1<<uint(t.Day())) != 0
	dowOK := s.dow&(1<<uint(t.Weekday())) != 0
	if s.domStar || s.dowStar {
		return domOK && dowOK
	}
	return domOK || dowOK
}

// Match reports whether t (minute precision) satisfies the expression.
func (s *Spec) Match(t time.Time) bool {
	if s.minute&(1<<uint(t.Minute())) == 0 {
		return false
	}
	if s.hour&(1<<uint(t.Hour())) == 0 {
		return false
	}
	if s.month&(1<<uint(t.Month())) == 0 {
		return false
	}
	return s.dayMatch(t)
}

// Next returns the first matching minute strictly after t.
func (s *Spec) Next(after time.Time) (time.Time, bool) {
	t := after.Truncate(time.Minute).Add(time.Minute)
	// Four years covers every day/weekday combination, leap day included.
	limit := after.AddDate(4, 0, 0)

	for t.Before(limit) {
		if s.month&(1<<uint(t.Month())) == 0 || !s.dayMatch(t) {
			t = midnight(t).AddDate(0, 0, 1)
			continue
		}
		y, mo, d := t.Date()
		for h := t.Hour(); h < 24; h++ {
			if s.hour&(1<<uint(h)) == 0 {
				continue
			}
			mStart := 0
			if h == t.Hour() {
				mStart = t.Minute()
			}
			for m := mStart; m < 60; m++ {
				if s.minute&(1<<uint(m)) != 0 {
					return time.Date(y, mo, d, h, m, 0, 0, t.Location()), true
				}
			}
		}
		t = midnight(t).AddDate(0, 0, 1)
	}
	return time.Time{}, false
}

func midnight(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
}
