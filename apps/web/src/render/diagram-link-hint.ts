/** Cheap check, safe for the main chunk: could this text be a plantuml.com, PlantText or Kroki link? Decoding is lazy. */
export function looksLikeDiagramLink(text: string): boolean {
  return /^\s*https:\/\/(www\.)?(plantuml\.com|planttext\.com|kroki\.io)\/\S+\s*$/i.test(text);
}
