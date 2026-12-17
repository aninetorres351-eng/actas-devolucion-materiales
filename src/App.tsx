import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, signOut, type User } from 'firebase/auth';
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
  KeyRound,
  Loader2,
  LogOut,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ACTAS_COLLECTION,
  auth,
  CONFIG_DOC_ID,
  db,
  GOOGLE_REDIRECT_PENDING_KEY,
  handleFirestoreError,
  OperationType,
  PERFILES_COLLECTION,
  SISTEMA_COLLECTION,
} from './lib/firebase';
import {
  type ActaDevolucion,
  ADMIN_DEFAULT_CARGO,
  ADMIN_DEFAULT_NAME,
  computeNextRegistroNumber,
  type CostCenterKey,
  createDefaultActa,
  type DefaultSignature,
  type FirmanteRecord,
  formatDateTimeAmPm,
  hasSignatureData,
  normalizeSignerNameKey,
  resolveCostCenterKey,
  type SignerArea,
  type UserProfile,
  type UserRole,
} from './types/acta';
import {
  compressLogoToDataUrl,
  hydrateActaAttachments,
  stripBase64FromMetadata,
  uploadLogoDataUrlIfConfigured,
  uploadSignatureDataUrlIfConfigured,
} from './lib/attachmentHelpers';
import {
  type CloudinaryConfig,
  getActiveCloudinaryConfig,
  isCloudinaryConfigured,
  setActiveCloudinaryConfig,
} from './lib/cloudinary';
import {
  fetchAllFirmantesFromDb,
  lookupFirmanteInDb,
  mergeFirmanteInList,
  saveFirmanteInDb,
} from './lib/firmantesApi';
import { AuthScreen, mapFirebaseAuthError } from './components/AuthScreen';
import { ActaDocument } from './components/ActaDocument';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { HistorialActas } from './components/HistorialActas';
import { PapeleraActas } from './components/PapeleraActas';
import { UsuariosRoles } from './components/UsuariosRoles';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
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
    if (typeof window === 'undefined') return false;
    if (window.sessionStorage?.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1') {
      return true;
    }
    if (!window.localStorage) return false;
    return Object.keys(window.localStorage).some((k) => k.startsWith('firebase:authUser:'));
  } catch {
    return false;
  }
}

const LOCAL_LOGO_KEY = 'ltorres_custom_logo_v1';
const LOCAL_PLUSPETROL_LOGO_KEY = 'ltorres_pluspetrol_logo_v1';
const getLocalDefaultSigKey = (uid: string) => `ltorres_default_sig_${uid}`;
const getLocalPasswordChangedKey = (uid: string) => `ltorres_pw_changed_${uid}`;

function hasLocalPasswordChanged(uid: string): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(getLocalPasswordChangedKey(uid)) === '1';
  } catch {
    return false;
  }
}

function setLocalPasswordChanged(uid: string, cleared: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (cleared) {
      window.localStorage.setItem(getLocalPasswordChangedKey(uid), '1');
    } else {
      window.localStorage.removeItem(getLocalPasswordChangedKey(uid));
    }
  } catch {
    // Ignorar error de localStorage
  }
}

function readLocalLogo(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(LOCAL_LOGO_KEY) : null;
  } catch {
    return null;
  }
}

function readLocalPluspetrolLogo(): string | null {
  try {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(LOCAL_PLUSPETROL_LOGO_KEY)
      : null;
  } catch {
    return null;
  }
}

function readLocalDefaultSignature(uid: string): DefaultSignature | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(getLocalDefaultSigKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DefaultSignature;
    return hasSignatureData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalDefaultSignature(uid: string, sig: DefaultSignature | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (sig && hasSignatureData(sig)) {
      window.localStorage.setItem(getLocalDefaultSigKey(uid), JSON.stringify(sig));
    } else {
      window.localStorage.removeItem(getLocalDefaultSigKey(uid));
    }
  } catch {
    // Ignorar errores de cuota de almacenamiento local
  }
}

function isPermissionDeniedError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code.includes('permission-denied') ||
    msg.includes('permission') ||
    msg.includes('insufficient')
  );
}

function normalizeUserProfile(raw: UserProfile, allowLocalFallback = true): UserProfile {
  const requiresPwChange =
    raw.requiereCambioClave === true && !(allowLocalFallback && hasLocalPasswordChanged(raw.id));
  if (raw.requiereCambioClave === false && allowLocalFallback) {
    setLocalPasswordChanged(raw.id, false);
  }

  if (raw.rol === 'admin') {
    const localSig =
      allowLocalFallback && !hasSignatureData(raw.firma_predeterminada)
        ? readLocalDefaultSignature(raw.id)
        : null;
    return {
      ...raw,
      nombre: ADMIN_DEFAULT_NAME,
      cargo: raw.cargo?.trim() || ADMIN_DEFAULT_CARGO,
      requiereCambioClave: requiresPwChange,
      firma_predeterminada: hasSignatureData(raw.firma_predeterminada)
        ? raw.firma_predeterminada
        : localSig || null,
    };
  }
  return {
    ...raw,
    requiereCambioClave: requiresPwChange,
  };
}

function MainApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() => hasPersistedFirebaseSession());
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('editor');
  const [readerOpenedActa, setReaderOpenedActa] = useState(false);
  const [editingActaId, setEditingActaId] = useState<string | null>(null);
  const [editingOriginalRegistro, setEditingOriginalRegistro] = useState<string | null>(null);
  const [openedReadOnly, setOpenedReadOnly] = useState(false);

  const [acta, setActa] = useState<ActaDevolucion>(() => createDefaultActa());
  const [cloudActas, setCloudActas] = useState<ActaDevolucion[]>([]);
  const [allProfiles, setAllProfiles] = useState<UserProfile[]>([]);
  const [autoCorrelativeEnabled, setAutoCorrelativeEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(() => readLocalLogo());
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [customPluspetrolLogoUrl, setCustomPluspetrolLogoUrl] = useState<string | null>(() =>
    readLocalPluspetrolLogo()
  );
  const [uploadingPluspetrolLogo, setUploadingPluspetrolLogo] = useState(false);
  const [cloudinaryConfig, setCloudinaryConfig] = useState<CloudinaryConfig>(() =>
    getActiveCloudinaryConfig()
  );
  const [savingCloudinaryConfig, setSavingCloudinaryConfig] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [savingDefaultSignature, setSavingDefaultSignature] = useState(false);
  const [sqlFirmantesDirectory, setSqlFirmantesDirectory] = useState<FirmanteRecord[]>([]);
  const [savingSignerArea, setSavingSignerArea] = useState<SignerArea | null>(null);

  // Evita volver a autocompletar si el admin limpió o cambió manualmente el firmante en el borrador actual
  const adminDraftSignerInitRef = useRef(false);
  const adminClearedSigRef = useRef(false);
  const adminSyncedToSqlRef = useRef(false);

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
        const rawProfile = { ...(userSnap.data() as UserProfile), id: user.uid };
        const profile = normalizeUserProfile(rawProfile);
        setUserProfile(profile);
        setAuthError(null);
        // Sincronizar suavemente nombre y cargo del administrador en Firestore si faltan
        if (
          rawProfile.rol === 'admin' &&
          (rawProfile.nombre !== ADMIN_DEFAULT_NAME || !rawProfile.cargo)
        ) {
          void updateDoc(userDocRef, {
            nombre: ADMIN_DEFAULT_NAME,
            cargo: profile.cargo || ADMIN_DEFAULT_CARGO,
          }).catch(() => {
            // Intentar actualizar al menos el nombre si las reglas aún no incluyen 'cargo'
            if (rawProfile.nombre !== ADMIN_DEFAULT_NAME) {
              void updateDoc(userDocRef, { nombre: ADMIN_DEFAULT_NAME }).catch(() => {});
            }
          });
        }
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
            ...(preData.cargo ? { cargo: preData.cargo } : {}),
            rol: preData.rol,
            ...(preData.requiereCambioClave === true ? { requiereCambioClave: true } : {}),
            ...(preData.firma_predeterminada ? { firma_predeterminada: preData.firma_predeterminada } : {}),
            created_at: preData.created_at || new Date().toISOString(),
          };
          try {
            await setDoc(userDocRef, migratedProfile);
            if (preDoc.id !== user.uid) {
              await deleteDoc(doc(db, PERFILES_COLLECTION, preDoc.id));
            }
          } catch (err) {
            if (isPermissionDeniedError(err)) {
              const legacyProfile: UserProfile = {
                id: user.uid,
                nombre: preData.nombre || displayName,
                email: cleanEmail,
                rol: preData.rol,
                created_at: migratedProfile.created_at,
              };
              try {
                await setDoc(userDocRef, legacyProfile);
                if (preDoc.id !== user.uid) {
                  await deleteDoc(doc(db, PERFILES_COLLECTION, preDoc.id));
                }
              } catch (retryErr) {
                handleFirestoreError(retryErr, OperationType.WRITE, `${PERFILES_COLLECTION}/${user.uid}`);
              }
            } else {
              handleFirestoreError(err, OperationType.WRITE, `${PERFILES_COLLECTION}/${user.uid}`);
            }
          }

          setUserProfile(normalizeUserProfile(migratedProfile));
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
        const createdAt = new Date().toISOString();
        const firstAdminProfile: UserProfile = {
          id: user.uid,
          nombre: ADMIN_DEFAULT_NAME,
          cargo: ADMIN_DEFAULT_CARGO,
          email: cleanEmail,
          rol: 'admin',
          created_at: createdAt,
        };
        try {
          const batch = writeBatch(db);
          batch.set(userDocRef, firstAdminProfile);
          batch.set(doc(db, SISTEMA_COLLECTION, 'inicializacion'), {
            adminUid: user.uid,
            created_at: createdAt,
          });
          await batch.commit();
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            const legacyAdmin: UserProfile = {
              id: user.uid,
              nombre: ADMIN_DEFAULT_NAME,
              email: cleanEmail,
              rol: 'admin',
              created_at: createdAt,
            };
            try {
              const batch = writeBatch(db);
              batch.set(userDocRef, legacyAdmin);
              batch.set(doc(db, SISTEMA_COLLECTION, 'inicializacion'), {
                adminUid: user.uid,
                created_at: createdAt,
              });
              await batch.commit();
            } catch (retryErr) {
              handleFirestoreError(retryErr, OperationType.CREATE, `${PERFILES_COLLECTION}/${user.uid}`);
            }
          } else {
            handleFirestoreError(err, OperationType.CREATE, `${PERFILES_COLLECTION}/${user.uid}`);
          }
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
    let active = true;

    getRedirectResult(auth)
      .catch((err: unknown) => {
        if (!active) return;
        setAuthError(mapFirebaseAuthError(err));
      })
      .finally(() => {
        try {
          window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
        } catch {
          // Ignorar
        }
      });

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setFirebaseUser(nextUser);
      if (nextUser) {
        setAuthLoading(true);
        await resolveUserProfile(nextUser);
        if (nextUser.email) {
          setActa((prev) =>
            prev.creado_por_email ? prev : { ...prev, creado_por_email: nextUser.email || '' }
          );
        }
        if (active) setAuthLoading(false);
      } else {
        setUserProfile(null);
        setAuthLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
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

  // Cargar logo dinámico y credenciales Cloudinary en tiempo real desde Firestore (sistema/configuracion)
  useEffect(() => {
    if (!firebaseUser || !userProfile) return;

    const configRef = doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID);
    const unsubscribe = onSnapshot(
      configRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as {
            logoDataUrl?: string;
            pluspetrolLogoDataUrl?: string;
            cloudinaryCloudName?: string;
            cloudinaryUploadPreset?: string;
          };
          const remoteLogo =
            typeof data.logoDataUrl === 'string' && data.logoDataUrl.trim()
              ? data.logoDataUrl.trim()
              : null;
          setCustomLogoUrl(remoteLogo);
          const remotePluspetrolLogo =
            typeof data.pluspetrolLogoDataUrl === 'string' && data.pluspetrolLogoDataUrl.trim()
              ? data.pluspetrolLogoDataUrl.trim()
              : null;
          setCustomPluspetrolLogoUrl(remotePluspetrolLogo);

          if (
            typeof data.cloudinaryCloudName === 'string' ||
            typeof data.cloudinaryUploadPreset === 'string'
          ) {
            const syncedCloud = setActiveCloudinaryConfig({
              cloudName: data.cloudinaryCloudName || '',
              uploadPreset: data.cloudinaryUploadPreset || '',
            });
            setCloudinaryConfig(syncedCloud);
          }

          try {
            if (remoteLogo) {
              window.localStorage.setItem(LOCAL_LOGO_KEY, remoteLogo);
            } else {
              window.localStorage.removeItem(LOCAL_LOGO_KEY);
            }
            if (remotePluspetrolLogo) {
              window.localStorage.setItem(LOCAL_PLUSPETROL_LOGO_KEY, remotePluspetrolLogo);
            } else {
              window.localStorage.removeItem(LOCAL_PLUSPETROL_LOGO_KEY);
            }
          } catch {
            // Ignorar error de localStorage
          }
        }
      },
      () => {
        // Si las reglas remotas aún no incluyen sistema/configuracion, mantener el respaldo local sin fallar
      }
    );

    return () => unsubscribe();
  }, [firebaseUser, userProfile]);

  // Cargar perfiles en tiempo real desde Firestore:
  // - Admin: todos los perfiles (Historial + Usuarios y Roles)
  // - Otros usuarios (editor/lector): perfiles con rol 'admin' para leer la firma predeterminada guardada en el perfil del administrador
  useEffect(() => {
    if (!firebaseUser || !userProfile) {
      setAllProfiles([]);
      return;
    }

    const q =
      userProfile.rol === 'admin'
        ? query(collection(db, PERFILES_COLLECTION))
        : query(
            collection(db, PERFILES_COLLECTION),
            where('rol', '==', 'admin'),
            limit(10)
          );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = { ...(d.data() as UserProfile), id: d.id };
          return normalizeUserProfile(data, d.id === firebaseUser.uid);
        });
        if (userProfile.rol !== 'admin' && !list.some((p) => p.id === userProfile.id)) {
          list.push(userProfile);
        }
        setAllProfiles(list);
      },
      () => {
        setAllProfiles([userProfile]);
      }
    );
    return () => unsubscribe();
  }, [firebaseUser, userProfile]);

  const profilesByEmail = useMemo(() => {
    const map: Record<string, { nombre?: string; cargo?: string }> = {};
    for (const p of allProfiles) {
      const key = (p.email || '').trim().toLowerCase();
      if (key) {
        map[key] = { nombre: p.nombre, cargo: p.cargo };
      }
    }
    if (userProfile?.email) {
      const key = userProfile.email.trim().toLowerCase();
      map[key] = { nombre: userProfile.nombre, cargo: userProfile.cargo };
    }
    return map;
  }, [allProfiles, userProfile]);

  // Cargar catálogo compartido de firmantes y sus firmas predeterminadas desde Cloud SQL
  useEffect(() => {
    if (!firebaseUser || !userProfile) {
      setSqlFirmantesDirectory([]);
      return;
    }

    let cancelled = false;
    const loadFirmantes = async () => {
      try {
        let list = await fetchAllFirmantesFromDb();
        if (cancelled) return;

        // Migrar firma predeterminada existente del admin desde perfil si aún no está en firmantes_predeterminados
        if (
          userProfile.rol === 'admin' &&
          !adminSyncedToSqlRef.current &&
          hasSignatureData(userProfile.firma_predeterminada) &&
          userProfile.firma_predeterminada
        ) {
          const adminKey = normalizeSignerNameKey(ADMIN_DEFAULT_NAME);
          const existingAdmin = list.find(
            (item) => normalizeSignerNameKey(item.nombreKey || item.nombre) === adminKey
          );
          if (!existingAdmin || !hasSignatureData(existingAdmin)) {
            adminSyncedToSqlRef.current = true;
            try {
              const synced = await saveFirmanteInDb({
                nombre: ADMIN_DEFAULT_NAME,
                cargo: userProfile.cargo || ADMIN_DEFAULT_CARGO,
                area: 'ALMACEN',
                sig: userProfile.firma_predeterminada,
              });
              if (cancelled) return;
              list = mergeFirmanteInList(list, synced);
            } catch {
              // Se reintentará en el próximo guardado
            }
          } else {
            adminSyncedToSqlRef.current = true;
          }
        }

        setSqlFirmantesDirectory(list);
      } catch {
        // Si Cloud SQL no está disponible temporalmente, las firmas de Firestore siguen operando
      }
    };

    void loadFirmantes();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, userProfile]);

  // Extraer firma predeterminada del administrador desde Firestore (perfiles_usuarios) para cualquier usuario autenticado
  const firestoreAdminRecords = useMemo<FirmanteRecord[]>(() => {
    const records: FirmanteRecord[] = [];
    const seen = new Set<string>();
    const candidates = [
      ...allProfiles.filter((p) => p.rol === 'admin'),
      ...(userProfile?.rol === 'admin' ? [userProfile] : []),
    ];

    for (const p of candidates) {
      if (!hasSignatureData(p.firma_predeterminada) || !p.firma_predeterminada) continue;
      const nombre = p.nombre?.trim() || ADMIN_DEFAULT_NAME;
      const nombreKey = normalizeSignerNameKey(nombre);
      if (!nombreKey || seen.has(nombreKey)) continue;
      seen.add(nombreKey);

      records.push({
        nombreKey,
        nombre,
        cargo: p.cargo?.trim() || ADMIN_DEFAULT_CARGO,
        area: 'ALMACEN',
        firmaTipo: p.firma_predeterminada.firmaTipo,
        firmaImagen:
          p.firma_predeterminada.firmaTipo === 'draw' ? p.firma_predeterminada.firmaImagen : '',
        firmaTexto:
          p.firma_predeterminada.firmaTipo === 'text' ? p.firma_predeterminada.firmaTexto : '',
        updatedByEmail: p.email,
      });
    }
    return records;
  }, [allProfiles, userProfile]);

  // Combinar firmantes de Cloud SQL con la firma de perfil del administrador leída desde Firestore
  const firmantesDirectory = useMemo<FirmanteRecord[]>(() => {
    let merged = [...sqlFirmantesDirectory];
    for (const adminRec of firestoreAdminRecords) {
      merged = mergeFirmanteInList(merged, adminRec);
    }
    return merged;
  }, [sqlFirmantesDirectory, firestoreAdminRecords]);

  const adminFirmanteSig = useMemo(() => {
    const adminKey = normalizeSignerNameKey(ADMIN_DEFAULT_NAME);
    const fromFirestore = firestoreAdminRecords.find(
      (item) => normalizeSignerNameKey(item.nombreKey || item.nombre) === adminKey
    );
    if (fromFirestore && hasSignatureData(fromFirestore)) {
      return {
        firmaTipo: fromFirestore.firmaTipo,
        firmaImagen: fromFirestore.firmaImagen,
        firmaTexto: fromFirestore.firmaTexto,
        cargo: fromFirestore.cargo,
      };
    }
    const fromDb = firmantesDirectory.find(
      (item) => normalizeSignerNameKey(item.nombreKey || item.nombre) === adminKey
    );
    if (fromDb && hasSignatureData(fromDb)) {
      return {
        firmaTipo: fromDb.firmaTipo,
        firmaImagen: fromDb.firmaImagen,
        firmaTexto: fromDb.firmaTexto,
        cargo: fromDb.cargo,
      };
    }
    if (hasSignatureData(userProfile?.firma_predeterminada) && userProfile?.firma_predeterminada) {
      return {
        firmaTipo: userProfile.firma_predeterminada.firmaTipo,
        firmaImagen: userProfile.firma_predeterminada.firmaImagen,
        firmaTexto: userProfile.firma_predeterminada.firmaTexto,
        cargo: userProfile.cargo || ADMIN_DEFAULT_CARGO,
      };
    }
    return null;
  }, [firmantesDirectory, firestoreAdminRecords, userProfile]);

  // Autocompletar creador, firmante por defecto y firma predeterminada del admin en actas nuevas sin guardar
  useEffect(() => {
    if (!firebaseUser || !userProfile || editingActaId !== null || acta.created_at) return;

    setActa((prev) => {
      if (prev.created_at) return prev;
      let changed = false;
      const next: ActaDevolucion = { ...prev };

      if (!prev.creado_por_email && firebaseUser.email) {
        next.creado_por_email = firebaseUser.email;
        changed = true;
      }
      if (userProfile.nombre && prev.creado_por_nombre !== userProfile.nombre) {
        next.creado_por_nombre = userProfile.nombre;
        changed = true;
      }
      if (userProfile.cargo && prev.creado_por_cargo !== userProfile.cargo) {
        next.creado_por_cargo = userProfile.cargo;
        changed = true;
      }

      if (userProfile.rol === 'admin') {
        const nextAlmacen = { ...prev.firmas.almacen };
        let almacenChanged = false;

        if (!adminDraftSignerInitRef.current && !prev.firmas.almacen.nombre) {
          nextAlmacen.nombre = ADMIN_DEFAULT_NAME;
          nextAlmacen.cargo = adminFirmanteSig?.cargo || userProfile.cargo || ADMIN_DEFAULT_CARGO;
          almacenChanged = true;
          adminDraftSignerInitRef.current = true;
        }

        if (
          !adminClearedSigRef.current &&
          !hasSignatureData(prev.firmas.almacen) &&
          adminFirmanteSig &&
          normalizeSignerNameKey(nextAlmacen.nombre) === normalizeSignerNameKey(ADMIN_DEFAULT_NAME)
        ) {
          nextAlmacen.firmaTipo = adminFirmanteSig.firmaTipo;
          nextAlmacen.firmaImagen =
            adminFirmanteSig.firmaTipo === 'draw' ? adminFirmanteSig.firmaImagen : '';
          nextAlmacen.firmaTexto =
            adminFirmanteSig.firmaTipo === 'text' ? adminFirmanteSig.firmaTexto : '';
          nextAlmacen.fecha = formatDateTimeAmPm();
          almacenChanged = true;
        }

        if (almacenChanged) {
          next.firmas = { ...prev.firmas, almacen: nextAlmacen };
          changed = true;
        }
      } else {
        // Para otros usuarios, el bloque de firma debe empezar vacío hasta que seleccionen un nombre o firmen
        if (!adminDraftSignerInitRef.current) {
          adminDraftSignerInitRef.current = true;
          if (prev.firmas.almacen.fecha && !hasSignatureData(prev.firmas.almacen)) {
            next.firmas = {
              ...prev.firmas,
              almacen: {
                ...prev.firmas.almacen,
                fecha: '',
                firmaImagen: '',
                firmaTexto: '',
              },
            };
            changed = true;
          }
        }
      }

      return changed ? next : prev;
    });
  }, [firebaseUser, userProfile, editingActaId, acta.created_at, adminFirmanteSig]);

  useEffect(() => {
    if (
      !firebaseUser ||
      !userProfile ||
      editingActaId !== null ||
      acta.created_at ||
      !autoCorrelativeEnabled
    ) {
      return;
    }
    const currentKey = resolveCostCenterKey(acta);
    const nextRegistro = computeNextRegistroNumber(cloudActas, currentKey);
    if (acta.numero_registro !== nextRegistro) {
      setActa((prev) =>
        prev.created_at ? prev : { ...prev, numero_registro: nextRegistro }
      );
    }
  }, [cloudActas, firebaseUser, userProfile, editingActaId, acta, autoCorrelativeEnabled]);

  const getNextRegistroForCostCenter = useCallback(
    (costCenterKey: CostCenterKey) => computeNextRegistroNumber(cloudActas, costCenterKey),
    [cloudActas]
  );

  const handleUploadCustomLogo = async (file: File) => {
    if (!isAdmin) return;
    setUploadingLogo(true);
    try {
      const optimized = await compressLogoToDataUrl(file);
      const uploadedLogo = await uploadLogoDataUrlIfConfigured(
        optimized.dataUrl,
        optimized.fileName
      );
      setCustomLogoUrl(uploadedLogo.url);
      try {
        window.localStorage.setItem(LOCAL_LOGO_KEY, uploadedLogo.url);
      } catch {
        // Ignorar cuota local
      }

      try {
        await setDoc(
          doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID),
          {
            logoDataUrl: uploadedLogo.url,
            logoName: optimized.fileName,
            updated_at: new Date().toISOString(),
            updated_by: firebaseUser?.email || '',
          },
          { merge: true }
        );
        showToast(
          'success',
          uploadedLogo.storageMode === 'cloudinary'
            ? 'Logo principal subido a Cloudinary y guardado en Firestore.'
            : 'Logo principal actualizado en Cloud Firestore. Se mostrará en todas las actas y vistas previas.'
        );
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          showToast(
            'info',
            'Logo aplicado en este equipo. Actualiza firestore.rules en Firebase Console para sincronizarlo en todos los dispositivos.'
          );
        } else {
          throw err;
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo cargar el nuevo logo.';
      showToast('error', msg);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleResetCustomLogo = async () => {
    if (!isAdmin) return;
    setUploadingLogo(true);
    try {
      setCustomLogoUrl(null);
      try {
        window.localStorage.removeItem(LOCAL_LOGO_KEY);
      } catch {
        // Ignorar
      }
      try {
        if (customPluspetrolLogoUrl) {
          await setDoc(
            doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID),
            {
              logoDataUrl: '',
              logoName: '',
              updated_at: new Date().toISOString(),
              updated_by: firebaseUser?.email || '',
            },
            { merge: true }
          );
        } else {
          await deleteDoc(doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID));
        }
        showToast('info', 'Logo restaurado al formato por defecto.');
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          showToast('info', 'Logo restaurado localmente.');
        } else {
          throw err;
        }
      }
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo restaurar el logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleUploadPluspetrolLogo = async (file: File) => {
    if (!isAdmin) return;
    setUploadingPluspetrolLogo(true);
    try {
      const optimized = await compressLogoToDataUrl(file);
      const uploadedLogo = await uploadLogoDataUrlIfConfigured(
        optimized.dataUrl,
        `pluspetrol_${optimized.fileName}`
      );
      setCustomPluspetrolLogoUrl(uploadedLogo.url);
      try {
        window.localStorage.setItem(LOCAL_PLUSPETROL_LOGO_KEY, uploadedLogo.url);
      } catch {
        // Ignorar cuota local
      }

      try {
        await setDoc(
          doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID),
          {
            pluspetrolLogoDataUrl: uploadedLogo.url,
            pluspetrolLogoName: optimized.fileName,
            updated_at: new Date().toISOString(),
            updated_by: firebaseUser?.email || '',
          },
          { merge: true }
        );
        showToast(
          'success',
          uploadedLogo.storageMode === 'cloudinary'
            ? 'Logo de Pluspetrol subido a Cloudinary y guardado en Firestore.'
            : 'Logo de Pluspetrol actualizado en Cloud Firestore para todas las actas y PDFs.'
        );
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          showToast(
            'info',
            'Logo de Pluspetrol aplicado en este equipo. Publica firestore.rules en Firebase Console para sincronizarlo en todos los dispositivos.'
          );
        } else {
          throw err;
        }
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo cargar el logo de Pluspetrol.';
      showToast('error', msg);
    } finally {
      setUploadingPluspetrolLogo(false);
    }
  };

  const handleResetPluspetrolLogo = async () => {
    if (!isAdmin) return;
    setUploadingPluspetrolLogo(true);
    try {
      setCustomPluspetrolLogoUrl(null);
      try {
        window.localStorage.removeItem(LOCAL_PLUSPETROL_LOGO_KEY);
      } catch {
        // Ignorar
      }
      try {
        if (customLogoUrl) {
          await setDoc(
            doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID),
            {
              pluspetrolLogoDataUrl: '',
              pluspetrolLogoName: '',
              updated_at: new Date().toISOString(),
              updated_by: firebaseUser?.email || '',
            },
            { merge: true }
          );
        } else {
          await deleteDoc(doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID));
        }
        showToast('info', 'Logo de Pluspetrol restaurado al formato por defecto.');
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          showToast('info', 'Logo de Pluspetrol restaurado localmente.');
        } else {
          throw err;
        }
      }
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'No se pudo restaurar el logo de Pluspetrol.'
      );
    } finally {
      setUploadingPluspetrolLogo(false);
    }
  };

  const handleSaveCloudinaryConfig = async (nextConfig: CloudinaryConfig) => {
    if (!isAdmin) return;
    setSavingCloudinaryConfig(true);
    try {
      const effective = setActiveCloudinaryConfig(nextConfig);
      setCloudinaryConfig(effective);

      try {
        await setDoc(
          doc(db, SISTEMA_COLLECTION, CONFIG_DOC_ID),
          {
            cloudinaryCloudName: nextConfig.cloudName.trim(),
            cloudinaryUploadPreset: nextConfig.uploadPreset.trim(),
            updated_at: new Date().toISOString(),
            updated_by: firebaseUser?.email || '',
          },
          { merge: true }
        );
        showToast(
          isCloudinaryConfigured(effective) ? 'success' : 'info',
          isCloudinaryConfigured(effective)
            ? 'Configuración de Cloudinary guardada y sincronizada en Firestore para todos los usuarios.'
            : 'Credenciales de Cloudinary limpiadas. Se usará el almacenamiento de respaldo en Firestore.'
        );
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          showToast(
            'info',
            'Configuración de Cloudinary guardada en este navegador. Actualiza firestore.rules en Firebase Console para sincronizarla entre dispositivos.'
          );
        } else {
          throw err;
        }
      }
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'No se pudo guardar la configuración de Cloudinary.'
      );
    } finally {
      setSavingCloudinaryConfig(false);
    }
  };

  const handleLookupSignerByName = useCallback(
    async (nombre: string, _area: SignerArea): Promise<FirmanteRecord | null> => {
      const targetKey = normalizeSignerNameKey(nombre);
      if (!targetKey) return null;

      // 1. Consultar en Firestore el perfil del administrador (disponible para cualquier usuario autenticado)
      if (targetKey === normalizeSignerNameKey(ADMIN_DEFAULT_NAME)) {
        try {
          const adminSnap = await getDocs(
            query(collection(db, PERFILES_COLLECTION), where('rol', '==', 'admin'), limit(10))
          );
          for (const d of adminSnap.docs) {
            const raw = { ...(d.data() as UserProfile), id: d.id };
            const normalized = normalizeUserProfile(raw, d.id === firebaseUser?.uid);
            if (hasSignatureData(normalized.firma_predeterminada) && normalized.firma_predeterminada) {
              return {
                nombreKey: normalizeSignerNameKey(normalized.nombre || ADMIN_DEFAULT_NAME),
                nombre: normalized.nombre || ADMIN_DEFAULT_NAME,
                cargo: normalized.cargo || ADMIN_DEFAULT_CARGO,
                area: 'ALMACEN',
                firmaTipo: normalized.firma_predeterminada.firmaTipo,
                firmaImagen:
                  normalized.firma_predeterminada.firmaTipo === 'draw'
                    ? normalized.firma_predeterminada.firmaImagen
                    : '',
                firmaTexto:
                  normalized.firma_predeterminada.firmaTipo === 'text'
                    ? normalized.firma_predeterminada.firmaTexto
                    : '',
                updatedByEmail: normalized.email,
              };
            }
          }
        } catch {
          // Continuar con respaldo en Cloud SQL / caché en memoria
        }
      }

      // 2. Consultar en Cloud SQL (firmantes_predeterminados)
      try {
        const found = await lookupFirmanteInDb(nombre);
        if (found) {
          setSqlFirmantesDirectory((prev) => mergeFirmanteInList(prev, found));
          if (hasSignatureData(found)) {
            return found;
          }
        }
      } catch {
        // Usar respaldo en memoria si Cloud SQL no responde
      }

      return (
        firmantesDirectory.find(
          (item) => normalizeSignerNameKey(item.nombreKey || item.nombre) === targetKey
        ) || null
      );
    },
    [firebaseUser?.uid, firmantesDirectory]
  );

  const handleSaveSignerDefault = useCallback(
    async ({
      nombre,
      cargo,
      area,
      sig,
    }: {
      nombre: string;
      cargo: string;
      area: SignerArea;
      sig: DefaultSignature;
    }) => {
      if (!firebaseUser || !userProfile || isReader) return;
      const cleanNombre = nombre.trim();
      if (!cleanNombre) {
        showToast('error', 'Selecciona o escribe el nombre del firmante antes de guardar.');
        return;
      }

      setSavingSignerArea(area);
      try {
        const uploadedImage =
          sig.firmaTipo === 'draw' && sig.firmaImagen
            ? await uploadSignatureDataUrlIfConfigured(
                sig.firmaImagen,
                `firma_${normalizeSignerNameKey(cleanNombre) || 'firmante'}.png`
              )
            : '';
        const resolvedSig: DefaultSignature = {
          firmaTipo: sig.firmaTipo,
          firmaImagen: sig.firmaTipo === 'draw' ? uploadedImage : '',
          firmaTexto: sig.firmaTipo === 'text' ? sig.firmaTexto.trim() : '',
        };

        const isSavingAdminDefault =
          isAdmin &&
          normalizeSignerNameKey(cleanNombre) === normalizeSignerNameKey(ADMIN_DEFAULT_NAME);

        let savedToFirestore = false;
        if (isSavingAdminDefault) {
          adminClearedSigRef.current = false;
          writeLocalDefaultSignature(userProfile.id, resolvedSig);
          setUserProfile((prev) => (prev ? { ...prev, firma_predeterminada: resolvedSig } : prev));
          try {
            await updateDoc(doc(db, PERFILES_COLLECTION, userProfile.id), {
              nombre: userProfile.nombre || ADMIN_DEFAULT_NAME,
              cargo: cargo.trim() || userProfile.cargo || ADMIN_DEFAULT_CARGO,
              firma_predeterminada: resolvedSig,
            });
            savedToFirestore = true;
          } catch {
            // Continuar con respaldo en Cloud SQL
          }
        }

        try {
          const saved = await saveFirmanteInDb({
            nombre: cleanNombre,
            cargo: cargo.trim(),
            area,
            sig: resolvedSig,
          });
          setSqlFirmantesDirectory((prev) => mergeFirmanteInList(prev, saved));
          showToast(
            'success',
            `Firma predeterminada de ${saved.nombre} (${saved.cargo || area}) guardada en la base de datos.`
          );
        } catch (sqlErr: unknown) {
          if (savedToFirestore) {
            showToast(
              'success',
              `Firma predeterminada de ${cleanNombre} guardada en Firestore.`
            );
          } else {
            throw sqlErr;
          }
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo guardar la firma predeterminada del firmante.';
        showToast('error', msg);
      } finally {
        setSavingSignerArea(null);
      }
    },
    [firebaseUser, isAdmin, isReader, userProfile]
  );

  const handleSaveDefaultSignature = async (sig: DefaultSignature | null) => {
    if (!isAdmin || !userProfile) return;
    setSavingDefaultSignature(true);
    try {
      const uploadedImage =
        sig && hasSignatureData(sig) && sig.firmaTipo === 'draw' && sig.firmaImagen
          ? await uploadSignatureDataUrlIfConfigured(sig.firmaImagen, 'firma_admin.png')
          : '';
      const cleanSig: DefaultSignature | null =
        sig && hasSignatureData(sig)
          ? {
              firmaTipo: sig.firmaTipo,
              firmaImagen: sig.firmaTipo === 'draw' ? uploadedImage : '',
              firmaTexto: sig.firmaTipo === 'text' ? sig.firmaTexto.trim() : '',
            }
          : null;

      writeLocalDefaultSignature(userProfile.id, cleanSig);
      setUserProfile((prev) =>
        prev ? { ...prev, firma_predeterminada: cleanSig } : prev
      );

      if (cleanSig) {
        adminClearedSigRef.current = false;
      }

      try {
        const savedSql = await saveFirmanteInDb({
          nombre: userProfile.nombre || ADMIN_DEFAULT_NAME,
          cargo: userProfile.cargo || ADMIN_DEFAULT_CARGO,
          area: 'ALMACEN',
          sig: cleanSig || { firmaTipo: 'draw', firmaImagen: '', firmaTexto: '' },
        });
        setSqlFirmantesDirectory((prev) => mergeFirmanteInList(prev, savedSql));
      } catch {
        // Continuar sincronización con Firestore
      }

      try {
        await updateDoc(doc(db, PERFILES_COLLECTION, userProfile.id), {
          nombre: userProfile.nombre || ADMIN_DEFAULT_NAME,
          cargo: userProfile.cargo || ADMIN_DEFAULT_CARGO,
          firma_predeterminada: cleanSig,
        });
        showToast(
          'success',
          cleanSig
            ? 'Firma predeterminada guardada en la base de datos y en tu perfil.'
            : 'Firma predeterminada eliminada de tu perfil.'
        );
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          showToast(
            'info',
            cleanSig
              ? 'Firma predeterminada guardada en la base de datos de firmantes.'
              : 'Firma predeterminada eliminada localmente.'
          );
        } else {
          throw err;
        }
      }
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'No se pudo guardar la firma predeterminada.'
      );
    } finally {
      setSavingDefaultSignature(false);
    }
  };

  const handleSaveActa = async () => {
    if (isReader || openedReadOnly) {
      showToast(
        'error',
        isReader
          ? 'Tu rol es Solo Lectura y no tiene permisos para guardar.'
          : 'Solo el administrador o el creador puede editar esta acta.'
      );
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
      const nowDate = new Date();
      const nowIso = nowDate.toISOString();
      const nowDateTime = formatDateTimeAmPm(nowDate);
      const isUpdate = Boolean(editingActaId || acta.created_at);
      const actaId = editingActaId || acta.id || crypto.randomUUID();
      const preservedRegistro =
        editingActaId !== null && editingOriginalRegistro
          ? editingOriginalRegistro
          : acta.numero_registro;
      const cleanedMedia = stripBase64FromMetadata(acta.fotos, acta.pdfs);

      // Fecha y hora automática (DD/MM/AAAA HH:MM AM/PM) en los bloques de firma al guardar
      const hasAlmacenSig = hasSignatureData(acta.firmas.almacen);
      const almacenHasAmPm = /\b(AM|PM)\b/i.test(acta.firmas.almacen.fecha || '');
      const stampedAlmacen = {
        ...acta.firmas.almacen,
        fecha: !isUpdate
          ? nowDateTime
          : hasAlmacenSig && !almacenHasAmPm
            ? nowDateTime
            : acta.firmas.almacen.fecha || nowDateTime,
      };

      const hasLogisticaSig = hasSignatureData(acta.firmas.logistica);
      const stampedLogistica = {
        ...acta.firmas.logistica,
        fecha:
          hasLogisticaSig && !(acta.firmas.logistica.fecha || '').trim()
            ? nowDateTime
            : acta.firmas.logistica.fecha || '',
      };

      const hasQaqcSig = hasSignatureData(acta.firmas.qaqc);
      const stampedQaqc = {
        ...acta.firmas.qaqc,
        fecha:
          hasQaqcSig && !(acta.firmas.qaqc.fecha || '').trim()
            ? nowDateTime
            : acta.firmas.qaqc.fecha || '',
      };

      const stampedFirmas = {
        ...acta.firmas,
        almacen: stampedAlmacen,
        qaqc: stampedQaqc,
        logistica: stampedLogistica,
      };

      const creatorName =
        acta.creado_por_nombre ||
        userProfile?.nombre ||
        (isAdmin ? ADMIN_DEFAULT_NAME : '');
      const creatorCargo =
        acta.creado_por_cargo ||
        userProfile?.cargo ||
        (isAdmin ? ADMIN_DEFAULT_CARGO : '');
      const emissionTimestamp =
        acta.fecha_hora_emision ||
        (isUpdate && acta.created_at
          ? formatDateTimeAmPm(new Date(acta.created_at))
          : nowDateTime);

      const resolvedCcKey = acta.cc_key || resolveCostCenterKey(acta);
      const payload: ActaDevolucion = stripUndefined({
        ...acta,
        id: actaId,
        cc_key: resolvedCcKey,
        numero_registro: preservedRegistro,
        firmas: stampedFirmas,
        fotos: cleanedMedia.fotos,
        pdfs: cleanedMedia.pdfs,
        eliminada: acta.eliminada ?? false,
        creado_por_id: acta.creado_por_id || firebaseUser.uid,
        creado_por_email: acta.creado_por_email || firebaseUser.email || '',
        ...(creatorName ? { creado_por_nombre: creatorName } : {}),
        ...(creatorCargo ? { creado_por_cargo: creatorCargo } : {}),
        fecha_hora_emision: emissionTimestamp,
        created_at: acta.created_at || nowIso,
        updated_at: nowIso,
      });

      const hydratedState: ActaDevolucion = {
        ...payload,
        fotos: acta.fotos,
        pdfs: acta.pdfs,
      };

      const buildLegacyPayload = (): Record<string, unknown> => {
        const clone = { ...(payload as unknown as Record<string, unknown>) };
        delete clone.cc_key;
        delete clone.creado_por_nombre;
        delete clone.creado_por_cargo;
        delete clone.fecha_hora_emision;
        return clone;
      };

      const docRef = doc(db, ACTAS_COLLECTION, actaId);
      if (isUpdate) {
        try {
          await updateDoc(docRef, payload as unknown as Record<string, unknown>);
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            try {
              await updateDoc(docRef, buildLegacyPayload());
            } catch (retryErr) {
              handleFirestoreError(retryErr, OperationType.UPDATE, `${ACTAS_COLLECTION}/${actaId}`);
            }
          } else {
            handleFirestoreError(err, OperationType.UPDATE, `${ACTAS_COLLECTION}/${actaId}`);
          }
        }
        setActa(hydratedState);
        setEditingActaId(actaId);
        setEditingOriginalRegistro(preservedRegistro);
        showToast(
          'success',
          `Acta ${preservedRegistro} actualizada correctamente (${stampedAlmacen.fecha}).`
        );
      } else {
        try {
          await setDoc(docRef, payload);
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            try {
              await setDoc(docRef, buildLegacyPayload());
            } catch (retryErr) {
              handleFirestoreError(retryErr, OperationType.CREATE, `${ACTAS_COLLECTION}/${actaId}`);
            }
          } else {
            handleFirestoreError(err, OperationType.CREATE, `${ACTAS_COLLECTION}/${actaId}`);
          }
        }
        setActa(hydratedState);
        setEditingActaId(actaId);
        setEditingOriginalRegistro(preservedRegistro);
        showToast('success', `Acta ${preservedRegistro} guardada (${nowDateTime}).`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado al guardar en Firestore.';
      showToast('error', `No se pudo guardar el acta: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const resetFormToBlankActa = useCallback(
    (toastMessage?: string) => {
      if (isReader) return;
      const defaultKey: CostCenterKey = '4500.04';
      const nextReg = computeNextRegistroNumber(cloudActas, defaultKey);
      const base = createDefaultActa(firebaseUser?.email || '', nextReg, defaultKey);

      base.creado_por_nombre = userProfile?.nombre || (isAdmin ? ADMIN_DEFAULT_NAME : '');
      base.creado_por_cargo = userProfile?.cargo || (isAdmin ? ADMIN_DEFAULT_CARGO : '');

      if (isAdmin) {
        const hasDef = Boolean(adminFirmanteSig);
        base.firmas.almacen = {
          fecha: formatDateTimeAmPm(),
          firmaTipo: hasDef && adminFirmanteSig ? adminFirmanteSig.firmaTipo : 'draw',
          firmaImagen:
            hasDef && adminFirmanteSig && adminFirmanteSig.firmaTipo === 'draw'
              ? adminFirmanteSig.firmaImagen
              : '',
          firmaTexto:
            hasDef && adminFirmanteSig && adminFirmanteSig.firmaTipo === 'text'
              ? adminFirmanteSig.firmaTexto
              : '',
          nombre: ADMIN_DEFAULT_NAME,
          cargo: adminFirmanteSig?.cargo || userProfile?.cargo || ADMIN_DEFAULT_CARGO,
        };
      } else {
        base.firmas.almacen = {
          fecha: '',
          firmaTipo: 'draw',
          firmaImagen: '',
          firmaTexto: '',
          nombre: '',
          cargo: '',
        };
      }

      adminDraftSignerInitRef.current = true;
      adminClearedSigRef.current = false;
      setEditingActaId(null);
      setEditingOriginalRegistro(null);
      setOpenedReadOnly(false);
      setAutoCorrelativeEnabled(true);
      setActa(base);
      setActiveTab('editor');
      showToast(
        'info',
        toastMessage || `Formulario listo para una nueva Acta (${nextReg}).`
      );
    },
    [adminFirmanteSig, cloudActas, firebaseUser?.email, isAdmin, isReader, userProfile]
  );

  const handleNewActa = () => {
    resetFormToBlankActa();
  };

  const handleCancelEdit = () => {
    resetFormToBlankActa('Edición cancelada. Formulario limpio listo para una nueva acta.');
  };

  const cloneActaForForm = (selected: ActaDevolucion): ActaDevolucion => ({
    ...selected,
    cc_key: resolveCostCenterKey(selected),
    items: (selected.items || []).map((row, idx) => ({
      ...row,
      id: row.id || crypto.randomUUID(),
      item: row.item || idx + 1,
    })),
    fotos: (selected.fotos || []).map((f) => ({ ...f })),
    pdfs: (selected.pdfs || []).map((p) => ({ ...p })),
    enlaces: (selected.enlaces || []).map((l) => ({ ...l })),
    firmas: {
      almacen: { ...(selected.firmas?.almacen || createDefaultActa().firmas.almacen) },
      qaqc: { ...(selected.firmas?.qaqc || createDefaultActa().firmas.qaqc) },
      logistica: { ...(selected.firmas?.logistica || createDefaultActa().firmas.logistica) },
    },
  });

  const canUserEditActa = useCallback(
    (target: ActaDevolucion): boolean => {
      if (isReader) return false;
      if (isAdmin) return true;
      const myEmail = (firebaseUser?.email || '').trim().toLowerCase();
      const targetEmail = (target.creado_por_email || '').trim().toLowerCase();
      return (
        (Boolean(firebaseUser?.uid) && target.creado_por_id === firebaseUser?.uid) ||
        (Boolean(myEmail) && targetEmail === myEmail)
      );
    },
    [firebaseUser?.email, firebaseUser?.uid, isAdmin, isReader]
  );

  const loadActaIntoEditor = async (selected: ActaDevolucion, editMode: boolean) => {
    const cloned = cloneActaForForm(selected);
    setAutoCorrelativeEnabled(false);
    adminDraftSignerInitRef.current = true;
    adminClearedSigRef.current = true;
    setEditingActaId(editMode && cloned.id ? cloned.id : null);
    setEditingOriginalRegistro(editMode && cloned.numero_registro ? cloned.numero_registro : null);
    setOpenedReadOnly(!editMode);
    setActa(cloned);
    if (isReader) {
      setReaderOpenedActa(true);
    }
    setActiveTab('editor');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (editMode) {
      showToast(
        'info',
        `Editando Acta ${cloned.numero_registro}. Los cambios actualizarán el registro existente.`
      );
    }

    try {
      const hydrated = await hydrateActaAttachments(cloned);
      setActa((prev) => (prev.id === hydrated.id ? hydrated : prev));
    } catch {
      // Error ya manejado por handleFirestoreError
    }
  };

  const handleEditActaFromHistory = async (selected: ActaDevolucion) => {
    if (!canUserEditActa(selected)) {
      showToast('error', 'Solo el administrador o el creador del acta pueden editarla.');
      return;
    }
    await loadActaIntoEditor(selected, true);
  };

  const handleOpenActaFromHistory = async (selected: ActaDevolucion) => {
    const allowEdit = canUserEditActa(selected);
    await loadActaIntoEditor(selected, allowEdit);
  };

  const handleSignOut = async () => {
    await signOut(auth);
    adminDraftSignerInitRef.current = false;
    adminClearedSigRef.current = false;
    adminSyncedToSqlRef.current = false;
    setSqlFirmantesDirectory([]);
    setShowChangePasswordModal(false);
    setEditingActaId(null);
    setEditingOriginalRegistro(null);
    setOpenedReadOnly(false);
    setFirebaseUser(null);
    setUserProfile(null);
    setActa(createDefaultActa());
  };

  const handlePasswordChangeSuccess = async () => {
    if (!userProfile) return;
    const wasMandatory = userProfile.requiereCambioClave === true;
    setLocalPasswordChanged(userProfile.id, true);

    try {
      await updateDoc(doc(db, PERFILES_COLLECTION, userProfile.id), {
        requiereCambioClave: false,
      });
    } catch (err) {
      if (!isPermissionDeniedError(err)) {
        showToast(
          'info',
          'Contraseña actualizada en Firebase Auth, pero no se pudo actualizar tu perfil en Firestore.'
        );
      }
    }

    setUserProfile((prev) => (prev ? { ...prev, requiereCambioClave: false } : prev));
    setShowChangePasswordModal(false);
    showToast(
      'success',
      wasMandatory
        ? 'Contraseña personal guardada. Ya puedes usar el sistema con normalidad.'
        : 'Tu contraseña ha sido actualizada correctamente.'
    );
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
    return (
      <div className="relative">
        <div className="fixed top-4 right-4 z-50 no-print">
          <PWAInstallButton variant="auth" />
        </div>
        <AuthScreen externalError={authError} />
      </div>
    );
  }

  const roleBadgeLabel =
    effectiveRole === 'admin'
      ? 'Admin'
      : effectiveRole === 'editor'
        ? 'Editor'
        : 'Solo Lectura';

  return (
    <div className="min-h-screen print:min-h-0 print:block bg-[#F4F7FA] flex flex-col">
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
            <div className="hidden md:flex flex-col items-end leading-tight text-xs text-[#EBF3FA] max-w-[270px]">
              <span className="font-semibold text-white truncate max-w-full">
                {userProfile.nombre || firebaseUser.email}
              </span>
              <span className="text-[10px] text-sky-200 font-medium truncate max-w-full">
                {userProfile.cargo ? `${userProfile.cargo} · ` : ''}
                {roleBadgeLabel}
              </span>
            </div>
            <span className="md:hidden text-[11px] font-medium text-sky-200 truncate max-w-[130px]">
              {userProfile.nombre ? userProfile.nombre.split(' ')[0] : roleBadgeLabel} · {roleBadgeLabel}
            </span>
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={() => setShowChangePasswordModal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Cambiar tu contraseña personal"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cambiar clave</span>
              <span className="sm:hidden">Clave</span>
            </button>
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
                onClick={() => {
                  if (openedReadOnly) {
                    resetFormToBlankActa();
                  } else {
                    setActiveTab('editor');
                  }
                }}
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
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-3 sm:px-6 py-4 flex flex-col gap-4 print:p-0 print:m-0 print:gap-0 print:max-w-full">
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
          <UsuariosRoles
            currentUserId={firebaseUser.uid}
            currentUserProfile={userProfile}
            savingDefaultSignature={savingDefaultSignature}
            onSaveDefaultSignature={handleSaveDefaultSignature}
            cloudinaryConfig={cloudinaryConfig}
            savingCloudinaryConfig={savingCloudinaryConfig}
            onSaveCloudinaryConfig={handleSaveCloudinaryConfig}
            onNotify={showToast}
          />
        ) : activeTab === 'papelera' && isAdmin ? (
          <PapeleraActas onNotify={showToast} />
        ) : activeTab === 'editor' && (!isReader || readerOpenedActa) ? (
          <ActaDocument
            acta={acta}
            editingActaId={editingActaId}
            onChange={setActa}
            onSave={handleSaveActa}
            onNewActa={handleNewActa}
            onCancelEdit={handleCancelEdit}
            getNextRegistro={getNextRegistroForCostCenter}
            onRegistroManualEdit={() => setAutoCorrelativeEnabled(false)}
            onCostCenterAutoNumber={() => setAutoCorrelativeEnabled(true)}
            isAdmin={isAdmin}
            customLogoUrl={customLogoUrl}
            uploadingLogo={uploadingLogo}
            onUploadLogo={handleUploadCustomLogo}
            onResetLogo={handleResetCustomLogo}
            customPluspetrolLogoUrl={customPluspetrolLogoUrl}
            uploadingPluspetrolLogo={uploadingPluspetrolLogo}
            onUploadPluspetrolLogo={handleUploadPluspetrolLogo}
            onResetPluspetrolLogo={handleResetPluspetrolLogo}
            firmantesDirectory={firmantesDirectory}
            savingSignerArea={savingSignerArea}
            onLookupSignerByName={handleLookupSignerByName}
            onSaveSignerDefault={handleSaveSignerDefault}
            onClearAlmacenSignature={() => {
              if (isAdmin) adminClearedSigRef.current = true;
            }}
            onBackToHistory={
              isReader || openedReadOnly
                ? () => {
                    setActiveTab('historial');
                    setReaderOpenedActa(false);
                  }
                : undefined
            }
            readOnly={isReader || openedReadOnly}
            saving={saving}
            onNotify={showToast}
          />
        ) : (
          <HistorialActas
            onOpenActa={handleOpenActaFromHistory}
            onEditActa={handleEditActaFromHistory}
            canEdit={!isReader}
            isAdmin={isAdmin}
            currentUserId={firebaseUser.uid}
            currentUserEmail={firebaseUser.email || ''}
            customLogoUrl={customLogoUrl}
            customPluspetrolLogoUrl={customPluspetrolLogoUrl}
            profilesByEmail={profilesByEmail}
            onNotify={showToast}
          />
        )}
      </main>

      {(userProfile.requiereCambioClave === true || showChangePasswordModal) && (
        <ChangePasswordModal
          firebaseUser={firebaseUser}
          userEmail={firebaseUser.email || userProfile.email || ''}
          userName={userProfile.nombre}
          mandatory={userProfile.requiereCambioClave === true}
          onClose={
            userProfile.requiereCambioClave === true
              ? undefined
              : () => setShowChangePasswordModal(false)
          }
          onSuccess={handlePasswordChangeSuccess}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
