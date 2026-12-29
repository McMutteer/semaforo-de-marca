# Semáforo de marca

**Type the name of your business and see, in green, amber or red, whether it resembles trademarks already registered or applied for in Mexico, and why.**

Live app: _the public address goes here as soon as the app is deployed on AWS Amplify_

Built for the AWS *Amplify your Ideas* competition, category `#commercial-potential`.

![The result for a name that sounds like a registered mark](docs/screenshot.png)

## The problem

In Mexico a small business usually picks its name first and finds out years later, when it finally applies for the trademark or receives a letter, that somebody else already owns a name that sounds the same. IMPI (the Mexican trademark office) has a public search tool, but it is built for people who already know what a Nice class is and how to read a file. A taquería owner does not.

Semáforo de marca asks two things in plain words, *what is the name* and *what does the business do*, and answers with a traffic light:

- **Red**: a mark in your own class is very close.
- **Amber**: a mark in your class is somewhat close, or a very close one sits in a related class.
- **Green**: nothing close in what the index covers (which is not the same as "the name is free", and the page says so).

Under the light, every hit shows **why** it collides: both names cut into syllables, with the letters that sound the same painted red, the ones that are easily confused painted amber, and the rest faded.

## What is inside

| | |
|---|---|
| Index | 2,053,288 entries (one name in one class) for 1,358,618 distinct names, from 1,812,321 registrations (downloaded on 26 Dec 2026, the newest on the 29th) and 469,030 applications without a registration (29 Dec 2026), from IMPI's public search (Marcanet 2.0) |
| Where the search runs | In the visitor's browser, in a Web Worker. The only requests the page makes are for its own static files; the name typed is not part of any of them (a shareable link carries it after the `#`, which browsers do not send) |
| Speed | The largest class (35, 227,598 names) is prepared once in about a second and searched in 0.2 to 0.5 s; class 25 (clothing) is searched in under 0.1 s (Node.js 24 on the build machine, `tests/bench.bench.mts`). The page prints its own timing under every result |
| Hosting | AWS Amplify, static files only, on the free Basic plan |
| Dependencies at runtime | None. No framework in the browser, no analytics, no cookies, fonts self-hosted |

### How the comparison works

Everything is in [`src/lib`](src/lib), written from scratch and covered by tests.

1. **How it sounds** ([`phonetic.ts`](src/lib/phonetic.ts)). Each name is read the way a Mexican Spanish speaker would say it: `z`, `s` and soft `c` are one sound, `b` and `v` are one sound, `h` is silent, `qu` is `k`, `ll` is `y`, a digit is read as its word. The output is a string of one-character sound symbols that remembers which letters produced each sound, so the page can paint the exact letters that collide.
2. **How alike** ([`similarity.ts`](src/lib/similarity.ts)). A weighted edit distance over sounds, where swapping two sounds people confuse (`p`/`b`, `m`/`n`, `e`/`i`) costs less than swapping unrelated ones, and a plain edit distance over letters where two swapped neighbours count as one slip.
3. **What it carries inside** ([`engine.ts`](src/lib/engine.ts)). "Zurcir" against "Zurcir Denim" is flagged even though the names differ in length.
4. **What is common in each class** ([`classpack.ts`](src/lib/classpack.ts)). "Tacos" is in more than a thousand restaurant marks; sharing it says little. Each class counts its own words from the registry itself, and a word repeated in many names of that class (at least 0.15% of them, and never fewer than 40) is set aside before two names are compared, the way "de" and "la" are. No hand-made list: "tacos" is weak among restaurants and strong among software. One exception: a word that is, by itself, the whole name of three or more filings is somebody's house mark, however often its owner repeats it, and it is never set aside.
5. **Fast enough to run on a phone** ([`engine.ts`](src/lib/engine.ts)). The same model rewritten over typed arrays. `phonetic.ts` and `similarity.ts` stay as the readable reference, and the tests check both give identical keys and distances on tens of thousands of random and real names.

The thresholds depend on the length of the name: one changed sound takes a four-letter name from red down to amber, and leaves a twelve-letter one red.

### How the data gets there

```
IMPI Marcanet 2.0  ──fetch_impi.py──▶  data-raw/*.tsv  ──build_index.py──▶  public/data/cNN.bin + dNN.bin  ──▶  Amplify CDN  ──▶  Web Worker
   (public search)     one export          (not in git)     two gzip files         (in git, 30 MB)
                       per month                            per class
```

- [`tools/build_index/fetch_impi.py`](tools/build_index/fetch_impi.py) uses the "Excel" button of IMPI's own public search, once per calendar month, one request at a time with a pause. It keeps only public registry fields (file number, kind, name, registration number, class, dates) and **drops the owner column while parsing**: no owner data is ever written to disk.
- [`tools/build_index/build_index.py`](tools/build_index/build_index.py) groups by class and by name and writes two gzip files per class: the names (all the browser needs to decide the color) and their details (shown next to each hit).

The page states what the index covers and up to which date, and lists what it cannot see (logos, unpublished applications, registrations cancelled before their expiry date, famous marks, unregistered use, descriptive names). The result is guidance, not a legal opinion.

The trademark data are public registry records that IMPI publishes through its own search tool; this project republishes only the name, class, file and registration numbers and dates, with attribution, and is not affiliated with IMPI.

## Built with the AWS Amplify skill of the AWS Agent Toolkit

The app was built by a coding agent (Claude Code) with the `aws-amplify` skill installed through the AWS CLI. The evidence is in [`docs/proof`](docs/proof):

