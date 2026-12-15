import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * Around a Skia canvas: if drawing throws while rendering, show `fallback` (quietly, no retry button) instead of
 * taking the app down. Decoration only, so a failed canvas just stays plain.
 */
export class CanvasBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode; name: string; onError?: (error: Error) => void },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn(`[orbit] ${this.props.name} canvas failed, showing its fallback`, error, info.componentStack)
    this.props.onError?.(error)
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children
  }
}
