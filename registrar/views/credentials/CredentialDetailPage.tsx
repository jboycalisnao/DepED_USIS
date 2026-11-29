import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import TopCenterAlert from '../../components/TopCenterAlert';
import { useStore } from '../../store';
import { createResetVariantPassword } from './credentialsHelpers';
import { UsisAlertModal } from '../../../common/components/UsisAlertModal';

type CopyTargetKey = 'lrn' | 'username' | 'password' | 'microsoft' | 'notice';

const getPasswordChangedStorageKey = (learnerId: string) =>
  `usis_learner_password_changed_at_${learnerId}`;

const formatPasswordChangedAt = (iso?: string) => {
  if (!iso) return 'Not recorded';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
};

export default function CredentialDetailPage() {
  const { learnerId } = useParams();
  const navigate = useNavigate();
  const { learners, updateLearner } = useStore();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<CopyTargetKey | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    action: null | 'reset' | 'delete' | 'toggle-login';
    message: string;
    title: string;
  }>({ action: null, message: '', title: '' });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const markCopied = (key: CopyTargetKey) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
      copyTimerRef.current = null;
    }, 2000);
  };

  const learner = useMemo(() => learners.find((row) => row.id === learnerId), [learners, learnerId]);
  const [savedPasswordChangedAt, setSavedPasswordChangedAt] = useState<string>(() => {
    if (!learnerId) return '';
    try {
      return localStorage.getItem(getPasswordChangedStorageKey(learnerId)) || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (!learnerId) {
      setSavedPasswordChangedAt('');
      return;
    }
    try {
      setSavedPasswordChangedAt(localStorage.getItem(getPasswordChangedStorageKey(learnerId)) || '');
    } catch {
      setSavedPasswordChangedAt('');
    }
  }, [learnerId]);

  const passwordLastChangedAt =
    savedPasswordChangedAt ||
    learner?.microsoftLastSyncedAt ||
    learner?.microsoftCreatedAt ||
    learner?.createdAt ||
    '';

  const copyValue = async (key: CopyTargetKey, value: string, label: string) => {
    const next = String(value || '').trim();
    if (!next) return setFeedback(`No ${label} available to copy.`);
    try {
      await navigator.clipboard.writeText(next);
      markCopied(key);
    } catch {
      setFeedback(`Unable to copy ${label}.`);
    }
  };

  const copyCredentialNotice = async () => {
    if (!learner) return;
    const firstName = String(learner.firstName || '').trim() || 'Learner';
    const lrn = String(learner.lrn || '').trim() || '-';
    const password = String(learner.loginPassword || '').trim() || '-';
    const email = String(learner.microsoftUpn || '').trim() || 'Not Linked';

    const notice = `Leon NHS - MIS (Credentials Notice)

Hi, ${firstName}. This is to inform you that you can now access the Leon NHS – USIS portal with following credentials:

Username  (LRN): ${lrn}
Password: ${password}

And you can also access your Microsoft for Education Account with the following credentials:

Microsoft Email: ${email}
Password: ${password}

If you been having trouble in accessing your account, you can go to help.leonnhs.edu.ph/recover to self-reset your password, or to create a help ticket to assist you.

#onlythebestforleonnhs`;

    try {
      await navigator.clipboard.writeText(notice);
      markCopied('notice');
    } catch {
      setFeedback('Unable to copy credentials notice text.');
    }
  };

  const performResetPortalAndMicrosoft = async () => {
    if (!learner) return;
    const nextPassword = createResetVariantPassword(learner);
    const hasLinkedMicrosoft = Boolean(
      String(learner.microsoftUserId || '').trim() || String(learner.microsoftUpn || '').trim(),
    );
    setIsBusy(true);
    try {
      let syncedAt = learner.microsoftLastSyncedAt || '';
      let syncedStatus = learner.microsoftAccountStatus || 'Not Linked';

      if (hasLinkedMicrosoft) {
        const msResponse = await fetch('/api/microsoft-users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'reset-password',
            learnerId: learner.id,
            newPassword: nextPassword,
          }),
        });

        const msJson = await msResponse.json().catch(() => ({}));
        if (!msResponse.ok) {
          const detailText = msJson?.details ? ` (${String(msJson.details)})` : '';
          setFeedback(
            `Microsoft password reset failed: ${String(msJson?.error || 'Unknown error')}${detailText}. Learner USIS password was kept unchanged.`,
          );
          return;
        }

        syncedAt = String(msJson?.microsoftLastSyncedAt || new Date().toISOString());
        syncedStatus = String(msJson?.microsoftAccountStatus || learner.microsoftAccountStatus || 'Active');
      }

      const localResult = await updateLearner(learner.id, {
        loginPassword: nextPassword,
        loginStatus: 'Active',
        ...(hasLinkedMicrosoft
          ? {
              microsoftLastSyncedAt: syncedAt,
              microsoftAccountStatus: syncedStatus,
            }
          : {}),
      });
      if (localResult?.error) {
        setFeedback(`Failed to save reset password: ${localResult.error}`);
        return;
      }

      const changedAtIso = syncedAt || new Date().toISOString();
      try {
        localStorage.setItem(getPasswordChangedStorageKey(learner.id), changedAtIso);
      } catch {
        // ignore storage errors
      }
      setSavedPasswordChangedAt(changedAtIso);

      setFeedback(
        hasLinkedMicrosoft
          ? 'Learner portal password and Microsoft password reset successfully.'
          : 'Learner portal password reset successfully.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const performDeleteMicrosoft = async () => {
    if (!learner) return;
    setIsBusy(true);
    try {
      const response = await fetch('/api/microsoft-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete-account',
          learnerId: learner.id,
        }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFeedback(`Delete failed: ${String(json?.error || 'Unknown error')}`);
        return;
      }

      await updateLearner(learner.id, {
        microsoftUserId: '',
        microsoftUpn: '',
        microsoftAccountStatus: 'Deleted',
        microsoftLastSyncedAt: String(json?.microsoftLastSyncedAt || new Date().toISOString()),
      });
      setFeedback('Microsoft account deleted and learner record synced.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleResetPortalAndMicrosoft = () => {
    if (!learner) return;
    setConfirmModal({
      action: 'reset',
      title: 'Confirm Password Reset',
      message: `Reset learner and Microsoft password for ${learner.lastName}, ${learner.firstName}?`,
    });
  };

  const handleDeleteMicrosoft = () => {
    if (!learner) return;
    setConfirmModal({
      action: 'delete',
      title: 'Confirm Microsoft Delete',
      message: `Delete Microsoft account for ${learner.lastName}, ${learner.firstName}?`,
    });
  };

  const isLoginDisabled =
    (learner?.loginStatus || '').trim().toLowerCase() === 'inactive' ||
    (learner?.loginStatus || '').trim().toLowerCase() === 'disabled';
  const isLoginActive = !isLoginDisabled;

  const promptToggleLoginStatus = () => {
    if (!learner) return;
    setConfirmModal({
      action: 'toggle-login',
      title: isLoginActive ? 'Disable USIS Login Credentials' : 'Enable USIS Login Credentials',
      message: isLoginActive
        ? `Disable USIS login credentials for ${learner.lastName}, ${learner.firstName}? The learner will be prevented from signing into the portal.`
        : `Enable USIS login credentials for ${learner.lastName}, ${learner.firstName}? The learner will be permitted to access portal services.`,
    });
  };

  const performToggleLoginStatus = async () => {
    if (!learner) return;
    const targetStatus = isLoginActive ? 'Inactive' : 'Active';
    setIsBusy(true);
    try {
      const localResult = await updateLearner(learner.id, { loginStatus: targetStatus });
      if (localResult?.error) {
        setFeedback(`Failed to update login status: ${localResult.error}`);
        return;
      }
      setFeedback(
        targetStatus === 'Inactive'
          ? 'USIS login credentials have been disabled.'
          : 'USIS login credentials have been enabled.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  if (!learner) {
    return (
      <section className="registrar-credential-detail">
        <div className="registrar-credential-detail__panel">
          <h3>Learner Not Found</h3>
          <button type="button" className="secondary-button" onClick={() => navigate('/credentials')}>Back to Credentials</button>
        </div>
      </section>
    );
  }

  return (
    <section className="registrar-credential-detail">
      <div className="registrar-credential-detail__panel">
        <div className="registrar-credential-detail__head">
          <h3>{learner.lastName}, {learner.firstName}</h3>
          <button type="button" className="secondary-button" onClick={() => navigate('/credentials')}>Back to Credentials</button>
        </div>

        <div className="registrar-credential-detail__grid">
          <button type="button" className="registrar-credentials-page__copy-cell" onClick={() => copyValue('lrn', learner.lrn || '', 'LRN')}>
            <span>LRN: {learner.lrn}</span>
            <span className={`registrar-credentials-page__copy-indicator ${copiedKey === 'lrn' ? 'is-copied' : ''}`}>
              {copiedKey === 'lrn' ? <span className="registrar-credentials-page__copied-label">Copied</span> : null}
              <span className="material-symbols-outlined">{copiedKey === 'lrn' ? 'check' : 'content_copy'}</span>
            </span>
          </button>
          <button type="button" className="registrar-credentials-page__copy-cell" onClick={() => copyValue('username', learner.loginUsername || learner.lrn, 'Username')}>
            <span>Username: {learner.loginUsername || learner.lrn}</span>
            <span className={`registrar-credentials-page__copy-indicator ${copiedKey === 'username' ? 'is-copied' : ''}`}>
              {copiedKey === 'username' ? <span className="registrar-credentials-page__copied-label">Copied</span> : null}
              <span className="material-symbols-outlined">{copiedKey === 'username' ? 'check' : 'content_copy'}</span>
            </span>
          </button>
          <button type="button" className="registrar-credentials-page__copy-cell" onClick={() => copyValue('password', learner.loginPassword || '', 'Password')}>
            <span className="registrar-credential-detail__cell-stack">
              <span>Password: {learner.loginPassword || '-'}</span>
              <span className="registrar-credential-detail__subtext">
                Last changed: {formatPasswordChangedAt(passwordLastChangedAt)}
              </span>
            </span>
            <span className={`registrar-credentials-page__copy-indicator ${copiedKey === 'password' ? 'is-copied' : ''}`}>
              {copiedKey === 'password' ? <span className="registrar-credentials-page__copied-label">Copied</span> : null}
              <span className="material-symbols-outlined">{copiedKey === 'password' ? 'check' : 'content_copy'}</span>
            </span>
          </button>
          <button type="button" className="registrar-credentials-page__copy-cell" onClick={() => copyValue('microsoft', learner.microsoftUpn || '', 'Microsoft Email')}>
            <span>Microsoft Email: {learner.microsoftUpn || 'Not Linked'}</span>
            <span className={`registrar-credentials-page__copy-indicator ${copiedKey === 'microsoft' ? 'is-copied' : ''}`}>
              {copiedKey === 'microsoft' ? <span className="registrar-credentials-page__copied-label">Copied</span> : null}
              <span className="material-symbols-outlined">{copiedKey === 'microsoft' ? 'check' : 'content_copy'}</span>
            </span>
          </button>
          <button
            type="button"
            className={`registrar-credentials-page__copy-cell ${!isLoginActive ? 'is-inactive' : ''}`}
            onClick={promptToggleLoginStatus}
            title={isLoginActive ? 'Click to disable USIS login credentials' : 'Click to enable USIS login credentials'}
          >
            <span>USIS Login: {isLoginActive ? 'Active' : 'Disabled'}</span>
            <span className="material-symbols-outlined">{isLoginActive ? 'check_circle' : 'block'}</span>
          </button>
        </div>

        <div className="registrar-credential-detail__actions">
          <button type="button" className="secondary-button" onClick={copyCredentialNotice} disabled={isBusy}>
            {copiedKey === 'notice' ? 'Copied Notice Text' : 'Copy Notice Text'}
          </button>
          <button type="button" className="primary-button" onClick={handleResetPortalAndMicrosoft} disabled={isBusy}>
            Reset Learner + Microsoft Password
          </button>
          <button
            type="button"
            className={isLoginActive ? 'secondary-button secondary-button--danger' : 'secondary-button'}
            onClick={promptToggleLoginStatus}
            disabled={isBusy}
          >
            {isLoginActive ? 'Disable USIS Login' : 'Enable USIS Login'}
          </button>
          <button type="button" className="secondary-button" onClick={handleDeleteMicrosoft} disabled={isBusy}>
            Delete Microsoft Account
          </button>
        </div>
      </div>

      <TopCenterAlert open={!!feedback} title="Credential Detail Notice" message={feedback || ''} type="accent" onClose={() => setFeedback(null)} />
      <UsisAlertModal
        open={confirmModal.action !== null}
        title={confirmModal.title}
        message={confirmModal.message}
        tone={confirmModal.action === 'delete' || (confirmModal.action === 'toggle-login' && isLoginActive) ? 'danger' : 'warning'}
        confirmLabel={
          confirmModal.action === 'delete'
            ? 'Delete Account'
            : confirmModal.action === 'toggle-login'
            ? (isLoginActive ? 'Disable Credentials' : 'Enable Credentials')
            : 'Reset Password'
        }
        cancelLabel="Cancel"
        onClose={() => setConfirmModal({ action: null, message: '', title: '' })}
        onConfirm={() => {
          if (confirmModal.action === 'delete') {
            void performDeleteMicrosoft();
          } else if (confirmModal.action === 'reset') {
            void performResetPortalAndMicrosoft();
          } else if (confirmModal.action === 'toggle-login') {
            void performToggleLoginStatus();
          }
        }}
      />
    </section>
  );
}
