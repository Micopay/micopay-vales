// Catálogo FICTICIO de refacciones para la demo (E8). Ningún dato es real:
// piezas, números de parte, proveedores y precios son de ejemplo.

interface Refaccion {
  pieza: string;
  vehiculos: string[];
  numeroParte: string;
  claves: string[];
  proveedores: { nombre: string; precio: number }[];
}

const CATALOGO: Refaccion[] = [
  {
    pieza: "Balatas delanteras",
    vehiculos: ["Nissan Tsuru 2004-2017"],
    numeroParte: "MV-BD-0417",
    claves: ["balata", "balatas", "freno", "frenos", "tsuru"],
    proveedores: [
      { nombre: "Refaccionaria Ejemplo Norte", precio: 389 },
      { nombre: "Autopartes Demo Centro", precio: 412 },
      { nombre: "Distribuidora Ficticia Sur", precio: 365 },
    ],
  },
  {
    pieza: "Bomba de agua",
    vehiculos: ["Volkswagen Jetta A4 2.0 1999-2015"],
    numeroParte: "MV-BA-2015",
    claves: ["bomba", "agua", "jetta", "anticongelante"],
    proveedores: [
      { nombre: "Autopartes Demo Centro", precio: 1150 },
      { nombre: "Refaccionaria Ejemplo Norte", precio: 1089 },
    ],
  },
  {
    pieza: "Filtro de aceite",
    vehiculos: ["Chevrolet Aveo 2008-2017", "Chevrolet Sonic 2012-2016"],
    numeroParte: "MV-FA-0817",
    claves: ["filtro", "aceite", "aveo", "sonic"],
    proveedores: [
      { nombre: "Distribuidora Ficticia Sur", precio: 98 },
      { nombre: "Autopartes Demo Centro", precio: 115 },
    ],
  },
  {
    pieza: "Amortiguadores traseros (par)",
    vehiculos: ["Nissan Versa 2012-2019"],
    numeroParte: "MV-AT-1219",
    claves: ["amortiguador", "amortiguadores", "suspension", "versa"],
    proveedores: [
      { nombre: "Refaccionaria Ejemplo Norte", precio: 1890 },
      { nombre: "Distribuidora Ficticia Sur", precio: 1795 },
    ],
  },
  {
    pieza: "Bujías de iridio (juego de 4)",
    vehiculos: ["Honda Civic 1.8 2006-2015"],
    numeroParte: "MV-BI-0615",
    claves: ["bujia", "bujias", "encendido", "civic"],
    proveedores: [
      { nombre: "Autopartes Demo Centro", precio: 720 },
      { nombre: "Refaccionaria Ejemplo Norte", precio: 760 },
    ],
  },
  {
    pieza: "Banda de distribución con tensor",
    vehiculos: ["Ford Fiesta 1.6 2011-2019"],
    numeroParte: "MV-BD-1119",
    claves: ["banda", "distribucion", "tensor", "fiesta"],
    proveedores: [
      { nombre: "Distribuidora Ficticia Sur", precio: 1340 },
      { nombre: "Autopartes Demo Centro", precio: 1420 },
    ],
  },
  {
    pieza: "Batería 12 V 45 Ah",
    vehiculos: ["Nissan Tsuru", "Chevrolet Aveo", "Volkswagen Pointer"],
    numeroParte: "MV-BT-1245",
    claves: ["bateria", "acumulador", "arranque"],
    proveedores: [
      { nombre: "Refaccionaria Ejemplo Norte", precio: 2150 },
      { nombre: "Distribuidora Ficticia Sur", precio: 2090 },
    ],
  },
  {
    pieza: "Radiador",
    vehiculos: ["Volkswagen Pointer 2000-2010"],
    numeroParte: "MV-RA-0010",
    claves: ["radiador", "pointer", "calentamiento", "enfriamiento"],
    proveedores: [{ nombre: "Autopartes Demo Centro", precio: 1980 }],
  },
];

function normalizar(texto: string): string[] {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export interface RespuestaCatalogo {
  consulta: string;
  aviso: string;
  resultados: Omit<Refaccion, "claves">[];
}

export function buscarEnCatalogo(consulta: string): RespuestaCatalogo {
  const palabras = new Set(normalizar(consulta));
  const resultados = CATALOGO.map((r) => ({ r, puntos: r.claves.filter((c) => palabras.has(c)).length }))
    .filter(({ puntos }) => puntos > 0)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, 3)
    .map(({ r: { claves: _claves, ...resto } }) => resto);
  return { consulta, aviso: "Catálogo ficticio para demostración.", resultados };
}
