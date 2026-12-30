import { Request } from 'express';
import Logger, { LogLevel } from '@ayanaware/logger';
import configs from '../configs';
import { redactBody, redactHeaders } from './logRedaction';

// Configure @ayanaware/logger
const defaultLevel = (configs.logLevel?.toUpperCase() as LogLevel) || LogLevel.INFO;
Logger.getDefaultTransport().setLevel(defaultLevel);

const logger = Logger.get('Badbot');

export { Logger, LogLevel };
export default logger;

export function request_logger(error_type: string = "info", req: Request, request_type: string, data: any = {}) {
  const safeHeaders = redactHeaders(req.headers);

  // Get client IP safely (trust proxy is set in index.ts)
  const clientIP = req.ip || req.connection?.remoteAddress || "unknown";

  // Using debug level for request logging as per requirement
  logger.debug(`Request ${request_type}: ${JSON.stringify({
    data,
    http: {
      method: req.method,
      url_details: {
        path: req.path,
        host: req.hostname
      }
    },
    body: redactBody(req.body),
    params: req.params,
    query: req.query,
    headers: safeHeaders,
    network: {
      client: {
        ip: clientIP
      }
    }
  })}`);
}
