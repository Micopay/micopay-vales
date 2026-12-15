-- Sesiones de servicios que se consumen fuera de MicoPay (WP7: SofIA).
-- Se guardan solo huellas: ni el pase ni el token de sesión viven en la base.
CREATE TABLE sesiones (
  huella          TEXT PRIMARY KEY,             -- SHA-256 del pase
  operacion_id    TEXT    NOT NULL UNIQUE REFERENCES usados (operacion_id),
  servicio        TEXT    NOT NULL,
  estado          TEXT    NOT NULL CHECK (estado IN ('emitida', 'iniciada')),
  creada_en       INTEGER NOT NULL,
  vence_en        INTEGER NOT NULL,             -- plazo para cambiar el pase por una sesión
  iniciada_en     INTEGER,
  sesion_huella   TEXT    UNIQUE,               -- SHA-256 del token de sesión
  sesion_vence_en INTEGER
);
