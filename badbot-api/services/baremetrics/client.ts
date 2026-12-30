import axios, { AxiosError, AxiosInstance } from "axios";
import {
  CreateCustomerResponse,
  Customer,
  ListBaremetricsCustomerResponse,
  ShowBaremetricsSubscription,
  ShowCustomerResponse
} from "models/baremetrics";
import { SubscriptionDetails } from "models/paypal";
import {
  BehaviorSubject,
  catchError,
  combineLatestWith,
  concatMap,
  filter,
  from,
  iif,
  map,
  mergeMap,
  Observable,
  of,
  reduce,
  retry,
  switchMap,
  takeWhile,
  tap,
  timer
} from "rxjs";
import logger from "../../base/logger";
import { redis_cache } from "../../base/redis_cache";
import config from "../../configs";
import configs from "../../configs";

export interface BaremetricsPlanParams {
  oid: any;
  name: string;
  interval: string;
  intervalCount: number;
  amounts: { currency: string; symbol: string; symbol_right: boolean; amount: number }[];
}

export interface BaremetricsCustomerParams {
  oid: string;
  name?: string;
  email?: string;
  notes?: string;
}

export interface BaremetricsSubscriptionParams {
  oid: string;
  startedAt: number;
  planOid: string;
  customerOid: string;
  canceledAt?: number;
  quantity?: number;
}

export interface BaremetricsChargeParams {
  oid: string;
  customerOid: string;
  amount: number;
  currency: string;
  created: number;
}

export class BaremetricsClient {
  private sourceId: string | null = null;
  private readonly api: AxiosInstance;
  private readonly BAREMETRICS_CUSTOMERS_CACHE_KEY = "baremetrics:customers";


