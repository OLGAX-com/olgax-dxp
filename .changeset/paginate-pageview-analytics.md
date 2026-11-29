---
"create-olgax-site": patch
---

Fix PageViews dashboard aggregation by paginating all rows instead of truncating at 5,000 and serialize same-process view increments per page/day.
