import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { PressSummary } from '../lib/types';
import { fmt, timeOf } from '../lib/format';
import { ErrorText, Modal } from './ui';

/**
 * Count reset with two confirmations, so a misclick can't remove production:
 *  1. review: what will be removed -> "Continue" (resets nothing)
 *  2. "Are you sure?" pop-up -> "Yes, reset" calls the API; "No, go back", Escape or clicking outside return to 1.
 */
export function ResetDialog({
  press,
  windowMinutes,
  onClose,
  onDone,
}: {
  press: PressSummary | null;
  windowMinutes: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { user } = useAuth();
  const [step, setStep] = useState<'review' | 'confirm'>('review');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStep('review');
    setError(null);
  }, [press?.id]);

  if (!press) return null;
  const r = press.reset;
  const isAdmin = user?.role === 'admin';
  const sinceChangeover = press.run && r.since && new Date(press.run.startedAt).getTime() >= new Date(r.since).getTime();
  const pastWindow = r.supervisorUntil !== null && Date.now() > new Date(r.supervisorUntil).getTime();

  async function confirm() {
    if (!press) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/presses/${press.id}/reset`, { method: 'POST' });
      onDone();
      onClose();
    } catch (e: any) {
      setError(e.message);
      setStep('review'); // show the server's reason (e.g. window just closed) on the review pop-up
    } finally {
      setBusy(false);
    }
  }

  if (step === 'confirm') {
    return (
      <Modal open onClose={() => setStep('review')} title={<span className="flex items-center gap-2"><AlertTriangle size={18} className="text-bad" /> Are you sure?</span>}>
        <p className="text-sm text-ink2">
          This removes <b className="text-ink">{fmt(r.strokes)} strokes ({fmt(r.parts)} parts)</b> from{' '}
          <b className="text-ink">{press.name}</b>'s production for this {sinceChangeover ? 'run' : 'shift'}.
        </p>
        <p className="mt-2 text-sm text-ink2">
          {isAdmin ? 'You can undo it later from the reset log in the press details.' : 'Only an admin can undo it.'}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          {/* Focus starts on "No" so a reflex Enter doesn't reset. */}
          <button className="btn-outline" onClick={() => setStep('review')} autoFocus disabled={busy}>
            No, go back
          </button>
          <button className="btn bg-bad text-white hover:bg-bad/90" onClick={confirm} disabled={busy}>
            <RotateCcw size={15} /> {busy ? 'Resetting…' : 'Yes, reset'}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title={`Reset count · ${press.name}`}>
      <p className="text-sm text-ink2">
        Use this to remove setup and trial strokes. Everything this press counted{' '}
        {r.since ? (
          <>
            since <b className="text-ink">{timeOf(r.since)}</b> ({sinceChangeover ? 'the last changeover' : 'the start of this shift'})
          </>
        ) : (
          'in this shift'
        )}{' '}
        is removed from production. Counting continues from zero.
      </p>

      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-lg bg-ink/[0.04] p-3">
          <dt className="text-xs text-muted">Strokes removed</dt>
          <dd className="text-2xl font-semibold num">{fmt(r.strokes)}</dd>
        </div>
        <div className="rounded-lg bg-ink/[0.04] p-3">
          <dt className="text-xs text-muted">Parts removed</dt>
          <dd className="text-2xl font-semibold num">{fmt(r.parts)}</dd>
        </div>
      </dl>

      {r.firstStrokeAt && (
        <p className="mt-3 text-xs text-muted">
          First stroke at {timeOf(r.firstStrokeAt)}. Supervisors can reset until {r.supervisorUntil ? timeOf(r.supervisorUntil) : '–'} (
          {windowMinutes} min){isAdmin && pastWindow ? '; as admin you can still reset.' : '.'}
        </p>
      )}
      <p className="mt-2 text-xs text-muted">The reset is logged with your name and shows in the press details and the CSV report.</p>

      <ErrorText error={error} />
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn bg-bad text-white hover:bg-bad/90" onClick={() => setStep('confirm')} disabled={r.strokes <= 0}>
          Continue
        </button>
      </div>
    </Modal>
  );
}
