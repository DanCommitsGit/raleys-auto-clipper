# Raley's Auto Clipper

Clips the digital offers and coupons on your Raley's account. Log in once, then run it on a schedule without a browser window. It can also email you the result of each run.

## Requirements

- Node.js 22.12 or later.

## Installation

```sh
git clone https://github.com/DanCommitsGit/raleys-auto-clipper.git
cd raleys-auto-clipper
npm install
```

## Usage

### 1. Add your account details

Copy `.env.example` to `.env` and fill in `RALEYS_EMAIL` and `RALEYS_PASSWORD`.

To get results by email, replace the example `SMTP_` and `ALERT_` values with your own. Otherwise, delete those lines. Set `EMAIL_ON_SUCCESS=false` to get email only for failed runs.

### 2. Log in

```sh
node index.js --headless false --loadCookies --saveCookies
```

1. In the browser window, click **Log In**, then **With Password**.
2. The script fills in your email and password.
3. Solve the CAPTCHA if one appears, and submit the form.
4. The window closes once you're signed in.

The script then clips your offers.

### 3. Run it again later

```sh
node index.js --loadCookies --saveCookies
```

If this run fails because your login expired, repeat step 2.

## Helper scripts

### Windows

```powershell
# log in
.\autoclipper.ps1 login

# clip offers
.\autoclipper.ps1
```

The script expects Node.js at `C:\Program Files\nodejs\node.exe`. To schedule it with Task Scheduler, set the task's "Start in" folder to the project folder.

### Linux, with several accounts

For an account called `alex`, put its settings in `.env.alex`, then log in once:

```sh
bash run.sh alex --headless false
```

After that, run or schedule:

```sh
bash run.sh alex
```

## Options

Add these to the command, or set them in `.env`.

| Option | `.env` setting | Default | What it does |
|---|---|---|---|
| `--minStartDelay`, `--maxStartDelay` | `MIN_START_DELAY`, `MAX_START_DELAY` | `0`, `0` | Range for a random wait before starting, in milliseconds. |
| `--minRequestDelay`, `--maxRequestDelay` | `MIN_REQUEST_DELAY`, `MAX_REQUEST_DELAY` | `1000`, `5000` | Range for a random wait between offers, in milliseconds. |
| `--asyncClipping` | `ASYNC_CLIPPING` | `false` | Clips faster by not waiting between offers. |
| `--cookiesFile` | `COOKIES_FILE` | `./cookies.json` | Where your login is saved. |

## Troubleshooting

- If the browser login reports that Chrome is missing, run `npx puppeteer browsers install chrome`.
- If the browser login fails, look in the `debug/` folder for a screenshot and error details.

## Keep your account safe

Your `.env` files, cookie files and `debug/` folder give access to your account or contain its details. Don't share or commit them.

---

This is an unofficial project, not affiliated with Raley's.
