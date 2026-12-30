import sgmail, { MailDataRequired } from '@sendgrid/mail';
import configs from '../configs';
import { Logger } from '../base/logger';

const logger = Logger.get('Emails');

sgmail.setApiKey(configs.sendgrid.token);

export interface EmailOptions {
  subject?: string;
  text?: string;
  html?: string;
  templateId?: string;
}

export async function sendEmail(email: string | null, options: EmailOptions) {
  if (!email) {
    throw new Error('Email is required');
  }

  const content = options.html ?? options.text ?? 'Hello from Badbot!';

  let payload: MailDataRequired;

  if (options.templateId) {
    // If using a SendGrid dynamic template
    payload = {
      from: { name: 'BadBot', email: configs.sendgrid.email },
      to: email,
      subject: options.subject ?? '',
      templateId: options.templateId,
    };
  } else {
    // If sending a manual HTML/text email
    payload = {
      from: { name: 'BadBot', email: configs.sendgrid.email },
      to: email,
      subject: options.subject ?? '',
      text: options.text ?? content.replace(/<[^>]+>/g, ''), // plain text fallback
      html: content,
    };
  }

  try {
    logger.info(`Sending email to: ${payload.to} subject: ${payload.subject} template: ${'templateId' in payload ? payload.templateId : 'N/A'}`);

    const [response] = await sgmail.send(payload);
    logger.info(`Email sent successfully. Status: ${response.statusCode}`);

    return true;
  } catch (error: any) {
    logger.error(`Email send error: ${error?.response?.body ?? error.message ?? error}`);
    throw error;
  }
}
