import * as nodemailer from "nodemailer";
import type { SentMessageInfo } from "nodemailer";

import { Injectable, Logger } from "@nestjs/common";

import { generateMatchNotificationTemplate } from "../dto/match-notification.template";
import { OAuthRefreshService } from "./oauth-refresh.service";

function firstNonEmpty(...values: (string | undefined)[]): string | undefined {
  return values.find((value) => value !== undefined && value !== "");
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(private readonly oauthRefreshService: OAuthRefreshService) {
    void this.initializeTransporter();
  }

  private async initializeTransporter(): Promise<void> {
    try {
      let emailConfig: Record<string, unknown>;

      if (
        process.env.EMAIL_OAUTH_CLIENT_ID !== undefined &&
        process.env.EMAIL_OAUTH_CLIENT_ID !== "" &&
        process.env.EMAIL_OAUTH_CLIENT_SECRET !== undefined &&
        process.env.EMAIL_OAUTH_CLIENT_SECRET !== "" &&
        process.env.EMAIL_OAUTH_REFRESH_TOKEN !== undefined &&
        process.env.EMAIL_OAUTH_REFRESH_TOKEN !== "" &&
        process.env.EMAIL_OAUTH_USER !== undefined &&
        process.env.EMAIL_OAUTH_USER !== ""
      ) {
        const accessToken = await this.oauthRefreshService.getAccessToken();

        emailConfig = {
          service: "gmail",
          auth: {
            type: "OAuth2",
            user: process.env.EMAIL_OAUTH_USER,
            clientId: process.env.EMAIL_OAUTH_CLIENT_ID,
            clientSecret: process.env.EMAIL_OAUTH_CLIENT_SECRET,
            refreshToken: process.env.EMAIL_OAUTH_REFRESH_TOKEN,
            accessToken: accessToken ?? process.env.EMAIL_OAUTH_ACCESS_TOKEN,
          },
        };
        this.logger.log(
          `Using Gmail OAuth2 authentication for ${process.env.EMAIL_OAUTH_USER}`,
        );

        if (accessToken === null) {
          this.logger.warn(
            "Failed to get fresh OAuth access token, using stored token (may be expired)",
          );
        }
      } else if (
        process.env.OUTLOOK_CLIENT_ID !== undefined &&
        process.env.OUTLOOK_CLIENT_ID !== "" &&
        process.env.OUTLOOK_CLIENT_SECRET !== undefined &&
        process.env.OUTLOOK_CLIENT_SECRET !== "" &&
        process.env.OUTLOOK_REFRESH_TOKEN !== undefined &&
        process.env.OUTLOOK_REFRESH_TOKEN !== "" &&
        process.env.OUTLOOK_USER !== undefined &&
        process.env.OUTLOOK_USER !== ""
      ) {
        const outlookHost =
          process.env.OUTLOOK_USER.includes("@outlook.com") ||
          process.env.OUTLOOK_USER.includes("@hotmail.com")
            ? "smtp-mail.outlook.com"
            : "smtp.office365.com";

        emailConfig = {
          host: outlookHost,
          port: 587,
          secure: false,
          auth: {
            type: "OAuth2",
            user: process.env.OUTLOOK_USER,
            clientId: process.env.OUTLOOK_CLIENT_ID,
            clientSecret: process.env.OUTLOOK_CLIENT_SECRET,
            refreshToken: process.env.OUTLOOK_REFRESH_TOKEN,
            accessToken: process.env.OUTLOOK_ACCESS_TOKEN,
          },
        };
        this.logger.log(
          `Using Outlook OAuth2 authentication for ${process.env.OUTLOOK_USER}`,
        );
      } else if (
        (process.env.EMAIL_HOST !== undefined &&
          process.env.EMAIL_HOST !== "") ||
        (process.env.SMTP_HOST !== undefined && process.env.SMTP_HOST !== "")
      ) {
        const host = firstNonEmpty(
          process.env.EMAIL_HOST,
          process.env.SMTP_HOST,
        );
        const port = Number.parseInt(
          firstNonEmpty(process.env.EMAIL_PORT, process.env.SMTP_PORT, "587") ??
            "587",
          10,
        );
        const user = firstNonEmpty(
          process.env.EMAIL_USER,
          process.env.SMTP_USER,
        );
        const pass = firstNonEmpty(
          process.env.EMAIL_PASS,
          process.env.SMTP_PASS,
        );

        const auth =
          user !== undefined && user !== "" ? { user, pass } : undefined;

        emailConfig = {
          host,
          port,
          secure:
            port === 465 ||
            process.env.EMAIL_SECURE === "true" ||
            process.env.SMTP_SECURE === "true",
          ...(auth === undefined ? {} : { auth }),
        };
        this.logger.log(
          `Using SMTP ${auth === undefined ? "(no auth)" : "authentication"} with ${host ?? "unknown"}:${String(port)}`,
        );
      } else {
        this.logger.warn("Using Ethereal Email for development");
        const testAccount = await nodemailer.createTestAccount();
        emailConfig = {
          host: "smtp.ethereal.email",
          port: 587,
          secure: false,
          auth: {
            user: testAccount.user,
            pass: testAccount.pass,
          },
        };
      }

      this.transporter = nodemailer.createTransport(emailConfig);

      await this.transporter.verify();
      this.logger.log(
        "Email transporter initialized and verified successfully",
      );
    } catch (error) {
      this.logger.error("Failed to initialize email transporter:", error);

      if (
        process.env.EMAIL_OAUTH_CLIENT_ID !== undefined &&
        process.env.EMAIL_OAUTH_CLIENT_ID !== ""
      ) {
        this.logger.error("OAuth2 Configuration Debug:", {
          hasClientId: Boolean(process.env.EMAIL_OAUTH_CLIENT_ID),
          hasClientSecret: Boolean(process.env.EMAIL_OAUTH_CLIENT_SECRET),
          hasRefreshToken: Boolean(process.env.EMAIL_OAUTH_REFRESH_TOKEN),
          hasUser: Boolean(process.env.EMAIL_OAUTH_USER),
          user: process.env.EMAIL_OAUTH_USER ?? "NOT_SET",
          clientIdLength: process.env.EMAIL_OAUTH_CLIENT_ID.length,
          refreshTokenLength:
            process.env.EMAIL_OAUTH_REFRESH_TOKEN?.length ?? 0,
        });
      }

      this.logger.warn(
        "Email service failed to initialize. Application will continue without email functionality.",
      );
      this.transporter = null;
    }
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    retries = 3,
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        if (this.transporter === null) {
          this.logger.error("Email transporter not initialized.");
          return false;
        }

        const from =
          process.env.EMAIL_FROM ??
          process.env.SMTP_FROM ??
          process.env.EMAIL_OAUTH_USER ??
          process.env.OUTLOOK_USER ??
          '"Mieszkaniownik Property Alerts" <noreply@mieszkaniownik.pl>';

        const mailOptions = {
          from,
          to,
          subject,
          html,
          headers: {
            "X-Mailer": "Mieszkaniownik Property Alert System",
            "X-Priority": "3",
          },
        };

        this.logger.debug(
          `Attempting to send email to ${to} (attempt ${String(attempt)}/${String(retries)})`,
        );

        const info: SentMessageInfo =
          await this.transporter.sendMail(mailOptions);

        if (process.env.NODE_ENV === "development") {
          const previewUrl = nodemailer.getTestMessageUrl(info);
          if (previewUrl !== false) {
            this.logger.log(`Preview URL: ${previewUrl}`);
          }
        }

        this.logger.log(`Email sent successfully to ${to}: ${info.messageId}`);
        return true;
      } catch (error) {
        const isLastAttempt = attempt === retries;
        this.logger.error(
          `Failed to send email to ${to} (attempt ${String(attempt)}/${String(retries)}):`,
          error,
        );

        if (isLastAttempt) {
          this.logger.error("Email sending failed after all retries", {
            to,
            subject,
            attempt,
            error: error instanceof Error ? error.message : String(error),
          });
          return false;
        }

        const delay = 2 ** (attempt - 1) * 1000;
        this.logger.warn(`Retrying email send in ${String(delay)}ms...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }

    return false;
  }

  async isTransporterReady(): Promise<boolean> {
    try {
      if (this.transporter === null) {
        return false;
      }
      await this.transporter.verify();
      return true;
    } catch (error) {
      this.logger.error("Transporter verification failed:", error);
      return false;
    }
  }

  private generateOpenStreetMapUrl(
    latitude?: number | null,
    longitude?: number | null,
    address?: string,
  ): string {
    if (
      latitude !== undefined &&
      latitude !== null &&
      latitude !== 0 &&
      longitude !== undefined &&
      longitude !== null &&
      longitude !== 0
    ) {
      return `https://www.openstreetmap.org/?mlat=${String(latitude)}&mlon=${String(longitude)}#map=14/${String(latitude)}/${String(longitude)}`;
    } else if (address !== undefined && address !== "") {
      return `https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`;
    }
    return "";
  }

  private generateOpenStreetMapStaticUrl(
    latitude?: number | null,
    longitude?: number | null,
  ): string {
    if (
      latitude === undefined ||
      latitude === null ||
      latitude === 0 ||
      longitude === undefined ||
      longitude === null ||
      longitude === 0
    ) {
      return "";
    }

    const size = "600x400";
    const zoom = "14";
    const marker = `${String(latitude)},${String(longitude)},red-pushpin`;
    return `https://staticmap.openstreetmap.de/staticmap.php?center=${String(latitude)},${String(longitude)}&zoom=${zoom}&size=${size}&maptype=mapnik&markers=${marker}`;
  }

  generateMatchNotificationEmail(
    userName: string,
    alertName: string,
    offer: {
      link: string;
      title: string;
      price: number;
      city: string;
      district: string | null;
      footage: number | null;
      street: string | null;
      streetNumber: string | null;
      ownerType: string | null;
      buildingType: string | null;
      parkingType: string | null;
      rooms: number | null;
      floor: number | null;
      elevator: boolean | null;
      furniture: boolean | null;
      pets: boolean | null;
      rentAdditional: number | null;
      negotiable: boolean | null;
      contact: string | null;
      views: number;
      createdAt: Date;
      images: string[];
      source: string;
      isNew: boolean;
      summary: string | null;
      latitude?: number | null;
      longitude?: number | null;
      media?: string | null;
      furnishing?: string | null;
      infoAdditional?: string | null;
    },
  ): { subject: string; html: string } {
    const streetPart =
      offer.street !== null && offer.street !== "" ? offer.street : "";
    const streetNumberPart =
      offer.streetNumber !== null && offer.streetNumber !== ""
        ? ` ${offer.streetNumber}`
        : "";
    const cityPart = offer.city === "" ? "" : `, ${offer.city}`;
    const addressText = `${streetPart}${streetNumberPart}${cityPart}`;
    const mapsUrl = this.generateOpenStreetMapUrl(
      offer.latitude,
      offer.longitude,
      addressText,
    );
    const staticMapUrl = this.generateOpenStreetMapStaticUrl(
      offer.latitude,
      offer.longitude,
    );

    return generateMatchNotificationTemplate({
      userName,
      alertName,
      offer,
      mapsUrl,
      staticMapUrl,
    });
  }
}
