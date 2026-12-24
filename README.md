# UWAIS Foundation

The mosque's website: today's prayer and Jama’ah times under a sky that follows the sun, a monthly timetable, a screen for the TV in the hall, and an admin page where the times are added and changed from Excel or CSV files. It can be installed as an app and works without a connection.

| Page | What it is |
| --- | --- |
| `/` | Today: countdown to the next Jama’ah, all times, Jumu’ah, changes this week, announcements |
| `/timetable` | A month at a time, with the days on which Jama’ah times change. Prints as a calendar for the wall, on one sheet of A4 |
| `/ramadan` | All of Ramadan on one page, with the end of Suhoor and Iftar first. Prints on one sheet of A4 too |
| `/tv` | The wall screen. Open it on the TV and leave it |
| `/admin` | Import and change times, write announcements, edit the mosque's details |

## Rules the mosque set

- The countdown is to the **Jama’ah** of each prayer, always with seconds. Only Maghrib counts down to its Athan first, and then to its Jama’ah.
- On Fridays Jumu’ah takes the place of Dhuhr. On every other day the TV also shows the next Jumu’ah among the times: as a seventh column on a wide screen, and under the others on an upright one.
- The line along the bottom of the TV is only there when there is something to tell: an announcement, or a Jama’ah time that changes in the coming week.
- When a Jama’ah starts, the TV asks for phones to be silenced for 2 minutes. The length can be changed on the admin page.
- Everything is in English.
- The name is UWAIS Foundation, and the spellings people see are Jama’ah and Athan. Spreadsheets can spell them any way.

## Setting up the TV

Open `/tv` in the TV's browser, move the pointer and press **Full screen**. The page stays there through new versions of the site, corrects a TV clock that is wrong, and goes on without the internet once it has been opened. Full screen ends when the TV is switched off, because browsers only allow it after a press. A screen that should start by itself needs its own kiosk mode, set to open `/tv`.

## How it works

One Cloudflare Worker (`src/worker`, Hono) serves everything. It writes the times into each page before sending it, so pages show the right thing at once and work without JavaScript. Times, announcements and details are kept in a D1 database (`migrations`). The pages' own code is plain TypeScript (`src/client`), and what both sides need is in `src/shared`.

- **Times** are minutes after midnight on the UK clock. Pages and TVs show UK time whatever their own clock or time zone says.
- **The sky** is drawn from the sun's height, worked out in `src/shared/sun.ts` and fitted to each day's own sunrise and Maghrib. It is only a picture: no time shown to anyone is calculated. The sun comes up behind the hills near the left edge at sunrise and is gone near the right edge at Maghrib. Its arc (`src/shared/path.ts`) is never drawn. It is as big as the day is long: low in winter, and up to the words in summer.
- **What passes through the sky** on Today is in `src/client/alive.ts`: shooting stars at night, and birds or a plane by day, never both at once. Something passes soon after the page opens, and then at random. Around Maghrib from October to March the birds are starlings. In the twilight only planes pass. It all stays clear of the words. The TV has none of it, and it stands still for anyone whose device asks for less motion.
- **The month** (`src/shared/month.ts`) has a pale lane for each prayer’s Jama’ah times. It runs straight down the month and stops only where times are missing. The first new time is gold, and nothing else marks a change. Each prayer is compared with the last time it was held, so Jumu’ah with the last Jumu’ah. Maghrib moves every day, so it is never marked as new. A Jama’ah that goes on moving along with the beginning of its prayer, as Fajr’s does in Ramadan, isn’t new either: only when that starts and when it ends, and when the clocks change in between. The home page and the TV say of its first day that it changes daily from there. The new times are also listed above the table, in a box that starts closed and is the same on phones and computers. It has a column only for the prayers that get a new time in that month. The page is light from sunrise to Maghrib and dark at night.
- **The printed month** (`src/client/paper.ts`, `src/client/styles/paper.css`) is a sheet of its own, not the page on paper. The page keeps it ready and shows it only to the printer. It is drawn in millimetres: the picture on top shows the sun’s path on every day of that month, and the rows share the height that is left. A month with few days gets larger rows and a larger picture. Its classes start with `p-`, because `site.css` is there too.
- **Ramadan** (`src/shared/ramadan.ts`, `src/client/ramadan-paper.ts`) has its own calendar in the row of months: the one that is on or comes next. Next year’s opens on 1 December, like its months. Until then it is the last one, as long as the site still has all its days, which is about two months. Its first day is calculated with the Umm al-Qura calendar, and the office can choose the day before or after it on the admin page. The Hijri date has a setting of its own, because the moon can also move the month after Ramadan. All times come from the timetable, like everywhere else: Suhoor ends when Fajr begins, and Iftar is when Maghrib begins. So a day that joins Ramadan has to be given its Jama’ah times there. The moon decides on the 29th evening whether there is a 30th. That day is marked “or Eid”, and its Jama’ah times are left out until its Fajr and Maghrib in the timetable go on like the 28th’s.
- **Spreadsheets** are read in the browser by `src/shared/sheet.ts`, which copes with most layouts, and checked by `src/shared/check.ts` both there and on the server.
- **Sharing** has a button at the top of Today, the months and Ramadan, on touch screens only (`src/client/share.ts`). It opens the phone’s own share menu with the page’s address, and a month’s address names that month. In browsers without a share menu it copies the address.
- **The logo** is `public/logo.svg`. After changing it, run `node scripts/make-icons.ts` to draw the app icons and the link preview again.
- **The TV page** has to run on browsers as old as Chromium 68, so `tv.ts`, `tv.css` and the code they share avoid newer features.
- **Signing in** to `/admin` is done by Cloudflare Access. The Worker checks its token as well (`src/worker/access.ts`). The dev server skips this, and no build does, whatever its settings.

