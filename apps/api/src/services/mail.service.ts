import nodemailer from "nodemailer";
import { env } from "../config/env.js";

const smtpConfigured = Boolean(env.smtpHost && env.smtpUser && env.smtpPass && env.smtpFromEmail);

const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: env.smtpHost!,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser!,
        pass: env.smtpPass!
      }
    })
  : null;

interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export const sendMail = async (input: SendMailInput): Promise<boolean> => {
  if (!transporter) {
    console.warn(`[mail] SMTP not configured. Mail skipped for ${input.to}.`);
    return false;
  }

  await transporter.sendMail({
    from: `"${env.smtpFromName}" <${env.smtpFromEmail!}>`,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html
  });

  return true;
};

export const sendEmailVerificationMail = async ({
  email,
  name,
  verifyUrl
}: {
  email: string;
  name: string;
  verifyUrl: string;
}): Promise<boolean> => {
  const safeName = escapeHtml(name);
  const safeVerifyUrl = escapeHtml(verifyUrl);
  return sendMail({
    to: email,
    subject: "Confirme ton compte FlowBoard",
    text: `Bonjour ${name},\n\nConfirme ton compte FlowBoard: ${verifyUrl}\n\nCe lien expire dans ${env.emailVerificationTokenTtlHours}h.`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height:1.5; color:#0f172a;">
        <h2 style="margin:0 0 12px;">Bienvenue sur FlowBoard</h2>
        <p>Bonjour ${safeName},</p>
        <p>Confirme ton compte pour activer la connexion.</p>
        <p>
          <a href="${safeVerifyUrl}" style="display:inline-block; padding:10px 14px; background:#123a86; color:#fff; text-decoration:none; border-radius:8px;">
            Confirmer mon email
          </a>
        </p>
        <p style="font-size:12px; color:#475569;">Lien valide ${env.emailVerificationTokenTtlHours}h.</p>
      </div>
    `
  });
};

export const sendBoardInviteMail = async ({
  email,
  invitedName,
  boardTitle,
  inviterName,
  role,
  boardUrl
}: {
  email: string;
  invitedName: string;
  boardTitle: string;
  inviterName: string;
  role: string;
  boardUrl: string;
}): Promise<boolean> => {
  const safeInvitedName = escapeHtml(invitedName);
  const safeBoardTitle = escapeHtml(boardTitle);
  const safeInviterName = escapeHtml(inviterName);
  const safeRole = escapeHtml(role);
  const safeBoardUrl = escapeHtml(boardUrl);

  return sendMail({
    to: email,
    subject: `Invitation FlowBoard: ${boardTitle}`,
    text: `Bonjour ${invitedName},\n\n${inviterName} t'a ajoute au board "${boardTitle}" avec le role ${role}.\nAcceder au board: ${boardUrl}`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height:1.5; color:#0f172a;">
        <h2 style="margin:0 0 12px;">Invitation FlowBoard</h2>
        <p>Bonjour ${safeInvitedName},</p>
        <p><strong>${safeInviterName}</strong> t'a ajoute au board <strong>${safeBoardTitle}</strong>.</p>
        <p>Role attribue: <strong>${safeRole}</strong></p>
        <p>
          <a href="${safeBoardUrl}" style="display:inline-block; padding:10px 14px; background:#123a86; color:#fff; text-decoration:none; border-radius:8px;">
            Ouvrir le board
          </a>
        </p>
      </div>
    `
  });
};

