export type ListBaremetricsCustomerResponse = {
  customers: Customer[];
  meta: Meta;
}

export type CreateCustomerResponse = {
  customer: Customer
}

export type Customer = {
  oid: string;
  source_id: string;
  source: Source;
  id: string;
  created: number;
  email: string;
  phone_number: null;
  name: null | string;
  display_image: string;
  display_name: string;
  notes: null;
  ltv: number;
  other_revenue: number;
  link: string;
  excluded_from_recover_email: null;
  excluded_from_ci_email: null;
  excluded_from_recover_widget: null;
  is_active: boolean;
  is_canceled: boolean;
  is_delinquent: boolean;
  current_mrr: number;
  current_plans: CurrentPlan[];
  properties: any[];
}

export type ShowCustomerResponse = {
  customer: Customer;
}


export type CurrentPlan = {
  oid: string;
  source_id: string;
  source: string;
  name: string;
  interval: string;
  interval_count: number;
  trial_duration: null;
  trial_duration_unit: null;
  created: number;
  active: boolean;
  setup_fees: number;
  amounts: Amount[];
}


export type Source = "baremetrics" | "stripe";

export type Meta = {
  pagination: Pagination;
}

export type Pagination = {
  has_more: boolean;
  page: number;
  per_page: number;
  total_count: number;
}
export type ShowBaremetricsSubscription = {
  subscription: Subscription;
}

export type Subscription = {
  oid: string;
  source_id: string;
  source: string;
  customer: Customer;
  canceled_at: null;
  started_at: number;
  processed: boolean;
  active: boolean;
  quantity: number;
  discount: number;
  plan: Plan;
}


export type Plan = {
  oid: string;
  source_id: string;
  source: string;
  name: string;
  interval: string;
  interval_count: number;
  trial_duration: null;
  trial_duration_unit: null;
  created: number;
  active: boolean;
  setup_fees: number;
  amounts: Amount[];
}

export type Amount = {
  currency: string;
  symbol: string;
  symbol_right: boolean;
  amount: number;
}


