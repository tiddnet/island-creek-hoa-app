# Product

## In one sentence
Island Creek HOA tools: a directory of the community's lots and a live roll call for board meetings, so the board can count who is present, check quorum, and record motions, votes and notes.

## Who uses it
HOA board members running meetings (primary, a few people), and owners browsing the directory (occasional). 16 lots in the community. Real owner data lives in Firestore, never in this repo.

## The core job
Run a meeting where every decision is valid: mark lots present, see at a glance whether quorum is met, record each motion and each lot's yes/no/abstain vote, keep shared notes.

## Context of use
Board member on a laptop at the meeting; phone must also work. Several people may have the page open at once; changes appear on every device within about a second. Used a few times a year, so nothing can need re-learning.

## What they fear going wrong
Quorum is wrong, so a vote isn't valid (primary fear). Also: losing what was recorded, someone else changing it, looking disorganized in front of neighbors.

## Vocabulary sources
HOA language from the app itself and docs/ARCHITECTURE.md: lot, owner, present, quorum, motion, vote, notes. No support tickets or interviews yet.

## Brand
Calm coastal: soft blue-green accent, lots of white space, soft corners. Personality words: calm, clear, trustworthy. Voice: plain and neutral.
