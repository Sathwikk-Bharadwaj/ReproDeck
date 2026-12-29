import { sanitizeUrl } from "../privacy/sanitize.js";
import type { EventType, PrivacyConfig } from "../types.js";

export type EmitFn = (
  eventType: EventType,
  data: Record<string, unknown>,
  route: string,
) => void;

export function currentRoute(privacy: PrivacyConfig): string {
  if (typeof window === "undefined") {
    return "/";
  }
  return sanitizeUrl(window.location.pathname || "/", privacy);
}

function getReferrerCategory(): "none" | "same_origin" | "external" {
  if (typeof document === "undefined" || !document.referrer) {
    return "none";
  }
  try {
    const refOrigin = new URL(document.referrer).origin;
    return refOrigin === window.location.origin ? "same_origin" : "external";
  } catch {
    return "external";
  }
}

export function installNavigationCollector(params: {
  pageViews: boolean;
  routeChanges: boolean;
  privacy: PrivacyConfig;
  emit: EmitFn;
}): () => void {
  const { pageViews, routeChanges, privacy, emit } = params;
  const cleanups: Array<() => void> = [];

  if (typeof window === "undefined") {
    return () => undefined;
  }

  let lastRoute = currentRoute(privacy);

  if (pageViews) {
    try {
      emit(
        "page.view",
        { route: lastRoute, referrer_category: getReferrerCategory() },
        lastRoute,
      );
    } catch {
      // Never break host navigation.
    }
  }

  if (!routeChanges) {
    return () => undefined;
  }

  const reportRouteChange = (trigger: "push" | "replace" | "popstate" | "hash"): void => {
    try {
      const next = currentRoute(privacy);
      if (next !== lastRoute) {
        const from = lastRoute;
        lastRoute = next;
        emit("route.change", { from_route: from, to_route: next, trigger }, next);
      }
    } catch {
      // Isolate collector errors from host app.
    }
  };

  const origPushState = window.history.pushState;
  const origReplaceState = window.history.replaceState;

  window.history.pushState = function patchedPushState(
    this: History,
    ...args: Parameters<History["pushState"]>
  ): void {
    const result = origPushState.apply(this, args);
    reportRouteChange("push");
    return result;
  };

  window.history.replaceState = function patchedReplaceState(
    this: History,
    ...args: Parameters<History["replaceState"]>
  ): void {
    const result = origReplaceState.apply(this, args);
    reportRouteChange("replace");
    return result;
  };

  const onPopState = (): void => reportRouteChange("popstate");
  const onHashChange = (): void => reportRouteChange("hash");

  window.addEventListener("popstate", onPopState);
  window.addEventListener("hashchange", onHashChange);

  cleanups.push(() => {
    window.history.pushState = origPushState;
    window.history.replaceState = origReplaceState;
    window.removeEventListener("popstate", onPopState);
    window.removeEventListener("hashchange", onHashChange);
  });

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
