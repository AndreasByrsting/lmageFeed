package scheduler

import (
	"testing"
	"time"
)

func at(s string) time.Time {
	t, err := time.ParseInLocation("2006-01-02 15:04", s, time.Local)
	if err != nil {
		panic(err)
	}
	return t
}

func TestParseValid(t *testing.T) {
	ok := []string{
		"0 1 * * *",
		"*/15 * * * *",
		"0 0 1,15 * *",
		"30 4 * * 1-5",
		"0 9-18/2 * * *",
		"@daily",
		"0 0 * * 7",
	}
	for _, expr := range ok {
		if _, err := Parse(expr); err != nil {
			t.Errorf("Parse(%q) unexpected error: %v", expr, err)
		}
	}
}

func TestParseInvalid(t *testing.T) {
	bad := []string{
		"",
		"0 1 * *",
		"0 1 * * * *",
		"60 * * * *",
		"* 24 * * *",
		"* * 0 * *",
		"*/0 * * * *",
		"a b c d e",
		"5-1 * * * *",
	}
	for _, expr := range bad {
		if _, err := Parse(expr); err == nil {
			t.Errorf("Parse(%q) should have failed", expr)
		}
	}
}

func TestMatchDaily(t *testing.T) {
	spec, err := Parse("0 1 * * *")
	if err != nil {
		t.Fatal(err)
	}
	if !spec.Match(at("2026-12-02 01:00")) {
		t.Error("01:00 should match")
	}
	if spec.Match(at("2026-12-02 01:01")) {
		t.Error("01:01 should not match")
	}
	if spec.Match(at("2026-12-02 13:00")) {
		t.Error("13:00 should not match")
	}
}

func TestNextDaily(t *testing.T) {
	spec, _ := Parse("0 1 * * *")
	next, ok := spec.Next(at("2026-12-01 20:56"))
	if !ok {
		t.Fatal("no next run")
	}
	if want := at("2026-12-02 01:00"); !next.Equal(want) {
		t.Errorf("next = %s, want %s", next, want)
	}
}

func TestNextMonthly(t *testing.T) {
	spec, _ := Parse("0 3 1 * *")
	next, ok := spec.Next(at("2026-12-15 10:00"))
	if !ok {
		t.Fatal("no next run")
	}
	if want := at("2027-01-01 03:00"); !next.Equal(want) {
		t.Errorf("next = %s, want %s", next, want)
	}
}

func TestNextWeekday(t *testing.T) {
	spec, _ := Parse("0 9 * * 1")
	// 2026-12-01 is a Tuesday; the next Monday is the 7th.
	next, ok := spec.Next(at("2026-12-01 20:56"))
	if !ok {
		t.Fatal("no next run")
	}
	if want := at("2026-12-07 09:00"); !next.Equal(want) {
		t.Errorf("next = %s, want %s", next, want)
	}
}

func TestDayOfMonthOrWeekday(t *testing.T) {
	spec, _ := Parse("0 0 1 * 1")
	// 1st of the month or any Monday, whichever comes first.
	if !spec.Match(at("2027-02-01 00:00")) {
		t.Error("1st should match")
	}
	if !spec.Match(at("2026-12-07 00:00")) {
		t.Error("Monday should match")
	}
	if spec.Match(at("2026-12-02 00:00")) {
		t.Error("Wednesday the 2nd should not match")
	}
}

func TestSundayAlias(t *testing.T) {
	a, _ := Parse("0 0 * * 7")
	b, _ := Parse("0 0 * * 0")
	if a.dow != b.dow {
		t.Error("7 and 0 must both mean Sunday")
	}
}
