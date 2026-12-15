import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  Cloud,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PenTool,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ACTAS_COLLECTION,
  ADJUNTOS_SUBCOLLECTION,
  auth,
  db,
  handleFirestoreError,
  OperationType,
  PERFILES_COLLECTION,
  withSecondaryAuth,
} from '../lib/firebase';
import {
  fetchActaAdjuntos,
  stripBase64FromMetadata,
} from '../lib/attachmentHelpers';
import {
  type CloudinaryConfig,
  isCloudinaryConfigured,
} from '../lib/cloudinary';
import {
  type ActaAdjuntoDoc,
  type ActaDevolucion,
  ADMIN_DEFAULT_CARGO,
  ADMIN_DEFAULT_NAME,
  type DefaultSignature,
  hasSignatureData,
  type UserProfile,
  type UserRole,
} from '../types/acta';
import { SignaturePadModal } from './SignaturePad';

interface UsuariosRolesProps {
  currentUserId?: string;
  currentUserProfile?: UserProfile | null;
  savingDefaultSignature?: boolean;
  onSaveDefaultSignature?: (sig: DefaultSignature | null) => Promise<void>;
  cloudinaryConfig?: CloudinaryConfig;
  savingCloudinaryConfig?: boolean;
  onSaveCloudinaryConfig?: (config: CloudinaryConfig) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function UsuariosRoles({
  currentUserId,
  currentUserProfile,
  savingDefaultSignature = false,
  onSaveDefaultSignature,
  cloudinaryConfig,
  savingCloudinaryConfig = false,
  onSaveCloudinaryConfig,
  onNotify,
}: UsuariosRolesProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showDefaultSigModal, setShowDefaultSigModal] = useState(false);

