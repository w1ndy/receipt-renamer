# Receipt Renamer

Static front-end for batch-renaming Chinese electronic receipt PDFs and exporting the renamed files as a ZIP.

## Run

```sh
npm run serve
```

Open `http://localhost:5173`.

The app uses Tailwind CSS, PDF.js, and JSZip from CDNs. It parses uploaded PDFs in the browser, detects date, receipt type, invoice ID, and total amount, then builds filenames in this format:

```text
YYYY-MM-DD_Type_InvoiceID_AmountRMB.pdf
```

## Verify Fixtures

The PDFs under `tests/` are already renamed with the expected output pattern. To verify the parser against them:

```sh
npm test
```

This check uses the local `pdftotext` command only for fixture validation. The app itself has no backend.
