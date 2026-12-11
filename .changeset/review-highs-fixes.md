---
"maestrokit": patch
"maestrokit-vibe": patch
---

Fixes found in review. The stale check now reads a Sources row whose file name has no backticks, and lists as new only the source files the code map would index (no tests, READMEs, images or JSON). The close check reports a changed source file that no knowledge note lists (NO-NOTE); a "Knowledge: none" line in the part's status file turns that off. The vibe assistant's small-change path now ends on verify instead of the close check, makes an empty first commit in a repository with no commit yet, and its assistant rule says it is for the main conversation only. The Claude Code mk commands can no longer be started by the model, only by you.
