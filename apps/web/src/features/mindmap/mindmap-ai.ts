import type { MindmapDocument } from "@plantuml-studio/diagram-mindmap";
import type { TextRange } from "@plantuml-studio/language-core";

/**
 * The source lines an AI edit of a selected Mindmap node should focus on: the node and its whole subtree (its
 * descendants down to the next node at the same or a shallower level), so the model sees the branch it may
 * change. Undefined when the id matches no node.
 */
export function mindmapAiEditRange(document: MindmapDocument, nodeId: string | undefined): TextRange | undefined {
  if (!nodeId) return undefined;
  return document.nodes.find((node) => node.id === nodeId)?.subtreeRange;
}