  constructor(apiKey: string = configs.baremetrics.apiKey, baseUrl: string = configs.baremetrics.baseUrl) {
    this.api = axios.create({
      baseURL: baseUrl,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json"
      }
    });
  }

  async listSources(): Promise<any[]> {
    const res = await this.api.get("/sources");
    return res.data.sources || [];
  }

  async getApiSourceId(): Promise<string> {
    if (this.sourceId) return this.sourceId;

    const sources = await this.listSources();
    const apiSource = sources.find((s: any) => s.provider === "baremetrics");

    if (!apiSource) {
      throw new Error(
        "No Baremetrics API source found. Please add \"Baremetrics API\" as a data source in Baremetrics Settings."
      );
    }

    this.sourceId = apiSource.id;
    return this.sourceId!;
  }

  async upsertPlan(params: BaremetricsPlanParams, dryRun: boolean = false): Promise<any> {
    if (dryRun) return { dryRun: true };

    const sourceId = await this.getApiSourceId();

    try {
      const res = await this.api.post(`/${sourceId}/plans`, {
        oid: params.oid,
        name: params.name,
        currency: params.amounts[0]?.currency?.toLowerCase(),
        amount: params.amounts[0]?.amount,
        interval: params.interval,
        interval_count: params.intervalCount
      });
      return res.data;
    } catch (err: any) {
      if (err.response?.status === 422) return { alreadyExists: true };
      throw new Error(`Failed to create Baremetrics plan: ${err.response?.status} ${JSON.stringify(err.response?.data)}`);
    }
  }

  async updatePlan(planOid: string, params: Partial<BaremetricsPlanParams>, dryRun: boolean = false): Promise<any> {
    if (dryRun) return { dryRun: true };

    const sourceId = await this.getApiSourceId();
    try {
      const res = await this.api.put(`/${sourceId}/plans/${planOid}`, {
        name: params.name,
        currency: params.amounts?.[0]?.currency?.toLowerCase(),
        amount: params.amounts?.[0]?.amount,
        interval: params.interval,
        interval_count: params.intervalCount
      });
      return res.data;
    } catch (err: any) {
      throw new Error(`Failed to update Baremetrics plan: ${err.response?.status} ${JSON.stringify(err.response?.data)}`);
    }
  }

  async createCustomer(params: BaremetricsCustomerParams, dryRun = false): Promise<any> {
    if (dryRun) return { dryRun: true };

    const sourceId = await this.getApiSourceId();
    const body: any = { oid: params.oid };
    if (params.name) body.name = params.name;
    if (params.email) body.email = params.email;
    if (params.notes) body.notes = params.notes;

    try {
      const res = await this.api.post(`/${sourceId}/customers`, body);
      return res.data;
    } catch (err: any) {
      if (err.response?.status === 422) return { alreadyExists: true };
      throw new Error(`Failed to create Baremetrics customer: ${err.response?.status} ${JSON.stringify(err.response?.data)}`);
    }
  }

  async updateCustomer(customerOid: string, params: Partial<BaremetricsCustomerParams>, dryRun = false): Promise<any> {
    if (dryRun) return { dryRun: true };

    const sourceId = await this.getApiSourceId();
    const body: any = {};
    if (params.name) body.name = params.name;
    if (params.email) body.email = params.email;
    if (params.notes) body.notes = params.notes;

    try {
      const res = await this.api.put(`/${sourceId}/customers/${customerOid}`, body);
      return res.data;
    } catch (err: any) {
      throw new Error(`Failed to update Baremetrics customer: ${err.response?.status} ${JSON.stringify(err.response?.data)}`);
    }
  }

  async createSubscription(params: BaremetricsSubscriptionParams, dryRun = false): Promise<any> {
    if (dryRun) return { dryRun: true };

    const sourceId = await this.getApiSourceId();
    const body: any = {
      oid: params.oid,
      started_at: params.startedAt,
      plan_oid: params.planOid,
      customer_oid: params.customerOid,
      quantity: params.quantity || 1
    };
    if (params.canceledAt) body.canceled_at = params.canceledAt;

    try {
      const res = await this.api.post(`/${sourceId}/subscriptions`, body);
      return res.data;
    } catch (err: any) {
      if (err.response?.status === 422) return { alreadyExists: true };
      throw new Error(`Failed to create Baremetrics subscription: ${err.response?.status} ${JSON.stringify(err.response?.data)}`);
    }
  }

  async updateSubscription(subscriptionOid: string, body: any, dryRun = false): Promise<any> {
    if (dryRun) return { dryRun: true };

    const sourceId = await this.getApiSourceId();
    try {
      const res = await this.api.patch(`/${sourceId}/subscriptions/${subscriptionOid}`, body);
      return res.data;
    } catch (err: any) {
      throw new Error(`Failed to update Baremetrics subscription: ${err.response?.status} ${JSON.stringify(err.response?.data)}`);
    }
  }

  async createCharge(params: BaremetricsChargeParams, dryRun = false): Promise<any> {
    if (dryRun) return { dryRun: true };

    const sourceId = await this.getApiSourceId();
    try {
      const res = await this.api.post(`/${sourceId}/charges`, {
        oid: params.oid,
        customer_oid: params.customerOid,
        amount: params.amount,
        currency: params.currency.toLowerCase(),
        created: params.created
      });
      return res.data;
    } catch (err: any) {
      if (err.response?.status === 422) return { alreadyExists: true };
      throw new Error(`Failed to create Baremetrics charge: ${err.response?.status} ${JSON.stringify(err.response?.data)}`);
    }
  }

  async listPlans(): Promise<any[]> {
    const sourceId = await this.getApiSourceId();
    const res = await this.api.get(`/${sourceId}/plans`);
    return res.data.plans || [];
  }

  async listCustomers(): Promise<any[]> {
    const sourceId = await this.getApiSourceId();
    const allCustomers: any[] = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
      const res = await this.api.get(`/${sourceId}/customers`, {
        params: {
          per_page: 200,
          page: page
        }
      });
      const customers = res.data.customers || [];
      allCustomers.push(...customers);
      hasMore = customers.length === 200;
      page++;
    }
    return allCustomers;
  }

  listCustomers$(): Observable<Customer[]> {
    const page$ = new BehaviorSubject(0);
    const customerListCache = config.paypal_baremetrics_sync_with_cache ? from(redis_cache.get(this.BAREMETRICS_CUSTOMERS_CACHE_KEY)) : of(null);
    return from(customerListCache).pipe(switchMap(value => {
      return iif(
        () => !!value,
        of(JSON.parse(value ?? JSON.stringify([])) as Customer[]),
        from(this.getApiSourceId())
          .pipe(
            tap(() => logger.info(`[Baremetris] Fetching customer list`)),
            combineLatestWith(page$),
            mergeMap(([sourceId, page]) => {
                logger.info(`[Baremetris] Fetching page ${page} for customer list for the source ${sourceId}`);
                return from(
                  this.api.get<ListBaremetricsCustomerResponse>(`/${sourceId}/customers`,
                    {
                      params: {
                        per_page: 200,
                        page
                      }
                    }
                  )
                ).pipe(
                  retry(({
                    count: 50,
                    delay: (error: any, retryCount: number) => {
                      logger.error(`[Baremetris] ${error.message}`);
                      return timer(retryCount * 1000);
                    },
                    resetOnSuccess: true
                  })),
                  map(res => res.data),
                  takeWhile(res => res.meta.pagination.has_more, true),
                  filter(res => !!res.customers.length),
                  map(({ customers, meta: { pagination: { has_more } } }) => ({ customers, has_more })),
                  tap(() => page$.next(page + 1))
                );
              }
              , 3),
            takeWhile(({ has_more }) => has_more, true),
            reduce(
              (acc, { customers }) => {
                logger.info(`[Baremetrics] Current count: ${acc.length}. Retrieved ${customers.length} customers`);
                return acc.concat(...customers);
              }, [] as Customer[]),
            tap(customers => redis_cache.setex(this.BAREMETRICS_CUSTOMERS_CACHE_KEY, 3600, JSON.stringify(customers)))
          ));
    }));
  }

  listCustomersByOid$() {
    return this.listCustomers$().pipe(
      map(customers => new Map(customers.map(customer => [customer.oid, customer])))
    );
  }


  upsertSubscriptionByCustomerOid$(customer: Customer, paypalSubscription: SubscriptionDetails, dryRun = false) {
    return from(this.getApiSourceId()).pipe(
      tap(() => logger.info(`Upserting subscription ${paypalSubscription.id} by customer ${customer.oid}`)),
      filter(() => !dryRun),
      switchMap(sourceId => from(
          this.api.get<ShowBaremetricsSubscription>(
            `/${sourceId}/subscriptions/${paypalSubscription.id}`, // TODO - adjust logic for 404 sub
            {
              params: {
                customer_oid: customer.oid
              }
            })
        ).pipe(
        catchError((err: AxiosError) => {
          logger.error(`m=upsertSubscriptionByCustomerOid$, msg=Failed to retrieve subscription ${paypalSubscription.id} for customer ${customer.oid}`);
          return of({ success: false, cause: err.message, data: { subscription: null } });
        }),
        concatMap(res => {
          if (res.data.subscription?.oid) {
            logger.info(`m=upsertSubscriptionByCustomerOid$, msg=Retrieved subscription ${res.data.subscription?.oid} for customer ${res.data.subscription?.customer.oid}`);
              if (res.data.subscription.active && paypalSubscription.status === "CANCELLED") {
                logger.info(`m=upsertSubscriptionByCustomerOid$, msg=Canceling subscription ${res.data.subscription.oid} for customer ${res.data.subscription.customer.oid}`);
                return this.cancelSubscription$(res.data, sourceId, paypalSubscription, dryRun);
              }

            logger.info(`m=upsertSubscriptionByCustomerOid$, msg=Updating subscription ${res.data.subscription.oid}`);
              return this.updateSubscription$(res.data, sourceId, paypalSubscription, dryRun);
            }
          logger.info(`m=upsertSubscriptionByCustomerOid$, msg=Creating subscription with OID ${paypalSubscription.id}`);
            return this.createSubscription$(sourceId, paypalSubscription, customer);
          }),
        map(res => res?.data),
        tap(() => logger.info(`Successfully upserted customer subscription ${paypalSubscription.id} for customer ${customer.oid}`))
        )
      )
    );
  }

  createOrGetCustomer$(customerParam: BaremetricsCustomerParams, dryRun = false) {
    return from(this.getApiSourceId())
      .pipe(
        tap(() => logger.info(`Creating baremetrics customer from paypal customer ${customerParam.oid}`)),
        filter(() => !dryRun),
        switchMap(sourceId => {
            logger.info(`Inserting customer with data: ${JSON.stringify(customerParam)}`);

            return from(
              this.api.post<CreateCustomerResponse>(`/${sourceId}/customers`,
                customerParam
              )
            ).pipe(
              catchError((err: AxiosError) => {
                logger.error(`m=createCustomer$, [Status=${err.status}] Error while creating baremetrics customer with id ${customerParam.oid}, ${err.message}`);

                return of({ success: false, cause: err.message, data: null });
              }),
              map(res => res.data?.customer),
              switchMap(customer => {
                return iif(
                  () => !!customer,
                  of(customer),
                  from(this.api.get<ShowCustomerResponse>(`/${sourceId}/customers/${customerParam.oid}`))
                    .pipe(map(res => res.data.customer))
                );
              })
            );
          }
        ),
      );
  }

  async listSubscriptions(): Promise<any[]> {
    const sourceId = await this.getApiSourceId();
    const res = await this.api.get(`/${sourceId}/subscriptions`, {
      params: {
        per_page: 200
      }
    });
    return res.data.subscriptions || [];
  }

  async listCharges(params: { start?: number; end?: number } = {}): Promise<any[]> {
    const sourceId = await this.getApiSourceId();
    const allCharges: any[] = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
      const res = await this.api.get(`/${sourceId}/charges`, {
        params: {
          per_page: 200,
          page: page,
          start: params.start,
          end: params.end
        }
      });
      const charges = res.data.charges || [];
      allCharges.push(...charges);
      hasMore = charges.length === 200;
      page++;
    }
    return allCharges;
  }

  getUnixTimeFromIso(date: string) {
    return Math.floor(new Date(date).getTime() / 1000);
  }

  getCancellationTimeFromPaypalSubscription(subscription: SubscriptionDetails) {
    if (subscription.status === "CANCELLED") {
      return { canceled_at: this.getUnixTimeFromIso(subscription.status_update_time) };
    }

    return {};
  }

  private updateSubscription$ = (data: Partial<ShowBaremetricsSubscription> = {}, sourceId: string, paypalSubscription: SubscriptionDetails, dryRun: boolean) => {
    const hasQuantityChanged = data.subscription?.quantity !== parseInt(paypalSubscription.quantity, 10);
    const hasPlanChanged = data.subscription?.plan?.oid !== paypalSubscription?.plan_id;

    if (data.subscription?.active && (hasQuantityChanged || hasPlanChanged)) {
      return from(
        this.api.put(`/${sourceId}/subscriptions/${paypalSubscription.id}`, {
          plan_oid: paypalSubscription.plan_id,
          quantity: paypalSubscription.quantity
        })
      ).pipe(
        filter(() => !dryRun),
        map(res => res.data),
        catchError((err: AxiosError) => {
          console.error(err);
          logger.error(`m=updateSubscription$, msg=[Status=${err.status}] Error while updating baremetrics subscription: ${err.message}`);
          return of({ success: false, cause: err.message, data: {} });
        })
      );
    }

    logger.info("m=updateSubscription$, msg=No changes to make")
    return of({ success: false, cause: "No changes to make", data: {} });
  };

  private createSubscription$ = <B>(sourceId: B, paypalSubscription: SubscriptionDetails, customer: Customer) => {
    return from(this.api.post(`/${sourceId}/subscriptions`, {
      oid: paypalSubscription.id,
      started_at: this.getUnixTimeFromIso(paypalSubscription.start_time),
      plan_oid: paypalSubscription.plan_id,
      customer_oid: customer.oid,
      quantity: paypalSubscription.quantity,
      ...this.getCancellationTimeFromPaypalSubscription(paypalSubscription)
    })).pipe(
      catchError(err => {
        logger.error(`m=createSubscription$, msg=[Status=${err.status}] Error while creating baremetrics subscription: ${err.message}`);
        return of({ success: false, cause: err.message, data: {} });
      })
    );
  };

  private cancelSubscription$(data: ShowBaremetricsSubscription, sourceId: string, paypalSubscription: SubscriptionDetails, dryRun: boolean) {
    return from(
      this.api.put(`/${sourceId}/subscriptions/${data.subscription.oid}/cancel`, { canceled_at: this.getUnixTimeFromIso(paypalSubscription.status_update_time) })
    ).pipe(
      catchError(err => {
        logger.error(`m=cancelSubscription$, msg=[Status=${err.status}] Error while canceling baremetrics subscription: ${err.message}`);
        return of({ success: false, cause: err.message, data: {} });
      })
    );
  }
}
