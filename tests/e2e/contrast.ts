import type { Locator } from "@playwright/test";

export interface ContrastFailure {
  text: string;
  selector: string;
  ratio: number;
  required: number;
  color: string;
  background: string;
}

/**
 * Computed-colour WCAG 1.4.3 check for every visible text node under `root`: composites the text colour and each
 * ancestor background (alpha and opacity included) and reports elements below 4.5:1 (3:1 for large text).
 * Backgrounds that are images or gradients are skipped, so it under-reports there rather than guessing.
 */
export async function textContrastFailures(root: Locator): Promise<ContrastFailure[]> {
  return root.evaluate((container) => {
    type Rgba = [number, number, number, number];
    const parse = (value: string): Rgba => {
      const probe = document.createElement("canvas").getContext("2d")!;
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = "#000";
      probe.fillStyle = value;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      const mix = (i: number) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
      return [mix(0), mix(1), mix(2), a];
    };
    const luminance = ([r, g, b]: Rgba) => {
      const lin = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const failures: ContrastFailure[] = [];
    const seen = new Set<Element>();
    const targets: { element: Element; text: string }[] = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      if (element && node.textContent?.trim()) targets.push({ element, text: node.textContent });
    }
    for (const field of container.querySelectorAll<HTMLInputElement>("input, textarea"))
      if (field.value && field.type !== "checkbox" && field.type !== "radio")
        targets.push({ element: field, text: field.value });
    for (const { element, text: nodeText } of targets) {
      if (seen.has(element)) continue;
      seen.add(element);
      // Disabled controls are exempt from WCAG 1.4.3.
      if (element.closest(":disabled, [aria-disabled='true']")) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.display === "none") continue;
      let opacity = 1;
      let background: Rgba = [255, 255, 255, 0];
      let skip = false;
      for (let el: Element | null = element; el; el = el.parentElement) {
        const s = getComputedStyle(el);
        opacity *= Number(s.opacity);
        // A button or select whose background is the browser's own default for a bare control in the same place is
        // painted by the platform, not by app CSS (Linux WebKit paints them silver even in dark theme, macOS WebKit
        // and Chromium dark), so its contrast is the platform's and is skipped.
        if (el.matches("button, select")) {
          const probe = document.createElement(el.tagName.toLowerCase());
          probe.style.position = "absolute";
          el.parentElement?.appendChild(probe);
          const native = getComputedStyle(probe).backgroundColor;
          probe.remove();
          if (s.backgroundColor === native && parse(native)[3] > 0) {
            skip = true;
            break;
          }
        }
        if (s.backgroundImage !== "none" && el !== element) {
          skip = true;
          break;
        }
        background = over(background, parse(s.backgroundColor));
        // Layers beneath were composited by the loop order: nearest ancestor first, so keep the nearest on top.
        if (background[3] >= 1) break;
      }
      if (skip) continue;
      background = over(background, [255, 255, 255, 1]);
      const fg = parse(style.color);
      const text = over([fg[0], fg[1], fg[2], fg[3] * opacity], background);
      const l1 = luminance(text);
      const l2 = luminance(background);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(style.fontSize);
      const bold = Number(style.fontWeight) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      const required = large ? 3 : 4.5;
      if (ratio < required)
        failures.push({
          text: nodeText.trim().slice(0, 40),
          selector: `${element.tagName.toLowerCase()}.${String(element.getAttribute("class") ?? "")
            .split(" ")
            .join(".")}`,
          ratio: Math.round(ratio * 100) / 100,
          required,
          color: style.color,
          background: `rgb(${background.slice(0, 3).map(Math.round).join(",")})`,
        });
    }
    return failures;
  });
}
