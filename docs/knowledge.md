# Versioned Knowledge documents and source sync

## Documents
**Knowledge → Add document** previews extracted text from PDF (≤100 pages, no
OCR), DOCX, XLSX, Markdown or plain text (≤5 MB upload, ≤50,000 characters;
Excel skips hidden sheets/rows/columns and reads cached values without running
formulas). New documents default to private; owners can share with a role or
team, set an expiry (from midnight UTC; excluded from future retrieval and
scheduled refreshes, history remains), and review/restore up to 20 prior
revisions in **Manage** (restoring copies text into the editor).

## Source sync
Administrators configure **Admin → Connectors → Knowledge source**: one HTTPS
resource per connector, read-only token, direct endpoint without redirects,
≤500,000-byte responses. GitLab expects a raw text file (`PRIVATE-TOKEN`
header); SharePoint a text response and Confluence page JSON
(`body.storage.value`), both bearer-authenticated; ServiceNow articles sync
the same way (see `docs/marketplace.md`). Start the first private import in
**Knowledge → Sync sources**; the importing admin owns it, optional hourly
refresh keeps its Virgo audience, and after a connector change the owner must
reconnect manually and the document becomes private again.

## Retrieval and limits
Chat keyword search considers the latest 100 accessible documents unless one
is selected. Hybrid search combines keywords with indexed passages when
pgvector and `EMBEDDING_MODEL` are configured — use **Index** after importing,
editing or refreshing; older vectors are ignored. Citation page/sheet labels
come from markers in extracted text. Virgo does not crawl directories, renew
tokens, or copy upstream access permissions — review the Virgo audience
separately.

## Revision review (v0.6.0-alpha)

Knowledge revisions go through review before they replace the published version, collections can be filtered, retrieval diagnostics show which passages an answer used, and answer ratings are private to the rater. Migration `0055_knowledge_review`.
