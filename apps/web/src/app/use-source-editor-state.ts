import { useEffect, useMemo, useState } from "react";
import type { SourceRepairRequest } from "../CodeEditor";
import type { RepairCategory } from "../remaining-repair-summary";
import type { SemanticRenameRequest, SemanticSymbolOccurrence } from "../semantic-symbol-provider";

export interface UseSourceEditorStateInputs {
  activeId: string;
  source: string;
}

export type SourceSymbolRef = Pick<SemanticSymbolOccurrence, "kind" | "key">;
export type SourceSymbolMenu = { position?: number; occurrence?: SemanticSymbolOccurrence; x: number; y: number };
export type ClassMemberMenu = { entityId: string; memberId: string; x: number; y: number };
export type ReferenceSymbol = { kind: SemanticSymbolOccurrence["kind"]; key: string; label: string };
export type SourceSelectionRequest = { from: number; to: number };
export type RepairCategoryFilter = { source: string; documentId: string; category: RepairCategory };

/**
 * Transient source-editor state: the symbol under the cursor, rename and reference requests, the symbol and
 * class-member menus, repair and selection requests, the repair category filter and the repair host element.
 * Returns one memoised object so consumers get a stable identity until one of the values changes. The setters are
 * the stable `useState` setters.
 */
export function useSourceEditorState({ activeId, source }: UseSourceEditorStateInputs) {
  const [sourceSymbol, setSourceSymbol] = useState<SourceSymbolRef>();
  const [sourceSymbolPosition, setSourceSymbolPosition] = useState<number>();
  const [renameSymbol, setRenameSymbol] = useState<SemanticRenameRequest>();
  const [symbolMenu, setSymbolMenu] = useState<SourceSymbolMenu>();
  const [classMemberMenu, setClassMemberMenu] = useState<ClassMemberMenu>();
  const [referenceSymbol, setReferenceSymbol] = useState<ReferenceSymbol>();
  const [repairRequest, setRepairRequest] = useState<SourceRepairRequest>();
  const [selectionRequest, setSelectionRequest] = useState<SourceSelectionRequest>();
  const [repairCategoryFilter, setRepairCategoryFilter] = useState<RepairCategoryFilter>();
  const [repairHost, setRepairHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    setRepairCategoryFilter((current) =>
      current?.source === source && current.documentId === activeId ? current : undefined,
    );
  }, [source, activeId]);
  useEffect(() => {
    if (!symbolMenu) return;
    const dismiss = () => setSymbolMenu(undefined);
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [symbolMenu]);
  return useMemo(
    () => ({
      sourceSymbol,
      setSourceSymbol,
      sourceSymbolPosition,
      setSourceSymbolPosition,
      renameSymbol,
      setRenameSymbol,
      symbolMenu,
      setSymbolMenu,
      classMemberMenu,
      setClassMemberMenu,
      referenceSymbol,
      setReferenceSymbol,
      repairRequest,
      setRepairRequest,
      selectionRequest,
      setSelectionRequest,
      repairCategoryFilter,
      setRepairCategoryFilter,
      repairHost,
      setRepairHost,
    }),
    [
      sourceSymbol,
      sourceSymbolPosition,
      renameSymbol,
      symbolMenu,
      classMemberMenu,
      referenceSymbol,
      repairRequest,
      selectionRequest,
      repairCategoryFilter,
      repairHost,
    ],
  );
}

export type SourceEditorState = ReturnType<typeof useSourceEditorState>;
