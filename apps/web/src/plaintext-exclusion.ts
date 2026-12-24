/** Documents whose text must not be written to browser storage in plain form. */
export const plaintextExcluded = new Set<string>();

export function allowPlaintextPersistence(documentId: string): void {
  plaintextExcluded.delete(documentId);
}

/** Whether anything of the document may be kept in browser storage: encrypted ones may not. */
export function isPersistableDocument(document: { id: string; encrypted?: boolean | undefined }): boolean {
  return !document.encrypted && !plaintextExcluded.has(document.id);
}
