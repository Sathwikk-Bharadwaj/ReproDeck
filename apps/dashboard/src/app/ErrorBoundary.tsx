import { Component, type ReactNode } from "react";
import { Button } from "../components/ui/Button";

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  public override state: State = { hasError: false };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0E14] text-[#E6EDF7] flex flex-col items-center justify-center p-6 text-center space-y-4">
          <h1 className="text-lg font-semibold">Something went wrong rendering this screen.</h1>
          <p className="text-xs text-[#94A3B8]">Reload to recover safely.</p>
          <Button onClick={() => window.location.reload()}>Reload page</Button>
        </div>
      );
    }
    return this.props.children;
  }
}
