/**
 * Which drawing represents a course. The name decides first, so that two courses
 * of the same career do not look alike; then the career, from the letters its code
 * starts with. Anything else gets the general drawing.
 */

// Checked in order against the name without accents, in lower case.
const BY_NAME = [
  [/estadistic|probabilidad/, 'statistics'],
  [/base(s)? de datos|transaccional|inteligencia de negocios|analitica/, 'data'],
  [/\bred(es)?\b|infraestructura|comunicaciones|inteligencia artificial|aprendizaje de maquina/, 'network'],
  [/programacion|algoritmo|software/, 'code'],
  [/calculo|algebra|ecuaciones|matematic/, 'math'],
  [/fisica|mecanica|termodinamica/, 'physics'],
  [/quimica|biologia|laboratorio/, 'lab'],
  [/finan|inversion|contab|econom|costos/, 'money'],
];

const BY_CAREER = {
  MATE: 'math', LMAT: 'math',
  FISI: 'physics',
  ISIS: 'code', DACO: 'data',
  IELE: 'network',
  IIND: 'gears', IMEC: 'gears',
  ICYA: 'bridge', ARQU: 'bridge', GEOC: 'bridge',
  ADMI: 'business', EGLO: 'business',
  ECON: 'money', CONT: 'money',
  IBIO: 'health', MEDI: 'health', ENFE: 'health', ODON: 'health', PSIC: 'health',
  QUIM: 'lab', IQUI: 'lab', BIOL: 'lab', MBIO: 'lab', IALI: 'lab', IAMB: 'lab', LCNA: 'lab',
  DERE: 'law', CPOL: 'law', GPUB: 'law',
  LENG: 'language', LITE: 'language', FILO: 'language', HIST: 'language', ANTR: 'language', LHUM: 'language', LCSO: 'language',
  ARTE: 'art', DISE: 'art', HART: 'art', LART: 'art', MUSI: 'art', NDIG: 'art',
};

export function courseSubject({ name, code } = {}) {
  const plainName = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const byName = BY_NAME.find(([pattern]) => pattern.test(plainName));
  if (byName) return byName[1];
  return BY_CAREER[String(code ?? '').slice(0, 4).toUpperCase()] ?? 'general';
}
