-- MicoPay Vales: esquema inicial (docs/DISEÑO.md).
-- Tiempos en milisegundos desde 1970 (UTC). Importes en centavos.

CREATE TABLE plantillas (
  id               TEXT PRIMARY KEY,
  nombre           TEXT    NOT NULL,
  incluye          TEXT    NOT NULL,
  precio_centavos  INTEGER NOT NULL CHECK (precio_centavos > 0),
  vales_por_pedido INTEGER NOT NULL CHECK (vales_por_pedido BETWEEN 1 AND 20),
  vigencia_dias    INTEGER NOT NULL CHECK (vigencia_dias BETWEEN 1 AND 365),
  servicio         TEXT    NOT NULL CHECK (servicio IN ('catalogo', 'sofia')),
  esquema          TEXT    NOT NULL DEFAULT 'v1' CHECK (esquema IN ('v1')),
  activa           INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  creada_en        INTEGER NOT NULL
);

-- Un pedido nace "creando" junto con sus vales pendientes; pasa a "pendiente"
-- cuando Pey devuelve el QR y a "pagado" solo desde el webhook.
CREATE TABLE pedidos (
  id               TEXT PRIMARY KEY,
  plantilla_id     TEXT    NOT NULL REFERENCES plantillas (id),
  importe_centavos INTEGER NOT NULL,
  num_ref          TEXT    NOT NULL UNIQUE,
  codi_qr_id       TEXT    UNIQUE,
  estado           TEXT    NOT NULL CHECK (estado IN ('creando', 'pendiente', 'pagado', 'fallido')),
  creado_en        INTEGER NOT NULL,
  qr_vence_en      INTEGER,
  pagado_en        INTEGER
);

-- Cada pago que avisa Pey, aplicado o no. Un QR puede recibir varios pagos:
-- solo uno por pedido puede quedar aplicado (índice parcial).
CREATE TABLE pagos (
  transaction_id   TEXT PRIMARY KEY,
  codi_qr_id       TEXT    NOT NULL,
  pedido_id        TEXT    REFERENCES pedidos (id),
  importe_centavos INTEGER NOT NULL,
  bank_account_id  TEXT,
  aplicado         INTEGER NOT NULL CHECK (aplicado IN (0, 1)),
  motivo           TEXT    NOT NULL,
  pagado_en        INTEGER,
  recibido_en      INTEGER NOT NULL,
  crudo            TEXT    NOT NULL
);
CREATE UNIQUE INDEX pagos_un_aplicado_por_pedido ON pagos (pedido_id) WHERE aplicado = 1;

-- El vale se guarda solo por su compromiso (huella del secreto). El secreto
-- nunca se guarda. `esquema` y `lote` preparan el canje con prueba ZK (docs/DISEÑO.md, sección 6).
CREATE TABLE vales (
  id          TEXT PRIMARY KEY,
  pedido_id   TEXT    NOT NULL REFERENCES pedidos (id),
  unidad      INTEGER NOT NULL,
  compromiso  TEXT    NOT NULL UNIQUE,
  esquema     TEXT    NOT NULL,
  lote        TEXT    NOT NULL,
  estado      TEXT    NOT NULL CHECK (estado IN ('pendiente', 'activo')),
  activado_en INTEGER,
  vence_en    INTEGER,
  UNIQUE (pedido_id, unidad)
);
CREATE INDEX vales_por_lote ON vales (lote);

-- La marca de "ya usado" va aparte del vale: el nullifier es único.
-- `operacion_id` permite reanudar un canje sin gastar otro vale.
CREATE TABLE usados (
  nullifier    TEXT PRIMARY KEY,
  vale_id      TEXT    NOT NULL UNIQUE REFERENCES vales (id),
  operacion_id TEXT    NOT NULL UNIQUE,
  resultado    TEXT    NOT NULL,
  usado_en     INTEGER NOT NULL
);

CREATE TABLE webhook_eventos (
  webhook_id  TEXT PRIMARY KEY,
  tipo        TEXT    NOT NULL,
  recibido_en INTEGER NOT NULL,
  resultado   TEXT    NOT NULL
);
