import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Droplets,
  Hash,
  ImagePlus,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  PackageSearch,
  Send,
  Sparkles,
  Tag,
  Trash,
  Trash2,
  UploadCloud,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  createTicket,
  getSavedStudentRollNo,
  switchTicketVoice,
  uploadImageDirectlyToS3,
} from '../api';
import AudioPlayer from './AudioPlayer';

const CATEGORY_OPTIONS = [
  { id: 'Auto', label: 'Auto AI', icon: Sparkles },
  { id: 'Electrical', label: 'Electrical', icon: Zap },
  { id: 'Plumbing', label: 'Plumbing', icon: Droplets },
  { id: 'IT/Wi-Fi', label: 'IT / Wi-Fi', icon: Wifi },
  { id: 'Infrastructure', label: 'Infrastructure', icon: Building2 },
  { id: 'Lost & Found', label: 'Lost & Found', icon: PackageSearch },
  { id: 'Cleanliness', label: 'Cleanliness', icon: Trash },
];

const PRIORITY_OPTIONS = [
  { id: 'Auto', label: 'Auto AI', dot: 'bg-slate-400' },
  { id: 'Low', label: 'Low', dot: 'bg-emerald-400' },
  { id: 'Medium', label: 'Medium', dot: 'bg-amber-400' },
  { id: 'High', label: 'High', dot: 'bg-rose-400' },
];

const QUICK_EXAMPLES = [
  {
    label: 'Broken light (Block A)',
    message: 'There is a broken light flickering in Block A, 2nd floor.',
    location: 'Block A, 2nd Floor',
  },
  {
    label: 'Washroom water leak',
    message: 'Water leakage near the 3rd floor washroom corridor.',
    location: '3rd Floor, Washroom Corridor',
  },
  {
    label: 'Hostel Wi-Fi outage',
    message: 'Hostel Wi-Fi router is not working in Room 204.',
    location: 'Hostel, Room 204',
  },
];

const PRIORITY_STYLES = {
  High: 'border-rose-500/30 bg-rose-500/15 text-rose-200',
  Medium: 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  Low: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200',
};

