# Production deployment — Заң Қызметі

Target URL: `https://api.nzastana.kz`. This deployment is separate from the existing `nzastana.kz` website.

## Required hosting

Use a Linux VPS/VDS with SSH and permission to run Docker Engine + Docker Compose. Ordinary shared hosting is not suitable for this Docker-based long-running Node.js API. Confirm the VPS OS, RAM, disk, IPv4 address and backup options with the provider before ordering.

For the first controlled pilot, plan for at least 2 vCPU, 4 GB RAM and 40 GB SSD/NVMe, then monitor and resize based on real load. This is a starting estimate, not a performance guarantee.

## DNS and network

1. Keep the existing `nzastana.kz` website records unchanged.
2. Add an A record: `api.nzastana.kz` → the VPS public IPv4 address.
3. Do not add an AAAA record unless IPv6 is configured and reachable on the VPS.
4. Allow inbound TCP ports 22 (preferably restricted to administrator IPs), 80 and 443. Do not expose PostgreSQL port 5432 or API port 8080 publicly.
5. Caddy obtains and renews the HTTPS certificate automatically after DNS points to the server and ports 80/443 are reachable.

## Configure secrets

On the VPS, clone this repository and copy the environment template:

```bash
cp deploy/.env.production.example deploy/.env.production
```

Edit `deploy/.env.production` on the server only. Replace POSTGRES_PASSWORD and JWT_SECRET with unique random secrets (JWT_SECRET at least 64 random characters). Set TLS_EMAIL to an address you control. Set ADMIN_FULL_NAME, ADMIN_PHONE and ADMIN_PASSWORD for the initial administrator; use a unique password of at least 16 characters. Restrict file permissions:

```bash
chmod 600 deploy/.env.production
```

Never upload this file to GitHub or send secrets in chat.

## Start

From the repository root:

```bash
docker compose --env-file deploy/.env.production -f deploy/docker-compose.prod.yml up --build -d
```

Check services:

```bash
docker compose --env-file deploy/.env.production -f deploy/docker-compose.prod.yml ps
docker compose --env-file deploy/.env.production -f deploy/docker-compose.prod.yml logs --tail=100 api caddy
```

Health check: `https://api.nzastana.kz/api/health`

Admin panel: `https://api.nzastana.kz/admin/`

## Create the first administrator

After the API is healthy, run:

```bash
docker compose --env-file deploy/.env.production -f deploy/docker-compose.prod.yml exec api npm run admin:create
```

Then remove ADMIN_FULL_NAME, ADMIN_PHONE and ADMIN_PASSWORD from the VPS environment file and restart the API:

```bash
docker compose --env-file deploy/.env.production -f deploy/docker-compose.prod.yml up -d --force-recreate api
```

## Important before real client data

- Test the complete client → consultant → chamber complaint workflow with dummy accounts.
- Configure encrypted off-server database backups and test restoration.
- Set up VPS security updates, firewall, SSH-key login, monitoring and incident response.
- Review Kazakhstan personal-data requirements, privacy notice, consent wording, retention/deletion schedule and complaint-handling procedure with qualified counsel.
- Verify the source and update procedure for the state register. The current MVP stores administrator-recorded verification sources; it does not connect to a government registry API.
- Run an independent security review. Do not upload identity documents, client case files, payment data or privileged/confidential communications until secure document storage, access controls, retention and backup procedures have been implemented and reviewed.
- The present MVP does not include chat, payments, document upload, SMS verification, push notifications or eGov integration.

## Existing website

This setup only creates the `api` subdomain. Do not change the root domain's A/AAAA/CNAME or nameserver records as part of this deployment. If the existing website and email use Hoster.kz, preserve their current DNS records.
