import React, { useState } from 'react';
import {
  browserLocalPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { AlertCircle, ExternalLink, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import {
  auth,
  authPersistenceReady,
  GOOGLE_REDIRECT_PENDING_KEY,
  googleProvider,
} from '../lib/firebase';
import warehouseBackdrop from '../assets/images/warehouse_backdrop_1796268853522.jpg';

interface AuthScreenProps {
  externalError?: string | null;
}

function MetallicShieldLT() {
  return (
    <svg
      viewBox="0 0 80 90"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-12 h-14 shrink-0 drop-shadow-[0_0_12px_rgba(56,189,248,0.45)]"
      aria-label="Escudo LT"
    >
      <defs>
        <linearGradient id="shieldRim" x1="10" y1="4" x2="70" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F1F5F9" />
          <stop offset="35%" stopColor="#38BDF8" />
          <stop offset="70%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#94A3B8" />
        </linearGradient>
        <linearGradient id="shieldCore" x1="40" y1="8" x2="40" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#12355B" />
          <stop offset="55%" stopColor="#071B33" />
          <stop offset="100%" stopColor="#030D1A" />
        </linearGradient>
        <linearGradient id="ltTextGrad" x1="20" y1="28" x2="60" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="50%" stopColor="#BAE6FD" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
      </defs>

      <path
        d="M40 4L73 16.5V43C73 63.2 59.1 79.4 40 86C20.9 79.4 7 63.2 7 43V16.5L40 4Z"
        fill="url(#shieldCore)"
        stroke="url(#shieldRim)"
        strokeWidth="2.6"
      />

      <path
        d="M40 10L67 20.3V43C67 59.8 55.6 73.5 40 79.5C24.4 73.5 13 59.8 13 43V20.3L40 10Z"
        stroke="#38BDF8"
        strokeOpacity="0.4"
        strokeWidth="1"
      />

      <text
        x="40"
        y="53"
        textAnchor="middle"
        fill="url(#ltTextGrad)"
        fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
        fontWeight="800"
        fontSize="26"
        letterSpacing="-1"
      >
        LT
      </text>
    </svg>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.51h6.47c-.28 1.5-1.13 2.77-2.4 3.62v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.11C3.25 21.32 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29c-.24-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.6H1.27C.46 8.21 0 10.05 0 12s.46 3.79 1.27 5.4l4.01-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.68 1.27 6.6l4.01 3.11C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}

function isPopupOrIframeAuthError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code).toLowerCase()
      : '';
  const message = (err instanceof Error ? err.message : String(err)).toLowerCase();

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return false;
  }

  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported'
  ) {
    return true;
  }

  return (
    message.includes('window.open') ||
    message.includes('popup-blocked') ||
    message.includes('popup blocked') ||
    message.includes('unable to open a popup') ||
    message.includes('blocked a frame') ||
    message.includes('iframe') ||
    message.includes('sandbox') ||
    message.includes('cross-origin-opener-policy')
  );
}

