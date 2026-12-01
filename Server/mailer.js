const nodemailer = require("nodemailer");

const DEFAULT_CONNECTION_TIMEOUT = 10000; // 10 seconds
const DEFAULT_GREETING_TIMEOUT = 10000;   // 10 seconds
const DEFAULT_SOCKET_TIMEOUT = 15000;     // 15 seconds
const HTTP_TIMEOUT_MS = 15000;

/* ============================================================
   SMTP TRANSPORT HELPERS (IPv4 + Timeouts + 465 -> 587 fallback)
   ============================================================ */

function buildTransport({ host, port, secure, user, pass }) {
    return nodemailer.createTransport({
        host,
        port,
        secure,
        family: 4, // Force IPv4 to avoid IPv6 hangs on cloud hosts like Render
        connectionTimeout: DEFAULT_CONNECTION_TIMEOUT,
        greetingTimeout: DEFAULT_GREETING_TIMEOUT,
        socketTimeout: DEFAULT_SOCKET_TIMEOUT,
        auth: {
            user,
            pass
        },
        tls: {
            rejectUnauthorized: true
        }
    });
}

function getPrimaryMailConfig() {
    const user = (process.env.EMAIL_USER || process.env.GMAIL_USER || process.env.SMTP_USER || "").trim();
    const pass = (process.env.EMAIL_PASS || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || "")
        .trim()
        .replace(/\s+/g, "");

    if (!user || !pass) return null;

    const host = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
    const port = parseInt(process.env.SMTP_PORT || "465", 10);
    const secure = process.env.SMTP_SECURE === "true" || port === 465;

    return { user, pass, host, port, secure, senderMode: "primary" };
}

function createTransporter() {
    const cfg = getPrimaryMailConfig();
    return cfg ? buildTransport(cfg) : null;
}

function getResetMailConfig() {
    const dedicatedUser = (
        process.env.RESET_EMAIL_USER ||
        process.env.RESET_GMAIL_USER ||
        process.env.RESET_SMTP_USER ||
        ""
    ).trim();
    const dedicatedPass = (
        process.env.RESET_EMAIL_PASS ||
        process.env.RESET_GMAIL_APP_PASSWORD ||
        process.env.RESET_SMTP_PASS ||
        ""
    )
        .trim()
        .replace(/\s+/g, "");

    if (dedicatedUser && dedicatedPass) {
        const host = (process.env.RESET_SMTP_HOST || process.env.SMTP_HOST || "smtp.gmail.com").trim();
        const port = parseInt(process.env.RESET_SMTP_PORT || process.env.SMTP_PORT || "465", 10);
        const secure =
            (process.env.RESET_SMTP_SECURE || process.env.SMTP_SECURE) === "true" || port === 465;
        return { user: dedicatedUser, pass: dedicatedPass, host, port, secure, senderMode: "dedicated" };
    }

    const fallbackCfg = getPrimaryMailConfig();
    if (fallbackCfg) {
        if (dedicatedUser && !dedicatedPass) {
            console.warn(
                "⚠️  [Reset SMTP] RESET_EMAIL_USER is set without RESET_EMAIL_PASS — falling back to primary EMAIL_USER."
            );
        }
        return { ...fallbackCfg, senderMode: "fallback" };
    }

    return null;
}

function createResetTransporter() {
    const cfg = getResetMailConfig();
    if (!cfg) return null;

    return {
        transporter: buildTransport(cfg),
        user: cfg.user,
        senderMode: cfg.senderMode,
        config: cfg
    };
}

async function sendMailWithPortFallback(config, mailOptions, label = "Google SMTP") {
    const primaryTransporter = buildTransport(config);

    try {
        return await primaryTransporter.sendMail(mailOptions);
    } catch (primaryErr) {
        if (config.port !== 465) {
            throw primaryErr;
        }

        console.warn(
            `⚠️  [${label}] Port 465 failed (${primaryErr.message}). Retrying via port 587 (STARTTLS)...`
        );

        const fallbackTransporter = buildTransport({
            ...config,
            port: 587,
            secure: false
        });

        try {
            const info = await fallbackTransporter.sendMail(mailOptions);
            console.log(`✅ [${label}] Fallback on port 587 succeeded.`);
            return info;
        } catch (fallbackErr) {
            throw new Error(
                `Port 465 failed (${primaryErr.message}); Port 587 fallback also failed (${fallbackErr.message})`
            );
        }
    }
}

