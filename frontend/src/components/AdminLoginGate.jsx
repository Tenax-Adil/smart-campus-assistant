import { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, Loader2, ShieldAlert } from 'lucide-react';
import { adminLogin } from '../api';

export default function AdminLoginGate({ onAuthenticated, onBackToStudent }) {
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!passcode.trim()) {
      setError('Enter the maintenance staff passcode.');
      return;
    }

    setLoading(true);
    try {
      await adminLogin(passcode.trim());
      setPasscode('');
      onAuthenticated?.();
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-8">
      <div className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-200">
            <KeyRound className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-white">
            Maintenance Staff Authentication
          </h2>
          <p className="text-xs leading-relaxed text-slate-400">
            This operations console is restricted to authorized campus facility staff for ticket dispatch, status updates, and resolution proof uploads.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-passcode"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Staff Passcode
            </label>
            <div className="relative">
              <input
                id="admin-passcode"
                type={showPasscode ? 'text' : 'password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                autoComplete="current-password"
                placeholder="Enter staff admin passcode"
                className="w-full rounded-xl border border-white/15 bg-slate-950/80 py-2.5 pl-3.5 pr-10 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-slate-400"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((prev) => !prev)}
                aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                className="absolute right-2.5 top-2.5 rounded-lg p-1 text-slate-400 hover:text-slate-200"
              >
                {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-600/85 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-600 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying Credentials...
              </>
            ) : (
              'Sign In to Maintenance Console'
            )}
          </button>
        </form>

        <div className="border-t border-white/10 pt-4 text-center">
          <button
            type="button"
            onClick={onBackToStudent}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Student Issue Portal
          </button>
        </div>
      </div>
    </div>
  );
}
