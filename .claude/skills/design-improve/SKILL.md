---
name: design-improve
description: Run after coding any UI component, page, or feature — before pushing or requesting review. Checks Figma fidelity if a reference exists, audits the design across all dimensions, then activates only the improvement skills needed. Smart routing — diagnose first, fix only what scores below passing, always end with polish, code review, and optional user validation.
---

# Design Improve

Diagnose first. Fix only what's failing. Polish last.

---

## Step 0 — Figma Reference Check (conditional)

If a Figma reference exists for this component or page:

Read and invoke `~/.claude/skills/figma-qa/SKILL.md`. It compares the live implementation against Figma intent — token accuracy, visual hierarchy, variant coverage.

Add any high-severity deviations to the priority list in Step 1. Treat token violations and missing variants as P0 issues.

If no Figma reference exists: skip this step.

---

## Step 1 — Diagnose

### Run `audit`
Read and invoke the `audit` skill. It scores:
- Accessibility (0–4)
- Performance (0–4)
- Theming (0–4)
- Responsive (0–4)
- Anti-patterns (0–4)

Overall health score out of 100. Issues tagged P0–P3.

### Run `critique`
Read and invoke the `critique` skill. It scores via Nielsen heuristics (0–40) and checks for:
- Visual hierarchy and cognitive load
- Emotional journey and discoverability
- AI slop tells (generic fonts, uniform rounding, purple gradients, etc.)

### Compile priority list
Merge both reports (plus any Figma deviations from Step 0) into a single issue list ordered by severity. Note which dimensions scored below 3/4. These are your routing inputs for Step 2.

---

## Step 2 — Smart Routing

Only activate skills for dimensions that are actually failing. Read each skill file and follow its full instructions.

All skill files live at `~/.claude/skills/[skill-name]/SKILL.md`.

| Failing dimension | Skills to run |
|-------------------|---------------|
| Layout / spacing score low | `arrange` → then `adapt` |
| Typography score low | `typeset` |
| Color flat or monochromatic | `colorize` |
| Performance score low (LCP, INP, CLS) | `optimize` |
| Design feels generic / AI-default | `high-end-visual-design` → then `bolder` |
| Design feels busy / aggressive | `quieter` → then `distill` |
| Motion missing or easing wrong | `animate` → then `emil-design-eng` |
| Interaction details weak (hover, press, spring, haptics) | `emil-design-eng` |
| Delight or personality absent | `delight` |
| Copy unclear or robotic | `clarify` |
| Design system drift detected | `normalize` |
| Accessibility failures found | `web-accessibility` |
| Onboarding or empty states weak | `onboard` |
| Figma token/variant deviations | address via `normalize` + manual fixes |
| User wants to exceed safe defaults | `overdrive` |

**Order matters:** structure fixes before color, color before motion, motion before copy, copy before system. Performance and Figma deviations run first — don't wait until the end.

---

## Step 3 — Always: Polish + Code Review

After all dimension-specific improvements are done, always run both:

**Polish:** Read `~/.claude/skills/polish/SKILL.md` and follow its full instructions:
- Alignment, spacing consistency, micro-details
- Interaction states (hover, focus, active, disabled)
- Content and iconography consistency
- Cross-device and edge case check

**Code Review:** Invoke `superpowers:code-reviewer`:
- Review all changed code against the improvement intent
- Address CRITICAL and HIGH issues before marking done
- Surface MEDIUM issues in the report for follow-up

---

## Step 4 — User Validation (recommended for significant changes)

When improvements touch a critical user flow or are substantial, validate with real user simulation:

Read and invoke `~/.claude/skills/user-testing/SKILL.md` targeting the improved component or page. Surface friction, exclusion, or delight signals the code review can't catch.

If user-testing surfaces P0 UX issues: return to Step 2 and route accordingly.

---

## Output: Improvement Report

```
## Design Improvement Report — [component/page name]

### Figma Reference
[Fidelity status or "No Figma reference"]

### Before Scores
Audit health: [score]/100
Critique (heuristics): [score]/40
Failing dimensions: [list]

### Improvements Made
[Skill] → [what specifically changed]
[Skill] → [what specifically changed]

### Code Review
[CRITICAL/HIGH issues found and resolved, or "Clean"]

### User Validation
[Key findings or "Skipped"]

### After
Audit health: [re-run score] /100
Remaining P0 issues: [list or "none"]
```

---

## Credits

This skill orchestrates:

| Skill | Author | Source |
|-------|--------|--------|
| `figma-qa` | Marie Spreitzer | — |
| `audit` | Paul Bakaus | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) |
| `bolder`, `quieter`, `distill`, `normalize`, `polish` | Paul Bakaus | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) |
| `arrange`, `adapt`, `typeset`, `colorize` | Marie Claire Dean | [Owl-Listener/designer-skills](https://github.com/Owl-Listener/designer-skills) |
| `animate`, `delight`, `clarify`, `onboard` | Marie Claire Dean | [Owl-Listener/designer-skills](https://github.com/Owl-Listener/designer-skills) |
| `web-accessibility` | Vercel Labs | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) |
| `optimize` | Marie Spreitzer | — |
| `high-end-visual-design` | leonxlnx | [leonxlnx/taste-skill](https://github.com/leonxlnx/taste-skill) |
| `overdrive` | Marie Spreitzer | — |
| `emil-design-eng` | Unknown | — |
| `critique` | Unknown | — |
| `superpowers:code-reviewer` | Jesse Vincent | [obra/superpowers](https://github.com/obra/superpowers) |
| `user-testing` | Marie Spreitzer | — |

Bundle designed by [Marie Spreitzer](https://github.com/mariespreitzer).