/* ============================================================
   HTTPS EMAIL PROVIDERS (Port 443 — Works on Render Free Tier)
   ============================================================ */

function getHttpMailConfig(isReset = false) {
    const webhookUrl = (
        (isReset ? process.env.RESET_EMAIL_WEBHOOK_URL : "") ||
        process.env.EMAIL_WEBHOOK_URL ||
        ""
    ).trim();

    const brevoKey = (
        (isReset ? process.env.RESET_BREVO_API_KEY : "") ||
        process.env.BREVO_API_KEY ||
        ""
    ).trim();

    const resendKey = (
        (isReset ? process.env.RESET_RESEND_API_KEY : "") ||
        process.env.RESEND_API_KEY ||
        ""
    ).trim();

    const senderEmail = (
        (isReset ? process.env.RESET_BREVO_SENDER_EMAIL || process.env.RESET_EMAIL_USER : "") ||
        process.env.BREVO_SENDER_EMAIL ||
        process.env.EMAIL_FROM ||
        process.env.EMAIL_USER ||
        process.env.GMAIL_USER ||
        process.env.SMTP_USER ||
        ""
    ).trim();

    const resendFrom = (
        (isReset ? process.env.RESET_RESEND_FROM : "") ||
        process.env.RESEND_FROM ||
        (senderEmail ? `Sohify <${senderEmail}>` : "")
    ).trim();

    return {
        webhookUrl,
        webhookSecret: (
            (isReset ? process.env.RESET_EMAIL_WEBHOOK_SECRET : "") ||
            process.env.EMAIL_WEBHOOK_SECRET ||
            ""
        ).trim(),
        brevoKey,
        brevoSender: senderEmail,
        resendKey,
        resendFrom
    };
}

async function sendViaWebhook({ webhookUrl, webhookSecret, to, recipientName, senderName, subject, text, html }) {
    const res = await fetch(webhookUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        body: JSON.stringify({
            to,
            recipientName,
            senderName,
            subject,
            text,
            html,
            ...(webhookSecret ? { secret: webhookSecret } : {})
        })
    });

    const raw = await res.text();
    let data = null;
    try {
        data = JSON.parse(raw);
    } catch { }

    if (!res.ok) {
        throw new Error(`Webhook HTTP ${res.status}: ${(data && data.message) || raw.slice(0, 180)}`);
    }
    if (data && data.ok === false) {
        throw new Error(data.error || data.message || "Email webhook returned an error.");
    }
    if (!data && /accounts\.google\.com|ServiceLogin/i.test(raw)) {
        throw new Error("Google Apps Script webhook requires 'Who has access: Anyone' in Web App deployment.");
    }

    return { messageId: (data && data.messageId) || `webhook_${Date.now()}` };
}

async function sendViaBrevo({ brevoKey, brevoSender, senderName, to, recipientName, subject, text, html }) {
    if (!brevoSender) {
        throw new Error("Set BREVO_SENDER_EMAIL (or EMAIL_USER) to a verified Brevo sender email address.");
    }

    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
            "accept": "application/json",
            "content-type": "application/json",
            "api-key": brevoKey
        },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        body: JSON.stringify({
            sender: { name: senderName, email: brevoSender },
            to: [{ email: to, name: recipientName || to }],
            subject,
            htmlContent: html,
            textContent: text
        })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(`Brevo API error (${res.status}): ${data.message || JSON.stringify(data)}`);
    }

    return { messageId: data.messageId || `brevo_${Date.now()}` };
}

