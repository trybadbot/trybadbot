declare namespace Paypal {

  type PaypalItemType = "probot-bot-prime" | "probot-bot-premium" | "probot-membership-silver" | "probot-membership-gold" | "probot-membership-diamond" | "bot-prime" | "bot-premium" | "membership-silver" | "membership-gold" | "membership-diamond" | "unknown" | "prime" | "premium";

  interface ProcessedInvoice {
    id: string;
    description: string;
    createdAt: string;
    total: number;
    status: string;
  }

  interface CustomSubData {
    subId?: string;
    n?: number;
    user: string;
    checkoutId?: string;
  }

  interface RecurringData {
    interval_count: number;
    interval: moment.unitOfTime;
  }

  interface FixedPrice {
    currency_code: string;
    value: string;
  }

  interface PricingScheme {
    version: number;
    fixed_price: FixedPrice;
    create_time: string;
    update_time: string;
  }

  interface Frequency {
    interval_unit: string;
    interval_count: number;
  }

  interface BillingCycle {
    pricing_scheme: PricingScheme;
    frequency: Frequency;
    tenure_type: string;
    sequence: number;
    total_cycles: number;
  }

  interface SetupFee {
    currency_code: string;
    value: string;
  }

  interface PaymentPreferences {
    service_type: string;
    auto_bill_outstanding: boolean;
    setup_fee: SetupFee;
    setup_fee_failure_action: string;
    payment_failure_threshold: number;
  }

  interface Link {
      href: string;
      rel: string;
      method: string;
      encType: string;
  }

  interface ShortPlan {
    id: string;
    product_id: string;
    name: string;
    status: string;
    description: string;
    usage_type: string;
    create_time: string;
    links?: Link[];
  }

  interface Plan extends ShortPlan {
    billing_cycles: BillingCycle[];
    payment_preferences: PaymentPreferences;
    quantity_supported: boolean;
    update_time?: string;
  }


  interface ProcessedPlan extends Plan {
    product_name?: string;
    product_description?: string;
    product_item?: string;
  }

  interface Product {
    id: string;
    name: string;
    description: string;
    create_time: string;
    links?: {
        href: string;
        rel: string;
        method: string;
    }[];
  }

  interface ShippingAmount {
    currency_code: string;
    value: string;
  }

  interface SubscriberName {
    given_name: string;
    surname: string;
  }

  interface SubscriberAddress {
    address_line_1: string;
    admin_area_2: string;
    admin_area_1: string;
    postal_code: string;
    country_code: string;
  }

  interface ShippingAddress {
    address: SubscriberAddress;
  }

  interface Subscriber {
    email_address: string;
    payer_id: string;
    name: SubscriberName;
    shipping_address: ShippingAddress;
  }

  interface OutstandingBalance {
    currency_code: string;
    value: string;
  }

  interface CycleExecution {
    tenure_type: string;
    sequence: number;
    cycles_completed: number;
    cycles_remaining: number;
    current_pricing_scheme_version: number;
    total_cycles: number;
  }

  interface LastPaymentAmount {
    currency_code: string;
    value: string;
  }

  interface LastPayment {
    amount: LastPaymentAmount;
    time: string;
  }

  interface BillingInfo {
    outstanding_balance: OutstandingBalance;
    cycle_executions: CycleExecution[];
    last_payment: LastPayment;
    next_billing_time: string;
    failed_payments_count: number;
  }

  interface Subscription {
    status: string;
    status_update_time: string;
    id: string;
    plan_id: string;
    start_time: string;
    quantity: string;
    shipping_amount: ShippingAmount;
    subscriber: Subscriber;
    billing_info: BillingInfo;
    create_time: string;
    update_time: string;
    custom_id: string;
    plan_overridden: boolean;
  }

  interface Invoice {
    id: string;
    status: string;
    detail: InvoiceDetail;
    invoicer: Invoicer;
    primary_recipients: Recipient[];
    amount: Amount;
    due_amount: Amount;
    links: Link[];
    unilateral: boolean;
  }

  interface InvoiceDetail {
    reference: string;
    currency_code: string;
    note: string;
    invoice_number: string;
    invoice_date: string;
    viewed_by_recipient: boolean;
    group_draft: boolean;
    metadata: Metadata;
  }

  interface Metadata {
    create_time: string;
    recipient_view_url: string;
  }

  interface Invoicer {
    email_address: string;
  }

  interface Recipient {
    billing_info: BillingInfo;
  }

  interface BillingInfo {
    email_address: string;
  }

  interface Amount {
    currency_code: string;
    value: string;
  }
}
