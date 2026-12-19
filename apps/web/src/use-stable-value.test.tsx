// @vitest-environment jsdom
import { memo, useLayoutEffect } from "react";
import { render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { memoStable } from "./memo-stable";
import { useShallowStable, useStableActions, useStableList, useStableMap, useStableSet } from "./use-stable-value";

describe("useStableActions", () => {
  it("keeps function identities and calls the latest closure", () => {
    const { result, rerender } = renderHook(({ source }) => useStableActions({ read: () => source, mode: "edit" }), {
      initialProps: { source: "one" },
    });
    const first = result.current;
    rerender({ source: "two" });
    expect(result.current).toBe(first);
    expect(result.current.read).toBe(first.read);
    expect(result.current.read()).toBe("two");
  });

  it("returns a new object only when a data member changes, with the same function identities", () => {
    const { result, rerender } = renderHook(({ mode }) => useStableActions({ run: () => mode, mode }), {
      initialProps: { mode: "a" },
    });
    const first = result.current;
    rerender({ mode: "b" });
    expect(result.current).not.toBe(first);
    expect(result.current.mode).toBe("b");
    expect(result.current.run).toBe(first.run);
    expect(result.current.run()).toBe("b");
  });

  it("publishes the latest function before a child's layout effect of the same commit runs", () => {
    const seen: string[] = [];
    function Child({ read }: { read(): string }) {
      useLayoutEffect(() => {
        seen.push(read());
      });
      return null;
    }
    function Parent({ value }: { value: string }) {
      const actions = useStableActions({ read: () => value });
      return <Child read={actions.read} />;
    }
    const { rerender } = render(<Parent value="a" />);
    rerender(<Parent value="b" />);
    expect(seen).toEqual(["a", "b"]);
  });
});

describe("useStableActions during a child render", () => {
  it("lets a child that re-renders for new data call the current closure while rendering", () => {
    const Child = memo(function Child({ data, read }: { data: string; read(): string }) {
      return <span>{`${data}:${read()}`}</span>;
    });
    function Parent({ value }: { value: string }) {
      const actions = useStableActions({ read: () => value });
      return <Child data={value} read={actions.read} />;
    }
    const { rerender, container } = render(<Parent value="a" />);
    rerender(<Parent value="b" />);
    expect(container.textContent).toBe("b:b");
  });
});

describe("useStableList", () => {
  it("keeps the list and item identities while only callbacks change", () => {
    const { result, rerender } = renderHook(({ n }) => useStableList([{ id: "x", run: () => n }]), {
      initialProps: { n: 1 },
    });
    const first = result.current;
    rerender({ n: 2 });
    expect(result.current).toBe(first);
    expect(result.current[0]!.run()).toBe(2);
  });
});

describe("useShallowStable", () => {
  it("keeps identity for an equal object and changes for a different one", () => {
    const { result, rerender } = renderHook(({ value }) => useShallowStable(value), {
      initialProps: { value: { a: 1 } },
    });
    const first = result.current;
    rerender({ value: { a: 1 } });
    expect(result.current).toBe(first);
    rerender({ value: { a: 2 } });
    expect(result.current).not.toBe(first);
  });
});

describe("memoStable", () => {
  it("skips a render when only a callback is recreated, yet calls the new callback", () => {
    const renders = vi.fn();
    const Child = memoStable(function Child({ label, onPick }: { label: string; onPick(): string }) {
      renders();
      return <button onClick={() => void onPick()}>{label}</button>;
    });
    const picked: string[] = [];
    const { rerender, getByRole } = render(<Child label="a" onPick={() => (picked.push("first"), "first")} />);
    rerender(<Child label="a" onPick={() => (picked.push("second"), "second")} />);
    expect(renders).toHaveBeenCalledTimes(1);
    getByRole("button").click();
    expect(picked).toEqual(["second"]);
    rerender(<Child label="b" onPick={() => "third"} />);
    expect(renders).toHaveBeenCalledTimes(2);
  });
});

describe("useStableMap and useStableSet", () => {
  it("keep the previous map while keys and values are unchanged", () => {
    const item = {};
    const { result, rerender } = renderHook(({ m }) => useStableMap(m), {
      initialProps: { m: new Map([["a", item]]) },
    });
    const first = result.current;
    rerender({ m: new Map([["a", item]]) });
    expect(result.current).toBe(first);
    rerender({ m: new Map([["a", {}]]) });
    expect(result.current).not.toBe(first);
  });

  it("keep the previous set while members are unchanged", () => {
    const { result, rerender } = renderHook(({ s }) => useStableSet(s), { initialProps: { s: new Set(["a", "b"]) } });
    const first = result.current;
    rerender({ s: new Set(["b", "a"]) });
    expect(result.current).toBe(first);
    rerender({ s: new Set(["a"]) });
    expect(result.current).not.toBe(first);
  });
});
