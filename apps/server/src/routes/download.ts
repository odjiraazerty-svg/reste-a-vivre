import { FastifyPluginAsync } from 'fastify';
import { query } from '../db/pool';

const DEFAULT_ANDROID_APK_URL =
  'https://github.com/odjiraazerty-svg/reste-a-vivre/releases/latest/download/Budgeo.apk';

let downloadSchemaReady = false;

async function recordDownloadClick(platform: string, userAgent: string) {
  try {
    if (!downloadSchemaReady) {
      await query(`
        CREATE TABLE IF NOT EXISTS app_download_events (
          id SERIAL PRIMARY KEY,
          platform VARCHAR(20) NOT NULL DEFAULT 'ANDROID',
          user_agent TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      downloadSchemaReady = true;
    }
    await query(
      `INSERT INTO app_download_events (platform, user_agent) VALUES ($1, $2)`,
      [platform, (userAgent || '').slice(0, 240)]
    );
  } catch {
    // Ne jamais bloquer un téléchargement si la base est momentanément occupée
  }
}

function getAndroidDownloadUrl(): string {
  return (process.env.ANDROID_DOWNLOAD_URL || DEFAULT_ANDROID_APK_URL).trim();
}

function getIosDownloadUrl(): string {
  return (process.env.IOS_DOWNLOAD_URL || '').trim();
}

function renderDownloadPage(): string {
  const androidUrl = getAndroidDownloadUrl();
  const iosUrl = getIosDownloadUrl();
  const isPlayStore = androidUrl.includes('play.google.com');
  const versionLabel = (process.env.APP_VERSION_LABEL || 'Dernière version officielle').trim();

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Télécharger Budgéo — Le gestionnaire de votre portefeuille</title>
  <meta name="description" content="Téléchargez la dernière version officielle de l'application Budgéo pour piloter votre budget au quotidien." />
  <style>
    :root {
      --bg-deep: #061329;
      --bg-card: #0C1E42;
      --blue: #25509F;
      --gold: #C5A14D;
      --gold-soft: #FDE68A;
      --emerald: #10B981;
      --text: #F8FAFC;
      --muted: #CBD5E1;
      --border: rgba(197, 161, 77, 0.35);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background: radial-gradient(circle at top, #122E66 0%, var(--bg-deep) 68%);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px 16px 32px;
    }
    .wrap {
      width: 100%;
      max-width: 440px;
    }
    .card {
      background: rgba(12, 30, 66, 0.94);
      border: 1.5px solid var(--border);
      border-radius: 26px;
      padding: 26px 22px 22px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
      text-align: center;
    }
    .logo-box {
      width: 72px;
      height: 72px;
      border-radius: 20px;
      background: linear-gradient(135deg, #25509F 0%, #163A7C 100%);
      border: 2px solid var(--gold);
      margin: 0 auto 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 10px 26px rgba(37, 80, 159, 0.45);
    }
    .pill {
      display: inline-block;
      background: rgba(197, 161, 77, 0.18);
      border: 1px solid rgba(197, 161, 77, 0.5);
      color: var(--gold-soft);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.7px;
      text-transform: uppercase;
      padding: 4px 12px;
      border-radius: 99px;
      margin-bottom: 10px;
    }
    h1 {
      font-size: 28px;
      font-weight: 900;
      letter-spacing: -0.4px;
      margin-bottom: 4px;
    }
    .tagline {
      font-size: 13.5px;
      color: var(--gold-soft);
      font-weight: 600;
      margin-bottom: 10px;
    }
    .desc {
      font-size: 13px;
      color: var(--muted);
      line-height: 1.5;
      margin-bottom: 20px;
    }
    .btn-primary {
      display: block;
      width: 100%;
      background: linear-gradient(135deg, #D4B25E 0%, #B8913A 100%);
      color: #072152;
      text-decoration: none;
      font-size: 15.5px;
      font-weight: 900;
      padding: 15px 18px;
      border-radius: 15px;
      box-shadow: 0 10px 24px rgba(197, 161, 77, 0.32);
      transition: transform 0.15s ease, opacity 0.15s ease;
    }
    .btn-primary:active { transform: scale(0.98); }
    .btn-sub {
      display: block;
      font-size: 11px;
      font-weight: 700;
      color: #1E293B;
      margin-top: 3px;
    }
    .btn-ios {
      display: block;
      width: 100%;
      margin-top: 10px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.22);
      color: #FFFFFF;
      text-decoration: none;
      font-size: 14px;
      font-weight: 800;
      padding: 13px 16px;
      border-radius: 14px;
    }
    .badges {
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 7px;
      margin: 14px 0 18px;
    }
    .chip {
      font-size: 11px;
      font-weight: 700;
      color: #E2E8F0;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.12);
      padding: 4px 10px;
      border-radius: 99px;
    }
    .steps {
      text-align: left;
      background: rgba(6, 19, 41, 0.65);
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 16px;
      padding: 14px 15px;
      margin-bottom: 16px;
    }
    .steps-title {
      font-size: 12px;
      font-weight: 800;
      color: var(--gold-soft);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 10px;
    }
    .step {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      margin-bottom: 9px;
      font-size: 12.5px;
      color: var(--muted);
      line-height: 1.4;
    }
    .step:last-child { margin-bottom: 0; }
    .num {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: var(--blue);
      color: #FFFFFF;
      font-size: 11.5px;
      font-weight: 900;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .step strong { color: #FFFFFF; }
    .support {
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      padding-top: 14px;
    }
    .support-lbl {
      font-size: 11.5px;
      color: var(--muted);
      margin-bottom: 8px;
    }
    .support-row {
      display: flex;
      gap: 8px;
      justify-content: center;
    }
    .sup-btn {
      flex: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      text-decoration: none;
      font-size: 12.5px;
      font-weight: 800;
      padding: 10px 12px;
      border-radius: 11px;
    }
    .sup-wa {
      background: rgba(16, 185, 129, 0.18);
      border: 1px solid rgba(16, 185, 129, 0.5);
      color: #34D399;
    }
    .sup-call {
      background: rgba(37, 80, 159, 0.35);
      border: 1px solid rgba(96, 165, 250, 0.4);
      color: #93C5FD;
    }
    .foot {
      margin-top: 12px;
      font-size: 11px;
      color: #94A3B8;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="logo-box" aria-hidden="true">
        <svg width="42" height="42" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect x="6" y="13" width="32" height="24" rx="6" fill="#FFFFFF" />
          <rect x="28" y="21" width="14" height="9" rx="4.5" fill="#C5A14D" />
          <circle cx="33" cy="25.5" r="2" fill="#072152" />
          <path d="M13 13L29 6L33 13" stroke="#C5A14D" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </div>
      <div class="pill">Téléchargement officiel</div>
      <h1>Budgéo</h1>
      <div class="tagline">Le gestionnaire de votre portefeuille</div>
      <p class="desc">
        Pilotez votre budget quotidien en toute sérénité : Mode Journalier, Semaine, Quinzaine ou Mensuel, charges fixes protégées et suivi hors-ligne.
      </p>

      <a class="btn-primary" href="/download/apk">
        ⬇️ ${isPlayStore ? 'Télécharger sur Google Play' : 'Télécharger Budgéo (Android)'}
        <span class="btn-sub">${versionLabel} • Gratuit • Fichier APK sécurisé</span>
      </a>

      ${iosUrl ? `<a class="btn-ios" href="${iosUrl}" target="_blank" rel="noopener">🍎 Télécharger sur l’App Store (iOS)</a>` : ''}

      <div class="badges">
        <span class="chip">📱 Android</span>
        <span class="chip">⚡ Hors-ligne 0 ms</span>
        <span class="chip">🔒 100 % Privé</span>
      </div>

      ${!isPlayStore ? `
      <div class="steps">
        <div class="steps-title">Installation rapide (30 secondes)</div>
        <div class="step">
          <div class="num">1</div>
          <div>Touchez le bouton doré ci-dessus pour télécharger <strong>Budgeo.apk</strong>.</div>
        </div>
        <div class="step">
          <div class="num">2</div>
          <div>Ouvrez le fichier depuis vos <em>Téléchargements</em> et autorisez <strong>« Sources inconnues »</strong> si Android le demande.</div>
        </div>
        <div class="step">
          <div class="num">3</div>
          <div>Touchez <strong>Installer</strong>, ouvrez Budgéo et créez votre compte en 1 minute !</div>
        </div>
      </div>` : ''}

      <div class="support">
        <div class="support-lbl">Besoin d’aide pour installer Budgéo ? (+225 01 42 95 84 96)</div>
        <div class="support-row">
          <a class="sup-btn sup-wa" href="https://wa.me/2250142958496?text=Bonjour%20Budg%C3%A9o%2C%20j%E2%80%99ai%20besoin%20d%E2%80%99aide%20pour%20t%C3%A9l%C3%A9charger%20et%20installer%20l%E2%80%99application." target="_blank" rel="noopener">💬 WhatsApp</a>
          <a class="sup-btn sup-call" href="tel:+2250142958496">📞 Appeler</a>
        </div>
      </div>

      <div class="foot">Ce lien sert toujours automatiquement la toute dernière version de Budgéo.</div>
    </div>
  </div>
</body>
</html>`;
}

export const downloadRoutes: FastifyPluginAsync = async (fastify) => {
  // Page permanente de téléchargement (encodée dans le QR code des dépliants)
  fastify.get('/download', async (_request, reply) => {
    reply.header('Cache-Control', 'no-cache, max-age=0');
    reply.type('text/html; charset=utf-8');
    return renderDownloadPage();
  });

  fastify.get('/telecharger', async (_request, reply) => {
    return reply.redirect('/download');
  });

  fastify.get('/', async (_request, reply) => {
    return reply.redirect('/download');
  });

  // Redirection directe vers la toute dernière version APK (ou Google Play Store dès que configuré)
  fastify.get('/download/apk', async (request, reply) => {
    const ua = String(request.headers['user-agent'] || '');
    recordDownloadClick('ANDROID', ua).catch(() => {});
    reply.header('Cache-Control', 'no-store');
    return reply.redirect(getAndroidDownloadUrl());
  });

  fastify.get('/download/android', async (_request, reply) => {
    return reply.redirect('/download/apk');
  });
};
