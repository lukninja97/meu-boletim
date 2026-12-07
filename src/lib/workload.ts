export const LESSON_MINUTES = 45;
export const lessonsFromHours = (hours: number) => Math.round((hours * 60) / LESSON_MINUTES);

/**
 * Aulas esperadas da matéria no semestre. A carga do vínculo (semestre) manda;
 * quando ela não existe, vale o total da matéria.
 */
export const semesterLessons = (
  linkHours: number | null | undefined,
  subjectLessons: number | null | undefined
) => (linkHours != null ? lessonsFromHours(linkHours) : subjectLessons ?? null);
