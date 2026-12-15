-- Pago simulado junto al pago real.
--
-- En modo real (Pey) el botón "Simular pago" solo existe para plantillas de
-- demostración (permite_simular = 1) o para el administrador. Un pago simulado
-- se registra con transaction_id "SIM…" y el registro de eventos lo muestra
-- como "Pago simulado (sin dinero)".
ALTER TABLE plantillas ADD COLUMN permite_simular INTEGER NOT NULL DEFAULT 0 CHECK (permite_simular IN (0, 1));

-- El catálogo de la demo es ficticio: simularlo no regala nada de valor.
UPDATE plantillas SET permite_simular = 1 WHERE id = 'consulta-refacciones';