async function sendViaResend({ resendKey, resendFrom, to, subject, text, html }) {
    if (!resendFrom) {
        throw new Error("Set RESEND_FROM (e.g. Sohify <no-reply@yourdomain.com>) when using RESEND_API_KEY.");
    }

    const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${resendKey}`,
            "Content-Type": "application/json"
        },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        body: JSON.stringify({
            from: resendFrom,
            to: [to],
            subject,
            html,
            text
        })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(`Resend API error (${res.status}): ${data.message || JSON.stringify(data)}`);
    }

    return { messageId: data.id || `resend_${Date.now()}` };
}

async function dispatchEmail({ isReset, to, recipientName, senderName, subject, text, html, code, label }) {
    const httpCfg = getHttpMailConfig(isReset);
    const smtpCfg = isReset ? getResetMailConfig() : getPrimaryMailConfig();
    const senderMode = isReset ? smtpCfg?.senderMode || "https" : "primary";

    // 1. Google Apps Script / HTTPS Webhook (Port 443)
    if (httpCfg.webhookUrl) {
        try {
            const info = await sendViaWebhook({
                webhookUrl: httpCfg.webhookUrl,
                webhookSecret: httpCfg.webhookSecret,
                to,
                recipientName,
                senderName,
                subject,
                text,
                html
            });
            console.log(`✅ [${label} Webhook] Sent to ${to} (ID: ${info.messageId})`);
            return { delivered: true, senderMode: "webhook", messageId: info.messageId };
        } catch (err) {
            console.error(`❌ [${label} Webhook Error] ${err.message}`);
            console.warn(`➡️  [FALLBACK DEV CODE] Code for ${to}: >> ${code} <<\n`);
            throw err;
        }
    }

    // 2. Brevo HTTP API (Port 443)
    if (httpCfg.brevoKey) {
        try {
            const info = await sendViaBrevo({
                brevoKey: httpCfg.brevoKey,
                brevoSender: httpCfg.brevoSender,
                senderName,
                to,
                recipientName,
                subject,
                text,
                html
            });
            console.log(`✅ [${label} Brevo API] Sent to ${to} (ID: ${info.messageId})`);
            return { delivered: true, senderMode: "brevo", messageId: info.messageId };
        } catch (err) {
            console.error(`❌ [${label} Brevo Error] ${err.message}`);
            console.warn(`➡️  [FALLBACK DEV CODE] Code for ${to}: >> ${code} <<\n`);
            throw err;
        }
    }

    // 3. Resend HTTP API (Port 443)
    if (httpCfg.resendKey) {
        try {
            const info = await sendViaResend({
                resendKey: httpCfg.resendKey,
                resendFrom: httpCfg.resendFrom,
                to,
                subject,
                text,
                html
            });
            console.log(`✅ [${label} Resend API] Sent to ${to} (ID: ${info.messageId})`);
            return { delivered: true, senderMode: "resend", messageId: info.messageId };
        } catch (err) {
            console.error(`❌ [${label} Resend Error] ${err.message}`);
            console.warn(`➡️  [FALLBACK DEV CODE] Code for ${to}: >> ${code} <<\n`);
            throw err;
        }
    }

    // 4. Google SMTP (IPv4 + timeouts + 465 -> 587 fallback)
    if (smtpCfg) {
        const mailOptions = {
            from: `"${senderName}" <${smtpCfg.user}>`,
            to,
            subject,
            text,
            html
        };
        try {
            const info = await sendMailWithPortFallback(smtpCfg, mailOptions, label);
            console.log(`✅ [${label}:${senderMode}] Sent to ${to} from ${smtpCfg.user} (Message ID: ${info.messageId})`);
            return { delivered: true, senderMode, messageId: info.messageId };
        } catch (err) {
            console.error(`❌ [${label}:${senderMode} Error] Failed sending to ${to}:`, err.message);
            console.warn(`➡️  [FALLBACK DEV CODE] Code for ${to}: >> ${code} <<\n`);
            throw new Error(
                `SMTP delivery failed (${err.message}). If hosted on Render Free tier, outbound SMTP ports (465/587) are blocked — set EMAIL_WEBHOOK_URL or BREVO_API_KEY to send over HTTPS.`
            );
        }
    }

    // 5. Dev Console Simulation
    console.log("\n=======================================================");
    console.log(`⚠️  [${label} NOTICE] No email provider configured in environment`);
    console.log(`➡️  [DEV OTP CODE] Code for ${to} (${recipientName || "Listener"}): >> ${code} <<`);
    console.log("💡 Configure EMAIL_WEBHOOK_URL / BREVO_API_KEY (recommended on Render)");
    console.log("   or EMAIL_USER + EMAIL_PASS for Gmail SMTP.");
    console.log("=======================================================\n");

    return {
        delivered: false,
        simulated: true,
        senderMode: "simulated",
        message: "Email credentials not configured. Code logged to server console."
    };
}

/* ============================================================
   EMAIL TEMPLATES
   ============================================================ */

function generateEmailHtml(fullName, code) {
    const safeName = String(fullName || "Listener").replace(/[<>&"]/g, "");
    const safeCode = String(code || "").replace(/[<>&"]/g, "");
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Confirm Your Email - Sohify</title>
  <style>
    body { margin: 0; padding: 0; background-color: #0b0a12; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f4f3f8; }
    .wrapper { width: 100%; background-color: #0b0a12; padding: 40px 16px; }
    .card { max-width: 540px; margin: 0 auto; background: #17151f; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 16px; overflow: hidden; }
    .header { background: linear-gradient(135deg, #9333ea 0%, #7c3aed 100%); padding: 28px 24px; text-align: center; }
    .header h1 { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.4px; color: #ffffff; }
    .header p { margin: 6px 0 0; font-size: 12px; font-weight: 600; letter-spacing: 1.4px; text-transform: uppercase; color: rgba(255, 255, 255, 0.88); }
    .body { padding: 32px 28px; background: #17151f; }
    .greeting { font-size: 20px; font-weight: 700; color: #ffffff; margin: 0 0 12px; }
    .text { font-size: 15px; line-height: 1.6; color: #a9a6b8; margin: 0 0 22px; }
    .code-box { background: #121019; border: 1.5px dashed #8b5cf6; border-radius: 12px; padding: 22px 16px; text-align: center; margin: 24px 0; }
    .code-label { font-size: 11px; font-weight: 700; letter-spacing: 1.8px; text-transform: uppercase; color: #c4b5fd; margin-bottom: 10px; }
    .code-digits { font-family: 'Courier New', Courier, monospace; font-size: 38px; font-weight: 800; letter-spacing: 10px; color: #ffffff; display: inline-block; text-indent: 10px; }
    .code-expiry { font-size: 12px; color: #74718a; margin-top: 10px; }
    .callout { background: rgba(139, 92, 246, 0.1); border-left: 3px solid #8b5cf6; border-radius: 6px; padding: 12px 16px; margin-bottom: 20px; font-size: 13px; line-height: 1.5; color: #ddd6fe; }
    .footer { background: #121019; padding: 20px 28px; text-align: center; border-top: 1px solid rgba(255, 255, 255, 0.07); }
    .footer p { font-size: 12px; color: #74718a; margin: 0 0 4px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="card">
      <div class="header">
        <h1>Sohify</h1>
        <p>Email Verification</p>
      </div>
      <div class="body">
        <h2 class="greeting">Hey ${safeName},</h2>
        <p class="text">
          Welcome to Sohify! Enter the 6-digit confirmation code below on the sign-up page to confirm your email address and activate your account.
        </p>
        <div class="code-box">
          <div class="code-label">Your Confirmation Code</div>
          <div class="code-digits">${safeCode}</div>
          <div class="code-expiry">Valid for 15 minutes</div>
        </div>
        <div class="callout">
          <strong>Security note:</strong> Never share this code with anyone.
        </div>
        <p class="text" style="margin-bottom: 0;">
          If you did not create a Sohify account, you can safely ignore this email.
        </p>
      </div>
      <div class="footer">
        <p>&copy; ${new Date().getFullYear()} Sohify. All rights reserved.</p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();
}

function generateResetEmailHtml(fullName, code) {
    const safeName = String(fullName || "Listener").replace(/[<>&"]/g, "");
    const safeCode = String(code || "").replace(/[<>&"]/g, "");
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Password Reset Code - Sohify</title>
  <style>
    body { margin: 0; padding: 0; background-color: #0b0a12; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f4f3f8; }
    .wrapper { width: 100%; background-color: #0b0a12; padding: 40px 16px; }
    .card { max-width: 540px; margin: 0 auto; background: #17151f; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 16px; overflow: hidden; }
    .header { background: linear-gradient(135deg, #9333ea 0%, #6d28d9 100%); padding: 28px 24px; text-align: center; }
    .header h1 { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.4px; color: #ffffff; }
    .header p { margin: 6px 0 0; font-size: 12px; font-weight: 600; letter-spacing: 1.4px; text-transform: uppercase; color: rgba(255, 255, 255, 0.88); }
    .body { padding: 32px 28px; background: #17151f; }
    .greeting { font-size: 20px; font-weight: 700; color: #ffffff; margin: 0 0 12px; }
    .text { font-size: 15px; line-height: 1.6; color: #a9a6b8; margin: 0 0 22px; }
    .code-box { background: #121019; border: 1.5px dashed #8b5cf6; border-radius: 12px; padding: 22px 16px; text-align: center; margin: 24px 0; }
    .code-label { font-size: 11px; font-weight: 700; letter-spacing: 1.8px; text-transform: uppercase; color: #c4b5fd; margin-bottom: 10px; }
    .code-digits { font-family: 'Courier New', Courier, monospace; font-size: 38px; font-weight: 800; letter-spacing: 10px; color: #ffffff; display: inline-block; text-indent: 10px; }
    .code-expiry { font-size: 12px; color: #74718a; margin-top: 10px; }
    .callout { background: rgba(244, 63, 94, 0.09); border-left: 3px solid #f43f5e; border-radius: 6px; padding: 12px 16px; margin-bottom: 20px; font-size: 13px; line-height: 1.5; color: #fecdd3; }
    .footer { background: #121019; padding: 20px 28px; text-align: center; border-top: 1px solid rgba(255, 255, 255, 0.07); }
    .footer p { font-size: 12px; color: #74718a; margin: 0 0 4px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="card">
      <div class="header">
        <h1>Sohify</h1>
        <p>Account Security · Password Reset</p>
      </div>
      <div class="body">
        <h2 class="greeting">Hello ${safeName},</h2>
        <p class="text">
          We received a request to reset the password for your Sohify account.
          Enter the 6-digit verification code below to confirm your identity and choose a new password.
        </p>
        <div class="code-box">
          <div class="code-label">Password Reset Code</div>
          <div class="code-digits">${safeCode}</div>
          <div class="code-expiry">Valid for 15 minutes · Single use</div>
        </div>
        <div class="callout">
          <strong>Didn't request this?</strong> Your password has not been changed — you can safely ignore this email.
        </div>
        <p class="text" style="margin-bottom: 0;">Never share this reset code with anyone.</p>
      </div>
      <div class="footer">
        <p>&copy; ${new Date().getFullYear()} Sohify. All rights reserved.</p>
      </div>
    </div>
  </div>
</body>
</html>
    `.trim();
}

