# Deploying Vakeel Bhai

One Ubuntu 24.04 VPS (200.97.182.103, which also has CloudPanel installed; this site is managed by hand,
not through CloudPanel) runs the website and the API. The database is MongoDB Atlas.

| Part | How |
|---|---|
| Website, client and advocate portals, `/admin` | Static files built by Vite, served by nginx from `/var/www/vakeelbhai/frontend/dist` |
| API (`/api`) and live updates (`/socket.io`) | Node 22 under pm2 (user `deploy`) on `127.0.0.1:5000`, proxied by nginx on the same domain |
| Mobile app | `https://vakeelbhai.com` (`mobile-app/src/api/config.ts`, `PROD_API_URL`; the app adds `/api`) |
| Database | MongoDB Atlas (a replica set, as the money code needs transactions) |
| HTTPS | Let's Encrypt via certbot (`--nginx`, auto-renew timer) |
| Uploaded files | `/var/www/vakeelbhai-uploads` (outside the code, owner `deploy`, mode 700), encrypted with `FILES_ENC_KEY` |

DNS: `A @ → 200.97.182.103` and `A www → 200.97.182.103`. There is no `api.` subdomain.

## Day-to-day: update the live site

```bash
ssh deploy@200.97.182.103
bash /var/www/vakeelbhai/deploy/deploy.sh
```

Works as root too (it re-runs itself as `deploy`). It fetches GitHub `main`, lists the incoming commits,
**scans them for hidden code** (see the top of `deploy.sh`; GitHub main once carried malware), asks
you to type `yes`, then installs, builds the website, reloads the API and waits for `/api/health`.
Run the backend tests (`cd backend && npm test`) before pushing.

Logs: `pm2 logs vakeelbhai-api` (also `/var/log/vakeelbhai/`). Status: `pm2 status`.

## Production settings that differ from a local `.env`

| Variable | Server value | Why |
|---|---|---|
| `NODE_ENV` | `production` | secure cookies, production checks |
| `PORT` | `5000` | nginx upstream |
| `TRUST_PROXY` | `1` | real client IPs behind nginx (rate limits) |
| `CORS_ORIGINS` | `https://vakeelbhai.com,https://www.vakeelbhai.com` | required in production |
| `UPLOAD_DIR` | `/var/www/vakeelbhai-uploads` | outside the code folder |
| `PAYMENT_PROVIDER` | `razorpay` (test keys) | sandbox is refused in production |
| `RAZORPAY_WEBHOOK_SECRET` | generated on the server | paste the same value into the Razorpay webhook |
| `ALLOW_DEV_PROVIDERS` | `true` **(temporary)** | keeps `SMS_PROVIDER=console` (OTPs in the pm2 log) and `CHALLAN_PROVIDER=sandbox` until the real providers are connected. Remove before launch |

`MONGODB_URI`, `JWT_ACCESS_SECRET`, `OTP_SECRET` and `FILES_ENC_KEY` are the same as in the local
`.env`. **Keep `FILES_ENC_KEY` in a password manager**: without it the advocate documents can never
be read again, and it must never change on a live server.

## Before real users

1. **SMS:** connect the SMS provider, set `SMS_PROVIDER`, remove `ALLOW_DEV_PROVIDERS`.
2. **e-Challan:** connect the real provider, or set `CHALLAN_PROVIDER=disabled`.
3. **Razorpay:** switch to live keys after a test-mode run (one payment, one failed payment, one refund).
   Webhook: `https://vakeelbhai.com/api/payments/webhook/razorpay`, events `payment.captured`,
   `order.paid`, `payment.failed`.
4. **Test data:** the Atlas DB still has the test users, orders and admin.
5. **Mobile app:** `RELEASE_USES_DEV_SERVER = false` in `mobile-app/src/api/config.ts` and
   `VB_ALLOW_HTTP=false` in `mobile-app/android/gradle.properties`, then build the signed AAB.

After editing `backend/.env`: `pm2 reload /var/www/vakeelbhai/deploy/ecosystem.config.cjs --update-env`.

## Setting up a server from scratch

As root on Ubuntu 24.04:

```bash
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
timedatectl set-timezone Asia/Kolkata
apt-get update && apt-get install -y curl git ca-certificates gnupg ufw fail2ban nginx certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs && npm i -g pm2
useradd -m -s /bin/bash -G sudo deploy && passwd deploy            # + ~deploy/.ssh/authorized_keys
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable   # CloudPanel also opens 8443
systemctl enable --now fail2ban
mkdir -p /var/www/vakeelbhai /var/www/vakeelbhai-uploads /var/log/vakeelbhai
chown deploy:deploy /var/www/vakeelbhai /var/www/vakeelbhai-uploads /var/log/vakeelbhai && chmod 700 /var/www/vakeelbhai-uploads
env PATH=$PATH:/usr/bin pm2 startup systemd -u deploy --hp /home/deploy
```

As `deploy`:

```bash
git clone https://github.com/devxankit/vakeelbhai.git /var/www/vakeelbhai
# upload backend/.env (chmod 600) with the values above, then:
cd /var/www/vakeelbhai/backend && npm ci --omit=dev
cd ../frontend && npm ci && npm run build
cd .. && pm2 start deploy/ecosystem.config.cjs && pm2 save
curl -s http://127.0.0.1:5000/api/health      # {"status":"ok","db":"up"}
```

nginx and HTTPS (as root, after the DNS records point at the server):

```bash
# 1. certificate first (certbot answers the challenge through nginx by itself)
certbot certonly --nginx -d vakeelbhai.com -d www.vakeelbhai.com -m vakeelbhai633@gmail.com --agree-tos -n
# 2. the site (already the final HTTPS version; certbot only renews the files it points at)
cp /var/www/vakeelbhai/deploy/nginx.conf /etc/nginx/sites-available/vakeelbhai.com
# CloudPanel's nginx loads only sites-enabled/*.conf; leave its default.conf (catch-all) in place
ln -sf /etc/nginx/sites-available/vakeelbhai.com /etc/nginx/sites-enabled/vakeelbhai.com.conf
nginx -t && systemctl reload nginx
systemctl list-timers | grep certbot     # auto-renew
```

After changing `deploy/nginx.conf`, copy it again the same way (deploy.sh does not touch nginx).

## Backups

Atlas takes the database backups (check the plan's backup settings). `deploy/backup.sh` can also
dump the DB and archive the uploads nightly (needs `mongodb-database-tools`); copy the archives off
the server.
