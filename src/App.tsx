import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FilePlus2,
  History,
  Info,
  Loader2,
  LogOut,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ACTAS_COLLECTION,
  auth,
  db,
  handleFirestoreError,
  OperationType,
  PERFILES_COLLECTION,
} from './lib/firebase';
import {
  type ActaDevolucion,
  computeNextRegistroNumber,
  type CostCenterKey,
  createDefaultActa,
  resolveCostCenterKey,
  type UserProfile,
  type UserRole,
} from './types/acta';
import {
  hydrateActaAttachments,
  stripBase64FromMetadata,
} from './lib/attachmentHelpers';
import { AuthScreen } from './components/AuthScreen';
import { ActaDocument } from './components/ActaDocument';
import { HistorialActas } from './components/HistorialActas';
import { PapeleraActas } from './components/PapeleraActas';
import { UsuariosRoles } from './components/UsuariosRoles';
import { LtorresShieldLogo } from './components/CorporateLogos';

type AppTab = 'editor' | 'historial' | 'papelera' | 'usuarios';

interface ToastState {
  type: 'success' | 'error' | 'info';
  message: string;
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white border border-red-200 rounded-lg p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#003366]">
                  Error de conexión o permisos con Firebase
                </h2>
                <p className="text-xs text-slate-600 mt-1 break-words">{this.state.message}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-4 px-4 py-2 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] rounded cursor-pointer"
                >
                  Recargar aplicación
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function hasPersistedFirebaseSession(): boolean {
  try {
    if (auth.currentUser) return true;
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return Object.keys(window.localStorage).some((k) => k.startsWith('firebase:authUser:'));
  } catch {
    return false;
  }
}

function MainApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() => hasPersistedFirebaseSession());
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('editor');
  const [readerOpenedActa, setReaderOpenedActa] = useState(false);

  const [acta, setActa] = useState<ActaDevolucion>(() => createDefaultActa());
  const [cloudActas, setCloudActas] = useState<ActaDevolucion[]>([]);
  const [autoCorrelativeEnabled, setAutoCorrelativeEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const effectiveRole: UserRole = userProfile?.rol || 'lector';
  const isAdmin = effectiveRole === 'admin';
  const isReader = effectiveRole === 'lector';

  const showToast = (type: ToastState['type'], message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const resolveUserProfile = useCallback(async (user: User) => {
    const cleanEmail = (user.email || '').trim().toLowerCase();
    const displayName = user.displayName || cleanEmail.split('@')[0] || 'Usuario';

    try {
      // 1. Buscar perfil por UID
      const userDocRef = doc(db, PERFILES_COLLECTION, user.uid);
      let userSnap;
      try {
        userSnap = await getDoc(userDocRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `${PERFILES_COLLECTION}/${user.uid}`);
      }

      if (userSnap && userSnap.exists()) {
        const profile = { ...(userSnap.data() as UserProfile), id: user.uid };
        setUserProfile(profile);
        setAuthError(null);
        if (profile.rol === 'lector') {
          setActiveTab('historial');
          setReaderOpenedActa(false);
        }
        return;
      }

      // 2. Buscar si fue pre-autorizado por correo electrónico en perfiles_usuarios
      if (cleanEmail) {
        let emailQuerySnap;
        try {
          emailQuerySnap = await getDocs(
            query(
              collection(db, PERFILES_COLLECTION),
              where('email', '==', cleanEmail),
              limit(1)
            )
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, PERFILES_COLLECTION);
        }

        if (emailQuerySnap && !emailQuerySnap.empty) {
          const preDoc = emailQuerySnap.docs[0];
          const preData = preDoc.data() as UserProfile;
          const migratedProfile: UserProfile = {
            id: user.uid,
            nombre: preData.nombre || displayName,
            email: cleanEmail,
            rol: preData.rol,
            created_at: preData.created_at || new Date().toISOString(),
          };
          try {
            await setDoc(userDocRef, migratedProfile);
            if (preDoc.id !== user.uid) {
              await deleteDoc(doc(db, PERFILES_COLLECTION, preDoc.id));
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `${PERFILES_COLLECTION}/${user.uid}`);
          }

          setUserProfile(migratedProfile);
          setAuthError(null);
          if (migratedProfile.rol === 'lector') {
            setActiveTab('historial');
            setReaderOpenedActa(false);
          }
          return;
        }
      }

      // 3. Verificar si ya existe alguna cuenta administradora en Firestore
      let adminSnap;
      try {
        adminSnap = await getDocs(
          query(collection(db, PERFILES_COLLECTION), where('rol', '==', 'admin'), limit(1))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, PERFILES_COLLECTION);
      }

      if (adminSnap && adminSnap.empty) {
        // Primer usuario en iniciar sesión: registrar automáticamente como administrador ('admin')
        const firstAdminProfile: UserProfile = {
          id: user.uid,
          nombre: displayName,
          email: cleanEmail,
          rol: 'admin',
          created_at: new Date().toISOString(),
        };
        try {
          const batch = writeBatch(db);
          batch.set(userDocRef, firstAdminProfile);
          batch.set(doc(db, 'sistema', 'inicializacion'), {
            adminUid: user.uid,
            created_at: firstAdminProfile.created_at,
          });
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `${PERFILES_COLLECTION}/${user.uid}`);
        }
        setUserProfile(firstAdminProfile);
        setAuthError(null);
        return;
      }

      // 4. Ya existe administradora y este usuario no está autorizado
      await signOut(auth);
      setFirebaseUser(null);
      setUserProfile(null);
      setAuthError(
        'Acceso denegado: tu cuenta no está autorizada en el sistema. Solicita tu alta a la administradora.'
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Error al verificar tu perfil de usuario en Cloud Firestore.';
      setAuthError(msg);
      await signOut(auth).catch(() => {});
      setFirebaseUser(null);
      setUserProfile(null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setFirebaseUser(nextUser);
      if (nextUser) {
        setAuthLoading(true);
        await resolveUserProfile(nextUser);
        if (nextUser.email) {
          setActa((prev) =>
            prev.creado_por_email ? prev : { ...prev, creado_por_email: nextUser.email || '' }
          );
        }
        setAuthLoading(false);
      } else {
        setUserProfile(null);
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, [resolveUserProfile]);

  useEffect(() => {
    if (!firebaseUser || !userProfile) {
      setCloudActas([]);
      return;
    }

    const q = query(collection(db, ACTAS_COLLECTION), orderBy('created_at', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: ActaDevolucion[] = snapshot.docs
          .map((d) => ({
            ...(d.data() as ActaDevolucion),
            id: d.id,
          }))
          .filter((item) => item.eliminada !== true);
        setCloudActas(list);
      },
      () => {
        // Los errores detallados se reportan desde HistorialActas o al guardar
      }
    );

    return () => unsubscribe();
  }, [firebaseUser, userProfile]);

  useEffect(() => {
    if (!firebaseUser || !userProfile || acta.created_at || !autoCorrelativeEnabled) return;
    const currentKey = resolveCostCenterKey(acta);
    const nextRegistro = computeNextRegistroNumber(cloudActas, currentKey);
    if (acta.numero_registro !== nextRegistro) {
      setActa((prev) =>
        prev.created_at ? prev : { ...prev, numero_registro: nextRegistro }
      );
    }
  }, [cloudActas, firebaseUser, userProfile, acta, autoCorrelativeEnabled]);

  const getNextRegistroForCostCenter = useCallback(
    (costCenterKey: CostCenterKey) => computeNextRegistroNumber(cloudActas, costCenterKey),
    [cloudActas]
  );

  const handleSaveActa = async () => {
    if (isReader) {
      showToast('error', 'Tu rol es Solo Lectura y no tiene permisos para guardar.');
      return;
    }

    if (!acta.numero_registro.trim()) {
      showToast('error', 'Ingrese el N° de Registro de Devolución antes de guardar.');
      return;
    }

    if (!firebaseUser) {
      showToast('error', 'Debe iniciar sesión para guardar el acta.');
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const actaId = acta.id || crypto.randomUUID();
      const isUpdate = Boolean(acta.created_at);
      const cleanedMedia = stripBase64FromMetadata(acta.fotos, acta.pdfs);

      const payload: ActaDevolucion = stripUndefined({
        ...acta,
        id: actaId,
        fotos: cleanedMedia.fotos,
        pdfs: cleanedMedia.pdfs,
        eliminada: acta.eliminada ?? false,
        creado_por_id: acta.creado_por_id || firebaseUser.uid,
        creado_por_email: acta.creado_por_email || firebaseUser.email || '',
        created_at: acta.created_at || nowIso,
        updated_at: nowIso,
      });

      const hydratedState: ActaDevolucion = {
        ...payload,
        fotos: acta.fotos,
        pdfs: acta.pdfs,
      };

      const docRef = doc(db, ACTAS_COLLECTION, actaId);
      if (isUpdate) {
        try {
          await updateDoc(docRef, payload as unknown as Record<string, unknown>);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `${ACTAS_COLLECTION}/${actaId}`);
        }
        setActa(hydratedState);
        showToast('success', `Acta ${acta.numero_registro} actualizada en Cloud Firestore.`);
      } else {
        try {
          await setDoc(docRef, payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `${ACTAS_COLLECTION}/${actaId}`);
        }
        setActa(hydratedState);
        showToast('success', `Acta ${acta.numero_registro} guardada en Cloud Firestore.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado al guardar en Firestore.';
      showToast('error', `No se pudo guardar el acta: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleNewActa = () => {
    if (isReader) return;
    const defaultKey: CostCenterKey = '4500.04';
    const nextReg = computeNextRegistroNumber(cloudActas, defaultKey);
    setAutoCorrelativeEnabled(true);
    setActa(createDefaultActa(firebaseUser?.email || '', nextReg, defaultKey));
    setActiveTab('editor');
    showToast(
      'info',
      `Formulario listo para una nueva Acta (${nextReg}).`
    );
  };

  const handleOpenActaFromHistory = async (selected: ActaDevolucion) => {
    setAutoCorrelativeEnabled(false);
    setActa(selected);
    if (isReader) {
      setReaderOpenedActa(true);
    }
    setActiveTab('editor');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const hydrated = await hydrateActaAttachments(selected);
      setActa((prev) => (prev.id === hydrated.id ? hydrated : prev));
    } catch {
      // Error ya manejado por handleFirestoreError
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setFirebaseUser(null);
    setUserProfile(null);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#041322] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-sky-200">
          <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
          <span>Verificando credenciales y permisos en Firebase...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !userProfile) {
    return <AuthScreen externalError={authError} />;
  }

  const roleBadgeLabel =
    effectiveRole === 'admin'
      ? 'Admin'
      : effectiveRole === 'editor'
        ? 'Editor'
        : 'Solo Lectura';

  return (
    <div className="min-h-screen bg-[#F4F7FA] flex flex-col">
      {/* Barra superior de navegación (oculta en impresión) */}
      <header className="no-print bg-[#003366] text-white border-b border-[#002244] sticky top-0 z-40">
        <div className="max-w-[1380px] mx-auto px-3 sm:px-6 py-2 lg:py-0 lg:min-h-14 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-2">
          {/* Zona 1: Marca */}
          <div className="order-1 flex items-center gap-2.5 sm:gap-3 shrink-0 min-w-0">
            <LtorresShieldLogo className="h-8 sm:h-9 w-auto shrink-0" />
            <div className="flex flex-col leading-tight min-w-0">
              <span className="text-sm sm:text-base font-extrabold tracking-tight text-white whitespace-nowrap">
                Ltorres App ADB
              </span>
              <span className="hidden sm:inline-block text-[10px] font-medium text-sky-200/85 whitespace-nowrap">
                Actas de Devolución de Materiales
              </span>
            </div>
          </div>

          {/* Zona 3: Usuario / Rol / Sesión (siempre visible arriba a la derecha en móvil y PC) */}
          <div className="order-2 lg:order-3 flex items-center gap-2 sm:gap-3 shrink-0 ml-auto lg:ml-0">
            <div className="hidden md:flex items-center gap-1.5 text-xs text-[#EBF3FA] truncate max-w-[260px]">
              <span className="font-semibold text-white truncate">
                {userProfile.nombre || firebaseUser.email}
              </span>
              <span aria-hidden="true" className="text-sky-300/60">
                ·
              </span>
              <span className="text-sky-200 font-medium">{roleBadgeLabel}</span>
            </div>
            <span className="md:hidden text-[11px] font-medium text-sky-200 truncate max-w-[110px]">
              {roleBadgeLabel}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Salir
            </button>
          </div>

          {/* Zona 2: Pestañas según rol (en móvil se ajusta en 2 líneas limpias; en PC va al centro) */}
          <nav className="order-3 lg:order-2 w-full lg:w-auto flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 bg-[#002244]/60 p-1 rounded-md">
            {!isReader && (
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'editor'
                    ? 'bg-[#0066B3] text-white shadow-xs'
                    : 'text-[#EBF3FA]/80 hover:text-white hover:bg-white/10'
                }`}
              >
                <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Formulario</span>
                <span className="hidden sm:inline">Formulario de Acta</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setActiveTab('historial');
                setReaderOpenedActa(false);
              }}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'historial'
                  ? 'bg-[#0066B3] text-white shadow-xs'
                  : 'text-[#EBF3FA]/80 hover:text-white hover:bg-white/10'
              }`}
            >
              <History className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Historial</span>
              <span className="hidden sm:inline">Historial de Actas</span>
            </button>

            {isReader && readerOpenedActa && (
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'editor'
                    ? 'bg-[#0066B3] text-white shadow-xs'
                    : 'text-[#EBF3FA]/80 hover:text-white hover:bg-white/10'
                }`}
              >
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Acta</span>
                <span className="hidden sm:inline">Vista de Acta</span>
              </button>
            )}

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('papelera')}
                  className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'papelera'
                      ? 'bg-[#0066B3] text-white shadow-xs'
                      : 'text-[#EBF3FA]/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Papelera</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('usuarios')}
                  className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'usuarios'
                      ? 'bg-[#0066B3] text-white shadow-xs'
                      : 'text-[#EBF3FA]/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Usuarios</span>
                  <span className="hidden sm:inline">Usuarios y Roles</span>
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Contenedor principal */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-3 sm:px-6 py-4 flex flex-col gap-4 print:p-0 print:max-w-full">
        {toast && (
          <div
            className={`no-print flex items-center justify-between gap-3 px-4 py-2.5 rounded-md border text-xs font-medium shadow-xs ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-[#EBF3FA] border-[#0066B3]/30 text-[#002244]'
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.type === 'success' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              )}
              {toast.type === 'error' && <XCircle className="w-4 h-4 text-red-700 shrink-0" />}
              {toast.type === 'info' && <Info className="w-4 h-4 text-[#0066B3] shrink-0" />}
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-current opacity-60 hover:opacity-100 cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}

        {activeTab === 'usuarios' && isAdmin ? (
          <UsuariosRoles currentUserId={firebaseUser.uid} onNotify={showToast} />
        ) : activeTab === 'papelera' && isAdmin ? (
          <PapeleraActas onNotify={showToast} />
        ) : activeTab === 'editor' && (!isReader || readerOpenedActa) ? (
          <ActaDocument
            acta={acta}
            onChange={setActa}
            onSave={handleSaveActa}
            onNewActa={handleNewActa}
            getNextRegistro={getNextRegistroForCostCenter}
            onRegistroManualEdit={() => setAutoCorrelativeEnabled(false)}
            onCostCenterAutoNumber={() => setAutoCorrelativeEnabled(true)}
            onBackToHistory={
              isReader
                ? () => {
                    setActiveTab('historial');
                    setReaderOpenedActa(false);
                  }
                : undefined
            }
            readOnly={isReader}
            saving={saving}
            onNotify={showToast}
          />
        ) : (
          <HistorialActas
            onOpenActa={handleOpenActaFromHistory}
            canEdit={!isReader}
            currentUserEmail={firebaseUser.email || ''}
            onNotify={showToast}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
