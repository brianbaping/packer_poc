/**
 * ErrorBoundary — React class component that catches render errors
 * and displays a fallback UI instead of crashing the app.
 */
import React from 'react';
import { reportError } from '../error-reporter.js';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
    this._isResetting = false;
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidUpdate() {
    // Clear the resetting flag after the reset render completes.
    // This allows the next render to display children normally.
    if (this._isResetting) {
      this._isResetting = false;
    }
  }

  componentDidCatch(error, errorInfo) {
    // Report error to backend
    reportError({
      errorMessage: error.message,
      stackTrace: error.stack,
      component: errorInfo?.componentStack || 'Unknown',
      context: { type: 'ErrorBoundary' },
    });
  }

  handleReset = () => {
    this._isResetting = true;
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback({
          error: this.state.error,
          resetError: this.handleReset,
        });
      }

      return (
        <div
          role="alert"
          style={{
            padding: '20px',
            margin: '20px',
            border: '1px solid #e53e3e',
            borderRadius: '8px',
            backgroundColor: '#fff5f5',
          }}
        >
          <h2 style={{ color: '#c53030', margin: '0 0 8px 0' }}>Something went wrong</h2>
          <p style={{ color: '#742a2a', margin: '0 0 12px 0' }}>
            {this.state.error?.message || 'An unexpected error occurred.'}
          </p>
          <button
            onClick={this.handleReset}
            style={{
              padding: '8px 16px',
              backgroundColor: '#e53e3e',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer',
            }}
          >
            Try Again
          </button>
        </div>
      );
    }

    // During a reset, render null to avoid re-throwing from stale children.
    // The next render (e.g. from rerender with updated props) will render children normally.
    if (this._isResetting) {
      return null;
    }

    return this.props.children;
  }
}
