# Privacy

Document bytes, filenames, checksums, extracted text, annotations, and OCR results never enter network requests. Files are read through browser File APIs. All rendering, hashing, recognition, matching, review, and export operations execute on the device. No account, paid API, external inference, analytics, advertisements, or tracking SDK is used.

Application assets and public OCR models are requested from the site's own origin, using fixed paths. The build has no private fixtures. CSP blocks third-party network connections, frames, forms, and object embeds. The application has no server processing route or remote database. A static host necessarily observes requests for application assets and public model paths; those requests contain no document data.

History is off by default. Enable it to persist results, notes, settings, and timestamps in this browser's IndexedDB. A separate opt-in is required to retain PDFs locally. Clearing history deletes both result and retained-document records; clearing all app data also removes preferences and public model caches. Public OCR models may cache independently of history. Results imported from JSON are local files, not fetched URLs.

Private development corpus: only `benchmarks/private` and `benchmarks/results/private`; both are gitignored and excluded from `dist`. Benchmark inputs are attached to a local browser file picker by Playwright, not exposed as document HTTP routes. Automated request audits inspect external origins, non-read methods, and document paths. Browser network evidence is a bounded test, not a formal proof against every future code change.

On shared devices, private browsing, browser storage eviction, browser extensions, developer tools, and operating-system access have their usual implications. Closing the page releases session OCR caches; optional local history remains until deleted. The app does not claim to secure a compromised device.
