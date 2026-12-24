import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Ocurrió un error inesperado en RutaGas.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('RutaGas ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F6FA] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
            <div className="w-12 h-12 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-[#0B1F3A]">Algo interrumpió la pantalla</h2>
            <p className="text-sm text-slate-600 mt-2 break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#102A4C] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Recargar RutaGas
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
