# Web fonts

Typography was checked against the live Gettysburg College site on October 14, 2026:

- [College stylesheet](https://www.gettysburg.edu/themes/custom/gettysburg_college/css/main.css): Fort Condensed for display headings, DM Sans for body/UI, Libre Baskerville for serif accents.
- [Google Fonts stylesheet](https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&display=swap): source of the local WOFF2 subsets.

This app uses Libre Baskerville for the welcome heading and advisor replies, and DM Sans for interface text and reply headings. The DM Sans italic is loaded so emphasis has a real italic if replies move to the sans.

DM Sans (normal and italic) and Libre Baskerville normal are variable fonts covering weights 400–700. The DM Sans italic subsets come from `https://fonts.googleapis.com/css2?family=DM+Sans:ital,wght@1,400..700`. Libre Baskerville italic is used at weight 400. Both latin and latin-ext subsets are included to support accented names. The fonts use `font-display: swap`.

The Google Fonts sources and licenses are available at:

- https://github.com/google/fonts/tree/main/ofl/dmsans (`dmsans-OFL.txt`)
- https://github.com/google/fonts/tree/main/ofl/librebaskerville (`librebaskerville-OFL.txt`)

The older Avant Garde and Mrs Eaves assets remain for reference and are no longer loaded by the app.
