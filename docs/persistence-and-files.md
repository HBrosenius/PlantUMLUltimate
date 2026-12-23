# Persistence and files

Each page has an independent recovery identity retained in navigation state for reloads. Synchronous local journals and IndexedDB snapshots include save ordering metadata; recovery selects the newest copy for that page, with legacy/shared copies available for migration and new pages. Up to 100 recent workspace snapshots are retained. Active-project recovery and its closed state are also scoped to the page. Database initialization and recovery are bounded, and editable controls wait for hydration. Database writes are debounced by 350 ms; synchronous workspace journals update with session changes. Recovery includes source, filename, dirty state, view mode, split position, zoom, cursor position, and theme. If IndexedDB is unavailable, the application falls back to local storage and reports the actual recovery backend.

Open accepts portable `.pumlu` documents and legacy `.puml`/`.plantuml` source. Mermaid `.mmd`/`.mermaid` files are converted into a new document that keeps no handle to the Mermaid file; drop one on the main window (or the start screen) or open it with the installed app. Browsers with the File System Access API use native Open, Save, and Save As handles. Other browsers use a file upload for Open and downloads for Save As. Native file handles are intentionally held only for the current browser session. Encrypted documents keep unlocked plaintext only in memory and must be saved before closing.

Save completion targets the captured document and leaves newer edits dirty. Overlapping file operations for a document are blocked. Password protection removes plaintext workspace copies, including page journals; obsolete writes cannot reintroduce excluded plaintext. SVG export requires a successful render belonging to the active document and current source. PlantUML source export always downloads the current source.

## Follow changes on disk

A plain-text diagram (`.puml`/`.plantuml`) is normally never written back: Save offers a `.pumlu` document. **File → Follow changes on disk** shares that one file with another program. The item is shown for a standalone plain-text tab with a writable file handle, so not for `.pumlu` files, document members, collaboration tabs, or browsers without file handles (Firefox, WebKit). Turning it on asks for write permission. The setting is per tab and ends with the session, when the tab closes, or when the tab is saved as `.pumlu`.

While it is on:

- Edits are written to the file about 400 ms after the last one, and at once when the browser tab is hidden. Save and Ctrl/Cmd+S write immediately and record a "saved" version; automatic writes record none.
- The file is read again immediately before writing. If it is not what the app last saw and not what the editor says, nothing is written and the external change dialog opens. Changes are never merged automatically, because a line merge can duplicate something both sides moved. **Check again later** leaves the file and the edits alone for a minute.
- The file is checked about every second while the page is visible. A clean tab loads outside changes silently and keeps zoom, scroll position, selection and cursor; at most one "Before external reload" version is recorded per five minutes.
- The file's line endings (LF or CRLF) and byte order mark are kept.
- A failed write keeps the edits and shows the save error with Retry. It is tried again on the next edit or Save.

Only the diagram text is written. Data a plain file cannot hold, such as delivery scenarios, stays in browser recovery until you use Save as. Browsers offer no file lock, so a program that rewrites the file in the instant between the last read and the write replacing it can still be overwritten.
