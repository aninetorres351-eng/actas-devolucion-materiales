import React, { useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from 'firebase/auth';
import { AlertCircle, Check, Eye, EyeOff, KeyRound, Loader2, ShieldAlert, X } from 'lucide-react';

interface ChangePasswordModalProps {
  firebaseUser: User;
  userEmail: string;
  userName?: string;
  mandatory: boolean;
  onClose?: () => void;
  onSuccess: () => Promise<void> | void;
}

export function ChangePasswordModal({
  firebaseUser,
  userEmail,
  userName,
  mandatory,
  onClose,
  onSuccess,
}: ChangePasswordModalProps) {
  const hasPasswordProvider = firebaseUser.providerData.some(
    (p) => p.providerId === 'password'
  );

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [needsRecentLogin, setNeedsRecentLogin] = useState(!mandatory);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('La nueva contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Las nuevas contraseñas no coinciden. Verifícalas e intenta de nuevo.');
      return;
    }
    if (needsRecentLogin && !currentPassword) {
      setErrorMsg('Ingresa tu contraseña actual para confirmar tu identidad.');
      return;
    }
    if (currentPassword && newPassword === currentPassword) {
      setErrorMsg('La nueva contraseña personal debe ser diferente a tu contraseña temporal o actual.');
      return;
    }

    setSubmitting(true);
    try {
      if (needsRecentLogin && currentPassword && userEmail) {
        const credential = EmailAuthProvider.credential(userEmail, currentPassword);
        await reauthenticateWithCredential(firebaseUser, credential);
      }

      await updatePassword(firebaseUser, newPassword);
      await onSuccess();
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/requires-recent-login') {
        setNeedsRecentLogin(true);
        setErrorMsg(
          'Por seguridad, ingresa tu contraseña temporal o actual para confirmar el cambio.'
        );
      } else if (
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials'
      ) {
        setErrorMsg('La contraseña actual ingresada es incorrecta.');
      } else if (code === 'auth/weak-password') {
        setErrorMsg('La contraseña es muy débil. Usa al menos 6 caracteres.');
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar la contraseña en Firebase Authentication.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => {
        if (!mandatory && !submitting && onClose) {
          onClose();
        }
      }}
    >
      <div
        className="bg-white rounded-lg shadow-2xl border border-[#003366]/25 w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
      >
        <div className="bg-[#003366] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <KeyRound className="w-4 h-4 text-[#EBF3FA] shrink-0" />
            <div className="min-w-0">
              <h2
                id="change-password-title"
                className="text-sm font-bold uppercase tracking-wide truncate"
              >
                {mandatory ? 'Cambio Obligatorio de Contraseña' : 'Cambiar Contraseña'}
              </h2>
              <p className="text-[11px] text-[#EBF3FA]/80 truncate">
                {userName ? `${userName} (${userEmail})` : userEmail}
              </p>
            </div>
          </div>

          {!mandatory && onClose && (
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="text-white/80 hover:text-white p-1 rounded transition-colors cursor-pointer shrink-0"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 flex flex-col gap-4">
          {mandatory ? (
            <div className="flex items-start gap-2.5 p-3 rounded-md bg-amber-50 border border-amber-300 text-xs text-amber-900">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Has iniciado sesión con una <strong>contraseña temporal</strong>. Crea y confirma tu nueva contraseña personal para habilitar tu acceso completo al sistema.
              </span>
            </div>
          ) : !hasPasswordProvider ? (
            <div className="flex items-start gap-2.5 p-3 rounded-md bg-[#EBF3FA] border border-[#0066B3]/30 text-xs text-[#002244]">
              <AlertCircle className="w-4 h-4 text-[#0066B3] shrink-0 mt-0.5" />
              <span>
                Tu cuenta inició sesión con Google. Si deseas también definir una contraseña para acceso directo con correo, complétala abajo.
              </span>
            </div>
          ) : null}

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {needsRecentLogin && hasPasswordProvider && (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="modal-current-password"
                  className="text-xs font-bold text-[#003366]"
                >
                  {mandatory ? 'Contraseña Temporal Actual' : 'Contraseña Actual'}
                </label>
                <div className="relative">
                  <input
                    id="modal-current-password"
                    type={showCurrent ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Ingresa tu contraseña actual"
                    className="w-full pl-3 pr-9 py-2 text-xs border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#003366] cursor-pointer"
                    aria-label="Mostrar u ocultar contraseña actual"
                  >
                    {showCurrent ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="modal-new-password" className="text-xs font-bold text-[#003366]">
                Nueva Contraseña Personal (mín. 6 caracteres)
              </label>
              <div className="relative">
                <input
                  id="modal-new-password"
                  type={showNew ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoFocus
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full pl-3 pr-9 py-2 text-xs border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#003366] cursor-pointer"
                  aria-label="Mostrar u ocultar nueva contraseña"
                >
                  {showNew ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="modal-confirm-password" className="text-xs font-bold text-[#003366]">
                Confirmar Nueva Contraseña
              </label>
              <div className="relative">
                <input
                  id="modal-confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repite tu nueva contraseña"
                  className="w-full pl-3 pr-9 py-2 text-xs border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#003366] cursor-pointer"
                  aria-label="Mostrar u ocultar confirmación"
                >
                  {showConfirm ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              {!mandatory && onClose && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {submitting ? 'Actualizando...' : 'Guardar Nueva Contraseña'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
