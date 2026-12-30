import configs from '../configs';
import { Logger } from '../base/logger';

const logger = Logger.get('TransactionTracker');

export type StepStatus = 'success' | 'fail' | 'skip' | 'in_progress';

interface StepRecord {
  name: string;
  status: StepStatus;
  startTime: number;
  endTime?: number;
  duration?: number;
  data?: Record<string, any>;
  error?: string;
}

interface TrackerContext {
  transactionId: string;
  provider: 'stripe' | 'paypal';
  itemId?: string;
  userId?: string;
  subId?: string;
  [key: string]: any;
}

const WEBHOOK_URL = configs.discord_alert_webhook;

const COLORS = {
  SUCCESS: 0x00FF00,
  FAILURE: 0xFF0000,
};

export class TransactionTracker {
  private steps: StepRecord[] = [];
  private currentStep: StepRecord | null = null;
  private context: TrackerContext;
  private startTime: number;
  private failed: boolean = false;
  private failedStepName: string | null = null;

  constructor(context: TrackerContext) {
    this.context = { ...context };
    this.startTime = Date.now();
  }

  updateContext(updates: Partial<TrackerContext>): void {
    try {
      Object.assign(this.context, updates);
    } catch {
      // Never break payment flow
    }
  }

  startStep(name: string, data?: Record<string, any>): void {
    try {
      // Auto-complete previous step if still in progress
      if (this.currentStep && this.currentStep.status === 'in_progress') {
        this.currentStep.status = 'success';
        this.currentStep.endTime = Date.now();
        this.currentStep.duration = this.currentStep.endTime - this.currentStep.startTime;
      }

      const step: StepRecord = {
        name,
        status: 'in_progress',
        startTime: Date.now(),
        data,
      };
      this.steps.push(step);
      this.currentStep = step;
    } catch {
      // Never break payment flow
    }
  }

  completeStep(data?: Record<string, any>): void {
    try {
      if (!this.currentStep) return;
      this.currentStep.status = 'success';
      this.currentStep.endTime = Date.now();
      this.currentStep.duration = this.currentStep.endTime - this.currentStep.startTime;
      if (data) {
        this.currentStep.data = { ...this.currentStep.data, ...data };
      }
    } catch {
      // Never break payment flow
    }
  }

  failStep(error: string, data?: Record<string, any>): void {
    try {
      if (!this.currentStep) return;
      this.currentStep.status = 'fail';
      this.currentStep.endTime = Date.now();
      this.currentStep.duration = this.currentStep.endTime - this.currentStep.startTime;
      this.currentStep.error = error;
      if (data) {
        this.currentStep.data = { ...this.currentStep.data, ...data };
      }
      this.failed = true;
      this.failedStepName = this.currentStep.name;
    } catch {
      // Never break payment flow
    }
  }

  skipStep(name: string, reason?: string): void {
    try {
      // If current step is still in progress, complete it first
      if (this.currentStep && this.currentStep.status === 'in_progress') {
        this.currentStep.status = 'success';
        this.currentStep.endTime = Date.now();
        this.currentStep.duration = this.currentStep.endTime - this.currentStep.startTime;
      }

      const step: StepRecord = {
        name,
        status: 'skip',
        startTime: Date.now(),
        endTime: Date.now(),
        duration: 0,
        data: reason ? { reason } : undefined,
      };
      this.steps.push(step);
      this.currentStep = null;
    } catch {
      // Never break payment flow
    }
  }

  setFailed(stepName: string, error: string): void {
    try {
      this.failed = true;
      this.failedStepName = stepName;
      // If current step is in progress, fail it
      if (this.currentStep && this.currentStep.status === 'in_progress') {
        this.currentStep.status = 'fail';
        this.currentStep.endTime = Date.now();
        this.currentStep.duration = this.currentStep.endTime - this.currentStep.startTime;
        this.currentStep.error = error;
      }
    } catch {
      // Never break payment flow
    }
  }

  async finalize(): Promise<void> {
    try {
      // Close any still-open step
      if (this.currentStep && this.currentStep.status === 'in_progress') {
        this.currentStep.status = 'success';
        this.currentStep.endTime = Date.now();
        this.currentStep.duration = this.currentStep.endTime - this.currentStep.startTime;
      }

      const totalDuration = Date.now() - this.startTime;

      const logPayload = {
        transactionId: this.context.transactionId,
        provider: this.context.provider,
        userId: this.context.userId,
        itemId: this.context.itemId,
        subId: this.context.subId,
        success: !this.failed,
        failedStep: this.failedStepName,
        totalDuration,
        steps: this.steps.map(s => ({
          name: s.name,
          status: s.status,
          duration: s.duration,
          data: s.data,
          error: s.error,
        })),
      };

      // Always log to logger for server-side tracing
      if (this.failed) {
        logger.error(`Lifecycle FAILED: ${JSON.stringify(logPayload)}`);
      } else {
        logger.info(`Lifecycle SUCCESS: ${JSON.stringify(logPayload)}`);
      }

      if (!WEBHOOK_URL) {
        return;
      }

      const embed = this.buildEmbed(totalDuration);
      await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [embed] }),
      });
    } catch (err) {
      // Log but never throw - tracker must never break payments
      logger.error(`Failed to send lifecycle webhook: ${err}`);
    }
  }

  private buildEmbed(totalDuration: number): Record<string, any> {
    const statusIcon = (status: StepStatus) => {
      switch (status) {
        case 'success': return '\u2705';
        case 'fail': return '\u274C';
        case 'skip': return '\u23ED\uFE0F';
        case 'in_progress': return '\u23F3';
      }
    };

    const title = this.failed
      ? `Purchase Lifecycle: FAILED at ${this.failedStepName}`
      : 'Purchase Lifecycle: SUCCESS';

    const description = [
      this.context.provider.charAt(0).toUpperCase() + this.context.provider.slice(1),
      this.context.itemId || 'unknown',
      `User: ${this.context.userId || 'unknown'}`,
      `Sub: ${this.context.subId || 'unknown'}`,
    ].join(' | ');

    const fields: Array<{ name: string; value: string; inline: boolean }> = [];

    for (const step of this.steps) {
      const icon = statusIcon(step.status);
      const durationStr = step.duration !== undefined ? `${step.duration}ms` : '-';

      let value = `Duration: ${durationStr}`;
      if (step.data) {
        const dataEntries = Object.entries(step.data)
          .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
          .join('\n');
        if (dataEntries) {
          value += `\n${dataEntries}`;
        }
      }
      if (step.error) {
        value += `\n**Error:** ${step.error}`;
      }

      // Truncate value to fit Discord's 1024 char limit
      if (value.length > 1024) {
        value = value.substring(0, 1021) + '...';
      }

      fields.push({
        name: `${icon} ${step.name}`,
        value,
        inline: false,
      });
    }

    // Add error context field if failed
    if (this.failed) {
      const failedStep = this.steps.find(s => s.status === 'fail');
      if (failedStep) {
        let errorContext = `Step: ${failedStep.name}\nError: ${failedStep.error || 'Unknown'}`;
        if (failedStep.data) {
          errorContext += `\nData: ${JSON.stringify(failedStep.data).substring(0, 800)}`;
        }
        fields.push({
          name: 'Error Context',
          value: errorContext.substring(0, 1024),
          inline: false,
        });
      }
    }

    return {
      title,
      description,
      color: this.failed ? COLORS.FAILURE : COLORS.SUCCESS,
      fields,
      footer: {
        text: `Transaction: ${this.context.transactionId} | Total: ${totalDuration}ms`,
      },
      timestamp: new Date().toISOString(),
    };
  }
}
