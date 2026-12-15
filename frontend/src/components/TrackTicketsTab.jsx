import { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Eye,
  Hash,
  MapPin,
  RefreshCw,
  Search,
} from 'lucide-react';
import { fetchTickets, getSavedStudentRollNo, switchTicketVoice } from '../api';
import AudioPlayer from './AudioPlayer';

const STATUS_BADGE = {
  Open: 'border-sky-500/30 bg-sky-500/15 text-sky-200',
  'In Progress': 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  Resolved: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200',
};

const PRIORITY_BADGE = {
  High: 'border-rose-500/30 bg-rose-500/15 text-rose-200',
  Medium: 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  Low: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200',
};

const PROGRESS_STEPS = ['Open', 'In Progress', 'Resolved'];

function ProgressStepper({ status }) {
  const currentIdx = Math.max(0, PROGRESS_STEPS.indexOf(status));
  return (
    <div className="flex items-center gap-2 py-1">
      {PROGRESS_STEPS.map((step, idx) => {
        const done = idx < currentIdx || status === 'Resolved';
        const active = idx === currentIdx && status !== 'Resolved';
        return (
          <div key={step} className="flex flex-1 items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-semibold ${
                  done
                    ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                    : active
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : 'border-white/15 bg-slate-950 text-slate-500'
                }`}
              >
                {done ? <Check className="h-3 w-3" /> : idx + 1}
              </span>
              <span
                className={`text-[11px] font-medium ${
                  done || active ? 'text-slate-200' : 'text-slate-500'
                }`}
              >
                {step}
              </span>
            </div>
            {idx < PROGRESS_STEPS.length - 1 && (
              <div
                className={`h-px flex-1 ${
                  idx < currentIdx ? 'bg-emerald-500/50' : 'bg-white/10'
                }`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function TrackTicketsTab({
  tickets,
  initialQuery = '',
  loading,
  onRefresh,
  onTicketUpdated,
  onPreviewImage,
}) {
  const [query, setQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState('All');
  const [switchingId, setSwitchingId] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [rollTicketsOverride, setRollTicketsOverride] = useState(null);
  const savedRollNo = getSavedStudentRollNo();

  const sourceList = rollTicketsOverride !== null ? rollTicketsOverride : tickets;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sourceList.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (!q || rollTicketsOverride !== null) return true;
      const text = `${t.ticketId} ${t.rollNo || ''} ${t.department || ''} ${t.issueTitle} ${t.rawMessage} ${t.location} ${t.category} ${t.studentName}`.toLowerCase();
      return text.includes(q);
    });
  }, [sourceList, query, statusFilter, rollTicketsOverride]);

  const handleRollLookup = async (roll) => {
    const clean = roll.replace(/\s+/g, '').toUpperCase();
    if (!clean) {
      setRollTicketsOverride(null);
      setQuery('');
      return;
    }
    setQuery(clean);
    setLookupBusy(true);
    try {
      const results = await fetchTickets({ rollNo: clean });
      setRollTicketsOverride(results);
    } finally {
      setLookupBusy(false);
    }
  };

  const handleQueryChange = (val) => {
    setQuery(val);
    if (rollTicketsOverride !== null) {
      setRollTicketsOverride(null);
    }
  };

  const handleSwitchVoice = async (ticketId, nextLang) => {
    setSwitchingId(ticketId);
    try {
      const updated = await switchTicketVoice(ticketId, nextLang);
      onTicketUpdated?.(updated);
      if (rollTicketsOverride !== null) {
        setRollTicketsOverride((prev) =>
          prev ? prev.map((t) => (t.ticketId === updated.ticketId ? updated : t)) : prev
        );
      }
    } finally {
      setSwitchingId('');
    }
  };

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                placeholder="Search by Roll No. (e.g. 23CSE042) or Ticket ID (TKT-...)..."
                className="w-full rounded-xl border border-white/10 bg-slate-950/80 py-2 pl-10 pr-4 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-slate-500"
              />
            </div>

            {savedRollNo && (
              <button
                type="button"
                disabled={lookupBusy}
                onClick={() => handleRollLookup(savedRollNo)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20"
              >
                <Hash className="h-3.5 w-3.5" />
                My Tickets ({savedRollNo})
              </button>
            )}

            {(query || rollTicketsOverride !== null) && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setRollTicketsOverride(null);
                }}
                className="rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {['All', 'Open', 'In Progress', 'Resolved'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  statusFilter === st
                    ? 'border-white/25 bg-slate-800 text-white'
                    : 'border-white/10 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setRollTicketsOverride(null);
                onRefresh();
              }}
              disabled={loading || lookupBusy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading || lookupBusy ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="glass-panel rounded-2xl p-12 text-center text-sm text-slate-400">
          No matching tickets found. Submit an issue in Report Issue or search another Roll No.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((ticket) => (
            <article key={ticket.ticketId} className="glass-card rounded-2xl p-5 space-y-4">
              <div className="grid gap-4 lg:grid-cols-12">
                <div className="space-y-2 lg:col-span-7">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-white">
                      {ticket.ticketId}
                    </span>
                    {ticket.rollNo && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 font-mono text-xs font-medium text-indigo-200">
                        <Hash className="h-3 w-3" />
                        {ticket.rollNo}
                      </span>
                    )}
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        STATUS_BADGE[ticket.status] || STATUS_BADGE.Open
                      }`}
                    >
                      {ticket.status}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        PRIORITY_BADGE[ticket.priority] || PRIORITY_BADGE.Medium
                      }`}
                    >
                      {ticket.priority}
                    </span>
                    <span className="rounded-md border border-white/10 bg-slate-950/70 px-2 py-0.5 text-xs text-slate-300">
                      {ticket.category}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-white">{ticket.issueTitle}</h3>
                  <p className="text-xs text-slate-300">{ticket.rawMessage}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {ticket.location}
                    </span>
                    <span>Reporter: {ticket.studentName || 'Campus Student'}</span>
                    {ticket.department && <span>Dept: {ticket.department}</span>}
                    {ticket.assignedTo && (
                      <span className="text-slate-200">Assigned: {ticket.assignedTo}</span>
                    )}
                  </div>
                  <ProgressStepper status={ticket.status} />
                </div>

                <div className="lg:col-span-5">
                  <AudioPlayer
                    src={ticket.audioUrl}
                    language={ticket.language || 'en'}
                    voiceId={ticket.voiceId}
                    label="Latest Status Voice Update"
                    onSwitchLanguage={(nextLang) => handleSwitchVoice(ticket.ticketId, nextLang)}
                    switching={switchingId === ticket.ticketId}
                  />
                </div>
              </div>

              {(ticket.imageUrl || ticket.resolutionImageUrl) && (
                <div className="flex flex-wrap gap-3">
                  {ticket.imageUrl && (
                    <button
                      type="button"
                      onClick={() => onPreviewImage?.(ticket, 'issue')}
                      className="group relative overflow-hidden rounded-xl border border-white/10 bg-slate-950 text-left"
                    >
                      <img
                        src={ticket.imageUrl}
                        alt="Reported issue"
                        className="h-24 w-32 object-cover transition group-hover:scale-105"
                      />
                      <span className="flex items-center justify-between bg-slate-900/90 px-2 py-1 text-[10px] text-slate-300">
                        Issue Photo <Eye className="h-3 w-3" />
                      </span>
                    </button>
                  )}
                  {ticket.resolutionImageUrl && (
                    <button
                      type="button"
                      onClick={() => onPreviewImage?.(ticket, 'resolution')}
                      className="group relative overflow-hidden rounded-xl border border-emerald-500/25 bg-slate-950 text-left"
                    >
                      <img
                        src={ticket.resolutionImageUrl}
                        alt="Resolution proof"
                        className="h-24 w-32 object-cover transition group-hover:scale-105"
                      />
                      <span className="flex items-center justify-between bg-emerald-950/90 px-2 py-1 text-[10px] text-emerald-200">
                        Fix Proof <Eye className="h-3 w-3" />
                      </span>
                    </button>
                  )}
                </div>
              )}

              {ticket.activityLog?.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3.5">
                  <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    <Clock className="h-3 w-3" />
                    Activity Timeline
                  </p>
                  <div className="space-y-2 border-l border-white/10 pl-3.5">
                    {ticket.activityLog.map((entry, idx) => (
                      <div key={idx} className="relative flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="absolute -left-[18px] top-1.5 h-2 w-2 rounded-full bg-emerald-400/80" />
                        <span className="text-slate-200">
                          <span className="font-medium text-slate-100">{entry.status}</span>
                          {' — '}
                          <span className="text-slate-300">{entry.note}</span>
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-slate-500">
                          {new Date(entry.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
