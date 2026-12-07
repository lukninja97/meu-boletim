import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { lessonsFromHours } from "@/lib/workload";

/** Tipos do contrato JSON do importador de plano de curso (ver docs/importar-plano-de-curso.md). */

export type CapabilityKind = "basica" | "tecnica" | "socioemocional";

export interface CoursePlanTarget {
  code: string;
  semester: number;
  hours?: number | null;
}

export interface CoursePlanCapacity {
  kind: CapabilityKind;
  position: number;
  description: string;
}

export interface CoursePlanUnit {
  name: string;
  hours?: number | null;
  module?: string | null;
  targets: CoursePlanTarget[];
  capacities: CoursePlanCapacity[];
}

export interface CoursePlanCourse {
  code?: string;
  name?: string;
  total_hours?: number | null;
  total_semesters?: number | null;
  eixo_tecnologico?: string | null;
  habilitation?: string | null;
}

export interface CoursePlan {
  course?: CoursePlanCourse;
  ucs: CoursePlanUnit[];
}

export interface ImportCoursePlanOptions {
  file_name?: string;
  file_hash?: string;
  replace_capacities?: boolean;
  update_course?: boolean;
}

export interface ImportCoursePlanSummary {
  created: number;
  updated: number;
  linked: number;
  capacities: number;
  warnings: string[];
}

export async function importCoursePlan(
  courseId: string,
  payload: CoursePlan,
  options: ImportCoursePlanOptions = {}
): Promise<ImportCoursePlanSummary> {
  const { data, error } = await supabase.rpc("import_course_plan", {
    p_course_id: courseId,
    p_payload: payload as unknown as Json,
    p_options: {
      replace_capacities: true,
      update_course: false,
      ...options,
    } as unknown as Json,
  });
  if (error) throw error;
  return data as unknown as ImportCoursePlanSummary;
}

/** Aulas do semestre naquela matéria (a mesma regra do fechamento). */
export const targetLessons = (target: CoursePlanTarget, subjectHours?: number | null) =>
  target.hours != null
    ? lessonsFromHours(target.hours)
    : subjectHours != null
      ? lessonsFromHours(subjectHours)
      : null;
