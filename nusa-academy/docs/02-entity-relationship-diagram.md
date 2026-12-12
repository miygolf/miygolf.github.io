# B. Database Entity Relationship Diagram

The schema has **47 tables in 8 domains**. Each diagram below shows one domain;
tables that appear in more than one diagram are the links between domains.
Full column lists, constraints and indexes are in `03-database-schema.md` and the
migrations in `supabase/migrations/`.

## Overview — how the domains connect

```mermaid
flowchart TB
  IAM["1 · Identity & Access<br/>profiles · roles · permissions · user_roles · consent_records"]
  PPL["2 · People<br/>students · parents · coaches · student_coaches"]
  LOC["3 · Locations & Availability<br/>locations · facilities · hours · coach_availability"]
  CAT["4 · Programmes & Packages<br/>programmes · packages · package_purchases · credit_ledger"]
  BKG["5 · Booking<br/>lesson_sessions · bookings · booking_attendance"]
  PAY["6 · Payments<br/>payments · refunds · payment_methods"]
  CCH["7 · Coaching & Practice<br/>coaching_notes · assessments · drills · swing_videos"]
  REM["8 · Remuneration & Notifications<br/>coach_pay_rules · coach_earnings · notifications"]
  IAM --> PPL
  PPL --> BKG
  LOC --> BKG
  CAT --> BKG
  CAT --> PAY
  BKG --> CCH
  BKG --> REM
  PPL --> CCH
```

## 1 · Identity & access

```mermaid
erDiagram
  auth_users ||--|| profiles : "1:1 (id)"
  profiles ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : includes
  permissions ||--o{ role_permissions : "granted via"
  profiles ||--o{ consent_records : gives
  profiles ||--o{ audit_logs : "acts in"
  profiles ||--o{ system_settings : "last updated"

  profiles {
    uuid id PK "= auth.users.id"
    text full_name
    text email
    text phone
    text avatar_path
    profile_status status
    text preferred_language
  }
  roles {
    uuid id PK
    text key UK "super_admin | manager | coach | student | parent"
    text name
    bool is_system
  }
  permissions {
    text key PK "e.g. payments.verify"
    text module
    text description
  }
  role_permissions {
    uuid role_id PK,FK
    text permission_key PK,FK
  }
  user_roles {
    uuid user_id PK,FK
    uuid role_id PK,FK
    uuid granted_by FK
  }
  consent_records {
    uuid id PK
    uuid profile_id FK
    uuid student_id FK "for junior guardian consent"
    consent_type consent_type
    text policy_version
    timestamptz granted_at
    timestamptz withdrawn_at
  }
  audit_logs {
    uuid id PK
    uuid actor_id FK
    text action
    text table_name
    uuid record_id
    jsonb old_data
    jsonb new_data
  }
  system_settings {
    text key PK
    jsonb value
  }
```

## 2 · People

```mermaid
erDiagram
  profiles ||--o| students : "student login (optional for juniors)"
  profiles ||--o| parents : "parent login"
  profiles ||--o| coaches : "coach login"
  parents ||--o{ parent_students : links
  students ||--o{ parent_students : "linked to"
  students ||--o{ student_coaches : "assigned"
  coaches ||--o{ student_coaches : "coaches"
  locations ||--o{ students : "home location"

  students {
    uuid id PK
    uuid profile_id FK,UK "nullable"
    text first_name
    text last_name
    date date_of_birth
    bool is_junior
    experience_level experience_level
    numeric handicap
    text goals
    uuid home_location_id FK
    student_status status
  }
  parents {
    uuid id PK
    uuid profile_id FK,UK
  }
  parent_students {
    uuid parent_id PK,FK
    uuid student_id PK,FK
    guardian_relationship relationship
    bool can_book
    bool is_primary_contact
  }
  coaches {
    uuid id PK
    uuid profile_id FK,UK
    text display_name
    text bio
    text[] specialties
    bool auto_booking_enabled
    bool is_active
  }
  student_coaches {
    uuid student_id PK,FK
    uuid coach_id PK,FK
    bool is_primary
  }
```