export default function ReportIssueTab({
  recentTickets,
  voiceLanguage,
  onTicketCreated,
  onTicketUpdated,
  onGoToTrack,
  onPreviewImage,
}) {
  const [rollNo, setRollNo] = useState(() => getSavedStudentRollNo());
  const [studentName, setStudentName] = useState('');
  const [department, setDepartment] = useState('');
  const [contactInfo, setContactInfo] = useState('');

  const [message, setMessage] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('Auto');
  const [priority, setPriority] = useState('Auto');

  const [uploadState, setUploadState] = useState('idle');
  const [uploadError, setUploadError] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [switchingVoice, setSwitchingVoice] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedTicket, setSubmittedTicket] = useState(null);

  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    setSpeechSupported(Boolean(SpeechRecognition));
    return () => {
      recognitionRef.current?.stop?.();
    };
  }, []);

  const processSelectedFile = async (file) => {
    if (!file) return;
    setUploadError('');
    const localObjectUrl = URL.createObjectURL(file);
    setUploadedMedia({
      fileName: file.name,
      localUrl: localObjectUrl,
      imageKey: '',
      previewUrl: localObjectUrl,
      rekognitionLabels: [],
      suggestedCategory: '',
    });

    try {
      const result = await uploadImageDirectlyToS3(file, {
        purpose: 'issue',
        onStage: (stage) => setUploadState(stage),
      });
      setUploadedMedia({
        fileName: file.name,
        localUrl: localObjectUrl,
        ...result,
      });
      setUploadState('ready');
    } catch (err) {
      setUploadState('error');
      setUploadError(err.message);
      setUploadedMedia(null);
    }
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) await processSelectedFile(file);
  };

  const handlePaste = async (event) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          await processSelectedFile(file);
          break;
        }
      }
    }
  };

  const toggleVoiceInput = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = voiceLanguage === 'hi' ? 'en-IN' : 'en-US';
    recognition.interimResults = false;
    recognition.onresult = (evt) => {
      const transcript = evt.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setMessage((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError('');

    const cleanRoll = rollNo.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9-]{2,24}$/.test(cleanRoll)) {
      setSubmitError('Please enter a valid Student Roll No. (2-24 letters/numbers, e.g., 23CSE042).');
      return;
    }
    if (!message.trim() && !uploadedMedia?.imageKey) {
      setSubmitError('Please describe the issue or upload a photo.');
      return;
    }
    if (['presigning', 'uploading', 'analyzing'].includes(uploadState)) {
      setSubmitError('Please wait for the photo upload and analysis to finish.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createTicket({
        rollNo: cleanRoll,
        message: message.trim(),
        language: voiceLanguage,
        ...(uploadedMedia?.imageKey ? { imageKey: uploadedMedia.imageKey } : {}),
        ...(uploadedMedia?.rekognitionLabels?.length
          ? { rekognitionLabels: uploadedMedia.rekognitionLabels }
          : {}),
        ...(studentName.trim() ? { studentName: studentName.trim() } : {}),
        ...(department.trim() ? { department: department.trim() } : {}),
        ...(contactInfo.trim() ? { contactInfo: contactInfo.trim() } : {}),
        ...(category !== 'Auto' ? { category } : {}),
        ...(location.trim() ? { location: location.trim() } : {}),
        ...(priority !== 'Auto' ? { priority } : {}),
        channel: 'Web Portal',
      });

      setSubmittedTicket(created);
      onTicketCreated?.(created);

      setRollNo(cleanRoll);
      setMessage('');
      setLocation('');
      setCategory('Auto');
      setPriority('Auto');
      setUploadedMedia(null);
      setUploadState('idle');
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchSubmittedVoice = async (nextLang) => {
    if (!submittedTicket) return;
    setSwitchingVoice(true);
    try {
      const updated = await switchTicketVoice(submittedTicket.ticketId, nextLang);
      setSubmittedTicket(updated);
      onTicketUpdated?.(updated);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSwitchingVoice(false);
    }
  };

  const stageLabel = {
    presigning: 'Preparing secure S3 upload...',
    uploading: 'Uploading image directly to Amazon S3...',
    analyzing: 'Scanning objects with Amazon Rekognition...',
  }[uploadState];

  const myTicketsForRoll = rollNo.trim()
    ? recentTickets.filter(
        (t) => String(t.rollNo || '').toUpperCase() === rollNo.replace(/\s+/g, '').toUpperCase()
      )
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-12" onPaste={handlePaste}>
      {/* Left: Structured Issue Submission Form */}
      <form
        onSubmit={handleSubmit}
        className="glass-panel space-y-5 rounded-2xl p-5 sm:p-6 lg:col-span-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h2 className="text-base font-semibold text-white">Submit Maintenance Request</h2>
            <p className="text-xs text-slate-400">
              Enter your Roll No. and issue details. Maintenance staff will track and resolve your request.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => {
                  setMessage(ex.message);
                  setLocation(ex.location);
                }}
                className="rounded-lg border border-white/10 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-white/25 hover:bg-slate-800"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        {/* Section 1: Student Details */}
        <div className="space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            1. Student Information
          </p>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="student-roll-no" className="mb-1.5 block text-xs font-medium text-slate-200">
                Student Roll No. <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Hash className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  id="student-roll-no"
                  type="text"
                  required
                  value={rollNo}
                  onChange={(e) => setRollNo(e.target.value.toUpperCase())}
                  placeholder="e.g., 23CSE042"
                  className="w-full rounded-xl border border-white/15 bg-slate-950/80 py-2 pl-8 pr-3 font-mono text-xs uppercase text-slate-100 outline-none placeholder:normal-case placeholder:font-sans placeholder:text-slate-500 focus:border-slate-400"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reporter-name" className="mb-1.5 block text-xs font-medium text-slate-300">
                Full Name
              </label>
              <input
                id="reporter-name"
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="e.g., Aarav Patel"
                className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-slate-500"
              />
            </div>

            <div>
              <label htmlFor="student-dept" className="mb-1.5 block text-xs font-medium text-slate-300">
                Department / Hostel (Optional)
              </label>
              <input
                id="student-dept"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g., CSE / Hostel Block B"
                className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-slate-500"
              />
            </div>

            <div>
              <label htmlFor="reporter-contact" className="mb-1.5 block text-xs font-medium text-slate-300">
                Email / Phone (Optional)
              </label>
              <input
                id="reporter-contact"
                type="text"
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                placeholder="For status notifications"
                className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-slate-500"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Direct S3 Photo Upload */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              2. Issue Photo (Optional)
            </span>
            <span className="text-[11px] text-slate-500">JPEG or PNG, max 5 MB • drag, drop, or paste</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) processSelectedFile(file);
              e.target.value = '';
            }}
            className="hidden"
          />

          {!uploadedMedia ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center transition ${
                isDragging
                  ? 'border-emerald-400/60 bg-emerald-500/10'
                  : 'border-white/15 bg-slate-950/50 hover:border-white/30 hover:bg-slate-900/60'
              }`}
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-slate-900 text-slate-300 transition group-hover:scale-105">
                <UploadCloud className="h-4 w-4" />
              </div>
              <p className="mt-2 text-xs font-medium text-slate-200">
                Drop a photo here, or click to upload directly to S3
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Automatically detects objects to pre-classify the issue
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3.5">
              <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start">
                <img
                  src={uploadedMedia.previewUrl}
                  alt={uploadedMedia.fileName}
                  className="h-24 w-24 shrink-0 rounded-lg border border-white/10 object-cover bg-slate-900"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="truncate text-xs font-medium text-slate-200">
                        {uploadedMedia.fileName}
                      </p>
                      {stageLabel ? (
                        <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-amber-300">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {stageLabel}
                        </p>
                      ) : (
                        <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Uploaded to S3
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="rounded-lg border border-white/10 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUploadedMedia(null);
                          setUploadState('idle');
                          setUploadError('');
                        }}
                        aria-label="Remove uploaded image"
                        className="rounded-lg border border-white/10 bg-slate-800 p-1.5 text-slate-300 hover:bg-rose-950/60 hover:text-rose-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {uploadedMedia.rekognitionLabels?.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Sparkles className="h-3 w-3" />
                          Detected Objects:
                        </span>
                        {uploadedMedia.suggestedCategory && category === 'Auto' && (
                          <button
                            type="button"
                            onClick={() => setCategory(uploadedMedia.suggestedCategory)}
                            className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
                          >
                            Apply suggested: {uploadedMedia.suggestedCategory}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {uploadedMedia.rekognitionLabels.map((lbl) => (
                          <span
                            key={lbl.name}
                            className="rounded-md border border-white/10 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-200"
                          >
                            {lbl.name} {Number(lbl.confidence).toFixed(1)}%
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {uploadError && <p className="text-xs text-rose-300">{uploadError}</p>}
        </div>

        {/* Section 3: Issue Description & Routing */}
        <div className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            3. Issue Details
          </p>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="issue-desc" className="text-xs font-medium text-slate-300">
                Description
              </label>
              {speechSupported && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    listening
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                      : 'border-white/10 bg-slate-900/70 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {listening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                  {listening ? 'Stop Dictation' : 'Voice Input'}
                </button>
              )}
            </div>
            <textarea
              id="issue-desc"
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe the issue clearly (e.g., broken ceiling light flickering near Room 204)..."
              className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-slate-500"
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-medium text-slate-300">Category</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map(({ id, label, icon: Icon }) => {
                const active = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCategory(id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/20 hover:bg-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="issue-location" className="mb-1.5 block text-xs font-medium text-slate-300">
                Location (Optional)
              </label>
              <input
                id="issue-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Auto-detect or enter location..."
                className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-slate-500"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-300">Urgency</span>
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-1">
                {PRIORITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPriority(opt.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium transition ${
                      priority === opt.id
                        ? 'bg-slate-800 text-white ring-1 ring-white/15'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${opt.dot}`} />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {submitError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
            {submitError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            <ImagePlus className="h-4 w-4" />
            {uploadedMedia ? 'Change Photo' : 'Attach Photo'}
          </button>

          <button
            type="submit"
            disabled={submitting || ['presigning', 'uploading', 'analyzing'].includes(uploadState)}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-600/85 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Submitting...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Submit Ticket
              </>
            )}
          </button>
        </div>
      </form>

      {/* Right: Confirmation Card & Student Roll No. Tickets */}
      <div className="space-y-5 lg:col-span-5">
        {submittedTicket ? (
          <div className="glass-panel rounded-2xl border-emerald-500/20 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <p className="text-xs font-medium text-emerald-300">
                  Ticket Created Successfully
                </p>
                <h3 className="font-mono text-lg font-semibold text-white">
                  {submittedTicket.ticketId}
                </h3>
                {submittedTicket.rollNo && (
                  <p className="mt-0.5 font-mono text-xs text-slate-400">
                    Roll No: {submittedTicket.rollNo}
                  </p>
                )}
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  PRIORITY_STYLES[submittedTicket.priority] || PRIORITY_STYLES.Medium
                }`}
              >
                {submittedTicket.priority} Priority
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-slate-100">
                {submittedTicket.issueTitle}
              </p>
              <p className="text-xs leading-relaxed text-slate-300">
                {submittedTicket.replyMessage}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-white/10 bg-slate-950/60 p-2.5">
                <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                  Category
                </span>
                <span className="mt-1 inline-flex items-center gap-1.5 font-medium text-slate-100">
                  <Tag className="h-3.5 w-3.5 text-slate-400" />
                  {submittedTicket.category}
                </span>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-950/60 p-2.5">
                <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                  Location
                </span>
                <span className="mt-1 inline-flex items-center gap-1.5 font-medium text-slate-100">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {submittedTicket.location}
                </span>
              </div>
            </div>

            {submittedTicket.imageUrl && (
              <button
                type="button"
                onClick={() => onPreviewImage?.(submittedTicket, 'issue')}
                className="block w-full overflow-hidden rounded-xl border border-white/10 bg-slate-950"
              >
                <img
                  src={submittedTicket.imageUrl}
                  alt={submittedTicket.issueTitle}
                  className="max-h-48 w-full object-cover"
                />
              </button>
            )}

            {submittedTicket.rekognitionLabels?.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {submittedTicket.rekognitionLabels.map((lbl) => (
                  <span
                    key={lbl.name}
                    className="rounded-md border border-white/10 bg-slate-950/80 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                  >
                    {lbl.name} {Number(lbl.confidence).toFixed(1)}%
                  </span>
                ))}
              </div>
            )}

            <AudioPlayer
              src={submittedTicket.audioUrl}
              language={submittedTicket.language || voiceLanguage}
              voiceId={submittedTicket.voiceId}
              label="Voice Confirmation"
              onSwitchLanguage={handleSwitchSubmittedVoice}
              switching={switchingVoice}
            />

            <button
              type="button"
              onClick={() => onGoToTrack?.(submittedTicket.rollNo || submittedTicket.ticketId)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-slate-800/80 px-4 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700"
            >
              Track My Tickets
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="glass-card rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-white">Service Desk Guidelines</h3>
            <ul className="mt-3 space-y-2.5 text-xs text-slate-300">
              <li className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                <span className="font-medium text-slate-100">Roll No. Based Tracking</span>
                <p className="mt-0.5 text-slate-400">
                  Your Student Roll No. links all your maintenance tickets so you can inspect status anytime.
                </p>
              </li>
              <li className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                <span className="font-medium text-slate-100">Direct Photo Diagnostics</span>
                <p className="mt-0.5 text-slate-400">
                  Attach a photo to auto-identify equipment or damage and prioritize dispatch.
                </p>
              </li>
              <li className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                <span className="font-medium text-slate-100">Hinglish & English Voice Confirmation</span>
                <p className="mt-0.5 text-slate-400">
                  Listen to spoken ticket confirmations and status updates in Hinglish or English.
                </p>
              </li>
            </ul>
          </div>
        )}

        {/* Roll No. Quick Ticket Summary */}
        <div className="glass-card rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              {rollNo.trim() ? `Tickets for ${rollNo.toUpperCase()}` : 'Your Submitted Tickets'}
            </h3>
            <button
              type="button"
              onClick={() => onGoToTrack?.(rollNo.trim().toUpperCase())}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Open Tracker
            </button>
          </div>

          {!rollNo.trim() ? (
            <p className="text-xs text-slate-500">
              Enter your Roll No. in the form to see your existing tickets here.
            </p>
          ) : myTicketsForRoll.length === 0 ? (
            <p className="text-xs text-slate-500">
              No tickets found yet for Roll No. <span className="font-mono text-slate-300">{rollNo.toUpperCase()}</span>.
            </p>
          ) : (
            <div className="space-y-2">
              {myTicketsForRoll.slice(0, 4).map((t) => (
                <button
                  key={t.ticketId}
                  type="button"
                  onClick={() => onGoToTrack?.(t.ticketId)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/50 px-3 py-2.5 text-left transition hover:border-white/20 hover:bg-slate-900/70"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-100">
                      <span className="mr-2 font-mono text-slate-400">{t.ticketId}</span>
                      {t.issueTitle}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {t.location} • {t.category}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-white/10 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
                    {t.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
