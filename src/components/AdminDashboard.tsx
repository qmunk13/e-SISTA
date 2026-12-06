import { useState } from 'react';
import {
  BarChart3,
  Database,
  ListChecks,
  LogOut,
  MonitorCheck,
  Settings,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AssessmentRecord,
  AssessorRecord,
  ConnectionConfig,
  HistoricalSheetAssessment,
  SheetCandidateRecord,
  StudentRecord,
  VoteRecord,
  VotingAgenda,
} from '../shared/types.ts';
import { AgendaManager } from './admin/AgendaManager.tsx';
import { CbtAdminManager } from './admin/CbtAdminManager.tsx';
import { ConnectionSettings, SpreadsheetDirectory } from './admin/DirectoryAndSettings.tsx';
import { FinanceManager } from './admin/FinanceManager.tsx';
import { ParticipationMonitor } from './admin/ParticipationMonitor.tsx';
import { RecapAndLiveCount } from './admin/RecapAndLiveCount.tsx';

interface AdminDashboardProps {
  config: ConnectionConfig;
  agendas: VotingAgenda[];
  students: StudentRecord[];
  assessors: AssessorRecord[];
  votes: VoteRecord[];
  assessments: AssessmentRecord[];
  historicalAssessments: HistoricalSheetAssessment[];
  sheetCandidates?: SheetCandidateRecord[];
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
}

type AdminTab =
  | 'rekap'
  | 'partisipasi'
  | 'agenda'
  | 'keuangan'
  | 'cbt'
  | 'direktori'
  | 'pengaturan';

interface SidebarGroup {
  title: string;
  items: Array<{ id: AdminTab; label: string; icon: typeof BarChart3 }>;
}

const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    title: 'E-Voting & Penilaian',
    items: [
      { id: 'rekap', label: 'Rekap & Live Count', icon: BarChart3 },
      { id: 'partisipasi', label: 'Partisipasi Siswa', icon: Users },
      { id: 'agenda', label: 'Kelola Agenda', icon: ListChecks },
    ],
  },
  {
    title: 'Modul Akademik & Keuangan',
    items: [
      { id: 'keuangan', label: 'Keuangan & Tabungan', icon: Wallet },
      { id: 'cbt', label: 'Ujian Online (CBT)', icon: MonitorCheck },
    ],
  },
  {
    title: 'Data & Pengaturan',
    items: [
      { id: 'direktori', label: 'Siswa & Penilai', icon: Database },
      { id: 'pengaturan', label: 'Koneksi & SQL', icon: Settings },
    ],
  },
];

const FLAT_TABS = SIDEBAR_GROUPS.flatMap((g) => g.items);

export function AdminDashboard({
  config,
  agendas,
  students,
  assessors,
  votes,
  assessments,
  historicalAssessments,
  sheetCandidates = [],
  onRefresh,
  onLogout,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('rekap');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[250px_1fr] gap-6 items-start">
      {/* Sidebar Navigation (grouped on desktop, scrollable pills on mobile) */}
      <aside className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-3 space-y-4 lg:sticky lg:top-6 no-print">
        {/* Mobile Horizontal Tabs */}
        <div className="flex lg:hidden gap-1.5 overflow-x-auto pb-1">
          {FLAT_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-teal-50 text-teal-800 border border-teal-200/80'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Desktop Grouped Sidebar */}
        <div className="hidden lg:block space-y-4">
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              <div className="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {group.title}
              </div>
              <div className="flex flex-col gap-0.5">
                {group.items.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-teal-50 text-teal-800 border border-teal-200/80'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-teal-700' : 'text-slate-400'
                        }`}
                      />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="hidden lg:block pt-3 border-t border-slate-100 space-y-3 px-1">
          <div className="text-xs space-y-1">
            <div className="font-semibold text-slate-700">Status Koneksi</div>
            <div className={config.supabaseConnected ? 'text-emerald-700' : 'text-amber-700'}>
              {config.supabaseConnected ? 'Supabase Terhubung' : 'Supabase Belum Terhubung'}
            </div>
            <div className={config.sheetError ? 'text-red-700' : 'text-slate-500'}>
              {config.sheetError ? 'Spreadsheet Perlu Akses Publik' : `${students.length} siswa tersinkron`}
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-red-50 hover:text-red-800 hover:border-red-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Admin</span>
          </button>
        </div>

        {/* Mobile Logout */}
        <div className="lg:hidden flex items-center justify-between pt-2 border-t border-slate-100 px-1">
          <span className="text-xs text-slate-500">
            {config.supabaseConnected ? 'Supabase Terhubung' : 'Mode Spreadsheet'}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Admin</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="min-w-0 space-y-6">
        {activeTab === 'rekap' && (
          <RecapAndLiveCount
            agendas={agendas}
            votes={votes}
            assessments={assessments}
            historicalAssessments={historicalAssessments}
            totalEligibleVoters={students.length}
            onRefresh={onRefresh}
          />
        )}

        {activeTab === 'partisipasi' && (
          <ParticipationMonitor
            agendas={agendas}
            students={students}
            votes={votes}
            assessments={assessments}
          />
        )}

        {activeTab === 'agenda' && (
          <AgendaManager
            agendas={agendas}
            sheetCandidates={sheetCandidates}
            onRefresh={onRefresh}
          />
        )}

        {activeTab === 'keuangan' && <FinanceManager />}

        {activeTab === 'cbt' && <CbtAdminManager />}

        {activeTab === 'direktori' && (
          <SpreadsheetDirectory
            students={students}
            assessors={assessors}
            config={config}
            onRefresh={onRefresh}
          />
        )}

        {activeTab === 'pengaturan' && (
          <ConnectionSettings config={config} onRefresh={onRefresh} />
        )}
      </div>
    </div>
  );
}