## 3 · Locations & availability

```mermaid
erDiagram
  locations ||--o{ location_operating_hours : opens
  locations ||--o{ location_closures : "closed on"
  locations ||--o{ location_facilities : has
  locations ||--o{ coach_locations : "staffed by"
  coaches ||--o{ coach_locations : "works at"
  coaches ||--o{ coach_availability : offers
  locations ||--o{ coach_availability : "at"
  coaches ||--o{ coach_time_off : takes

  locations {
    uuid id PK
    text name
    text slug UK
    text address_line1
    text city
    text state
    text phone
    text timezone
    int default_capacity
    bool auto_booking_enabled
    bool is_active
  }
  location_operating_hours {
    uuid id PK
    uuid location_id FK
    smallint weekday "0=Sun"
    time opens_at
    time closes_at
  }
  location_closures {
    uuid id PK
    uuid location_id FK
    date starts_on
    date ends_on
  }
  location_facilities {
    uuid id PK
    uuid location_id FK
    facility_type facility_type
    text name
    int capacity
    bool is_bookable "exclusive resource"
  }
  coach_locations {
    uuid coach_id PK,FK
    uuid location_id PK,FK
    bool is_primary
  }
  coach_availability {
    uuid id PK
    uuid coach_id FK
    uuid location_id FK
    smallint weekday
    time start_time
    time end_time
    date effective_from
    date effective_to
  }
  coach_time_off {
    uuid id PK
    uuid coach_id FK
    tstzrange period
  }
```

## 4 · Programmes & packages

```mermaid
erDiagram
  programmes ||--o{ programme_locations : "offered at"
  locations ||--o{ programme_locations : offers
  packages ||--o{ package_programmes : "valid for"
  programmes ||--o{ package_programmes : ""
  packages ||--o{ package_locations : "valid at"
  locations ||--o{ package_locations : ""
  packages ||--o{ package_purchases : "sold as"
  students ||--o{ package_purchases : owns
  package_purchases ||--o{ credit_ledger : "credit history"
  bookings ||--o{ credit_ledger : "deducts"

  programmes {
    uuid id PK
    text name
    programme_category category
    audience audience
    int default_duration_minutes
    int max_participants
    bool auto_booking_enabled
    bool is_active
  }
  programme_locations {
    uuid programme_id PK,FK
    uuid location_id PK,FK
    numeric price_myr "location price"
    bool is_active
  }
  packages {
    uuid id PK
    text name
    numeric price_myr
    int credits
    int validity_days
    bool is_transferable
    text transfer_rules
    bool is_active
  }
  package_purchases {
    uuid id PK
    uuid student_id FK
    uuid package_id FK
    numeric price_myr "snapshot"
    int credits_total "snapshot"
    timestamptz starts_at
    timestamptz expires_at
    purchase_status status
  }
  credit_ledger {
    uuid id PK
    uuid package_purchase_id FK
    uuid booking_id FK
    credit_entry_type entry_type
    int credits "+/-"
    text reason
    uuid performed_by FK
  }
```

## 5 · Booking

```mermaid
erDiagram
  coaches ||--o{ lesson_sessions : teaches
  locations ||--o{ lesson_sessions : "held at"
  location_facilities ||--o{ lesson_sessions : uses
  programmes ||--o{ lesson_sessions : "type"
  lesson_sessions ||--o{ bookings : contains
  students ||--o{ bookings : makes
  package_purchases ||--o{ bookings : "pays with"
  bookings ||--o| booking_attendance : "attendance"
  bookings ||--o| bookings : "rescheduled from"

  lesson_sessions {
    uuid id PK
    uuid coach_id FK
    uuid location_id FK
    uuid facility_id FK
    uuid programme_id FK
    tstzrange during "EXCLUDE coach/facility overlap"
    int capacity
    session_status status
  }
  bookings {
    uuid id PK
    uuid session_id FK "null while requested"
    uuid student_id FK
    uuid coach_id FK
    uuid location_id FK
    uuid programme_id FK
    tstzrange during "EXCLUDE student overlap"
    booking_status status
    booking_method method
    uuid package_purchase_id FK
    uuid rescheduled_from_id FK
  }
  booking_attendance {
    uuid id PK
    uuid booking_id FK,UK
    attendance_status status
    bool credit_deducted
    uuid marked_by FK
  }
```

