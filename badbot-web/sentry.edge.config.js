import * as Sentry from '@sentry/nextjs';

Sentry.init({
    dsn: 'https://3f557df52c9388497faafd93e137314b@o4511045764841472.ingest.us.sentry.io/4511045769691136',
    // Adds request headers and IP for users
    sendDefaultPii: false,
    // Capture 100% in dev, 10% in production
    // Adjust based on your traffic volume
    tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,
    // Enable logs to be sent to Sentry
    enableLogs: true,
});
