export type Role = 'admin' | 'faculty' | 'student' | 'club';

export interface Me {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  role: Role;
  department_code: string | null;
  must_change_password: boolean;
  google_linked: boolean;
  /** Admins only: the full admin (other admins, audit log, permanent deletes). */
  is_superadmin?: boolean;
}

export interface AuthConfig {
  google_client_id: string | null;
  password_login: boolean;
  password_reset_email: boolean;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: Me;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

export interface User {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  designation: string | null;
  role: Role;
  /** Main department. */
  department_id: number | null;
  /** Every department the user belongs to, main one first (faculty may have several). */
  department_ids: number[];
  /** Students: their section in the latest academic year. */
  section_id: number | null;
  section_label: string | null;
  is_active: boolean;
  is_superadmin?: boolean;
  must_change_password: boolean;
  google_linked: boolean;
  locked_until: string | null;
  last_login_at: string | null;
  /** When they ticked "I agree to the privacy policy" at sign-in, and which version. */
  privacy_accepted_at?: string | null;
  privacy_version?: string | null;
  created_at: string;
}

export interface Department {
  id: number;
  code: string;
  name: string;
}

export interface Section {
  id: number;
  department_id: number;
  department_code: string | null;
  semester: number;
  name: string;
  academic_year: string;
  student_count: number;
}

export interface Subject {
  id: number;
  code: string;
  name: string;
  department_id: number | null;
  semester: number | null;
}

export interface Assignment {
  id: number;
  faculty_id: string;
  faculty_name: string;
  faculty_username: string;
  section_id: number;
  section_label: string;
  subject_id: number;
  subject_code: string;
  subject_name: string;
}

export type ImportKind = 'students' | 'faculty' | 'mapping';
export type ImportStatus = 'uploaded' | 'parsing' | 'preview' | 'committing' | 'done' | 'failed';

export interface ImportRowError {
  row: number;
  errors: string[];
  values: Record<string, unknown>;
}

export interface ImportJob {
  id: string;
  kind: ImportKind;
  status: ImportStatus;
  original_filename: string;
  academic_year: string;
  header_map: Record<string, string> | null;
  source_headers: string[] | null;
  preview_rows: Record<string, unknown>[] | null;
  error_rows: ImportRowError[] | null;
  total_rows: number;
  valid_rows: number;
  created_count: number;
  updated_count: number;
  message: string | null;
  has_credentials: boolean;
  created_at: string;
}

export interface ImportFields {
  kind: ImportKind;
  required: string[];
  optional: string[];
}

export interface IntegrityEvent {
  id: number;
  user_id: string;
  username: string;
  full_name: string;
  session_id: string;
  attempt_id: string | null;
  kind: string;
  client_at: string;
  received_at: string;
  meta: Record<string, unknown> | null;
}

export interface TraceResult {
  found: boolean;
  short_code?: string;
  session_id?: string;
  user_id?: string;
  username?: string;
  full_name?: string;
  role?: string;
  session_started_at?: string;
  user_agent?: string;
  incident_count: number;
}

export interface GuardSession {
  session_id: string;
  short_code: string;
  label: string;
}

// ---------------------------------------------------------------- activities

export type ActivityKind = 'quiz' | 'assignment' | 'poll' | 'flashcards';
export type QuestionType = 'mcq' | 'true_false' | 'fill_blank' | 'multi_select' | 'justify' | 'open_ended';

export interface QOption {
  id?: string | null;
  text: string;
  image_id?: string | null;
  correct?: boolean;
}

export interface QuestionData {
  type: QuestionType;
  stem: string;
  stem_image_id?: string | null;
  options: QOption[];
  answer: Record<string, unknown>;
  marks: string | number;
  partial_credit: boolean;
  explanation?: string | null;
  tags: string[];
  time_limit_seconds?: number | null;
  rubric: RubricItem[];
}

export interface RubricItem {
  id?: string | null;
  criterion: string;
  max: number | string;
}

export interface Question extends QuestionData {
  id: string;
  position: number;
}

export interface ActivitySummary {
  id: string;
  title: string;
  description: string | null;
  kind: ActivityKind;
  status: 'draft' | 'published' | 'archived';
  subject_id: number | null;
  department_id: number | null;
  section_ids: number[];
  semesters: number[];
  class_labels: string[];
  time_limit_seconds: number | null;
  question_count: number;
  total_marks: string;
  /** A club's activity: the same values, called points instead of marks. */
  uses_points: boolean;
  assignment_count: number;
  created_at: string;
  updated_at: string;
}

export interface Activity extends ActivitySummary {
  questions: Question[];
}

export interface AssignmentInfo {
  id: string;
  activity_id: string;
  activity_title: string;
  activity_kind: ActivityKind;
  start_at: string;
  due_at: string | null;
  allow_late: boolean;
  max_attempts: number;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  instant_feedback: boolean;
  show_answers: 'never' | 'after_submit' | 'after_due';
  release_mode: 'immediate' | 'after_due' | 'manual';
  released_at: string | null;
  time_limit_seconds: number | null;
  max_violations: number;
  require_fullscreen: boolean;
  require_camera?: boolean;
  /** Questions drawn as protected video (src/secure/); false for a student the teacher exempted. */
  protect_questions?: boolean;
  notify: boolean;
  instructions: string | null;
  is_room: boolean;
  join_code: string | null;
  accepting_joins: boolean;
  host_name: string | null;
  uses_points: boolean;
  section_ids: number[];
  student_ids: string[];
  target_labels: string[];
  student_count: number;
  submitted_count: number;
  created_at: string;
}

export interface MyActivity {
  assignment_id: string;
  title: string;
  kind: ActivityKind;
  question_count: number;
  start_at: string;
  due_at: string | null;
  allow_late: boolean;
  /** Optional note from the teacher or club organiser, shown before starting. */
  instructions: string | null;
  time_limit_seconds: number | null;
  attempts_used: number;
  attempts_left: number | null;
  in_progress_attempt_id: string | null;
  can_start: boolean;
  /** open | late | not_started | closed */
  window: string;
  best_attempt_id: string | null;
  score: string | null;
  max_score: string | null;
  pending_grading: boolean;
  submitted_at: string | null;
  uses_points: boolean;
  missed?: boolean;
  /** Shown in the pre-quiz checklist. */
  max_violations: number;
  require_fullscreen: boolean;
  require_camera?: boolean;
  /** Questions drawn as protected video (src/secure/); false for a student the teacher exempted. */
  protect_questions?: boolean;
}

/** The pre-quiz checklist sent with a new start (a resumed attempt needs none). */
export interface StartChecklist {
  checklist_accepted: boolean;
  /** "My phone is on Do Not Disturb and calls are silenced": only true may start. */
  dnd_confirmed: boolean;
  /** camera proctoring: the camera is on and saw the student */
  camera_ready?: boolean;
}

export interface AttemptState {
  attempt_id: string;
  assignment_id: string;
  activity_title: string;
  activity_kind: ActivityKind;
  status: 'in_progress' | 'submitted';
  submit_reason: string | null;
  total: number;
  current_index: number;
  answered: number[];
  linear: boolean;
  instant_feedback: boolean;
  started_at: string;
  deadline_at: string | null;
  server_now: string;
  violations: number;
  max_violations: number;
  require_fullscreen: boolean;
  require_camera?: boolean;
  /** Questions drawn as protected video (src/secure/); false for a student the teacher exempted. */
  protect_questions?: boolean;
  /** The student's Do Not Disturb answer before starting (null: started before the checklist). */
  dnd_confirmed: boolean | null;
  attempt_no: number;
  uses_points: boolean;
}

export interface Feedback {
  correct: boolean | null;
  score: string | null;
  marks: string;
  key: { choices?: string[]; blanks?: string[] };
  explanation: string | null;
}

export interface PlayQuestion {
  index: number;
  total: number;
  question: {
    id: string;
    type: QuestionType;
    stem: string;
    stem_image_id: string | null;
    options: { id: string; text: string; image_id: string | null }[];
    marks: string;
    time_limit_seconds: number | null;
    blank_count?: number;
    select_count?: number;
    back?: string | null;
  };
  response: Record<string, unknown> | null;
  locked: boolean;
  question_deadline: string | null;
  server_now: string;
  feedback: Feedback | null;
}

export interface ReviewItem {
  index: number;
  question: PlayQuestion['question'];
  response: Record<string, unknown> | null;
  marks: string;
  score?: string | null;
  pending?: boolean;
  feedback?: string | null;
  correct?: boolean | null;
  key?: { choices?: string[]; blanks?: string[] };
  explanation?: string | null;
  rubric?: (RubricItem & { score: string | null })[];
}

export interface Review {
  attempt_id: string;
  status: string;
  submit_reason: string | null;
  submitted_at: string | null;
  scores_visible: boolean;
  answers_visible: boolean;
  score: string | null;
  max_score: string;
  needs_manual: boolean;
  violations: number;
  uses_points: boolean;
  items: ReviewItem[];
}

export interface ReportStudent {
  student_id: string;
  name: string;
  /** Name or team name typed when joining a club's room (null: shown by their own name). */
  display_name: string | null;
  usn: string;
  email: string | null;
  status: 'submitted' | 'in_progress' | 'not_started';
  attempts: number;
  attempt_id: string | null;
  score: string | null;
  max_score: string | null;
  accuracy: number | null;
  needs_manual: boolean;
  violations: number;
  /** Answer to "Do Not Disturb is on" in the pre-quiz checklist (null: not started, or before the checklist). */
  dnd_confirmed: boolean | null;
  checklist_accepted_at: string | null;
  /** camera proctoring was on and the camera saw the student at the start (null: not asked) */
  camera_ready?: boolean | null;
  /** How the device showed protected questions (the weakest it reported). */
  protection?: Protection | null;
  plain_questions?: boolean;
  /** review risk 0..1 from the integrity events (an order to review in, never a verdict) */
  risk?: number | null;
  review_band?: ReviewBand | null;
  submit_reason: string | null;
  late: boolean;
  submitted_at: string | null;
  /** Seconds from start to submit of the attempt that counts (null until submitted). */
  time_taken_seconds: number | null;
  /** Set when the latest attempt was auto-submitted for too many warnings. */
  blocked_attempt_id: string | null;
  unblocked: number;
  /** Place on the leaderboard of a club's room (`Report.ranked`); null otherwise or until submitted. */
  rank: number | null;
  /** Overview grid: question id -> correct | partial | wrong | pending | blank | answered */
  cells?: Record<string, string>;
}

export interface ReportQuestion {
  question_id: string;
  position: number;
  type: QuestionType;
  stem: string;
  marks: string;
  answered: number;
  correct: number;
  pending: number;
  accuracy: number | null;
  avg_score: string | null;
  options: { id: string; text: string; count: number; correct?: boolean }[];
  /** The key of a fill-in-the-blank question (graded activities only); options carry their own. */
  answer?: { blanks?: string[][] } | null;
}

export interface Report {
  assignment: AssignmentInfo;
  summary: {
    assigned: number;
    started: number;
    submitted: number;
    completion: number;
    avg_accuracy: number | null;
    avg_score: string | null;
    high_score: string | null;
    low_score: string | null;
    max_score: string;
    pending_grading: number;
    graded: boolean;
  };
  /** A club's room: students come as a leaderboard (most marks, then less time), with `rank`. */
  ranked: boolean;
  questions: ReportQuestion[];
  students: ReportStudent[];
}

export interface GradingItem {
  attempt_id: string;
  question_id: string;
  student: string;
  usn: string;
  type: QuestionType;
  stem: string;
  options: { id: string; text: string; correct?: boolean }[];
  response: Record<string, unknown> | null;
  marks: string;
  choice_correct: boolean | null;
  explanation: string | null;
  rubric: RubricItem[];
}

export interface StudentBrief {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
}

export interface TeachingClass {
  section_id: number;
  department_id: number;
  department_code: string | null;
  semester: number;
  section: string;
  academic_year: string;
  label: string;
  subjects: { id: number; code: string; name: string }[];
}

export interface MyClasses {
  department: { id: number; code: string; name: string } | null;
  /** Branches (departments) where the teacher has classes. */
  branches: { id: number; code: string; name: string }[];
  department_locked: boolean;
  can_use_sections: boolean;
  classes: TeachingClass[];
}

export interface AuditEntry {
  id: number;
  at: string;
  action: string;
  actor_id: string | null;
  actor: string | null;
  target: string | null;
  meta: Record<string, unknown> | null;
}

export interface RoomPreview {
  assignment_id: string;
  title: string;
  kind: ActivityKind;
  host: string | null;
  question_count: number;
  time_limit_seconds: number | null;
  start_at: string;
  due_at: string | null;
  instructions: string | null;
  /** open | late | not_started | closed */
  window: string;
  open: boolean;
  joined: boolean;
  uses_points: boolean;
  /** A club's room: ask for a name or team name for its leaderboard. */
  ask_name: boolean;
  /** The name or team name this student gave when they joined, if any. */
  my_name: string | null;
  /** Set when this student already has an attempt running (Continue skips the checklist). */
  in_progress_attempt_id: string | null;
  max_violations: number;
  require_fullscreen: boolean;
  require_camera?: boolean;
  /** Questions drawn as protected video (src/secure/); false for a student the teacher exempted. */
  protect_questions?: boolean;
}

// ---------------------------------------------------------------- admin statistics

export interface StatsTotals {
  students: number;
  faculty: number;
  clubs: number;
  departments: number;
  sections: number;
  activities: number;
  assignments: number;
  rooms: number;
  live_games: number;
  assigned: number;
  submitted: number;
  completion: number | null;
  avg_percent: number | null;
  pending_grading: number;
}

export interface DepartmentStats {
  department_id: number;
  code: string;
  name: string;
  students: number;
  faculty: number;
  sections: number;
  activities: number;
  assignments: number;
  assigned: number;
  submitted: number;
  completion: number | null;
  avg_percent: number | null;
}

export interface FacultyStats {
  user_id: string;
  name: string;
  username: string;
  email: string | null;
  role: Role;
  departments: string[];
  classes: number;
  activities: number;
  assignments: number;
  rooms: number;
  live_games: number;
  assigned: number;
  submitted: number;
  completion: number | null;
  avg_percent: number | null;
  pending_grading: number;
  last_assigned_at: string | null;
}

export interface AdminStats {
  date_from: string | null;
  date_to: string | null;
  department_id: number | null;
  totals: StatsTotals;
  departments: DepartmentStats[];
  faculty: FacultyStats[];
}

/** hardware: black in captures; software: ClearKey (development); fallback: split-frame canvas; plain: exempted by the teacher */
export type Protection = 'hardware' | 'software' | 'fallback' | 'plain';

export type ReviewBand = 'ok' | 'worth_a_look' | 'review_first';

/** The review risk of one attempt (backend services/proctor_risk.py). */
export interface AttemptReview {
  risk: number;
  band: ReviewBand;
  reasons: { area: string; vote: number; reason: string }[];
  features: Record<string, number>;
}
