
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "audit_logs": {
                  Row: {
                    "action": string,"actor": string,"after": Json | null,"agent_run_id": string | null,"approval_request_id": string | null,"before": Json | null,"created_at": string,"id": string,"request_id": string | null,"subject_id": string | null,"subject_type": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor": string,"after"?: Json | null,"agent_run_id"?: string | null,"approval_request_id"?: string | null,"before"?: Json | null,"created_at"?: string,"id"?: string,"request_id"?: string | null,"subject_id"?: string | null,"subject_type"?: string | null,"user_id": string
                  }
                  Update: {
                    "action"?: string,"actor"?: string,"after"?: Json | null,"agent_run_id"?: string | null,"approval_request_id"?: string | null,"before"?: Json | null,"created_at"?: string,"id"?: string,"request_id"?: string | null,"subject_id"?: string | null,"subject_type"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"availability_windows": {
                  Row: {
                    "created_at": string,"day_of_week": number,"end_time": string,"id": string,"kind": string,"start_time": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_of_week": number,"end_time": string,"id"?: string,"kind"?: string,"start_time": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"day_of_week"?: number,"end_time"?: string,"id"?: string,"kind"?: string,"start_time"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"deletion_requested_at": string | null,"display_name": string | null,"id": string,"onboarding_completed_at": string | null,"timezone": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deletion_requested_at"?: string | null,"display_name"?: string | null,"id": string,"onboarding_completed_at"?: string | null,"timezone"?: string,"updated_at"?: string,"user_id"?: never
                  }
                  Update: {
                    "created_at"?: string,"deletion_requested_at"?: string | null,"display_name"?: string | null,"id"?: string,"onboarding_completed_at"?: string | null,"timezone"?: string,"updated_at"?: string,"user_id"?: never
                  }
                  Relationships: [
                    
                  ]
                },"user_preferences": {
                  Row: {
                    "autonomy_level": string,"communication_style": string,"created_at": string,"daily_plan_enabled": boolean,"daily_plan_time": string,"email_bounced_at": string | null,"email_notifications": boolean,"max_daily_load_pct": number,"notification_overrides": NonNullable<Json>,"primary_objectives": (string)[],"quiet_hours_end": string,"quiet_hours_start": string,"updated_at": string,"user_id": string,"week_starts_on": number,"weekly_available_minutes": number | null,"weekly_review_dow": number,"weekly_review_time": string,"working_hours_end": string,"working_hours_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "autonomy_level"?: string,"communication_style"?: string,"created_at"?: string,"daily_plan_enabled"?: boolean,"daily_plan_time"?: string,"email_bounced_at"?: string | null,"email_notifications"?: boolean,"max_daily_load_pct"?: number,"notification_overrides"?: NonNullable<Json>,"primary_objectives"?: (string)[],"quiet_hours_end"?: string,"quiet_hours_start"?: string,"updated_at"?: string,"user_id": string,"week_starts_on"?: number,"weekly_available_minutes"?: number | null,"weekly_review_dow"?: number,"weekly_review_time"?: string,"working_hours_end"?: string,"working_hours_start"?: string
                  }
                  Update: {
                    "autonomy_level"?: string,"communication_style"?: string,"created_at"?: string,"daily_plan_enabled"?: boolean,"daily_plan_time"?: string,"email_bounced_at"?: string | null,"email_notifications"?: boolean,"max_daily_load_pct"?: number,"notification_overrides"?: NonNullable<Json>,"primary_objectives"?: (string)[],"quiet_hours_end"?: string,"quiet_hours_start"?: string,"updated_at"?: string,"user_id"?: string,"week_starts_on"?: number,"weekly_available_minutes"?: number | null,"weekly_review_dow"?: number,"weekly_review_time"?: string,"working_hours_end"?: string,"working_hours_start"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "complete_onboarding":
{ Args: { "p_communication_style": string,"p_display_name"?: string,"p_primary_objectives": (string)[],"p_timezone": string,"p_weekly_available_minutes": number,"p_working_days": (number)[],"p_working_hours_end": string,"p_working_hours_start": string }; Returns: {
              "created_at": string,
"deletion_requested_at": string | null,
"display_name": string | null,
"id": string,
"onboarding_completed_at": string | null,
"timezone": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"is_valid_timezone":
{ Args: { "tz": string }; Returns: boolean
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
