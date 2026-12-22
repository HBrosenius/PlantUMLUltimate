import { AppLinkCopyDialog, type CopyView } from "./AppLinkCopyDialog";
import type { AppLinkHostProps } from "./AppLinkHost";
import { useAppLink } from "./app-link-store";
import { SharedDiagramDialog } from "./SharedDiagramDialog";

export type AppLinkPanelsProps = AppLinkHostProps & { copy: CopyView | undefined; closeCopy(): void };

export function AppLinkPanels({ copy, closeCopy, ...props }: AppLinkPanelsProps) {
  const { link } = useAppLink();
  return (
    <>
      {copy && <AppLinkCopyDialog view={copy} onClose={closeCopy} notify={props.notify} />}
      {link && <SharedDiagramDialog key={link.id} payload={link.payload} {...props} />}
    </>
  );
}
