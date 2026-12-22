import { useCallback, useMemo, useRef, useState } from "react";
import { useAppLink } from "../features/app-link/app-link-store";
import { takeOpenLink } from "../features/git/open-link-startup";

/**
 * Open/closed flags for the Git and open dialogs, the presentation overlay, the settings dialog, the reports
 * dialog, the snapshot export dialog and the Jira link task id. Returns one memoised object so consumers get a
 * stable identity until a value changes. The setters are the stable `useState` setters; `openPresentation` and
 * `openReports` are stable callbacks.
 */
export function useDialogFlags() {
  const [openWorkOpen, setOpenWorkOpen] = useState(false);
  const [openGitHubOpen, setOpenGitHubOpen] = useState(false);
  // An "Open in PlantUML Ultimate" link from a review comment (B6 R7), read once at startup.
  const [openLink, setOpenLink] = useState(takeOpenLink);
  // A link that carries a whole diagram (K7b); while one waits, the start screen is held back.
  const appLink = useAppLink();
  const [openGitLabOpen, setOpenGitLabOpen] = useState(false);
  const [proposeGitOpen, setProposeGitOpen] = useState(false);
  const [proposeNewGitHubOpen, setProposeNewGitHubOpen] = useState(false);
  const [proposeNewGitLabOpen, setProposeNewGitLabOpen] = useState(false);
  const [presentationOpen, setPresentationOpen] = useState(false);
  const presentationReturnFocus = useRef<HTMLElement | null>(null);
  const openPresentation = useCallback(() => {
    const opener = document.activeElement as HTMLElement | null;
    presentationReturnFocus.current = opener?.closest(".application-menu")?.querySelector("button") ?? opener;
    setPresentationOpen(true);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState("Editor & navigation");
  const [jiraLinkTaskId, setJiraLinkTaskId] = useState<string | undefined>();
  const [reportsOpen, setReportsOpen] = useState(false);
  const [reportsSuspended, setReportsSuspended] = useState(false);
  const [reportResource, setReportResource] = useState<string>();
  const [reportCoordinator, setReportCoordinator] = useState(false);
  const openReports = useCallback(() => {
    setReportResource(undefined);
    setReportCoordinator(false);
    setReportsSuspended(false);
    setReportsOpen(true);
  }, []);
  const [snapshotDialogOpen, setSnapshotDialogOpen] = useState(false);
  return useMemo(
    () => ({
      openWorkOpen,
      setOpenWorkOpen,
      openGitHubOpen,
      setOpenGitHubOpen,
      openLink,
      setOpenLink,
      appLink,
      openGitLabOpen,
      setOpenGitLabOpen,
      proposeGitOpen,
      setProposeGitOpen,
      proposeNewGitHubOpen,
      setProposeNewGitHubOpen,
      proposeNewGitLabOpen,
      setProposeNewGitLabOpen,
      presentationOpen,
      setPresentationOpen,
      presentationReturnFocus,
      openPresentation,
      settingsOpen,
      setSettingsOpen,
      settingsCategory,
      setSettingsCategory,
      jiraLinkTaskId,
      setJiraLinkTaskId,
      reportsOpen,
      setReportsOpen,
      reportsSuspended,
      setReportsSuspended,
      reportResource,
      setReportResource,
      reportCoordinator,
      setReportCoordinator,
      openReports,
      snapshotDialogOpen,
      setSnapshotDialogOpen,
    }),
    [
      openWorkOpen,
      openGitHubOpen,
      openLink,
      appLink,
      openGitLabOpen,
      proposeGitOpen,
      proposeNewGitHubOpen,
      proposeNewGitLabOpen,
      presentationOpen,
      openPresentation,
      settingsOpen,
      settingsCategory,
      jiraLinkTaskId,
      reportsOpen,
      reportsSuspended,
      reportResource,
      reportCoordinator,
      openReports,
      snapshotDialogOpen,
    ],
  );
}