## Working on it

You need Node 22.19 or later.

```sh
npm install
npm run dev                                         # http://localhost:5173
npm run load -- seed/2026-12.csv seed/2027.csv      # times for the local database
npm test                                            # unit and server tests
npm run e2e                                         # browser tests, against the dev server
npm run build                                       # type checks and builds
```

`npm run load` takes any CSV or Excel timetable, checks it, and shows what it would change with `--dry-run`. With `--remote` it changes the real database, which needs `CLOUDFLARE_API_TOKEN`. Use the admin page for everyday changes.

`npm run make-year -- 2028 2028.csv` makes the timetable of another year, as a file for the admin page. The beginnings are those of the same dates in `seed/2027.csv`, moved to that year’s clock changes. The Jama’ah times follow the mosque’s rules, which are in `scripts/timetable-rules.ts`. A test checks that the rules give every year in `seed/` back exactly, so after a change of the rules make all of those files again. A correction by hand doesn’t belong there, but on the admin page.

`npm run year-files -- 2028` makes two spreadsheets of `seed/2028.csv` in `calendar/`: `Prayer timetable 2028.xlsx`, laid out like the mosque’s own file, and `timetable-2028-both.xlsx`, the mosque’s import template for other systems. Git leaves that folder out.

## Every December

Visitors can turn to next year from 1 December. That happens by itself, also on screens that are already open, and the TV goes on into January by itself too. The times have to be in the database by then, so each year is made two years ahead. On 1 December 2027 it is 2029’s turn:

1. Look at next January on the timetable page. If it isn’t there, the times of next year are missing from the database.
2. `npm run make-year -- 2029 seed/2029.csv` says when Ramadan is, and which times are worth a look. Check the clock changes on [gov.uk](https://www.gov.uk/when-do-the-clocks-change).
3. `npm run year-files -- 2029` makes the spreadsheets.
4. `npm test`, and a pull request with the new file in `seed/`.
5. Import `Prayer timetable 2029.xlsx` on the admin page, or `npm run load -- --remote seed/2029.csv`. The admin page then says that times are in place until 31 December 2029. Visitors can’t turn to them before December 2028, and until then they can be corrected like any other times.

A year that is in the database already is never made again, because the mosque may have corrected it on the admin page.

## Going live

A push to `main` runs `.github/workflows/deploy.yml`, which runs all the tests, the browser tests too, updates the database's tables and deploys. Pull requests run the same tests. The database never loses times to a deploy.
