package store

import (
	"path"
	"strings"
)

// Rule is one row of the path permission tree.
type Rule struct {
	RelPath         string `json:"path"`
	Visible         bool   `json:"visible"`
	RequirePassword bool   `json:"requirePassword"`
	PasswordHash    string `json:"-"`
	Inherit         bool   `json:"inherit"`
	UpdatedAt       int64  `json:"updatedAt"`
}

// Effective is the resolved policy for a single path.
type Effective struct {
	Visible      bool
	NeedPassword bool
	RulePath     string
}

// RuleSet is an immutable snapshot of the rule table, cheap enough to rebuild
// on every admin edit.
type RuleSet struct {
	byPath map[string]Rule
}

func BuildRuleSet(rules []Rule) *RuleSet {
	m := make(map[string]Rule, len(rules))
	for _, r := range rules {
		m[r.RelPath] = r
	}
	return &RuleSet{byPath: m}
}

// ancestors returns the path itself followed by every parent down to "".
func ancestors(rel string) []string {
	rel = strings.Trim(rel, "/")
	out := []string{}
	if rel == "" {
		return []string{""}
	}
	for {
		out = append(out, rel)
		parent := path.Dir(rel)
		if parent == "." || parent == "/" || parent == rel {
			break
		}
		rel = parent
	}
	return append(out, "")
}

// Effective resolves a path against the tree: hidden propagates downwards
// unconditionally, password policy comes from the nearest rule that applies.
func (rs *RuleSet) Effective(rel string) Effective {
	rel = strings.Trim(rel, "/")
	chain := ancestors(rel)

	// A hidden ancestor hides everything below it, even non-inheriting rules.
	for _, a := range chain {
		if r, ok := rs.byPath[a]; ok && !r.Visible {
			return Effective{Visible: false, RulePath: a}
		}
	}

	for i, a := range chain {
		r, ok := rs.byPath[a]
		if !ok {
			continue
		}
		if i == 0 || r.Inherit {
			return Effective{Visible: true, NeedPassword: r.RequirePassword, RulePath: a}
		}
		break
	}
	return Effective{Visible: true, RulePath: ""}
}

// Allowed reports whether the path may be listed given the session's unlocks.
func Allowed(rel string, eff Effective, unlocks []string) bool {
	if !eff.Visible {
		return false
	}
	if !eff.NeedPassword {
		return true
	}
	rel = strings.Trim(rel, "/")
	for _, u := range unlocks {
		u = strings.Trim(u, "/")
		if u == "" {
			return true
		}
		if rel == u || strings.HasPrefix(rel, u+"/") {
			return true
		}
	}
	return false
}