async function sendVerificationEmail(email, fullName, code) {
    return dispatchEmail({
        isReset: false,
        to: email,
        recipientName: fullName,
        senderName: "Sohify",
        subject: `${code} is your Sohify confirmation code`,
        text: `Hey ${fullName || "Listener"},\n\nYour Sohify confirmation code is: ${code}\n\nThis code is valid for 15 minutes. Enter it on the sign-up page to verify your email and activate your account.\n\nIf you did not create a Sohify account, please ignore this email.\n\n— Sohify`,
        html: generateEmailHtml(fullName, code),
        code,
        label: "Verify Email"
    });
}

async function sendPasswordResetEmail(email, fullName, code) {
    return dispatchEmail({
        isReset: true,
        to: email,
        recipientName: fullName,
        senderName: "Sohify Security",
        subject: `${code} is your Sohify password reset code`,
        text: `Hello ${fullName || "Listener"},\n\nWe received a request to reset your Sohify password.\nYour 6-digit password reset code is: ${code}\n\nThis code expires in 15 minutes.\nIf you did not request a password reset, you can safely ignore this email.\n\n— Sohify Security`,
        html: generateResetEmailHtml(fullName, code),
        code,
        label: "Reset Email"
    });
}

module.exports = {
    sendVerificationEmail,
    createTransporter,
    sendPasswordResetEmail,
    createResetTransporter,
    getResetMailConfig
};