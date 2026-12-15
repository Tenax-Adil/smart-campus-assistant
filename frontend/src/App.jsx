import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { clearAdminSession, fetchTickets, getAdminToken } from './api';
import AdminLoginGate from './components/AdminLoginGate';
import DashboardTab from './components/DashboardTab';
import HeaderStatusBar from './components/HeaderStatusBar';
import ReportIssueTab from './components/ReportIssueTab';
import TrackTicketsTab from './components/TrackTicketsTab';

function detectInitialPortal() {
  if (typeof window === 'undefined') return 'student';
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'student';
}

export default function App() {
  const [portalMode, setPortalMode] = useState(detectInitialPortal);
  const [activeStudentTab, setActiveStudentTab] = useState('report');
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(() => Boolean(getAdminToken()));
  const [voiceLanguage, setVoiceLanguage] = useState('hi');
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [connectionState, setConnectionState] = useState('checking');
  const [lastSynced, setLastSynced] = useState('');
  const [trackQuery, setTrackQuery] = useState('');
  const [previewModal, setPreviewModal] = useState(null);

  useEffect(() => {
    const handlePopState = () => {
      setPortalMode(detectInitialPortal());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchTickets();
      setTickets(data);
      setConnectionState('connected');
      setLastSynced(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    } catch {
      setConnectionState('error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const handleNavigatePortal = (target) => {
    const nextPath = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPortalMode(target);
  };

  const handleAdminLogout = () => {
    clearAdminSession();
    setIsAdminAuthenticated(false);
  };

  const handleTicketCreated = (created) => {
    setTickets((prev) => [created, ...prev.filter((t) => t.ticketId !== created.ticketId)]);
    setConnectionState('connected');
  };

  const handleTicketUpdated = (updated) => {
    setTickets((prev) =>
      prev.map((t) => (t.ticketId === updated.ticketId ? updated : t))
    );
  };

  const handleGoToTrack = (searchValue = '') => {
    setTrackQuery(searchValue);
    setActiveStudentTab('track');
    handleNavigatePortal('student');
  };

  const handlePreviewImage = (ticket, kind = 'issue') => {
    const url = kind === 'resolution' ? ticket.resolutionImageUrl : ticket.imageUrl;
    if (!url) return;
    setPreviewModal({
      ticket,
      kind,
      url,
      label: kind === 'resolution' ? 'Resolution Proof Photo' : 'Reported Issue Photo',
    });
  };

  return (
    <div className="mx-auto min-h-screen max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="space-y-6">
        <HeaderStatusBar
          portalMode={portalMode}
          activeStudentTab={activeStudentTab}
          onStudentTabChange={setActiveStudentTab}
          onNavigatePortal={handleNavigatePortal}
          isAdminAuthenticated={isAdminAuthenticated}
          onAdminLogout={handleAdminLogout}
          connectionState={connectionState}
          voiceLanguage={voiceLanguage}
          onVoiceLanguageChange={setVoiceLanguage}
        />

        <main>
          {portalMode === 'student' ? (
            <>
              {activeStudentTab === 'report' && (
                <ReportIssueTab
                  recentTickets={tickets}
                  voiceLanguage={voiceLanguage}
                  onTicketCreated={handleTicketCreated}
                  onTicketUpdated={handleTicketUpdated}
                  onGoToTrack={handleGoToTrack}
                  onPreviewImage={handlePreviewImage}
                />
              )}

              {activeStudentTab === 'track' && (
                <TrackTicketsTab
                  key={trackQuery}
                  tickets={tickets}
                  initialQuery={trackQuery}
                  loading={loading}
                  onRefresh={loadTickets}
                  onTicketUpdated={handleTicketUpdated}
                  onPreviewImage={handlePreviewImage}
                />
              )}
            </>
          ) : isAdminAuthenticated ? (
            <DashboardTab
              tickets={tickets}
              loading={loading}
              lastSynced={lastSynced}
              onRefresh={loadTickets}
              onTicketUpdated={handleTicketUpdated}
              onPreviewImage={handlePreviewImage}
              onAuthExpired={handleAdminLogout}
            />
          ) : (
            <AdminLoginGate
              onAuthenticated={() => {
                setIsAdminAuthenticated(true);
                loadTickets();
              }}
              onBackToStudent={() => handleNavigatePortal('student')}
            />
          )}
        </main>
      </div>

      {/* Image Lightbox Modal */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPreviewModal(null)}
        >
          <div
            className="glass-panel max-w-2xl overflow-hidden rounded-2xl p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-slate-400">
                  {previewModal.ticket.ticketId} • {previewModal.label}
                </p>
                <h3 className="text-sm font-semibold text-white">
                  {previewModal.ticket.issueTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="rounded-lg border border-white/10 p-1.5 text-slate-300 hover:bg-slate-800"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewModal.url}
              alt={previewModal.ticket.issueTitle}
              className="max-h-[70vh] w-full rounded-xl border border-white/10 object-contain bg-slate-950"
            />
            {previewModal.kind === 'issue' &&
              previewModal.ticket.rekognitionLabels?.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {previewModal.ticket.rekognitionLabels.map((lbl) => (
                    <span
                      key={lbl.name}
                      className="rounded-md border border-white/10 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-200"
                    >
                      {lbl.name} ({Number(lbl.confidence).toFixed(1)}%)
                    </span>
                  ))}
                </div>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