| File | What it shows |
|---|---|
| [`01-skill-install.log`](docs/proof/01-skill-install.log) | `aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code` installing version 3 of the skill, and `list-installed-skills` listing it |
| [`.claude/skills/aws-amplify/.aws-skill-metadata`](.claude/skills/aws-amplify/.aws-skill-metadata) | The metadata file the installer leaves next to the skill (the skill text itself is AWS's and is not copied into this repository) |
| [`02-amplify-local-init.log`](docs/proof/02-amplify-local-init.log) | `aws amplifygen3 local init`, the command the skill prescribes for a new app, detecting a static Astro site and writing [`amplify.jsonc`](amplify.jsonc) |
| [`03-how-the-skill-was-used.md`](docs/proof/03-how-the-skill-was-used.md) | Which reference files of the skill were read for which decision, and what they changed in the design |
| `04-deploy-*.log` | The preview and production deployments (`aws amplifygen3 deploy`), added when the app is deployed |

The decision that shaped the architecture came straight from the skill's reference files: on the free Basic plan a backend is paused after seven days without use or when its monthly compute allowance runs out, and a paused backend serves nothing until someone resumes it. A trademark search that goes dark in the middle of a month is worse than none, so the index is shipped as static files on Amplify's CDN and the search runs in the browser. There is no backend left to pause. What remains is the plan's delivery allowance, described under "What it costs to run".

## Run it locally

Requires Node.js 22.23.4 or later (the Amplify build uses Node.js 24).

```bash
npm ci
npm run dev        # http://localhost:4321
npm test           # 85 tests
npm run build      # static site in dist/
```

The index is already in `public/data`. To rebuild it from IMPI (about an hour, 280 requests, one at a time):

```bash
pip install openpyxl
python tools/build_index/fetch_impi.py filings
python tools/build_index/fetch_impi.py filed     # every pending application by filing date, the newest ones included: they have no publication date yet
python tools/build_index/fetch_impi.py protected # famous marks and reserved names of medicines
python tools/build_index/fetch_impi.py live      # last, so that nothing granted in between is missed
python tools/build_index/build_index.py
```

Two kinds of entries are kept but marked as doubtful (a tab and `0` after the name in `cNN.bin`), because the registry still shows them and they have almost certainly ended: applications filed more than five years ago that are still listed as pending, and registrations that expired more than six months ago, which only live if a renewal is still being examined. In `dNN.bin`, a date that starts with `p` is the month the application was filed, not published. The marks IMPI declared famous are in all 45 classes with a tab and `F`; the reserved names of medicines, in class 5 (date `I`).

**Measure before you publish an index.** Draw the sample from IMPI by a different route than the one that built the index: a sample taken from the same files always gives zero. That is how 1,950 names filed in November and December 2026 were found missing.

## Deploy it to your own AWS account

```bash
aws login
aws amplifygen3 deploy                    # preview
aws amplifygen3 deploy --env production   # production
```

`amplify.jsonc` is all the configuration there is: `npm ci`, `npm run build`, output in `dist`.

## What it costs to run

**USD 0 a month.** The app runs on AWS Amplify's Basic plan, which the Amplify pricing page listed on 26 December 2026 at USD 0 per month, with 100 GB of data transfer, 1 million requests and 5 vCPU-hours of compute (builds included).

It uses hosting and delivery and nothing else: no backend, no functions, no integrations, no custom domain.

| What | Measured | Against the plan |
|---|---|---|
| Size of the site | 30 MB of index in 90 files, plus about 0.4 MB of page, script and fonts | No storage allowance applies to static hosting |
| A first search | 0.38 MB for the median class when the light is red; 0.85 MB when up to four related classes are read too; 5.52 MB for the largest class (`npx tsx tools/transfer.mts`) | 100 GB a month is between 18,104 and 118,270 first searches |
| Later searches in the same visit | 0 MB: the class stays in memory | |
| Compute | None at runtime. Each deployment builds in the cloud; the time is in `docs/proof/04-deploy-*.log` | 5 vCPU-hours a month |

The honest limit is delivery, not money. The pricing page says that when an allowance runs out on the Basic plan, that resource stops until the next month instead of being charged. So the worst case is not a bill: it is the light going dark until the first of the month. At that point the flat USD 20 Pro plan (1 TB of transfer) is the next step. A USD 1 budget alarm is set on the account regardless.

## Tests

```bash
npm test
npx tsx tests/bench.bench.mts 42 "Nkual 5"   # timing on a real class
npx tsx tools/transfer.mts                    # megabytes downloaded by a first search, per class
```

## Limits, stated plainly

- Names only. Logos and marks without words are not compared.
- The index is a snapshot. Anything IMPI published after the download date is missing, and an application listed here may since have been granted, refused or dropped. A registration counts as live by its expiry date alone: one cancelled or lapsed earlier still appears.
- A red light means resemblance, not a finding of likelihood of confusion. A green one does not mean the name is available.
- Resemblance is measured by sound and spelling in Spanish. Meaning ("Sol" / "Sun") is not compared.
- Related classes are a conservative, hand-written map, not IMPI's examination practice.
- It is guidance. The decision on a trademark is IMPI's.

## License

Code: [MIT](LICENSE). Fonts: Bricolage Grotesque, Geist and Geist Mono, SIL Open Font License. Trademark data: public records of the Instituto Mexicano de la Propiedad Industrial; this project is not affiliated with IMPI.

A project by [Cuida tu marca](https://cuidatumarca.com/vigilancia?utm_source=semaforo&utm_medium=herramienta), a trademark watch service in Mexico.
