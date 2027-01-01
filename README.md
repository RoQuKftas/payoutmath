# PayoutMath — GitHub Pages mirror

[![Verified Debut on Cheotseon](https://cheotseon.com/expo/verified/entry-mxqqh3qs-thed5.svg)](https://cheotseon.com/expo/cert/CS-R1-E0260)

Serves the current PayoutMath build at **https://roqukftas.github.io/payoutmath/** as a mirror of
**https://payoutmath.netlify.app/** while Netlify production deploys for the team are paused.

- Every page's `<link rel="canonical">`, `og:url`, JSON-LD, `sitemap.xml` and `robots.txt` still
  name `https://payoutmath.netlify.app/...`, so search engines and the existing Google Search
  Console property stay on the original URL. This host is a mirror, not a second site.
- Source of truth: the workspace `sites/payoutmath/` (`build.py` → `dist/`).
- The waitlist form relies on Netlify Forms; it does not submit on GitHub Pages. Use the Netlify
  site for the form until it is back, or point the form at Netlify separately.
