---
"maestrokit": patch
---

`maestrokit update` now stops when the project was set up with a newer version than the one running (for example an old global copy), and tells you how to run the right version; `--force` goes back on purpose. A file you edited to exactly the new content is no longer listed as kept.
