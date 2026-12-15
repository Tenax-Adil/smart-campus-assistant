import { useEffect, useRef, useState } from 'react';
import { Globe, Loader2, Pause, Play, Volume2 } from 'lucide-react';

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function AudioPlayer({
  src,
  language = 'en',
  voiceId,
  label,
  onSwitchLanguage,
  switching = false,
}) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.load();
    }
  }, [src]);

  if (!src) return null;

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const handleSeek = (event) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const resolvedVoice = voiceId || (language === 'hi' ? 'Kajal' : 'Joanna');
  const langLabel = language === 'hi' ? `Hinglish • ${resolvedVoice}` : `English • ${resolvedVoice}`;
  const nextLang = language === 'hi' ? 'en' : 'hi';

  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/80 p-3">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onEnded={() => setPlaying(false)}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
      />

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
          <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
          {label || 'Amazon Polly Voice'}
        </span>

        <div className="flex items-center gap-1.5">
          <span className="rounded-md border border-white/10 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
            {langLabel}
          </span>
          {onSwitchLanguage && (
            <button
              type="button"
              disabled={switching}
              onClick={() => onSwitchLanguage(nextLang)}
              title={nextLang === 'hi' ? 'Switch voice to Hinglish' : 'Switch voice to English'}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            >
              {switching ? (
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
              ) : (
                <Globe className="h-2.5 w-2.5" />
              )}
              {nextLang === 'hi' ? 'Hinglish' : 'English'}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Pause voice playback' : 'Play voice playback'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-200 transition hover:bg-emerald-500/25"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
        </button>

        <div
          onClick={handleSeek}
          role="slider"
          aria-label="Audio progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          className="relative h-2 flex-1 cursor-pointer overflow-hidden rounded-full bg-slate-800"
        >
          <div
            className="h-full rounded-full bg-emerald-400/80 transition-[width] duration-100"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
          {formatDuration(currentTime)} / {formatDuration(duration)}
        </span>
      </div>
    </div>
  );
}
