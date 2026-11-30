import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  /** Shown in the notice, e.g. "Diagram preview". */
  name: string;
  children: ReactNode;
  /** Offers a Close button for dialogs, where leaving is better than retrying. */
  onClose?: () => void;
  /** When this changes the error is cleared, so a reopened dialog or the next edit renders fresh. */
  resetKey?: unknown;
}

interface State {
  error?: Error | undefined;
}

/**
 * Contains a render-time failure to one feature so the editor, selection and open dialogs survive. The
 * root AppErrorBoundary remains the last resort. Deliberately dependency-free: it must keep working when
 * the app state it guards is what broke.
 */
export class FeatureErrorBoundary extends Component<Props, State> {
  override state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`${this.props.name} failed`, error, info.componentStack);
  }

  override componentDidUpdate(previous: Props): void {
    if (this.state.error && !Object.is(previous.resetKey, this.props.resetKey)) this.setState({ error: undefined });
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { name, onClose } = this.props;
    return (
      <div role="alert" className="feature-unavailable">
        <p>{name} stopped because of an unexpected error. Your work is kept in browser recovery.</p>
        <pre style={{ whiteSpace: "pre-wrap", maxHeight: "15em", overflow: "auto", margin: 0, fontSize: 12 }}>
          {error.message}
        </pre>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="secondary-action" onClick={() => this.setState({ error: undefined })}>
            Try again
          </button>
          {onClose && (
            <button type="button" className="secondary-action" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>
    );
  }
}
