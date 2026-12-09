-- ═════════════════════════════════════════════════════════════════════════════
--  SUPABASE_HERRAMIENTA.sql — Control de herramienta (2026-12)
--
--  CORRER ANTES DE DESPLEGAR. Sin esta tabla el módulo «Control de
--  herramienta» abre pero no puede leer ni guardar nada.
--
--  Un renglón por herramienta a cargo de una persona: concepto y cantidad.
--  Es idempotente: correrlo dos veces no hace nada la segunda.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS herramientas (
  id          bigserial PRIMARY KEY,
  -- El servidor lo fija con la sesión: nadie registra herramienta a nombre de otro.
  usuario     text NOT NULL REFERENCES usuarios(usuario) ON UPDATE CASCADE ON DELETE CASCADE,
  area        text NOT NULL DEFAULT 'ingenieria' CHECK (area IN ('ingenieria', 'servicio')),
  concepto    text NOT NULL CHECK (char_length(btrim(concepto)) BETWEEN 1 AND 200),
  cantidad    integer NOT NULL CHECK (cantidad BETWEEN 1 AND 100000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS herramientas_usuario_idx ON herramientas (usuario, concepto);

-- Igual que el resto: sólo entra el servidor (service_role) a través de /api/db.
ALTER TABLE herramientas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON herramientas FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
