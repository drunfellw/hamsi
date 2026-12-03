# Deploying Hamsi on a server

> For whoever runs Hamsi for the team. About 20 minutes on a fresh Linux server.
> Afterwards everyone uses Hamsi from their own browser, and runs Claude Code on their own computer.

Hamsi is one Node.js process with a PostgreSQL database. It serves the web app and the API on one port;
project docs and keys stay in a data folder. The usual setup is **systemd** to keep it running, **nginx**
in front for HTTPS, and a nightly `hamsi backup`. A [Docker](#docker) setup is at the end.

## Before you start

- A Linux server (Debian, Ubuntu, RHEL, …) with a DNS name, e.g. `hamsi.example.com`.
- **Node.js 22.13 or newer.** Check with `node --version`.
- **PostgreSQL 12 or newer**, on this server or another one, with an empty database for Hamsi (below).
- nginx and a TLS certificate (certbot works well).
- Optional: an SMTP account for email (Microsoft 365, Google Workspace, or an internal relay).

An empty database and a user that owns it, run once as a PostgreSQL admin (`sudo -u postgres psql`):

```sql
CREATE USER hamsi WITH PASSWORD 'choose-a-long-one';
CREATE DATABASE hamsi OWNER hamsi;
```

On another server, PostgreSQL must listen on the network (`listen_addresses`) and let this server in
(`pg_hba.conf`). Hamsi creates its tables at the first start.

**Coming from an older Hamsi?** Copy its data folder, `hamsi.db` included, to `/var/lib/hamsi`. On the first
start with the empty database, Hamsi brings everything over and renames the file to `hamsi.db.imported`.

## 1. Install the files

Create a system user and copy Hamsi to `/opt/hamsi`:

```bash
sudo useradd --system --home-dir /var/lib/hamsi --shell /usr/sbin/nologin hamsi
```

```bash
sudo mkdir -p /opt/hamsi /etc/hamsi
```

```bash
sudo cp -r bin src web package.json package-lock.json /opt/hamsi/
```

```bash
cd /opt/hamsi && sudo npm ci --omit=dev
```

The data folder (`/var/lib/hamsi`) is created by systemd in the next step, owned by `hamsi`.

## 2. Configure and start the service

```bash
sudo cp deploy/hamsi.env.example /etc/hamsi/hamsi.env
```

```bash
sudo chown root:hamsi /etc/hamsi/hamsi.env && sudo chmod 640 /etc/hamsi/hamsi.env
```

```bash
sudoedit /etc/hamsi/hamsi.env
```

Set at least `DATABASE_URL` (the database above), `HAMSI_BASE_URL` (the address people will open) and
`TZ` (your team's time zone; days, weeks, report times and archive dates use it). Keep
`HAMSI_HOST=127.0.0.1` and `HAMSI_TRUST_PROXY=1`, because nginx will sit in front. On a server the
database goes here: the service may not write a `.env` of its own, so the setup screen's database step
is for trying Hamsi on your own computer.

```bash
sudo cp deploy/hamsi.service /etc/systemd/system/
```

```bash
sudo systemctl daemon-reload
```

```bash
sudo systemctl enable --now hamsi
```

```bash
sudo journalctl -u hamsi -n 20
```

The log shows the address and the **setup code** for the first admin. It is also in
`/var/lib/hamsi/setup-code.txt`. If you prefer, set the `HAMSI_ADMIN_*` variables in `hamsi.env` to
create the admin at the first start instead. Remove the password line afterwards.

## 3. Put nginx in front

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/hamsi
```

Edit `server_name` and the certificate paths, then enable the site:

```bash
sudo ln -s /etc/nginx/sites-available/hamsi /etc/nginx/sites-enabled/
```

```bash
sudo nginx -t
```

```bash
sudo systemctl reload nginx
```

With certbot, `sudo certbot --nginx -d hamsi.example.com` fills in the certificate lines for you.

Two details in the config matter:

- `/api/events` carries live updates (Server-Sent Events). It must not be buffered, and it stays open for a long time.
- `Host` and `X-Forwarded-*` are passed through, so Hamsi knows its public address, uses `Secure` cookies and accepts the browser's same-origin requests.

## 4. First sign-in and settings

Open `https://hamsi.example.com`, enter the setup code and create the admin account. Then open the
**Admin panel** (top right) and, under **Settings**:

| Setting               | What to set                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------- |
| **Site → Public URL** | `https://hamsi.example.com`, if you did not set `HAMSI_BASE_URL`. Email links need it.      |
| **Email → SMTP**      | Host, port, security, user and password. Press **Send test email**. See the examples below. |
| **Models**            | The models people can pick. The ID goes into `claude --model`. The radio marks the default. |
| **Approvals**         | Who may approve work in Review: the assignee or an admin (default), admins only, or anyone. |
| **Prompt budget**     | Limits that keep each Claude session focused, plus team rules added to every prompt.        |
| **Reports**           | A daily or weekly email of who completed what, and at which hour (server time).             |
| **Archive**           | Clear archived tasks older than N days automatically (they still count in reports).         |

Common SMTP settings:

| Provider         | Host                 | Port / security              | Notes                                                             |
| ---------------- | -------------------- | ---------------------------- | ----------------------------------------------------------------- |
| Microsoft 365    | `smtp.office365.com` | 587 · STARTTLS               | The mailbox needs "Authenticated SMTP" enabled.                   |
| Google Workspace | `smtp.gmail.com`     | 587 · STARTTLS               | Use an app password.                                              |
| Internal relay   | your relay           | 25 · None, or 587 · STARTTLS | Tick "Accept self-signed certificates" only for internal servers. |

The SMTP password is stored encrypted with `secret.key` in the data folder.

**Projects → New project** creates a project. On a server the code usually lives on the team's own
computers, so write its git address as the code folder, and Hamsi keeps the project's docs in its data
folder. If the server has a checkout of the code (say `/srv/repos/shop`), write that path: Hamsi then uses
its `docs`, `Docs` or `DOCS` folder. The service may only write to `/var/lib/hamsi`, so allow that folder
too, then restart:

```bash
sudo systemctl edit hamsi
```

```ini
[Service]
ReadWritePaths=/srv/repos/shop/docs
```

## 5. Add the team

**Admin panel → Users → Register user**: name, username and email. Choose how they sign in:

- **Email an invite** (when email and the public URL are set up): they get a link to choose a password.
- **Give them a link**: Hamsi shows a one-time link (valid for 3 days) for you to send yourself.
- **Set a password**: you pick one and tell them privately. They can change it in their profile.

Each person also needs [Claude Code](https://docs.anthropic.com/en/docs/claude-code) on their own
computer, signed in once. The optional `/hamsi` command is set up per person under **Profile**. The
[user guide](guide.md) walks them through it.

## Backups

The data is in PostgreSQL and in the data folder. `hamsi backup` copies both: the database as JSON, read
at one moment, plus the project docs and `secret.key`. It is safe while Hamsi runs:

```bash
sudo -u hamsi node /opt/hamsi/bin/hamsi.js backup /var/backups/hamsi --env /etc/hamsi/hamsi.env
```

To run it every night at 02:30, add this to root's crontab (`sudo crontab -e`), after creating
`/var/backups/hamsi` owned by `hamsi`:

```
30 2 * * * runuser -u hamsi -- /usr/bin/node /opt/hamsi/bin/hamsi.js backup /var/backups/hamsi --env /etc/hamsi/hamsi.env
```

Each run creates a `hamsi-backup-YYYYMMDD-HHMM` folder. Remove old ones as you see fit. If your PostgreSQL
is already backed up (`pg_dump` or your IT team's tools), keep doing that too.

**To restore** into an empty database: point `DATABASE_URL` at it, then run
`sudo -u hamsi node /opt/hamsi/bin/hamsi.js restore /var/backups/hamsi/hamsi-backup-… --env /etc/hamsi/hamsi.env`.
It copies the docs and the key into the data folder when that folder has none.

## Upgrades

1. Run a backup.
2. `sudo systemctl stop hamsi`
3. Replace `/opt/hamsi/bin`, `src`, `web`, `package.json` and `package-lock.json` with the new version, then run `npm ci --omit=dev` in `/opt/hamsi`. Do not touch the data folder.
4. `sudo systemctl start hamsi`. Database changes are applied automatically at start.

## Docker

```bash
docker build -t hamsi .
```

```bash
cp deploy/hamsi.env.example hamsi.env
```

In `hamsi.env`, **delete the `HAMSI_DATA_DIR` and `HAMSI_HOST` lines**. The image sets them for the
container (`/data`, all interfaces). With `127.0.0.1` the container could not be reached. Set
`DATABASE_URL`, `HAMSI_BASE_URL` and `TZ` as above. Inside the container `localhost` is the container
itself: write the database server's name or address.

```bash
docker run -d --name hamsi --restart unless-stopped -p 127.0.0.1:4747:4747 -v hamsi-data:/data -v /var/backups/hamsi:/backups --env-file hamsi.env hamsi
```

Put the same nginx config in front (`HAMSI_TRUST_PROXY=1` stays in `hamsi.env`). `docker logs hamsi`
shows the setup code. To back up into `/var/backups/hamsi` on the host:

```bash
docker exec hamsi node bin/hamsi.js backup /backups
```

The `/var/backups/hamsi` folder must be writable by the container's `node` user (uid 1000).

## Troubleshooting

| Symptom                                                          | Fix                                                                                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The top bar says **offline**, pages do not refresh by themselves | Live updates are blocked. Check the `/api/events` block in nginx (`proxy_buffering off`).                           |
| Saving anything fails with "Cross-origin request refused"        | nginx must pass `Host $http_host`, or set the public URL to the exact address people open.                          |
| Invitation or reset emails have no link                          | Set **Settings → Site → Public URL** (or `HAMSI_BASE_URL`). Until then Hamsi shows admins the link to send by hand. |
| "Port 4747 is already in use"                                    | Another program uses the port. Stop it, or set `HAMSI_PORT` (and update nginx).                                     |
| "Could not open the database at …"                               | Check `DATABASE_URL`, that PostgreSQL is running, and that `pg_hba.conf` lets this server in.                       |
| "This database already has tables that Hamsi did not create"     | Give Hamsi an empty database of its own (`CREATE DATABASE hamsi OWNER hamsi;`).                                     |
| "Hamsi needs Node.js 22.13 or newer"                             | Install a current Node.js, e.g. from your distribution or nodejs.org.                                               |
| Dates or report times are off by some hours                      | Set `TZ` in `hamsi.env` (e.g. `Europe/Istanbul`) and restart.                                                       |
| Forgot the admin password                                        | `sudo -u hamsi node /opt/hamsi/bin/hamsi.js admin reset-password <username> --env /etc/hamsi/hamsi.env`             |
