export const absenceTone = (pct: number) =>
  pct >= 20 ? "bg-red-100 text-red-800"
  : pct >= 15 ? "bg-orange-100 text-orange-800"
  : pct >= 10 ? "bg-yellow-100 text-yellow-800"
  : "bg-green-100 text-green-800";

/**
 * Percentual de ausência sobre as aulas efetivamente dadas na matéria.
 * Usar a carga total distorcia o número no começo do semestre (2 faltas em
 * 24 aulas apareciam como 2% em vez de 8%).
 */
export const absencePercent = (missed: number, givenLessons: number) =>
  givenLessons > 0 ? Math.round((missed / givenLessons) * 100) : 0;
