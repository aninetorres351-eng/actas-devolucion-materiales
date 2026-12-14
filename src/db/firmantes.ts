import { asc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { firmantesPredeterminados, users } from './schema.ts';

let ensureTablesPromise: Promise<void> | null = null;

export async function ensureFirmantesTables(): Promise<void> {
  if (!ensureTablesPromise) {
    ensureTablesPromise = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          uid TEXT NOT NULL UNIQUE,
          email TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS firmantes_predeterminados (
          id SERIAL PRIMARY KEY,
          nombre_key TEXT NOT NULL UNIQUE,
          nombre TEXT NOT NULL,
          cargo TEXT NOT NULL DEFAULT '',
          area TEXT NOT NULL DEFAULT 'ALMACEN',
          firma_tipo TEXT NOT NULL DEFAULT 'draw',
          firma_imagen TEXT NOT NULL DEFAULT '',
          firma_texto TEXT NOT NULL DEFAULT '',
          updated_by_uid TEXT NOT NULL DEFAULT '',
          updated_by_email TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )
      `);
    })().catch((err) => {
      ensureTablesPromise = null;
      throw err;
    });
  }
  await ensureTablesPromise;
}

export type SignerAreaValue = 'ALMACEN' | 'QAQC' | 'LOGISTICA';

export interface UpsertFirmanteInput {
  nombre: string;
  cargo: string;
  area: SignerAreaValue;
  firmaTipo: 'draw' | 'text';
  firmaImagen: string;
  firmaTexto: string;
  updatedByUid: string;
  updatedByEmail: string;
}

export function normalizeSignerNameKey(rawName: string): string {
  return rawName
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export async function getOrCreateUser(uid: string, email: string) {
  try {
    await ensureFirmantesTables();
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listFirmantes() {
  try {
    await ensureFirmantesTables();
    return await db
      .select({
        id: firmantesPredeterminados.id,
        nombreKey: firmantesPredeterminados.nombreKey,
        nombre: firmantesPredeterminados.nombre,
        cargo: firmantesPredeterminados.cargo,
        area: firmantesPredeterminados.area,
        firmaTipo: firmantesPredeterminados.firmaTipo,
        firmaImagen: firmantesPredeterminados.firmaImagen,
        firmaTexto: firmantesPredeterminados.firmaTexto,
        updatedByEmail: firmantesPredeterminados.updatedByEmail,
        updatedAt: firmantesPredeterminados.updatedAt,
      })
      .from(firmantesPredeterminados)
      .orderBy(asc(firmantesPredeterminados.nombre));
  } catch (error) {
    console.error('Database list firmantes_predeterminados failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findFirmanteByName(rawNombre: string) {
  const key = normalizeSignerNameKey(rawNombre);
  if (!key) return null;

  try {
    await ensureFirmantesTables();
    const rows = await db
      .select({
        id: firmantesPredeterminados.id,
        nombreKey: firmantesPredeterminados.nombreKey,
        nombre: firmantesPredeterminados.nombre,
        cargo: firmantesPredeterminados.cargo,
        area: firmantesPredeterminados.area,
        firmaTipo: firmantesPredeterminados.firmaTipo,
        firmaImagen: firmantesPredeterminados.firmaImagen,
        firmaTexto: firmantesPredeterminados.firmaTexto,
        updatedByEmail: firmantesPredeterminados.updatedByEmail,
        updatedAt: firmantesPredeterminados.updatedAt,
      })
      .from(firmantesPredeterminados)
      .where(eq(firmantesPredeterminados.nombreKey, key))
      .limit(1);

    return rows[0] ?? null;
  } catch (error) {
    console.error('Database lookup firmante failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertFirmante(input: UpsertFirmanteInput) {
  await ensureFirmantesTables();
  const cleanNombre = input.nombre.trim().replace(/\s+/g, ' ');
  const nombreKey = normalizeSignerNameKey(cleanNombre);
  const cleanCargo = input.cargo.trim().replace(/\s+/g, ' ');
  const cleanFirmaImagen = input.firmaTipo === 'draw' ? input.firmaImagen.trim() : '';
  const cleanFirmaTexto = input.firmaTipo === 'text' ? input.firmaTexto.trim() : '';

  try {
    const result = await db
      .insert(firmantesPredeterminados)
      .values({
        nombreKey,
        nombre: cleanNombre,
        cargo: cleanCargo,
        area: input.area,
        firmaTipo: input.firmaTipo,
        firmaImagen: cleanFirmaImagen,
        firmaTexto: cleanFirmaTexto,
        updatedByUid: input.updatedByUid,
        updatedByEmail: input.updatedByEmail,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: firmantesPredeterminados.nombreKey,
        set: {
          nombre: cleanNombre,
          cargo: cleanCargo,
          area: input.area,
          firmaTipo: input.firmaTipo,
          firmaImagen: cleanFirmaImagen,
          firmaTexto: cleanFirmaTexto,
          updatedByUid: input.updatedByUid,
          updatedByEmail: input.updatedByEmail,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: firmantesPredeterminados.id,
        nombreKey: firmantesPredeterminados.nombreKey,
        nombre: firmantesPredeterminados.nombre,
        cargo: firmantesPredeterminados.cargo,
        area: firmantesPredeterminados.area,
        firmaTipo: firmantesPredeterminados.firmaTipo,
        firmaImagen: firmantesPredeterminados.firmaImagen,
        firmaTexto: firmantesPredeterminados.firmaTexto,
        updatedByEmail: firmantesPredeterminados.updatedByEmail,
        updatedAt: firmantesPredeterminados.updatedAt,
      });

    return result[0];
  } catch (error) {
    console.error('Database upsert firmante failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
