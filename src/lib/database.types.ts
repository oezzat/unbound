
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
            "agent_actions": {
                  Row: {
                    "action_type": string,"agent_run_id": string,"cost_usd": number,"created_at": string,"id": string,"input": NonNullable<Json>,"latency_ms": number,"output_summary": NonNullable<Json>,"permission_class": string | null,"seq": number,"status": string,"tokens_in": number,"tokens_out": number,"tool_name": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action_type": string,"agent_run_id": string,"cost_usd"?: number,"created_at"?: string,"id"?: string,"input"?: NonNullable<Json>,"latency_ms"?: number,"output_summary"?: NonNullable<Json>,"permission_class"?: string | null,"seq": number,"status": string,"tokens_in"?: number,"tokens_out"?: number,"tool_name"?: string | null,"user_id": string
                  }
                  Update: {
                    "action_type"?: string,"agent_run_id"?: string,"cost_usd"?: number,"created_at"?: string,"id"?: string,"input"?: NonNullable<Json>,"latency_ms"?: number,"output_summary"?: NonNullable<Json>,"permission_class"?: string | null,"seq"?: number,"status"?: string,"tokens_in"?: number,"tokens_out"?: number,"tool_name"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_actions_agent_run_id_user_id_fkey"
      columns: ["agent_run_id","user_id"]
isOneToOne: false
      referencedRelation: "agent_runs"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"agent_runs": {
                  Row: {
                    "agent": string,"budget": NonNullable<Json>,"cancel_requested": boolean,"created_at": string,"criterion_id": string | null,"error": Json | null,"finished_at": string | null,"goal_id": string | null,"id": string,"idempotency_key": string,"model": string | null,"prompt_version": string | null,"provider": string | null,"result": Json | null,"started_at": string | null,"status": string,"task_id": string | null,"trigger": string,"updated_at": string,"usage": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent": string,"budget"?: NonNullable<Json>,"cancel_requested"?: boolean,"created_at"?: string,"criterion_id"?: string | null,"error"?: Json | null,"finished_at"?: string | null,"goal_id"?: string | null,"id"?: string,"idempotency_key": string,"model"?: string | null,"prompt_version"?: string | null,"provider"?: string | null,"result"?: Json | null,"started_at"?: string | null,"status"?: string,"task_id"?: string | null,"trigger": string,"updated_at"?: string,"usage"?: NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "agent"?: string,"budget"?: NonNullable<Json>,"cancel_requested"?: boolean,"created_at"?: string,"criterion_id"?: string | null,"error"?: Json | null,"finished_at"?: string | null,"goal_id"?: string | null,"id"?: string,"idempotency_key"?: string,"model"?: string | null,"prompt_version"?: string | null,"provider"?: string | null,"result"?: Json | null,"started_at"?: string | null,"status"?: string,"task_id"?: string | null,"trigger"?: string,"updated_at"?: string,"usage"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_runs_criterion_id_user_id_fkey"
      columns: ["criterion_id","user_id"]
isOneToOne: false
      referencedRelation: "criteria"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "agent_runs_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "agent_runs_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "agent_runs_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"approval_requests": {
                  Row: {
                    "action_type": string,"agent_run_id": string | null,"created_at": string,"decided_at": string | null,"diff": NonNullable<Json>,"edited_payload": Json | null,"expires_at": string,"id": string,"payload": NonNullable<Json>,"rationale": string | null,"requested_by": string,"risk_level": string,"status": string,"target_id": string,"target_type": string,"target_version": number,"updated_at": string,"user_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "action_type": string,"agent_run_id"?: string | null,"created_at"?: string,"decided_at"?: string | null,"diff"?: NonNullable<Json>,"edited_payload"?: Json | null,"expires_at"?: string,"id"?: string,"payload": NonNullable<Json>,"rationale"?: string | null,"requested_by": string,"risk_level"?: string,"status"?: string,"target_id": string,"target_type": string,"target_version": number,"updated_at"?: string,"user_id": string,"version"?: number
                  }
                  Update: {
                    "action_type"?: string,"agent_run_id"?: string | null,"created_at"?: string,"decided_at"?: string | null,"diff"?: NonNullable<Json>,"edited_payload"?: Json | null,"expires_at"?: string,"id"?: string,"payload"?: NonNullable<Json>,"rationale"?: string | null,"requested_by"?: string,"risk_level"?: string,"status"?: string,"target_id"?: string,"target_type"?: string,"target_version"?: number,"updated_at"?: string,"user_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_requests_agent_run_id_fkey"
      columns: ["agent_run_id"]
isOneToOne: false
      referencedRelation: "agent_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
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
                    {
      foreignKeyName: "audit_logs_agent_run_id_fkey"
      columns: ["agent_run_id"]
isOneToOne: false
      referencedRelation: "agent_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_logs_approval_request_id_fkey"
      columns: ["approval_request_id"]
isOneToOne: false
      referencedRelation: "approval_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"availability_exceptions": {
                  Row: {
                    "created_at": string,"ends_at": string,"id": string,"kind": string,"note": string | null,"starts_at": string,"suppress_accountability": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ends_at": string,"id"?: string,"kind": string,"note"?: string | null,"starts_at": string,"suppress_accountability"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"ends_at"?: string,"id"?: string,"kind"?: string,"note"?: string | null,"starts_at"?: string,"suppress_accountability"?: boolean,"updated_at"?: string,"user_id"?: string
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
                },"check_ins": {
                  Row: {
                    "check_in_type": string,"created_at": string,"goal_id": string | null,"id": string,"options": NonNullable<Json>,"prompt": string,"responded_at": string | null,"response": string | null,"response_note": string | null,"task_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "check_in_type": string,"created_at"?: string,"goal_id"?: string | null,"id"?: string,"options"?: NonNullable<Json>,"prompt": string,"responded_at"?: string | null,"response"?: string | null,"response_note"?: string | null,"task_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "check_in_type"?: string,"created_at"?: string,"goal_id"?: string | null,"id"?: string,"options"?: NonNullable<Json>,"prompt"?: string,"responded_at"?: string | null,"response"?: string | null,"response_note"?: string | null,"task_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "check_ins_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "check_ins_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "check_ins_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"completion_evidence": {
                  Row: {
                    "criterion_id": string,"evidence_type": string,"id": string,"metric_value": number | null,"note": string | null,"storage_path": string | null,"submitted_at": string,"task_artifact_id": string | null,"task_id": string | null,"url": string | null,"url_title": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "criterion_id": string,"evidence_type": string,"id"?: string,"metric_value"?: number | null,"note"?: string | null,"storage_path"?: string | null,"submitted_at"?: string,"task_artifact_id"?: string | null,"task_id"?: string | null,"url"?: string | null,"url_title"?: string | null,"user_id": string
                  }
                  Update: {
                    "criterion_id"?: string,"evidence_type"?: string,"id"?: string,"metric_value"?: number | null,"note"?: string | null,"storage_path"?: string | null,"submitted_at"?: string,"task_artifact_id"?: string | null,"task_id"?: string | null,"url"?: string | null,"url_title"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "completion_evidence_criterion_id_user_id_fkey"
      columns: ["criterion_id","user_id"]
isOneToOne: false
      referencedRelation: "criteria"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "completion_evidence_task_artifact_id_user_id_fkey"
      columns: ["task_artifact_id","user_id"]
isOneToOne: false
      referencedRelation: "task_artifacts"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "completion_evidence_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "completion_evidence_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "created_at": string,"goal_id": string | null,"id": string,"kind": string,"task_id": string | null,"title": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"goal_id"?: string | null,"id"?: string,"kind": string,"task_id"?: string | null,"title"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"goal_id"?: string | null,"id"?: string,"kind"?: string,"task_id"?: string | null,"title"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "conversations_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "conversations_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"criteria": {
                  Row: {
                    "created_at": string,"criterion_type": string,"description": string,"goal_id": string | null,"id": string,"metric_comparator": string | null,"metric_target": number | null,"metric_unit": string | null,"milestone_id": string | null,"required": boolean,"scope": string,"status": string,"task_id": string | null,"updated_at": string,"user_id": string,"verification_method": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"criterion_type"?: string,"description": string,"goal_id"?: string | null,"id"?: string,"metric_comparator"?: string | null,"metric_target"?: number | null,"metric_unit"?: string | null,"milestone_id"?: string | null,"required"?: boolean,"scope": string,"status"?: string,"task_id"?: string | null,"updated_at"?: string,"user_id": string,"verification_method"?: string,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"criterion_type"?: string,"description"?: string,"goal_id"?: string | null,"id"?: string,"metric_comparator"?: string | null,"metric_target"?: number | null,"metric_unit"?: string | null,"milestone_id"?: string | null,"required"?: boolean,"scope"?: string,"status"?: string,"task_id"?: string | null,"updated_at"?: string,"user_id"?: string,"verification_method"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "criteria_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "criteria_milestone_id_user_id_fkey"
      columns: ["milestone_id","user_id"]
isOneToOne: false
      referencedRelation: "milestones"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "criteria_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "criteria_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"goal_intakes": {
                  Row: {
                    "answers": NonNullable<Json>,"approved": Json | null,"approved_at": string | null,"conversation_id": string | null,"created_at": string,"goal_id": string,"id": string,"interpretation": Json | null,"last_error": Json | null,"model": string | null,"original_intent": string,"prompt_version": string | null,"provider": string | null,"revision": number,"rounds": number,"status": string,"updated_at": string,"usage": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"approved"?: Json | null,"approved_at"?: string | null,"conversation_id"?: string | null,"created_at"?: string,"goal_id": string,"id"?: string,"interpretation"?: Json | null,"last_error"?: Json | null,"model"?: string | null,"original_intent": string,"prompt_version"?: string | null,"provider"?: string | null,"revision"?: number,"rounds"?: number,"status"?: string,"updated_at"?: string,"usage"?: NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"approved"?: Json | null,"approved_at"?: string | null,"conversation_id"?: string | null,"created_at"?: string,"goal_id"?: string,"id"?: string,"interpretation"?: Json | null,"last_error"?: Json | null,"model"?: string | null,"original_intent"?: string,"prompt_version"?: string | null,"provider"?: string | null,"revision"?: number,"rounds"?: number,"status"?: string,"updated_at"?: string,"usage"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "goal_intakes_conversation_id_user_id_fkey"
      columns: ["conversation_id","user_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "goal_intakes_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"goals": {
                  Row: {
                    "achieved_at": string | null,"created_at": string,"description": string | null,"desired_outcome": string | null,"id": string,"motivation": string | null,"original_intent": string | null,"priority": number,"source": string,"status": string,"target_date": string | null,"title": string,"updated_at": string,"user_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "achieved_at"?: string | null,"created_at"?: string,"description"?: string | null,"desired_outcome"?: string | null,"id"?: string,"motivation"?: string | null,"original_intent"?: string | null,"priority"?: number,"source"?: string,"status"?: string,"target_date"?: string | null,"title": string,"updated_at"?: string,"user_id": string,"version"?: number
                  }
                  Update: {
                    "achieved_at"?: string | null,"created_at"?: string,"description"?: string | null,"desired_outcome"?: string | null,"id"?: string,"motivation"?: string | null,"original_intent"?: string | null,"priority"?: number,"source"?: string,"status"?: string,"target_date"?: string | null,"title"?: string,"updated_at"?: string,"user_id"?: string,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"integrations": {
                  Row: {
                    "created_at": string,"external_account_id": string,"id": string,"last_error": string | null,"last_synced_at": string | null,"provider": string,"scopes": (string)[],"status": string,"updated_at": string,"user_id": string,"vault_secret_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"external_account_id": string,"id"?: string,"last_error"?: string | null,"last_synced_at"?: string | null,"provider": string,"scopes"?: (string)[],"status"?: string,"updated_at"?: string,"user_id": string,"vault_secret_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"external_account_id"?: string,"id"?: string,"last_error"?: string | null,"last_synced_at"?: string | null,"provider"?: string,"scopes"?: (string)[],"status"?: string,"updated_at"?: string,"user_id"?: string,"vault_secret_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"messages": {
                  Row: {
                    "agent_run_id": string | null,"content": string,"conversation_id": string,"created_at": string,"id": string,"metadata": NonNullable<Json>,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_run_id"?: string | null,"content": string,"conversation_id": string,"created_at"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"role": string,"user_id": string
                  }
                  Update: {
                    "agent_run_id"?: string | null,"content"?: string,"conversation_id"?: string,"created_at"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_agent_run_id_fkey"
      columns: ["agent_run_id"]
isOneToOne: false
      referencedRelation: "agent_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_conversation_id_user_id_fkey"
      columns: ["conversation_id","user_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"milestones": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"description": string | null,"goal_id": string,"id": string,"position": number,"risk": string,"status": string,"target_date": string | null,"target_date_locked": boolean,"title": string,"updated_at": string,"user_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"description"?: string | null,"goal_id": string,"id"?: string,"position"?: number,"risk"?: string,"status"?: string,"target_date"?: string | null,"target_date_locked"?: boolean,"title": string,"updated_at"?: string,"user_id": string,"version"?: number
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"description"?: string | null,"goal_id"?: string,"id"?: string,"position"?: number,"risk"?: string,"status"?: string,"target_date"?: string | null,"target_date_locked"?: boolean,"title"?: string,"updated_at"?: string,"user_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "milestones_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"dedup_key": string,"id": string,"link_path": string | null,"read_at": string | null,"subject_id": string | null,"subject_type": string | null,"title": string,"type": string,"urgency": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"dedup_key": string,"id"?: string,"link_path"?: string | null,"read_at"?: string | null,"subject_id"?: string | null,"subject_type"?: string | null,"title": string,"type": string,"urgency"?: string,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"dedup_key"?: string,"id"?: string,"link_path"?: string | null,"read_at"?: string | null,"subject_id"?: string | null,"subject_type"?: string | null,"title"?: string,"type"?: string,"urgency"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"outbox_events": {
                  Row: {
                    "attempts": number,"created_at": string,"dispatched_at": string | null,"event_name": string,"id": string,"payload": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"dispatched_at"?: string | null,"event_name": string,"id"?: string,"payload": NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"dispatched_at"?: string | null,"event_name"?: string,"id"?: string,"payload"?: NonNullable<Json>,"user_id"?: string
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
                },"schedule_runs": {
                  Row: {
                    "block_count": number,"created_at": string,"duration_ms": number,"engine_version": string,"explanations": NonNullable<Json>,"id": string,"infeasible": NonNullable<Json>,"input_hash": string,"ran_at": string,"report": NonNullable<Json>,"task_count": number,"trigger": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "block_count": number,"created_at"?: string,"duration_ms": number,"engine_version": string,"explanations"?: NonNullable<Json>,"id"?: string,"infeasible"?: NonNullable<Json>,"input_hash": string,"ran_at"?: string,"report": NonNullable<Json>,"task_count": number,"trigger": string,"user_id": string
                  }
                  Update: {
                    "block_count"?: number,"created_at"?: string,"duration_ms"?: number,"engine_version"?: string,"explanations"?: NonNullable<Json>,"id"?: string,"infeasible"?: NonNullable<Json>,"input_hash"?: string,"ran_at"?: string,"report"?: NonNullable<Json>,"task_count"?: number,"trigger"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"task_artifacts": {
                  Row: {
                    "agent_run_id": string | null,"artifact_type": string,"content_md": string,"created_at": string,"data": NonNullable<Json>,"id": string,"status": string,"task_id": string,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_run_id"?: string | null,"artifact_type": string,"content_md"?: string,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: string,"status"?: string,"task_id": string,"title": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "agent_run_id"?: string | null,"artifact_type"?: string,"content_md"?: string,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: string,"status"?: string,"task_id"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_artifacts_agent_run_id_fkey"
      columns: ["agent_run_id"]
isOneToOne: false
      referencedRelation: "agent_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_artifacts_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "task_artifacts_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"task_dependencies": {
                  Row: {
                    "created_at": string,"id": string,"predecessor_id": string,"successor_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"predecessor_id": string,"successor_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"predecessor_id"?: string,"successor_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_dependencies_predecessor_id_user_id_fkey"
      columns: ["predecessor_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "task_dependencies_predecessor_id_user_id_fkey"
      columns: ["predecessor_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "task_dependencies_successor_id_user_id_fkey"
      columns: ["successor_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "task_dependencies_successor_id_user_id_fkey"
      columns: ["successor_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"task_resources": {
                  Row: {
                    "added_by": string,"agent_run_id": string | null,"content": string | null,"created_at": string,"excluded": boolean,"exclusion_reason": string | null,"fetched_at": string | null,"id": string,"resource_type": string,"storage_path": string | null,"task_id": string,"title": string,"updated_at": string,"url": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string,"agent_run_id"?: string | null,"content"?: string | null,"created_at"?: string,"excluded"?: boolean,"exclusion_reason"?: string | null,"fetched_at"?: string | null,"id"?: string,"resource_type": string,"storage_path"?: string | null,"task_id": string,"title": string,"updated_at"?: string,"url"?: string | null,"user_id": string
                  }
                  Update: {
                    "added_by"?: string,"agent_run_id"?: string | null,"content"?: string | null,"created_at"?: string,"excluded"?: boolean,"exclusion_reason"?: string | null,"fetched_at"?: string | null,"id"?: string,"resource_type"?: string,"storage_path"?: string | null,"task_id"?: string,"title"?: string,"updated_at"?: string,"url"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_resources_agent_run_id_fkey"
      columns: ["agent_run_id"]
isOneToOne: false
      referencedRelation: "agent_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_resources_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "task_resources_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"task_schedules": {
                  Row: {
                    "block_type": string,"created_at": string,"ends_at": string,"id": string,"pinned": boolean,"schedule_run_id": string | null,"starts_at": string,"status": string,"task_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "block_type"?: string,"created_at"?: string,"ends_at": string,"id"?: string,"pinned"?: boolean,"schedule_run_id"?: string | null,"starts_at": string,"status"?: string,"task_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "block_type"?: string,"created_at"?: string,"ends_at"?: string,"id"?: string,"pinned"?: boolean,"schedule_run_id"?: string | null,"starts_at"?: string,"status"?: string,"task_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_schedules_schedule_run_id_fkey"
      columns: ["schedule_run_id"]
isOneToOne: false
      referencedRelation: "schedule_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_schedules_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "task_schedules_task_id_user_id_fkey"
      columns: ["task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"tasks": {
                  Row: {
                    "agent_instructions": Json | null,"completed_at": string | null,"created_at": string,"created_by": string,"deferral_count": number,"definition_of_done": string | null,"description": string | null,"desired_outcome": string | null,"due_at": string | null,"due_locked": boolean,"energy": string,"estimated_ai_minutes": number | null,"estimated_human_minutes": number | null,"execution_owner": string,"goal_id": string | null,"id": string,"kind": string,"milestone_id": string | null,"parent_task_id": string | null,"pending_approval_id": string | null,"priority": number,"research_required": boolean,"research_requirements": Json | null,"start_at": string | null,"started_at": string | null,"status": string,"title": string,"updated_at": string,"user_id": string,"version": number,"wait_minutes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_instructions"?: Json | null,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string,"deferral_count"?: number,"definition_of_done"?: string | null,"description"?: string | null,"desired_outcome"?: string | null,"due_at"?: string | null,"due_locked"?: boolean,"energy"?: string,"estimated_ai_minutes"?: number | null,"estimated_human_minutes"?: number | null,"execution_owner"?: string,"goal_id"?: string | null,"id"?: string,"kind"?: string,"milestone_id"?: string | null,"parent_task_id"?: string | null,"pending_approval_id"?: string | null,"priority"?: number,"research_required"?: boolean,"research_requirements"?: Json | null,"start_at"?: string | null,"started_at"?: string | null,"status"?: string,"title": string,"updated_at"?: string,"user_id": string,"version"?: number,"wait_minutes"?: number
                  }
                  Update: {
                    "agent_instructions"?: Json | null,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string,"deferral_count"?: number,"definition_of_done"?: string | null,"description"?: string | null,"desired_outcome"?: string | null,"due_at"?: string | null,"due_locked"?: boolean,"energy"?: string,"estimated_ai_minutes"?: number | null,"estimated_human_minutes"?: number | null,"execution_owner"?: string,"goal_id"?: string | null,"id"?: string,"kind"?: string,"milestone_id"?: string | null,"parent_task_id"?: string | null,"pending_approval_id"?: string | null,"priority"?: number,"research_required"?: boolean,"research_requirements"?: Json | null,"start_at"?: string | null,"started_at"?: string | null,"status"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string,"version"?: number,"wait_minutes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_goal_id_user_id_fkey"
      columns: ["goal_id","user_id"]
isOneToOne: false
      referencedRelation: "goals"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "tasks_milestone_id_user_id_fkey"
      columns: ["milestone_id","user_id"]
isOneToOne: false
      referencedRelation: "milestones"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "tasks_parent_task_id_user_id_fkey"
      columns: ["parent_task_id","user_id"]
isOneToOne: false
      referencedRelation: "task_readiness"
      referencedColumns: ["task_id","user_id"]
    },{
      foreignKeyName: "tasks_parent_task_id_user_id_fkey"
      columns: ["parent_task_id","user_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "tasks_pending_approval_id_user_id_fkey"
      columns: ["pending_approval_id","user_id"]
isOneToOne: false
      referencedRelation: "approval_requests"
      referencedColumns: ["id","user_id"]
    }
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
                },"verifications": {
                  Row: {
                    "agent_run_id": string | null,"created_at": string,"criterion_id": string,"decided_by": string,"evidence_ids": (string)[],"id": string,"kind": string,"overrides_ai": boolean,"rationale": string | null,"user_id": string,"verdict": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_run_id"?: string | null,"created_at"?: string,"criterion_id": string,"decided_by": string,"evidence_ids"?: (string)[],"id"?: string,"kind": string,"overrides_ai"?: boolean,"rationale"?: string | null,"user_id": string,"verdict": string
                  }
                  Update: {
                    "agent_run_id"?: string | null,"created_at"?: string,"criterion_id"?: string,"decided_by"?: string,"evidence_ids"?: (string)[],"id"?: string,"kind"?: string,"overrides_ai"?: boolean,"rationale"?: string | null,"user_id"?: string,"verdict"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "verifications_agent_run_id_fkey"
      columns: ["agent_run_id"]
isOneToOne: false
      referencedRelation: "agent_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "verifications_criterion_id_user_id_fkey"
      columns: ["criterion_id","user_id"]
isOneToOne: false
      referencedRelation: "criteria"
      referencedColumns: ["id","user_id"]
    }
                  ]
                }
          }
          Views: {
            "task_readiness": {
                  Row: {
                    "is_actionable": boolean | null,"is_blocked": boolean | null,"status": string,"task_id": string,"unmet_predecessor_count": number | null,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "apply_schedule_run":
{ Args: { "p_blocks": Json,"p_milestones": Json,"p_now": string,"p_run": Json,"p_task_dues": Json,"p_user_id": string }; Returns: string
                           },
"approve_goal_intake":
{ Args: { "p_approved": Json,"p_criteria": Json,"p_expected_revision": number,"p_goal": Json,"p_intake_id": string }; Returns: {
              "achieved_at": string | null,
"created_at": string,
"description": string | null,
"desired_outcome": string | null,
"id": string,
"motivation": string | null,
"original_intent": string | null,
"priority": number,
"source": string,
"status": string,
"target_date": string | null,
"title": string,
"updated_at": string,
"user_id": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "goals"
        isOneToOne: true
        isSetofReturn: false
      } },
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
"decide_verification":
{ Args: { "p_criterion_id": string,"p_evidence_ids": (string)[],"p_expected_version": number,"p_rationale": string,"p_verdict": string }; Returns: {
              "created_at": string,
"criterion_type": string,
"description": string,
"goal_id": string | null,
"id": string,
"metric_comparator": string | null,
"metric_target": number | null,
"metric_unit": string | null,
"milestone_id": string | null,
"required": boolean,
"scope": string,
"status": string,
"task_id": string | null,
"updated_at": string,
"user_id": string,
"verification_method": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "criteria"
        isOneToOne: true
        isSetofReturn: false
      } },
"goal_outcome_met":
{ Args: { "p_goal_id": string }; Returns: boolean
                           },
"goal_transition_allowed":
{ Args: { "p_from": string,"p_to": string }; Returns: boolean
                           },
"is_valid_timezone":
{ Args: { "tz": string }; Returns: boolean
                           },
"task_transition_allowed":
{ Args: { "p_from": string,"p_to": string }; Returns: boolean
                           },
"transition_goal":
{ Args: { "p_expected_version": number,"p_goal_id": string,"p_to_status": string }; Returns: {
              "achieved_at": string | null,
"created_at": string,
"description": string | null,
"desired_outcome": string | null,
"id": string,
"motivation": string | null,
"original_intent": string | null,
"priority": number,
"source": string,
"status": string,
"target_date": string | null,
"title": string,
"updated_at": string,
"user_id": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "goals"
        isOneToOne: true
        isSetofReturn: false
      } },
"transition_milestone":
{ Args: { "p_expected_version": number,"p_milestone_id": string,"p_to_status": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"description": string | null,
"goal_id": string,
"id": string,
"position": number,
"risk": string,
"status": string,
"target_date": string | null,
"target_date_locked": boolean,
"title": string,
"updated_at": string,
"user_id": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "milestones"
        isOneToOne: true
        isSetofReturn: false
      } },
"transition_task":
{ Args: { "p_expected_version": number,"p_task_id": string,"p_to_status": string }; Returns: {
              "agent_instructions": Json | null,
"completed_at": string | null,
"created_at": string,
"created_by": string,
"deferral_count": number,
"definition_of_done": string | null,
"description": string | null,
"desired_outcome": string | null,
"due_at": string | null,
"due_locked": boolean,
"energy": string,
"estimated_ai_minutes": number | null,
"estimated_human_minutes": number | null,
"execution_owner": string,
"goal_id": string | null,
"id": string,
"kind": string,
"milestone_id": string | null,
"parent_task_id": string | null,
"pending_approval_id": string | null,
"priority": number,
"research_required": boolean,
"research_requirements": Json | null,
"start_at": string | null,
"started_at": string | null,
"status": string,
"title": string,
"updated_at": string,
"user_id": string,
"version": number,
"wait_minutes": number
            }
                          SetofOptions: {
        from: "*"
        to: "tasks"
        isOneToOne: true
        isSetofReturn: false
      } }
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
