-- ═════════════════════════════════════════════════════════════════════════════
--  SUPABASE_SESIONES.sql — Revocación de sesiones (auditoría 2026-12)
--
--  Una cookie emitida ANTES de `sesion_desde` ya no vale. El servidor la llena
--  al cerrar sesión, al cambiar o reiniciar la contraseña y al desactivar una
--  cuenta. Vacía = ninguna revocación pendiente.
--
--  Se puede correr antes o después de desplegar: sin esta columna el portal
--  funciona igual, sólo que cerrar sesión no invalida una copia de la cookie.
--  Es idempotente: correrlo dos veces no hace nada la segunda.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS sesion_desde timestamptz;

-- Para que PostgREST vea la columna nueva sin esperar:
NOTIFY pgrst, 'reload schema';
