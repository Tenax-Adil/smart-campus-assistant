import {
  ArrowLeft,
  Building2,
  Globe,
  Lock,
  LogOut,
  PlusCircle,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { API_BASE_URL } from '../api';

export default function HeaderStatusBar({
  portalMode, // 'student' | 'admin'
  activeStudentTab,
  onStudentTabChange,
  onNavigatePortal,
  isAdminAuthenticated,
  onAdminLogout,
  connectionState,
  voiceLanguage,
  onVoiceLanguageChange,
}) {
  const statusStyles = {
    connected: {
      dot: 'bg-emerald-400',
      badge: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
      label: 'Online',
    },
    checking: {
      dot: 'bg-amber-400 animate-pulse',
      badge: 'border-amber-500/25 bg-amber-500/10 text-amber-200',
      label: 'Connecting',
    },
    error: {
      dot: 'bg-rose-400',
      badge: 'border-rose-500/25 bg-rose-500/10 text-rose-300',
      label: 'Offline',
    },
  };

  const currentStatus = statusStyles[connectionState] || statusStyles.checking;

  return (
    <header className="glass-panel rounded-2xl px-5 py-4 sm:px-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        {/* Brand Block */}
        <div className="flex items-center gap-3.5">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border shadow-inner ${
              portalMode === 'admin'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-white/15 bg-slate-800/80 text-slate-100'
            }`}
          >
            {portalMode === 'admin' ? (
              <ShieldCheck className="h-5 w-5" />
            ) : (
              <Building2 className="h-5 w-5" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl">
                {portalMode === 'admin'
                  ? 'Maintenance Operations Admin'
                  : 'Campus Service Desk'}
              </h1>
              <span
                title={API_BASE_URL || 'Backend endpoint'}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${currentStatus.badge}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${currentStatus.dot}`} />
                {currentStatus.label}
              </span>
              {portalMode === 'admin' && isAdminAuthenticated && (
                <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  Staff Verified
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              {portalMode === 'admin'
                ? 'Internal dispatch, SLA tracking, and proof-of-resolution console'
                : 'Student issue reporting portal with photo diagnostics and status tracking'}
            </p>
          </div>
        </div>

        {/* Navigation & Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-1"
            title="Select spoken Amazon Polly voice language"
          >
            <span className="inline-flex items-center gap-1 px-2 text-[11px] text-slate-400">
              <Globe className="h-3.5 w-3.5" />
              Voice:
            </span>
            {[
              { id: 'en', label: 'English' },
              { id: 'hi', label: 'Hinglish' },
            ].map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => onVoiceLanguageChange(lang.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  voiceLanguage === lang.id
                    ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>

          {portalMode === 'student' ? (
            <>
              <nav className="flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-1">
                <button
                  type="button"
                  onClick={() => onStudentTabChange('report')}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition sm:text-sm ${
                    activeStudentTab === 'report'
                      ? 'bg-slate-800 text-white shadow-sm ring-1 ring-white/15'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <PlusCircle className="h-4 w-4" />
                  Report Issue
                </button>
                <button
                  type="button"
                  onClick={() => onStudentTabChange('track')}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition sm:text-sm ${
                    activeStudentTab === 'track'
                      ? 'bg-slate-800 text-white shadow-sm ring-1 ring-white/15'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Search className="h-4 w-4" />
                  Track Tickets
                </button>
              </nav>

              <button
                type="button"
                onClick={() => onNavigatePortal('admin')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-white/25 hover:bg-slate-800 hover:text-white"
              >
                <Lock className="h-3.5 w-3.5 text-slate-400" />
                Admin Portal
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigatePortal('student')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Student Portal
              </button>
              {isAdminAuthenticated && (
                <button
                  type="button"
                  onClick={onAdminLogout}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
