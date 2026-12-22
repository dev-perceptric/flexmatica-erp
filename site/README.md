# The Flexmatica homepage

The page for flexmatica.com. It is separate from the ERP, so an ERP update can't break it.

```bash
npm install
npm run dev
```

It opens at http://localhost:3100. `npm run build` writes plain files to `out/`, which any web server can serve.

- **Words and links:** `src/content.ts`. Set `PURCHASING` to `true` there once buying from suppliers works in the app.
- **Photos:** `public/photos/`, with their sources in `photos.md`.
- **Drawings:** `src/drawings/figures.js` has our own two. The rest come from [Hairline](https://github.com/lucasmarkes/hairline) (MIT).
- **Logo:** `public/logo/`. Orange is `#FF5A1F`, black is `#14120F`, headings are Outfit, text is Figtree.

It isn't live yet. `flexmatica.com` still forwards to the app (`deploy/compose.yml`).
