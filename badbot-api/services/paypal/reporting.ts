import axios, { AxiosInstance } from "axios";
import { PaypalListSubscriptions, SubscriptionDetails, SubscriptionTransactionList } from "models/paypal";
import {
  BehaviorSubject,
  bufferCount,
  catchError,
  combineLatestWith,
  concatMap,
  delay,
  filter,
  from,
  map,
  mergeMap,
  Observable,
  of,
  reduce,
  retry,
  scan,
  Subject,
  switchMap,
  takeUntil,
  takeWhile,
  tap,
  timer
} from "rxjs";
import logger from "../../base/logger";
import configs from "../../configs";
import { generateAccessToken } from "./utils";


export class PayPalReportingClient {
  private readonly baseUrl: string;

  constructor() {
    this.baseUrl = configs.paypal.base;
  }

  private async getApi(): Promise<AxiosInstance> {
    const accessToken = await generateAccessToken();
    return axios.create({
      baseURL: this.baseUrl,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "Accept": "application/json",
        Prefer: "return=representation"
      }
    });
  }

  listBillingPlans(): Observable<any[]> {
    let pageInfo$ = new BehaviorSubject({ page: 1, totalPages: 1 });
    const fetchedAll$ = new Subject();

    return from(this.getApi()).pipe(
      combineLatestWith(pageInfo$),
      mergeMap(([api, { page, totalPages }]) => {

          return from(api.get("/v1/billing/plans", {
            params: {
              page: String(page),
              page_size: "20",
              total_required: "true"
            }
          })).pipe(
            map((res) => res.data as { plans?: any[]; total_pages?: number }),
            takeWhile(data => page < (data.total_pages ?? 1), true),
            tap((data) => {
                logger.info(`Processing page ${page} of ${totalPages}`);
              pageInfo$.next({ page: page + 1, totalPages: data.total_pages || 1 });
              if (page > (data.total_pages ?? 1)) fetchedAll$.next(true);
              }
            ),
            map((data) => data.plans)
          );

        }
      ),
      filter(val => !!val),
      scan((acc, val) => {
        logger.info(`fetched ${val.length} plans. have a total of ${acc.length}`);
        return acc.concat(...val);
      }, []),
      takeUntil(fetchedAll$)
      // mergeMap((plans) => {
      //   logger.info(`Successfully fetched ${plans.length} billing plans from PayPal.`);
      //   return plans;
      // })
    )


  }

  listSubscriptions(startDate: string, endDate: string) {
    let pageInfo$ = new BehaviorSubject({ page: 1 });
    const fetchedAll$ = new Subject();

    return from(this.getApi()).pipe(
      combineLatestWith(pageInfo$),
      mergeMap(([api, { page }]) => {
        logger.info(`m=listSubscriptions, msg=Listing subscriptions from PayPal from ${startDate} until ${endDate}`);
        return from(api.get<PaypalListSubscriptions>("/v1/billing/subscriptions", {
          params: this.subscriptionListQueryParams(page, startDate, endDate)
        })).pipe(
          delay(2000),
          retry({
            count: 50,
            delay: (_: any, retryCount: number) => {
              logger.error(`m=listSubscriptions, msg=failed to list subscriptions. Cause: ${_.message}`);
              return timer(retryCount * 1000);
            },
            resetOnSuccess: true
          }),
          map((res) => res.data),
          tap((data) => {
            logger.info(`[PayPal] Processing subscriptions page ${page}`);
            if (data.links.filter(links => links.rel === "next").length) { // TODO - remove after testing
              logger.info("[PayPal] Next page found.");
              return pageInfo$.next({ page: page + 1 });
            }
            fetchedAll$.next(true);
          }),
          mergeMap((data) => from(data.subscriptions)),
        );
      }),
      takeUntil(fetchedAll$),
      bufferCount(50),
      tap((data) => {
        logger.info(`[PayPal] Completed processing subscriptions with a total of ${data.flat(1).length}`);
      }),
      delay(1000)
    );
  }

  private subscriptionListQueryParams = (page: any, startDate?: string, endDate?: string) => {
    let params: Record<string, string> = {
      page: String(page),
      page_size: "20"

    };

    if (startDate) {
      params = {
        ...params,
        created_after: startDate,
        status_updated_after: startDate
      };
    }

    if (endDate) {
      params = {
        ...params,
        status_updated_before: endDate
      };
    }


    return params;
  };

  async getPlanDetails(planId: string): Promise<any> {
    const api = await this.getApi();
    const res = await api.get(`/v1/billing/plans/${planId}`);
    return res.data;
  }

  async getSubscription(subscriptionId: string): Promise<any> {
    const api = await this.getApi();
    const res = await api.get(`/v1/billing/subscriptions/${subscriptionId}`);
    return res.data;
  }

  listTransactions(startDate: string, endDate: string) {
    logger.info(`[PayPal] Streaming transactions via Subscriptions API...`);

    // API requires start_time and end_time.
    const start = startDate || "2015-01-01T00:00:00Z";
    const end = endDate || new Date().toISOString().replace(/\.\d{3}Z/, "Z");

    return this.listSubscriptions(start, end).pipe(
      mergeMap(subs => from(subs)), // Individual subscriptions
      mergeMap(sub => {
        return this.listSubscriptionTransactions(sub.id, start, end)
          .pipe(
            combineLatestWith(this.fetchSubscriptionDetails$(sub.id)),
            delay(1000),
            retry({
              count: 50,
              delay: (_: any, retryCount: number) => {
                logger.warn(`[PayPal] Retrying transaction fetch for subscription ${sub.id} (attempt ${retryCount + 1})`);
                return timer(retryCount * 1000);
              },
              resetOnSuccess: true
            }),
            catchError(err => {
              logger.warn(`[PayPal] Failed to fetch transactions for subscription ${sub.id}: ${err.message}`);
              return of([]);
            }),
            tap(([transactions, subDetails]) => {
              logger.info(`[PayPal] Fetched ${transactions.length} transactions for subscription ${subDetails.id}`);
            }),
            concatMap(([transactions, subDetails]) => from(transactions).pipe(combineLatestWith(of(subDetails)))),
            map(([t, subDetails]) => {
              const { status, time, payer_name, amount_with_breakdown: { gross_amount: { value, currency_code } } } = t;
              const { id: subId, subscriber: { payer_id, name, email_address } } = subDetails;

              return {
                status,
                time,
                payer_name,
                payer_id,
                name,
                email_address,
                currency_code,
                value,
                subId
              };
            })
          );
      }, 3)
    )

  }

  listSubscriptionsWithDetails$(startDate: string, endDate: string) {
    return this.listSubscriptions(startDate, endDate).pipe(
      concatMap((subscriptions) => from(subscriptions)
        .pipe(
          mergeMap((subscription) => {
            return this.fetchSubscriptionDetails$(subscription.id)
              .pipe(
                retry({
                  count: 50,
                  delay: (_: any, retryCount: number) => {
                    logger.error(`m=listSubscriptionsWithDetails$, msg=failed to fetch subscription details. Cause: ${_.message}`);
                    return timer(retryCount * 1000);
                  },
                  resetOnSuccess: true
                }),
              );
          }, 2),
          bufferCount(100),
          delay(1000)
        ))
    );
  }

  listSubscriptionsByEmail$(startDate: string, endDate: string) {
    return this.listSubscriptionsWithDetails$(startDate, endDate).pipe(
      reduce((acc, details) => {
        details.forEach((detail) =>
          acc.set(`${detail.subscriber.email_address}-${detail.id}`, detail));
        return acc;
      }, new Map<string, SubscriptionDetails>)
    );
  }


  fetchSubscriptionDetails$(
    subscriptionId: string
  ) {
    return from(this.getApi()).pipe(switchMap((api) => from(api.get<SubscriptionDetails>(`/v1/billing/subscriptions/${subscriptionId}`))), map(res => res.data));
  }

  private listSubscriptionTransactions(
    subscriptionId: string,
    startTime: string,
    endTime: string
  ) {
    return from(this.getApi()).pipe(switchMap((api) => from(api.get<SubscriptionTransactionList>(`/v1/billing/subscriptions/${subscriptionId}/transactions`, {
      params: {
        start_time: startTime,
        end_time: endTime
      }
    }))), map(res => res.data.transactions));
  }
}

