export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      attendance: {
        Row: {
          attendance_date: string
          class_subject_id: string
          created_at: string | null
          id: string
          missed_classes: number
          present: boolean
          status: string
          student_id: string
          total_classes: number
        }
        Insert: {
          attendance_date: string
          class_subject_id: string
          created_at?: string | null
          id?: string
          missed_classes?: number
          present?: boolean
          status?: string
          student_id: string
          total_classes?: number
        }
        Update: {
          attendance_date?: string
          class_subject_id?: string
          created_at?: string | null
          id?: string
          missed_classes?: number
          present?: boolean
          status?: string
          student_id?: string
          total_classes?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_class_subject_id_fkey"
            columns: ["class_subject_id"]
            isOneToOne: false
            referencedRelation: "class_subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_reports: {
        Row: {
          absence_pct: number
          band: "alerta_10" | "alerta_15" | "alerta_20" | "alerta_25"
          class_id: string
          class_subject_id: string | null
          class_subject_ids: string[]
          content: Json
          content_hash: string
          created_at: string
          id: string
          issued_at: string
          issued_by: string | null
          missed_lessons: number
          reference_lessons: number
          report_type: "controle_frequencia" | "acompanhamento_pedagogico"
          semester_number: number
          snapshot: Json
          status: "emitido" | "assinado_parcial" | "assinado" | "cancelado"
          student_id: string
          supersedes_report_id: string | null
          updated_at: string
        }
        Insert: {
          absence_pct: number
          band: "alerta_10" | "alerta_15" | "alerta_20" | "alerta_25"
          class_id: string
          class_subject_id?: string | null
          class_subject_ids?: string[]
          content?: Json
          content_hash: string
          created_at?: string
          id?: string
          issued_at?: string
          issued_by?: string | null
          missed_lessons?: number
          reference_lessons?: number
          report_type: "controle_frequencia" | "acompanhamento_pedagogico"
          semester_number: number
          snapshot: Json
          status?: "emitido" | "assinado_parcial" | "assinado" | "cancelado"
          student_id: string
          supersedes_report_id?: string | null
          updated_at?: string
        }
        Update: {
          absence_pct?: number
          band?: "alerta_10" | "alerta_15" | "alerta_20" | "alerta_25"
          class_id?: string
          class_subject_id?: string | null
          class_subject_ids?: string[]
          content?: Json
          content_hash?: string
          created_at?: string
          id?: string
          issued_at?: string
          issued_by?: string | null
          missed_lessons?: number
          reference_lessons?: number
          report_type?: "controle_frequencia" | "acompanhamento_pedagogico"
          semester_number?: number
          snapshot?: Json
          status?: "emitido" | "assinado_parcial" | "assinado" | "cancelado"
          student_id?: string
          supersedes_report_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_reports_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_reports_class_subject_id_fkey"
            columns: ["class_subject_id"]
            isOneToOne: false
            referencedRelation: "class_subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_reports_supersedes_report_id_fkey"
            columns: ["supersedes_report_id"]
            isOneToOne: false
            referencedRelation: "attendance_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      report_signatures: {
        Row: {
          content_hash: string
          id: string
          method: "login" | "canvas"
          report_id: string
          role: "aluno" | "docente" | "coordenador"
          signature: string | null
          signed_at: string
          signer_name: string
          signer_user_id: string | null
          verification_code: string
        }
        Insert: {
          content_hash: string
          id?: string
          method?: "login" | "canvas"
          report_id: string
          role: "aluno" | "docente" | "coordenador"
          signature?: string | null
          signed_at?: string
          signer_name: string
          signer_user_id?: string | null
          verification_code: string
        }
        Update: {
          content_hash?: string
          id?: string
          method?: "login" | "canvas"
          report_id?: string
          role?: "aluno" | "docente"
          signature?: string | null
          signed_at?: string
          signer_name?: string
          signer_user_id?: string | null
          verification_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_signatures_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "attendance_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      capability_criteria: {
        Row: {
          capability_id: string
          created_at: string | null
          description: string
          id: string
          kind: "desejavel" | "critico"
          position: number
        }
        Insert: {
          capability_id: string
          created_at?: string | null
          description: string
          id?: string
          kind: "desejavel" | "critico"
          position: number
        }
        Update: {
          capability_id?: string
          created_at?: string | null
          description?: string
          id?: string
          kind?: "desejavel" | "critico"
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "capability_criteria_capability_id_fkey"
            columns: ["capability_id"]
            isOneToOne: false
            referencedRelation: "subject_capabilities"
            referencedColumns: ["id"]
          },
        ]
      }
      class_schedules: {
        Row: {
          class_id: string
          created_at: string | null
          day_of_week: number
          id: string
          lessons_count: number
          order_index: number
          semester_number: number | null
          subject_id: string
        }
        Insert: {
          class_id: string
          created_at?: string | null
          day_of_week: number
          id?: string
          lessons_count?: number
          order_index?: number
          semester_number?: number | null
          subject_id: string
        }
        Update: {
          class_id?: string
          created_at?: string | null
          day_of_week?: number
          id?: string
          lessons_count?: number
          order_index?: number
          semester_number?: number | null
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_schedules_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_schedules_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      class_semesters: {
        Row: {
          class_id: string
          closed_at: string | null
          created_at: string | null
          id: string
          semester_number: number
          status: string
        }
        Insert: {
          class_id: string
          closed_at?: string | null
          created_at?: string | null
          id?: string
          semester_number: number
          status?: string
        }
        Update: {
          class_id?: string
          closed_at?: string | null
          created_at?: string | null
          id?: string
          semester_number?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_semesters_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      class_subjects: {
        Row: {
          class_id: string
          created_at: string | null
          id: string
          semester_number: number | null
          subject_id: string
          teacher_id: string | null
          workload_hours: number | null
        }
        Insert: {
          class_id: string
          created_at?: string | null
          id?: string
          semester_number?: number | null
          subject_id: string
          teacher_id?: string | null
          workload_hours?: number | null
        }
        Update: {
          class_id?: string
          created_at?: string | null
          id?: string
          semester_number?: number | null
          subject_id?: string
          teacher_id?: string | null
          workload_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "class_subjects_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_subjects_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      classes: {
        Row: {
          city: string | null
          course: string | null
          course_id: string | null
          created_at: string | null
          id: string
          name: string
          semester: number
          teacher_id: string | null
          updated_at: string | null
          year: number
        }
        Insert: {
          city?: string | null
          course?: string | null
          course_id?: string | null
          created_at?: string | null
          id?: string
          name: string
          semester: number
          teacher_id?: string | null
          updated_at?: string | null
          year: number
        }
        Update: {
          city?: string | null
          course?: string | null
          course_id?: string | null
          created_at?: string | null
          id?: string
          name?: string
          semester?: number
          teacher_id?: string | null
          updated_at?: string | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "classes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_plan_imports: {
        Row: {
          course_id: string
          created_at: string | null
          file_hash: string | null
          file_name: string
          id: string
          imported_by: string | null
          ucs_count: number
          warnings: Json
        }
        Insert: {
          course_id: string
          created_at?: string | null
          file_hash?: string | null
          file_name: string
          id?: string
          imported_by?: string | null
          ucs_count?: number
          warnings?: Json
        }
        Update: {
          course_id?: string
          created_at?: string | null
          file_hash?: string | null
          file_name?: string
          id?: string
          imported_by?: string | null
          ucs_count?: number
          warnings?: Json
        }
        Relationships: [
          {
            foreignKeyName: "course_plan_imports_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_subjects: {
        Row: {
          course_id: string
          created_at: string | null
          id: string
          semester_number: number
          subject_id: string
          workload_hours: number | null
        }
        Insert: {
          course_id: string
          created_at?: string | null
          id?: string
          semester_number: number
          subject_id: string
          workload_hours?: number | null
        }
        Update: {
          course_id?: string
          created_at?: string | null
          id?: string
          semester_number?: number
          subject_id?: string
          workload_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "course_subjects_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_subjects_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          code: string
          created_at: string | null
          eixo_tecnologico: string | null
          habilitation: string | null
          id: string
          name: string
          total_hours: number | null
          total_semesters: number
        }
        Insert: {
          code: string
          created_at?: string | null
          eixo_tecnologico?: string | null
          habilitation?: string | null
          id?: string
          name: string
          total_hours?: number | null
          total_semesters?: number
        }
        Update: {
          code?: string
          created_at?: string | null
          eixo_tecnologico?: string | null
          habilitation?: string | null
          id?: string
          name?: string
          total_hours?: number | null
          total_semesters?: number
        }
        Relationships: []
      }
      criterion_assessments: {
        Row: {
          assessed_at: string
          assessed_by: string | null
          class_subject_id: string
          criterion_id: string
          id: string
          met: boolean
          student_id: string
        }
        Insert: {
          assessed_at?: string
          assessed_by?: string | null
          class_subject_id: string
          criterion_id: string
          id?: string
          met?: boolean
          student_id: string
        }
        Update: {
          assessed_at?: string
          assessed_by?: string | null
          class_subject_id?: string
          criterion_id?: string
          id?: string
          met?: boolean
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "criterion_assessments_class_subject_id_fkey"
            columns: ["class_subject_id"]
            isOneToOne: false
            referencedRelation: "class_subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "criterion_assessments_criterion_id_fkey"
            columns: ["criterion_id"]
            isOneToOne: false
            referencedRelation: "capability_criteria"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          class_id: string
          enrollment_date: string | null
          id: string
          roll_number: number | null
          status: string | null
          student_id: string
        }
        Insert: {
          class_id: string
          enrollment_date?: string | null
          id?: string
          roll_number?: number | null
          status?: string | null
          student_id: string
        }
        Update: {
          class_id?: string
          enrollment_date?: string | null
          id?: string
          roll_number?: number | null
          status?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      grades: {
        Row: {
          class_subject_id: string
          created_at: string | null
          grade_value: number
          id: string
          observations: string | null
          student_id: string
          updated_at: string | null
        }
        Insert: {
          class_subject_id: string
          created_at?: string | null
          grade_value: number
          id?: string
          observations?: string | null
          student_id: string
          updated_at?: string | null
        }
        Update: {
          class_subject_id?: string
          created_at?: string | null
          grade_value?: number
          id?: string
          observations?: string | null
          student_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "grades_class_subject_id_fkey"
            columns: ["class_subject_id"]
            isOneToOne: false
            referencedRelation: "class_subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string | null
          full_name: string
          id: string
          updated_at: string | null
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string | null
          full_name: string
          id: string
          updated_at?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string | null
          full_name?: string
          id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      subject_capabilities: {
        Row: {
          created_at: string | null
          description: string
          id: string
          kind: "basica" | "tecnica" | "socioemocional"
          position: number
          subject_id: string
        }
        Insert: {
          created_at?: string | null
          description: string
          id?: string
          kind: "basica" | "tecnica" | "socioemocional"
          position: number
          subject_id: string
        }
        Update: {
          created_at?: string | null
          description?: string
          id?: string
          kind?: "basica" | "tecnica" | "socioemocional"
          position?: number
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subject_capabilities_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capability_criteria_capability_id_fkey"
            columns: ["id"]
            isOneToOne: false
            referencedRelation: "capability_criteria"
            referencedColumns: ["capability_id"]
          },
        ]
      }
      subject_grade_levels: {
        Row: {
          created_at: string
          critical_max: number | null
          critical_min: number
          critical_mode: string
          description: string
          desirable_max: number | null
          desirable_min: number
          desirable_mode: string
          grade: number
          id: string
          level: number
          subject_id: string
        }
        Insert: {
          created_at?: string
          critical_max?: number | null
          critical_min?: number
          critical_mode?: string
          description?: string
          desirable_max?: number | null
          desirable_min?: number
          desirable_mode?: string
          grade: number
          id?: string
          level: number
          subject_id: string
        }
        Update: {
          created_at?: string
          critical_max?: number | null
          critical_min?: number
          critical_mode?: string
          description?: string
          desirable_max?: number | null
          desirable_min?: number
          desirable_mode?: string
          grade?: number
          id?: string
          level?: number
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subject_grade_levels_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      subjects: {
        Row: {
          code: string
          created_at: string | null
          description: string | null
          id: string
          min_desirable_percent: number
          name: string
          total_lessons: number | null
          workload_hours: number | null
        }
        Insert: {
          code: string
          created_at?: string | null
          description?: string | null
          id?: string
          min_desirable_percent?: number
          name: string
          total_lessons?: number | null
          workload_hours?: number | null
        }
        Update: {
          code?: string
          created_at?: string | null
          description?: string | null
          id?: string
          min_desirable_percent?: number
          name?: string
          total_lessons?: number | null
          workload_hours?: number | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      subject_criteria_status: {
        Row: {
          capabilities: number
          criteria: number
          pending: number
          subject_id: string
        }
        Relationships: []
      }
    }
    Functions: {
      class_criteria_summary: {
        Args: {
          p_class_subject_id: string
        }
        Returns: {
          student_id: string
          full_name: string
          roll_number: number | null
          capabilities_total: number
          capabilities_attained: number
          criteria_total: number
          criteria_met: number
          critical_total: number
          critical_met: number
          desirable_total: number
          desirable_met: number
          assessed: boolean
          performance_level: number | null
          grade: number
        }[]
      }
      class_criteria_matrix: {
        Args: {
          p_class_subject_id: string
        }
        Returns: {
          capability_id: string
          capability_kind: string
          capability_position: number
          capability_description: string
          criterion_id: string
          criterion_kind: string
          criterion_position: number
          criterion_description: string
          student_id: string
          met: boolean
          assessed: boolean
        }[]
      }
      generate_grades_from_criteria: {
        Args: {
          p_class_subject_id: string
        }
        Returns: Json
      }
      save_class_criterion_assessments: {
        Args: {
          p_class_subject_id: string
          p_rows: Json
        }
        Returns: Json
      }
      save_criterion_assessments: {
        Args: {
          p_class_subject_id: string
          p_student_id: string
          p_met_criterion_ids: string[]
        }
        Returns: Json
      }
      save_subject_criteria: {
        Args: {
          p_subject_id: string
          p_capabilities: Json
          p_criteria: Json
          p_removed_capabilities: Json
          p_removed_criteria: Json
        }
        Returns: Json
      }
      student_capability_status: {
        Args: {
          p_class_subject_id: string
        }
        Returns: {
          student_id: string
          capability_id: string
          kind: string
          capability_position: number
          description: string
          critical_total: number
          critical_met: number
          desirable_total: number
          desirable_met: number
          attained: boolean
        }[]
      }
      student_criteria_detail: {
        Args: {
          p_class_subject_id: string
          p_student_id: string
        }
        Returns: {
          capability_id: string
          capability_kind: string
          capability_position: number
          capability_description: string
          criterion_id: string
          criterion_kind: string
          criterion_position: number
          criterion_description: string
          met: boolean
          assessed: boolean
          capability_attained: boolean
          min_desirable_percent: number
        }[]
      }
      student_grade_result: {
        Args: {
          p_class_subject_id: string
          p_student_id: string
        }
        Returns: {
          performance_level: number | null
          grade: number
          capabilities_total: number
          capabilities_attained: number
          criteria_total: number
          criteria_met: number
          critical_total: number
          critical_met: number
          desirable_total: number
          desirable_met: number
        }[]
      }
      resolve_grade_level: {
        Args: {
          p_subject_id: string
          p_critical_met: number
          p_critical_total: number
          p_desirable_met: number
          p_desirable_total: number
        }
        Returns: {
          performance_level: number
          grade: number
          description: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      attendance_dates: {
        Args: {
          p_class_id: string
        }
        Returns: {
          attendance_date: string
        }[]
      }
      class_taught_lessons: {
        Args: {
          p_class_id: string
        }
        Returns: {
          class_subject_id: string
          taught_lessons: number
        }[]
      }
      class_attendance_report: {
        Args: {
          p_class_id: string
          p_semester_number: number
        }
        Returns: {
          student_id: string
          student_name: string
          roll_number: number | null
          class_subject_id: string
          subject_code: string
          subject_name: string
          reference_lessons: number
          missed_lessons: number
          absence_pct: number | string
        }[]
      }
      create_attendance_report: {
        Args: {
          p_class_id: string
          p_student_id: string
          p_semester_number: number
          p_report_type: string
          p_class_subject_ids: string[]
          p_content?: Json
        }
        Returns: Json
      }
      sign_attendance_report: {
        Args: {
          p_report_id: string
          p_role: string
        }
        Returns: Json
      }
      cancel_attendance_report: {
        Args: {
          p_report_id: string
        }
        Returns: Json
      }
      student_attendance_days: {
        Args: {
          p_class_id: string
          p_student_id: string
          p_semester_number: number
        }
        Returns: {
          class_subject_id: string
          attendance_date: string
          missed_classes: number
        }[]
      }
      class_missed_by_student: {
        Args: {
          p_class_id: string
        }
        Returns: {
          class_subject_id: string
          student_id: string
          missed_classes: number
        }[]
      }
      close_semester: {
        Args: {
          p_class_id: string
        }
        Returns: Json
      }
      import_course_plan: {
        Args: {
          p_course_id: string
          p_options?: Json
          p_payload: Json
        }
        Returns: Json
      }
      reopen_semester: {
        Args: {
          p_class_id: string
          p_semester?: number
        }
        Returns: Json
      }
      workload_lessons: {
        Args: {
          p_hours: number
        }
        Returns: number
      }
    }
    Enums: {
      app_role: "professor" | "aluno" | "coordenador"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["professor", "aluno", "coordenador"],
    },
  },
} as const
