export type User = { id: string; name: string; email: string; line_user_id?: string | null };

export type TicketStatus = "new" | "settled" | "canceled";
export type Tag = { id: string; name: string };
export type AgentMemory = { id: string; content: string; created_at: string; scope?: "personal" | "shared" };

export type Ticket = {
  tag_ids?: string[];
  recurring_ticket_id?: string | null;
  id: string;
  display_id: number;
  date: string;
  title: string;
  amount: number;
  payer_user_id: string;
  payer_name?: string;
  ratio_f: number;
  ratio_o: number;
  share_f: number;
  share_o: number;
  status: TicketStatus;
  category: string;
  memo: string;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type TicketInput = {
  tag_ids?: string[];
  date: string;
  title: string;
  amount: number;
  payer_user_id: string;
  ratio_f: number;
  ratio_o: number;
  status: TicketStatus;
  category: string;
  memo: string;
};

export type RecurringFrequency = "weekly" | "monthly" | "month_end" | "yearly";

export type RecurringTicketInput = Omit<TicketInput, "status"> & { frequency: RecurringFrequency };

export type RecurringTicket = RecurringTicketInput & {
  id: string;
  enabled: boolean;
  version: number;
  next_date: string;
  last_generated_date: string | null;
};

export type Summary = {
  from_: string;
  to: string;
  total_amount: number;
  ticket_count: number;
  paid_by_f: number;
  paid_by_o: number;
  share_f: number;
  share_o: number;
  balance_f: number;
  balance_o: number;
  settlement: { from_user: string | null; to_user: string | null; amount: number };
};

export type CalendarDay = {
  date: string;
  total_amount: number;
  ticket_count: number;
  paid_by_f: number;
  paid_by_o: number;
};

export type CalendarMonthSummary = {
  month: number;
  total_amount: number;
  ticket_count: number;
  paid_by_f: number;
  paid_by_o: number;
};

export type Category = {
  id: string;
  name: string;
  color: string;
  description?: string;
  icon?: string;
  is_default?: boolean;
};

export type TicketTemplate = {
  id: string;
  name: string;
  title: string;
  amount: number;
  payer_user_id: string | null;
  ratio_f: number;
  ratio_o: number;
  status: TicketStatus;
  category: string;
  memo: string;
};

export type TicketTemplateInput = Omit<TicketTemplate, "id">;

export type AppSettings = {
  closing_day: number;
};

export type MonthlySettlement = {
  period_key: string;
  status: string;
  memo: string;
  closing_day: number;
};

export type AuditLog = {
  id: string;
  actor_user_id: string | null;
  actor_name?: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
};
