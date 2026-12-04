---
name: Board member
slug: board-member
primary: true
density: 1.1
---

# Board member

## Job to be done
When I run an HOA meeting, I want to count who is present, see whether quorum is met, and record each motion and vote, so I can be sure every decision is valid. Success: the tally and quorum status are right, and nothing recorded is lost.

## Context
- **Frequency:** occasional (a few meetings a year)
- **Devices & environment:** laptop at the meeting; phone also works
- **Time pressure & interruptions:** live meeting, people talking, constant interruptions

## Expertise
- **Domain:** intermediate. Use domain terms: yes (quorum, motion, abstain)
- **Tool:** novice. Keyboard shortcuts, dense tables: no

## Vocabulary
- **Words they use:** lot, owner, present, quorum, motion, vote, yes, no, abstain, notes
- **Words that confuse them:** check-in, record, session, sync, document, payload

## Anxieties
| Fear | Design response |
|---|---|
| Quorum is wrong | Show "X of 16 lots present" and quorum met / not met prominently, always visible, updated live |
| Losing what was recorded | Autosave with a visible saved state; never lose input on reconnect |
| Someone else changes it | Show that the page is live and shared; keep changes visible, not silent |
| Looking disorganized | One clear screen, large tap targets, nothing to hunt for |

## Journeys
### Run a meeting
Trigger: the meeting starts → Open roll call → Mark lots present as owners arrive → Confirm quorum is met → Record a motion → Mark each lot yes / no / abstain → Add notes → Success: tally and quorum correct, everything saved. After: the record stays for that day.

| Step | Screen | Vita pattern | Components |
|---|---|---|---|
| 1 | Roll call | list with toggles | to be chosen with the designer |

## Design implications
- **Density:** 1.1, comfortable (touch targets, glanceable on a phone)
- **Primary patterns:** a list of lots with toggles, a status summary, a simple form for motions and notes
- **Tone:** neutral, plain
- **Never:** make quorum ambiguous, hide a saved/unsaved state, or use jargon
