#!/usr/bin/env node
/**
 * Sahibe basit uyarı gönderir (Telegram / e-posta / GitHub konusu).
 * Sırayla ilk tanımlı kanal kullanılır; kanal hata verirse sonraki denenir:
 *  1) Telegram: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
 *  2) E-posta (Resend): RESEND_API_KEY + NOTIFY_EMAIL_TO (+ NOTIFY_EMAIL_FROM)
 *  3) GitHub konusu (yedek): GITHUB_TOKEN + GITHUB_REPOSITORY
 * Kullanım: NOTIFY_TITLE="..." NOTIFY_BODY="..." node scripts/notify.mjs
 */
const title = process.env.NOTIFY_TITLE || "Tarama uyarısı";
const body = process.env.NOTIFY_BODY || "";
const kind = process.env.NOTIFY_KIND || "uyari";
const text = `[${kind}] ${title}\n\n${body}`.trim();

const gh = {
  Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
  Accept: "application/vnd.github+json",
  "Content-Type": "application/json",
  "User-Agent": "hisse-bildirim-notify",
};

async function sendTelegram() {
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(`Telegram HTTP ${res.status}`);
  return "Telegram mesajı gönderildi";
}

async function sendEmail() {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.NOTIFY_EMAIL_FROM || "onboarding@resend.dev",
      to: [process.env.NOTIFY_EMAIL_TO],
      subject: title,
      text,
    }),
  });
  if (!res.ok) throw new Error(`E-posta HTTP ${res.status}`);
  return "E-posta gönderildi";
}

async function sendIssue() {
  const repo = process.env.GITHUB_REPOSITORY;
  const base = `https://api.github.com/repos/${repo}`;
  // Aynı başlıkla açık konu varsa yenisini açma, yorum ekle.
  const q = encodeURIComponent(`repo:${repo} is:issue is:open in:title "${title}"`);
  const found = await fetch(`https://api.github.com/search/issues?q=${q}`, { headers: gh }).then((r) => r.json());
  const existing = found.items?.[0];
  if (existing) {
    const res = await fetch(`${base}/issues/${existing.number}/comments`, {
      method: "POST",
      headers: gh,
      body: JSON.stringify({ body }),
    });
    if (!res.ok) throw new Error(`GitHub yorum HTTP ${res.status}`);
    return `GitHub konu #${existing.number} güncellendi`;
  }
  const res = await fetch(`${base}/issues`, { method: "POST", headers: gh, body: JSON.stringify({ title, body }) });
  if (!res.ok) throw new Error(`GitHub konu HTTP ${res.status}`);
  const data = await res.json();
  return `GitHub konu #${data.number} açıldı`;
}

const channels = [];
if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) channels.push(["Telegram", sendTelegram]);
if (process.env.RESEND_API_KEY && process.env.NOTIFY_EMAIL_TO) channels.push(["E-posta", sendEmail]);
if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) channels.push(["GitHub konusu", sendIssue]);

if (!channels.length) {
  console.log("Bildirim kanalı tanımlı değil (TELEGRAM_* / RESEND_API_KEY / GITHUB_TOKEN yok); bildirim atlandı.");
  process.exit(0);
}

for (const [name, send] of channels) {
  try {
    console.log(`Bildirim (${name}): ${await send()}`);
    process.exit(0);
  } catch (error) {
    console.error(`Bildirim (${name}) gönderilemedi: ${error.message}`);
  }
}
console.error("Hiçbir kanaldan bildirim gönderilemedi.");
process.exit(1);
