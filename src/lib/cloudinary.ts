export interface CloudinaryConfig {
  cloudName: string;
  uploadPreset: string;
}

/**
 * Credenciales por defecto de Cloudinary (pueden configurarse vía variables de entorno
 * VITE_CLOUDINARY_CLOUD_NAME / VITE_CLOUDINARY_UPLOAD_PRESET o directamente desde
 * la sección "Usuarios y Roles" -> "Almacenamiento Cloudinary", sincronizado en Firestore).
 */
export const DEFAULT_CLOUDINARY_CLOUD_NAME =
  (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined)?.trim() || '';

export const DEFAULT_CLOUDINARY_UPLOAD_PRESET =
  (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined)?.trim() || '';

const LOCAL_CLOUDINARY_CONFIG_KEY = 'ltorres_cloudinary_config_v1';

let activeCloudinaryConfig: CloudinaryConfig = readLocalCloudinaryConfig() || {
  cloudName: DEFAULT_CLOUDINARY_CLOUD_NAME,
  uploadPreset: DEFAULT_CLOUDINARY_UPLOAD_PRESET,
};

export function readLocalCloudinaryConfig(): CloudinaryConfig | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(LOCAL_CLOUDINARY_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CloudinaryConfig>;
    const cloudName = typeof parsed.cloudName === 'string' ? parsed.cloudName.trim() : '';
    const uploadPreset =
      typeof parsed.uploadPreset === 'string' ? parsed.uploadPreset.trim() : '';
    if (!cloudName && !uploadPreset) return null;
    return { cloudName, uploadPreset };
  } catch {
    return null;
  }
}

export function writeLocalCloudinaryConfig(config: CloudinaryConfig | null): void {
  try {
    if (typeof window === 'undefined') return;
    const clean = normalizeCloudinaryConfig(config);
    if (clean.cloudName || clean.uploadPreset) {
      window.localStorage.setItem(LOCAL_CLOUDINARY_CONFIG_KEY, JSON.stringify(clean));
    } else {
      window.localStorage.removeItem(LOCAL_CLOUDINARY_CONFIG_KEY);
    }
  } catch {
    // Ignorar error de localStorage
  }
}

export function normalizeCloudinaryConfig(
  config?: Partial<CloudinaryConfig> | null
): CloudinaryConfig {
  return {
    cloudName: (config?.cloudName || '').trim(),
    uploadPreset: (config?.uploadPreset || '').trim(),
  };
}

export function setActiveCloudinaryConfig(config?: Partial<CloudinaryConfig> | null): CloudinaryConfig {
  const normalized = normalizeCloudinaryConfig(config);
  activeCloudinaryConfig = {
    cloudName: normalized.cloudName || DEFAULT_CLOUDINARY_CLOUD_NAME,
    uploadPreset: normalized.uploadPreset || DEFAULT_CLOUDINARY_UPLOAD_PRESET,
  };
  writeLocalCloudinaryConfig(normalized);
  return activeCloudinaryConfig;
}

export function getActiveCloudinaryConfig(): CloudinaryConfig {
  return {
    cloudName: activeCloudinaryConfig.cloudName || DEFAULT_CLOUDINARY_CLOUD_NAME,
    uploadPreset: activeCloudinaryConfig.uploadPreset || DEFAULT_CLOUDINARY_UPLOAD_PRESET,
  };
}

export function isCloudinaryConfigured(config?: Partial<CloudinaryConfig> | null): boolean {
  const effective = config ? normalizeCloudinaryConfig(config) : getActiveCloudinaryConfig();
  return Boolean(effective.cloudName && effective.uploadPreset);
}

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  bytes: number;
  format: string;
}

/**
 * Sube una imagen (File, Blob o Data URL Base64) directamente a Cloudinary
 * usando un Upload Preset unsigned y devuelve su `secure_url`.
 */
export async function uploadImageToCloudinary(
  fileOrDataUrl: File | Blob | string,
  options?: {
    fileName?: string;
    config?: Partial<CloudinaryConfig> | null;
  }
): Promise<CloudinaryUploadResult> {
  const cfg = options?.config
    ? normalizeCloudinaryConfig(options.config)
    : getActiveCloudinaryConfig();

  if (!cfg.cloudName || !cfg.uploadPreset) {
    throw new Error(
      'Cloudinary no está configurado. Ingresa tu Cloud Name y Upload Preset (unsigned) en Usuarios y Roles.'
    );
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`;
  const formData = new FormData();

  if (typeof fileOrDataUrl === 'string') {
    formData.append('file', fileOrDataUrl);
  } else if (options?.fileName) {
    formData.append('file', fileOrDataUrl, options.fileName);
  } else {
    formData.append('file', fileOrDataUrl);
  }
  formData.append('upload_preset', cfg.uploadPreset);

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  const data = (await response.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    bytes?: number;
    format?: string;
    error?: { message?: string };
  };

  if (!response.ok || !data.secure_url) {
    const apiMsg = data?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Error al subir imagen a Cloudinary: ${apiMsg}`);
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id || '',
    bytes: typeof data.bytes === 'number' ? data.bytes : 0,
    format: data.format || '',
  };
}
