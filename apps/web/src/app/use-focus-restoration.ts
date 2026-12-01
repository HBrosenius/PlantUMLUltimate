import { useCallback, type RefObject } from "react";
import type { SemanticSymbolOccurrence } from "../semantic-symbol-provider";

export interface useFocusRestorationInputs {
  lastDiagramFocus: RefObject<HTMLElement | SVGElement | undefined>;
  lastDiagramFocusSelector: RefObject<string | undefined>;
  pendingDiagramFocusSelector: RefObject<string | undefined>;
  renameReturnFocus: RefObject<HTMLElement | SVGElement | undefined>;
  workspaceElement: RefObject<HTMLElement | null>;
}

export function useFocusRestoration({
  lastDiagramFocus,
  lastDiagramFocusSelector,
  pendingDiagramFocusSelector,
  renameReturnFocus,
  workspaceElement,
}: useFocusRestorationInputs) {
  const restorePreviousFocus = useCallback(
    (preferred?: HTMLElement | SVGElement) => {
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => {
          const remembered = lastDiagramFocusSelector.current
            ? document.querySelector<HTMLElement | SVGElement>(lastDiagramFocusSelector.current)
            : undefined;
          const target = preferred?.isConnected ? preferred : (remembered ?? lastDiagramFocus.current);
          if (target?.isConnected) target.focus({ preventScroll: true });
          else workspaceElement.current?.focus({ preventScroll: true });
        }),
      );
    },
    [lastDiagramFocus, lastDiagramFocusSelector, workspaceElement],
  );
  const restoreRenamedDiagramFocus = useCallback(
    (kind: SemanticSymbolOccurrence["kind"], key: string | undefined) => {
      if (!key || !renameReturnFocus.current?.closest(".diagram")) {
        restorePreviousFocus(renameReturnFocus.current);
        return;
      }
      const attribute =
        kind === "task"
          ? "data-task-id"
          : kind === "participant"
            ? "data-sequence-participant-id"
            : kind === "actor" || kind === "usecase" || kind === "usecase-package"
              ? "data-usecase-object-id"
              : kind === "class-entity" || kind === "class-package"
                ? "data-class-object-id"
                : kind === "activity-action" || kind === "activity-partition"
                  ? "data-activity-object-id"
                  : kind === "wbs-node"
                    ? "data-wbs-node-id"
                    : kind === "c4-element"
                      ? "data-c4-object-id"
                      : kind === "state"
                        ? "data-state-object-id"
                        : undefined;
      // A state shape is keyed `state:NAME` on the canvas; every other kind is keyed by its own id.
      const value = kind === "state" ? `state:${key}` : key;
      const selector = attribute
        ? `[${attribute}="${CSS.escape(value)}"][tabindex], [${attribute}="${CSS.escape(value)}"] [tabindex]`
        : undefined;
      pendingDiagramFocusSelector.current = selector;
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => {
          const target = selector ? document.querySelector<HTMLElement | SVGElement>(selector) : undefined;
          if (target) {
            pendingDiagramFocusSelector.current = undefined;
            lastDiagramFocus.current = target;
            lastDiagramFocusSelector.current = selector;
            target.focus({ preventScroll: true });
          } else restorePreviousFocus();
        }),
      );
    },
    [lastDiagramFocus, lastDiagramFocusSelector, pendingDiagramFocusSelector, renameReturnFocus, restorePreviousFocus],
  );

  return { restorePreviousFocus, restoreRenamedDiagramFocus };
}
