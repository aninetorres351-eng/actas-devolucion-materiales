import { asc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { firmantesPredeterminados, users } from './schema.ts';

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
