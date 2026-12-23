import { requestRepository } from "./features/repository/repository-entry";
import { requestAppLinkCopy } from "./features/app-link/app-link-store";
import { memo, useEffect, useRef, useState } from "react";

function FileMenuView({
  canExport,
  saving = false,
  onNew,
  onNewProject,
  onOpen,
  onOpenRecent,
  onOpenGitHub,
  onOpenGitLab,
  onProposeNewOnGitHub,
  onProposeNewOnGitLab,
  onOpenProject,
  onProjectConnections,
  projectName,
  onSave,
  onSaveAs,
  following = false,
  onToggleFollow,
  onSaveAsStarter,
  onVersionHistory,
  onDocumentSettings,
  onBackup,
  onRestore,
  onExportPreview,
  onShareLink,
  onExportSource,
  onExportSvg,
  onExportPng,
  onExportPdf,
  onExportSnapshot,
  onCopyImage,
  onCopyMarkdown,
  onCopyConfluence,
  kindCopy,
}: {
  canExport: boolean;
  saving?: boolean;
  onNew(): void;
  onNewProject?: (() => void) | undefined;
  onOpen(): void;
  onOpenRecent?: (() => void) | undefined;
  onOpenGitHub?: (() => void) | undefined;
  /** Set only once a GitLab token is set. */
  onOpenGitLab?: (() => void) | undefined;
  /** Set only for a tab that is not linked to a Git host yet. */
  onProposeNewOnGitHub?: (() => void) | undefined;
  /** Set only for such a tab once a GitLab token is set. */
  onProposeNewOnGitLab?: (() => void) | undefined;
  onOpenProject?: (() => void) | undefined;
  onProjectConnections?: (() => void) | undefined;
  projectName?: string | undefined;
  onSave(): void;
  onSaveAs(): void;
  following?: boolean;
  /** Set only when the active tab can follow its file. */
  onToggleFollow?: (() => void) | undefined;
  onSaveAsStarter?: (() => void) | undefined;
  onVersionHistory(): void;
  onDocumentSettings?: (() => void) | undefined;
  onBackup(): void;
  onRestore(): void;
  onExportPreview?: (() => void) | undefined;
  onShareLink?: (() => void) | undefined;
  onExportSource(): void;
  onExportSvg(): void;
  onExportPng(): void;
  onExportPdf(): void;
  onExportSnapshot(): void;
  onCopyImage(): void;
  onCopyMarkdown(): void;
  onCopyConfluence(): void;
  /** The open kind's own copy command (the Kanban board's). */
  kindCopy?: { label: string; run(): void } | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<"project" | "new" | "open" | "export">();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const close = (restoreFocus = false) => {
    setOpen(false);
    setActiveSubmenu(undefined);
    if (restoreFocus) requestAnimationFrame(() => trigger.current?.focus());
  };
  const run = (action: () => void) => {
    trigger.current?.focus();
    close();
    action();
  };

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      }
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", keyboard);
    };
  }, [open]);

  const focusMenuItem = (direction: 1 | -1) => {
    const menu = document.activeElement?.closest('[role="menu"]') ?? root.current?.querySelector('[role="menu"]');
    const items = [
      ...(menu?.querySelectorAll<HTMLButtonElement>(
        ':scope > button[role^="menuitem"]:not(:disabled), :scope > .application-submenu > button[role="menuitem"]:not(:disabled)',
      ) ?? []),
    ];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(current + direction + items.length) % items.length]?.focus();
  };

  return (
    <div className="application-menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          setActiveSubmenu(undefined);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus());
          }
        }}
      >
        File
      </button>
      {open && (
        <div
          className="application-menu-panel"
          role="menu"
          aria-label="File"
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              focusMenuItem(event.key === "ArrowDown" ? 1 : -1);
            }
            if (event.key === "ArrowRight") {
              const button = document.activeElement as HTMLButtonElement;
              if (button?.getAttribute("aria-haspopup") !== "menu") return;
              event.preventDefault();
              button.click();
              requestAnimationFrame(() =>
                button.parentElement
                  ?.querySelector<HTMLButtonElement>(':scope > [role="menu"] > [role="menuitem"]:not(:disabled)')
                  ?.focus(),
              );
            }
            if (event.key === "ArrowLeft") {
              const submenu = document.activeElement?.closest(".application-submenu-panel")?.parentElement;
              if (!submenu) return;
              event.preventDefault();
              setActiveSubmenu(undefined);
              submenu.querySelector<HTMLButtonElement>(":scope > button")?.focus();
            }
          }}
        >
          {onProjectConnections && (
            <div className="application-submenu" onPointerEnter={() => setActiveSubmenu("project")}>
              <button
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={activeSubmenu === "project"}
                onClick={() => setActiveSubmenu("project")}
              >
                <span>Document: {projectName}</span>
                <span aria-hidden="true">›</span>
              </button>
              {activeSubmenu === "project" && (
                <div className="application-menu-panel application-submenu-panel" role="menu" aria-label="Document">
                  <button role="menuitem" onClick={() => run(onProjectConnections)}>
                    Diagram connections
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="application-submenu" onPointerEnter={() => setActiveSubmenu("new")}>
            <button
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={activeSubmenu === "new"}
              onClick={() => setActiveSubmenu("new")}
            >
              <span>New</span>
              <span aria-hidden="true">›</span>
            </button>
            {activeSubmenu === "new" && (
              <div className="application-menu-panel application-submenu-panel" role="menu" aria-label="New">
                <button
                  role="menuitem"
                  title="Add to this document or create a separate file"
                  onClick={() => run(onNew)}
                >
                  Diagram…
                </button>
                {onNewProject && (
                  <button
                    role="menuitem"
                    title="A document contains multiple diagrams"
                    onClick={() => run(onNewProject)}
                  >
                    Document…
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="application-submenu" onPointerEnter={() => setActiveSubmenu("open")}>
            <button
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={activeSubmenu === "open"}
              onClick={() => setActiveSubmenu("open")}
            >
              <span>Open</span>
              <span aria-hidden="true">›</span>
            </button>
            {activeSubmenu === "open" && (
              <div className="application-menu-panel application-submenu-panel" role="menu" aria-label="Open">
                <button role="menuitem" onClick={() => run(onOpen)}>
                  Diagram…
                </button>
                {onOpenRecent && (
                  <button role="menuitem" onClick={() => run(onOpenRecent)}>
                    Recent files & import…
                  </button>
                )}
                {onOpenGitHub && (
                  <button role="menuitem" onClick={() => run(onOpenGitHub)}>
                    From GitHub…
                  </button>
                )}
                {onOpenGitLab && (
                  <button role="menuitem" onClick={() => run(onOpenGitLab)}>
                    From GitLab…
                  </button>
                )}
                {onOpenGitHub && (
                  <button role="menuitem" onClick={() => run(() => requestRepository("github"))}>
                    Repository from GitHub…
                  </button>
                )}
                {onOpenGitLab && (
                  <button role="menuitem" onClick={() => run(() => requestRepository("gitlab"))}>
                    Repository from GitLab…
                  </button>
                )}
                {onOpenProject && (
                  <button role="menuitem" onClick={() => run(onOpenProject)}>
                    Document…
                  </button>
                )}
              </div>
            )}
          </div>
          {onProposeNewOnGitHub && (
            <button role="menuitem" onClick={() => run(onProposeNewOnGitHub)}>
              Propose as new file on GitHub…
            </button>
          )}
          {onProposeNewOnGitLab && (
            <button role="menuitem" onClick={() => run(onProposeNewOnGitLab)}>
              Propose as new file on GitLab…
            </button>
          )}
          <button
            role="menuitem"
            disabled={saving}
            title={saving ? "Saving is in progress" : undefined}
            onClick={() => run(onSave)}
          >
            <span>Save</span>
            <kbd aria-hidden="true">Ctrl/Cmd+S</kbd>
          </button>
          <button
            role="menuitem"
            disabled={saving}
            title={saving ? "Saving is in progress" : undefined}
            onClick={() => run(onSaveAs)}
          >
            Save as…
          </button>
          {onToggleFollow && (
            <button role="menuitemcheckbox" aria-checked={following} onClick={() => run(onToggleFollow)}>
              <span>Follow changes on disk</span>
              <span aria-hidden="true">{following ? "✓" : ""}</span>
            </button>
          )}
          {onSaveAsStarter && (
            <button role="menuitem" onClick={() => run(onSaveAsStarter)}>
              Save as starter…
            </button>
          )}
          <button role="menuitem" onClick={() => run(onVersionHistory)}>
            Version history…
          </button>
          <button role="menuitem" onClick={() => run(() => onDocumentSettings?.())}>
            Document settings…
          </button>
          <span className="menu-separator" role="separator" />
          <button role="menuitem" onClick={() => run(onBackup)}>
            Workspace backup…
          </button>
          <button role="menuitem" onClick={() => run(onRestore)}>
            Workspace restore…
          </button>
          <span className="menu-separator" role="separator" />
          <div className="application-submenu" onPointerEnter={() => setActiveSubmenu("export")}>
            <button
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={activeSubmenu === "export"}
              onClick={() => setActiveSubmenu("export")}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  event.stopPropagation();
                  setActiveSubmenu("export");
                  requestAnimationFrame(() =>
                    root.current
                      ?.querySelector<HTMLButtonElement>('.application-submenu-panel [role="menuitem"]')
                      ?.focus(),
                  );
                }
              }}
            >
              <span>Export</span>
              <span aria-hidden="true">›</span>
            </button>
            {activeSubmenu === "export" && (
              <div className="application-menu-panel application-submenu-panel" role="menu" aria-label="Export">
                {onExportPreview && (
                  <button role="menuitem" onClick={() => run(onExportPreview)}>
                    Export…
                  </button>
                )}
                {onShareLink && (
                  <button role="menuitem" onClick={() => run(onShareLink)}>
                    Link and embed…
                  </button>
                )}
                <button role="menuitem" onClick={() => run(onExportSource)}>
                  Source
                </button>
                <button
                  role="menuitem"
                  disabled={!canExport}
                  title={!canExport ? "Wait for the current diagram preview to finish rendering" : undefined}
                  onClick={() => run(onExportSvg)}
                >
                  Quick download SVG
                </button>
                <button
                  role="menuitem"
                  disabled={!canExport}
                  title={!canExport ? "Wait for the current diagram preview to finish rendering" : undefined}
                  onClick={() => run(onExportPng)}
                >
                  Quick download PNG
                </button>
                <button
                  role="menuitem"
                  disabled={!canExport}
                  title={!canExport ? "Wait for the current diagram preview to finish rendering" : undefined}
                  onClick={() => run(onExportPdf)}
                >
                  Quick download PDF
                </button>
                <button
                  role="menuitem"
                  disabled={!canExport}
                  title={
                    !canExport
                      ? "Wait for the current diagram preview to finish rendering"
                      : "One self-contained HTML file that opens offline, without the source"
                  }
                  onClick={() => run(onExportSnapshot)}
                >
                  Snapshot (HTML)
                </button>
                <span className="menu-separator" role="separator" />
                <button
                  role="menuitem"
                  disabled={!canExport}
                  title={!canExport ? "Wait for the current diagram preview to finish rendering" : undefined}
                  onClick={() => run(onCopyImage)}
                >
                  Copy image
                </button>
                <button
                  role="menuitem"
                  title="Copy the source as a fenced plantuml code block"
                  onClick={() => run(onCopyMarkdown)}
                >
                  Copy as Markdown
                </button>
                {kindCopy && (
                  <button role="menuitem" onClick={() => run(kindCopy.run)}>
                    {kindCopy.label}
                  </button>
                )}
                <button
                  role="menuitem"
                  title="Copy a link that contains the whole diagram"
                  onClick={() => run(requestAppLinkCopy)}
                >
                  Copy app link
                </button>
                <button
                  role="menuitem"
                  title="Copy wiki markup for the PlantUML for Confluence macro"
                  onClick={() => run(onCopyConfluence)}
                >
                  Copy for Confluence
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Skips re-rendering while its props are unchanged; callers pass stable handlers. */
export const FileMenu = memo(FileMenuView);
