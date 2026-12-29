import { useEffect, useRef, useState } from "react";
import { ReproDeck } from "@reprodeck/browser";
import { AlertCircle, CheckCircle2, Lock, RotateCcw, Send, ShoppingCart, Tag } from "lucide-react";

const DEFAULT_ENDPOINT =
  (import.meta.env.VITE_REPRODECK_ENDPOINT as string | undefined) ?? "http://localhost:8000";
const DEFAULT_KEY = (import.meta.env.VITE_REPRODECK_PROJECT_KEY as string | undefined) ?? "";

export function App() {
  const sdkRef = useRef<ReproDeck | null>(null);
  const [endpoint, setEndpoint] = useState(DEFAULT_ENDPOINT);
  const [projectKey, setProjectKey] = useState(DEFAULT_KEY);
  const [sdkActive, setSdkActive] = useState(false);
  const [sessionId, setSessionId] = useState<string>("");

  const [route, setRoute] = useState(() => window.location.pathname || "/");
  const [itemCount, setItemCount] = useState(0);
  const [subtotal, setSubtotal] = useState(0);
  const [couponCode, setCouponCode] = useState("SAVE50");
  const [total, setTotal] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname || "/");
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      void sdkRef.current?.shutdown();
    };
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, "", path);
    setRoute(path.split("?")[0]?.split("#")[0] || "/");
  };

  const startSdk = () => {
    if (!projectKey.trim()) {
      setErrorMsg("Paste a project write key (rdk_...) before starting the SDK.");
      return;
    }
    void sdkRef.current?.shutdown();
    const sdk = new ReproDeck({
      projectKey: projectKey.trim(),
      endpoint: endpoint.trim(),
      environment: "staging",
      debug: true,
      capture: {
        pageViews: true,
        routeChanges: true,
        clicks: true,
        clickSelectors: ["[data-repro-id]"],
        consoleErrors: true,
        windowErrors: true,
        promiseRejections: true,
        networkMetadata: true,
      },
      privacy: {
        maskAllInputs: true,
        blockSelectors: ["[data-private]", ".sensitive", "input[type='password']"],
        captureText: false,
      },
    });
    sdk.start();
    sdkRef.current = sdk;
    setSdkActive(true);
    setSessionId(sdk.identifySession());
    setErrorMsg(null);
    setStatusMsg("ReproDeck SDK active. Interact with the checkout below.");
  };

  const stopSdk = async () => {
    await sdkRef.current?.shutdown();
    sdkRef.current = null;
    setSdkActive(false);
    setStatusMsg("SDK flushed and shut down cleanly.");
  };

  const addToCart = async () => {
    setErrorMsg(null);
    navigate("/checkout");
    const res = await fetch("/api/cart/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sku: "DEV-HOODIE", qty: 1 }),
    });
    if (res.ok) {
      const data = (await res.json()) as { itemCount: number; subtotal: number };
      setItemCount(data.itemCount);
      setSubtotal(data.subtotal);
      setTotal(data.subtotal);
      setStatusMsg("Added 1x Mechanical Keyboard ($120) to cart.");
    }
  };

  const applyCoupon = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await fetch("/api/cart/coupon", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Decoy auth header proving the SDK never captures request headers.
        Authorization: "Bearer DECOY_HEADER_SECRET_DO_NOT_LEAK",
      },
      body: JSON.stringify({ code: couponCode }),
    });

    if (res.status === 500) {
      const errData = (await res.json()) as { discount?: { discountAmount: number } };
      try {
        // Intentional deterministic bug matching Book §2.2 & §16.5.
        const amount = errData.discount!.discountAmount;
        setTotal(Math.max(0, subtotal - amount));
      } catch (err) {
        console.error(err);
        setErrorMsg("Coupon application crashed (500 + client TypeError logged).");
      }
      return;
    }

    if (res.ok) {
      const okData = (await res.json()) as {
        discount: { discountAmount: number };
        total: number;
      };
      setTotal(okData.total);
      setStatusMsg(`Coupon applied! Discount $${okData.discount.discountAmount}, new total $${okData.total}.`);
      return;
    }

    const body = (await res.json()) as { error?: string };
    setErrorMsg(body.error ?? "Coupon rejected.");
  };

  const resetDemo = async () => {
    await fetch("/api/cart/reset", { method: "POST" });
    setItemCount(0);
    setSubtotal(0);
    setTotal(0);
    setCouponCode("SAVE50");
    setStatusMsg("Demo state reset.");
    setErrorMsg(null);
    navigate("/");
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 max-w-4xl mx-auto space-y-6">
      <section
        data-private
        className="rounded-lg border border-blue-500/30 bg-slate-900/90 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-blue-400">
              ReproDeck SDK Control Bar (excluded via data-private)
            </p>
            <p className="text-xs text-slate-400">
              {sdkActive ? `Active session: ${sessionId}` : "SDK paused — paste key to stream events"}
            </p>
          </div>
          <div className="flex gap-2">
            {sdkActive ? (
              <>
                <button
                  type="button"
                  onClick={() => void sdkRef.current?.flush()}
                  className="inline-flex items-center gap-1.5 rounded bg-slate-800 border border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-700"
                >
                  <Send className="h-3.5 w-3.5" /> Flush now
                </button>
                <button
                  type="button"
                  onClick={() => void stopSdk()}
                  className="rounded bg-red-600/80 px-3 py-1.5 text-xs hover:bg-red-500"
                >
                  Stop SDK
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={startSdk}
                className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium hover:bg-blue-500"
              >
                Start SDK
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            aria-label="ReproDeck collector endpoint"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder="http://localhost:8000"
            className="rounded bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono"
          />
          <input
            aria-label="ReproDeck project write key"
            value={projectKey}
            onChange={(e) => setProjectKey(e.target.value)}
            placeholder="rdk_..."
            className="rounded bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono"
          />
        </div>
      </section>

      <header className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold">Sample Checkout App</h1>
          <p className="text-xs text-slate-400 font-mono">Route: {route}</p>
        </div>
        <button
          type="button"
          data-repro-id="reset-demo"
          onClick={() => void resetDemo()}
          className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset
        </button>
      </header>

      <main className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800 bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <ShoppingCart className="h-4 w-4 text-blue-400" />
            Product & Cart
          </div>
          <p className="text-sm text-slate-300">
            Mechanical Keyboard — <span className="font-mono">$120.00</span>
          </p>
          <button
            type="button"
            data-repro-id="add-to-cart"
            onClick={() => void addToCart()}
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium hover:bg-blue-500"
          >
            Add to cart & go to checkout
          </button>

          <div className="border-t border-slate-800 pt-4 space-y-3">
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <Tag className="h-3.5 w-3.5" />
              Coupon (try <code className="text-red-400">SAVE50</code> to trigger bug or{" "}
              <code className="text-emerald-400">FIXED10</code> to pass)
            </label>
            <div className="flex gap-2">
              <input
                aria-label="Coupon code"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                className="flex-1 rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono"
              />
              <button
                type="button"
                data-repro-id="apply-coupon"
                onClick={() => void applyCoupon()}
                disabled={itemCount === 0}
                className="rounded bg-slate-100 text-slate-900 px-4 py-2 text-sm font-medium hover:bg-white disabled:opacity-40"
              >
                Apply coupon
              </button>
            </div>
            <p className="text-sm font-mono">
              Items: {itemCount} | Subtotal: ${subtotal} | Total: ${total}
            </p>
          </div>

          {statusMsg ? (
            <p className="flex items-center gap-2 text-xs text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {statusMsg}
            </p>
          ) : null}
          {errorMsg ? (
            <p className="flex items-center gap-2 text-xs text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0" /> {errorMsg}
            </p>
          ) : null}
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Lock className="h-4 w-4 text-emerald-400" />
            Privacy-Masking Verification Decoys
          </div>
          <p className="text-xs text-slate-400">
            Actions here verify ReproDeck never captures passwords, blocked containers, URL query
            secrets, or fragments.
          </p>
          <input
            type="password"
            data-repro-id="decoy-password"
            placeholder="Type a fake password here"
            className="w-full rounded bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
          />
          <button
            type="button"
            data-repro-id="visit-secret-url"
            onClick={() => navigate("/checkout?token=DECOY_URL_SECRET#card-4111")}
            className="rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs hover:bg-slate-700"
          >
            Navigate with ?token=DECOY_URL_SECRET#card-4111
          </button>
          <div data-private className="rounded border border-dashed border-slate-700 p-3 space-y-2">
            <p className="text-xs text-slate-400">Container marked data-private:</p>
            <button
              type="button"
              data-repro-id="blocked-private-btn"
              className="rounded bg-slate-800 px-3 py-1.5 text-xs"
            >
              Clicks here must be dropped
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
