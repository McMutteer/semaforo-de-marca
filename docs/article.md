# A traffic light for brand names: 1.75 million Mexican trademark entries searched in your browser, on Amplify's free plan

*Built for the AWS Amplify your Ideas competition. Category: Commercial potential (`#commercial-potential`).*

- Live app: _added on publication_
- Code: https://github.com/McMutteer/semaforo-de-marca
- Demo video: _added on publication_

## The problem

In Mexico, many small businesses choose a name long before they think about a trademark. The taquería gets its sign painted, the clothing brand prints its labels, and only later, when someone applies for the registration, does it turn out that another company already owns a name that sounds the same. By then the name is on the storefront, the packaging and the Instagram account.

The trademark office, IMPI, has a public search tool. It is a good tool for people who already know what a Nice class is and how to read a file. A person opening a café does not, and the question that person has is much simpler: *is my name too close to one that is already taken, yes or no, and why?*

**Semáforo de marca** ("trademark traffic light") answers exactly that. You type the name and what the business does, in plain words. It answers with a light:

- **Red**: a mark in your own class is very close.
- **Amber**: something in your class is somewhat close, or something very close sits in a related class.
- **Green**: nothing close in what the index covers.

Under the light, every hit shows why it collides. Both names are cut into syllables, the letters that sound the same are painted red, the ones that are easily confused are painted amber, and the rest fades. Type "Nkual 5" in the software class and the registered mark "NQUAL5" lights up completely: different letters, same sound.

## How it is built

We built it with a coding agent (Claude Code) that had the `aws-amplify` skill of the AWS Agent Toolkit installed and drove the AWS CLI through it.

The index holds 1,750,395 entries (one name in one class) for 1,157,283 distinct names. They come from 1,787,885 registrations and 150,670 published applications, taken from IMPI's own public search on 26 December 2026. Only public registry fields are kept (name, class, file and registration numbers, dates). The owner column is dropped while parsing, so no owner data exists anywhere in the project.

The comparison is written from scratch:

1. **A reading model for Mexican Spanish.** Each name becomes a string of sounds: `z`, `s` and soft `c` are one sound, `b` and `v` are one, `h` is silent, a digit is read as its word. Each sound remembers which letters produced it, which is what lets the page paint the exact letters that collide.
2. **A weighted edit distance over sounds**, where swapping two sounds people confuse (`p`/`b`, `m`/`n`) costs less than swapping unrelated ones, plus a plain one over letters.
3. **Thresholds that depend on length.** One changed sound takes a four-letter name from red down to amber and leaves a twelve-letter one red.

The whole thing runs in a Web Worker in the visitor's browser. The site is static files on AWS Amplify: one gzip file of names per trademark class, downloaded when you pick that class (plus up to four related classes when your own class does not come out red). The only requests the page makes are for those files, and the name you type is not part of any of them.

## The "aha" moment (there were two)

**The first one came from reading the skill, before writing any code.** The first design was the obvious one: put the marks in Amplify's managed Postgres, turn on `pg_trgm`, and let SQL do the fuzzy matching. The Amplify skill's reference files list `pg_trgm` and `fuzzystrmatch` on the extension allowlist, so it would have worked. But the same reference files say, plainly, that on the free Basic plan a backend is paused after seven days without use, and also when its monthly compute allowance runs out, and that a paused backend serves nothing until someone runs `backend resume`. A trademark search that goes dark in the middle of the month is worse than no search. So we asked a different question: does this need a server at all? The whole index is about 30 MB compressed, and the 227,598 names of the largest class can be compared against a name in 0.2 to 0.5 seconds (measured with Node.js 24 on the build machine). The server disappeared from the design, and with it the part that could be paused.

**The second one came from a taco shop.** We tested "Tacos el Güero". The light was red, but for the wrong reasons: of the marks it called very similar, three shared nothing with the name except the word "tacos", while the restaurant marks built around "Güero" were ranked below them or missed, because next to "tacos" the word that matters weighed too little. The word "tacos", as it sounds, is in 1,142 names of the restaurant class: sharing it says little. A stop-word list would not do, because "tacos" is a weak word among restaurants and a perfectly distinctive one among software. The fix was to let the registry answer: each class counts its own words, and a word repeated in many names of that class is set aside before comparing, the way "de" and "la" are. Now the same search flags dozens of marks, the ones that share "Güero", and the page says in one line why "tacos" was left out. A reviewer then found the hole in that idea: a company with a big portfolio repeats its own name in hundreds of marks, so a famous house mark looked exactly like a common word. The registry had the answer again. A house mark is also registered alone, several times; a word that is by itself the whole name of three or more filings is never set aside.

## A tip for other builders

Read the skill's reference files as documentation of the *limits*, not only of the commands. `backend-environments.md` and `backend-available.md` told us what the free plan does when nobody is looking, which is the thing you only find out in production. And run `aws amplifygen3 local init` before you write a line of configuration: it detected the static Astro build and wrote an `amplify.jsonc` with three deploy settings that never had to be edited.

A second, smaller one: if your data is public and read-only, try shipping it as static files before reaching for a database. The CDN is the cheapest database there is.

## What we learned, and what we would do differently

- The comparison exists twice: once as readable code over strings, and once over typed arrays, which searched about ten times faster when we measured both on the same class (0.7 to 1.2 seconds against 0.07 to 0.12). Keeping the slow version as a reference and testing the fast one against it on tens of thousands of random and real names paid off on the first run: the two disagreed, and the bug was in the reference. We would do that again.
- We would build the "common words per class" idea first. It changed the quality of the results more than any tuning of the distance did.
- The index is a snapshot, and the page says up to which date. The next step is to refresh it on a schedule.
- Meaning is not compared. "Sol" and "Sun" are different names to this tool, and they are not to a trademark examiner.

The result is guidance, not a legal opinion, and the page lists what it cannot see: logos, applications not yet published, registrations cancelled before their expiry date, famous marks, unregistered use.

## What it costs to run

**USD 0 a month.** The app runs on Amplify's Basic plan, listed at USD 0 per month on the Amplify pricing page on 26 December 2026, with 100 GB of data transfer, 1 million requests and 5 vCPU-hours of compute including builds.

It uses hosting and delivery and nothing else: no backend, no functions, no integrations.

- **Size:** 30 MB of index in 90 files, plus about 0.4 MB of page, script and fonts.
- **A first search** downloads 0.38 MB for the median class when the light is red, 0.85 MB when up to four related classes are read too, and 5.52 MB for the largest class. Later searches in the same visit download nothing.
- **So 100 GB a month** is between 18,104 and 118,270 first searches.
- **Compute:** none at runtime; only the cloud build of each deployment.

The honest limit is delivery, not money. The pricing page says that when an allowance runs out on the Basic plan, that resource stops until the next month instead of being charged. The worst case is not a bill, it is the light going dark until the first of the month, and that is the point where the flat USD 20 plan becomes the next step.
