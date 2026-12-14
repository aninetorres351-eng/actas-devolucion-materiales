import { pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const firmantesPredeterminados = pgTable('firmantes_predeterminados', {
  id: serial('id').primaryKey(),
  nombreKey: text('nombre_key').notNull().unique(),
  nombre: text('nombre').notNull(),
  cargo: text('cargo').notNull().default(''),
  area: text('area').notNull().default('ALMACEN'),
  firmaTipo: text('firma_tipo').notNull().default('draw'),
  firmaImagen: text('firma_imagen').notNull().default(''),
  firmaTexto: text('firma_texto').notNull().default(''),
  updatedByUid: text('updated_by_uid').notNull().default(''),
  updatedByEmail: text('updated_by_email').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});
