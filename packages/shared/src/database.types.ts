
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "addresses": {
                  Row: {
                    "city_id": string,"complement": string | null,"created_at": string,"id": string,"label": string | null,"lat": number | null,"lng": number | null,"location": unknown,"neighborhood_id": string | null,"number": string | null,"one_off": boolean,"pin_accuracy_m": number | null,"pin_source": string | null,"profile_id": string,"reference": string | null,"street": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"complement"?: string | null,"created_at"?: string,"id"?: string,"label"?: string | null,"lat"?: never,"lng"?: never,"location"?: unknown,"neighborhood_id"?: string | null,"number"?: string | null,"one_off"?: boolean,"pin_accuracy_m"?: number | null,"pin_source"?: string | null,"profile_id": string,"reference"?: string | null,"street": string
                  }
                  Update: {
                    "city_id"?: string,"complement"?: string | null,"created_at"?: string,"id"?: string,"label"?: string | null,"lat"?: never,"lng"?: never,"location"?: unknown,"neighborhood_id"?: string | null,"number"?: string | null,"one_off"?: boolean,"pin_accuracy_m"?: number | null,"pin_source"?: string | null,"profile_id"?: string,"reference"?: string | null,"street"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "addresses_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "addresses_neighborhood_id_fkey"
      columns: ["neighborhood_id"]
isOneToOne: false
      referencedRelation: "neighborhoods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "addresses_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_usage": {
                  Row: {
                    "city_id": string | null,"created_at": string,"id": number,"input_tokens": number,"kind": string,"model": string | null,"output_tokens": number,"profile_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id"?: string | null,"created_at"?: string,"id"?: never,"input_tokens"?: number,"kind": string,"model"?: string | null,"output_tokens"?: number,"profile_id"?: string | null
                  }
                  Update: {
                    "city_id"?: string | null,"created_at"?: string,"id"?: never,"input_tokens"?: number,"kind"?: string,"model"?: string | null,"output_tokens"?: number,"profile_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"assistant_chats": {
                  Row: {
                    "audience": string,"city_id": string,"created_at": string,"id": string,"profile_id": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience"?: string,"city_id": string,"created_at"?: string,"id"?: string,"profile_id": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "audience"?: string,"city_id"?: string,"created_at"?: string,"id"?: string,"profile_id"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "assistant_chats_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assistant_chats_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"assistant_messages": {
                  Row: {
                    "body": string,"chat_id": string,"created_at": string,"id": number,"input_tokens": number,"model": string | null,"output_tokens": number,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"chat_id": string,"created_at"?: string,"id"?: never,"input_tokens"?: number,"model"?: string | null,"output_tokens"?: number,"role": string
                  }
                  Update: {
                    "body"?: string,"chat_id"?: string,"created_at"?: string,"id"?: never,"input_tokens"?: number,"model"?: string | null,"output_tokens"?: number,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "assistant_messages_chat_id_fkey"
      columns: ["chat_id"]
isOneToOne: false
      referencedRelation: "assistant_chats"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"after": Json | null,"at": string,"before": Json | null,"city_id": string | null,"id": number,"record_id": string | null,"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"after"?: Json | null,"at"?: string,"before"?: Json | null,"city_id"?: string | null,"id"?: never,"record_id"?: string | null,"table_name": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"after"?: Json | null,"at"?: string,"before"?: Json | null,"city_id"?: string | null,"id"?: never,"record_id"?: string | null,"table_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"banners": {
                  Row: {
                    "active": boolean,"city_id": string,"coupon_code": string | null,"created_at": string,"cta_label": string | null,"ends_at": string | null,"id": string,"image_url": string | null,"link": string | null,"position": number,"starts_at": string | null,"store_id": string | null,"subtitle": string | null,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"city_id": string,"coupon_code"?: string | null,"created_at"?: string,"cta_label"?: string | null,"ends_at"?: string | null,"id"?: string,"image_url"?: string | null,"link"?: string | null,"position"?: number,"starts_at"?: string | null,"store_id"?: string | null,"subtitle"?: string | null,"title"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"city_id"?: string,"coupon_code"?: string | null,"created_at"?: string,"cta_label"?: string | null,"ends_at"?: string | null,"id"?: string,"image_url"?: string | null,"link"?: string | null,"position"?: number,"starts_at"?: string | null,"store_id"?: string | null,"subtitle"?: string | null,"title"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "banners_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "banners_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"campaign_sends": {
                  Row: {
                    "campaign_id": string | null,"channel": Database["public"]['Enums']["campaign_channel"],"city_id": string,"created_at": string,"deliver_after": string,"error": string | null,"id": string,"image_url": string | null,"message": string,"opened_at": string | null,"profile_id": string,"read_at": string | null,"ref": string,"sent_at": string | null,"status": string,"title": string | null,"url": string | null,"variant": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "campaign_id"?: string | null,"channel": Database["public"]['Enums']["campaign_channel"],"city_id": string,"created_at"?: string,"deliver_after"?: string,"error"?: string | null,"id"?: string,"image_url"?: string | null,"message": string,"opened_at"?: string | null,"profile_id": string,"read_at"?: string | null,"ref": string,"sent_at"?: string | null,"status"?: string,"title"?: string | null,"url"?: string | null,"variant"?: string | null
                  }
                  Update: {
                    "campaign_id"?: string | null,"channel"?: Database["public"]['Enums']["campaign_channel"],"city_id"?: string,"created_at"?: string,"deliver_after"?: string,"error"?: string | null,"id"?: string,"image_url"?: string | null,"message"?: string,"opened_at"?: string | null,"profile_id"?: string,"read_at"?: string | null,"ref"?: string,"sent_at"?: string | null,"status"?: string,"title"?: string | null,"url"?: string | null,"variant"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaign_sends_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaign_sends_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaign_sends_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"campaigns": {
                  Row: {
                    "active": boolean,"audience": NonNullable<Json>,"channel": Database["public"]['Enums']["campaign_channel"],"city_id": string,"coupon_id": string | null,"created_at": string,"id": string,"image_url": string | null,"last_run_at": string | null,"link": NonNullable<Json>,"message": string,"message_b": string | null,"push_title": string | null,"schedule": NonNullable<Json>,"title": string | null,"trigger": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"audience"?: NonNullable<Json>,"channel": Database["public"]['Enums']["campaign_channel"],"city_id": string,"coupon_id"?: string | null,"created_at"?: string,"id"?: string,"image_url"?: string | null,"last_run_at"?: string | null,"link"?: NonNullable<Json>,"message": string,"message_b"?: string | null,"push_title"?: string | null,"schedule"?: NonNullable<Json>,"title"?: string | null,"trigger": string
                  }
                  Update: {
                    "active"?: boolean,"audience"?: NonNullable<Json>,"channel"?: Database["public"]['Enums']["campaign_channel"],"city_id"?: string,"coupon_id"?: string | null,"created_at"?: string,"id"?: string,"image_url"?: string | null,"last_run_at"?: string | null,"link"?: NonNullable<Json>,"message"?: string,"message_b"?: string | null,"push_title"?: string | null,"schedule"?: NonNullable<Json>,"title"?: string | null,"trigger"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaigns_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "campaigns_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    }
                  ]
                },"cart_drafts": {
                  Row: {
                    "chat_id": string | null,"city_id": string,"created_at": string,"expires_at": string,"id": string,"items": NonNullable<Json>,"profile_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chat_id"?: string | null,"city_id": string,"created_at"?: string,"expires_at"?: string,"id"?: string,"items": NonNullable<Json>,"profile_id": string,"store_id": string
                  }
                  Update: {
                    "chat_id"?: string | null,"city_id"?: string,"created_at"?: string,"expires_at"?: string,"id"?: string,"items"?: NonNullable<Json>,"profile_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cart_drafts_chat_id_fkey"
      columns: ["chat_id"]
isOneToOne: false
      referencedRelation: "assistant_chats"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cart_drafts_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cart_drafts_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cart_drafts_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"carts": {
                  Row: {
                    "city_id": string,"id": string,"items": NonNullable<Json>,"profile_id": string,"store_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"id"?: string,"items"?: NonNullable<Json>,"profile_id": string,"store_id": string,"updated_at"?: string
                  }
                  Update: {
                    "city_id"?: string,"id"?: string,"items"?: NonNullable<Json>,"profile_id"?: string,"store_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "carts_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carts_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carts_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_checks": {
                  Row: {
                    "checked_by": string | null,"city_id": string,"expected_cents": number,"messaged_at": string | null,"note": string | null,"order_id": string,"partner_id": string,"returned_cents": number,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_by"?: string | null,"city_id": string,"expected_cents": number,"messaged_at"?: string | null,"note"?: string | null,"order_id": string,"partner_id": string,"returned_cents"?: number,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "checked_by"?: string | null,"city_id"?: string,"expected_cents"?: number,"messaged_at"?: string | null,"note"?: string | null,"order_id"?: string,"partner_id"?: string,"returned_cents"?: number,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_checks_checked_by_fkey"
      columns: ["checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_checks_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_checks_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_checks_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_day_notes": {
                  Row: {
                    "city_id": string,"day": string,"note": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"day": string,"note": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"day"?: string,"note"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_day_notes_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_day_notes_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cities": {
                  Row: {
                    "area": unknown,"created_at": string,"franchise_id": string | null,"id": string,"name": string,"rules": NonNullable<Json>,"state": string,"status": Database["public"]['Enums']["city_status"],"time_zone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area"?: unknown,"created_at"?: string,"franchise_id"?: string | null,"id"?: string,"name": string,"rules"?: NonNullable<Json>,"state": string,"status"?: Database["public"]['Enums']["city_status"],"time_zone"?: string
                  }
                  Update: {
                    "area"?: unknown,"created_at"?: string,"franchise_id"?: string | null,"id"?: string,"name"?: string,"rules"?: NonNullable<Json>,"state"?: string,"status"?: Database["public"]['Enums']["city_status"],"time_zone"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cities_franchise_id_fkey"
      columns: ["franchise_id"]
isOneToOne: false
      referencedRelation: "franchises"
      referencedColumns: ["id"]
    }
                  ]
                },"city_autopilot": {
                  Row: {
                    "city_id": string,"enabled": boolean,"max_limit": number,"min_waiting": number,"tools": (string)[],"updated_at": string,"updated_by": string | null,"wait_minutes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"enabled"?: boolean,"max_limit"?: number,"min_waiting"?: number,"tools"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"wait_minutes"?: number
                  }
                  Update: {
                    "city_id"?: string,"enabled"?: boolean,"max_limit"?: number,"min_waiting"?: number,"tools"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"wait_minutes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_autopilot_city_id_fkey"
      columns: ["city_id"]
isOneToOne: true
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_autopilot_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_bills": {
                  Row: {
                    "amount_cents": number,"canceled_at": string | null,"category": string,"city_id": string,"created_at": string,"created_by": string | null,"description": string,"due_date": string,"id": string,"note": string | null,"paid_at": string | null,"paid_by": string | null,"repeat_monthly": boolean,"series_id": string | null,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"canceled_at"?: string | null,"category"?: string,"city_id": string,"created_at"?: string,"created_by"?: string | null,"description": string,"due_date": string,"id"?: string,"note"?: string | null,"paid_at"?: string | null,"paid_by"?: string | null,"repeat_monthly"?: boolean,"series_id"?: string | null,"source"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"canceled_at"?: string | null,"category"?: string,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string,"due_date"?: string,"id"?: string,"note"?: string | null,"paid_at"?: string | null,"paid_by"?: string | null,"repeat_monthly"?: boolean,"series_id"?: string | null,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_bills_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_bills_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_bills_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_busy": {
                  Row: {
                    "city_id": string,"extra_minutes": number | null,"mode": string,"until": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"extra_minutes"?: number | null,"mode"?: string,"until"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"extra_minutes"?: number | null,"mode"?: string,"until"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_busy_city_id_fkey"
      columns: ["city_id"]
isOneToOne: true
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_busy_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_card_machines": {
                  Row: {
                    "accepts_credit": boolean,"accepts_debit": boolean,"accepts_pix": boolean,"active": boolean,"city_id": string,"created_at": string,"created_by": string | null,"credit_bp": number,"debit_bp": number,"id": string,"is_default": boolean,"label": string,"notes": string | null,"operator": string,"pix_bp": number,"serial": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepts_credit"?: boolean,"accepts_debit"?: boolean,"accepts_pix"?: boolean,"active"?: boolean,"city_id": string,"created_at"?: string,"created_by"?: string | null,"credit_bp"?: number,"debit_bp"?: number,"id"?: string,"is_default"?: boolean,"label": string,"notes"?: string | null,"operator": string,"pix_bp"?: number,"serial"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "accepts_credit"?: boolean,"accepts_debit"?: boolean,"accepts_pix"?: boolean,"active"?: boolean,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"credit_bp"?: number,"debit_bp"?: number,"id"?: string,"is_default"?: boolean,"label"?: string,"notes"?: string | null,"operator"?: string,"pix_bp"?: number,"serial"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_card_machines_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_card_machines_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_cash_settings": {
                  Row: {
                    "city_id": string,"pix_holder": string | null,"pix_key": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"pix_holder"?: string | null,"pix_key"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "city_id"?: string,"pix_holder"?: string | null,"pix_key"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_cash_settings_city_id_fkey"
      columns: ["city_id"]
isOneToOne: true
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"city_controls": {
                  Row: {
                    "block_mode": string,"blocked_at": string | null,"blocked_by": string | null,"blocked_note": string | null,"blocked_reason": string | null,"can_add_stores": boolean,"can_banners": boolean,"can_campaigns": boolean,"can_coupons": boolean,"can_team": boolean,"city_id": string,"commission_max_bp": number | null,"commission_min_bp": number | null,"contract_end": string | null,"contract_start": string | null,"coupon_max_bp": number | null,"goal_month_cents": number | null,"grace_days": number,"hold_until": string | null,"max_stores": number | null,"notes": string | null,"open_min_partners": number,"open_min_stores": number,"population": number | null,"support_fee_cents": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "block_mode"?: string,"blocked_at"?: string | null,"blocked_by"?: string | null,"blocked_note"?: string | null,"blocked_reason"?: string | null,"can_add_stores"?: boolean,"can_banners"?: boolean,"can_campaigns"?: boolean,"can_coupons"?: boolean,"can_team"?: boolean,"city_id": string,"commission_max_bp"?: number | null,"commission_min_bp"?: number | null,"contract_end"?: string | null,"contract_start"?: string | null,"coupon_max_bp"?: number | null,"goal_month_cents"?: number | null,"grace_days"?: number,"hold_until"?: string | null,"max_stores"?: number | null,"notes"?: string | null,"open_min_partners"?: number,"open_min_stores"?: number,"population"?: number | null,"support_fee_cents"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "block_mode"?: string,"blocked_at"?: string | null,"blocked_by"?: string | null,"blocked_note"?: string | null,"blocked_reason"?: string | null,"can_add_stores"?: boolean,"can_banners"?: boolean,"can_campaigns"?: boolean,"can_coupons"?: boolean,"can_team"?: boolean,"city_id"?: string,"commission_max_bp"?: number | null,"commission_min_bp"?: number | null,"contract_end"?: string | null,"contract_start"?: string | null,"coupon_max_bp"?: number | null,"goal_month_cents"?: number | null,"grace_days"?: number,"hold_until"?: string | null,"max_stores"?: number | null,"notes"?: string | null,"open_min_partners"?: number,"open_min_stores"?: number,"population"?: number | null,"support_fee_cents"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_controls_blocked_by_fkey"
      columns: ["blocked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_controls_city_id_fkey"
      columns: ["city_id"]
isOneToOne: true
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_controls_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_desk_posts": {
                  Row: {
                    "city_id": string,"duty_since": string | null,"on_duty": boolean,"post": string,"profile_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"duty_since"?: string | null,"on_duty"?: boolean,"post"?: string,"profile_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"duty_since"?: string | null,"on_duty"?: boolean,"post"?: string,"profile_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_desk_posts_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_desk_posts_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_desk_posts_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_gamification": {
                  Row: {
                    "city_id": string,"comeback_days": number | null,"levels_active": boolean,"referral_spin": boolean,"reward_valid_days": number,"stamps_active": boolean,"stamps_min_order_cents": number,"stamps_needed": number,"stamps_reward_kind": Database["public"]['Enums']["coupon_type"],"stamps_reward_max_cents": number | null,"stamps_reward_value": number,"updated_at": string,"welcome_spin": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"comeback_days"?: number | null,"levels_active"?: boolean,"referral_spin"?: boolean,"reward_valid_days"?: number,"stamps_active"?: boolean,"stamps_min_order_cents"?: number,"stamps_needed"?: number,"stamps_reward_kind"?: Database["public"]['Enums']["coupon_type"],"stamps_reward_max_cents"?: number | null,"stamps_reward_value"?: number,"updated_at"?: string,"welcome_spin"?: boolean
                  }
                  Update: {
                    "city_id"?: string,"comeback_days"?: number | null,"levels_active"?: boolean,"referral_spin"?: boolean,"reward_valid_days"?: number,"stamps_active"?: boolean,"stamps_min_order_cents"?: number,"stamps_needed"?: number,"stamps_reward_kind"?: Database["public"]['Enums']["coupon_type"],"stamps_reward_max_cents"?: number | null,"stamps_reward_value"?: number,"updated_at"?: string,"welcome_spin"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_gamification_city_id_fkey"
      columns: ["city_id"]
isOneToOne: true
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"city_hours": {
                  Row: {
                    "city_id": string,"closes_at": string,"id": string,"opens_at": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"closes_at": string,"id"?: string,"opens_at": string,"weekday": number
                  }
                  Update: {
                    "city_id"?: string,"closes_at"?: string,"id"?: string,"opens_at"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_hours_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"city_insurance": {
                  Row: {
                    "city_id": string,"insurer": string | null,"kind": string,"policy_number": string,"set_by": string | null,"updated_at": string,"valid_until": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"insurer"?: string | null,"kind": string,"policy_number": string,"set_by"?: string | null,"updated_at"?: string,"valid_until": string
                  }
                  Update: {
                    "city_id"?: string,"insurer"?: string | null,"kind"?: string,"policy_number"?: string,"set_by"?: string | null,"updated_at"?: string,"valid_until"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_insurance_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_insurance_set_by_fkey"
      columns: ["set_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_levels": {
                  Row: {
                    "city_id": string,"created_at": string,"id": string,"min_spend_cents": number,"name": string,"position": number,"reward_kind": Database["public"]['Enums']["coupon_type"],"reward_max_cents": number | null,"reward_value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"id"?: string,"min_spend_cents": number,"name": string,"position"?: number,"reward_kind": Database["public"]['Enums']["coupon_type"],"reward_max_cents"?: number | null,"reward_value"?: number
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"id"?: string,"min_spend_cents"?: number,"name"?: string,"position"?: number,"reward_kind"?: Database["public"]['Enums']["coupon_type"],"reward_max_cents"?: number | null,"reward_value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_levels_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"city_missions": {
                  Row: {
                    "active": boolean,"city_id": string,"created_at": string,"id": string,"min_order_cents": number,"position": number,"reward_kind": Database["public"]['Enums']["coupon_type"],"reward_max_cents": number | null,"reward_value": number,"target_orders": number,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"city_id": string,"created_at"?: string,"id"?: string,"min_order_cents"?: number,"position"?: number,"reward_kind": Database["public"]['Enums']["coupon_type"],"reward_max_cents"?: number | null,"reward_value"?: number,"target_orders": number,"title": string
                  }
                  Update: {
                    "active"?: boolean,"city_id"?: string,"created_at"?: string,"id"?: string,"min_order_cents"?: number,"position"?: number,"reward_kind"?: Database["public"]['Enums']["coupon_type"],"reward_max_cents"?: number | null,"reward_value"?: number,"target_orders"?: number,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_missions_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"city_royalties": {
                  Row: {
                    "amount_cents": number,"city_id": string,"created_at": string,"due_date": string,"id": string,"month": string,"note": string | null,"paid_at": string | null,"paid_by": string | null,"royalty_bp": number,"royalty_cents": number,"sold_cents": number,"status": string,"support_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"city_id": string,"created_at"?: string,"due_date": string,"id"?: string,"month": string,"note"?: string | null,"paid_at"?: string | null,"paid_by"?: string | null,"royalty_bp": number,"royalty_cents"?: number,"sold_cents": number,"status"?: string,"support_cents"?: number
                  }
                  Update: {
                    "amount_cents"?: number,"city_id"?: string,"created_at"?: string,"due_date"?: string,"id"?: string,"month"?: string,"note"?: string | null,"paid_at"?: string | null,"paid_by"?: string | null,"royalty_bp"?: number,"royalty_cents"?: number,"sold_cents"?: number,"status"?: string,"support_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_royalties_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "city_royalties_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"city_wheels": {
                  Row: {
                    "active": boolean,"city_id": string,"ends_at": string | null,"min_order_cents": number,"prize_valid_days": number,"spins_per_order": number,"starts_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"city_id": string,"ends_at"?: string | null,"min_order_cents"?: number,"prize_valid_days"?: number,"spins_per_order"?: number,"starts_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"city_id"?: string,"ends_at"?: string | null,"min_order_cents"?: number,"prize_valid_days"?: number,"spins_per_order"?: number,"starts_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "city_wheels_city_id_fkey"
      columns: ["city_id"]
isOneToOne: true
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"coupons": {
                  Row: {
                    "active": boolean,"city_id": string,"code": string,"created_at": string,"id": string,"profile_id": string | null,"rules": NonNullable<Json>,"store_id": string | null,"store_share_bp": number,"title": string | null,"type": Database["public"]['Enums']["coupon_type"],"usage_limit": number | null,"valid_from": string | null,"valid_to": string | null,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"city_id": string,"code": string,"created_at"?: string,"id"?: string,"profile_id"?: string | null,"rules"?: NonNullable<Json>,"store_id"?: string | null,"store_share_bp"?: number,"title"?: string | null,"type": Database["public"]['Enums']["coupon_type"],"usage_limit"?: number | null,"valid_from"?: string | null,"valid_to"?: string | null,"value": number
                  }
                  Update: {
                    "active"?: boolean,"city_id"?: string,"code"?: string,"created_at"?: string,"id"?: string,"profile_id"?: string | null,"rules"?: NonNullable<Json>,"store_id"?: string | null,"store_share_bp"?: number,"title"?: string | null,"type"?: Database["public"]['Enums']["coupon_type"],"usage_limit"?: number | null,"valid_from"?: string | null,"valid_to"?: string | null,"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "coupons_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupons_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupons_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_code_rules": {
                  Row: {
                    "city_id": string,"mode": string,"note": string | null,"profile_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"mode": string,"note"?: string | null,"profile_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"mode"?: string,"note"?: string | null,"profile_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_code_rules_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_code_rules_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_code_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_invites": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"city_id": string,"complement": string | null,"created_at": string,"created_by": string | null,"full_name": string,"id": string,"neighborhood_id": string | null,"number": string | null,"phone_key": string,"reference": string | null,"street": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"city_id": string,"complement"?: string | null,"created_at"?: string,"created_by"?: string | null,"full_name": string,"id"?: string,"neighborhood_id"?: string | null,"number"?: string | null,"phone_key": string,"reference"?: string | null,"street"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"city_id"?: string,"complement"?: string | null,"created_at"?: string,"created_by"?: string | null,"full_name"?: string,"id"?: string,"neighborhood_id"?: string | null,"number"?: string | null,"phone_key"?: string,"reference"?: string | null,"street"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_invites_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_invites_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_invites_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_invites_neighborhood_id_fkey"
      columns: ["neighborhood_id"]
isOneToOne: false
      referencedRelation: "neighborhoods"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_notes": {
                  Row: {
                    "author_id": string | null,"body": string,"city_id": string,"created_at": string,"id": string,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"city_id": string,"created_at"?: string,"id"?: string,"profile_id": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"city_id"?: string,"created_at"?: string,"id"?: string,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_notes_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_notes_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_stamps": {
                  Row: {
                    "city_id": string,"created_at": string,"customer_id": string,"id": string,"order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"customer_id": string,"id"?: string,"order_id": string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"customer_id"?: string,"id"?: string,"order_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_stamps_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_stamps_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_stamps_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_fee_rules": {
                  Row: {
                    "city_id": string,"id": string,"rain_extra_cents": number,"rain_extra_on": boolean,"ranges": NonNullable<Json>,"type": Database["public"]['Enums']["fee_rule_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"id"?: string,"rain_extra_cents"?: number,"rain_extra_on"?: boolean,"ranges"?: NonNullable<Json>,"type"?: Database["public"]['Enums']["fee_rule_type"],"updated_at"?: string
                  }
                  Update: {
                    "city_id"?: string,"id"?: string,"rain_extra_cents"?: number,"rain_extra_on"?: boolean,"ranges"?: NonNullable<Json>,"type"?: Database["public"]['Enums']["fee_rule_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_fee_rules_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_surcharges": {
                  Row: {
                    "active": boolean,"city_id": string,"created_at": string,"ends_at": string,"extra_cents": number,"id": string,"starts_at": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"city_id": string,"created_at"?: string,"ends_at": string,"extra_cents": number,"id"?: string,"starts_at": string,"weekday": number
                  }
                  Update: {
                    "active"?: boolean,"city_id"?: string,"created_at"?: string,"ends_at"?: string,"extra_cents"?: number,"id"?: string,"starts_at"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_surcharges_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"dispatch_offers": {
                  Row: {
                    "amount_cents": number,"city_id": string,"details": NonNullable<Json>,"expires_at": string,"group_id": string,"id": string,"order_id": string | null,"partner_id": string,"responded_at": string | null,"response": string | null,"ride_id": string | null,"round": number,"sent_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"city_id": string,"details"?: NonNullable<Json>,"expires_at"?: string,"group_id"?: string,"id"?: string,"order_id"?: string | null,"partner_id": string,"responded_at"?: string | null,"response"?: string | null,"ride_id"?: string | null,"round"?: number,"sent_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"city_id"?: string,"details"?: NonNullable<Json>,"expires_at"?: string,"group_id"?: string,"id"?: string,"order_id"?: string | null,"partner_id"?: string,"responded_at"?: string | null,"response"?: string | null,"ride_id"?: string | null,"round"?: number,"sent_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dispatch_offers_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dispatch_offers_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dispatch_offers_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dispatch_offers_ride_fk"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"email_unsubscribe": {
                  Row: {
                    "profile_id": string,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "profile_id": string,"token"?: string
                  }
                  Update: {
                    "profile_id"?: string,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_unsubscribe_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"favorite_stores": {
                  Row: {
                    "city_id": string,"created_at": string,"profile_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"profile_id": string,"store_id": string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"profile_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "favorite_stores_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favorite_stores_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favorite_stores_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"franchise_invoices": {
                  Row: {
                    "amount_cents": number,"franchise_id": string,"id": string,"month": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"franchise_id": string,"id"?: string,"month": string,"status"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"franchise_id"?: string,"id"?: string,"month"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "franchise_invoices_franchise_id_fkey"
      columns: ["franchise_id"]
isOneToOne: false
      referencedRelation: "franchises"
      referencedColumns: ["id"]
    }
                  ]
                },"franchise_leads": {
                  Row: {
                    "city_name": string,"contact": string | null,"created_at": string,"id": string,"name": string,"next_steps": string | null,"stage": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_name": string,"contact"?: string | null,"created_at"?: string,"id"?: string,"name": string,"next_steps"?: string | null,"stage"?: string
                  }
                  Update: {
                    "city_name"?: string,"contact"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"next_steps"?: string | null,"stage"?: string
                  }
                  Relationships: [
                    
                  ]
                },"franchises": {
                  Row: {
                    "billing_plan": NonNullable<Json>,"contact": NonNullable<Json>,"created_at": string,"document": string | null,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_plan"?: NonNullable<Json>,"contact"?: NonNullable<Json>,"created_at"?: string,"document"?: string | null,"id"?: string,"name": string
                  }
                  Update: {
                    "billing_plan"?: NonNullable<Json>,"contact"?: NonNullable<Json>,"created_at"?: string,"document"?: string | null,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"gamification_rewards": {
                  Row: {
                    "city_id": string,"coupon_id": string | null,"created_at": string,"customer_id": string,"grant_key": string,"id": string,"kind": string,"level_id": string | null,"mission_id": string | null,"order_id": string | null,"period_start": string | null,"stamps_used": number | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"coupon_id"?: string | null,"created_at"?: string,"customer_id": string,"grant_key": string,"id"?: string,"kind": string,"level_id"?: string | null,"mission_id"?: string | null,"order_id"?: string | null,"period_start"?: string | null,"stamps_used"?: number | null,"title": string
                  }
                  Update: {
                    "city_id"?: string,"coupon_id"?: string | null,"created_at"?: string,"customer_id"?: string,"grant_key"?: string,"id"?: string,"kind"?: string,"level_id"?: string | null,"mission_id"?: string | null,"order_id"?: string | null,"period_start"?: string | null,"stamps_used"?: number | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "gamification_rewards_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "gamification_rewards_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "gamification_rewards_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "gamification_rewards_level_id_fkey"
      columns: ["level_id"]
isOneToOne: false
      referencedRelation: "city_levels"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "gamification_rewards_mission_id_fkey"
      columns: ["mission_id"]
isOneToOne: false
      referencedRelation: "city_missions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "gamification_rewards_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"group_order_items": {
                  Row: {
                    "created_at": string,"group_id": string,"id": number,"item": NonNullable<Json>,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"group_id": string,"id"?: never,"item": NonNullable<Json>,"profile_id": string
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string,"id"?: never,"item"?: NonNullable<Json>,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_order_items_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "group_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_order_items_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"group_orders": {
                  Row: {
                    "city_id": string,"created_at": string,"expires_at": string,"host_id": string,"id": string,"status": string,"store_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"expires_at"?: string,"host_id": string,"id"?: string,"status"?: string,"store_id": string,"updated_at"?: string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"expires_at"?: string,"host_id"?: string,"id"?: string,"status"?: string,"store_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_orders_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_orders_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_orders_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"holidays": {
                  Row: {
                    "block": string,"city_id": string,"day": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "block"?: string,"city_id": string,"day": string,"id"?: string,"name": string
                  }
                  Update: {
                    "block"?: string,"city_id"?: string,"day"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "holidays_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"home_lists": {
                  Row: {
                    "city_id": string,"created_at": string,"id": string,"name": string,"next_remind_at": string | null,"order_id": string,"profile_id": string,"remind_every_days": number | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"id"?: string,"name": string,"next_remind_at"?: string | null,"order_id": string,"profile_id": string,"remind_every_days"?: number | null,"store_id": string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"id"?: string,"name"?: string,"next_remind_at"?: string | null,"order_id"?: string,"profile_id"?: string,"remind_every_days"?: number | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "home_lists_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "home_lists_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "home_lists_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "home_lists_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"live_activity_outbox": {
                  Row: {
                    "city_id": string,"created_at": string,"error": string | null,"event": string,"id": string,"order_id": string,"props": NonNullable<Json>,"ref": string,"sandbox": boolean,"sent_at": string | null,"status": string,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"error"?: string | null,"event": string,"id"?: string,"order_id": string,"props": NonNullable<Json>,"ref": string,"sandbox"?: boolean,"sent_at"?: string | null,"status"?: string,"token": string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"error"?: string | null,"event"?: string,"id"?: string,"order_id"?: string,"props"?: NonNullable<Json>,"ref"?: string,"sandbox"?: boolean,"sent_at"?: string | null,"status"?: string,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "live_activity_outbox_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_activity_outbox_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"live_activity_tokens": {
                  Row: {
                    "order_id": string,"profile_id": string,"sandbox": boolean,"token": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "order_id": string,"profile_id": string,"sandbox"?: boolean,"token": string,"updated_at"?: string
                  }
                  Update: {
                    "order_id"?: string,"profile_id"?: string,"sandbox"?: boolean,"token"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "live_activity_tokens_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_activity_tokens_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"menu_categories": {
                  Row: {
                    "active": boolean,"available_from": string | null,"available_to": string | null,"id": string,"name": string,"parent_id": string | null,"pizza_config": Json | null,"platform_category_id": string | null,"position": number,"store_id": string,"suggested_ids": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"available_from"?: string | null,"available_to"?: string | null,"id"?: string,"name": string,"parent_id"?: string | null,"pizza_config"?: Json | null,"platform_category_id"?: string | null,"position"?: number,"store_id": string,"suggested_ids"?: (string)[]
                  }
                  Update: {
                    "active"?: boolean,"available_from"?: string | null,"available_to"?: string | null,"id"?: string,"name"?: string,"parent_id"?: string | null,"pizza_config"?: Json | null,"platform_category_id"?: string | null,"position"?: number,"store_id"?: string,"suggested_ids"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_categories_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "menu_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "menu_categories_platform_category_id_fkey"
      columns: ["platform_category_id"]
isOneToOne: false
      referencedRelation: "platform_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "menu_categories_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"menu_imports": {
                  Row: {
                    "city_id": string,"created_at": string,"created_by": string | null,"id": string,"input_tokens": number,"model": string | null,"output_tokens": number,"products_read": number,"simulated": boolean,"sources": number,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"input_tokens"?: number,"model"?: string | null,"output_tokens"?: number,"products_read"?: number,"simulated"?: boolean,"sources"?: number,"store_id": string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"input_tokens"?: number,"model"?: string | null,"output_tokens"?: number,"products_read"?: number,"simulated"?: boolean,"sources"?: number,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_imports_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "menu_imports_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "menu_imports_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"monitor_actions": {
                  Row: {
                    "before_count": number,"cause": string,"cause_key": string,"city_id": string,"created_at": string,"created_by": string | null,"id": string,"source": string,"steps": NonNullable<Json>,"subject": NonNullable<Json>,"title": string,"undone_at": string | null,"undone_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "before_count"?: number,"cause": string,"cause_key": string,"city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"source"?: string,"steps"?: NonNullable<Json>,"subject"?: NonNullable<Json>,"title": string,"undone_at"?: string | null,"undone_by"?: string | null
                  }
                  Update: {
                    "before_count"?: number,"cause"?: string,"cause_key"?: string,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"source"?: string,"steps"?: NonNullable<Json>,"subject"?: NonNullable<Json>,"title"?: string,"undone_at"?: string | null,"undone_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "monitor_actions_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "monitor_actions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "monitor_actions_undone_by_fkey"
      columns: ["undone_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"monitor_claims": {
                  Row: {
                    "cause_key": string,"city_id": string,"claimed_at": string,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cause_key": string,"city_id": string,"claimed_at"?: string,"profile_id": string
                  }
                  Update: {
                    "cause_key"?: string,"city_id"?: string,"claimed_at"?: string,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "monitor_claims_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "monitor_claims_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"moto_pilots": {
                  Row: {
                    "birth_date": string,"city_id": string,"cnh_category": string,"cnh_ear": boolean,"cnh_first_date": string,"course_done": boolean,"created_at": string,"documents": NonNullable<Json>,"extra_helmet": boolean,"is_woman": boolean,"partner_id": string,"plate": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"rides_done": number,"status": string,"updated_at": string,"vehicle_model": string | null,"vehicle_year": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "birth_date": string,"city_id": string,"cnh_category": string,"cnh_ear"?: boolean,"cnh_first_date": string,"course_done"?: boolean,"created_at"?: string,"documents"?: NonNullable<Json>,"extra_helmet"?: boolean,"is_woman"?: boolean,"partner_id": string,"plate": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"rides_done"?: number,"status"?: string,"updated_at"?: string,"vehicle_model"?: string | null,"vehicle_year"?: number | null
                  }
                  Update: {
                    "birth_date"?: string,"city_id"?: string,"cnh_category"?: string,"cnh_ear"?: boolean,"cnh_first_date"?: string,"course_done"?: boolean,"created_at"?: string,"documents"?: NonNullable<Json>,"extra_helmet"?: boolean,"is_woman"?: boolean,"partner_id"?: string,"plate"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"rides_done"?: number,"status"?: string,"updated_at"?: string,"vehicle_model"?: string | null,"vehicle_year"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "moto_pilots_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "moto_pilots_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: true
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "moto_pilots_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"neighborhoods": {
                  Row: {
                    "area": unknown,"center": unknown,"city_id": string,"delivery_fee_cents": number,"free_delivery_eligible": boolean,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area"?: unknown,"center"?: unknown,"city_id": string,"delivery_fee_cents"?: number,"free_delivery_eligible"?: boolean,"id"?: string,"name": string
                  }
                  Update: {
                    "area"?: unknown,"center"?: unknown,"city_id"?: string,"delivery_fee_cents"?: number,"free_delivery_eligible"?: boolean,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "neighborhoods_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"network_holidays": {
                  Row: {
                    "day": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"name": string
                  }
                  Update: {
                    "day"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"network_settings": {
                  Row: {
                    "ai_report_enabled": boolean,"coupon_default_min_order_cents": number,"coupon_default_store_share_bp": number,"coupon_default_usage_limit": number | null,"coupon_default_valid_days": number | null,"default_cashback_bp": number,"default_commission_bp": number,"default_launched_commission_bp": number | null,"default_unattended_fee_cents": number,"id": boolean,"require_two_factor": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_report_enabled"?: boolean,"coupon_default_min_order_cents"?: number,"coupon_default_store_share_bp"?: number,"coupon_default_usage_limit"?: number | null,"coupon_default_valid_days"?: number | null,"default_cashback_bp"?: number,"default_commission_bp"?: number,"default_launched_commission_bp"?: number | null,"default_unattended_fee_cents"?: number,"id"?: boolean,"require_two_factor"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "ai_report_enabled"?: boolean,"coupon_default_min_order_cents"?: number,"coupon_default_store_share_bp"?: number,"coupon_default_usage_limit"?: number | null,"coupon_default_valid_days"?: number | null,"default_cashback_bp"?: number,"default_commission_bp"?: number,"default_launched_commission_bp"?: number | null,"default_unattended_fee_cents"?: number,"id"?: boolean,"require_two_factor"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "network_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"option_groups": {
                  Row: {
                    "id": string,"max_choices": number,"min_choices": number,"name": string,"position": number,"pricing": Database["public"]['Enums']["option_pricing"],"product_id": string,"required": boolean,"set_id": string | null,"source_key": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"max_choices"?: number,"min_choices"?: number,"name": string,"position"?: number,"pricing"?: Database["public"]['Enums']["option_pricing"],"product_id": string,"required"?: boolean,"set_id"?: string | null,"source_key"?: string | null
                  }
                  Update: {
                    "id"?: string,"max_choices"?: number,"min_choices"?: number,"name"?: string,"position"?: number,"pricing"?: Database["public"]['Enums']["option_pricing"],"product_id"?: string,"required"?: boolean,"set_id"?: string | null,"source_key"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "option_groups_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "option_groups_set_id_fkey"
      columns: ["set_id"]
isOneToOne: false
      referencedRelation: "option_sets"
      referencedColumns: ["id"]
    }
                  ]
                },"option_set_items": {
                  Row: {
                    "active": boolean,"description": string | null,"id": string,"name": string,"position": number,"price_cents": number,"set_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"description"?: string | null,"id"?: string,"name": string,"position"?: number,"price_cents"?: number,"set_id": string
                  }
                  Update: {
                    "active"?: boolean,"description"?: string | null,"id"?: string,"name"?: string,"position"?: number,"price_cents"?: number,"set_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "option_set_items_set_id_fkey"
      columns: ["set_id"]
isOneToOne: false
      referencedRelation: "option_sets"
      referencedColumns: ["id"]
    }
                  ]
                },"option_sets": {
                  Row: {
                    "created_at": string,"id": string,"max_choices": number,"min_choices": number,"name": string,"position": number,"pricing": Database["public"]['Enums']["option_pricing"],"required": boolean,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"max_choices"?: number,"min_choices"?: number,"name": string,"position"?: number,"pricing"?: Database["public"]['Enums']["option_pricing"],"required"?: boolean,"store_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"max_choices"?: number,"min_choices"?: number,"name"?: string,"position"?: number,"pricing"?: Database["public"]['Enums']["option_pricing"],"required"?: boolean,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "option_sets_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"options": {
                  Row: {
                    "active": boolean,"description": string | null,"group_id": string,"id": string,"name": string,"photo_url": string | null,"position": number,"price_cents": number,"set_item_id": string | null,"source_key": string | null,"stock": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"description"?: string | null,"group_id": string,"id"?: string,"name": string,"photo_url"?: string | null,"position"?: number,"price_cents"?: number,"set_item_id"?: string | null,"source_key"?: string | null,"stock"?: number | null
                  }
                  Update: {
                    "active"?: boolean,"description"?: string | null,"group_id"?: string,"id"?: string,"name"?: string,"photo_url"?: string | null,"position"?: number,"price_cents"?: number,"set_item_id"?: string | null,"source_key"?: string | null,"stock"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "options_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "option_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "options_set_item_id_fkey"
      columns: ["set_item_id"]
isOneToOne: false
      referencedRelation: "option_set_items"
      referencedColumns: ["id"]
    }
                  ]
                },"order_adjustments": {
                  Row: {
                    "city_id": string,"created_at": string,"created_by": string | null,"id": string,"new_commission_cents": number,"new_subtotal_cents": number,"new_total_cents": number,"old_commission_cents": number,"old_subtotal_cents": number,"old_total_cents": number,"order_id": string,"reason": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"new_commission_cents": number,"new_subtotal_cents": number,"new_total_cents": number,"old_commission_cents": number,"old_subtotal_cents": number,"old_total_cents": number,"order_id": string,"reason": string,"store_id": string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"new_commission_cents"?: number,"new_subtotal_cents"?: number,"new_total_cents"?: number,"old_commission_cents"?: number,"old_subtotal_cents"?: number,"old_total_cents"?: number,"order_id"?: string,"reason"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_adjustments_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_adjustments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_adjustments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_adjustments_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"order_events": {
                  Row: {
                    "at": string,"by_profile": string | null,"id": number,"note": string | null,"order_id": string,"status": Database["public"]['Enums']["order_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"by_profile"?: string | null,"id"?: never,"note"?: string | null,"order_id": string,"status": Database["public"]['Enums']["order_status"]
                  }
                  Update: {
                    "at"?: string,"by_profile"?: string | null,"id"?: never,"note"?: string | null,"order_id"?: string,"status"?: Database["public"]['Enums']["order_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_events_by_profile_fkey"
      columns: ["by_profile"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_events_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_issues": {
                  Row: {
                    "amount_cents": number,"city_id": string,"created_at": string,"created_by": string | null,"id": string,"item_ids": (string)[],"items": NonNullable<Json>,"order_id": string,"refund_cents": number,"resend_order_id": string | null,"resolution": string,"store_charge_cents": number,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"item_ids": (string)[],"items": NonNullable<Json>,"order_id": string,"refund_cents"?: number,"resend_order_id"?: string | null,"resolution": string,"store_charge_cents"?: number,"store_id": string
                  }
                  Update: {
                    "amount_cents"?: number,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"item_ids"?: (string)[],"items"?: NonNullable<Json>,"order_id"?: string,"refund_cents"?: number,"resend_order_id"?: string | null,"resolution"?: string,"store_charge_cents"?: number,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_issues_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_issues_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_issues_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_issues_resend_order_id_fkey"
      columns: ["resend_order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_issues_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"order_items": {
                  Row: {
                    "id": string,"options_snapshot": NonNullable<Json>,"order_id": string,"product_id": string | null,"product_snapshot": NonNullable<Json>,"quantity": number,"total_cents": number,"unit_price_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"options_snapshot"?: NonNullable<Json>,"order_id": string,"product_id"?: string | null,"product_snapshot": NonNullable<Json>,"quantity": number,"total_cents": number,"unit_price_cents": number
                  }
                  Update: {
                    "id"?: string,"options_snapshot"?: NonNullable<Json>,"order_id"?: string,"product_id"?: string | null,"product_snapshot"?: NonNullable<Json>,"quantity"?: number,"total_cents"?: number,"unit_price_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_items_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"order_live_locations": {
                  Row: {
                    "accuracy_m": number | null,"city_id": string,"location": unknown,"order_id": string,"started_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_m"?: number | null,"city_id": string,"location": unknown,"order_id": string,"started_at"?: string,"updated_at"?: string
                  }
                  Update: {
                    "accuracy_m"?: number | null,"city_id"?: string,"location"?: unknown,"order_id"?: string,"started_at"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_live_locations_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_live_locations_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_messages": {
                  Row: {
                    "body": string,"channel": string,"city_id": string,"created_at": string,"id": number,"order_id": string,"sender_id": string,"sender_role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"channel": string,"city_id": string,"created_at"?: string,"id"?: never,"order_id": string,"sender_id": string,"sender_role": string
                  }
                  Update: {
                    "body"?: string,"channel"?: string,"city_id"?: string,"created_at"?: string,"id"?: never,"order_id"?: string,"sender_id"?: string,"sender_role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_messages_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_messages_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"order_reconfirms": {
                  Row: {
                    "answer": string | null,"answered_at": string | null,"asked_at": string,"asked_by": string | null,"city_id": string,"customer_id": string,"expires_at": string,"order_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer"?: string | null,"answered_at"?: string | null,"asked_at"?: string,"asked_by"?: string | null,"city_id": string,"customer_id": string,"expires_at": string,"order_id": string,"store_id": string
                  }
                  Update: {
                    "answer"?: string | null,"answered_at"?: string | null,"asked_at"?: string,"asked_by"?: string | null,"city_id"?: string,"customer_id"?: string,"expires_at"?: string,"order_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_reconfirms_asked_by_fkey"
      columns: ["asked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_reconfirms_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_reconfirms_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_reconfirms_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_reconfirms_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"order_tips": {
                  Row: {
                    "amount_cents": number,"city_id": string,"created_at": string,"customer_id": string,"order_id": string,"partner_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"city_id": string,"created_at"?: string,"customer_id": string,"order_id": string,"partner_id": string
                  }
                  Update: {
                    "amount_cents"?: number,"city_id"?: string,"created_at"?: string,"customer_id"?: string,"order_id"?: string,"partner_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_tips_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_tips_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_tips_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_tips_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"order_track_links": {
                  Row: {
                    "created_at": string,"created_by": string | null,"order_id": string,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"order_id": string,"token"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"order_id"?: string,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_track_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_track_links_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_watch_claims": {
                  Row: {
                    "city_id": string,"claimed_at": string,"order_id": string,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"claimed_at"?: string,"order_id": string,"profile_id": string
                  }
                  Update: {
                    "city_id"?: string,"claimed_at"?: string,"order_id"?: string,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_watch_claims_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_watch_claims_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_watch_claims_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "address_snapshot": Json | null,"cancel_reason": string | null,"card_kind": string | null,"cashback_earn_cents": number,"cashback_used_cents": number,"change_for_cents": number | null,"city_id": string,"client_key": string | null,"code_attempts": number,"commission_cents": number,"coupon_id": string | null,"courier_late_at": string | null,"created_at": string,"customer_id": string,"delivery_code": string,"delivery_code_required": boolean,"delivery_fee_cents": number,"delivery_surcharge_cents": number,"discount_cents": number,"discount_store_cents": number,"dispatch_alert": boolean,"dispatch_bonus_cents": number,"dispatch_round": number,"dispatch_started_at": string | null,"dropoff_photo": string | null,"dropoff_photo_at": string | null,"free_delivery_store_cents": number,"has_drink": boolean,"id": string,"launched_by": string | null,"notes": string | null,"number": number,"on_delivery_holder": string | null,"own_delivery": boolean,"partner_accepted_at": string | null,"partner_amount_cents": number | null,"partner_at_customer_at": string | null,"partner_at_store_at": string | null,"partner_bonus_cents": number,"partner_id": string | null,"partner_km": number | null,"payment_method": Database["public"]['Enums']["payment_method"],"rush_at": string | null,"scheduled_for": string | null,"service_fee_cents": number,"source": string,"status": Database["public"]['Enums']["order_status"],"store_id": string,"subtotal_cents": number,"total_cents": number,"type": Database["public"]['Enums']["order_type"],"unattended_fee_cents": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_snapshot"?: Json | null,"cancel_reason"?: string | null,"card_kind"?: string | null,"cashback_earn_cents"?: number,"cashback_used_cents"?: number,"change_for_cents"?: number | null,"city_id": string,"client_key"?: string | null,"code_attempts"?: number,"commission_cents"?: number,"coupon_id"?: string | null,"courier_late_at"?: string | null,"created_at"?: string,"customer_id": string,"delivery_code"?: string,"delivery_code_required"?: boolean,"delivery_fee_cents"?: number,"delivery_surcharge_cents"?: number,"discount_cents"?: number,"discount_store_cents"?: number,"dispatch_alert"?: boolean,"dispatch_bonus_cents"?: number,"dispatch_round"?: number,"dispatch_started_at"?: string | null,"dropoff_photo"?: string | null,"dropoff_photo_at"?: string | null,"free_delivery_store_cents"?: number,"has_drink"?: boolean,"id"?: string,"launched_by"?: string | null,"notes"?: string | null,"number"?: number,"on_delivery_holder"?: string | null,"own_delivery"?: boolean,"partner_accepted_at"?: string | null,"partner_amount_cents"?: number | null,"partner_at_customer_at"?: string | null,"partner_at_store_at"?: string | null,"partner_bonus_cents"?: number,"partner_id"?: string | null,"partner_km"?: number | null,"payment_method": Database["public"]['Enums']["payment_method"],"rush_at"?: string | null,"scheduled_for"?: string | null,"service_fee_cents"?: number,"source"?: string,"status"?: Database["public"]['Enums']["order_status"],"store_id": string,"subtotal_cents": number,"total_cents": number,"type"?: Database["public"]['Enums']["order_type"],"unattended_fee_cents"?: number,"updated_at"?: string
                  }
                  Update: {
                    "address_snapshot"?: Json | null,"cancel_reason"?: string | null,"card_kind"?: string | null,"cashback_earn_cents"?: number,"cashback_used_cents"?: number,"change_for_cents"?: number | null,"city_id"?: string,"client_key"?: string | null,"code_attempts"?: number,"commission_cents"?: number,"coupon_id"?: string | null,"courier_late_at"?: string | null,"created_at"?: string,"customer_id"?: string,"delivery_code"?: string,"delivery_code_required"?: boolean,"delivery_fee_cents"?: number,"delivery_surcharge_cents"?: number,"discount_cents"?: number,"discount_store_cents"?: number,"dispatch_alert"?: boolean,"dispatch_bonus_cents"?: number,"dispatch_round"?: number,"dispatch_started_at"?: string | null,"dropoff_photo"?: string | null,"dropoff_photo_at"?: string | null,"free_delivery_store_cents"?: number,"has_drink"?: boolean,"id"?: string,"launched_by"?: string | null,"notes"?: string | null,"number"?: number,"on_delivery_holder"?: string | null,"own_delivery"?: boolean,"partner_accepted_at"?: string | null,"partner_amount_cents"?: number | null,"partner_at_customer_at"?: string | null,"partner_at_store_at"?: string | null,"partner_bonus_cents"?: number,"partner_id"?: string | null,"partner_km"?: number | null,"payment_method"?: Database["public"]['Enums']["payment_method"],"rush_at"?: string | null,"scheduled_for"?: string | null,"service_fee_cents"?: number,"source"?: string,"status"?: Database["public"]['Enums']["order_status"],"store_id"?: string,"subtotal_cents"?: number,"total_cents"?: number,"type"?: Database["public"]['Enums']["order_type"],"unattended_fee_cents"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_launched_by_fkey"
      columns: ["launched_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_adjustments": {
                  Row: {
                    "canceled_at": string | null,"city_id": string,"created_at": string,"created_by": string | null,"first_week": string,"id": string,"installments": number,"kind": string,"note": string | null,"partner_id": string,"total_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "canceled_at"?: string | null,"city_id": string,"created_at"?: string,"created_by"?: string | null,"first_week": string,"id"?: string,"installments"?: number,"kind": string,"note"?: string | null,"partner_id": string,"total_cents": number
                  }
                  Update: {
                    "canceled_at"?: string | null,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"first_week"?: string,"id"?: string,"installments"?: number,"kind"?: string,"note"?: string | null,"partner_id"?: string,"total_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_adjustments_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_adjustments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_adjustments_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_blocks": {
                  Row: {
                    "city_id": string,"created_at": string,"customer_id": string,"partner_id": string,"reason": string | null,"ride_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"customer_id": string,"partner_id": string,"reason"?: string | null,"ride_id"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"customer_id"?: string,"partner_id"?: string,"reason"?: string | null,"ride_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_blocks_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_blocks_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_blocks_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_blocks_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_calls": {
                  Row: {
                    "bonus_cents": number,"called": number,"city_id": string,"created_at": string,"created_by": string | null,"id": string,"kind": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bonus_cents"?: number,"called"?: number,"city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string
                  }
                  Update: {
                    "bonus_cents"?: number,"called"?: number,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_calls_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_calls_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_cases": {
                  Row: {
                    "city_id": string,"decided_at": string | null,"decided_by": string | null,"decision": string | null,"decision_note": string | null,"defense": string | null,"defense_at": string | null,"defense_due": string,"defense_evidence": (string)[],"details": string,"evidence": (string)[],"held_at": string | null,"held_by": string | null,"hold_note": string | null,"id": string,"opened_at": string,"opened_by": string,"order_id": string | null,"partner_id": string,"reason": string,"restored_at": string | null,"suspend_days": number | null,"suspend_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"decided_at"?: string | null,"decided_by"?: string | null,"decision"?: string | null,"decision_note"?: string | null,"defense"?: string | null,"defense_at"?: string | null,"defense_due": string,"defense_evidence"?: (string)[],"details": string,"evidence"?: (string)[],"held_at"?: string | null,"held_by"?: string | null,"hold_note"?: string | null,"id"?: string,"opened_at"?: string,"opened_by": string,"order_id"?: string | null,"partner_id": string,"reason": string,"restored_at"?: string | null,"suspend_days"?: number | null,"suspend_until"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision"?: string | null,"decision_note"?: string | null,"defense"?: string | null,"defense_at"?: string | null,"defense_due"?: string,"defense_evidence"?: (string)[],"details"?: string,"evidence"?: (string)[],"held_at"?: string | null,"held_by"?: string | null,"hold_note"?: string | null,"id"?: string,"opened_at"?: string,"opened_by"?: string,"order_id"?: string | null,"partner_id"?: string,"reason"?: string,"restored_at"?: string | null,"suspend_days"?: number | null,"suspend_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_cases_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_cases_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_cases_held_by_fkey"
      columns: ["held_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_cases_opened_by_fkey"
      columns: ["opened_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_cases_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_cases_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_goals": {
                  Row: {
                    "active": boolean,"bonus_cents": number,"city_id": string,"created_at": string,"from_time": string | null,"id": string,"kind": string,"period": string,"target": number,"title": string,"until_time": string | null,"weekdays": (number)[] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"bonus_cents": number,"city_id": string,"created_at"?: string,"from_time"?: string | null,"id"?: string,"kind"?: string,"period": string,"target": number,"title": string,"until_time"?: string | null,"weekdays"?: (number)[] | null
                  }
                  Update: {
                    "active"?: boolean,"bonus_cents"?: number,"city_id"?: string,"created_at"?: string,"from_time"?: string | null,"id"?: string,"kind"?: string,"period"?: string,"target"?: number,"title"?: string,"until_time"?: string | null,"weekdays"?: (number)[] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_goals_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_invites": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"approved_by_admin": boolean,"city_id": string,"cpf": string,"created_at": string,"created_by": string | null,"documents": NonNullable<Json>,"full_name": string,"id": string,"phone_key": string,"pix_key": string,"plate": string | null,"vehicle": Database["public"]['Enums']["vehicle_type"],"vehicle_model": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"approved_by_admin"?: boolean,"city_id": string,"cpf": string,"created_at"?: string,"created_by"?: string | null,"documents"?: NonNullable<Json>,"full_name": string,"id"?: string,"phone_key": string,"pix_key": string,"plate"?: string | null,"vehicle"?: Database["public"]['Enums']["vehicle_type"],"vehicle_model"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"approved_by_admin"?: boolean,"city_id"?: string,"cpf"?: string,"created_at"?: string,"created_by"?: string | null,"documents"?: NonNullable<Json>,"full_name"?: string,"id"?: string,"phone_key"?: string,"pix_key"?: string,"plate"?: string | null,"vehicle"?: Database["public"]['Enums']["vehicle_type"],"vehicle_model"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_invites_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_invites_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_notice_reads": {
                  Row: {
                    "notice_id": string,"partner_id": string,"read_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "notice_id": string,"partner_id": string,"read_at"?: string
                  }
                  Update: {
                    "notice_id"?: string,"partner_id"?: string,"read_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_notice_reads_notice_id_fkey"
      columns: ["notice_id"]
isOneToOne: false
      referencedRelation: "partner_notices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_notice_reads_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_notices": {
                  Row: {
                    "archived_at": string | null,"body": string,"city_id": string,"created_at": string,"created_by": string | null,"id": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"body": string,"city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"title": string
                  }
                  Update: {
                    "archived_at"?: string | null,"body"?: string,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_notices_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_notices_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_personal_goals": {
                  Row: {
                    "kind": string,"partner_id": string,"period": string,"target": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "kind": string,"partner_id": string,"period": string,"target": number,"updated_at"?: string
                  }
                  Update: {
                    "kind"?: string,"partner_id"?: string,"period"?: string,"target"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_personal_goals_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: true
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_pix_requests": {
                  Row: {
                    "city_id": string,"created_at": string,"id": string,"new_key": string,"old_key": string | null,"partner_id": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"id"?: string,"new_key": string,"old_key"?: string | null,"partner_id": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"id"?: string,"new_key"?: string,"old_key"?: string | null,"partner_id"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_pix_requests_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_pix_requests_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_pix_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_restrictions": {
                  Row: {
                    "blocked_payment_methods": (Database["public"]['Enums']["payment_method"])[],"blocked_store_ids": (string)[],"city_id": string,"max_orders": number | null,"only_neighborhood_ids": (string)[],"only_store_ids": (string)[],"partner_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_payment_methods"?: (Database["public"]['Enums']["payment_method"])[],"blocked_store_ids"?: (string)[],"city_id": string,"max_orders"?: number | null,"only_neighborhood_ids"?: (string)[],"only_store_ids"?: (string)[],"partner_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "blocked_payment_methods"?: (Database["public"]['Enums']["payment_method"])[],"blocked_store_ids"?: (string)[],"city_id"?: string,"max_orders"?: number | null,"only_neighborhood_ids"?: (string)[],"only_store_ids"?: (string)[],"partner_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_restrictions_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_restrictions_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: true
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_restrictions_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_sessions": {
                  Row: {
                    "city_id": string,"ended_at": string | null,"id": number,"partner_id": string,"started_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"ended_at"?: string | null,"id"?: never,"partner_id": string,"started_at"?: string
                  }
                  Update: {
                    "city_id"?: string,"ended_at"?: string | null,"id"?: never,"partner_id"?: string,"started_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_sessions_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_sessions_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"partners": {
                  Row: {
                    "accept_rate": number | null,"address": string | null,"city_id": string,"contract_accepted_at": string | null,"created_at": string,"documents": NonNullable<Json>,"id": string,"moto_only": boolean,"offline_auto_at": string | null,"online": boolean,"pix_key": string | null,"plate": string | null,"position": unknown,"position_updated_at": string | null,"rating": number | null,"review_note": string | null,"status": Database["public"]['Enums']["partner_status"],"tip_pix_key": string | null,"vehicle": Database["public"]['Enums']["vehicle_type"],"vehicle_color": string | null,"vehicle_model": string | null,"vehicle_year": number | null,"work_mode": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_rate"?: number | null,"address"?: string | null,"city_id": string,"contract_accepted_at"?: string | null,"created_at"?: string,"documents"?: NonNullable<Json>,"id": string,"moto_only"?: boolean,"offline_auto_at"?: string | null,"online"?: boolean,"pix_key"?: string | null,"plate"?: string | null,"position"?: unknown,"position_updated_at"?: string | null,"rating"?: number | null,"review_note"?: string | null,"status"?: Database["public"]['Enums']["partner_status"],"tip_pix_key"?: string | null,"vehicle"?: Database["public"]['Enums']["vehicle_type"],"vehicle_color"?: string | null,"vehicle_model"?: string | null,"vehicle_year"?: number | null,"work_mode"?: string
                  }
                  Update: {
                    "accept_rate"?: number | null,"address"?: string | null,"city_id"?: string,"contract_accepted_at"?: string | null,"created_at"?: string,"documents"?: NonNullable<Json>,"id"?: string,"moto_only"?: boolean,"offline_auto_at"?: string | null,"online"?: boolean,"pix_key"?: string | null,"plate"?: string | null,"position"?: unknown,"position_updated_at"?: string | null,"rating"?: number | null,"review_note"?: string | null,"status"?: Database["public"]['Enums']["partner_status"],"tip_pix_key"?: string | null,"vehicle"?: Database["public"]['Enums']["vehicle_type"],"vehicle_color"?: string | null,"vehicle_model"?: string | null,"vehicle_year"?: number | null,"work_mode"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "partners_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partners_id_fkey"
      columns: ["id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_cents": number,"created_at": string,"expires_at": string | null,"gateway": string,"gateway_closed": boolean,"gateway_id": string | null,"id": string,"invoice_url": string | null,"method": Database["public"]['Enums']["payment_method"],"order_id": string,"pix_image": string | null,"pix_payload": string | null,"split": NonNullable<Json>,"status": Database["public"]['Enums']["payment_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"expires_at"?: string | null,"gateway"?: string,"gateway_closed"?: boolean,"gateway_id"?: string | null,"id"?: string,"invoice_url"?: string | null,"method": Database["public"]['Enums']["payment_method"],"order_id": string,"pix_image"?: string | null,"pix_payload"?: string | null,"split"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"expires_at"?: string | null,"gateway"?: string,"gateway_closed"?: boolean,"gateway_id"?: string | null,"id"?: string,"invoice_url"?: string | null,"method"?: Database["public"]['Enums']["payment_method"],"order_id"?: string,"pix_image"?: string | null,"pix_payload"?: string | null,"split"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"payouts": {
                  Row: {
                    "amount_cents": number,"city_id": string,"created_at": string,"details": NonNullable<Json>,"due_date": string | null,"id": string,"owner_id": string,"owner_type": Database["public"]['Enums']["wallet_owner_type"],"paid_at": string | null,"paid_by": string | null,"period_end": string,"receipt_url": string | null,"status": string,"updated_at": string,"warned_at": string | null,"week": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"city_id": string,"created_at"?: string,"details"?: NonNullable<Json>,"due_date"?: string | null,"id"?: string,"owner_id": string,"owner_type": Database["public"]['Enums']["wallet_owner_type"],"paid_at"?: string | null,"paid_by"?: string | null,"period_end": string,"receipt_url"?: string | null,"status"?: string,"updated_at"?: string,"warned_at"?: string | null,"week": string
                  }
                  Update: {
                    "amount_cents"?: number,"city_id"?: string,"created_at"?: string,"details"?: NonNullable<Json>,"due_date"?: string | null,"id"?: string,"owner_id"?: string,"owner_type"?: Database["public"]['Enums']["wallet_owner_type"],"paid_at"?: string | null,"paid_by"?: string | null,"period_end"?: string,"receipt_url"?: string | null,"status"?: string,"updated_at"?: string,"warned_at"?: string | null,"week"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payouts_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payouts_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"peak_reports": {
                  Row: {
                    "city_id": string,"created_at": string,"ended_at": string | null,"had_window": boolean,"id": string,"last_peak_at": string,"started_at": string,"summary": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"ended_at"?: string | null,"had_window"?: boolean,"id"?: string,"last_peak_at": string,"started_at": string,"summary"?: Json | null
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"ended_at"?: string | null,"had_window"?: boolean,"id"?: string,"last_peak_at"?: string,"started_at"?: string,"summary"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "peak_reports_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"peak_windows": {
                  Row: {
                    "city_id": string,"created_at": string,"end_time": string,"id": string,"max_partners": number | null,"start_time": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"end_time": string,"id"?: string,"max_partners"?: number | null,"start_time": string,"weekday": number
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"end_time"?: string,"id"?: string,"max_partners"?: number | null,"start_time"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "peak_windows_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"personal_data_access": {
                  Row: {
                    "actor_id": string,"at": string,"city_id": string,"field": string,"id": number,"order_id": string | null,"subject_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id": string,"at"?: string,"city_id": string,"field": string,"id"?: never,"order_id"?: string | null,"subject_id": string
                  }
                  Update: {
                    "actor_id"?: string,"at"?: string,"city_id"?: string,"field"?: string,"id"?: never,"order_id"?: string | null,"subject_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "personal_data_access_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "personal_data_access_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "personal_data_access_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "personal_data_access_subject_id_fkey"
      columns: ["subject_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"phone_changes": {
                  Row: {
                    "approved_by": string | null,"done_at": string | null,"id": string,"method": string,"new_phone": string,"old_phone": string | null,"profile_id": string,"reason": string | null,"requested_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_by"?: string | null,"done_at"?: string | null,"id"?: string,"method": string,"new_phone": string,"old_phone"?: string | null,"profile_id": string,"reason"?: string | null,"requested_at"?: string
                  }
                  Update: {
                    "approved_by"?: string | null,"done_at"?: string | null,"id"?: string,"method"?: string,"new_phone"?: string,"old_phone"?: string | null,"profile_id"?: string,"reason"?: string | null,"requested_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "phone_changes_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "phone_changes_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_categories": {
                  Row: {
                    "active": boolean,"created_at": string,"id": string,"name": string,"position": number,"segment": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name": string,"position"?: number,"segment": string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"position"?: number,"segment"?: string
                  }
                  Relationships: [
                    
                  ]
                },"print_jobs": {
                  Row: {
                    "city_id": string,"copies": number,"created_at": string,"id": string,"item_ids": (string)[] | null,"order_id": string,"printed_at": string | null,"printer": string | null,"printer_id": string | null,"reason": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"copies"?: number,"created_at"?: string,"id"?: string,"item_ids"?: (string)[] | null,"order_id": string,"printed_at"?: string | null,"printer"?: string | null,"printer_id"?: string | null,"reason"?: string,"store_id": string
                  }
                  Update: {
                    "city_id"?: string,"copies"?: number,"created_at"?: string,"id"?: string,"item_ids"?: (string)[] | null,"order_id"?: string,"printed_at"?: string | null,"printer"?: string | null,"printer_id"?: string | null,"reason"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "print_jobs_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "print_jobs_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "print_jobs_printer_id_fkey"
      columns: ["printer_id"]
isOneToOne: false
      referencedRelation: "store_printers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "print_jobs_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"product_components": {
                  Row: {
                    "component_id": string,"position": number,"product_id": string,"quantity": number
                  }
                  ComputedFields: never
                  Insert: {
                    "component_id": string,"position"?: number,"product_id": string,"quantity"?: number
                  }
                  Update: {
                    "component_id"?: string,"position"?: number,"product_id"?: string,"quantity"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_components_component_id_fkey"
      columns: ["component_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_components_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "active": boolean,"adults_only": boolean,"available_from": string | null,"available_to": string | null,"barcode": string | null,"batch": string | null,"category_id": string | null,"combo_discount_bp": number | null,"custom_fields": NonNullable<Json>,"description": string | null,"expires_on": string | null,"id": string,"is_drink": boolean,"name": string,"original_price_cents": number | null,"photo_url": string | null,"pizza_size": string | null,"position": number,"price_cents": number,"print_description": boolean,"promo_ends_at": string | null,"sold_out_until": string | null,"stock": number | null,"stock_min": number | null,"store_id": string,"suggested_ids": (string)[],"unit": string,"weight_min_grams": number | null,"weight_step_grams": number | null,"product_available": boolean | null
                  }
                  ComputedFields: "product_available"
                  Insert: {
                    "active"?: boolean,"adults_only"?: boolean,"available_from"?: string | null,"available_to"?: string | null,"barcode"?: string | null,"batch"?: string | null,"category_id"?: string | null,"combo_discount_bp"?: number | null,"custom_fields"?: NonNullable<Json>,"description"?: string | null,"expires_on"?: string | null,"id"?: string,"is_drink"?: boolean,"name": string,"original_price_cents"?: number | null,"photo_url"?: string | null,"pizza_size"?: string | null,"position"?: number,"price_cents": number,"print_description"?: boolean,"promo_ends_at"?: string | null,"sold_out_until"?: string | null,"stock"?: number | null,"stock_min"?: number | null,"store_id": string,"suggested_ids"?: (string)[],"unit"?: string,"weight_min_grams"?: number | null,"weight_step_grams"?: number | null
                  }
                  Update: {
                    "active"?: boolean,"adults_only"?: boolean,"available_from"?: string | null,"available_to"?: string | null,"barcode"?: string | null,"batch"?: string | null,"category_id"?: string | null,"combo_discount_bp"?: number | null,"custom_fields"?: NonNullable<Json>,"description"?: string | null,"expires_on"?: string | null,"id"?: string,"is_drink"?: boolean,"name"?: string,"original_price_cents"?: number | null,"photo_url"?: string | null,"pizza_size"?: string | null,"position"?: number,"price_cents"?: number,"print_description"?: boolean,"promo_ends_at"?: string | null,"sold_out_until"?: string | null,"stock"?: number | null,"stock_min"?: number | null,"store_id"?: string,"suggested_ids"?: (string)[],"unit"?: string,"weight_min_grams"?: number | null,"weight_step_grams"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "menu_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "birth_date": string | null,"city_id": string | null,"cpf": string | null,"created_at": string,"email": string | null,"full_name": string | null,"gateway_customer_id": string | null,"id": string,"marketing_consent": boolean,"marketing_email_consent": boolean,"marketing_email_consent_at": string | null,"notify_prefs": NonNullable<Json>,"phone": string | null,"referral_code": string | null,"referred_by": string | null,"terms_accepted_at": string | null,"terms_version": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "birth_date"?: string | null,"city_id"?: string | null,"cpf"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"gateway_customer_id"?: string | null,"id": string,"marketing_consent"?: boolean,"marketing_email_consent"?: boolean,"marketing_email_consent_at"?: string | null,"notify_prefs"?: NonNullable<Json>,"phone"?: string | null,"referral_code"?: string | null,"referred_by"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "birth_date"?: string | null,"city_id"?: string | null,"cpf"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"gateway_customer_id"?: string | null,"id"?: string,"marketing_consent"?: boolean,"marketing_email_consent"?: boolean,"marketing_email_consent_at"?: string | null,"notify_prefs"?: NonNullable<Json>,"phone"?: string | null,"referral_code"?: string | null,"referred_by"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_referred_by_fkey"
      columns: ["referred_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"push_outbox": {
                  Row: {
                    "body": string,"city_id": string,"created_at": string,"data": NonNullable<Json>,"error": string | null,"expires_at": string,"id": string,"kind": string,"profile_id": string,"ref": string,"sent_at": string | null,"status": string,"target": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"city_id": string,"created_at"?: string,"data"?: NonNullable<Json>,"error"?: string | null,"expires_at": string,"id"?: string,"kind": string,"profile_id": string,"ref": string,"sent_at"?: string | null,"status"?: string,"target": string,"title": string
                  }
                  Update: {
                    "body"?: string,"city_id"?: string,"created_at"?: string,"data"?: NonNullable<Json>,"error"?: string | null,"expires_at"?: string,"id"?: string,"kind"?: string,"profile_id"?: string,"ref"?: string,"sent_at"?: string | null,"status"?: string,"target"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_outbox_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "push_outbox_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"push_tokens": {
                  Row: {
                    "platform": string,"profile_id": string,"target": string,"token": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "platform"?: string,"profile_id": string,"target"?: string,"token": string,"updated_at"?: string
                  }
                  Update: {
                    "platform"?: string,"profile_id"?: string,"target"?: string,"token"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_tokens_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"raffle_draws": {
                  Row: {
                    "city_id": string,"claim_until": string,"claimed_at": string | null,"customer_id": string,"delivered_at": string | null,"delivered_by": string | null,"drawn_at": string,"id": string,"position": number,"raffle_id": string,"status": Database["public"]['Enums']["raffle_draw_status"],"ticket_id": string,"tickets_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"claim_until": string,"claimed_at"?: string | null,"customer_id": string,"delivered_at"?: string | null,"delivered_by"?: string | null,"drawn_at"?: string,"id"?: string,"position": number,"raffle_id": string,"status"?: Database["public"]['Enums']["raffle_draw_status"],"ticket_id": string,"tickets_count": number
                  }
                  Update: {
                    "city_id"?: string,"claim_until"?: string,"claimed_at"?: string | null,"customer_id"?: string,"delivered_at"?: string | null,"delivered_by"?: string | null,"drawn_at"?: string,"id"?: string,"position"?: number,"raffle_id"?: string,"status"?: Database["public"]['Enums']["raffle_draw_status"],"ticket_id"?: string,"tickets_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "raffle_draws_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffle_draws_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffle_draws_delivered_by_fkey"
      columns: ["delivered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffle_draws_raffle_id_fkey"
      columns: ["raffle_id"]
isOneToOne: false
      referencedRelation: "raffles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffle_draws_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "raffle_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"raffle_tickets": {
                  Row: {
                    "city_id": string,"created_at": string,"customer_id": string,"id": string,"number": number,"order_id": string,"raffle_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"customer_id": string,"id"?: string,"number": number,"order_id": string,"raffle_id": string
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"customer_id"?: string,"id"?: string,"number"?: number,"order_id"?: string,"raffle_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "raffle_tickets_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffle_tickets_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffle_tickets_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffle_tickets_raffle_id_fkey"
      columns: ["raffle_id"]
isOneToOne: false
      referencedRelation: "raffles"
      referencedColumns: ["id"]
    }
                  ]
                },"raffles": {
                  Row: {
                    "city_id": string,"claim_days": number,"created_at": string,"created_by": string | null,"draw_at": string,"drawn_at": string | null,"ends_at": string,"id": string,"min_order_cents": number,"prize": string,"starts_at": string,"status": Database["public"]['Enums']["raffle_status"],"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"claim_days"?: number,"created_at"?: string,"created_by"?: string | null,"draw_at": string,"drawn_at"?: string | null,"ends_at": string,"id"?: string,"min_order_cents"?: number,"prize": string,"starts_at": string,"status"?: Database["public"]['Enums']["raffle_status"],"title": string
                  }
                  Update: {
                    "city_id"?: string,"claim_days"?: number,"created_at"?: string,"created_by"?: string | null,"draw_at"?: string,"drawn_at"?: string | null,"ends_at"?: string,"id"?: string,"min_order_cents"?: number,"prize"?: string,"starts_at"?: string,"status"?: Database["public"]['Enums']["raffle_status"],"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "raffles_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "raffles_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"refunds": {
                  Row: {
                    "amount_cents": number,"approved_by": string | null,"attempts": number,"created_at": string,"gateway_id": string | null,"id": string,"issue_id": string | null,"payment_id": string,"reason": string,"status": Database["public"]['Enums']["refund_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"approved_by"?: string | null,"attempts"?: number,"created_at"?: string,"gateway_id"?: string | null,"id"?: string,"issue_id"?: string | null,"payment_id": string,"reason": string,"status"?: Database["public"]['Enums']["refund_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"approved_by"?: string | null,"attempts"?: number,"created_at"?: string,"gateway_id"?: string | null,"id"?: string,"issue_id"?: string | null,"payment_id"?: string,"reason"?: string,"status"?: Database["public"]['Enums']["refund_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_issue_id_fkey"
      columns: ["issue_id"]
isOneToOne: false
      referencedRelation: "order_issues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"reviews": {
                  Row: {
                    "city_id": string,"comment": string | null,"created_at": string,"customer_id": string,"hidden": boolean,"id": string,"order_id": string,"partner_rating": number | null,"store_id": string,"store_rating": number | null,"store_reply": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"comment"?: string | null,"created_at"?: string,"customer_id": string,"hidden"?: boolean,"id"?: string,"order_id": string,"partner_rating"?: number | null,"store_id": string,"store_rating"?: number | null,"store_reply"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"comment"?: string | null,"created_at"?: string,"customer_id"?: string,"hidden"?: boolean,"id"?: string,"order_id"?: string,"partner_rating"?: number | null,"store_id"?: string,"store_rating"?: number | null,"store_reply"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviews_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_events": {
                  Row: {
                    "at": string,"by_profile": string | null,"city_id": string,"id": string,"note": string | null,"ride_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"by_profile"?: string | null,"city_id": string,"id"?: string,"note"?: string | null,"ride_id": string,"status": string
                  }
                  Update: {
                    "at"?: string,"by_profile"?: string | null,"city_id"?: string,"id"?: string,"note"?: string | null,"ride_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_events_by_profile_fkey"
      columns: ["by_profile"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_events_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_events_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_fees": {
                  Row: {
                    "amount_cents": number,"charged_ride_id": string | null,"city_id": string,"created_at": string,"customer_id": string,"id": string,"partner_id": string,"ride_id": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"charged_ride_id"?: string | null,"city_id": string,"created_at"?: string,"customer_id": string,"id"?: string,"partner_id": string,"ride_id": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"charged_ride_id"?: string | null,"city_id"?: string,"created_at"?: string,"customer_id"?: string,"id"?: string,"partner_id"?: string,"ride_id"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_fees_charged_ride_id_fkey"
      columns: ["charged_ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_fees_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_fees_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_fees_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_fees_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: true
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_messages": {
                  Row: {
                    "body": string,"city_id": string,"created_at": string,"id": number,"ride_id": string,"sender_id": string,"sender_role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"city_id": string,"created_at"?: string,"id"?: never,"ride_id": string,"sender_id": string,"sender_role": string
                  }
                  Update: {
                    "body"?: string,"city_id"?: string,"created_at"?: string,"id"?: never,"ride_id"?: string,"sender_id"?: string,"sender_role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_messages_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_messages_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_schedules": {
                  Row: {
                    "args": NonNullable<Json>,"city_id": string,"created_at": string,"customer_id": string,"dropoff_neighborhood": string | null,"estimate_cents": number,"fail_reason": string | null,"id": string,"kind": string,"pickup_neighborhood": string | null,"ride_id": string | null,"scheduled_for": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "args": NonNullable<Json>,"city_id": string,"created_at"?: string,"customer_id": string,"dropoff_neighborhood"?: string | null,"estimate_cents": number,"fail_reason"?: string | null,"id"?: string,"kind": string,"pickup_neighborhood"?: string | null,"ride_id"?: string | null,"scheduled_for": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "args"?: NonNullable<Json>,"city_id"?: string,"created_at"?: string,"customer_id"?: string,"dropoff_neighborhood"?: string | null,"estimate_cents"?: number,"fail_reason"?: string | null,"id"?: string,"kind"?: string,"pickup_neighborhood"?: string | null,"ride_id"?: string | null,"scheduled_for"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_schedules_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_schedules_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_schedules_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_settings": {
                  Row: {
                    "base_cents": number,"cancel_fee_cents": number,"cancel_free_minutes": number,"city_id": string,"commission_bp": number,"commission_fixed_cents": number,"commission_mode": string,"enabled": boolean,"extra_cents": number,"first_ride_top_rated": boolean,"flat_cents": number,"flat_enabled": boolean,"flat_km": number,"holiday_bp": number,"kind": string,"loss_paid_by": string,"max_declared_cents": number,"max_km": number,"max_surcharge_bp": number,"min_cents": number,"night_bp": number,"pause_note": string | null,"paused": boolean,"paused_until": string | null,"per_km_cents": number,"photo_proof": boolean,"pickup_code": boolean,"rain_bp": number,"return_bp": number,"round_trip_bp": number,"search_minutes": number,"size_g_cents": number,"size_m_cents": number,"stop_cents": number,"updated_at": string,"updated_by": string | null,"wait_free_minutes": number,"wait_per_minute_cents": number,"women_option": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "base_cents"?: number,"cancel_fee_cents"?: number,"cancel_free_minutes"?: number,"city_id": string,"commission_bp"?: number,"commission_fixed_cents"?: number,"commission_mode"?: string,"enabled"?: boolean,"extra_cents"?: number,"first_ride_top_rated"?: boolean,"flat_cents"?: number,"flat_enabled"?: boolean,"flat_km"?: number,"holiday_bp"?: number,"kind": string,"loss_paid_by"?: string,"max_declared_cents"?: number,"max_km"?: number,"max_surcharge_bp"?: number,"min_cents"?: number,"night_bp"?: number,"pause_note"?: string | null,"paused"?: boolean,"paused_until"?: string | null,"per_km_cents"?: number,"photo_proof"?: boolean,"pickup_code"?: boolean,"rain_bp"?: number,"return_bp"?: number,"round_trip_bp"?: number,"search_minutes"?: number,"size_g_cents"?: number,"size_m_cents"?: number,"stop_cents"?: number,"updated_at"?: string,"updated_by"?: string | null,"wait_free_minutes"?: number,"wait_per_minute_cents"?: number,"women_option"?: boolean
                  }
                  Update: {
                    "base_cents"?: number,"cancel_fee_cents"?: number,"cancel_free_minutes"?: number,"city_id"?: string,"commission_bp"?: number,"commission_fixed_cents"?: number,"commission_mode"?: string,"enabled"?: boolean,"extra_cents"?: number,"first_ride_top_rated"?: boolean,"flat_cents"?: number,"flat_enabled"?: boolean,"flat_km"?: number,"holiday_bp"?: number,"kind"?: string,"loss_paid_by"?: string,"max_declared_cents"?: number,"max_km"?: number,"max_surcharge_bp"?: number,"min_cents"?: number,"night_bp"?: number,"pause_note"?: string | null,"paused"?: boolean,"paused_until"?: string | null,"per_km_cents"?: number,"photo_proof"?: boolean,"pickup_code"?: boolean,"rain_bp"?: number,"return_bp"?: number,"round_trip_bp"?: number,"search_minutes"?: number,"size_g_cents"?: number,"size_m_cents"?: number,"stop_cents"?: number,"updated_at"?: string,"updated_by"?: string | null,"wait_free_minutes"?: number,"wait_per_minute_cents"?: number,"women_option"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_settings_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_tips": {
                  Row: {
                    "amount_cents": number,"city_id": string,"created_at": string,"customer_id": string,"partner_id": string,"ride_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"city_id": string,"created_at"?: string,"customer_id": string,"partner_id": string,"ride_id": string
                  }
                  Update: {
                    "amount_cents"?: number,"city_id"?: string,"created_at"?: string,"customer_id"?: string,"partner_id"?: string,"ride_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_tips_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_tips_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_tips_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_tips_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: true
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_track_links": {
                  Row: {
                    "created_at": string,"created_by": string | null,"ride_id": string,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"ride_id": string,"token"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"ride_id"?: string,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_track_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_track_links_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: true
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"rides": {
                  Row: {
                    "accepted_at": string | null,"arrived_dropoff_at": string | null,"arrived_pickup_at": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"change_for_cents": number | null,"city_id": string,"code_attempts": number,"commission_cents": number,"contact_name": string | null,"contact_phone": string | null,"created_at": string,"customer_id": string,"customer_rating": number | null,"delivery_code": string,"destination_changes": number,"dispatch_alert": boolean,"dispatch_round": number,"dispatch_started_at": string | null,"distance_km": number,"dropoff": NonNullable<Json>,"dropoff_photo": string | null,"dropoff_point": unknown,"extra_cents": number,"finished_at": string | null,"first_ride": boolean,"id": string,"kind": string,"mode": string,"notes": string | null,"number": number,"package": NonNullable<Json>,"partner_cents": number,"partner_id": string | null,"payment_method": string,"picked_at": string | null,"pickup": NonNullable<Json>,"pickup_code": string,"pickup_code_attempts": number,"pickup_photo": string | null,"pickup_point": unknown,"price_cents": number,"prior_fee_cents": number,"problem": string | null,"proof_url": string | null,"quiet": boolean,"quote": NonNullable<Json>,"rating_comment": string | null,"received_by": string | null,"return_cents": number,"returned_at": string | null,"round_trip": boolean,"round_trip_cents": number,"sos_at": string | null,"sos_by": string | null,"status": string,"stop_alert_at": string | null,"stop_answer": string | null,"stop_point": unknown,"stop_since": string | null,"stops": NonNullable<Json>,"stops_cents": number,"updated_at": string,"wait_cents": number,"women_only": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"arrived_dropoff_at"?: string | null,"arrived_pickup_at"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"change_for_cents"?: number | null,"city_id": string,"code_attempts"?: number,"commission_cents": number,"contact_name"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"customer_id": string,"customer_rating"?: number | null,"delivery_code"?: string,"destination_changes"?: number,"dispatch_alert"?: boolean,"dispatch_round"?: number,"dispatch_started_at"?: string | null,"distance_km": number,"dropoff": NonNullable<Json>,"dropoff_photo"?: string | null,"dropoff_point": unknown,"extra_cents"?: number,"finished_at"?: string | null,"first_ride"?: boolean,"id"?: string,"kind": string,"mode": string,"notes"?: string | null,"number"?: number,"package"?: NonNullable<Json>,"partner_cents": number,"partner_id"?: string | null,"payment_method": string,"picked_at"?: string | null,"pickup": NonNullable<Json>,"pickup_code"?: string,"pickup_code_attempts"?: number,"pickup_photo"?: string | null,"pickup_point": unknown,"price_cents": number,"prior_fee_cents"?: number,"problem"?: string | null,"proof_url"?: string | null,"quiet"?: boolean,"quote"?: NonNullable<Json>,"rating_comment"?: string | null,"received_by"?: string | null,"return_cents"?: number,"returned_at"?: string | null,"round_trip"?: boolean,"round_trip_cents"?: number,"sos_at"?: string | null,"sos_by"?: string | null,"status"?: string,"stop_alert_at"?: string | null,"stop_answer"?: string | null,"stop_point"?: unknown,"stop_since"?: string | null,"stops"?: NonNullable<Json>,"stops_cents"?: number,"updated_at"?: string,"wait_cents"?: number,"women_only"?: boolean
                  }
                  Update: {
                    "accepted_at"?: string | null,"arrived_dropoff_at"?: string | null,"arrived_pickup_at"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"change_for_cents"?: number | null,"city_id"?: string,"code_attempts"?: number,"commission_cents"?: number,"contact_name"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"customer_id"?: string,"customer_rating"?: number | null,"delivery_code"?: string,"destination_changes"?: number,"dispatch_alert"?: boolean,"dispatch_round"?: number,"dispatch_started_at"?: string | null,"distance_km"?: number,"dropoff"?: NonNullable<Json>,"dropoff_photo"?: string | null,"dropoff_point"?: unknown,"extra_cents"?: number,"finished_at"?: string | null,"first_ride"?: boolean,"id"?: string,"kind"?: string,"mode"?: string,"notes"?: string | null,"number"?: number,"package"?: NonNullable<Json>,"partner_cents"?: number,"partner_id"?: string | null,"payment_method"?: string,"picked_at"?: string | null,"pickup"?: NonNullable<Json>,"pickup_code"?: string,"pickup_code_attempts"?: number,"pickup_photo"?: string | null,"pickup_point"?: unknown,"price_cents"?: number,"prior_fee_cents"?: number,"problem"?: string | null,"proof_url"?: string | null,"quiet"?: boolean,"quote"?: NonNullable<Json>,"rating_comment"?: string | null,"received_by"?: string | null,"return_cents"?: number,"returned_at"?: string | null,"round_trip"?: boolean,"round_trip_cents"?: number,"sos_at"?: string | null,"sos_by"?: string | null,"status"?: string,"stop_alert_at"?: string | null,"stop_answer"?: string | null,"stop_point"?: unknown,"stop_since"?: string | null,"stops"?: NonNullable<Json>,"stops_cents"?: number,"updated_at"?: string,"wait_cents"?: number,"women_only"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "rides_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rides_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rides_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    }
                  ]
                },"role_invites": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"city_id": string,"created_at": string,"created_by": string | null,"id": string,"permissions": (string)[],"person_name": string | null,"phone_key": string,"role": Database["public"]['Enums']["app_role"],"store_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"permissions"?: (string)[],"person_name"?: string | null,"phone_key": string,"role": Database["public"]['Enums']["app_role"],"store_id"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"permissions"?: (string)[],"person_name"?: string | null,"phone_key"?: string,"role"?: Database["public"]['Enums']["app_role"],"store_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_invites_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_invites_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_invites_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"safety_prefs": {
                  Row: {
                    "profile_id": string,"share_mode": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "profile_id": string,"share_mode"?: string,"updated_at"?: string
                  }
                  Update: {
                    "profile_id"?: string,"share_mode"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "safety_prefs_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"segments": {
                  Row: {
                    "active": boolean,"city_id": string,"icon": string | null,"id": string,"name": string,"position": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"city_id": string,"icon"?: string | null,"id"?: string,"name": string,"position"?: number
                  }
                  Update: {
                    "active"?: boolean,"city_id"?: string,"icon"?: string | null,"id"?: string,"name"?: string,"position"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "segments_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"shift_signups": {
                  Row: {
                    "city_id": string,"confirmed_at": string | null,"created_at": string,"id": string,"partner_id": string,"released_at": string | null,"slot_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"confirmed_at"?: string | null,"created_at"?: string,"id"?: string,"partner_id": string,"released_at"?: string | null,"slot_id": string,"status"?: string
                  }
                  Update: {
                    "city_id"?: string,"confirmed_at"?: string | null,"created_at"?: string,"id"?: string,"partner_id"?: string,"released_at"?: string | null,"slot_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shift_signups_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shift_signups_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "partners"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shift_signups_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: false
      referencedRelation: "shift_slots"
      referencedColumns: ["id"]
    }
                  ]
                },"shift_slots": {
                  Row: {
                    "capacity": number,"city_id": string,"created_at": string,"created_by": string | null,"ends_at": string,"id": string,"note": string | null,"starts_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity": number,"city_id": string,"created_at"?: string,"created_by"?: string | null,"ends_at": string,"id"?: string,"note"?: string | null,"starts_at": string
                  }
                  Update: {
                    "capacity"?: number,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string,"id"?: string,"note"?: string | null,"starts_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shift_slots_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shift_slots_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"special_hours": {
                  Row: {
                    "city_id": string,"closed": boolean,"closes_at": string | null,"created_at": string,"created_by": string | null,"day": string,"id": string,"note": string | null,"opens_at": string | null,"store_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"closed"?: boolean,"closes_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"day": string,"id"?: string,"note"?: string | null,"opens_at"?: string | null,"store_id"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"closed"?: boolean,"closes_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"day"?: string,"id"?: string,"note"?: string | null,"opens_at"?: string | null,"store_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "special_hours_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "special_hours_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "special_hours_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_hours": {
                  Row: {
                    "closes_at": string,"id": string,"opens_at": string,"store_id": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "closes_at": string,"id"?: string,"opens_at": string,"store_id": string,"weekday": number
                  }
                  Update: {
                    "closes_at"?: string,"id"?: string,"opens_at"?: string,"store_id"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_hours_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_invoice_marks": {
                  Row: {
                    "city_id": string,"issued_at": string,"marked_by": string | null,"month": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"issued_at"?: string,"marked_by"?: string | null,"month": string,"store_id": string
                  }
                  Update: {
                    "city_id"?: string,"issued_at"?: string,"marked_by"?: string | null,"month"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_invoice_marks_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_invoice_marks_marked_by_fkey"
      columns: ["marked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_invoice_marks_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_notice_reads": {
                  Row: {
                    "notice_id": string,"read_at": string,"read_by": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "notice_id": string,"read_at"?: string,"read_by": string,"store_id": string
                  }
                  Update: {
                    "notice_id"?: string,"read_at"?: string,"read_by"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_notice_reads_notice_id_fkey"
      columns: ["notice_id"]
isOneToOne: false
      referencedRelation: "store_notices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_notice_reads_read_by_fkey"
      columns: ["read_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_notice_reads_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_notices": {
                  Row: {
                    "archived_at": string | null,"body": string,"city_id": string,"created_at": string,"created_by": string | null,"id": string,"must_accept": boolean,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"body": string,"city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"must_accept"?: boolean,"title": string
                  }
                  Update: {
                    "archived_at"?: string | null,"body"?: string,"city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"must_accept"?: boolean,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_notices_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_notices_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"store_open_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"at": string,"city_id": string,"id": number,"reason": string | null,"store_id": string,"until": string | null,"who": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"at"?: string,"city_id": string,"id"?: never,"reason"?: string | null,"store_id": string,"until"?: string | null,"who": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"at"?: string,"city_id"?: string,"id"?: never,"reason"?: string | null,"store_id"?: string,"until"?: string | null,"who"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_open_log_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_open_log_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_pay_group_members": {
                  Row: {
                    "group_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"store_id": string
                  }
                  Update: {
                    "group_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_pay_group_members_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "store_pay_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_pay_group_members_store_id_fkey"
      columns: ["store_id"]
isOneToOne: true
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_pay_groups": {
                  Row: {
                    "city_id": string,"created_at": string,"created_by": string | null,"id": string,"name": string,"pix_holder": string | null,"pix_key": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"pix_holder"?: string | null,"pix_key"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"pix_holder"?: string | null,"pix_key"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_pay_groups_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_pay_groups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"store_printers": {
                  Row: {
                    "active": boolean,"category_ids": (string)[],"city_id": string,"copies": number,"created_at": string,"id": string,"last_seen_at": string | null,"mode": string,"name": string,"order_types": (Database["public"]['Enums']["order_type"])[],"position": number,"print_cancel": boolean,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"category_ids"?: (string)[],"city_id": string,"copies"?: number,"created_at"?: string,"id"?: string,"last_seen_at"?: string | null,"mode"?: string,"name": string,"order_types"?: (Database["public"]['Enums']["order_type"])[],"position"?: number,"print_cancel"?: boolean,"store_id": string
                  }
                  Update: {
                    "active"?: boolean,"category_ids"?: (string)[],"city_id"?: string,"copies"?: number,"created_at"?: string,"id"?: string,"last_seen_at"?: string | null,"mode"?: string,"name"?: string,"order_types"?: (Database["public"]['Enums']["order_type"])[],"position"?: number,"print_cancel"?: boolean,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_printers_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_printers_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_visits": {
                  Row: {
                    "city_id": string,"ended_at": string | null,"expires_at": string,"id": string,"profile_id": string,"started_at": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"ended_at"?: string | null,"expires_at": string,"id"?: string,"profile_id": string,"started_at"?: string,"store_id": string
                  }
                  Update: {
                    "city_id"?: string,"ended_at"?: string | null,"expires_at"?: string,"id"?: string,"profile_id"?: string,"started_at"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_visits_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_visits_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_visits_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"stores": {
                  Row: {
                    "accepts_delivery": boolean,"accepts_pickup": boolean,"accepts_scheduled": boolean,"address": string | null,"app_featured": boolean,"app_position": number | null,"billing_block_prev": Database["public"]['Enums']["store_status"] | null,"billing_blocked_at": string | null,"busy_extra_minutes": number,"busy_until": string | null,"card_held_by": string,"cash_held_by": string,"cashback_bp": number,"city_closed_by": string | null,"city_closed_reason": string | null,"city_closed_until": string | null,"city_id": string,"commission_bp": number,"cover_url": string | null,"created_at": string,"delivery_area": unknown,"document": string | null,"extra_segment_ids": (string)[],"free_delivery_above_cents": number | null,"free_delivery_paid_by": string,"gateway_account_id": string | null,"id": string,"is_open": boolean,"kanban_hidden": (string)[],"kitchen_auto_at": string | null,"kitchen_auto_kind": string | null,"launched_commission_bp": number | null,"location": unknown,"logo_url": string | null,"min_order_cents": number,"name": string,"own_delivery": boolean,"paused_until": string | null,"payment_methods": (Database["public"]['Enums']["payment_method"])[],"payout_frequency": string,"pix_key": string | null,"prep_minutes": number,"rating": number | null,"require_cpf": boolean,"review_note": string | null,"segment_id": string | null,"status": Database["public"]['Enums']["store_status"],"unattended_fee_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepts_delivery"?: boolean,"accepts_pickup"?: boolean,"accepts_scheduled"?: boolean,"address"?: string | null,"app_featured"?: boolean,"app_position"?: number | null,"billing_block_prev"?: Database["public"]['Enums']["store_status"] | null,"billing_blocked_at"?: string | null,"busy_extra_minutes"?: number,"busy_until"?: string | null,"card_held_by"?: string,"cash_held_by"?: string,"cashback_bp"?: number,"city_closed_by"?: string | null,"city_closed_reason"?: string | null,"city_closed_until"?: string | null,"city_id": string,"commission_bp"?: number,"cover_url"?: string | null,"created_at"?: string,"delivery_area"?: unknown,"document"?: string | null,"extra_segment_ids"?: (string)[],"free_delivery_above_cents"?: number | null,"free_delivery_paid_by"?: string,"gateway_account_id"?: string | null,"id"?: string,"is_open"?: boolean,"kanban_hidden"?: (string)[],"kitchen_auto_at"?: string | null,"kitchen_auto_kind"?: string | null,"launched_commission_bp"?: number | null,"location"?: unknown,"logo_url"?: string | null,"min_order_cents"?: number,"name": string,"own_delivery"?: boolean,"paused_until"?: string | null,"payment_methods"?: (Database["public"]['Enums']["payment_method"])[],"payout_frequency"?: string,"pix_key"?: string | null,"prep_minutes"?: number,"rating"?: number | null,"require_cpf"?: boolean,"review_note"?: string | null,"segment_id"?: string | null,"status"?: Database["public"]['Enums']["store_status"],"unattended_fee_cents"?: number
                  }
                  Update: {
                    "accepts_delivery"?: boolean,"accepts_pickup"?: boolean,"accepts_scheduled"?: boolean,"address"?: string | null,"app_featured"?: boolean,"app_position"?: number | null,"billing_block_prev"?: Database["public"]['Enums']["store_status"] | null,"billing_blocked_at"?: string | null,"busy_extra_minutes"?: number,"busy_until"?: string | null,"card_held_by"?: string,"cash_held_by"?: string,"cashback_bp"?: number,"city_closed_by"?: string | null,"city_closed_reason"?: string | null,"city_closed_until"?: string | null,"city_id"?: string,"commission_bp"?: number,"cover_url"?: string | null,"created_at"?: string,"delivery_area"?: unknown,"document"?: string | null,"extra_segment_ids"?: (string)[],"free_delivery_above_cents"?: number | null,"free_delivery_paid_by"?: string,"gateway_account_id"?: string | null,"id"?: string,"is_open"?: boolean,"kanban_hidden"?: (string)[],"kitchen_auto_at"?: string | null,"kitchen_auto_kind"?: string | null,"launched_commission_bp"?: number | null,"location"?: unknown,"logo_url"?: string | null,"min_order_cents"?: number,"name"?: string,"own_delivery"?: boolean,"paused_until"?: string | null,"payment_methods"?: (Database["public"]['Enums']["payment_method"])[],"payout_frequency"?: string,"pix_key"?: string | null,"prep_minutes"?: number,"rating"?: number | null,"require_cpf"?: boolean,"review_note"?: string | null,"segment_id"?: string | null,"status"?: Database["public"]['Enums']["store_status"],"unattended_fee_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "stores_city_closed_by_fkey"
      columns: ["city_closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stores_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stores_segment_id_fkey"
      columns: ["segment_id"]
isOneToOne: false
      referencedRelation: "segments"
      referencedColumns: ["id"]
    }
                  ]
                },"support_tickets": {
                  Row: {
                    "assistant_chat_id": string | null,"author_id": string,"body": string,"category": string,"city_id": string,"closed_at": string | null,"created_at": string,"id": string,"order_id": string | null,"photos": (string)[],"replied_at": string | null,"replied_by": string | null,"reply": string | null,"status": string,"store_id": string | null,"subject": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assistant_chat_id"?: string | null,"author_id": string,"body"?: string,"category"?: string,"city_id": string,"closed_at"?: string | null,"created_at"?: string,"id"?: string,"order_id"?: string | null,"photos"?: (string)[],"replied_at"?: string | null,"replied_by"?: string | null,"reply"?: string | null,"status"?: string,"store_id"?: string | null,"subject": string
                  }
                  Update: {
                    "assistant_chat_id"?: string | null,"author_id"?: string,"body"?: string,"category"?: string,"city_id"?: string,"closed_at"?: string | null,"created_at"?: string,"id"?: string,"order_id"?: string | null,"photos"?: (string)[],"replied_at"?: string | null,"replied_by"?: string | null,"reply"?: string | null,"status"?: string,"store_id"?: string | null,"subject"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_tickets_assistant_chat_id_fkey"
      columns: ["assistant_chat_id"]
isOneToOne: false
      referencedRelation: "assistant_chats"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_replied_by_fkey"
      columns: ["replied_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"trusted_contacts": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"phone": string,"position": number,"profile_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"phone": string,"position": number,"profile_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"phone"?: string,"position"?: number,"profile_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trusted_contacts_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_roles": {
                  Row: {
                    "city_id": string | null,"created_at": string,"id": string,"permissions": (string)[],"profile_id": string,"role": Database["public"]['Enums']["app_role"],"store_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id"?: string | null,"created_at"?: string,"id"?: string,"permissions"?: (string)[],"profile_id": string,"role": Database["public"]['Enums']["app_role"],"store_id"?: string | null
                  }
                  Update: {
                    "city_id"?: string | null,"created_at"?: string,"id"?: string,"permissions"?: (string)[],"profile_id"?: string,"role"?: Database["public"]['Enums']["app_role"],"store_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"wa_inbound": {
                  Row: {
                    "created_at": string,"wa_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"wa_id": string
                  }
                  Update: {
                    "created_at"?: string,"wa_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"wallet_entries": {
                  Row: {
                    "amount_cents": number,"city_id": string,"created_at": string,"id": string,"kind": string,"order_id": string | null,"owner_id": string,"owner_type": Database["public"]['Enums']["wallet_owner_type"],"ref": string | null,"ride_id": string | null,"week": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"city_id": string,"created_at"?: string,"id"?: string,"kind": string,"order_id"?: string | null,"owner_id": string,"owner_type": Database["public"]['Enums']["wallet_owner_type"],"ref"?: string | null,"ride_id"?: string | null,"week": string
                  }
                  Update: {
                    "amount_cents"?: number,"city_id"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"order_id"?: string | null,"owner_id"?: string,"owner_type"?: Database["public"]['Enums']["wallet_owner_type"],"ref"?: string | null,"ride_id"?: string | null,"week"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_entries_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_entries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_entries_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"wheel_prizes": {
                  Row: {
                    "active": boolean,"city_id": string,"created_at": string,"daily_limit": number | null,"id": string,"kind": Database["public"]['Enums']["wheel_prize_kind"],"label": string,"max_discount_cents": number | null,"min_order_cents": number,"position": number,"value": number,"weight": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"city_id": string,"created_at"?: string,"daily_limit"?: number | null,"id"?: string,"kind": Database["public"]['Enums']["wheel_prize_kind"],"label": string,"max_discount_cents"?: number | null,"min_order_cents"?: number,"position"?: number,"value"?: number,"weight": number
                  }
                  Update: {
                    "active"?: boolean,"city_id"?: string,"created_at"?: string,"daily_limit"?: number | null,"id"?: string,"kind"?: Database["public"]['Enums']["wheel_prize_kind"],"label"?: string,"max_discount_cents"?: number | null,"min_order_cents"?: number,"position"?: number,"value"?: number,"weight"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "wheel_prizes_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"wheel_spins": {
                  Row: {
                    "city_id": string,"coupon_id": string | null,"customer_id": string,"earned_at": string,"grant_key": string | null,"id": string,"order_id": string | null,"prize_id": string | null,"prize_kind": Database["public"]['Enums']["wheel_prize_kind"] | null,"prize_label": string | null,"prize_value": number | null,"reason": string,"seq": number,"spun_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": string,"coupon_id"?: string | null,"customer_id": string,"earned_at"?: string,"grant_key"?: string | null,"id"?: string,"order_id"?: string | null,"prize_id"?: string | null,"prize_kind"?: Database["public"]['Enums']["wheel_prize_kind"] | null,"prize_label"?: string | null,"prize_value"?: number | null,"reason"?: string,"seq"?: number,"spun_at"?: string | null
                  }
                  Update: {
                    "city_id"?: string,"coupon_id"?: string | null,"customer_id"?: string,"earned_at"?: string,"grant_key"?: string | null,"id"?: string,"order_id"?: string | null,"prize_id"?: string | null,"prize_kind"?: Database["public"]['Enums']["wheel_prize_kind"] | null,"prize_label"?: string | null,"prize_value"?: number | null,"reason"?: string,"seq"?: number,"spun_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "wheel_spins_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wheel_spins_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wheel_spins_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wheel_spins_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wheel_spins_prize_id_fkey"
      columns: ["prize_id"]
isOneToOne: false
      referencedRelation: "wheel_prizes"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "active_cities":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"name": string,"state": string
            }[]
                           },
"ai_usage_log":
{ Args: { "p_city": string,"p_input_tokens": number,"p_kind": string,"p_model": string,"p_output_tokens": number,"p_profile": string }; Returns: undefined
                           },
"apply_referral":
{ Args: { "code": string }; Returns: Json
                           },
"approve_refund":
{ Args: { "refund": string }; Returns: undefined
                           },
"assistant_answer":
{ Args: { "p_body": string,"p_chat": string,"p_input_tokens": number,"p_model": string,"p_output_tokens": number }; Returns: number
                           },
"assistant_handoff":
{ Args: { "p_category": string,"p_chat": string,"p_order_number"?: number,"p_summary": string }; Returns: Json
                           },
"assistant_orders":
{ Args: { "p_chat": string,"p_number"?: number }; Returns: Json
                           },
"assistant_partner_deliveries":
{ Args: { "p_chat": string }; Returns: Json
                           },
"assistant_partner_summary":
{ Args: { "p_chat": string }; Returns: Json
                           },
"assistant_receive":
{ Args: { "p_audience"?: string,"p_body": string,"p_chat": string,"p_city": string,"p_profile": string }; Returns: Json
                           },
"assistant_stores":
{ Args: { "p_chat": string }; Returns: Json
                           },
"cancel_invite":
{ Args: { "invite": string }; Returns: undefined
                           },
"cancel_my_order":
{ Args: { "order_id": string,"reason"?: string }; Returns: undefined
                           },
"card_kinds_for_store":
{ Args: { "store": string }; Returns: (string)[]
                           },
"cart_draft":
{ Args: { "draft": string }; Returns: Json
                           },
"case_add_photo":
{ Args: { "case_id": string,"path": string }; Returns: undefined
                           },
"check_pin":
{ Args: { "city": string,"lat": number,"lng": number }; Returns: boolean
                           },
"city_add_adjustment":
{ Args: { "city": string,"first_week"?: string,"installments"?: number,"kind": string,"note"?: string,"partner": string,"total_cents": number }; Returns: string
                           },
"city_add_operator":
{ Args: { "city": string,"person_name"?: string,"phone": string,"screens"?: (string)[] }; Returns: string
                           },
"city_add_store_owner":
{ Args: { "person_name"?: string,"phone": string,"store": string }; Returns: string
                           },
"city_adjustments":
{ Args: { "city": string }; Returns: Json
                           },
"city_alerts":
{ Args: { "city": string }; Returns: Json
                           },
"city_app_info":
{ Args: { "city": string }; Returns: Json
                           },
"city_apply_hours_to_stores":
{ Args: { "city": string,"store_ids": (string)[] }; Returns: number
                           },
"city_archive_notice":
{ Args: { "notice_id": string }; Returns: undefined
                           },
"city_archive_partner_notice":
{ Args: { "notice_id": string }; Returns: undefined
                           },
"city_assign_partner":
{ Args: { "order_id": string,"partner_id": string }; Returns: undefined
                           },
"city_assign_ride":
{ Args: { "partner": string,"ride": string }; Returns: undefined
                           },
"city_autopilot_more":
{ Args: { "city": string }; Returns: Json
                           },
"city_autopilot_save":
{ Args: { "changes": Json,"city": string }; Returns: Json
                           },
"city_bills_alert":
{ Args: { "city": string }; Returns: Json
                           },
"city_bulk_stores":
{ Args: { "action": string,"city": string,"store_ids": (string)[] }; Returns: number
                           },
"city_busy_now":
{ Args: { "city": string }; Returns: number
                           },
"city_call_partners":
{ Args: { "city": string }; Returns: Json
                           },
"city_call_pilots":
{ Args: { "city": string }; Returns: Json
                           },
"city_cancel_adjustment":
{ Args: { "adjustment": string }; Returns: number
                           },
"city_cancel_bill":
{ Args: { "bill_id": string,"stop_repeating"?: boolean }; Returns: undefined
                           },
"city_cancel_operator_invite":
{ Args: { "invite": string }; Returns: undefined
                           },
"city_cancel_order":
{ Args: { "by_store"?: boolean,"order_id": string,"reason": string }; Returns: undefined
                           },
"city_cancel_partner_invite":
{ Args: { "invite": string }; Returns: undefined
                           },
"city_cancel_ride":
{ Args: { "reason": string,"ride": string }; Returns: undefined
                           },
"city_capacity":
{ Args: { "city": string }; Returns: Json
                           },
"city_cash_day":
{ Args: { "city": string,"day"?: string }; Returns: Json
                           },
"city_cash_messaged":
{ Args: { "city": string,"day": string,"partner": string }; Returns: number
                           },
"city_center_point":
{ Args: { "city": string }; Returns: Json
                           },
"city_central":
{ Args: { "city": string }; Returns: Json
                           },
"city_change_subtotal":
{ Args: { "new_subtotal_cents": number,"order_id": string,"reason": string }; Returns: Json
                           },
"city_check_cash":
{ Args: { "note"?: string,"order_id": string,"returned_cents"?: number,"status": string }; Returns: Json
                           },
"city_check_cash_all":
{ Args: { "city": string,"day": string,"partner": string }; Returns: number
                           },
"city_close_store":
{ Args: { "minutes"?: number,"reason"?: string,"store": string }; Returns: string
                           },
"city_confirm_delivery":
{ Args: { "order_id": string,"reason": string }; Returns: undefined
                           },
"city_copy_store":
{ Args: { "new_name"?: string,"store": string,"target_city": string }; Returns: string
                           },
"city_create_partner":
{ Args: { "city": string,"cpf": string,"full_name": string,"phone": string,"pix_key": string,"plate": string,"vehicle": Database["public"]['Enums']["vehicle_type"],"vehicle_model": string }; Returns: string
                           },
"city_create_store":
{ Args: { "address": string,"city": string,"document"?: string,"name": string,"owner_name"?: string,"owner_phone": string,"segment": string }; Returns: Json
                           },
"city_customer_code_rule":
{ Args: { "city": string,"customer": string }; Returns: Json
                           },
"city_customer_detail":
{ Args: { "city": string,"customer": string }; Returns: Json
                           },
"city_customer_invite_cancel":
{ Args: { "invite": string }; Returns: undefined
                           },
"city_customer_invites":
{ Args: { "city": string }; Returns: Json
                           },
"city_customer_note":
{ Args: { "body": string,"city": string,"customer": string }; Returns: string
                           },
"city_customer_note_delete":
{ Args: { "note": string }; Returns: undefined
                           },
"city_customer_preregister":
{ Args: { "city": string,"client_asked": boolean,"complement"?: string,"full_name": string,"neighborhood"?: string,"number"?: string,"phone": string,"reference"?: string,"street"?: string }; Returns: string
                           },
"city_customers":
{ Args: { "city": string,"filter"?: string,"page"?: number,"search"?: string }; Returns: Json
                           },
"city_dashboard":
{ Args: { "city": string,"period"?: string }; Returns: Json
                           },
"city_dashboard_more":
{ Args: { "city": string,"period"?: string }; Returns: Json
                           },
"city_decide_partner_case":
{ Args: { "case_id": string,"days"?: number,"decision": string,"note": string }; Returns: undefined
                           },
"city_desk":
{ Args: { "city": string }; Returns: Json
                           },
"city_desk_duty":
{ Args: { "city": string,"on_duty": boolean }; Returns: Json
                           },
"city_desk_set_post":
{ Args: { "city": string,"person": string,"post": string }; Returns: undefined
                           },
"city_dispatch_bonus":
{ Args: { "bonus_cents"?: number,"order_id": string }; Returns: undefined
                           },
"city_enter_store":
{ Args: { "store_id": string }; Returns: Json
                           },
"city_finish_return":
{ Args: { "note": string,"ride": string }; Returns: undefined
                           },
"city_finish_ride":
{ Args: { "note": string,"ride": string }; Returns: undefined
                           },
"city_gamification":
{ Args: { "city": string }; Returns: Json
                           },
"city_health":
{ Args: { "city": string }; Returns: Json
                           },
"city_hold_partner":
{ Args: { "case_id": string,"note": string }; Returns: undefined
                           },
"city_hours_board":
{ Args: { "city": string }; Returns: Json
                           },
"city_insurance_get":
{ Args: { "city": string }; Returns: Json
                           },
"city_invoices_month":
{ Args: { "city": string,"month"?: string }; Returns: Json
                           },
"city_last_call":
{ Args: { "city": string }; Returns: Json
                           },
"city_late_pending":
{ Args: { "city": string }; Returns: number
                           },
"city_leave_store":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"city_loyalty_ledger":
{ Args: { "city": string,"from_day": string,"to_day": string }; Returns: Json
                           },
"city_map":
{ Args: { "city": string }; Returns: Json
                           },
"city_mark_invoice":
{ Args: { "issued": boolean,"month": string,"store": string }; Returns: undefined
                           },
"city_mark_payouts":
{ Args: { "ids": (string)[],"status": string }; Returns: number
                           },
"city_marketing":
{ Args: { "city": string }; Returns: Json
                           },
"city_message_extras":
{ Args: { "city": string }; Returns: Json
                           },
"city_monitor":
{ Args: { "city": string }; Returns: Json
                           },
"city_monitor_apply":
{ Args: { "before_count"?: number,"cause": string,"cause_key": string,"city": string,"steps": (string)[],"subject"?: Json,"title": string }; Returns: Json
                           },
"city_monitor_claim":
{ Args: { "cause_key": string,"city": string,"take"?: boolean }; Returns: undefined
                           },
"city_monitor_undo":
{ Args: { "action": string }; Returns: Json
                           },
"city_moto_pilots":
{ Args: { "city": string }; Returns: Json
                           },
"city_nearest_partners":
{ Args: { "order_id": string }; Returns: Json
                           },
"city_neighborhoods":
{ Args: { "city": string }; Returns: Json
                           },
"city_network_status":
{ Args: { "city": string }; Returns: Json
                           },
"city_notices":
{ Args: { "city": string }; Returns: Json
                           },
"city_notify_late":
{ Args: { "city": string }; Returns: Json
                           },
"city_open_now":
{ Args: { "city": string }; Returns: Json
                           },
"city_open_partner_case":
{ Args: { "details": string,"order_id"?: string,"partner": string,"reason": string }; Returns: string
                           },
"city_order_flags":
{ Args: { "city": string,"ids": (string)[] }; Returns: Json
                           },
"city_orders_search":
{ Args: { "city": string,"date_from"?: string,"date_to"?: string,"page"?: number,"page_size"?: number,"q"?: string,"statuses"?: (string)[],"store"?: string }; Returns: Json
                           },
"city_partner_cases":
{ Args: { "city": string }; Returns: Json
                           },
"city_partner_details":
{ Args: { "partner_id": string }; Returns: Json
                           },
"city_partner_invites":
{ Args: { "city": string }; Returns: Json
                           },
"city_partner_notices":
{ Args: { "city": string }; Returns: Json
                           },
"city_pause_service":
{ Args: { "city": string,"kind": string,"minutes": number }; Returns: Json
                           },
"city_pay_bill":
{ Args: { "bill_id": string,"paid"?: boolean,"source"?: string }; Returns: undefined
                           },
"city_pay_groups":
{ Args: { "city": string }; Returns: Json
                           },
"city_payments":
{ Args: { "city": string,"p_from": string,"p_to": string }; Returns: Json
                           },
"city_payouts":
{ Args: { "city": string,"week"?: string }; Returns: Json
                           },
"city_peak":
{ Args: { "city": string }; Returns: Json
                           },
"city_peak_boost":
{ Args: { "city": string,"turn_on": boolean }; Returns: Json
                           },
"city_peak_reports":
{ Args: { "city": string }; Returns: Json
                           },
"city_peak_tools":
{ Args: { "city": string }; Returns: Json
                           },
"city_people":
{ Args: { "city": string }; Returns: Json
                           },
"city_pix_requests":
{ Args: { "city": string }; Returns: Json
                           },
"city_prizes":
{ Args: { "city": string }; Returns: Json
                           },
"city_pulse":
{ Args: { "city": string }; Returns: Json
                           },
"city_raffle_action":
{ Args: { "action": string,"raffle": string }; Returns: undefined
                           },
"city_rain":
{ Args: { "city": string }; Returns: Json
                           },
"city_reassign_order":
{ Args: { "order_id": string,"partner_id": string }; Returns: undefined
                           },
"city_remove_card_machine":
{ Args: { "machine": string }; Returns: undefined
                           },
"city_remove_operator":
{ Args: { "role_id": string }; Returns: undefined
                           },
"city_remove_special":
{ Args: { "special": string }; Returns: undefined
                           },
"city_reopen_store":
{ Args: { "store": string,"switch_on"?: boolean }; Returns: undefined
                           },
"city_reports":
{ Args: { "city": string,"from_day": string,"to_day": string }; Returns: Json
                           },
"city_reports_detail":
{ Args: { "city": string,"from_day": string,"to_day": string }; Returns: Json
                           },
"city_review_moto_pilot":
{ Args: { "decision": string,"note"?: string,"pilot": string }; Returns: undefined
                           },
"city_review_partner":
{ Args: { "approve": boolean,"note"?: string,"partner_id": string }; Returns: undefined
                           },
"city_review_pix":
{ Args: { "approve": boolean,"note"?: string,"request_id": string }; Returns: undefined
                           },
"city_review_store":
{ Args: { "approve": boolean,"note"?: string,"store_id": string }; Returns: undefined
                           },
"city_ride_report":
{ Args: { "city": string,"days"?: number,"kind"?: string }; Returns: Json
                           },
"city_ride_schedules":
{ Args: { "city": string }; Returns: Json
                           },
"city_rides":
{ Args: { "city": string,"only_open"?: boolean }; Returns: Json
                           },
"city_save_banner":
{ Args: { "city": string,"data": Json }; Returns: string
                           },
"city_save_bill":
{ Args: { "amount_cents": number,"bill_id": string,"category": string,"city": string,"description": string,"due_date": string,"note"?: string,"repeat_monthly"?: boolean,"source": string }; Returns: string
                           },
"city_save_campaign":
{ Args: { "city": string,"data": Json }; Returns: string
                           },
"city_save_card_machine":
{ Args: { "city": string,"machine": Json }; Returns: string
                           },
"city_save_coupon":
{ Args: { "city": string,"data": Json }; Returns: string
                           },
"city_save_gamification":
{ Args: { "city": string,"data": Json }; Returns: undefined
                           },
"city_save_hours":
{ Args: { "city": string,"hours": Json }; Returns: undefined
                           },
"city_save_levels":
{ Args: { "city": string,"levels": Json }; Returns: undefined
                           },
"city_save_message_rules":
{ Args: { "city": string,"quiet_end": number,"quiet_start": number,"week_cap": number }; Returns: undefined
                           },
"city_save_missions":
{ Args: { "city": string,"missions": Json }; Returns: undefined
                           },
"city_save_notice":
{ Args: { "body": string,"city": string,"must_accept"?: boolean,"title": string }; Returns: string
                           },
"city_save_partner":
{ Args: { "data": Json,"partner_id": string }; Returns: undefined
                           },
"city_save_partner_notice":
{ Args: { "body": string,"city": string,"title": string }; Returns: string
                           },
"city_save_pay_group":
{ Args: { "city": string,"group_id": string,"name": string,"pix_holder": string,"pix_key": string,"store_ids": (string)[] }; Returns: string
                           },
"city_save_raffle":
{ Args: { "city": string,"data": Json }; Returns: string
                           },
"city_save_special":
{ Args: { "city": string,"closed": boolean,"closes_at"?: string,"day": string,"note"?: string,"opens_at"?: string,"store"?: string }; Returns: string
                           },
"city_save_store_hours":
{ Args: { "hours": Json,"store": string }; Returns: undefined
                           },
"city_save_wheel":
{ Args: { "city": string,"data": Json }; Returns: undefined
                           },
"city_save_wheel_slices":
{ Args: { "city": string,"slices": Json }; Returns: undefined
                           },
"city_security_log":
{ Args: { "city": string }; Returns: Json
                           },
"city_send_campaign":
{ Args: { "campaign": string }; Returns: number
                           },
"city_set_all_holders":
{ Args: { "card": string,"cash": string,"city": string }; Returns: number
                           },
"city_set_busy":
{ Args: { "city": string,"extra_minutes"?: number,"mode": string }; Returns: Json
                           },
"city_set_cash_note":
{ Args: { "city": string,"day": string,"note": string }; Returns: undefined
                           },
"city_set_cash_pix":
{ Args: { "city": string,"pix_holder"?: string,"pix_key": string }; Returns: undefined
                           },
"city_set_customer_code_rule":
{ Args: { "city": string,"customer": string,"mode": string,"note"?: string }; Returns: undefined
                           },
"city_set_featured_stores":
{ Args: { "city": string,"store_ids": (string)[] }; Returns: undefined
                           },
"city_set_mode":
{ Args: { "city": string,"mode": string }; Returns: Json
                           },
"city_set_operator_screens":
{ Args: { "role_id": string,"screens": (string)[] }; Returns: undefined
                           },
"city_set_partner_documents":
{ Args: { "documents": Json,"invite": string }; Returns: undefined
                           },
"city_set_partner_limit":
{ Args: { "city": string,"max_orders": number,"minutes"?: number }; Returns: Json
                           },
"city_set_partner_status":
{ Args: { "note"?: string,"partner_id": string,"status": Database["public"]['Enums']["partner_status"] }; Returns: undefined
                           },
"city_set_rain":
{ Args: { "city": string,"hours"?: number,"turn_on": boolean }; Returns: Json
                           },
"city_set_rain_values":
{ Args: { "bonus_cents": number,"city": string,"extra_cents": number }; Returns: undefined
                           },
"city_set_referral":
{ Args: { "city": string,"friend_cents": number,"reward_cents": number }; Returns: undefined
                           },
"city_set_store_cashback":
{ Args: { "bp": number,"store": string }; Returns: undefined
                           },
"city_set_store_order":
{ Args: { "city": string,"store_ids": (string)[] }; Returns: undefined
                           },
"city_settle_pay_group":
{ Args: { "group_id": string,"payout_ids": (string)[] }; Returns: number
                           },
"city_shifts":
{ Args: { "city": string,"days"?: number,"from_day": string }; Returns: Json
                           },
"city_short_radius":
{ Args: { "city": string }; Returns: Json
                           },
"city_short_radius_normal":
{ Args: { "city": string,"normal": boolean }; Returns: Json
                           },
"city_store_charges":
{ Args: { "city": string }; Returns: Json
                           },
"city_store_fees":
{ Args: { "city": string }; Returns: Json
                           },
"city_summary_preview":
{ Args: { "city": string }; Returns: Json
                           },
"city_team":
{ Args: { "city": string }; Returns: Json
                           },
"city_watch":
{ Args: { "city": string }; Returns: Json
                           },
"city_watch_claim":
{ Args: { "order_id": string,"take"?: boolean }; Returns: Json
                           },
"claim_live_activities":
{ Args: { "max"?: number }; Returns: {
              "created_at": string,"event": string,"id": string,"props": Json,"sandbox": boolean,"token": string
            }[]
                           },
"claim_pushes":
{ Args: { "max"?: number }; Returns: {
              "body": string,"data": Json,"id": string,"kind": string,"title": string,"tokens": (string)[],"ttl": number
            }[]
                           },
"complete_order":
{ Args: { "code": string,"order_id": string }; Returns: boolean
                           },
"complete_signup":
{ Args: { "accept_terms": boolean,"full_name": string }; Returns: undefined
                           },
"coupon_defaults":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"customer_answer_reconfirm":
{ Args: { "order_id": string,"wants": boolean }; Returns: string
                           },
"delete_home_list":
{ Args: { "list": string }; Returns: undefined
                           },
"delete_my_account":
{ Args: { "confirm": string }; Returns: undefined
                           },
"delivery_surcharge_now":
{ Args: { "city": string }; Returns: number
                           },
"detect_city":
{ Args: { "lat": number,"lng": number }; Returns: {
              "id": string,"name": string,"state": string
            }[]
                           },
"drop_push_tokens":
{ Args: { "dead": (string)[] }; Returns: undefined
                           },
"email_unsubscribe":
{ Args: { "token": string }; Returns: boolean
                           },
"finish_live_activity":
{ Args: { "drop_token"?: boolean,"err"?: string,"item": string,"result": string }; Returns: undefined
                           },
"group_order_add":
{ Args: { "grp": string,"items": Json }; Returns: number
                           },
"group_order_create":
{ Args: { "store": string }; Returns: string
                           },
"group_order_remove":
{ Args: { "item_id": number }; Returns: undefined
                           },
"group_order_set":
{ Args: { "action": string,"grp": string }; Returns: string
                           },
"group_order_view":
{ Args: { "grp": string }; Returns: Json
                           },
"home_list_used":
{ Args: { "list": string }; Returns: undefined
                           },
"hook_mfa_verification_attempt":
{ Args: { "event": Json }; Returns: Json
                           },
"launch_order":
{ Args: { "change_for_cents"?: number,"complement"?: string,"confirmed"?: boolean,"delivery_fee_cents"?: number,"full_name": string,"has_drink"?: boolean,"neighborhood"?: string,"notes"?: string,"number"?: string,"payment_method"?: Database["public"]['Enums']["payment_method"],"phone": string,"reference"?: string,"store": string,"street"?: string,"subtotal_cents"?: number,"type": Database["public"]['Enums']["order_type"] }; Returns: Json
                           },
"list_cities":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"name": string,"state": string
            }[]
                           },
"login_failed":
{ Args: { "phone": string }; Returns: Json
                           },
"login_ok":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"login_status":
{ Args: { "phone": string }; Returns: Json
                           },
"mark_notices_read":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"moto_pilot_sign_up":
{ Args: { "accept_contract": boolean,"birth_date": string,"city": string,"cnh_category": string,"cnh_ear": boolean,"cnh_first_date": string,"course_done": boolean,"cpf": string,"documents": Json,"extra_helmet": boolean,"full_name": string,"is_woman": boolean,"pix_key": string,"plate": string,"vehicle_model": string,"vehicle_year": number }; Returns: undefined
                           },
"moto_request":
{ Args: { "change_for_cents"?: number,"expected_price_cents": number,"from_address": string,"notes"?: string,"passenger_name"?: string,"passenger_phone"?: string,"payment_method": string,"quiet"?: boolean,"stops"?: (string)[],"to_address": string,"women_only"?: boolean }; Returns: string
                           },
"my_data_export":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_home_lists":
{ Args: { "city": string }; Returns: Json
                           },
"my_loyalty":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_notices":
{ Args: { "max"?: number }; Returns: Json
                           },
"my_notices_unread":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"my_notify_prefs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_order_code":
{ Args: { "order_id": string }; Returns: string
                           },
"my_order_split":
{ Args: { "order_id": string }; Returns: Json
                           },
"my_partner_invite":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_prizes":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_ride_places":
{ Args: { "city": string }; Returns: Json
                           },
"my_ride_schedules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_rides":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_safety":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_security":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_signup_state":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_store_visit":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_wallet":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_year_review":
{ Args: { "review_year"?: number }; Returns: Json
                           },
"neighborhood_at":
{ Args: { "city": string,"lat": number,"lng": number }; Returns: string
                           },
"network_add_admin":
{ Args: { "phone": string }; Returns: string
                           },
"network_add_city_admin":
{ Args: { "city": string,"person_name"?: string,"phone": string }; Returns: string
                           },
"network_ai_report":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"network_apply_defaults":
{ Args: { "city"?: string,"fields": (string)[] }; Returns: number
                           },
"network_block_city":
{ Args: { "block": boolean,"city": string,"hold_days"?: number,"note"?: string }; Returns: undefined
                           },
"network_charges":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_city_profile":
{ Args: { "city": string }; Returns: Json
                           },
"network_close_royalties":
{ Args: { "month": string }; Returns: number
                           },
"network_compare":
{ Args: { "from_day": string,"to_day": string }; Returns: Json
                           },
"network_create_city":
{ Args: { "admin_name"?: string,"admin_phone": string,"name": string,"state": string }; Returns: Json
                           },
"network_dashboard_more":
{ Args: { "from_day"?: string,"to_day"?: string }; Returns: Json
                           },
"network_details":
{ Args: { "from_day"?: string,"to_day"?: string }; Returns: Json
                           },
"network_map":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_mark_royalty":
{ Args: { "charge": string,"note"?: string,"status": string }; Returns: undefined
                           },
"network_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_readiness":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_remove_admin":
{ Args: { "role_id": string }; Returns: undefined
                           },
"network_remove_city_member":
{ Args: { "role_id": string }; Returns: undefined
                           },
"network_remove_holiday":
{ Args: { "day": string }; Returns: undefined
                           },
"network_reset_two_factor":
{ Args: { "person": string,"reason": string }; Returns: undefined
                           },
"network_royalties":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_sales":
{ Args: { "from_day"?: string,"to_day"?: string }; Returns: Json
                           },
"network_save_city":
{ Args: { "city": string,"data": Json }; Returns: undefined
                           },
"network_save_coupon_defaults":
{ Args: { "min_order_cents": number,"store_share_bp": number,"usage_limit": number,"valid_days": number }; Returns: undefined
                           },
"network_save_settings":
{ Args: { "cashback_bp": number,"commission_bp": number,"launched_commission_bp": number,"unattended_fee_cents": number }; Returns: undefined
                           },
"network_set_ai_report":
{ Args: { "enabled": boolean }; Returns: undefined
                           },
"network_set_city_status":
{ Args: { "city": string,"status": Database["public"]['Enums']["city_status"] }; Returns: undefined
                           },
"network_set_holiday":
{ Args: { "day": string,"name": string }; Returns: undefined
                           },
"network_set_insurance":
{ Args: { "city": string,"insurer"?: string,"kind": string,"policy_number": string,"valid_until": string }; Returns: undefined
                           },
"network_set_two_factor":
{ Args: { "required": boolean }; Returns: undefined
                           },
"network_settings_get":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_support":
{ Args: { "from_day"?: string,"to_day"?: string }; Returns: Json
                           },
"network_team":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_two_factor":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"network_week_ai_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"notice_opened":
{ Args: { "send_id": string }; Returns: undefined
                           },
"order_courier_location":
{ Args: { "order_id": string }; Returns: Json
                           },
"order_customer":
{ Args: { "order_id": string }; Returns: Json
                           },
"order_delivery_photo":
{ Args: { "order_id": string }; Returns: Json
                           },
"order_full":
{ Args: { "order_id": string }; Returns: Json
                           },
"order_help":
{ Args: { "kind": string,"note"?: string,"order_id": string }; Returns: string
                           },
"order_live_location":
{ Args: { "order_id": string }; Returns: Json
                           },
"order_tip_declare":
{ Args: { "amount_cents": number,"order_id": string }; Returns: undefined
                           },
"order_tip_info":
{ Args: { "order_id": string }; Returns: Json
                           },
"order_track_link":
{ Args: { "order_id": string }; Returns: string
                           },
"order_waiting_courier":
{ Args: { "p_order": string }; Returns: boolean
                           },
"partner_accept_invite":
{ Args: { "accept_contract": boolean,"pix_key": string }; Returns: string
                           },
"partner_accept_offer":
{ Args: { "offer_id": string }; Returns: string
                           },
"partner_accept_ride":
{ Args: { "offer_id": string }; Returns: string
                           },
"partner_active_rides":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_ai_info":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_arrived":
{ Args: { "order_id": string,"place": string }; Returns: undefined
                           },
"partner_arrived_store":
{ Args: { "store_id": string }; Returns: number
                           },
"partner_cancel_pix_request":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"partner_case_defense":
{ Args: { "case_id": string,"defense": string }; Returns: undefined
                           },
"partner_cash_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_clear_personal_goal":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"partner_decline_offer":
{ Args: { "offer_id": string }; Returns: undefined
                           },
"partner_delivery_photo":
{ Args: { "order_id": string,"path": string }; Returns: Json
                           },
"partner_goals_progress":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_home":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_modes":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_my_cases":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_occurrence":
{ Args: { "kind": string,"note"?: string }; Returns: string
                           },
"partner_open_adjustments":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_peak":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_pending_notices":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_pickup_many":
{ Args: { "order_ids": (string)[] }; Returns: Json
                           },
"partner_pickup_order":
{ Args: { "order_id": string }; Returns: undefined
                           },
"partner_ping":
{ Args: { "lat": number,"lng": number }; Returns: undefined
                           },
"partner_read_notice":
{ Args: { "notice_id": string }; Returns: undefined
                           },
"partner_request_pix":
{ Args: { "new_key": string }; Returns: string
                           },
"partner_ride_drop":
{ Args: { "reason": string,"ride": string }; Returns: undefined
                           },
"partner_ride_photo":
{ Args: { "path": string,"ride": string,"stage": string }; Returns: Json
                           },
"partner_ride_problem":
{ Args: { "kind": string,"note"?: string,"ride": string }; Returns: Json
                           },
"partner_ride_step":
{ Args: { "code"?: string,"received_by"?: string,"ride": string,"step": string }; Returns: Json
                           },
"partner_ride_stop":
{ Args: { "ride": string }; Returns: Json
                           },
"partner_route":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_set_mode":
{ Args: { "mode": string }; Returns: undefined
                           },
"partner_set_online":
{ Args: { "lat"?: number,"lng"?: number,"online": boolean }; Returns: undefined
                           },
"partner_set_personal_goal":
{ Args: { "kind": string,"period": string,"target": number }; Returns: Json
                           },
"partner_shift_cancel":
{ Args: { "slot_id": string }; Returns: undefined
                           },
"partner_shift_confirm":
{ Args: { "slot_id": string }; Returns: undefined
                           },
"partner_shift_take":
{ Args: { "slot_id": string }; Returns: string
                           },
"partner_shifts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"partner_sign_up":
{ Args: { "accept_contract": boolean,"city": string,"cpf": string,"documents": Json,"full_name": string,"pix_key": string,"plate": string,"vehicle": Database["public"]['Enums']["vehicle_type"],"vehicle_model": string }; Returns: undefined
                           },
"partner_statement":
{ Args: { "week"?: string }; Returns: Json
                           },
"partner_wallet":
{ Args: { "period"?: string }; Returns: Json
                           },
"payment_event":
{ Args: { "amount_cents"?: number,"event": string,"gateway_id": string }; Returns: string
                           },
"pending_invites":
{ Args: { "city"?: string }; Returns: Json
                           },
"pending_sends":
{ Args: { "max"?: number }; Returns: {
              "channel": Database["public"]['Enums']["campaign_channel"],"email": string,"id": string,"image_url": string,"is_order": boolean,"message": string,"phone": string,"subject": string,"title": string,"tokens": (string)[],"unsubscribe": string,"url": string
            }[]
                           },
"phone_change_start":
{ Args: { "new_phone": string }; Returns: Json
                           },
"place_order":
{ Args: { "address": string,"change_for_cents"?: number,"client_key"?: string,"coupon"?: string,"cpf"?: string,"full_name"?: string,"items": Json,"notes"?: string,"payment_method": Database["public"]['Enums']["payment_method"],"scheduled_for"?: string,"store": string,"type": Database["public"]['Enums']["order_type"],"use_cashback"?: boolean }; Returns: Json
                           },
"printer_heartbeat":
{ Args: { "printer_ids": (string)[] }; Returns: undefined
                           },
"product_available":
{ Args: { "p": Omit<Database["public"]['Tables']["products"]['Row'], Database["public"]['Tables']["products"]['ComputedFields']> }; Returns: boolean
                           },
"quote_order":
{ Args: { "address": string,"coupon"?: string,"items": Json,"scheduled_for"?: string,"store": string,"type": Database["public"]['Enums']["order_type"],"use_cashback"?: boolean }; Returns: Json
                           },
"raffle_claim":
{ Args: { "draw_id": string }; Returns: undefined
                           },
"register_live_activity":
{ Args: { "order_id": string,"sandbox"?: boolean,"token": string }; Returns: undefined
                           },
"register_push_token":
{ Args: { "platform"?: string,"target"?: string,"token": string }; Returns: undefined
                           },
"reorder_items":
{ Args: { "order_id": string }; Returns: Json
                           },
"reveal_contact":
{ Args: { "field"?: string,"order_id"?: string,"person": string }; Returns: string
                           },
"review_ai_context":
{ Args: { "p_review": string }; Returns: Json
                           },
"review_order":
{ Args: { "comment"?: string,"order_id": string,"partner_rating"?: number,"store_rating": number }; Returns: string
                           },
"ride_block_partner":
{ Args: { "reason"?: string,"ride": string }; Returns: undefined
                           },
"ride_cancel":
{ Args: { "reason"?: string,"ride": string }; Returns: undefined
                           },
"ride_change_destination":
{ Args: { "expected_price_cents": number,"ride": string,"to_address": string }; Returns: Json
                           },
"ride_destination_quote":
{ Args: { "ride": string,"to_address": string }; Returns: Json
                           },
"ride_detail":
{ Args: { "ride": string }; Returns: Json
                           },
"ride_detail_base":
{ Args: { "ride": string }; Returns: Json
                           },
"ride_pilot_location":
{ Args: { "ride": string }; Returns: Json
                           },
"ride_place":
{ Args: { "city": string,"label"?: string,"lat"?: number,"lng"?: number,"neighborhood"?: string,"number"?: string,"pin_source"?: string,"street": string }; Returns: Json
                           },
"ride_place_forget":
{ Args: { "place": string }; Returns: undefined
                           },
"ride_quote":
{ Args: { "from_address": string,"kind": string,"round_trip"?: boolean,"size"?: string,"stops"?: (string)[],"to_address": string }; Returns: Json
                           },
"ride_rate":
{ Args: { "comment"?: string,"ride": string,"stars": number }; Returns: undefined
                           },
"ride_repeat":
{ Args: { "ride": string }; Returns: Json
                           },
"ride_request":
{ Args: { "change_for_cents"?: number,"contact_name": string,"contact_phone": string,"expected_price_cents": number,"from_address": string,"kind": string,"mode": string,"notes"?: string,"package": Json,"payment_method": string,"round_trip"?: boolean,"stops"?: (string)[],"to_address": string }; Returns: string
                           },
"ride_schedule":
{ Args: { "args": Json,"kind": string,"scheduled_for": string }; Returns: string
                           },
"ride_schedule_cancel":
{ Args: { "schedule": string }; Returns: undefined
                           },
"ride_services":
{ Args: { "city": string }; Returns: Json
                           },
"ride_settings_get":
{ Args: { "city": string }; Returns: Json
                           },
"ride_settings_save":
{ Args: { "changes": Json,"city": string,"kind": string }; Returns: undefined
                           },
"ride_sos":
{ Args: { "note"?: string,"ride": string }; Returns: undefined
                           },
"ride_stop_answer":
{ Args: { "ok": boolean,"ride": string }; Returns: undefined
                           },
"ride_tip_declare":
{ Args: { "amount_cents": number,"ride": string }; Returns: undefined
                           },
"ride_tip_info":
{ Args: { "ride": string }; Returns: Json
                           },
"ride_track_link":
{ Args: { "ride": string }; Returns: string
                           },
"ride_unblock_partner":
{ Args: { "ride": string }; Returns: undefined
                           },
"save_home_list":
{ Args: { "name": string,"order_id": string,"remind_days"?: number }; Returns: string
                           },
"search_products":
{ Args: { "p_all": (string)[],"p_any": (string)[],"p_cheap_first"?: boolean,"p_city": string,"p_max_cents"?: number }; Returns: {
              "id": string,"name": string,"photo_url": string,"price_cents": number,"store_id": string,"store_name": string
            }[]
                           },
"send_order_message":
{ Args: { "body": string,"channel": string,"order_id": string }; Returns: Json
                           },
"send_ride_message":
{ Args: { "body": string,"ride": string }; Returns: Json
                           },
"server_ready":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"set_home_list_reminder":
{ Args: { "list": string,"remind_days": number }; Returns: undefined
                           },
"set_my_city":
{ Args: { "city": string }; Returns: undefined
                           },
"set_notify_prefs":
{ Args: { "prefs": Json }; Returns: Json
                           },
"set_order_card_kind":
{ Args: { "kind": string,"order_id": string }; Returns: undefined
                           },
"set_store_open":
{ Args: { "open": boolean,"pause_minutes"?: number,"store": string }; Returns: undefined
                           },
"share_my_location":
{ Args: { "accuracy_m"?: number,"lat": number,"lng": number,"order_id": string }; Returns: Json
                           },
"staff_change_phone":
{ Args: { "new_phone": string,"person": string,"reason": string }; Returns: undefined
                           },
"stop_sharing_location":
{ Args: { "order_id": string }; Returns: undefined
                           },
"store_accept_notice":
{ Args: { "notice_id": string,"store": string }; Returns: undefined
                           },
"store_accept_order":
{ Args: { "order_id": string }; Returns: undefined
                           },
"store_add_staff":
{ Args: { "phone": string,"store": string }; Returns: Json
                           },
"store_advance_order":
{ Args: { "order_id": string }; Returns: string
                           },
"store_ai_enabled":
{ Args: { "p_store": string }; Returns: boolean
                           },
"store_apply_option_set":
{ Args: { "product_ids": (string)[],"set_id": string }; Returns: number
                           },
"store_ask_customer":
{ Args: { "order_id": string }; Returns: string
                           },
"store_bulk_edit_products":
{ Args: { "changes": Json,"product_ids": (string)[],"store_id": string }; Returns: number
                           },
"store_cancel_order":
{ Args: { "order_id": string,"reason": string }; Returns: undefined
                           },
"store_courier_late":
{ Args: { "order_id": string }; Returns: Json
                           },
"store_courier_late_minutes":
{ Args: { "store": string }; Returns: number
                           },
"store_customer_origin":
{ Args: { "days"?: number,"store": string }; Returns: Json
                           },
"store_dashboard":
{ Args: { "days"?: number,"store": string }; Returns: Json
                           },
"store_distances":
{ Args: { "lat": number,"lng": number }; Returns: {
              "meters": number,"store_id": string
            }[]
                           },
"store_duplicate_product":
{ Args: { "product_id": string }; Returns: string
                           },
"store_first_steps":
{ Args: { "store": string }; Returns: Json
                           },
"store_health":
{ Args: { "store": string }; Returns: Json
                           },
"store_hours_info":
{ Args: { "store": string }; Returns: Json
                           },
"store_import_sheet":
{ Args: { "rows": Json,"store_id": string }; Returns: Json
                           },
"store_link_city":
{ Args: { "store": string }; Returns: {
              "id": string,"name": string,"state": string
            }[]
                           },
"store_lost_customers":
{ Args: { "store": string }; Returns: Json
                           },
"store_missing_item":
{ Args: { "item_ids": (string)[],"order_id": string,"resolution": string }; Returns: Json
                           },
"store_open_states":
{ Args: { "store_ids": (string)[] }; Returns: Json
                           },
"store_order_couriers":
{ Args: { "store": string }; Returns: {
              "at_store_at": string,"order_id": string,"partner_name": string,"vehicle": string
            }[]
                           },
"store_pace":
{ Args: { "store": string }; Returns: Json
                           },
"store_pending_notices":
{ Args: { "store": string }; Returns: Json
                           },
"store_private":
{ Args: { "store": string }; Returns: Json
                           },
"store_reject_order":
{ Args: { "order_id": string,"reason": string }; Returns: undefined
                           },
"store_remove_option_set":
{ Args: { "product_ids": (string)[],"set_id": string }; Returns: number
                           },
"store_remove_staff":
{ Args: { "role_id": string }; Returns: undefined
                           },
"store_report":
{ Args: { "days"?: number,"store": string }; Returns: Json
                           },
"store_reports_detail":
{ Args: { "from_day": string,"store": string,"to_day": string }; Returns: Json
                           },
"store_reviews":
{ Args: { "max_rows"?: number,"store": string }; Returns: {
              "comment": string,"created_at": string,"id": string,"store_rating": number,"store_reply": string
            }[]
                           },
"store_rush_order":
{ Args: { "order_id": string }; Returns: string
                           },
"store_save_option_set":
{ Args: { "data": Json }; Returns: string
                           },
"store_save_pizza_menu":
{ Args: { "category_id": string,"config": Json }; Returns: number
                           },
"store_set_busy":
{ Args: { "extra_minutes": number,"hours"?: number,"store": string }; Returns: Json
                           },
"store_set_staff_screens":
{ Args: { "role_id": string,"screens": (string)[] }; Returns: undefined
                           },
"store_statement":
{ Args: { "p_from": string,"p_to": string,"store": string }; Returns: Json
                           },
"store_team":
{ Args: { "store": string }; Returns: Json
                           },
"store_today":
{ Args: { "store": string }; Returns: Json
                           },
"store_winback_coupon":
{ Args: { "bucket": number,"percent": number,"store": string,"valid_days"?: number }; Returns: Json
                           },
"support_ai_context":
{ Args: { "p_ticket": string }; Returns: Json
                           },
"toggle_favorite_store":
{ Args: { "store": string }; Returns: boolean
                           },
"track_order":
{ Args: { "token": string }; Returns: Json
                           },
"track_ride":
{ Args: { "token": string }; Returns: Json
                           },
"trusted_contacts_save":
{ Args: { "contacts": Json,"share_mode": string }; Returns: Json
                           },
"two_factor_prepare":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"unregister_live_activity":
{ Args: { "token": string }; Returns: undefined
                           },
"unregister_push_token":
{ Args: { "token": string }; Returns: undefined
                           },
"wa_make_draft":
{ Args: { "p_chat": string,"p_items": Json,"p_store": string }; Returns: Json
                           },
"wa_receive":
{ Args: { "p_body": string,"p_phone": string,"p_wa_id": string }; Returns: Json
                           },
"wa_search":
{ Args: { "p_chat": string,"p_words": (string)[] }; Returns: Json
                           },
"week_ai_context":
{ Args: { "p_city": string }; Returns: Json
                           },
"wheel_check_in":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"wheel_spin":
{ Args: Record<PropertyKey, never>; Returns: Json
                           }
          }
          Enums: {
            "app_role": "rede_admin"|"cidade_admin"|"cidade_operador"|"loja_dono"|"loja_funcionario"|"parceiro"|"cliente","campaign_channel": "push"|"whatsapp"|"email","city_status": "implantacao"|"ativa"|"pausada","coupon_type": "valor"|"percentual"|"frete_gratis","fee_rule_type": "bairro"|"km","option_pricing": "soma"|"maior"|"media","order_status": "criado"|"aguardando_pagamento"|"agendado"|"enviado_loja"|"aceito"|"em_preparo"|"pronto"|"coletado"|"entregue"|"cancelado_cliente"|"cancelado_loja"|"cancelado_sistema"|"recusado","order_type": "entrega"|"retirada","partner_status": "em_analise"|"aprovado"|"suspenso"|"recusado","payment_method": "pix_online"|"cartao_online"|"dinheiro_entrega"|"cartao_entrega"|"pix_loja","payment_status": "pendente"|"confirmado"|"falhou"|"estornado"|"expirado","raffle_draw_status": "aguardando"|"resgatado"|"entregue"|"expirado","raffle_status": "rascunho"|"ativo"|"sorteado"|"encerrado"|"cancelado","refund_status": "aguardando_aprovacao"|"pendente"|"feito"|"falhou","store_status": "em_analise"|"ativa"|"pausada"|"bloqueada","vehicle_type": "moto"|"carro"|"bicicleta","wallet_owner_type": "loja"|"parceiro"|"cidade"|"cliente","wheel_prize_kind": "valor"|"percentual"|"frete_gratis"|"nada"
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
  "public": {
          Enums: {
            "app_role": ["rede_admin", "cidade_admin", "cidade_operador", "loja_dono", "loja_funcionario", "parceiro", "cliente"],"campaign_channel": ["push", "whatsapp", "email"],"city_status": ["implantacao", "ativa", "pausada"],"coupon_type": ["valor", "percentual", "frete_gratis"],"fee_rule_type": ["bairro", "km"],"option_pricing": ["soma", "maior", "media"],"order_status": ["criado", "aguardando_pagamento", "agendado", "enviado_loja", "aceito", "em_preparo", "pronto", "coletado", "entregue", "cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"],"order_type": ["entrega", "retirada"],"partner_status": ["em_analise", "aprovado", "suspenso", "recusado"],"payment_method": ["pix_online", "cartao_online", "dinheiro_entrega", "cartao_entrega", "pix_loja"],"payment_status": ["pendente", "confirmado", "falhou", "estornado", "expirado"],"raffle_draw_status": ["aguardando", "resgatado", "entregue", "expirado"],"raffle_status": ["rascunho", "ativo", "sorteado", "encerrado", "cancelado"],"refund_status": ["aguardando_aprovacao", "pendente", "feito", "falhou"],"store_status": ["em_analise", "ativa", "pausada", "bloqueada"],"vehicle_type": ["moto", "carro", "bicicleta"],"wallet_owner_type": ["loja", "parceiro", "cidade", "cliente"],"wheel_prize_kind": ["valor", "percentual", "frete_gratis", "nada"]
          }
        }
} as const