## 6 · Payments

```mermaid
erDiagram
  payment_methods ||--o{ payments : "paid by"
  students ||--o{ payments : "for"
  package_purchases ||--o{ payments : settles
  profiles ||--o{ payments : "submitted / verified by"
  payments ||--o{ refunds : "refunded by"

  payment_methods {
    uuid id PK
    text key UK "cash | bank_transfer | online | …"
    text name
    bool requires_reference
    bool is_online
  }
  payments {
    uuid id PK
    uuid student_id FK
    uuid package_purchase_id FK
    uuid method_id FK
    numeric amount_myr
    payment_status status "submitted → verified/rejected"
    text reference
    text receipt_path "private bucket"
    text receipt_number UK "issued on verification"
    text gateway
    text gateway_transaction_id UK
  }
  refunds {
    uuid id PK
    uuid payment_id FK
    numeric amount_myr
    refund_status status
    int credits_reversed
  }
```

## 7 · Coaching & practice

```mermaid
erDiagram
  bookings ||--o{ coaching_notes : "lesson record"
  students ||--o{ coaching_notes : receives
  coaches ||--o{ coaching_notes : writes
  coaching_notes ||--o| coaching_private_notes : "coach-only"
  students ||--o{ assessments : assessed
  students ||--o{ student_milestones : achieves
  drills ||--o{ student_drills : "assigned as"
  students ||--o{ student_drills : practises
  student_drills ||--o{ practice_logs : "logged in"
  students ||--o{ swing_videos : "filmed in"
  bookings ||--o{ swing_videos : "during"

  coaching_notes {
    uuid id PK
    uuid booking_id FK
    uuid student_id FK
    uuid coach_id FK
    nusa_stage stage
    text lesson_objectives
    text observations
    text technical_feedback
    text practice_recommendations
    text progress_summary
    timestamptz published_at
  }
  assessments {
    uuid id PK
    uuid student_id FK
    uuid coach_id FK
    nusa_stage stage
    assessment_type assessment_type
    jsonb scores
    text summary
  }
  drills {
    uuid id PK
    text title
    drill_category category
    difficulty difficulty
    int repetitions
    int duration_minutes
  }
  student_drills {
    uuid id PK
    uuid drill_id FK
    uuid student_id FK
    uuid assigned_by FK
    drill_status status
  }
  swing_videos {
    uuid id PK
    uuid student_id FK
    uuid booking_id FK
    text storage_path UK
    bigint size_bytes
    text coach_feedback
  }
```

## 8 · Remuneration & notifications

```mermaid
erDiagram
  coaches ||--o{ coach_pay_rules : "paid by"
  coach_pay_rules ||--o{ coach_earnings : "applied in"
  lesson_sessions ||--o{ coach_earnings : earns
  coaches ||--o{ coach_statements : "monthly"
  coach_statements ||--o{ coach_earnings : groups
  profiles ||--o{ notifications : receives
  notifications ||--o{ notification_outbox : "delivered via"
  profiles ||--o{ push_subscriptions : "devices"

  coach_pay_rules {
    uuid id PK
    uuid coach_id FK "null = academy default"
    uuid programme_id FK
    uuid location_id FK
    pay_rule_type rule_type
    numeric amount_myr
    numeric percentage
    date effective_from
  }
  coach_earnings {
    uuid id PK
    uuid coach_id FK
    uuid session_id FK
    uuid booking_id FK
    uuid rule_id FK
    numeric amount_myr
    earning_status status
  }
  coach_statements {
    uuid id PK
    uuid coach_id FK
    date period_month
    statement_status status
  }
  notifications {
    uuid id PK
    uuid recipient_id FK
    notification_type type
    text title
    timestamptz read_at
  }
  notification_outbox {
    uuid id PK
    uuid notification_id FK
    delivery_channel channel
    delivery_status status
  }
```