  // Formulario de creación/autorización de usuario
  const [nombre, setNombre] = useState('');
  const [cargo, setCargo] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rol, setRol] = useState<'editor' | 'lector'>('editor');
  const [creating, setCreating] = useState(false);

  // Configuración Cloudinary
  const [cloudNameInput, setCloudNameInput] = useState(cloudinaryConfig?.cloudName || '');
  const [uploadPresetInput, setUploadPresetInput] = useState(
    cloudinaryConfig?.uploadPreset || ''
  );

  useEffect(() => {
    if (cloudinaryConfig) {
      setCloudNameInput(cloudinaryConfig.cloudName || '');
      setUploadPresetInput(cloudinaryConfig.uploadPreset || '');
    }
  }, [cloudinaryConfig]);

  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Respaldo y Seguridad (Exportar / Restaurar JSON)
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    exportedAt?: string;
    actas: ActaDevolucion[];
    usuarios: UserProfile[];
  } | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const q = query(collection(db, PERFILES_COLLECTION), orderBy('created_at', 'asc'));
      const snap = await getDocs(q);
      const list: UserProfile[] = snap.docs.map((d) => ({
        ...(d.data() as Omit<UserProfile, 'id'>),
        id: d.id,
      }));
      setUsers(list);
    } catch (err: unknown) {
      try {
        handleFirestoreError(err, OperationType.LIST, PERFILES_COLLECTION);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error ? wrapped.message : 'Error cargando perfiles_usuarios.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const q = query(collection(db, PERFILES_COLLECTION), orderBy('created_at', 'asc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: UserProfile[] = snapshot.docs.map((d) => ({
          ...(d.data() as Omit<UserProfile, 'id'>),
          id: d.id,
        }));
        setUsers(list);
        setLoading(false);
        setErrorMsg(null);
      },
      (err) => {
        setLoading(false);
        setErrorMsg(err.message || 'Sin permisos para leer perfiles_usuarios.');
        handleFirestoreError(err, OperationType.LIST, PERFILES_COLLECTION);
      }
    );

    return () => unsubscribe();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = nombre.trim();
    const cleanPassword = password.trim();

    if (!cleanName || !cleanEmail) {
      onNotify('error', 'Complete Nombre completo y Correo electrónico.');
      return;
    }

    if (cleanPassword.length < 6) {
      onNotify(
        'error',
        'Asigna una contraseña temporal de al menos 6 caracteres para el primer inicio de sesión.'
      );
      return;
    }

    setCreating(true);
    try {
      // Verificar si ya existe un perfil con ese correo en Firestore
      const existingSnap = await getDocs(
        query(collection(db, PERFILES_COLLECTION), where('email', '==', cleanEmail))
      );
      if (!existingSnap.empty) {
        onNotify('error', `El correo ${cleanEmail} ya está registrado en el sistema.`);
        setCreating(false);
        return;
      }

      let userId = cleanEmail;
      let createdWithPassword = false;

      try {
        userId = await withSecondaryAuth(async (secondaryAuth) => {
          const cred = await createUserWithEmailAndPassword(
            secondaryAuth,
            cleanEmail,
            cleanPassword
          );
          const uid = cred.user.uid;
          await signOut(secondaryAuth);
          return uid;
        });
        createdWithPassword = true;
      } catch (authErr: unknown) {
        const code =
          typeof authErr === 'object' && authErr !== null && 'code' in authErr
            ? String((authErr as { code: unknown }).code)
            : '';
        if (code === 'auth/email-already-in-use') {
          throw new Error('Este correo ya existe en Firebase Authentication.');
        }
        if (code === 'auth/operation-not-allowed') {
          throw new Error(
            'Habilita el proveedor "Correo electrónico / Contraseña" en Firebase Console -> Authentication -> Sign-in method.'
          );
        }
        throw authErr;
      }

      const cleanCargo = cargo.trim();
      const profileDoc: UserProfile = {
        id: userId,
        nombre: cleanName,
        email: cleanEmail,
        ...(cleanCargo ? { cargo: cleanCargo } : {}),
        rol,
        requiereCambioClave: true,
        created_at: new Date().toISOString(),
      };

      let savedWithRequiredFlag = true;
      try {
        await setDoc(doc(db, PERFILES_COLLECTION, userId), profileDoc);
      } catch (writeErr: unknown) {
        const errText = writeErr instanceof Error ? writeErr.message.toLowerCase() : '';
        if (errText.includes('permission') || errText.includes('insufficient')) {
          savedWithRequiredFlag = false;
          const legacyDoc: UserProfile = {
            id: userId,
            nombre: cleanName,
            email: cleanEmail,
            rol,
            created_at: profileDoc.created_at,
          };
          try {
            await setDoc(doc(db, PERFILES_COLLECTION, userId), legacyDoc);
          } catch (retryErr) {
            handleFirestoreError(retryErr, OperationType.CREATE, `${PERFILES_COLLECTION}/${userId}`);
          }
        } else {
          handleFirestoreError(writeErr, OperationType.CREATE, `${PERFILES_COLLECTION}/${userId}`);
        }
      }

      if (!savedWithRequiredFlag) {
        onNotify(
          'info',
          `Usuario "${cleanName}" creado con clave temporal. Actualiza firestore.rules en Firebase Console para activar el cambio obligatorio de clave.`
        );
      } else {
        onNotify(
          'success',
          createdWithPassword
            ? `Usuario "${cleanName}" (${cleanEmail}) creado con contraseña temporal (${
                rol === 'editor' ? 'Editor' : 'Solo Lectura'
              }). Se le exigirá cambiar su clave al iniciar sesión por primera vez.`
            : `Usuario "${cleanName}" (${cleanEmail}) autorizado.`
        );
      }

      setNombre('');
      setCargo('');
      setEmail('');
      setPassword('');
      setRol('editor');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo registrar el usuario.';
      onNotify('error', msg);
    } finally {
      setCreating(false);
    }
  };

  const handleChangeRole = async (user: UserProfile, nextRole: 'editor' | 'lector') => {
    if (user.rol === 'admin' || user.rol === nextRole) return;
    setUpdatingId(user.id);

    try {
      await updateDoc(doc(db, PERFILES_COLLECTION, user.id), { rol: nextRole });
      onNotify(
        'success',
        `Rol de ${user.nombre || user.email} actualizado a ${
          nextRole === 'editor' ? 'Editor' : 'Solo Lectura'
        }.`
      );
    } catch (err: unknown) {
      handleFirestoreError(err, OperationType.UPDATE, `${PERFILES_COLLECTION}/${user.id}`);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteUser = async (user: UserProfile) => {
    if (user.id === currentUserId || user.rol === 'admin') return;
    setUpdatingId(user.id);

    try {
      await deleteDoc(doc(db, PERFILES_COLLECTION, user.id));
      setConfirmDeleteId(null);
      onNotify('success', `Acceso de "${user.nombre || user.email}" eliminado de Firestore.`);
    } catch (err: unknown) {
      handleFirestoreError(err, OperationType.DELETE, `${PERFILES_COLLECTION}/${user.id}`);
    } finally {
      setUpdatingId(null);
    }
  };

  const formatRoleLabel = (r: UserRole) => {
    if (r === 'admin') return 'Administrador';
    if (r === 'editor') return 'Editor';
    return 'Solo Lectura';
  };

  const stripUndefinedDeep = <T,>(value: T): T => {
    if (Array.isArray(value)) {
      return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v !== undefined) {
          out[k] = stripUndefinedDeep(v);
        }
      }
      return out as T;
    }
    return value;
  };

  const handleDownloadFullBackup = async () => {
    setExportingBackup(true);
    try {
      const [actasSnap, usersSnap] = await Promise.all([
        getDocs(collection(db, ACTAS_COLLECTION)).catch((err) => {
          handleFirestoreError(err, OperationType.LIST, ACTAS_COLLECTION);
          throw err;
        }),
        getDocs(collection(db, PERFILES_COLLECTION)).catch((err) => {
          handleFirestoreError(err, OperationType.LIST, PERFILES_COLLECTION);
          throw err;
        }),
      ]);

      const actasRaw: ActaDevolucion[] = actasSnap.docs.map((d) => ({
        ...(d.data() as ActaDevolucion),
        id: d.id,
      }));

      // Incluir todos los adjuntos (Base64 de fotos y PDFs) desde la subcolección de cada acta
      const actasData = await Promise.all(
        actasRaw.map(async (actaItem) => {
          if (!actaItem.id) return actaItem;
          const adjuntos = await fetchActaAdjuntos(actaItem.id).catch(() => [] as ActaAdjuntoDoc[]);
          const byId = new Map(adjuntos.map((adj) => [adj.id, adj.dataUrl]));
          return {
            ...actaItem,
            fotos: (actaItem.fotos || []).map((f) => ({
              ...f,
              url: f.url || byId.get(f.id) || '',
            })),
            pdfs: (actaItem.pdfs || []).map((p) => ({
              ...p,
              url: p.url || byId.get(p.id) || '',
            })),
            adjuntos,
          };
        })
      );

      const usersData: UserProfile[] = usersSnap.docs.map((d) => ({
        ...(d.data() as Omit<UserProfile, 'id'>),
        id: d.id,
      }));

      const backupPayload = {
        version: 2,
        sistema: 'Ltorres App ADB - Actas de Devolución de Materiales',
        projectId: 'actas-devolucion-materiales',
        exportedAt: new Date().toISOString(),
        exportedBy: auth.currentUser?.email || '',
        totals: {
          actas: actasData.length,
          usuarios: usersData.length,
        },
        actas: actasData,
        usuarios: usersData,
      };

      const jsonText = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const todayIso = new Date().toISOString().slice(0, 10);

      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `Respaldo_Actas_Ltorres_ADB_${todayIso}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);

      onNotify(
        'success',
        `Respaldo descargado: ${actasData.length} actas (con fotos, PDFs y enlaces incluidos) y ${usersData.length} usuarios.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo generar el respaldo JSON.';
      onNotify('error', msg);
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        exportedAt?: string;
        actas?: unknown;
        usuarios?: unknown;
      };

      if (!parsed || typeof parsed !== 'object') {
        throw new Error('El archivo no tiene una estructura JSON válida.');
      }

      const rawActas = Array.isArray(parsed.actas) ? parsed.actas : [];
      const rawUsuarios = Array.isArray(parsed.usuarios) ? parsed.usuarios : [];

      if (rawActas.length === 0 && rawUsuarios.length === 0) {
        throw new Error('El respaldo no contiene actas ni usuarios para restaurar.');
      }

      const validActas: Array<ActaDevolucion & { adjuntos?: ActaAdjuntoDoc[] }> = rawActas
        .filter((item): item is ActaDevolucion & { adjuntos?: ActaAdjuntoDoc[] } => {
          if (!item || typeof item !== 'object') return false;
          const a = item as Partial<ActaDevolucion>;
          return (
            typeof a.numero_registro === 'string' &&
            a.numero_registro.trim().length > 0 &&
            Array.isArray(a.items) &&
            typeof a.firmas === 'object' &&
            a.firmas !== null
          );
        })
        .map((a) => ({
          ...a,
          id: a.id && typeof a.id === 'string' ? a.id : crypto.randomUUID(),
          cliente: typeof a.cliente === 'string' ? a.cliente : 'PLUSPETROL',
          creado_por_id:
            typeof a.creado_por_id === 'string' && a.creado_por_id
              ? a.creado_por_id
              : currentUserId || auth.currentUser?.uid || 'restore',
          creado_por_email:
            typeof a.creado_por_email === 'string'
              ? a.creado_por_email
              : auth.currentUser?.email || '',
          eliminada: Boolean(a.eliminada),
        }));

      const validUsuarios: UserProfile[] = rawUsuarios
        .filter((item): item is UserProfile => {
          if (!item || typeof item !== 'object') return false;
          const u = item as Partial<UserProfile>;
          return (
            typeof u.id === 'string' &&
            u.id.trim().length > 0 &&
            typeof u.email === 'string' &&
            u.email.trim().length > 0 &&
            (u.rol === 'admin' || u.rol === 'editor' || u.rol === 'lector')
          );
        })
        .map((u) => ({
          id: u.id.trim(),
          nombre: typeof u.nombre === 'string' ? u.nombre : 'Usuario',
          email: u.email.trim().toLowerCase(),
          rol: u.rol,
          created_at: u.created_at || new Date().toISOString(),
        }));

      if (validActas.length === 0 && validUsuarios.length === 0) {
        throw new Error('Ningún registro del archivo cumple con el formato requerido.');
      }

      setPendingBackup({
        fileName: file.name,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined,
        actas: validActas,
        usuarios: validUsuarios,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Archivo de respaldo inválido.';
      onNotify('error', msg);
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingBackup) return;
    setRestoringBackup(true);

    try {
      const operations: Array<{
        pathSegments: string[];
        data: Record<string, unknown>;
      }> = [];

      for (const userItem of pendingBackup.usuarios) {
        operations.push({
          pathSegments: [PERFILES_COLLECTION, userItem.id],
          data: stripUndefinedDeep(userItem) as unknown as Record<string, unknown>,
        });
      }

      for (const rawActa of pendingBackup.actas as Array<
        ActaDevolucion & { adjuntos?: ActaAdjuntoDoc[] }
      >) {
        const actaId = rawActa.id || crypto.randomUUID();
        const { adjuntos: embeddedAdjuntos, ...actaWithoutAdjuntos } = rawActa;

        // Extraer adjuntos Base64 hacia subcolección actas_devolucion/{actaId}/adjuntos
        const adjuntoDocsMap = new Map<string, ActaAdjuntoDoc>();

        if (Array.isArray(embeddedAdjuntos)) {
          for (const adj of embeddedAdjuntos) {
            if (adj && adj.id && adj.dataUrl) {
              adjuntoDocsMap.set(adj.id, {
                ...adj,
                actaId,
              });
            }
          }
        }

        for (const foto of actaWithoutAdjuntos.fotos || []) {
          if (foto.id && foto.url && foto.url.startsWith('data:') && !adjuntoDocsMap.has(foto.id)) {
            adjuntoDocsMap.set(foto.id, {
              id: foto.id,
              actaId,
              kind: 'foto',
              name: foto.name || 'evidencia.jpg',
              size: foto.size || foto.url.length,
              type: foto.type || 'image/jpeg',
              dataUrl: foto.url,
              uploadedAt: foto.uploadedAt || new Date().toISOString(),
              creado_por_id: actaWithoutAdjuntos.creado_por_id || currentUserId || '',
            });
          }
        }

        for (const pdf of actaWithoutAdjuntos.pdfs || []) {
          if (pdf.id && pdf.url && pdf.url.startsWith('data:') && !adjuntoDocsMap.has(pdf.id)) {
            adjuntoDocsMap.set(pdf.id, {
              id: pdf.id,
              actaId,
              kind: 'pdf',
              name: pdf.name || 'documento.pdf',
              size: pdf.size || pdf.url.length,
              type: pdf.type || 'application/pdf',
              dataUrl: pdf.url,
              uploadedAt: pdf.uploadedAt || new Date().toISOString(),
              creado_por_id: actaWithoutAdjuntos.creado_por_id || currentUserId || '',
            });
          }
        }

        const cleanedMedia = stripBase64FromMetadata(
          actaWithoutAdjuntos.fotos || [],
          actaWithoutAdjuntos.pdfs || []
        );

        operations.push({
          pathSegments: [ACTAS_COLLECTION, actaId],
          data: stripUndefinedDeep({
            ...actaWithoutAdjuntos,
            id: actaId,
            fotos: cleanedMedia.fotos,
            pdfs: cleanedMedia.pdfs,
            updated_at: new Date().toISOString(),
          }) as unknown as Record<string, unknown>,
        });

        for (const adjDoc of adjuntoDocsMap.values()) {
          operations.push({
            pathSegments: [ACTAS_COLLECTION, actaId, ADJUNTOS_SUBCOLLECTION, adjDoc.id],
            data: stripUndefinedDeep(adjDoc) as unknown as Record<string, unknown>,
          });
        }
      }

      const CHUNK_SIZE = 350;
      for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
        const chunk = operations.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const op of chunk) {
          const ref = doc(db, op.pathSegments[0], ...op.pathSegments.slice(1));
          batch.set(ref, op.data, { merge: true });
        }
        await batch.commit().catch((err) => {
          handleFirestoreError(err, OperationType.WRITE, ACTAS_COLLECTION);
          throw err;
        });
      }

      onNotify(
        'success',
        `Respaldo restaurado correctamente: ${pendingBackup.actas.length} actas (con sus adjuntos) y ${pendingBackup.usuarios.length} usuarios recuperados en Cloud Firestore.`
      );
      setPendingBackup(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al restaurar respaldo.';
      onNotify('error', msg);
    } finally {
      setRestoringBackup(false);
    }
  };

  const adminDefaultSig = currentUserProfile?.firma_predeterminada || null;
  const hasAdminDefaultSig = hasSignatureData(adminDefaultSig);

  return (
    <div className="flex flex-col gap-5">
      {/* Tarjeta de Perfil y Firma Predeterminada del Administrador */}
      {onSaveDefaultSignature && (
        <div className="bg-white border border-[#003366]/15 rounded-lg shadow-xs overflow-hidden">
          <div className="bg-[#003366] text-white px-5 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <PenTool className="w-4 h-4 text-[#EBF3FA]" />
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wide">
                  Mi Perfil y Firma Predeterminada (Administrador)
                </h2>
                <p className="text-xs text-[#EBF3FA]/80">
                  Tu firma guardada en Firestore se cargará automáticamente en tus actas y cada vez que cualquier usuario seleccione tu nombre en el desplegable de NOMBRE.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-extrabold text-[#003366]">
                {currentUserProfile?.nombre || ADMIN_DEFAULT_NAME}
              </p>
              <p className="text-xs font-semibold text-[#0066B3]">
                {currentUserProfile?.cargo || ADMIN_DEFAULT_CARGO}
              </p>
              {currentUserProfile?.email && (
                <p className="text-[11px] font-mono text-slate-500">{currentUserProfile.email}</p>
              )}
              <p className="text-[11px] text-slate-600 mt-1 max-w-md">
                Para los demás usuarios, los bloques de firma inician vacíos; al seleccionar «{currentUserProfile?.nombre || ADMIN_DEFAULT_NAME}» en NOMBRE (en Almacén Sepcon, QA/QC o Logística PPC), el sistema leerá tu firma de Firestore y la cargará automáticamente.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="w-full sm:w-56 h-20 border-2 border-dashed border-[#0066B3]/35 bg-[#F8FBFE] rounded-md flex items-center justify-center px-3 overflow-hidden">
                {adminDefaultSig?.firmaTipo === 'draw' && adminDefaultSig.firmaImagen ? (
                  <img
                    src={adminDefaultSig.firmaImagen}
                    alt="Firma predeterminada"
                    crossOrigin={adminDefaultSig.firmaImagen.startsWith('http') ? 'anonymous' : undefined}
                    referrerPolicy="no-referrer"
                    className="max-h-16 max-w-full object-contain"
                  />
                ) : adminDefaultSig?.firmaTipo === 'text' && adminDefaultSig.firmaTexto?.trim() ? (
                  <span className="font-serif italic text-xl font-semibold text-[#003366] truncate">
                    {adminDefaultSig.firmaTexto}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400 text-center">
                    Sin firma predeterminada guardada
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingDefaultSignature}
                  onClick={() => setShowDefaultSigModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0066B3] hover:bg-[#005599] disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {savingDefaultSignature ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <PenTool className="w-3.5 h-3.5" />
                  )}
                  {hasAdminDefaultSig ? 'Cambiar Firma' : 'Registrar Mi Firma'}
                </button>

                {hasAdminDefaultSig && (
                  <button
                    type="button"
                    disabled={savingDefaultSignature}
                    onClick={() => void onSaveDefaultSignature(null)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-red-700 bg-white hover:bg-red-50 border border-red-200 disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    Quitar Firma
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tarjeta de creación/autorización de usuarios */}
      <div className="bg-white border border-[#003366]/15 rounded-lg shadow-xs overflow-hidden">
        <div className="bg-[#003366] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-4 h-4 text-[#EBF3FA]" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide">
                Crear Usuario con Clave Temporal
              </h2>
              <p className="text-xs text-[#EBF3FA]/80">
                Asigna correo, rol y contraseña temporal. Al iniciar sesión por primera vez, el usuario deberá cambiarla obligatoriamente por una clave personal.
              </p>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleCreateUser}
          className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
        >
          <div className="md:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="new-user-name" className="text-xs font-bold text-[#003366]">
              Nombre Completo
            </label>
            <input
              id="new-user-name"
              type="text"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Carlos Gutierrez"
              className="px-3 py-2 text-xs border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
            />
          </div>

          <div className="md:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="new-user-cargo" className="text-xs font-bold text-[#003366]">
              Cargo (Opcional)
            </label>
            <input
              id="new-user-cargo"
              type="text"
              value={cargo}
              onChange={(e) => setCargo(e.target.value)}
              placeholder="Ej. Jefe de Almacén"
              className="px-3 py-2 text-xs border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
            />
          </div>

          <div className="md:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="new-user-email" className="text-xs font-bold text-[#003366]">
              Correo Electrónico
            </label>
            <input
              id="new-user-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@empresa.com"
              className="px-3 py-2 text-xs border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
            />
          </div>

          <div className="md:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="new-user-password" className="text-xs font-bold text-[#003366]">
              Contraseña Temporal
            </label>
            <div className="relative">
              <input
                id="new-user-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mín. 6 caracteres"
                className="w-full pl-3 pr-8 py-2 text-xs border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#003366] cursor-pointer"
                aria-label="Mostrar u ocultar contraseña"
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <div className="md:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="new-user-role" className="text-xs font-bold text-[#003366]">
              Rol Asignado
            </label>
            <select
              id="new-user-role"
              value={rol}
              onChange={(e) => setRol(e.target.value as 'editor' | 'lector')}
              className="px-3 py-2 text-xs font-semibold bg-[#EBF3FA] text-[#002244] border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
            >
              <option value="editor">Editor</option>
              <option value="lector">Solo Lectura</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              {creating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              {creating ? 'Guardando...' : 'Agregar Usuario'}
            </button>
          </div>
        </form>
      </div>

      {/* Lista de usuarios registrados */}
      <div className="bg-white border border-[#003366]/15 rounded-lg shadow-xs overflow-hidden">
        <div className="bg-[#EBF3FA] border-b border-[#0066B3]/25 px-5 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#003366]" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#003366]">
              Usuarios Registrados en Firestore ({users.length})
            </h3>
          </div>

          <button
            type="button"
            onClick={loadUsers}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#003366] bg-white hover:bg-slate-50 border border-[#0066B3]/30 rounded transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        {errorMsg && (
          <div className="m-4 flex items-start gap-2 p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading && users.length === 0 ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#0066B3]" />
            <span>Cargando usuarios desde Cloud Firestore...</span>
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Aún no hay usuarios registrados en <code className="font-mono">perfiles_usuarios</code>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F7FA] border-b border-[#003366]/15 text-[#003366] uppercase text-[10px] font-bold">
                  <th className="py-2.5 px-5">Nombre</th>
                  <th className="py-2.5 px-4">Correo Electrónico</th>
                  <th className="py-2.5 px-4">Rol Actual</th>
                  <th className="py-2.5 px-4">Cambiar Rol</th>
                  <th className="py-2.5 px-5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {users.map((user) => {
                  const isAdmin = user.rol === 'admin';
                  const isSelf = user.id === currentUserId;
                  const isBusy = updatingId === user.id;

                  return (
                    <tr key={user.id} className="hover:bg-[#EBF3FA]/40 transition-colors">
                      <td className="py-3 px-5">
                        <div className="font-bold text-[#002244]">
                          {isAdmin && isSelf
                            ? currentUserProfile?.nombre || user.nombre || ADMIN_DEFAULT_NAME
                            : user.nombre || 'Sin nombre'}
                          {isSelf && (
                            <span className="ml-2 text-[10px] font-semibold text-[#0066B3]">
                              (Tú)
                            </span>
                          )}
                        </div>
                        {(user.cargo || (isAdmin && isSelf ? currentUserProfile?.cargo || ADMIN_DEFAULT_CARGO : '')) && (
                          <div className="text-[11px] text-slate-500 font-medium">
                            {isAdmin && isSelf
                              ? currentUserProfile?.cargo || ADMIN_DEFAULT_CARGO
                              : user.cargo}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                        {user.email}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 font-bold text-[11px] ${
                              isAdmin
                                ? 'text-[#003366]'
                                : user.rol === 'editor'
                                  ? 'text-[#0066B3]'
                                  : 'text-slate-600'
                            }`}
                          >
                            {isAdmin && <ShieldCheck className="w-3.5 h-3.5" />}
                            {formatRoleLabel(user.rol)}
                          </span>
                          {user.requiereCambioClave === true && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-300 rounded">
                              <KeyRound className="w-2.5 h-2.5" />
                              Cambio de clave pendiente
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {isAdmin ? (
                          <span className="text-[11px] text-slate-400">Rol fijo de sistema</span>
                        ) : (
                          <div className="inline-flex items-center gap-1 p-0.5 bg-[#EBF3FA] rounded border border-[#0066B3]/25">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleChangeRole(user, 'editor')}
                              className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                                user.rol === 'editor'
                                  ? 'bg-[#003366] text-white'
                                  : 'text-[#002244] hover:bg-white/70'
                              }`}
                            >
                              Editor
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleChangeRole(user, 'lector')}
                              className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                                user.rol === 'lector'
                                  ? 'bg-[#003366] text-white'
                                  : 'text-[#002244] hover:bg-white/70'
                              }`}
                            >
                              Solo Lectura
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {isAdmin || isSelf ? (
                          <span className="text-[11px] text-slate-400">Protegido</span>
                        ) : confirmDeleteId === user.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteUser(user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-red-700 hover:bg-red-800 rounded cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(user.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Eliminar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Configuración de Cloudinary (Fotos, Firmas y Logos) */}
      {onSaveCloudinaryConfig && (
        <div className="bg-white border border-[#003366]/15 rounded-lg shadow-xs overflow-hidden">
          <div className="bg-[#003366] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Cloud className="w-4 h-4 text-[#EBF3FA]" />
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wide">
                  Almacenamiento Multimedia en Cloudinary (Fotos, Firmas y Logos)
                </h2>
                <p className="text-xs text-[#EBF3FA]/80">
                  Sube automáticamente las fotos del Registro Fotográfico, firmas y logos a Cloudinary usando un Upload Preset unsigned y guarda sus URLs seguras en Firestore.
                </p>
              </div>
            </div>

            <span
              className={`px-2.5 py-1 text-[11px] font-bold rounded border ${
                isCloudinaryConfigured({
                  cloudName: cloudNameInput,
                  uploadPreset: uploadPresetInput,
                })
                  ? 'bg-emerald-500/20 text-emerald-100 border-emerald-300/40'
                  : 'bg-amber-500/20 text-amber-100 border-amber-300/40'
              }`}
            >
              {isCloudinaryConfigured({
                cloudName: cloudNameInput,
                uploadPreset: uploadPresetInput,
              })
                ? 'Cloudinary Activo'
                : 'Pendiente de configurar'}
            </span>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onSaveCloudinaryConfig({
                cloudName: cloudNameInput.trim(),
                uploadPreset: uploadPresetInput.trim(),
              });
            }}
            className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
          >
            <div className="md:col-span-4 flex flex-col gap-1.5">
              <label htmlFor="cloudinary-cloud-name" className="text-xs font-bold text-[#003366]">
                Cloudinary Cloud Name
              </label>
              <input
                id="cloudinary-cloud-name"
                type="text"
                value={cloudNameInput}
                onChange={(e) => setCloudNameInput(e.target.value)}
                placeholder="Ej. mi-cloud-name"
                className="px-3 py-2 text-xs font-mono border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
              />
            </div>

            <div className="md:col-span-4 flex flex-col gap-1.5">
              <label htmlFor="cloudinary-upload-preset" className="text-xs font-bold text-[#003366]">
                Upload Preset (Unsigned)
              </label>
              <input
                id="cloudinary-upload-preset"
                type="text"
                value={uploadPresetInput}
                onChange={(e) => setUploadPresetInput(e.target.value)}
                placeholder="Ej. actas_unsigned"
                className="px-3 py-2 text-xs font-mono border border-[#0066B3]/35 rounded-md focus:outline-none focus:border-[#003366]"
              />
            </div>

            <div className="md:col-span-4 flex items-center gap-2">
              <button
                type="submit"
                disabled={savingCloudinaryConfig}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#0066B3] hover:bg-[#005599] disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {savingCloudinaryConfig ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {savingCloudinaryConfig ? 'Guardando...' : 'Guardar Cloudinary'}
              </button>
            </div>

            <div className="md:col-span-12 text-[11px] text-slate-600 bg-[#F8FBFE] border border-[#0066B3]/20 rounded-md px-3.5 py-2.5 leading-relaxed">
              En tu panel de Cloudinary (<strong>Settings &gt; Upload &gt; Upload presets</strong>), crea un preset en modo{' '}
              <strong>Unsigned</strong> y pega aquí tu <strong>Cloud Name</strong> y el nombre del <strong>Upload Preset</strong>. También puedes definirlos como variables de entorno{' '}
              <code className="font-mono text-[#003366]">VITE_CLOUDINARY_CLOUD_NAME</code> y{' '}
              <code className="font-mono text-[#003366]">VITE_CLOUDINARY_UPLOAD_PRESET</code>.
            </div>
          </form>
        </div>
      )}

      {/* Sección Respaldo y Seguridad */}
      <div className="bg-white border border-[#003366]/15 rounded-lg shadow-xs overflow-hidden">
        <div className="bg-[#003366] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <DatabaseBackup className="w-4 h-4 text-[#EBF3FA]" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide">
                Respaldo y Seguridad
              </h2>
              <p className="text-xs text-[#EBF3FA]/80">
                Exporta una copia perenne de todas las actas, enlaces a adjuntos y perfiles en JSON, o restaura un respaldo previo en Cloud Firestore.
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-600 max-w-2xl">
              El archivo JSON incluye las actas completas (activas y en papelera), sus URLs de imágenes y PDFs en la nube, enlaces externos y el padrón de usuarios autorizados.
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={exportingBackup || restoringBackup}
                onClick={handleDownloadFullBackup}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#003366] hover:bg-[#004488] disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {exportingBackup ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {exportingBackup
                  ? 'Exportando respaldo...'
                  : 'Descargar Respaldo Completo (JSON)'}
              </button>

              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleSelectBackupFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={restoringBackup || exportingBackup}
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-[#003366] bg-[#EBF3FA] hover:bg-[#dceaf7] border border-[#0066B3]/35 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Restaurar Respaldo
              </button>
            </div>
          </div>

          {pendingBackup && (
            <div className="p-4 rounded-md border border-[#0066B3]/35 bg-[#EBF3FA]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#002244]">
                <p className="font-bold">
                  Archivo listo para restaurar: <span className="font-mono">{pendingBackup.fileName}</span>
                </p>
                <p className="mt-0.5 text-slate-700">
                  Se restaurarán <strong>{pendingBackup.actas.length}</strong> actas y{' '}
                  <strong>{pendingBackup.usuarios.length}</strong> usuarios en Cloud Firestore
                  {pendingBackup.exportedAt
                    ? ` (exportado el ${new Date(pendingBackup.exportedAt).toLocaleString('es-PE')})`
                    : ''}
                  . Los documentos existentes se actualizarán sin perder información.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={restoringBackup}
                  onClick={handleConfirmRestoreBackup}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded cursor-pointer"
                >
                  {restoringBackup ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  {restoringBackup ? 'Restaurando...' : 'Confirmar Restauración'}
                </button>
                <button
                  type="button"
                  disabled={restoringBackup}
                  onClick={() => setPendingBackup(null)}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {showDefaultSigModal && onSaveDefaultSignature && (
        <SignaturePadModal
          title="Mi Firma Predeterminada"
          initialValue={{
            fecha: '',
            firmaTipo: adminDefaultSig?.firmaTipo || 'draw',
            firmaImagen: adminDefaultSig?.firmaImagen || '',
            firmaTexto: adminDefaultSig?.firmaTexto || '',
            nombre: currentUserProfile?.nombre || ADMIN_DEFAULT_NAME,
            cargo: currentUserProfile?.cargo || ADMIN_DEFAULT_CARGO,
          }}
          confirmLabel="Guardar en Mi Perfil"
          onClose={() => setShowDefaultSigModal(false)}
          onSave={async (updated) => {
            if (!hasSignatureData(updated)) {
              onNotify('error', 'Dibuja, sube o escribe una firma antes de guardarla.');
              return;
            }
            setShowDefaultSigModal(false);
            await onSaveDefaultSignature({
              firmaTipo: updated.firmaTipo,
              firmaImagen: updated.firmaTipo === 'draw' ? updated.firmaImagen : '',
              firmaTexto: updated.firmaTipo === 'text' ? updated.firmaTexto.trim() : '',
            });
          }}
        />
      )}
    </div>
  );
}
