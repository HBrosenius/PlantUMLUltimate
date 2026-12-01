/**
 * The static app-shell outline painted before the application mounts.
 *
 * `index.html` carries the same markup (with "Loading…") inside `#root`, styled by an inline
 * `<style>` there, so the first paint shows the ribbon, tab row, split panes and status bar
 * instead of a blank screen while the main chunk parses. React replaces it on its first commit;
 * the restoring state renders this component so the outline stays put until the workspace is
 * read. `AppShellSkeleton.test.tsx` keeps the two copies identical.
 */
export function AppShellSkeleton({ message }: { message: string }) {
  return (
    <div className="boot-shell" aria-busy="true">
      <div className="boot-shell-ribbon"></div>
      <div className="boot-shell-tabs"></div>
      <div className="boot-shell-panes">
        <div className="boot-shell-editor"></div>
        <div className="boot-shell-preview"></div>
      </div>
      <div className="boot-shell-status" role="status">
        {message}
      </div>
    </div>
  );
}
