-- Plantilla de la demo (E8): catálogo ficticio de refacciones, 2 vales por pedido.
INSERT INTO plantillas (id, nombre, incluye, precio_centavos, vales_por_pedido, vigencia_dias, servicio, esquema, activa, creada_en)
VALUES (
  'consulta-refacciones',
  'Consulta al catálogo de refacciones',
  'Cada vale da una consulta al catálogo: pieza, número de parte y proveedores.',
  1,
  2,
  30,
  'catalogo',
  'v1',
  1,
  1765778400000
);
