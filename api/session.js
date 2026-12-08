// ═══════════════════════════════════════════════════════════════════════════════
//  api/session.js — Estado de la sesión actual (GET) y cierre de sesión (DELETE)
// ═══════════════════════════════════════════════════════════════════════════════

import { getSession, clearSessionCookie } from './_lib/auth.js';
import { areaDe, ETIQUETA_AREA } from './_lib/areas.js';
import { baseHeaders, sesionVigente, revocarSesiones, mismoOrigen } from './_lib/guard.js';
import { bitacora } from './_lib/sb.js';

export default async function handler(req, res) {
  baseHeaders(res);

  if (req.method === 'DELETE' || req.method === 'POST') {
    const s = getSession(req);
    clearSessionCookie(res);
    /* Borrar la cookie del navegador no basta: una copia de ella seguiría
       valiendo hasta vencer. Se revoca en la base (auditoría 2026-12). Sólo
       desde el propio portal, para que otra página no pueda cerrar sesiones. */
    if (s && mismoOrigen(req)) {
      await revocarSesiones(s.u);
      await bitacora(s, 'LOGOUT', 'usuarios', 'Cierre de sesión', req);
    }
    return res.status(200).json({ ok: true });
  }

  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' });

  let s;
  try { s = await sesionVigente(req); }
  catch (e) {
    console.error('session:', e.message);
    return res.status(503).json({ autenticado: false, error: 'No se pudo validar la sesión.' });
  }
  if (!s) { clearSessionCookie(res); return res.status(401).json({ autenticado: false }); }

  return res.status(200).json({
    autenticado: true,
    usuario: s.u,
    nombre: s.n,
    rol: s.r,
    area: areaDe(s),
    areaNombre: ETIQUETA_AREA[areaDe(s)],
    expira: s.exp,
  });
}
