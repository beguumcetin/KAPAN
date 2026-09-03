import { Component, type ReactNode } from "react";

interface State {
  error: Error | null;
}

export class GlobalErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(err: unknown): State {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error("[GlobalErrorBoundary] Yakalandı:", error);
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error) {
      return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-8">
          <div className="max-w-2xl w-full rounded-2xl border border-danger/40 bg-slate-900 p-6 space-y-4">
            <p className="text-danger font-bold text-lg">Uygulama Render Hatası</p>
            <p className="text-slate-300 text-sm font-mono">{error.message}</p>
            <pre className="text-xs text-slate-500 bg-slate-950 rounded-lg p-3 overflow-auto max-h-48 whitespace-pre-wrap">
              {error.stack}
            </pre>
            <button
              onClick={() => this.setState({ error: null })}
              className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-semibold hover:bg-sky-400 transition-colors"
            >
              Yeniden Dene
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
