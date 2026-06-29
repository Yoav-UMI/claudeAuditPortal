# Claude Audit Portal

A self-hosted Docker application for auditing Claude API usage across your organization.
Provides an admin dashboard with full prompt/response logging, classification, and Entra ID SSO.

---

## What it does

- **Proxy**: All Claude API calls from users route through this server before reaching Anthropic
- **Classification**: Every prompt is automatically labeled `normal`, `important`, or `suspicious`
- **Blocking**: Suspicious prompts are blocked and logged — never reach Claude
- **Admin dashboard**: Table view with filtering, search, pagination, and CSV export
- **Access control**: Azure Entra ID SSO — only designated admins can access the portal

---

## Architecture

```
User app  →  POST /v1/messages  →  [Classify]  →  Anthropic API
                                       ↓
                                   SQLite log
                                       ↓
                              Admin dashboard (browser)
                              GET /api/admin/logs
```

---

## Quick start

### 1. Azure App Registration

In Azure Portal → App Registrations → New registration:

- **Name**: Claude Audit Portal
- **Redirect URI**: `https://your-server:3000` (Single-page application)
- **Expose an API**: Add scope `access_as_user`, App ID URI `api://<CLIENT_ID>`
- **API Permissions**: Microsoft Graph → `openid`, `profile`, `email`

Note your **Tenant ID** and **Client ID**.

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env with your values
```

Required variables:

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Your Anthropic API key |
| `AZURE_TENANT_ID` | Your Entra ID tenant ID |
| `AZURE_CLIENT_ID` | App Registration client ID |
| `ADMIN_EMAILS` | Comma-separated admin email addresses |

### 3. Build and run

```bash
docker compose up -d
```

The portal is available at `http://your-server:3000`.

### 4. Point users at the proxy

Users (or your internal tooling) should call:
```
POST http://your-server:3000/v1/messages
Authorization: Bearer <entra-access-token>
```

Instead of calling Anthropic directly. The request/response format is identical to the Anthropic API.

---

## Admin portal features

### Logs tab
- Full table: date/time, user, label, model, prompt (truncated), response (truncated), token counts
- Click any row to open a detail drawer with full prompt and response text
- Filter by: label, user email, search text, date range, blocked status
- Export filtered results to CSV

### Statistics tab
- Summary counts: total, normal, important, suspicious, blocked, today
- Top users (last 7 days)
- Daily volume with suspicious count (last 30 days)

### Admin users tab
- Add or remove admin access by email
- Changes take effect immediately

---

## Classification rules

| Label | Trigger |
|---|---|
| `suspicious` | Jailbreak attempts, policy bypass, malware creation, credential extraction, data exfiltration patterns |
| `important` | Salary/financial data, contracts/legal, PII/GDPR, mergers/strategy, credentials, customer data |
| `normal` | Everything else |

Suspicious prompts are **blocked** and never forwarded to Anthropic.
To customize patterns, edit `backend/proxy.js` — `SUSPICIOUS_PATTERNS` and `IMPORTANT_PATTERNS`.

---

## Data storage

Logs are stored in SQLite at `/data/audit.db` inside the container, mounted as a named Docker volume `audit_data`. To back up:

```bash
docker run --rm -v claude-audit-portal_audit_data:/data -v $(pwd):/backup \
  alpine cp /data/audit.db /backup/audit-backup-$(date +%Y%m%d).db
```

---

## Development mode (no Entra required)

```bash
NODE_ENV=development
DEV_BYPASS_AUTH=true
DEV_USER_EMAIL=dev@yourcompany.com
DEV_USER_NAME=Dev User
```

Then run: `cd backend && npm install && node server.js`

---

## Security notes

- Never expose port 3000 directly to the internet — put it behind a reverse proxy (nginx/Caddy) with TLS
- Rotate `ANTHROPIC_API_KEY` immediately if the container is compromised
- Audit logs contain full prompt and response text — treat the `/data` volume as sensitive
- The `ADMIN_EMAILS` seed runs once on startup; use the admin UI for subsequent changes
