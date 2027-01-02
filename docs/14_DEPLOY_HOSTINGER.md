# 14 — Deploy to Hostinger

How to put the WeAmaze Visionary website online on Hostinger, for visitors worldwide. The website's design, branding and features are the same on every option below.

**Where the site runs today (November 2026):** on Hostinger **web hosting**, uploaded into `public_html`, with the PHP form handler receiving the forms. That setup is described in **section 13**; start there to update the live site. Sections 1 to 12 describe the VPS, which remains the recommended step up when the studio wants Node.js features (online scheduling, the CRM link, automatic confirmation emails).

## Summary: the final settings

| Setting | Value |
|---|---|
| **Hosting type** | **Hostinger VPS** (recommended): plan **KVM 1** (1 vCPU, 4 GB RAM, 50 GB disk) |
| **Server location** | **United Kingdom**. If it is not offered, choose the Netherlands or France (see "Where to host") |
| **Operating system** | Ubuntu 24.04 with Docker (Hostinger's Docker template) |
| **CDN** | Cloudflare, free plan (Hostinger's own CDN belongs to its web hosting plans, not VPS) |
| **Node.js / package manager** | Node.js 22 (inside the Docker image) · npm, with `package-lock.json` |
| **Build command** | `npm run build:production` (run for you by `docker compose up -d --build`) |
| **Start command** | `node dist/server/node.js` (inside the image); entry file `server.js` on managed hosting |
| **Publishing directory** | `dist/client`, served by the site's own Node server, not uploaded on its own |
| **Start or update the site** | `docker compose up -d --build` |
| **HTTPS** | Automatic and free: Caddy gets and renews Let's Encrypt certificates for the domain and `www` |
| **Database** | None needed: enquiries are saved as files on a Docker volume, with daily backups |

## 1. What the website is

| | |
|---|---|
| **Framework** | React 19 and TypeScript, built with Vite 7 and Tailwind CSS 4, React Router 7 |
| **Type** | **Full-stack Node.js application.** Every page is prerendered to plain HTML at build time (fast, and works on refresh and from shared links). One small Node.js 22 server serves the pages, images and films, and runs the API behind the forms. |
| **Forms and API** | Project brief, call request, partnership and Contact-page request box (`/api/enquiries`); call booking (`/api/booking/*`, with its provider switched off until one is chosen); browser security reports (`/api/csp-report`); health check (`/api/health`) |
| **Storage** | Enquiries are saved as private JSON files (the "lead store"), with a queue (the "outbox") that delivers email and CRM notifications and retries them if a provider is down. No database. |
| **Outside services** | All optional, and all called from the server only: **Resend** (email notifications), a **CRM webhook** (sends each enquiry to your CRM, signed with a secret). Both have 10-second timeouts and automatic retries. |
| **AI integrations** | **None.** The website does not call any AI service (no OpenAI, Anthropic or similar API, and no AI keys anywhere in the code). AI is part of the studio's work, not of the website's code. |
| **Size** | About 300 MB of built site, mostly films and images. The web hosting package (section 13) is about 250 MB as a zip file, because it leaves out the small film files that only the offline edition uses, already inside it |

## 2. Which Hostinger hosting, and why

| Option | Verdict | Why |
|---|---|---|
| **Web hosting with the PHP form handler** (Premium, Business web hosting, "Upload website") | **Supported** (added 16 November 2026, section 13) | The pages are uploaded as plain files, and a small PHP program in `api/` receives the forms with the same checks as the Node server, saves each enquiry privately and emails it to the studio. Visitors get no automatic confirmation email, and CRM and online scheduling are not available. |
| **Managed Node.js web app** (Business or Cloud web hosting) | **Possible, with checks first** | Cheapest and easiest, with Hostinger's CDN and SSL included. But Hostinger's documentation says files changed on the server do not survive a redeploy, and it does not say whether files the app writes itself (your saved enquiries) survive one. Node.js 22 must also be on offer. The project is ready for it (see "Alternative"), but confirm those points with Hostinger support before choosing it. |
| **VPS KVM 1** | **Recommended** | Runs the exact Docker image tested here, with Node.js 22 built in. Enquiries live on a disk that survives every update. You control HTTPS, firewall and backups, and how visitors' addresses reach the site, which the form's spam limits depend on. It costs a little more, and you apply updates yourself (two commands, below). |

**Features a managed Node.js plan cannot guarantee** (according to Hostinger's documentation as found on 13 November 2026):

- Saved enquiries may not survive a redeploy, unless support confirms a folder that does.
- Node.js 22 may not be on offer (the site needs 22.12 or newer).
- The email and CRM queue needs the server to keep running between visits.
- The form's spam limits rely on knowing how many proxies stand in front of the site, and Hostinger does not document that.

None of these is an issue on a VPS.

## 3. Where to host: the server location

Hostinger has **no data centre in Africa**. Reports from 2026 list the **United Kingdom, the Netherlands, France, Lithuania, the United States, Brazil, India, Indonesia and Malaysia**, and some list Singapore, but which ones are offered depends on the plan and changes over time. **Check the actual list in hPanel when you buy**: for a VPS the location is chosen during setup, and for web hosting hPanel shows the data centre options for your plan.

**Recommended: United Kingdom.** For a South African studio with clients in Europe, the US and Asia, the UK is the best single location:

| Visitors in | Typical round trip to a UK server | Notes |
|---|---|---|
| South Africa | about 150–170 ms | Most South African traffic to Europe is direct; to the US or Asia it often goes via Europe anyway |
| Europe | about 10–40 ms | |
| United States (east) | about 70–80 ms | |
| Asia (Singapore, India) | about 110–170 ms | |

These are typical figures for routes between those regions, not measurements of Hostinger's network. Hosting in the US would add about 230 ms for South African visitors, and Singapore about 200–300 ms. The Netherlands and France perform almost the same as the UK. With Cloudflare in front, images, scripts and fonts are served from Cloudflare's cities, including Johannesburg, Cape Town and Durban, so only the page itself and form submissions travel to the UK.

**Privacy:** enquiries contain personal information. Hosting in the UK means storing it outside South Africa. POPIA allows this when the destination has adequate protection, and UK GDPR is generally treated as adequate. Name Hostinger and the UK in the privacy notice's "Where it goes" section, which is already marked for the owner and legal adviser to confirm.

## 4. What was changed in the project, and why

| Change | Why |
|---|---|
| `vite.server.config.ts`: the server build no longer copies the `public` folder | Every image and film (about 140 MB) was copied a second time into `dist/server`, where nothing used it. Builds, uploads and the Docker image are now smaller (the server folder is 248 KB, and the image 586 MB instead of 881 MB). |
| `scripts/prerender.mjs` writes `dist/server/build.json`, and `server/lib/buildInfo.ts` reads it | Hosts that build and run the site in separate steps may not pass `PUBLIC_SITE_ENV` to the running server. It would then default to "staging" and tell search engines not to index the site. A production build now always runs as production unless the host deliberately says otherwise (with a warning in the logs if the two differ). Covered by 4 new unit tests. |
| `package.json`: new script `build:production` | A build command that always builds the public site. Hostinger chooses the build command from these scripts. |
| `server.js` (new, in the project root) | The entry file Hostinger's managed Node.js apps ask for. It starts the built server, or explains that the build is missing. |
| `.npmrc`: `include=dev` | The build tools (Vite, TypeScript, Tailwind) are development dependencies. Hosts that install with `NODE_ENV=production` would skip them and the build would fail. Tested: a clean install with `NODE_ENV=production` now installs them. |
| `docker-compose.yml` (new) | Runs the site and Caddy on the VPS with one command, with the enquiry volume, log limits and hardening: read-only files, minimal privileges and no privilege escalation. |
| `deploy/Caddyfile` (new) | Free automatic HTTPS for the domain and `www`, HTTP to HTTPS redirect, `www` to bare-domain redirect, and HTTP/3. During an update it holds requests for up to 15 s instead of failing them. |
| `deploy/hostinger.env.example` (new) | The settings file for the server: the domain, and the email and CRM keys when you have them. |
| `deploy/backup.sh` (new) | Daily backup of saved enquiries, keeping the last 30 days. |
| `scripts/docker-entrypoint.sh`: hands the data folder to the app only on first use | Testing found that with the hardened setup, the site could not restart once enquiries had been saved: the start-up step could no longer read the folder, and the container restarted in a loop. Fixed and re-tested. This also applies to Fly.io. |

Nothing else changed. The pages, design, branding, content and features are exactly as before, and the Fly.io setup still works.

## 5. Security

- **Secrets stay on the server.** API keys (Resend, CRM and booking secrets) are read only by the Node server, from the `.env` file on the VPS (readable by root only) or from Hostinger's environment variables. They are never in the code, the repository, the Docker image or anything sent to browsers. A scan of the built site and the repository found none.
- **Forms:** limited to 5 submissions per visitor per 10 minutes, with a hidden spam trap, a minimum fill time, size limits, strict validation and same-site checks. Visitors cannot fake their address to get past the limit (tested through Caddy).
- **Headers:** strict Content Security Policy, HSTS (HTTPS only), clickjacking protection, a locked-down permissions policy and isolation headers, plus Subresource Integrity on scripts. Full list: `docs/10_SECURITY.md`.
- **Server hardening:** the site runs as an unprivileged user in a container whose files cannot be changed, with only the privileges its start-up needs and no privilege escalation. It is not reachable from the internet except through Caddy (ports 80 and 443 only).
- **Your actions on the VPS:** sign in with an SSH key, then turn off password sign-in. Use Hostinger's firewall to allow only ports 22, 80 and 443. Keep automatic security updates on (Ubuntu's default). Use a strong hPanel password and two-factor authentication.

## 6. Data, backups and recovery

- **Where enquiries are saved:** the Docker volume `weamaze-visionary_weamaze_data`, as private files (mode 600, in a folder only the app can read). They survive updates, restarts and reboots.
- **Daily backup:** `deploy/backup.sh` writes a compressed copy to `/root/weamaze-backups` every night and keeps the last 30 days (setup in step 11).
- **Off-site copy:** a VPS backup is lost if the server is. Once a month, download the latest backup to your computer (step 11), or turn on Hostinger's VPS backups in hPanel (Backups). Hostinger includes some VPS backups; check the frequency on your plan.
- **Central record:** turn on email notifications (Resend) so every enquiry also reaches your inbox, and optionally the CRM webhook. Then no enquiry exists only on the server.
- **Restore** from a backup file:

```bash
docker run --rm -v weamaze-visionary_weamaze_data:/data -v /root/weamaze-backups:/backup alpine:3.22 tar -xzf /backup/enquiries-YYYY-MM-DD.tar.gz -C /data
```

## 7. Settings (environment variables)

On the VPS these go in the `.env` file (step 7). The fixed ones are already set in `docker-compose.yml`.

| Variable | Value | Secret? | Where |
|---|---|---|---|
| `SITE_DOMAIN` | `weamazevisionary.com` | No | `.env` |
| `TRUST_PROXY_HOPS` | `1`, or `2` with Cloudflare in front | No | `.env` |
| `OPERATOR_NOTIFICATION_EMAIL` | `weamazevisionary@gmail.com` | No | `.env` |
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | `resend`, your sender, your reply address | No | `.env` (when Resend is set up) |
| `RESEND_API_KEY` | from resend.com | **Yes** | `.env` only |
| `CRM_PROVIDER`, `CRM_WEBHOOK_URL_*` | `webhook` and your CRM's URLs | URLs: treat as secret | `.env` (optional) |
| `CRM_WEBHOOK_SECRET`, `BOOKING_WEBHOOK_SECRET` | long random strings | **Yes** | `.env` only |
| `NODE_ENV`, `HOST`, `PORT`, `PUBLIC_SITE_ENV`, `PUBLIC_SITE_URL`, `LEAD_STORE_DIR`, `TRUST_PROXY`, `FORCE_HSTS` | already set | No | `docker-compose.yml` |

Every variable is explained in `.env.example`. The site checks its settings when it starts, and names any invalid one in the logs.

## 8. Deployment guide (VPS)

### Step 1: Hosting plan

In Hostinger, buy **VPS → KVM 1**. KVM 2 (2 vCPU, 8 GB) is only needed for much higher traffic. During setup:

- **Location:** United Kingdom (or the Netherlands or France).
- **Operating system:** Ubuntu 24.04 **with Docker** (under Applications or OS with panel → Docker).
- Set a strong root password, and add your SSH public key if you have one.

Note the server's **IPv4 and IPv6 addresses** (hPanel → VPS → Overview).

### Step 2: Firewall

In hPanel, open the VPS's **Firewall** settings: create a rule set that **accepts TCP 22, TCP 80, TCP 443 and UDP 443**, and drops everything else, and activate it.

### Step 3: GitHub repository

There are two copies of the project, and only one of them may be public:

| Copy | What it holds | Where it may go |
|---|---|---|
| **Public edition** | The website exactly as the public sees it, the server, the form handler and these deployment guides. No original client files, and nothing from work that is not cleared for publication | The public GitHub repository `WEAMAZEVISIONARY`. This is the copy a server downloads |
| **Full project** | Everything, including the original client files (`source-assets`) and the case studies still awaiting permission | The studio's own computers, or a **private** repository only. Never a public one |

The public edition is already on GitHub. The server in step 6 downloads it; you do not need to create anything here.

To keep a private backup of the full project on GitHub as well: create a repository there, set it to **Private** before pushing anything, and push the full project to it. Check that GitHub shows the **Private** label first.

### Step 4: Connect to the server

From your computer (or with hPanel's **Browser terminal**):

```bash
ssh root@YOUR_SERVER_IP
```

### Step 5: Give the server read-only access (private repositories only)

**Skip this step** when the server downloads the public edition: a public repository needs no key. It is only needed if you deploy from a private repository.

On the server, create a deploy key:

```bash
ssh-keygen -t ed25519 -N "" -f /root/.ssh/github_deploy
```

```bash
cat /root/.ssh/github_deploy.pub
```

Copy the line it prints. On GitHub: repository → **Settings → Deploy keys → Add deploy key**, paste it, and leave "Allow write access" **off**. Then tell the server to use it for GitHub:

```bash
printf 'Host github.com\n  IdentityFile /root/.ssh/github_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
```

### Step 6: Download the project

The public edition (use your GitHub username in place of `YOUR-USERNAME`):

```bash
git clone https://github.com/YOUR-USERNAME/WEAMAZEVISIONARY.git /opt/weamaze-visionary
```

From a private repository instead (after step 5), the address is `git@github.com:YOUR-USERNAME/REPOSITORY.git`.

```bash
cd /opt/weamaze-visionary
```

### Step 7: Settings file

```bash
cp deploy/hostinger.env.example .env && chmod 600 .env
```

```bash
nano .env
```

Check `SITE_DOMAIN`. Add the Resend key and email lines if you have them, or later. Save with Ctrl+O, Enter, Ctrl+X.

### Step 8: Domain connection (DNS)

Wherever the domain is managed (hPanel → Domains → DNS, or your registrar), set:

| Type | Name | Points to |
|---|---|---|
| `A` | `@` | the server's IPv4 address |
| `AAAA` | `@` | the server's IPv6 address |
| `CNAME` | `www` | `weamazevisionary.com` |

Remove any other `A`, `AAAA` or `CNAME` records for `@` and `www` (for example, parking pages). Wait until the domain points at the server; on your computer, this shows the server's address once it does:

```bash
nslookup weamazevisionary.com
```

### Step 9: Build and start the site (with HTTPS)

```bash
docker compose up -d --build
```

The first build takes about 5–10 minutes. Caddy then gets the HTTPS certificates automatically, within a minute of the domain pointing at the server. Check:

```bash
docker compose ps
```

Both `app` (healthy) and `caddy` should be running. Open `https://weamazevisionary.com`. If the certificate is not ready yet, see what Caddy reports:

```bash
docker compose logs caddy --tail 50
```

### Step 10: SSL and HTTPS

Nothing to configure: Caddy obtains free Let's Encrypt certificates for `weamazevisionary.com` and `www.weamazevisionary.com`, renews them automatically, redirects `http://` to `https://` and `www` to the bare domain, and serves HTTP/3. The site adds HSTS so browsers always use HTTPS. Send a test message from the Contact page, then confirm it was saved:

```bash
docker compose exec -u node app ls -l /data/leads
```

### Step 11: Backups

Schedule the daily backup:

```bash
chmod +x deploy/backup.sh && (crontab -l 2>/dev/null; echo "15 2 * * * /opt/weamaze-visionary/deploy/backup.sh >> /var/log/weamaze-backup.log 2>&1") | crontab -
```

Run it once now to check:

```bash
/opt/weamaze-visionary/deploy/backup.sh
```

To download the backups to your computer (run this on your computer):

```bash
scp -r root@YOUR_SERVER_IP:/root/weamaze-backups ./weamaze-backups
```

### Step 12: Updating the site later

Push changes to GitHub, then on the server:

```bash
cd /opt/weamaze-visionary && git pull && docker compose up -d --build
```

The site keeps answering during the update (tested: no failed requests while the site restarted). Enquiries are untouched.

**If the change alters what a page says**, do one thing before you push: run `npm run build:production` on your own computer and commit `scripts/sitemap-dates.json` together with the change. That file records the day each page last changed. The server builds inside a container and cannot save it, so without this step the sitemap gives every changed page a new date at each rebuild, which is what those dates exist to avoid (`docs/05_SEO.md`).

**Roll back** to an earlier version: find its commit, check it out and rebuild:

```bash
git log --oneline -10
```

```bash
git checkout COMMIT_ID && docker compose up -d --build
```

Return to the latest version with `git checkout main && git pull && docker compose up -d --build`.

**Publishing held-back work** after permission. Work that is held back is not in the public edition at all (the two copies, step 3 above): its text, pictures and films exist only in the **full project**, so there is nothing to switch on in the copy this server downloads. In the full project, set `publicationApproved: true` for the project in `src/content/projects.ts`. A web hosting package built from the full project after that (section 13, the live site today) contains the work. For this server, the project's content, pictures and films must first be added to the public edition; that is a piece of work to ask for, not a one-line change. Never push the full project to the public repository to save time: it holds everything that is not cleared.

**Logs:**

```bash
docker compose logs app --tail 100
```

**Server security updates:** Ubuntu installs security updates automatically. Once a month, and after a "restart required" notice:

```bash
apt update && apt upgrade -y && reboot
```

The site starts again on its own after a reboot.

## 9. Global performance: Cloudflare (recommended, free)

Already built in: images in AVIF and WebP at several widths, films in 360p and 720p that load only when needed and support resuming, Brotli and gzip compression, year-long caching for scripts and styles, 7-day caching for images and films, and prerendered pages.

Cloudflare's free plan caches images, scripts and fonts in cities worldwide, including Johannesburg, Cape Town and Durban, so visitors far from the UK still load the heavy files nearby. Set it up after the site works (step 9):

1. Add the domain to Cloudflare (free plan) and change the domain's name servers to Cloudflare's.
2. In Cloudflare DNS, recreate the records from step 8, first with the cloud **grey (DNS only)**.
3. SSL/TLS → Overview: **Full (strict)**.
4. In `deploy/Caddyfile`, replace the plain `reverse_proxy app:8080 { … }` block with the commented `CLOUDFLARE` block, and paste Cloudflare's IP ranges (from cloudflare.com/ips) after the word `trusted_proxies`, separated by spaces, in place of the example range. In `.env`, set `TRUST_PROXY_HOPS=2`. Then run:

```bash
docker compose up -d --build
```

```bash
docker compose restart caddy
```

The second command makes Caddy read the changed file now. If it does not start again, the file has a typing slip: `docker compose logs caddy` names the line. (Until 1 January 2027 the example block read `trusted_proxies static …`. Caddy does not accept the word `static` in that place and refused the file; it was checked with Caddy 2.11 and removed.)

5. Turn the clouds **orange (proxied)**.
6. Caching → Cache Rules: add a rule for URI path starting with `/video/` → **Bypass cache**. Cloudflare's terms restrict serving video through the free CDN, so films keep coming from the server.

Without step 4, every visitor would appear to come from a Cloudflare address, and the form's spam limits would apply to many visitors at once.

## 10. Alternative: Hostinger managed Node.js web app

Only after Hostinger support confirms, in writing:

1. a folder that keeps files the app writes across redeploys (its full path);
2. that **Node.js 22** is available;
3. that the app keeps running between visits;
4. how many proxies add an `X-Forwarded-For` entry before the app.

Then, in hPanel → **Websites → Add website → Node.js web app → import from GitHub**:

| Setting | Value |
|---|---|
| Plan | Business or Cloud Startup web hosting |
| Data centre | United Kingdom (or the nearest European option offered) |
| Framework preset | Express / Other (a custom Node.js server) |
| Branch | `main` |
| Node.js version | 22.x |
| Build command | `npm run build:production` |
| Output directory | leave empty if allowed (the server serves `dist/client` itself); otherwise `dist` |
| Entry file | `server.js` |
| Environment variables | `NODE_ENV=production`, `PUBLIC_SITE_ENV=production`, `PUBLIC_SITE_URL=https://weamazevisionary.com`, `TRUST_PROXY=true`, `TRUST_PROXY_HOPS=` (the number from point 4), `FORCE_HSTS=true`, `LEAD_STORE_DIR=` (the folder from point 1), `OPERATOR_NOTIFICATION_EMAIL`, and the email and CRM settings from section 7 |
| Domain and SSL | connect the domain in hPanel, then turn on the free SSL and **Force HTTPS** |
| CDN | turn on Hostinger CDN for the website in hPanel |

Do not leave `PORT` or `HOST` set by hand unless Hostinger asks for them: the server listens on the `PORT` the platform provides, on all interfaces. **Email notifications are strongly recommended** on this option, so no enquiry depends on the server's disk alone.

Tested: a clean install with `NODE_ENV=production`, then `npm run build:production`, then `node server.js` with no site mode set. The site ran in production mode, all 29 pages and 138 links and files loaded, the contact form saved its enquiry, and held-back work returned "not found".

## 11. Costs (USD per month)

Hostinger's website could not be opened from the build environment; these prices come from 2026 search results. **Confirm them at hostinger.com before buying.** Hostinger's low prices apply to long prepaid terms, and renewals cost more.

| Item | Estimate |
|---|---|
| **VPS KVM 1** (recommended) | about **$6.49** a month on a 24-month term (about $156 paid upfront), renewing at about $11.99 a month |
| VPS KVM 2 (only for much higher traffic) | about $8.99 a month on 24 months, renewing at about $14.99 |
| Business web hosting (managed Node.js alternative) | lower promotional price on long terms; renewals reported between about $8.99 and $16.99 a month |
| Cloudflare | $0 (free plan) |
| Resend email | free tier is enough at launch (check resend.com/pricing) |
| HTTPS certificates | $0 (Let's Encrypt through Caddy) |
| Domain | your registrar's yearly price, if not already paid |

**Typical total: about $6.50 a month for the first two years, then about $12**, with no bandwidth charges at this traffic level.

## 12. Production test results (13 November 2026)

The production setup was built from a clean copy of the project and run with `docker-compose.yml` and Caddy exactly as on the VPS (with a local certificate in place of Let's Encrypt):

- **Build:** the production build succeeds with Node.js 22, at a peak of about 0.5 GB of memory. 29 public pages are prerendered, 3 held-back projects are left out, and the build checks that nothing of theirs remains.
- **Pages and links:** all 29 pages load by direct address (the same as a refresh or a shared link). All 138 internal links, images, films, fonts, scripts and stylesheets load. Unknown addresses get the site's 404 page, and held-back projects return "not found".
- **Browsers:** a real browser loaded all 31 routes on desktop and phone, with no console errors except the two deliberate "page not found" tests. The layout check at 320, 390, 768, 1024 and 1440 px found **0 issues**: no overflow, clipped text, broken images or undersized tap targets.
- **Speed** (as a first-time visitor on a slow 4G phone, with Lighthouse's mobile profile): content appears in 0.95–1.24 s on the home, work, case study, services and contact pages. Layout shift is 0–0.04 (good is under 0.1), and phone pages weigh 190–360 KB. On desktop broadband, pages appear in 0.3–0.4 s. Distance to the UK adds about 0.15–0.3 s for visitors in South Africa, less with Cloudflare.
- **HTTPS:** HTTP redirects to HTTPS, `www` redirects to the bare domain, HTTP/2, HTTP/3, HSTS, Brotli compression and all security headers are present.
- **Forms:** contact request accepted (201) and saved with private permissions. A visitor sending six posts with six fake addresses was still limited after five.
- **Reliability:** no failed requests (60 of 60 answered) while the site restarted for an update. Enquiries survive updates and restarts. The site's files are read-only, and the backup script works.
- **Environment and secrets:** settings are validated at start-up. No secrets are in the built site or the repository. `npm audit` reports 0 vulnerabilities.
- **Test suites:** all 96 unit tests and all 100 browser tests pass, as do the type check and lint.

**Not tested here:** Hostinger's own servers (the VPS and DNS do not exist yet), real Let's Encrypt certificates, Cloudflare, and real email delivery (no Resend key yet). These server checks ran in Chromium only. The site itself has since been tested in Firefox and in WebKit, the engine of Safari, too (section 13, 31 December 2026), but not on a real iPhone or Mac, so check the live site once on each.

## 13. Hostinger web hosting (Premium or Business): upload with the PHP form handler

Use this when the site runs on ordinary Hostinger web hosting, uploaded through **Upload website** or File Manager, rather than as a Node.js app or on a VPS. Plain web hosting cannot run the Node.js server, so without this handler every form answers "Your brief has not been sent". The handler replaces it for the forms only: the pages need no changes.

### What is in the package

`npm run build:hostinger-static` builds the public site and writes everything that goes into `public_html` to `dist/hostinger-static/`:

| Part | What it does |
|---|---|
| The pages, images, films, fonts and scripts | The production site, exactly as built for the Node.js host |
| `.htaccess` | Clean page addresses (`/work`), `www` to the bare domain, the site's 404 page (also for folders with no page of their own, such as `/images`), all 12 security headers, compression and caching, and sends every `/api/...` request to the PHP program. It is the only rule file outside `api/`: caching goes by file type, and the offline edition is sent with its own security policy, all from this one file |
| `api/index.php` and `api/src/` | The form handler (source in `deploy/hostinger-static/api`) |
| `api/config.php` | The settings: where emails go, the sender address, the spam limits |

### What the forms do on this hosting

- **Project brief, Contact request box and call request** are accepted with the same checks as the Node server: the same answers are accepted, the same problems are reported beside the same fields, and the same spam protection applies (a hidden field, a minimum time to fill in, same-site checks, 5 sends per visitor in 10 minutes, and 60 per hour for the whole site). A double tap or a retry is never stored twice.
- **Each enquiry is saved** as a private file (mode 600) in `weamaze-visionary-data/leads/`, a folder created **next to** `public_html`, outside the website. It survives re-uploads of the site and cannot be opened in a browser. If the hosting does not allow that folder, the handler uses `public_html/api/data/` instead, which is locked against browsers; that copy is lost if `public_html` is deleted, so download the files first.
- **The studio is emailed** the whole enquiry with the hosting's own mail service, with Reply set to the sender. Text typed into the form can never add recipients or change the email's headers. If the mail service is down, the enquiry is still saved and the email is retried automatically (from 5 minutes up to every 6 hours, 12 times), whenever the next visitor opens the Book a call page or sends a form. On the Book a call page the retry runs after the page's own answer has gone out. When a form is sent, that send first retries at most one earlier email and then replies, so a visitor waits longer only if the mail service itself is slow to answer.
- **Book a call** shows "Online scheduling is not connected yet" and offers the call request form, as on the Node server without a scheduling provider.
- **Not available on this hosting:** a confirmation email to the visitor (sending mail to addresses typed by strangers would let the form be abused), the CRM webhook and online scheduling. The success messages say only what is true.
- **Visitor addresses** are never written down: the spam limits keep a keyed fingerprint only while it is counting (ten minutes as set). After that it is deleted the next time the form handler goes through the fingerprints, which it does on an enquiry, a Book a call visit or a health check, at most once in half a minute; on a site nobody visits it stays until the next visit.

### Upload

1. Run `npm run build:hostinger-static` (on macOS, Linux or Windows with WSL: the command sets the site mode in a way the plain Windows command prompt does not understand), then zip the **contents** of `dist/hostinger-static` (so `index.html`, `.htaccess` and `api/` are at the top of the zip). Or use the ready-made `weamaze-visionary-hostinger-web-hosting.zip`.
2. In hPanel, open **File Manager** for the website. In `public_html`, delete the old site files (keep any folder you created yourself). Upload the zip and choose **Extract** into `public_html`. Check that `index.html`, `.htaccess` and the `api` folder sit directly inside `public_html`. (The **Reupload** button on the "Upload website" screen does the same. Hostinger gives 256 MB as the limit there and far more in File Manager, so use File Manager if the zip ever grows past that.)
3. **Create the sender mailbox:** hPanel → **Emails** → create `website@weamazevisionary.com` (any password; nobody needs to read it). Hostinger's mail service only sends from addresses that exist on the domain. To use another address, see "Settings" below.
4. **HTTPS:** hPanel → **Security → SSL**: install the free certificate, then turn on **Force HTTPS**.
5. **PHP version:** any from 7.4 to 8.4 works (tested on 7.4, 8.3 and 8.4); keep Hostinger's default.
6. **After every later upload, clear the cache:** in hPanel, open the website and use **Clear cache**. Pictures, films and captions keep their file names when they are replaced, and Hostinger's CDN and browsers are told they may keep them for 7 days. This step renews the CDN's copies, so new visitors get the new files at once. It cannot reach into a visitor's own browser: someone who saw the old picture in the last 7 days may be shown it again until those days are over. If a replaced picture must change for everyone at once, give the new file a new name. (Scripts, styles and fonts are renamed whenever they change and need nothing.)
7. **Upload a fresh package at least once a year.** `/.well-known/security.txt`, which tells security researchers where to report a problem, is a plain file in the package and is valid for one year from the day the package was built. The package of 1 January 2027 runs out on 1 January 2028. The check command below fails once fewer than 60 days are left.

### Check it works

1. Open `https://weamazevisionary.com/api/health`. It should show `"forms":"php"` and `"storage":"ok"`.
2. Send a test message from the **Contact** page. You should see "Request sent" with a reference such as `WV-MSG-2027-…` (the middle part is the current year), and an email should reach weamazevisionary@gmail.com within a few minutes. Check the spam folder the first time, and mark it "Not spam".
3. In File Manager, the folder `weamaze-visionary-data/leads` (next to `public_html`) now holds a file named after the reference.
4. Open `https://weamazevisionary.com/images`. It should show the site's "Page not found" page. (With the upload of 16 November 2026 the browser reported "too many redirects" instead; that upload's other pages were not affected.)

From the project folder, one command runs these checks and the rest (address rules, caching, the offline edition, film dates, security headers, and how long `security.txt` still has to run) without sending anything: `node scripts/verify-hostinger-live.mjs https://weamazevisionary.com`. It and the test below drive a real browser; on a computer that has never run them, install it once with `npx playwright install chromium`. Against the upload of 16 November it reports 6 failed checks; against the package of 20 November, none.

Step 2 can also be run as a test: `node scripts/test-hostinger-contact.mjs https://weamazevisionary.com --send` fills in the Contact page in a real browser as a visitor would, sends **one** message named "Website test … please ignore" from the site's own address, checks that the page confirms it with a reference, and prints the subject and sender to look for in the inbox. Without `--send` it fills the form in and sends nothing. It cannot open the inbox: confirming that the email arrived stays with a person. On 21 November 2026 it passed against a local copy of the package, where the mail service's copy of the email matched what the test printed. On 22 November 2026 it was run once with `--send` against the live site at the owner's request: the page confirmed the message (`WV-MSG-2026-TP59YG`), and the owner confirmed the email reached the inbox of weamazevisionary@gmail.com two minutes later, not the Spam folder.

### Settings

To change a setting, copy `api/config.php` to `api/config.local.php` in File Manager and edit the copy: it wins over `config.php`. Re-upload `config.local.php` after any future upload of the site, or keep a copy.

| Setting | Default | Meaning |
|---|---|---|
| `operator_email` | weamazevisionary@gmail.com | Where enquiries are emailed. **One address only** (to reach two people, forward from that inbox). Empty: save only |
| `mail_from` | website@weamazevisionary.com | The sender. Must be a mailbox that exists on the domain in hPanel |
| `data_dir` | empty (automatic) | Where enquiries are saved |
| `rate_limit_max` / `rate_limit_window` | 5 / 600 | Sends allowed per visitor in each window (seconds) |
| `global_limit_max` / `global_limit_window` | 60 / 3600 | Sends allowed for the whole site in each window |
| `min_form_seconds` | 3 | Faster than this is treated as a robot |

### Reading enquiries and backups

Every enquiry is in your inbox. The saved files are in File Manager under `weamaze-visionary-data/leads`: download that folder once a month as an off-site copy. A small log of what happened (references and reasons only, no personal details) is kept in `weamaze-visionary-data/log/`.

### If something goes wrong

| What you see | What to do |
|---|---|
| "Your brief has not been sent. Something went wrong on our side." | The PHP handler is not answering: check that `.htaccess` and the `api` folder are directly inside `public_html` (File Manager hides files starting with a dot unless "Show hidden files" is on), then open `/api/health` |
| `/api/health` shows `"storage":"unavailable"` | The handler cannot create its data folder. Ask Hostinger support to confirm PHP may write to the folder next to `public_html`, or set `data_dir` to a folder you created |
| "Request sent", but no email arrives | Check spam; check that the `mail_from` mailbox exists in hPanel → Emails; the enquiry is saved either way, and the email is retried automatically. If **no** email arrives at all, open the newest file in `weamaze-visionary-data/log/`. `email.settings_unreadable` means `operator_email` or `mail_from` in the settings is not one plain email address (two addresses, or a typing slip): correct it. `email.mail_function_off` means the hosting has switched off PHP's `mail()`: ask Hostinger support to turn it on. Enquiries that arrived while either was wrong are **not** emailed afterwards: read them in `weamaze-visionary-data/leads/` |
| "Too many submissions" during your own tests | Wait 10 minutes, or raise `rate_limit_max` in `config.local.php` while testing |
| Real visitors report "Too many submissions" after you turn on a CDN | Behind a CDN, different visitors can appear to come from one address and share the limit of 5. Raise `rate_limit_max` to about 20 in `config.local.php`; the limit of 60 an hour for the whole site still protects the inbox |

### Testing the web hosting package

`scripts/compare-form-servers.mjs` sends 71 cases (valid forms, every kind of mistake, attacks, double sends) to the Node server and the PHP handler and fails on any difference in the replies or the saved answers. `playwright.hostinger.config.ts` runs the three forms end to end in a browser, on desktop and phone, against a running copy of the package, and checks the address rules, the caching and the offline edition. Both need a **test copy** with the limits relaxed, because a test types faster than a person: in its `api/config.local.php`, set `rate_limit_max` and `global_limit_max` to 1000. For the browser tests also set `min_form_seconds` to 0. For the comparison leave it at 3, the same as the Node server: one of its cases is a form sent too fast, and with 0 the PHP handler accepts what the Node server refuses, which the script reports as a difference. Never use those values on the live site.

**20 November 2026, the package:** on Apache with PHP 8.3, no differences in 62 cases, 14 of 14 browser tests passed, and all 31 pages and 167 links and assets loaded. (PHP 7.4 and 8.4 were tested on 16 November; the PHP program has not changed since.) The address rules were also run on a LiteSpeed server (OpenLiteSpeed 1.9.4) and on Apache set to add the slash to folder addresses by itself, as Hostinger's server does: 48 and 14 requests for folders with no page, every one answered "not found", none redirected in a circle.

**20 November 2026, the live site** (the upload of 16 November, read only: no form was sent): all 33 addresses loaded on desktop and phone with no console errors, failed files or blocked content; 39 internal links answered; `/api/health` reported `"forms":"php"` and `"storage":"ok"`; an empty form was refused with the right message and a form from another site with 403; all 12 security headers, Brotli compression and film seeking were present; none of the held-back work was in the public files. One fault was found: a folder with no page of its own (`/images`, `/video`, `/assets`, `/downloads`, `/app-icons`) redirected to itself for ever, because Hostinger's server (LiteSpeed) adds a slash to folder addresses and the site's rule removed it again. No page links to those addresses, so visitors were not affected. The rule now answers such folders first, before any redirect. `www.weamazevisionary.com` showed the site under a second address; it now redirects to the bare domain, as on the VPS. Fonts in `assets/` were kept for 7 days instead of a year; corrected.

**22 November 2026, the live site after the owner uploaded the package:** the read-only check passed 8 of 9 points (folder addresses, `www`, the offline edition by its address with all six films playing, film dates, form health, 12 security headers), all 33 addresses loaded on desktop and phone with no console errors, and the contact test above passed. The one miss: `.woff2` fonts were still kept for 7 days. On LiteSpeed a per-type rule in the main `.htaccess` wins over the rule in `assets/.htaccess`, the opposite of Apache, so font types are no longer named in the main file. Only `.htaccess` and `assets/.htaccess` change; `weamaze-visionary-hostinger-update-22-nov.zip` holds just those two files, to extract over the site.

**22 November 2026, the live site after the owner extracted that update:** the server itself sent the year-long header for fonts and all 33 addresses loaded cleanly, but two details of Hostinger's server remained. (1) `/assets` and `/downloads` answered with one redirect (the server adding the trailing slash) before "not found". They are the two folders that had a rule file of their own: on LiteSpeed a folder with its own `.htaccess` is given its slash before the main rules can answer it, where `/images`, with none, is answered at once. The package therefore no longer puts a rule file in any folder: caching goes by file type in the main `.htaccess`, and the offline edition is sent with its own policy (the one written inside it, plus the ban on framing) from there too. (2) Hostinger's CDN kept serving copies it had cached before the update, old caching header included; they are replaced at once by **Clear cache** in hPanel, or within 7 days by themselves.

To bring a site uploaded before this change in line: extract `weamaze-visionary-hostinger-update-2.zip` (the main `.htaccess` only) into `public_html`, delete `public_html/assets/.htaccess` and `public_html/downloads/.htaccess`, and use **Clear cache**. Extracting without deleting is safe (tested): everything works, and the two folders simply keep their one redirect.

**22 November 2026, the live site after the owner replaced everything with the single-rule-file package:** the strict read-only check passes all 9 points, as visitors are served it and fresh from the server. `/assets` and `/downloads` answer "not found" at once like every other folder (72 of 72 folder requests, none redirected); 104 of 104 page requests answered at once; scripts, styles and all fonts carry the year-long header with no older CDN copies left; the offline edition is sent with its own policy and plays its six films by its address, which confirms on LiteSpeed the one mechanism that could only be tested on Apache beforehand. All 33 addresses load on desktop and phone with no console errors. A second test message through the live form (`WV-MSG-2026-K2JCVV`) was confirmed on the page, and the owner confirmed its email arrived in the studio inbox.

**30 December 2026, the package with the short film *If Bugs were Men*:** on Apache with PHP 8.3, 14 of 14 browser tests passed, all 31 pages in the sitemap loaded, and all 1,012 links, images, films and captions on them answered. The film plays and seeks from the package. The PHP program has not changed. Not yet run against the live site: that follows the owner's upload.

**31 December 2026, the package with the link and form corrections:** a full check of every link and form, on Apache with PHP 8.3. All 1,012 links, images, films and captions on the 31 pages answered; 470 links were also clicked in a browser at desktop and phone size, and each opened its page. No differences between the two form servers in 68 cases; 30 of 30 browser tests passed on the package, with 153 browser tests and 133 unit tests on the project. What changed for visitors:

- **Moving around:** Back returns to the place the visitor left, also after a refresh or on a slow connection. A link to the page already open closes the menu and returns to the top. `/work/index.html`, `/index.html` and capitalised addresses such as `/WORK` go to the page's own address. A visitor who had the site open while a new version was uploaded no longer meets an error on their next click.
- **Forms:** a wrong clock on the visitor's device no longer stops a form. If a reply is lost and the answers are changed, the page says the first version arrived and offers to send the new one. A project brief's confirmation survives a refresh. The call request's confirmation is on screen on phones. Without JavaScript the forms say so and give the studio's email address.
- **Studio emails:** one that could not be sent is tried again when anyone opens Book a call, not only when the next form is sent, and never twice at once.
- **Film:** `digitfms-720p.webm` was 10-bit, which some phones cannot play. It is now 8-bit, like the other films.

The package was not run against the live site: that follows the owner's upload. After it, open `https://weamazevisionary.com/llms.txt` once: apostrophes should look right (the rule that marks text files as UTF-8 could only be tested on Apache).

**31 December 2026, the package with Paul Mnisi's website on the Work page:** on Apache with PHP 8.3, all 32 pages in the sitemap and the 1,139 links, images, films and captions on them answered; 492 links were clicked in a browser at desktop and phone size, and each opened its page. No differences between the two form servers in 68 cases; 30 of 30 browser tests passed on the package, with 153 browser tests, 6 tests of the one-page Artifact edition and 136 unit tests on the project. Two faults in moving around were found and corrected: just after a page loaded, the closed mobile menu could take the keyboard focus from "Back to top"; and pressing Back while a refreshed page was still starting lost the visitor's place. The button "Visit paulmnisi.com" opens Paul's live site, whose wording matches the version the case study describes.

**31 December 2026, the package with DigitFMS first:** DigitFMS now opens the Work page, above the filters, and leads the home page; Paul Mnisi's website comes second and the short film third on the Work page, with the rest in the order they had. With a filter on, DigitFMS stays at the top; it is counted when it matches the filter, and is not repeated in the list. On Apache with PHP 8.3, all 32 pages in the sitemap and the 1,139 links, images, films and captions on them answered; 494 links were clicked at desktop and phone size and each opened its page; and every button, disclosure and form choice on the 32 pages and the "not found" page was pressed with a mouse at both sizes (307 presses), each doing something and none covered or failing. Two are switched off on purpose: the Confidential filter, which has no work yet, and "Send request" on Contact until the page has started (about 0.2 seconds on a desktop, under a second on a slowed-down phone). The one-page Artifact edition passed the same button check. No differences between the two form servers in 68 cases; 30 of 30 browser tests passed on the package, with 154 browser tests, 6 tests of the one-page Artifact edition and 136 unit tests on the project.

**31 December 2026, the package with parallax:** project and gallery pictures now move a little slower than the page as they come onto the screen and leave it. In between they rest exactly as framed: nothing is cropped or enlarged, so logos and faces stay whole. Films, storyboards and text never move, and with "reduce motion" switched on nothing does. On a phone slowed down four times, scrolling the Work page drew every frame on time, as before. An independent review of the Work page and of every button and form found faults, now corrected. A playing film plays on when a filter is pressed; refreshing a filtered Work page keeps the visitor's place; "Clear filters" keeps the keyboard focus; the filters are hidden when JavaScript is off. The "Consent" and "Services" links in the forms' error boxes lead to the control itself; after a failed send the focus stays on the button; an error about an organisation goes when "individual or founder" is ticked; a refused "Copy" says so. At 200% text nothing runs off a 390-pixel phone screen. The pages for online scheduling, not in use yet, had four faults of the same kind, also corrected. On Apache with PHP 8.3: 1,139 links, images, films and captions answered; 494 links clicked and 306 buttons and choices pressed at desktop and phone size without a fault; no differences between the two form servers in 68 cases; 30 of 30 browser tests on the package, with 172 browser tests, 6 tests of the one-page Artifact edition and 137 unit tests on the project. The outgoing links (paulmnisi.com, YouTube, Wikipedia and the archived review) were opened and work.

**31 December 2026, the package with parallax on the text too:** text now moves a little faster than the page as it comes up from the lower edge and as it leaves under the header, so it seems to lie in front of the pictures. In the middle of the screen, where it is read, it stands still, exactly where it stood before (none of 5,031 words compared has moved). Lines part a little at the edges and never cross. Films, storyboards, forms, buttons outside a text block, the header and the footer stay still, and with "reduce motion" switched on, or on paper, nothing moves. An independent review found twelve faults in the first version, all corrected; the spacing of every moving line on all 32 pages and in the one-page edition is now tested at five screen sizes. It was also tested in Firefox and in WebKit, the engine of Safari, with `playwright.engines.config.ts`. Firefox does it with a small script; the one-page edition has none, so it stands still there. On a phone slowed down four times, Chrome's engine drew every frame on time, as before. WebKit, tested without a graphics chip, drew the home page and the Work page more slowly than before (about 36 and 56 frames a second at phone size, where it was about 42 and 60); no iPhone or Mac was at hand to measure. On Apache with PHP 8.3: 1,139 links, images, films and captions answered; 496 links clicked and 304 buttons and choices pressed at desktop and phone size without a fault; no differences between the two form servers in 68 cases; 30 of 30 browser tests on the package, with 191 browser tests, 6 tests of the one-page Artifact edition and 139 unit tests on the project.

**31 December 2026, the corrected package (this replaces the one above):** a review of the whole site found 33 errors, all corrected, and a second, independent review of the corrections found ten more points, also corrected. The ones a visitor could meet:

- **Printing:** blocks not yet scrolled into view printed blank, and the header and "Skip to content" were printed over the text of every sheet.
- **Storyboards full screen:** they opened smaller than in the page and could not be enlarged on a phone. They now open larger at every window size, scroll where the screen is low, and can be enlarged with two fingers.
- **Forms:** the call request kept nothing if the visitor read the privacy notice and came back; a text that reached its limit was cut without a word; phone numbers that start with a bracket were refused; a consent error stayed after the box was ticked. On the page for managing a booking, a lost connection was reported as "Booking not found".
- **Services menu:** in a low window its last services could not be reached.
- **Hero:** with a larger text size set in the browser, the copy ran past its dark wash.
- **Without JavaScript**, buttons that need it are no longer shown. **In contrast themes**, the main buttons keep an outline and the name in the logo can be read.
- **Wording:** "AI solutions" and "3D & motion" keep their capitals; an internal reminder ("To be checked against the final mix") is gone from five film scripts; the Contact and Book a call pages no longer promise a choice of times while online scheduling is not connected. Two sentences in the privacy and cookie notices now match what the site does (approved by the owner on 1 January 2027).
- **One-page edition:** the film leaves full screen at its end and the silent loop starts again, services and articles are headings, the focus frame in the menu is whole, and very large text stays on the screen.
- **Sitemap dates** now move only when a page's words, links or pictures change. The date on 13 pages is that of this correction.

Apart from the corrected sentences, nothing has moved: 5,031 pieces of text and 1,542 elements stand where they stood on three screen sizes. On Apache with PHP 8.3: 1,139 links, images, films and captions answered; 496 links clicked and 306 buttons and choices pressed at desktop and phone size without a fault; no differences between the two form servers in 70 cases; 30 of 30 browser tests on the package, with 216 browser tests, 6 tests of the one-page Artifact edition and 161 unit tests on the project. The moving text, the forms, the image viewer and the one-page edition were also tested in Firefox and in WebKit, the engine of Safari; printing only in Chromium. No iPhone or Mac was at hand.

**31 December 2026, the package with pictures that arrive on a phone (this replaces the one above):** on an iPhone, the one-page Artifact edition showed an empty box where the DigitFMS storyboard belongs. Its pictures were asked for only once they were on the screen, while seven films were already using the line.

- **One-page Artifact edition:** pictures and film covers are asked for ahead of the visitor, nearest first, and again when one fails or gets no answer. One that is on its way is never given up. Until it arrives, a soft preview stands in its place. The films ask for nothing until a visitor stops at them or plays them, except the opening film.
- **Website:** a picture, the opening picture and a film cover that fail are asked for again; before, one dropped request left an empty place until the page was reloaded. Each new try has an address of its own (`?again=1`), because a browser may remember that the first one failed. "Image unavailable" now appears only after three tries, and the picture still returns when the connection does.
- **Offline file:** its pictures no longer wait for the visitor, as they are already in the file.
- **In Safari:** its own round start button no longer lies behind "Play film", a film's cover stays until the film has something to show, and a new page's heading no longer gets a gold frame after a tap.
- **On phones:** the symbol in the messages after sending a form has its full size, "Clear filters" on the Work page stays on one line, and a quick swipe in the image viewer counts on a slow phone too. On Android, a storyboard opened on its own can be swiped away like the other pictures.
- **By keyboard in Firefox:** the short film is no longer a stop that does nothing before it has started.

At 15 KB/s, a very weak signal, the DigitFMS storyboard now appears in the Artifact edition after about 8 seconds; the browsers' own way took 19. No words or links changed. After a stretch without any connection, everything on the screen was back within about a minute, and at once when the phone reports that it is online again. Tested in Chromium, Firefox and WebKit, the engine of Safari, but not on a real iPhone. On Apache with PHP 8.3 this package passed the same checks as the one above, with 221 browser tests, 11 tests of the one-page Artifact edition and 161 unit tests on the project.

**1 January 2027, the package with the approved legal pages and the corrections of a full review (this replaces the one above).** What a visitor can notice:

- **Legal pages:** the owner approved the two sentences corrected on 31 December, so the privacy and cookie notices say "Last reviewed 1 January 2027".
- **Phone menu:** after a link in the menu, opened soon after the home page, the menu could stay open and cover the new page, which then did not respond. It closes now.
- **Home page film:** when the film cannot be loaded, the picture stays and the Play button that did nothing is gone.
- **Back:** it returns to the place that was left also when that place was reached while the page was still getting ready.
- **Wording:** the site no longer says that meeting or booking times are "shown" (Home, Studio, Approach): the studio proposes a time by email. The brief says that a budget range can be given when we talk. The footer reads "© 2026–2027", and takes the year of the build from now on.
- **Without JavaScript:** the page for changing a booking says what is needed instead of "Loading" for ever.

What a visitor does not see: the studio's internal notes on permissions are no longer in the site's files (a script anyone could open held them), and a build stops if they ever return; the "not found" page no longer gives an address of its own; the form handler accepts a stray space around an address in its settings and writes the cause in its log when it cannot send email. The sitemap gives a new date to the five pages whose text changed: Home, Studio, Approach, Privacy and Cookies.

On Apache with PHP 8.3, unpacked from the zip itself: all 1,139 links, pictures, films and captions answered; 496 links were clicked and 310 buttons and choices pressed without a fault, on a desktop and a phone screen; both form handlers agreed on all 71 cases; and 30 of 30 browser tests passed. On the project: 224 browser tests, 11 tests of the one-page Artifact edition and 170 unit tests. Not yet run against the live site: that follows the owner's upload.

**2 January 2027, the package with the corrections of two further reviews (this replaces the one above).** What a visitor can notice:

- **Forms:** a field that has been put right no longer says it is wrong, and the list of faults at the top waits for the next Send. Long links in an answer wrap on a small phone. Back from a sent brief opens the first step at its top, however often Back is pressed.
- **On paper:** every page prints in dark ink on white, also from a device set to more contrast or to less transparency. FAQ answers, a film's script and every other closed section are printed in full. Film covers are printed, without the buttons and the player bar that do nothing on paper.
- **Back** to a section of an article opens the place that was left.
- **Keyboard:** Enter on the Services link of the page already open keeps the keyboard on the Services button. In a very low window (a page enlarged four times) the picture viewer still shows the picture, its arrow keys go on working from one picture to the next, and its line about swipes appears only where a swipe works.
- **Contrast themes** (Windows) show which filter is chosen.
- **A page that cannot load** says so in the tab's title and to screen readers, and gives the title back when the visitor leaves it.

What a visitor does not see: a badly typed mail setting no longer stops the form handler; the fingerprints it keeps for its spam limits are deleted once their ten minutes have passed, and a sender's count can no longer be lost when several requests arrive at the same moment (8 enquiries and 4 sweeps at once, 300 times over: never more than the limit accepted, where the first version of this change let up to 6 through). On a server of its own (section 8) the site gives each page one address (no "/index", "/404.html" or "%2f" twins), serves no build files, answers 304 for a copy the visitor already has and sends "www." to the bare domain; Caddy keeps no access log and leaves visitors' addresses out of its error lines, as the privacy notice says. A studio note on where the brand artwork came from is no longer among the site's files (it held nothing private); it is kept in `docs/BRAND_ARTWORK_PROVENANCE.md`.

**Servers:** the package is for Hostinger web hosting (LiteSpeed) and for Apache. It is not for OpenLiteSpeed, which some VPS control panels install: that server applies its own folder redirects unpredictably, so a page address asked for with a trailing slash can start redirecting in a circle. On a VPS, use the Docker setup in section 8.

## Before going live

- Confirm the privacy notice's "Where it goes" section (Hostinger, United Kingdom), with the other items it marks "to be confirmed".
- Only on a VPS or as a Node.js app (sections 8 and 10): set up Resend so enquiries are emailed to you (section 7). On web hosting the form handler already emails them (section 13); it needs only the sender mailbox from step 3 of its Upload list.
- After going live, check a page on your phone, send a test enquiry, and confirm the certificate in the browser's address bar.
