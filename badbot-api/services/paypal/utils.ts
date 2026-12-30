import axios, { AxiosResponse } from "axios";
import { redis } from "../../base/redis";
import configs from "../../configs";
import { Logger } from "../../base/logger";

const logger = Logger.get('PaypalUtils');

export const generateAccessToken = async (): Promise<string> => {
  try {
    let paypalTokenData = await redis.get(configs.paypal.redis_token_key);
    let paypalToken;

    if(!paypalTokenData) {
      const auth = Buffer.from(
        configs.paypal.client_id + ":" + configs.paypal.client_secret,
      ).toString("base64");
      const response = await axios.post(`${configs.paypal.base}/v1/oauth2/token`, "grant_type=client_credentials", {
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
      });

      const data = response.data;
      await redis.set(configs.paypal.redis_token_key, JSON.stringify(data), "EX", (data.expires_in - 1));
      paypalToken = data;
    } else {
      paypalToken = JSON.parse(paypalTokenData);
    }

    return paypalToken.access_token;

  } catch (err) {
    logger.error(`PayPal utility error: ${err}`);
    return "Error fetching or setting token";
  }
};


export const fetchPaypal = async (endpoint: string, method: string, payload?: string): Promise<AxiosResponse<any>> => {
  try {
    const accessToken = await generateAccessToken();
    return await axios({
      url: `${configs.paypal.base}${endpoint}`,
      method: method,
      data: payload,
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": 'application/json',
        "Accept": 'application/json'
      }
    });

  } catch (err: any) {
    logger.error(`PayPal utility error: ${err.message || err}`);

    return {
      data: { err: "Error processing PayPal request" },
      status: 500,
      statusText: "Internal Server Error",
      headers: { "Content-Type": "application/json" },
      config: err.config || {},
    } as AxiosResponse<any>;
  }
};

export const validateWebhook = async (headers: any, rawEvent: string): Promise<boolean> => {
  logger.debug('Starting webhook validation...');
  logger.debug(`Webhook ID from config: ${configs.paypal.webhook_id}`);
  logger.debug(`Headers received: ${JSON.stringify({
    auth_algo: headers["paypal-auth-algo"],
    cert_url: headers["paypal-cert-url"] ? 'present' : 'missing',
    transmission_id: headers["paypal-transmission-id"],
    transmission_time: headers["paypal-transmission-time"],
    transmission_sig: headers["paypal-transmission-sig"] ? 'present' : 'missing'
  })}`);

  const payload = {
    auth_algo: headers["paypal-auth-algo"],
    cert_url: headers["paypal-cert-url"],
    transmission_id: headers["paypal-transmission-id"],
    transmission_time: headers["paypal-transmission-time"],
    transmission_sig: headers["paypal-transmission-sig"],
    webhook_id: configs.paypal.webhook_id,
    webhook_event: rawEvent
  }

  logger.debug(`Raw event type: ${typeof rawEvent}`);
  logger.debug(`Raw event (first 200 chars): ${typeof rawEvent === 'string' ? rawEvent.substring(0, 200) : JSON.stringify(rawEvent).substring(0, 200)}`);

  try {
    logger.debug('Calling PayPal verify-webhook-signature API...');
    const response = await fetchPaypal("/v1/notifications/verify-webhook-signature", "post", JSON.stringify(payload));
    const data = response.data;
    logger.debug(`PayPal response status: ${response.status}`);
    logger.debug(`PayPal response data: ${JSON.stringify(data)}`);
    const isValid = data.verification_status === 'SUCCESS' && response.status === 200;
    logger.debug(`Validation result: ${isValid}`);
    return isValid;

  } catch (err) {
    logger.error(`Error in validation: ${err}`);
    logger.debug(`Using webhook id: ${configs.paypal.webhook_id}`);
    return false;
  }
};