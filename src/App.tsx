import { createClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, MonitorCheck, RefreshCw, ShieldCheck, Vote } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AdminLoginGate } from './components/AdminLoginGate.tsx';
import { CbtStudentPortal } from './components/cbt/CbtStudentPortal.tsx';
import { VotingBooth } from './components/VotingBooth.tsx';
import {
  fetchAdminAuthStatus,
  fetchAdminBootstrap,
  fetchBootstrap,
  logoutAdmin,
  setAdminBearerToken,
  type AdminAuthStatus,
  type BootstrapPayload,
} from './lib/api.ts';

type ViewMode = 'bilik' | 'cbt' | 'admin';

export default function App() {
  const urlParams = useMemo(() => {
    if (typeof window === 'undefined') return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);

  const embeddedMode = urlParams.get('view');
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    embeddedMode === 'admin' ? 'admin' : embeddedMode === 'cbt' ? 'cbt' : 'bilik'
  );
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [adminData, setAdminData] = useState<BootstrapPayload | null>(null);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus>({
    configured: true,
    source: 'sheet_users',
    authenticated: false,
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadPublicBooth = useCallback(async () => {
    try {
      const payload = await fetchBootstrap();
      setData(payload);
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat data SISTA dari server.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAdminSessionAndData = useCallback(async () => {
    try {
      const status = await fetchAdminAuthStatus();
      setAuthStatus(status);
      if (status.authenticated) {
        try {
          const payload = await fetchAdminBootstrap();
          setAdminData(payload);
        } catch {
          setAdminBearerToken('');
          setAuthStatus((prev) => ({ ...prev, authenticated: false }));
        }
      } else {
        setAdminData(null);
      }
    } catch {
      // Keep last known auth state if a transient network glitch occurs during polling/switching
    }
  }, []);

  const refreshActiveView = useCallback(async () => {
    await loadPublicBooth();
    if (viewMode === 'admin') {
      await loadAdminSessionAndData();
    }
  }, [loadPublicBooth, loadAdminSessionAndData, viewMode]);

  useEffect(() => {
    loadPublicBooth();
    fetchAdminAuthStatus()
      .then((status) => setAuthStatus(status))
      .catch(() => {});
  }, [loadPublicBooth]);

  useEffect(() => {
    if (viewMode === 'admin') {
      loadAdminSessionAndData();
    }
  }, [viewMode, loadAdminSessionAndData]);

  // Real-time updates for authenticated Admin Dashboard
  useEffect(() => {
    if (viewMode !== 'admin' || !authStatus.authenticated) return;

    const activeCfg = adminData?.config;
    if (!activeCfg?.supabaseConnected || !activeCfg.supabaseUrl || !activeCfg.supabaseAnonKey) {
      const timer = setInterval(refreshActiveView, 10000);
      return () => clearInterval(timer);
    }

    const client = createClient(activeCfg.supabaseUrl, activeCfg.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const channel = client
      .channel('sista-realtime-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sista_votes' }, () => {
        refreshActiveView();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sista_assessments' }, () => {
        refreshActiveView();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sista_agendas' }, () => {
        refreshActiveView();
      })
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [
    viewMode,
    authStatus.authenticated,
    adminData?.config?.supabaseConnected,
    adminData?.config?.supabaseUrl,
    adminData?.config?.supabaseAnonKey,
    refreshActiveView,
  ]);

  const handleLogoutAdmin = async () => {
    try {
      await logoutAdmin();
    } catch {
      setAdminBearerToken('');
    }
    setAdminData(null);
    setAuthStatus((prev) => ({ ...prev, authenticated: false }));
  };

  const isPureEmbeddedPortal = embeddedMode === 'bilik' || embeddedMode === 'cbt';
  const activeDisplayData = viewMode === 'admin' && adminData ? adminData : data;

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col">
      {/* Top Bar (hidden when embedded via ?view=bilik or ?view=cbt) */}
      {!isPureEmbeddedPortal && (
        <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200/80 no-print">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-6">
            <a
              href="/"
              className="inline-flex items-center gap-2.5 text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              <svg
                width="26"
                height="26"
                viewBox="0 0 28 28"
                fill="none"
                aria-hidden="true"
                className="shrink-0"
              >
                <rect width="28" height="28" rx="8" fill="#0F766E" />
                <path
                  d="M8 14.5L12.2 18.5L20 10"
                  stroke="white"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>SISTA Rombel Tambora</span>
            </a>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setViewMode('bilik')}
                className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  viewMode === 'bilik'
                    ? 'text-teal-700 font-semibold underline underline-offset-8'
                    : 'hover:text-slate-900'
                }`}
              >
                Bilik E-Voting
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cbt')}
                className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  viewMode === 'cbt'
                    ? 'text-teal-700 font-semibold underline underline-offset-8'
                    : 'hover:text-slate-900'
                }`}
              >
                Ujian
              </button>
              <button
                type="button"
                onClick={() => setViewMode('admin')}
                className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  viewMode === 'admin'
                    ? 'text-teal-700 font-semibold underline underline-offset-8'
                    : 'hover:text-slate-900'
                }`}
              >
                Dashboard Admin
              </button>
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              {viewMode !== 'cbt' ? (
                <button
                  type="button"
                  onClick={() => setViewMode('cbt')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MonitorCheck className="w-3.5 h-3.5 text-teal-700" />
                  <span>Ujian CBT</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setViewMode('bilik')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Vote className="w-3.5 h-3.5 text-teal-700" />
                  <span>Bilik E-Voting</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'admin' ? 'bilik' : 'admin')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {viewMode === 'admin' ? (
                  <>
                    <Vote className="w-3.5 h-3.5" />
                    <span>Buka Bilik</span>
                  </>
                ) : (
                  <>
                    {authStatus.authenticated ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>Dashboard Admin</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Mobile Compact Portal Switcher */}
          <div className="md:hidden px-4 pb-2.5 flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setViewMode('bilik')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'bilik'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'text-slate-600 bg-slate-50 border border-slate-200/80'
              }`}
            >
              <Vote className="w-3.5 h-3.5" />
              <span>Bilik E-Voting</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cbt')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'cbt'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'text-slate-600 bg-slate-50 border border-slate-200/80'
              }`}
            >
              <MonitorCheck className="w-3.5 h-3.5" />
              <span>Ujian Online (CBT)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('admin')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'admin'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'text-slate-600 bg-slate-50 border border-slate-200/80'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Admin SISTA</span>
            </button>
          </div>
        </header>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Clean Institutional Title Strip */}
        {(viewMode === 'bilik' || viewMode === 'cbt' || authStatus.authenticated) && (
          <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] px-5 py-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-teal-700">
                Rombongan Belajar Karang Taruna Kecamatan Tambora
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                {viewMode === 'bilik'
                  ? 'Bilik E-Voting'
                  : viewMode === 'cbt'
                  ? 'Ujian'
                  : 'Admin · E-Voting, Keuangan & CBT'}
              </h1>
            </div>

            <div className="flex items-center gap-2.5 text-xs text-slate-600 shrink-0 no-print">
              {activeDisplayData && (
                <span className="font-medium">
                  {activeDisplayData.students.length} siswa aktif · {activeDisplayData.assessors.length} penilai
                </span>
              )}
              <button
                type="button"
                onClick={refreshActiveView}
                title="Muat ulang data"
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        )}

        {viewMode === 'cbt' ? (
          <CbtStudentPortal
            onBackToBooth={!isPureEmbeddedPortal ? () => setViewMode('bilik') : undefined}
          />
        ) : loading && !data ? (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-12 text-center space-y-2.5">
            <RefreshCw className="w-6 h-6 text-teal-700 animate-spin mx-auto" />
            <div className="text-sm font-bold text-slate-900">
              Menghubungkan...
            </div>
          </div>
        ) : errorMsg && !data ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm text-red-900 space-y-3">
            <div className="font-bold">Gagal Memuat Data</div>
            <div>{errorMsg}</div>
            <button
              type="button"
              onClick={loadPublicBooth}
              className="px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : viewMode === 'bilik' && data ? (
          <VotingBooth
            agendas={data.agendas}
            students={data.students}
            assessors={data.assessors}
            votes={data.votes}
            assessments={data.assessments}
            onRefresh={refreshActiveView}
          />
        ) : viewMode === 'admin' ? (
          !authStatus.authenticated ? (
            <AdminLoginGate
              authStatus={authStatus}
              onSuccess={loadAdminSessionAndData}
              onBackToBooth={() => setViewMode('bilik')}
            />
          ) : adminData ? (
            <AdminDashboard
              config={adminData.config}
              agendas={adminData.agendas}
              students={adminData.students}
              assessors={adminData.assessors}
              votes={adminData.votes}
              assessments={adminData.assessments}
              historicalAssessments={adminData.historicalAssessments}
              sheetCandidates={adminData.sheetCandidates ?? []}
              onRefresh={refreshActiveView}
              onLogout={handleLogoutAdmin}
            />
          ) : (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center">
              <RefreshCw className="w-6 h-6 text-teal-700 animate-spin mx-auto" />
              <div className="text-sm font-semibold text-slate-700 mt-2">
                Memuat Dashboard Admin...
              </div>
            </div>
          )
        ) : null}
      </main>

      {!isPureEmbeddedPortal && (
        <footer className="border-t border-slate-200/80 bg-white py-4 px-4 sm:px-6 text-xs text-slate-500 no-print">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>Modul SISTA · Rombongan Belajar Karang Taruna Kecamatan Tambora</span>
            <span className="font-mono">
              Kelas 4–6 (Paket A) · Kelas 7–9 (Paket B) · Kelas 10–12 (Paket C)
            </span>
          </div>
        </footer>
      )}
    </div>
  );
}
