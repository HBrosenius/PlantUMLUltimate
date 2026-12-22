import { useCallback, useEffect, useRef, useState } from "react";
import { prepareImage, type AiImage } from "./image-prep";

export interface DraftImage {
  image: AiImage | undefined;
  /** True while a picture is being prepared: nothing is sent or copied until it is done. */
  busy: boolean;
  error: string;
  notice: string;
  load(file: Blob, note?: string): Promise<void>;
  remove(): void;
}

/**
 * The one picture of a new draft. It lives only in this state: it is not stored or logged, and it is gone when
 * the dialog closes.
 */
export function useDraftImage(): DraftImage {
  const [state, setState] = useState<Pick<DraftImage, "image" | "busy" | "error" | "notice">>({
    image: undefined,
    busy: false,
    error: "",
    notice: "",
  });
  // The latest choice wins: an earlier one that finishes later, or after closing, is dropped.
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );
  const load = useCallback(async (file: Blob, note = "") => {
    const mine = ++turn.current;
    setState((current) => ({ ...current, busy: true, error: "", notice: "" }));
    const result = await prepareImage(file);
    if (mine !== turn.current) return;
    setState((current) =>
      result.ok
        ? { image: result.image, busy: false, error: "", notice: note || "Image added." }
        : { ...current, busy: false, error: result.message, notice: "" },
    );
  }, []);
  const remove = useCallback(() => {
    turn.current += 1;
    setState({ image: undefined, busy: false, error: "", notice: "Image removed." });
  }, []);
  return { ...state, load, remove };
}
