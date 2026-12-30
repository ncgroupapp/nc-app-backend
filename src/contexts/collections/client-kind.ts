export type ClientKind = "publico" | "privado";

/** Public bodies: by name, or by the RUT prefix the state agencies use */
const PUBLIC_NAME =
  /\b(INTENDENCIA|MINISTERIO|DIRECCION NACIONAL|ADMINISTRACION NACIONAL|ASSE|HOSPITAL|UTE|ANCAP|OSE|ANTEL|JUNTA|BOMBEROS|INSTITUTO NACIONAL|UNIVERSIDAD DE LA REPUBLICA|PODER|MUNICIPIO|ARMADA|EJERCITO|FUERZA AEREA|POLICIA|BANCO DE LA REPUBLICA|BANCO DE PREVISION|BANCO DE SEGUROS|INAU|INISA|CORREO|PRESIDENCIA|PARLAMENTO|FISCALIA)\b/;

export function clientKind(name: string | null, rut: string | null): ClientKind {
  const plain = (name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  if (PUBLIC_NAME.test(plain)) return "publico";
  if (rut && /^21\d{10}$/.test(rut.replace(/\D/g, ""))) return "publico";
  return "privado";
}
