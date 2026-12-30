export interface PaypalListSubscriptions {
  subscriptions: PayPalSubscription[];
  links: PaypalLinkRef[];
}

export interface PayPalSubscription {
  status: string;
  id: string;
  auto_renewal: boolean;
  create_time: string;
  links: PaypalLinkRef[];
}

export interface PaypalLinkRef {
  href: string;
  rel: string;
  method: string;
}

export type SubscriptionDetails = {
  id: string;
  plan_id: string;
  start_time: string;
  quantity: string;
  shipping_amount: ShippingAmount;
  subscriber: Subscriber;
  billing_info: BillingInfo;
  create_time: string;
  update_time: string;
  links: Link[];
  status: string;
  status_update_time: string;
}

export type BillingInfo = {
  outstanding_balance: ShippingAmount;
  cycle_executions: CycleExecution[];
  last_payment: LastPayment;
  next_billing_time: Date;
  failed_payments_count: number;
}

export type CycleExecution = {
  tenure_type: string;
  sequence: number;
  cycles_completed: number;
  cycles_remaining: number;
  total_cycles: number;
}

export type LastPayment = {
  amount: ShippingAmount;
  time: Date;
}

export type ShippingAmount = {
  currency_code: string;
  value: string;
}

export type Link = {
  href: string;
  rel: string;
  method: string;
}

export type Subscriber = {
  shipping_address: ShippingAddress;
  name: SubscriberName;
  email_address: string;
  payer_id: string;
}

export type SubscriberName = {
  given_name: string;
  surname: string;
}

export type ShippingAddress = {
  name: ShippingAddressName;
  address: Address;
}

export type Address = {
  address_line_1: string;
  address_line_2: string;
  admin_area_2: string;
  admin_area_1: string;
  postal_code: string;
  country_code: string;
}

export type ShippingAddressName = {
  full_name: string;
}

export type SubscriptionTransactionList = {
  transactions: Transaction[];
  links: Link[];
}


export type Transaction = {
  id: string;
  status: string;
  payer_email: string;
  payer_name: PayerName;
  amount_with_breakdown: AmountWithBreakdown;
  time: Date;
}

export type AmountWithBreakdown = {
  gross_amount: Amount;
  fee_amount: Amount;
  net_amount: Amount;
}

export type Amount = {
  currency_code: string;
  value: string;
}

export type PayerName = {
  given_name: string;
  surname: string;
}

export interface SubscriptionWithDetails extends PayPalSubscription {
  details: SubscriptionDetails;
}