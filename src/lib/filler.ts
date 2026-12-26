/**
 * Words that carry no distinctiveness in a brand name in Mexico. They are skipped when two
 * names are compared: "La Gracia de Sotero" and "Gracia Sotero" are the same name.
 */
export const FILLER_WORDS = [
  'de', 'del', 'la', 'las', 'el', 'los', 'lo', 'y', 'e', 'en', 'a', 'al', 'con', 'por', 'para', 'mi', 'tu', 'su', 'un', 'una',
  'the', 'of', 'and', 'by', 'for',
  'sa', 'cv', 'mx',
];
