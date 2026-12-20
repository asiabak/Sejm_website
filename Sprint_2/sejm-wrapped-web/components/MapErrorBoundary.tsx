"use client";

import React from "react";

/**
 * Prosty ErrorBoundary — łapie błędy rzucane przez drzewo dzieci (np. Leaflet
 * przy nawigacji client-side) i zamiast białego ekranu pokazuje czytelny
 * komunikat z przyciskiem ponownego montowania.
 */
export default class MapErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null; attempts: number }
> {
  state = { error: null as Error | null, attempts: 0 };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    // Log do konsoli – ułatwi nam diagnozę, gdyby coś jeszcze padło.
    console.error("[MapErrorBoundary] Błąd mapy:", error);
  }

  handleRetry = () => {
    this.setState((s) => ({ error: null, attempts: s.attempts + 1 }));
  };

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto flex h-[600px] w-full max-w-[1320px] flex-col items-center justify-center gap-4 px-6 text-center">
          <div className="text-2xl">🗺️</div>
          <p className="text-sm font-bold text-[color:var(--text)]">
            Mapa nie mogła się załadować
          </p>
          <p className="max-w-md text-xs leading-relaxed text-[color:var(--muted)]">
            {String(this.state.error?.message ?? this.state.error)}
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surfaceHover)] px-4 py-2 text-sm font-semibold text-[color:var(--text)] transition hover:bg-white/10"
          >
            Spróbuj ponownie
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
