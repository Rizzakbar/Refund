import { useState } from 'react';
import { CheckCircle2, Droplets } from 'lucide-react';
import { CustomerPortal } from './components/CustomerPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InternalPortal } from './components/InternalPortal';
import { FirebaseProvider } from './contexts/FirebaseContext';

type ActivePortalView = 'customer' | 'internal';

function PortalShell() {
  const [activeView, setActiveView] = useState<ActivePortalView>('customer');
  const [isCsFormOpen, setIsCsFormOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const handlePrimaryTopAction = () => {
    setActiveView('internal');
    setIsCsFormOpen(true);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Bilah Navigasi Atas (Kontrak 3 Zona) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          {/* Zona 1: Nama Layanan */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('customer');
            }}
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-700 text-white">
              <Droplets className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>Portal Refund</span>
          </a>

          {/* Zona 2: Tab Navigasi Utama */}
          <nav
            aria-label="Tampilan portal"
            className="flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveView('customer')}
              className={`border-b-2 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'customer'
                  ? 'border-sky-700 text-sky-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Portal Pelanggan
            </button>
            <button
              type="button"
              onClick={() => setActiveView('internal')}
              className={`border-b-2 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'internal'
                  ? 'border-sky-700 text-sky-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Portal PIC Internal
            </button>
          </nav>

          {/* Zona 3: Satu Aksi Utama */}
          <div className="hidden sm:flex items-center shrink-0">
            <button
              type="button"
              onClick={handlePrimaryTopAction}
              className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-sky-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ajukan Refund
            </button>
          </div>
        </div>
      </header>

      {/* Konten Utama */}
      <main id="top" className="flex-1">
        {toastMessage && (
          <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 lg:px-8">
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900"
            >
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{toastMessage}</span>
            </div>
          </div>
        )}

        {activeView === 'customer' ? (
          <CustomerPortal />
        ) : (
          <InternalPortal
            isFormOpen={isCsFormOpen}
            onToggleForm={setIsCsFormOpen}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Footer Utilitas */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <p>
            Portal Refund · Layanan Pengembalian Dana NC, TR-09 &amp; BPPD
          </p>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <PortalShell />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
