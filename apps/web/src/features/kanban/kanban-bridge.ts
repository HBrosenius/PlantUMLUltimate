/**
 * How menus and the board ask the board panels to do something. In the main chunk, so it stays this small: the
 * panels that listen are loaded with the board.
 */
export interface KanbanRequest {
  action: "add-column" | "add-card" | "copy" | "edit-text";
  /** The column a new card is for, or the card whose text is to be edited. */
  id?: string;
}

export const KANBAN_REQUEST = "kanban-request";

/** A request nobody has taken yet: the panels may still be loading when it is made. */
let waiting: KanbanRequest | undefined;

/** The request that is waiting, once. */
export function takeKanbanRequest(): KanbanRequest | undefined {
  const request = waiting;
  waiting = undefined;
  return request;
}

export function requestKanban(action: KanbanRequest["action"], id?: string): void {
  const request: KanbanRequest = id ? { action, id } : { action };
  waiting = request;
  window.dispatchEvent(new CustomEvent<KanbanRequest>(KANBAN_REQUEST, { detail: request }));
}
