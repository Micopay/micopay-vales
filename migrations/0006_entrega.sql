-- Vales de entrega: un producto o servicio que el negocio entrega en persona
-- (una pieza, una consulta, una cita). Es lo que crea el importador de
-- catálogo: al canjear se muestra qué se entrega, sin pedir nada más.
--
-- La API lo expone como servicio "entrega". En la base se guarda como esta
-- columna para no reconstruir la tabla (el CHECK de `servicio` no se puede
-- cambiar con ALTER TABLE).
ALTER TABLE plantillas ADD COLUMN entrega INTEGER NOT NULL DEFAULT 0 CHECK (entrega IN (0, 1));
