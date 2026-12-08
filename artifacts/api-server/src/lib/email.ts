/**
 * Email provider abstraction.
 *
 * The team invitation system sends invitation emails through a real email
 * provider. Configuration is environment driven:
 *
 *   SMTP_HOST      required, the SMTP server hostname
 *   SMTP_PORT      optional, defaults to 587
 *   SMTP_USER      optional, SMTP authentication username
 *   SMTP_PASS      optional, SMTP authentication password
 *   SMTP_SECURE    optional, "true" to use TLS on connection (port 465)
 *   EMAIL_FROM     required, the From address for outgoing mail
 *
 * The provider is intentionally optional: if it is not configured, the
 * system never pretends an email was sent. Instead, it returns an explicit
 * "not configured" status and the caller surfaces that to the user.
 */
import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailSendResult {
  sent: boolean;
  messageId?: string;
  missingConfig?: string[];
}

export class EmailProvider {
  readonly id = "smtp";
  private readonly transporter: Transporter | null;
  private readonly from: string | null;
  private readonly missing: string[];

  constructor(options: {
    host?: string;
    port?: number;
    secure?: boolean;
    user?: string;
    pass?: string;
    from?: string;
  }) {
    this.missing = [];
    if (!options.host) this.missing.push("SMTP_HOST");
    if (!options.from) this.missing.push("EMAIL_FROM");
    if (this.missing.length > 0) {
      this.transporter = null;
      this.from = null;
      return;
    }
    this.from = options.from!;
    this.transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port ?? 587,
      secure: options.secure ?? false,
      auth:
        options.user && options.pass
          ? { user: options.user, pass: options.pass }
          : undefined,
    });
  }

  get available(): boolean {
    return this.transporter !== null;
  }

  get missingConfig(): string[] {
    return this.missing;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.transporter || !this.from) {
      return { sent: false, missingConfig: this.missing };
    }
    const info = await this.transporter.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { sent: true, messageId: info.messageId };
  }

  async verify(): Promise<boolean> {
    if (!this.transporter) return false;
    try {
      await this.transporter.verify();
      return true;
    } catch {
      return false;
    }
  }
}

export function createEmailProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): EmailProvider {
  const secureRaw = env.SMTP_SECURE?.trim().toLowerCase();
  return new EmailProvider({
    host: env.SMTP_HOST?.trim() || undefined,
    port: env.SMTP_PORT ? Number(env.SMTP_PORT) : undefined,
    secure: secureRaw === "true",
    user: env.SMTP_USER?.trim() || undefined,
    pass: env.SMTP_PASS?.trim() || undefined,
    from: env.EMAIL_FROM?.trim() || undefined,
  });
}

export const EMAIL_PROVIDER_ENV_VARS = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_SECURE",
  "EMAIL_FROM",
] as const;

export function describeMissingEmailConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const missing: string[] = [];
  if (!env.SMTP_HOST?.trim()) missing.push("SMTP_HOST");
  if (!env.EMAIL_FROM?.trim()) missing.push("EMAIL_FROM");
  return missing;
}
