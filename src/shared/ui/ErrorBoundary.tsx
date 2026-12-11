import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { getTranslations, type Locale, useSessionStore } from '@/state';

export interface ErrorBoundaryProps {
  readonly children: ReactNode;
  readonly inline?: boolean;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly errorMessage: string | null;
}

function getSafeLocale(): Locale {
  try {
    return useSessionStore.getState().locale;
  } catch {
    return 'ja';
  }
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: null,
    };
  }

  public static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message.trim()
        : null;

    return {
      hasError: true,
      errorMessage: message,
    };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Unhandled application error:', error, errorInfo);
  }

  private readonly handleResetSession = (): void => {
    try {
      useSessionStore.getState().resetSession();
    } catch {
      // Ignore store errors when recovering from corrupt persisted state
    }

    this.setState({
      hasError: false,
      errorMessage: null,
    });
  };

  private readonly handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const t = getTranslations(getSafeLocale());
    const isInline = this.props.inline ?? false;

    const card = (
      <div
        role="alert"
        className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card mx-auto w-full max-w-md rounded-2xl border p-6 shadow-sm"
      >
        <div className="bg-danger mb-4 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold text-white">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>RALLY DRAW</span>
        </div>

        <h1 className="text-ink-primary dark:text-dark-ink text-xl font-bold tracking-tight">
          {t.errorBoundary.title}
        </h1>

        <p className="text-ink-secondary dark:text-dark-ink-muted mt-2 text-sm leading-relaxed">
          {t.errorBoundary.description}
        </p>

        {this.state.errorMessage ? (
          <pre className="border-border-subtle bg-surface-subtle text-ink-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink mt-4 overflow-x-auto rounded-xl border px-3 py-2 font-mono text-xs">
            {this.state.errorMessage}
          </pre>
        ) : null}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={this.handleResetSession}
            className="transition-fast bg-primary text-secondary focus-visible:outline-primary dark:bg-secondary dark:text-dark-bg dark:focus-visible:outline-secondary inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{t.errorBoundary.resetCta}</span>
          </button>

          <button
            type="button"
            onClick={this.handleReload}
            className="transition-fast border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 focus-visible:outline-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border dark:focus-visible:outline-secondary inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{t.errorBoundary.reloadCta}</span>
          </button>
        </div>
      </div>
    );

    if (isInline) {
      return <div className="py-4">{card}</div>;
    }

    return (
      <div className="bg-surface text-ink-primary dark:bg-dark-bg dark:text-dark-ink flex min-h-dvh items-center justify-center pt-[max(2rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(2rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]">
        {card}
      </div>
    );
  }
}
