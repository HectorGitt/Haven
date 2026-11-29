import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { reportError } from '../services/monitoring';

/**
 * If a screen crashes, show a calm message and a reload button instead of a blank page,
 * and report the crash. The diary is stored on the phone and in the account, so a reload
 * loses nothing.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const withComponent = new Error(error.message);
    withComponent.name = error.name;
    withComponent.stack = `${error.stack ?? ''}\nComponent stack:${info.componentStack ?? ''}`;
    reportError(withComponent, 'react.render');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>Something went wrong on this screen</h1>
        <p>
          Your spray diary is safe: it is saved on this phone and in your account. Reloading
          Haven usually fixes this.
        </p>
        <button type="button" className="btn btn-lg btn-primary" onClick={() => location.reload()}>
          <RotateCcw size={18} /> Reload Haven
        </button>
      </div>
    );
  }
}
