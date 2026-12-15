-- Llave de canje por negocio.
--
-- Una plantilla es de "autoservicio" (el servicio lo entrega un sistema en el
-- mismo instante del canje, como el catálogo o SofIA) o la canjea "negocio"
-- (lo entrega una persona; solo una llave de ese negocio puede marcar el vale
-- como usado). De cada llave se guarda solo su huella, como con los vales.

CREATE TABLE negocios (
  id        TEXT PRIMARY KEY,
  nombre    TEXT    NOT NULL,
  creado_en INTEGER NOT NULL
);

CREATE TABLE llaves (
  huella      TEXT PRIMARY KEY,
  negocio_id  TEXT    NOT NULL REFERENCES negocios (id),
  nombre      TEXT    NOT NULL,
  creada_en   INTEGER NOT NULL,
  revocada_en INTEGER
);
CREATE INDEX llaves_por_negocio ON llaves (negocio_id);

ALTER TABLE plantillas ADD COLUMN canje TEXT NOT NULL DEFAULT 'autoservicio' CHECK (canje IN ('autoservicio', 'negocio'));
ALTER TABLE plantillas ADD COLUMN negocio_id TEXT REFERENCES negocios (id);

-- Con qué llave se hizo cada canje (NULL en autoservicio): es la auditoría.
ALTER TABLE usados ADD COLUMN llave_huella TEXT REFERENCES llaves (huella);
