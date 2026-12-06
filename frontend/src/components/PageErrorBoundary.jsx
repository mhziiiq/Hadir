
import { Component } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'

export default class PageErrorBoundary extends Component {
  constructor(props) {
    super(props)

    this.state = {
      hasError: false,
    }
  }

  static getDerivedStateFromError() {
    return {
      hasError: true,
    }
  }

  componentDidCatch(error, errorInfo) {
    console.error(
      '[Hadir] Page rendering failed:',
      error,
      errorInfo
    )
  }

  handleReload = () => {
    window.location.reload()
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div className="flex min-h-[60vh] items-center justify-center px-5 py-10">
        <div
          className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm"
          role="alert"
        >
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50">
            <AlertCircle
              className="h-7 w-7 text-amber-600"
              aria-hidden="true"
            />
          </div>

          <h2 className="text-lg font-semibold text-slate-900">
            Unable to load page
          </h2>

          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            Hadir encountered an unexpected problem.
            Please check your internet connection
            and reload the application.
          </p>

          <button
            type="button"
            onClick={this.handleReload}
            className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
          >
            <RefreshCw
              className="h-4 w-4"
              aria-hidden="true"
            />
            Reload Hadir
          </button>

          <p className="mt-4 text-xs leading-relaxed text-slate-400">
            Previously saved attendance records
            will not be deleted by reloading.
            Unsaved changes may be lost.
          </p>
        </div>
      </div>
    )
  }
}
