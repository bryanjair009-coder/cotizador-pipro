// ═══════════════════════════════════════════════════════════════════════════════
//  api/login.js — Autenticación del portal
//
//  Bloqueo progresivo: 5 intentos fallidos → cuenta bloqueada 15 minutos.
//  El mensaje de error es deliberadamente genérico para no revelar qué usuarios
//  existen.
// ═══════════════════════════════════════════════════════════════════════════════

import crypto from 'node:crypto';
import { verifyPassword, hashPassword, signSession, setSessionCookie } from './_lib/auth.js';
import { sb, bitacora } from './_lib/sb.js';
import { proteger, rateLimit, leerJSON } from './_lib/guard.js';
import { areaDe } from './_lib/areas.js';

const MAX_INTENTOS = 5;
const BLOQUEO_MIN  = 15;
// Un solo mensaje para usuario inexistente, contraseña mala y cuenta bloqueada.
const GENERICO     = 'Usuario o contraseña incorrectos. Tras 5 intentos fallidos la cuenta se bloquea 15 minutos.';
// Hash de una contraseña al azar: se compara contra él cuando no hay cuenta
// que comparar, para que la respuesta tarde lo mismo exista o no el usuario.
const HASH_SEÑUELO = hashPassword(crypto.randomUUID());

export default async function handler(req, res) {
  if (!await proteger(req, res, { requiereSesion: false })) return;

  if (!rateLimit(req, { max: 12, windowMs: 60_000, key: 'login' })) {
    return res.status(429).json({ error: 'Demasiados intentos. Espera un minuto.' });
  }

  try {
    const { usuario, password } = await leerJSON(req, 8_000);
    const user = String(usuario || '').trim().toLowerCase();
    if (!user || !password) return res.status(400).json({ error: GENERICO });

    let filas = await sb.select('usuarios', `?usuario=eq.${encodeURIComponent(user)}&limit=1`);

    // ── Arranque inicial: si no existe ningún usuario, se crea el primer
    //    administrador con ADMIN_BOOTSTRAP_PASSWORD.
    if (!filas?.length) {
      const total = await sb.select('usuarios', '?select=usuario&limit=1');
      const boot = process.env.ADMIN_BOOTSTRAP_PASSWORD;
      if (!total?.length && boot && password === boot) {
        await sb.upsert('usuarios', {
          usuario: user,
          nombre: 'Administrador',
          rol: 'admin',
          password_hash: hashPassword(boot),
          activo: true,
        }, 'usuario');
        filas = await sb.select('usuarios', `?usuario=eq.${encodeURIComponent(user)}&limit=1`);
        await bitacora({ u: user }, 'ALTA_INICIAL', 'usuarios', 'Primer administrador creado', req);
      } else {
        verifyPassword(String(password), HASH_SEÑUELO);   // mismo tiempo que un usuario real
        return res.status(401).json({ error: GENERICO });
      }
    }

    const u = filas[0];
    const filtro = `usuario=eq.${encodeURIComponent(u.usuario)}`;

    /* Auditoría 2026-12: antes, «cuenta bloqueada» y «cuenta desactivada» se
       contestaban ANTES de revisar la contraseña, y con eso cualquiera sabía
       qué usuarios existen. Ahora una cuenta bloqueada responde lo mismo que
       una contraseña equivocada (y con el mismo tiempo), sin evaluar la
       contraseña: si la evaluara y contestara distinto al acertar, el bloqueo
       dejaría de frenar a quien adivina. */
    if (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
      verifyPassword(String(password), HASH_SEÑUELO);
      await bitacora({ u: user }, 'LOGIN_BLOQUEADO', 'usuarios', 'Intento con la cuenta bloqueada', req);
      return res.status(401).json({ error: GENERICO });
    }

    if (!verifyPassword(password, u.password_hash)) {
      const intentos = (u.intentos_fallidos || 0) + 1;
      const bloqueo = intentos >= MAX_INTENTOS
        ? new Date(Date.now() + BLOQUEO_MIN * 60_000).toISOString()
        : null;
      await sb.update('usuarios', filtro,
        { intentos_fallidos: intentos, bloqueado_hasta: bloqueo });
      await bitacora({ u: user }, 'LOGIN_FALLIDO', 'usuarios', `Intento ${intentos}`, req);
      return res.status(401).json({ error: GENERICO });
    }

    // Que está desactivada sólo se le dice a quien ya demostró la contraseña.
    if (u.activo === false) {
      return res.status(403).json({ error: 'Esta cuenta está desactivada. Contacta al administrador.' });
    }

    // Éxito: limpiar contadores y emitir sesión
    await sb.update('usuarios', filtro, {
      intentos_fallidos: 0,
      bloqueado_hasta: null,
      ultimo_acceso: new Date().toISOString(),
    });

    setSessionCookie(res, signSession({
      usuario: u.usuario, rol: u.rol, nombre: u.nombre, area: areaDe({ a: u.area }) }));
    await bitacora({ u: u.usuario }, 'LOGIN', 'usuarios', 'Acceso concedido', req);

    return res.status(200).json({
      ok: true,
      usuario: u.usuario,
      nombre: u.nombre || u.usuario,
      rol: u.rol,
      area: areaDe({ a: u.area }),
      debe_cambiar_password: !!u.debe_cambiar_password,
    });

  } catch (err) {
    console.error('login:', err);

    // Errores de instalación: decir exactamente qué falta en vez de un
    // «no se pudo procesar» que obliga a adivinar.
    const m = String(err.message || '');
    if (/relation .*usuarios.* does not exist|PGRST205|42P01/i.test(m)) {
      return res.status(503).json({
        error: 'Falta crear las tablas: ejecuta SUPABASE_SEGURIDAD.sql en Supabase.',
        code: 'SIN_TABLAS',
      });
    }
    if (/SESSION_SECRET/.test(m) || /SUPABASE_(URL|SERVICE_ROLE_KEY)/.test(m)) {
      return res.status(503).json({ error: m, code: 'SIN_CONFIG' });
    }
    return res.status(500).json({ error: 'No se pudo procesar el acceso. Revisa /api/diagnostico.' });
  }
}
