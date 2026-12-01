export const EXPERTISE_AREAS = [
  "finance",
  "healthcare",
  "data_analysis",
  "operations",
  "legal",
] as const;

export type ExpertiseArea = (typeof EXPERTISE_AREAS)[number];

export type TaskStatus =
  | "routing"
  | "awaiting_acceptance"
  | "assigned"
  | "needs_attention";

export type Priority = "normal" | "high";

export type RoutingRequestStatus =
  | "pending"
  | "completed"
  | "hung"
  | "superseded";

export type RoutingOutcome = "match" | "no_match" | "hung";

export type AssignmentStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "failed"
  | "cancelled";

export type AssignmentSource = "routing" | "manual";

export type RoutingScenario =
  | "random"
  | "force_match"
  | "force_no_match"
  | "force_hang"
  | "force_fast";

export interface Contributor {
  id: string;
  name: string;
  expertise: ExpertiseArea[];
  created_at: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  expertise: ExpertiseArea;
  priority: Priority;
  status: TaskStatus;
  active_assignment_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoutingRequest {
  id: string;
  task_id: string;
  status: RoutingRequestStatus;
  scenario: RoutingScenario;
  will_hang: number;
  resolve_at: string | null;
  outcome: RoutingOutcome | null;
  selected_contributor_id: string | null;
  eligible_contributor_ids: string;
  started_at: string;
  completed_at: string | null;
}

export interface Assignment {
  id: string;
  task_id: string;
  contributor_id: string;
  source: AssignmentSource;
  status: AssignmentStatus;
  routing_request_id: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface EventRecord {
  id: string;
  task_id: string;
  type: string;
  message: string;
  metadata: string | null;
  created_at: string;
}

export interface TaskDetail extends Task {
  active_assignment: (Assignment & { contributor: Contributor }) | null;
  pending_routing: RoutingRequest | null;
  events: EventRecord[];
  assignments: (Assignment & { contributor: Contributor })[];
  routing_requests: RoutingRequest[];
}

export interface DashboardData {
  tasks: Array<
    Task & {
      active_assignment: (Assignment & { contributor: Contributor }) | null;
      pending_routing: RoutingRequest | null;
      age_seconds: number;
    }
  >;
  contributors: Contributor[];
  server_now: string;
}
