import { sanitizeSvg } from "../render/sanitize-svg";
import { HeadlessRenderer, type HeadlessRenderRequest } from "./session";

/** What the CLI calls through Playwright. Nothing here is reachable from the app: this page is its own bundle. */
declare global {
  interface Window {
    plantumlHeadless?: {
      render(request: HeadlessRenderRequest): ReturnType<HeadlessRenderer["render"]>;
      sanitize(svg: string): string;
    };
  }
}

const renderer = new HeadlessRenderer();
window.plantumlHeadless = {
  render: (request) => renderer.render(request),
  sanitize: (svg) => sanitizeSvg(svg),
};
