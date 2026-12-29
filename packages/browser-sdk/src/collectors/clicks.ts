import { matchSafeClickTarget } from "../privacy/sanitize.js";
import type { PrivacyConfig } from "../types.js";
import { currentRoute, type EmitFn } from "./navigation.js";

/** Opt-in click collector: only records elements matching allowlisted selectors. */
export function installClickCollector(params: {
  clickSelectors: string[];
  privacy: PrivacyConfig;
  emit: EmitFn;
}): () => void {
  if (typeof document === "undefined" || params.clickSelectors.length === 0) {
    return () => undefined;
  }

  const onClick = (event: MouseEvent): void => {
    try {
      const match = matchSafeClickTarget(event.target, params.clickSelectors, params.privacy);
      if (!match) {
        return;
      }
      const route = currentRoute(params.privacy);
      const data: Record<string, unknown> = {
        selector: match.selector,
        tag_name: match.tagName,
        route,
      };
      if (match.elementId) {
        data.element_id = match.elementId;
      }
      params.emit("interaction.click", data, route);
    } catch {
      // Never interfere with host click handlers.
    }
  };

  document.addEventListener("click", onClick, { capture: true, passive: true });
  return () => {
    document.removeEventListener("click", onClick, { capture: true });
  };
}
