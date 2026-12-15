import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Filter,
  FolderKanban,
  Hash,
  ImagePlus,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Wrench,
} from 'lucide-react';
import {
  exportTicketsToCsv,
  switchTicketVoice,
  updateTicket,
  uploadImageDirectlyToS3,
} from '../api';
import AudioPlayer from './AudioPlayer';

const CATEGORIES = [
  'All',
  'Electrical',
  'Plumbing',
  'IT/Wi-Fi',
  'Infrastructure',
  'Lost & Found',
  'Cleanliness',
];
const STATUSES = ['All', 'Open', 'In Progress', 'Resolved'];
const PRIORITIES = ['All', 'High', 'Medium', 'Low'];

const PRIORITY_BADGE = {
  High: 'border-rose-500/30 bg-rose-500/15 text-rose-200',
  Medium: 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  Low: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200',
};

const STATUS_BADGE = {
  Open: 'border-sky-500/30 bg-sky-500/15 text-sky-200',
  'In Progress': 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  Resolved: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200',
};

export default function DashboardTab({
  tickets,
  loading,
  lastSynced,
  onRefresh,
  onTicketUpdated,
  onPreviewImage,
  onAuthExpired,
}) {
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [switchingVoiceId, setSwitchingVoiceId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [assigneeDraft, setAssigneeDraft] = useState('');
  const [resImageDraft, setResImageDraft] = useState(null);
  const [resUploadBusy, setResUploadBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const resolutionFileInputRef = useRef(null);

  const kpis = useMemo(() => {
    const counts = { total: tickets.length, Open: 0, 'In Progress': 0, Resolved: 0 };
    const byCategory = {};
    for (const ticket of tickets) {
      if (counts[ticket.status] !== undefined) {
        counts[ticket.status] += 1;
      }
      if (ticket.category) {
        byCategory[ticket.category] = (byCategory[ticket.category] || 0) + 1;
      }
    }
    return { counts, byCategory };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (query) {
        const haystack = `${t.ticketId} ${t.rollNo || ''} ${t.department || ''} ${t.issueTitle} ${t.rawMessage} ${t.location} ${t.studentName}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [tickets, statusFilter, categoryFilter, priorityFilter, searchTerm]);

  const handleApiError = (err, prefix) => {
    if (err.status === 401) {
      onAuthExpired?.();
      return;
    }
    setErrorMsg(`${prefix}: ${err.message}`);
  };

  const handleStatusChange = async (ticketId, newStatus) => {
    setUpdatingId(ticketId);
    setErrorMsg('');
    try {
      const updated = await updateTicket(ticketId, { status: newStatus });
      onTicketUpdated?.(updated);
    } catch (err) {
      handleApiError(err, `Failed to update ${ticketId}`);
    } finally {
      setUpdatingId('');
    }
  };

  const handleVoiceSwitch = async (ticketId, nextLang) => {
    setSwitchingVoiceId(ticketId);
    setErrorMsg('');
    try {
      const updated = await switchTicketVoice(ticketId, nextLang);
      onTicketUpdated?.(updated);
    } catch (err) {
      setErrorMsg(`Failed to switch audio language: ${err.message}`);
    } finally {
      setSwitchingVoiceId('');
    }
  };

  const openManagePanel = (ticket) => {
    setEditingId(ticket.ticketId);
    setNoteDraft(ticket.resolutionNote || '');
    setAssigneeDraft(ticket.assignedTo || '');
    setResImageDraft(
      ticket.resolutionImageKey
        ? { imageKey: ticket.resolutionImageKey, previewUrl: ticket.resolutionImageUrl }
        : null
    );
    setErrorMsg('');
  };

  const handleResolutionPhotoUpload = async (file, ticketId) => {
    if (!file) return;
    setResUploadBusy(true);
    setErrorMsg('');
    try {
      const uploaded = await uploadImageDirectlyToS3(file, {
        purpose: 'resolution',
        ticketId,
      });
      setResImageDraft({
        imageKey: uploaded.imageKey,
        previewUrl: uploaded.previewUrl,
      });
    } catch (err) {
      handleApiError(err, 'Resolution photo upload failed');
    } finally {
      setResUploadBusy(false);
    }
  };

  const saveMaintenanceUpdate = async (ticketId) => {
    setUpdatingId(ticketId);
    setErrorMsg('');
    try {
      const payload = {
        assignedTo: assigneeDraft,
        resolutionNote: noteDraft,
        ...(resImageDraft?.imageKey ? { resolutionImageKey: resImageDraft.imageKey } : {}),
      };
      const updated = await updateTicket(ticketId, payload);
      onTicketUpdated?.(updated);
      setEditingId('');
      setResImageDraft(null);
    } catch (err) {
      handleApiError(err, `Failed to save update for ${ticketId}`);
    } finally {
      setUpdatingId('');
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Total Tickets', value: kpis.counts.total, icon: FolderKanban, accent: 'text-slate-100', border: 'border-t-slate-400/40' },
          { label: 'Open', value: kpis.counts.Open, icon: Clock, accent: 'text-sky-300', border: 'border-t-sky-400/50' },
          { label: 'In Progress', value: kpis.counts['In Progress'], icon: Wrench, accent: 'text-amber-300', border: 'border-t-amber-400/50' },
          { label: 'Resolved', value: kpis.counts.Resolved, icon: CheckCircle2, accent: 'text-emerald-300', border: 'border-t-emerald-400/50' },
        ].map(({ label, value, icon: Icon, accent, border }) => (
          <div key={label} className={`glass-card rounded-2xl border-t-2 ${border} p-5`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                {label}
              </span>
              <Icon className={`h-4 w-4 ${accent}`} />
            </div>
            <p className={`mt-3 font-mono text-3xl font-semibold tabular-nums ${accent}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Category Distribution Strip */}
      {Object.keys(kpis.byCategory).length > 0 && (
        <div className="glass-card flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3">
          <span className="mr-1 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            By Category:
          </span>
          {Object.entries(kpis.byCategory).map(([cat, count]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(categoryFilter === cat ? 'All' : cat)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition ${
                categoryFilter === cat
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/25'
              }`}
            >
              <span>{cat}</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-400">{count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Filter & Export Toolbar */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
              <Filter className="h-3.5 w-3.5" />
              Filters:
            </span>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 outline-none"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  Status: {s}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  Category: {c}
                </option>
              ))}
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              aria-label="Filter by priority"
              className="rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 outline-none"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  Priority: {p}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search ID, Roll No., location..."
                className="w-56 rounded-xl border border-white/10 bg-slate-950/80 py-2 pl-8 pr-3 text-xs text-slate-200 outline-none placeholder:text-slate-500 focus:border-slate-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {lastSynced && <span className="text-xs text-slate-500">Synced {lastSynced}</span>}
            <button
              type="button"
              onClick={() => exportTicketsToCsv(filteredTickets)}
              disabled={filteredTickets.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-slate-100 transition hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Ticket Cards */}
      {loading && tickets.length === 0 ? (
        <div className="glass-panel flex items-center justify-center gap-3 rounded-2xl p-12 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading maintenance queue...
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="glass-panel rounded-2xl p-12 text-center text-sm text-slate-400">
          No tickets match the current filters.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTickets.map((ticket) => {
            const isUpdating = updatingId === ticket.ticketId;
            const isEditing = editingId === ticket.ticketId;

            return (
              <article
                key={ticket.ticketId}
                className="glass-card rounded-2xl p-5 transition hover:border-white/15"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex flex-1 flex-col gap-4 sm:flex-row">
                    <div className="flex shrink-0 gap-2">
                      {ticket.imageUrl ? (
                        <button
                          type="button"
                          onClick={() => onPreviewImage?.(ticket, 'issue')}
                          className="group relative h-24 w-24 overflow-hidden rounded-xl border border-white/10 bg-slate-950"
                          title="Inspect issue photo"
                        >
                          <img
                            src={ticket.imageUrl}
                            alt={ticket.issueTitle}
                            className="h-full w-full object-cover transition group-hover:scale-105"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                            <Eye className="h-4 w-4 text-white" />
                          </span>
                        </button>
                      ) : (
                        <div className="flex h-24 w-24 items-center justify-center rounded-xl border border-white/10 bg-slate-950/60 text-center text-[11px] text-slate-500">
                          No Photo
                        </div>
                      )}

                      {ticket.resolutionImageUrl && (
                        <button
                          type="button"
                          onClick={() => onPreviewImage?.(ticket, 'resolution')}
                          className="group relative h-24 w-24 overflow-hidden rounded-xl border border-emerald-500/30 bg-slate-950"
                          title="Inspect resolution proof photo"
                        >
                          <img
                            src={ticket.resolutionImageUrl}
                            alt="Resolution proof"
                            className="h-full w-full object-cover transition group-hover:scale-105"
                          />
                          <span className="absolute inset-x-0 bottom-0 bg-emerald-950/90 py-0.5 text-center text-[10px] text-emerald-200">
                            Fixed
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-100">
                          {ticket.ticketId}
                        </span>
                        {ticket.rollNo && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-200">
                            <Hash className="h-3 w-3" />
                            {ticket.rollNo}
                          </span>
                        )}
                        <span className="rounded-md border border-white/10 bg-slate-950/70 px-2 py-0.5 text-[11px] font-medium text-slate-200">
                          {ticket.category}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                            PRIORITY_BADGE[ticket.priority] || PRIORITY_BADGE.Medium
                          }`}
                        >
                          {ticket.priority}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                            STATUS_BADGE[ticket.status] || STATUS_BADGE.Open
                          }`}
                        >
                          {ticket.status}
                        </span>
                      </div>

                      <h4 className="text-base font-semibold text-white">{ticket.issueTitle}</h4>
                      <p className="text-xs text-slate-300">{ticket.rawMessage}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" />
                          {ticket.location}
                        </span>
                        <span>Reporter: {ticket.studentName || 'Campus Student'}</span>
                        {ticket.department && <span>Dept: {ticket.department}</span>}
                        {ticket.contactInfo && <span>Contact: {ticket.contactInfo}</span>}
                        <span>{new Date(ticket.createdAt).toLocaleString()}</span>
                        {ticket.assignedTo && (
                          <span className="text-slate-200">Assigned: {ticket.assignedTo}</span>
                        )}
                      </div>

                      {ticket.rekognitionLabels?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] text-slate-500">Detected:</span>
                          {ticket.rekognitionLabels.map((lbl) => (
                            <span
                              key={lbl.name}
                              className="rounded-md border border-white/10 bg-slate-950/70 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                            >
                              {lbl.name} ({Number(lbl.confidence).toFixed(1)}%)
                            </span>
                          ))}
                        </div>
                      )}

                      {ticket.resolutionNote && !isEditing && (
                        <p className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-300">
                          Maintenance Note: {ticket.resolutionNote}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex shrink-0 flex-col gap-2.5 lg:w-72">
                    <div className="flex items-center gap-2">
                      <select
                        value={ticket.status}
                        disabled={isUpdating}
                        onChange={(e) => handleStatusChange(ticket.ticketId, e.target.value)}
                        aria-label={`Update status for ${ticket.ticketId}`}
                        className="flex-1 rounded-xl border border-white/15 bg-slate-950/90 px-3 py-2 text-xs font-medium text-slate-100 outline-none focus:border-slate-500 disabled:opacity-50"
                      >
                        <option value="Open">Open</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Resolved">Resolved</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId('') : openManagePanel(ticket))}
                        className="rounded-xl border border-white/10 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {isEditing ? 'Close' : 'Manage'}
                      </button>
                    </div>

                    <AudioPlayer
                      src={ticket.audioUrl}
                      language={ticket.language || 'en'}
                      voiceId={ticket.voiceId}
                      label="Voice Status"
                      onSwitchLanguage={(nextLang) => handleVoiceSwitch(ticket.ticketId, nextLang)}
                      switching={switchingVoiceId === ticket.ticketId}
                    />
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
                    <div className="grid gap-3 sm:grid-cols-12">
                      <input
                        type="text"
                        value={assigneeDraft}
                        onChange={(e) => setAssigneeDraft(e.target.value)}
                        placeholder="Assigned team or technician"
                        className="rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 sm:col-span-5"
                      />
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Maintenance action or resolution note..."
                        className="rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 sm:col-span-7"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <input
                          ref={resolutionFileInputRef}
                          type="file"
                          accept="image/jpeg,image/png"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleResolutionPhotoUpload(f, ticket.ticketId);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={resUploadBusy}
                          onClick={() => resolutionFileInputRef.current?.click()}
                          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                        >
                          {resUploadBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ImagePlus className="h-3.5 w-3.5" />
                          )}
                          {resImageDraft ? 'Replace Resolution Photo' : 'Upload Resolution Photo'}
                        </button>
                        {resImageDraft?.previewUrl && (
                          <img
                            src={resImageDraft.previewUrl}
                            alt="Resolution preview"
                            className="h-10 w-10 rounded-lg border border-emerald-500/30 object-cover"
                          />
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isUpdating || resUploadBusy}
                        onClick={() => saveMaintenanceUpdate(ticket.ticketId)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-600/85 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                      >
                        {isUpdating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save Update'}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
