# The Flexmatica homepage

The page for flexmatica.com. It is separate from the ERP, so an ERP update can't break it.

```bash
npm install
npm run dev
```

It opens at http://localhost:3100. `npm run build` writes plain files to `out/`, which any web server can serve.

- **Words and links:** `src/content.ts`. "Stock by location" and "Invoices and payments" stay off the page until `STOCK_AND_INVOICES_FIXED` is `true` there. To see them in a preview, build with `NEXT_PUBLIC_DRAFT=1`.
- **Photos:** `public/photos/`, with their sources in `photos.md`.
- **Drawings:** `src/drawings/figures.js` has our own two, and `src/components/Cube.tsx` is the cube at the top. One more comes from [Hairline](https://github.com/lucasmarkes/hairline) (MIT).
- **Logo:** `public/logo/`. Orange is `#FF5A1F`, black is `#14120F`, headings are Geist, text is Inter.

It isn't live yet. `flexmatica.com` still forwards to the app (`deploy/compose.yml`).
