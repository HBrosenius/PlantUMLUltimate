import { describe, expect, it } from "vitest";
import { HISTORY_MAX_CHARS, SourceHistory } from "./history";

describe("SourceHistory", () => {
  it("uses one history for text and visual source changes", () => {
    const history = new SourceHistory();
    history.record("a", "ab", "Type text");
    history.record("ab", "moved", "Move Build 3 days");
    expect(history.undo("moved")).toBe("ab");
    expect(history.undo("ab")).toBe("a");
    expect(history.redo("a")).toBe("ab");
  });

  it("clears redo when a new edit branches history", () => {
    const history = new SourceHistory();
    history.record("a", "b", "Edit");
    expect(history.undo("b")).toBe("a");
    history.record("a", "c", "Different edit");
    expect(history.canRedo).toBe(false);
  });

  it("fails safely when source does not match history", () => {
    const history = new SourceHistory();
    history.record("a", "b", "Edit");
    expect(history.undo("external")).toBeUndefined();
  });

  it("merges continuous typing into one undo step", () => {
    const history = new SourceHistory();
    history.record("a", "ab", "Edit source", undefined, { coalesce: true, now: 0 });
    history.record("ab", "abc", "Edit source", undefined, { coalesce: true, now: 400 });
    history.record("abc", "abcd", "Edit source", undefined, { coalesce: true, now: 900 });
    expect(history.undo("abcd")).toBe("a");
    expect(history.canUndo).toBe(false);
    expect(history.redo("a")).toBe("abcd");
  });

  it("starts a new typing step after a pause, a different edit, or an undo", () => {
    const history = new SourceHistory();
    history.record("a", "ab", "Edit source", undefined, { coalesce: true, now: 0 });
    history.record("ab", "abc", "Edit source", undefined, { coalesce: true, now: 2000 });
    history.record("abc", "moved", "Move task", undefined, { now: 2100 });
    history.record("moved", "moved!", "Edit source", undefined, { coalesce: true, now: 2200 });
    expect(history.undo("moved!")).toBe("moved");
    expect(history.undo("moved")).toBe("abc");
    history.record("abc", "abcX", "Edit source", undefined, { coalesce: true, now: 2300 });
    expect(history.undo("abcX")).toBe("abc");
    expect(history.undo("abc")).toBe("ab");
  });

  it("drops a typing step that returns to the original text", () => {
    const history = new SourceHistory();
    history.record("a", "ab", "Edit source", undefined, { coalesce: true, now: 0 });
    history.record("ab", "a", "Edit source", undefined, { coalesce: true, now: 100 });
    expect(history.canUndo).toBe(false);
  });

  it("keeps a paste separate from the typing around it", () => {
    const history = new SourceHistory();
    history.record("a", "a pasted text", "Edit source", undefined, { coalesce: true, now: 0 });
    history.record("a pasted text", "a pasted text!", "Edit source", undefined, { coalesce: true, now: 100 });
    expect(history.undo("a pasted text!")).toBe("a pasted text");
    expect(history.undo("a pasted text")).toBe("a");
  });

  it("amends the latest edit with a derived follow-up change", () => {
    const history = new SourceHistory();
    expect(history.amendLast("a", "a+legend")).toBe(false);
    history.record("a", "ab", "Add task");
    expect(history.amendLast("ab", "ab+legend")).toBe(true);
    expect(history.undo("ab+legend")).toBe("a");
    expect(history.amendLast("a", "a+legend")).toBe(false);
    expect(history.redo("a")).toBe("ab+legend");
  });

  it("lists undo and redo step descriptions in the order they apply", () => {
    const history = new SourceHistory();
    history.record("a", "b", "Add task");
    history.record("b", "c", "Move task");
    history.record("c", "d", "Rename task");
    expect(history.undoDescriptions).toEqual(["Rename task", "Move task", "Add task"]);
    history.undo("d");
    history.undo("c");
    expect(history.undoDescriptions).toEqual(["Add task"]);
    expect(history.redoDescriptions).toEqual(["Move task", "Rename task"]);
  });

  describe("byte budget", () => {
    const doc = (size: number, tag: number) => `${tag}`.padEnd(size, "x");

    it("caps undo history by characters and evicts the oldest steps first", () => {
      const history = new SourceHistory(500, 10_000, 2);
      for (let i = 0; i < 50; i += 1) history.record(doc(1000, i), doc(1000, i + 1), `Step ${i}`);
      expect(history.undoChars).toBeLessThanOrEqual(10_000);
      const steps = history.undoDescriptions;
      expect(steps.length).toBeLessThan(50);
      expect(steps[0]).toBe("Step 49");
      expect(steps.at(-1)).toBe(`Step ${50 - steps.length}`);
    });

    it("undoes and redoes the surviving steps exactly as without a cap", () => {
      const capped = new SourceHistory(500, 6_000, 2);
      const sources = Array.from({ length: 12 }, (_, i) => doc(500, i));
      for (let i = 1; i < sources.length; i += 1) capped.record(sources[i - 1]!, sources[i]!, `Step ${i}`);
      const kept = capped.undoDescriptions.length;
      expect(kept).toBeGreaterThanOrEqual(2);
      let current = sources.at(-1)!;
      for (let i = 1; i <= kept; i += 1) {
        const before = capped.undo(current);
        expect(before).toBe(sources[sources.length - 1 - i]);
        current = before!;
      }
      expect(capped.canUndo).toBe(false);
      for (let i = kept - 1; i >= 0; i -= 1) {
        current = capped.redo(current)!;
        expect(current).toBe(sources[sources.length - 1 - i]);
      }
      expect(capped.canRedo).toBe(false);
      expect(capped.undoChars).toBeLessThanOrEqual(6_000);
    });

    it("keeps a single entry larger than the budget and undoes it once", () => {
      const history = new SourceHistory(500, 100, 1);
      const big = "y".repeat(5_000);
      history.record("a", big, "Paste");
      expect(history.canUndo).toBe(true);
      expect(history.undo(big)).toBe("a");
      expect(history.canUndo).toBe(false);
      expect(history.redo("a")).toBe(big);
    });

    it("counts typing merges, amendments and redo moves", () => {
      const history = new SourceHistory();
      history.record("a", "ab", "Edit source", undefined, { coalesce: true, now: 0 });
      history.record("ab", "abc", "Edit source", undefined, { coalesce: true, now: 10 });
      expect(history.undoChars).toBe(4);
      expect(history.amendLast("abc", "abcdef")).toBe(true);
      expect(history.undoChars).toBe(7);
      history.undo("abcdef");
      expect(history.undoChars).toBe(0);
      history.redo("a");
      expect(history.undoChars).toBe(7);
      history.clear();
      expect(history.undoChars).toBe(0);
    });

    it("reports retained memory for 500 edits on 10 KB and 200 KB documents", () => {
      const measure = (size: number, maxChars: number) => {
        const history = new SourceHistory(500, maxChars);
        let current = doc(size, 0);
        for (let i = 1; i <= 500; i += 1) {
          const next = `${i}${current.slice(`${i - 1}`.length)}`;
          history.record(current, next, `Edit ${i}`);
          current = next;
        }
        return { steps: history.undoDescriptions.length, chars: history.undoChars };
      };
      const small = measure(10_000, Number.POSITIVE_INFINITY);
      const smallCapped = measure(10_000, HISTORY_MAX_CHARS);
      const large = measure(200_000, Number.POSITIVE_INFINITY);
      const largeCapped = measure(200_000, HISTORY_MAX_CHARS);
      console.info("P5 history memory", { small, smallCapped, large, largeCapped });
      expect(smallCapped).toEqual(small);
      expect(large.steps).toBe(500);
      expect(largeCapped.chars).toBeLessThanOrEqual(HISTORY_MAX_CHARS);
      expect(largeCapped.steps).toBeLessThan(100);
    });
  });
});