function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function openCurrentAppInNewTab(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const link = document.createElement('a');
  link.href = window.location.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  const message = err instanceof Error ? err.message : String(err);

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo electrónico o contraseña incorrectos.';
    case 'auth/invalid-email':
      return 'El formato del correo electrónico no es válido.';
    case 'auth/user-disabled':
      return 'Esta cuenta ha sido deshabilitada.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos fallidos. Intenta nuevamente en unos minutos.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de inicio de sesión con Google antes de completar el acceso.';
    case 'auth/cancelled-popup-request':
      return 'Se canceló la solicitud anterior de inicio de sesión. Toca "Ingresar con Google" una sola vez.';
    case 'auth/popup-blocked':
      return 'Tu navegador bloqueó la ventana emergente de Google. Abre la aplicación en una pestaña nueva o habilita las ventanas emergentes e intenta nuevamente.';
    case 'auth/missing-initial-state':
      return 'El navegador bloqueó el almacenamiento temporal necesario para Google. Abre la app en Chrome o Safari en una pestaña independiente, o ingresa con tu correo electrónico y contraseña.';
    case 'auth/unauthorized-domain':
      return `El dominio actual (${window.location.hostname}) no está autorizado en Firebase Console > Authentication > Settings > Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Este método de acceso no está habilitado en Firebase Console > Authentication > Sign-in method.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'El navegador o marco actual no permite ventanas emergentes de Google. Abre la aplicación en una pestaña nueva para iniciar sesión con Google.';
    default:
      if (message.toLowerCase().includes('missing initial state')) {
        return 'El navegador bloqueó el almacenamiento temporal necesario para Google. Abre la app en Chrome o Safari en una pestaña independiente, o ingresa con tu correo electrónico y contraseña.';
      }
      return message || 'Error al iniciar sesión con Firebase.';
  }
}

export function AuthScreen({ externalError }: AuthScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleStatusLabel, setGoogleStatusLabel] = useState('Conectando con Google...');
  const [showNewTabFallback, setShowNewTabFallback] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const displayError = errorMsg || externalError || null;

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setShowNewTabFallback(false);
    setLoading(true);

    try {
      await authPersistenceReady;
      await setPersistence(auth, browserLocalPersistence);
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const triggerGoogleRedirect = async () => {
    setGoogleStatusLabel('Redirigiendo a Google...');
    try {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
    } catch {
      // Ignorar si sessionStorage está restringido
    }
    await signInWithRedirect(auth, googleProvider);
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setShowNewTabFallback(false);
    setGoogleStatusLabel('Conectando con Google...');
    setGoogleLoading(true);

    try {
      // Llamar signInWithPopup de forma inmediata dentro del clic para conservar
      // el gesto de usuario y evitar que el navegador bloquee la ventana emergente.
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code).toLowerCase()
          : '';
      const inIframe = isRunningInIframe();
      const userCancelled =
        code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';

      if (inIframe && !userCancelled) {
        // Dentro de un iframe (como la vista previa embebida), mostrar siempre la opción
        // de abrir en pestaña nueva (_blank) y el botón directo para signInWithRedirect.
        setShowNewTabFallback(true);
        if (isPopupOrIframeAuthError(err) || code === 'auth/internal-error') {
          openCurrentAppInNewTab();
          setErrorMsg(
            'La vista previa embebida impidió abrir la ventana emergente de Google. Abre la aplicación en una pestaña nueva para iniciar sesión con Google, o prueba la redirección directa.'
          );
        } else {
          setErrorMsg(
            `${mapFirebaseAuthError(err)} También puedes abrir la aplicación en una pestaña nueva para iniciar sesión con Google.`
          );
        }
        setGoogleLoading(false);
        return;
      }

      if (isPopupOrIframeAuthError(err)) {
        // En pestaña independiente: fallback automático a signInWithRedirect
        try {
          await triggerGoogleRedirect();
          return;
        } catch (redirectErr: unknown) {
          try {
            window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
          } catch {
            // Ignorar
          }
          setErrorMsg(mapFirebaseAuthError(redirectErr));
          setGoogleLoading(false);
          return;
        }
      }

      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      // Si se inició redirect exitoso el navegador navegará fuera; si no, restablecer estado
      let redirectPending = false;
      try {
        redirectPending = window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
      } catch {
        redirectPending = false;
      }
      if (!redirectPending) {
        setGoogleLoading(false);
      }
    }
  };

  return (
    <div className="relative min-h-[100dvh] bg-[#041322] text-slate-100 flex items-center justify-center p-3.5 sm:p-4 overflow-hidden">
      {/* Fotografía de almacén industrial desenfocada de fondo */}
      <img
        src={warehouseBackdrop}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-[5px] scale-105 opacity-70"
      />

      {/* Filtro azul petróleo oscuro + luz ambiental sutil */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#04182B]/85 via-[#07243D]/80 to-[#03101E]/90"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 w-[540px] h-[360px] rounded-full bg-sky-500/15 blur-[120px]"
      />

      {/* Tarjeta central translúcida (Glassmorphism) con borde delgado celeste brillante */}
      <div className="relative w-full max-w-[440px] rounded-2xl bg-[#0A1F33]/70 backdrop-blur-xl border border-sky-400/50 shadow-[0_16px_56px_rgba(2,132,199,0.24)] px-5 py-6 sm:px-7 sm:py-8">
        {/* Parte superior izquierda: Escudo metálico/azul LT + texto "Ltorres App ADB" */}
        <div className="flex items-center gap-3.5 mb-5">
          <MetallicShieldLT />
          <div className="flex flex-col leading-tight">
            <span className="text-base font-bold tracking-tight text-white">
              Ltorres App
            </span>
            <span className="text-xs font-semibold tracking-widest uppercase text-sky-300">
              ADB
            </span>
          </div>
        </div>

        {/* Título y subtítulo */}
        <div className="mb-5">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white text-balance">
            Emisión de Actas de Devolución
          </h1>
          <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
            Acceso privado exclusivo para personal autorizado. Ingresa con el correo y contraseña asignados por la administradora.
          </p>
        </div>

        {/* Acceso Principal: Correo electrónico y Contraseña */}
        <form onSubmit={handleEmailSubmit} className="flex flex-col gap-3.5">
          {displayError && (
            <div className="flex flex-col gap-2.5 p-3 rounded-lg bg-red-950/75 border border-red-400/45 text-red-200 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{displayError}</span>
              </div>
              {showNewTabFallback && typeof window !== 'undefined' && (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-[#0066B3] hover:bg-[#0077CC] rounded border border-sky-400/60 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir en pestaña nueva
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleLoading(true);
                      void triggerGoogleRedirect().catch((redirectErr) => {
                        try {
                          window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
                        } catch {
                          // Ignorar
                        }
                        setErrorMsg(mapFirebaseAuthError(redirectErr));
                        setGoogleLoading(false);
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:text-white bg-white/10 hover:bg-white/15 rounded border border-white/20 cursor-pointer"
                  >
                    Probar redirección aquí
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Correo electrónico con borde celeste luminoso */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-email" className="text-xs font-semibold text-slate-200">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-sky-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@empresa.com"
                className="w-full pl-10 pr-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-slate-400 bg-[#061524]/75 border border-sky-400/75 shadow-[0_0_14px_rgba(56,189,248,0.22)] rounded-lg focus:outline-none focus:border-sky-300 focus:ring-2 focus:ring-sky-400/35 transition-all"
              />
            </div>
          </div>

          {/* Contraseña con borde gris sutil */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-password" className="text-xs font-semibold text-slate-200">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-10 py-2.5 text-base sm:text-sm text-white placeholder:text-slate-400 bg-[#061524]/70 border border-slate-400/35 rounded-lg focus:outline-none focus:border-sky-400/75 focus:ring-2 focus:ring-sky-400/20 transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sky-300 p-1 cursor-pointer"
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Botón principal */}
          <button
            type="submit"
            disabled={loading || googleLoading}
            className="mt-1 w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-bold text-white bg-[#005599] hover:bg-[#0066B3] disabled:opacity-60 rounded-lg border border-sky-400/80 shadow-[0_0_22px_rgba(56,189,248,0.3)] transition-all cursor-pointer"
          >
            {loading ? 'Ingresando al sistema...' : 'Ingresar al Sistema'}
          </button>
        </form>

        {/* Opción secundaria: Ingresar con Google */}
        <div className="mt-5 pt-4 border-t border-slate-400/20 flex flex-col gap-2">
          <span className="text-[11px] font-medium text-center text-slate-400">
            Opción alternativa de acceso
          </span>
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading || googleLoading}
            className="w-full inline-flex items-center justify-center gap-2 py-2 px-3.5 text-xs font-semibold text-slate-200 bg-white/10 hover:bg-white/15 disabled:opacity-60 rounded-lg border border-slate-400/30 transition-all cursor-pointer"
          >
            <GoogleLogo />
            {googleLoading ? googleStatusLabel : 'Ingresar con Google'}
          </button>
          <p className="text-[11px] text-center text-sky-200/80">
            Recomendado abrir en Chrome o Safari si usas celular
          </p>
        </div>
      </div>
    </div>
  );
}
