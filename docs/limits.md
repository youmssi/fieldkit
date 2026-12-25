# Limits

What limits Fieldkit today, measured, and whether each limit can be raised. Every figure comes from
`scripts/measure-limits.sh`, which the Image job of CI runs on the image it has just built, on
GitHub's `ubuntu-latest` runner (4 vCPU, 16 GB). The job keeps the full results as its `limits`
artifact and prints them in its log. Figures below are from the CI runs of 21 December 2026 (two
runs; where they differ, both are given).

Reproduce on your own machine, with Docker and Node 22:

```bash
docker build -t fieldkit:local .
scripts/measure-limits.sh fieldkit:local limits.json
```

## Measured

| Limit                  | Measured                                                             | How                                                                                          |
| ---------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Image size             | 89.5 MB                                                              | `docker image inspect` of the built image                                                    |
| Start time             | 1.2 s                                                                | from `docker run` to the first answer on `/ready`, with four forms loaded                    |
| Memory at rest         | 121 to 122 MiB                                                       | `docker stats`, 5 s after start                                                              |
| Memory under load      | 159 to 161 MiB                                                       | the most `docker stats` showed while 16 callers submitted for 10 s                           |
| Submissions            | 1,527 to 1,695 a second, p95 20 to 21 ms, p99 32 to 35 ms, no error  | a 10-question form, 16 concurrent callers, 10 s, the per-client limit raised for the measure |
| Largest form read      | 1,000 questions: its contract (136 KB) in 5.5 ms, its page in 5.4 ms | one request each                                                                             |
| Largest form submitted | 500 questions (9.8 KB of answers) in 5.4 ms                          | median of five submissions                                                                   |
| Refused form           | 1,000 questions: 19.8 KB of answers is refused with `413`            | the submission body limit                                                                    |

## What each limit means, and whether it can be raised

- **Submission size, 16 KB.** This is the limit a large form meets first: at about 20 bytes an answer,
  a form of more than about 800 short answers cannot be submitted. It is set in the server
  (`packages/server/src/app.ts`) to keep a single request from holding memory. Raising it costs
  nothing in throughput for ordinary forms; it is a one-line change and a decision on the largest
  form to accept. No form in the packs comes near it (the largest has a few dozen fields).
- **Submissions a second.** One instance takes about 1,500 to 1,700 a second on the reference machine,
  far beyond what a portal receives: the default per-client limit (`FIELDKIT_RATE_LIMIT`, 20 a
  minute) is what a real visitor meets. With accounts on, each submission is also written to
  PostgreSQL, which this measure does not include. More can be had by running more instances behind
  the reverse proxy; the server keeps no state between requests other than the per-client counters.
- **Memory.** About 120 MiB at rest and 160 MiB under load: the Node runtime and the loaded forms.
  A 256 MiB container is enough; there is little to gain below that.
- **Start time.** About one second, so restarts and scaling are not a concern.
- **Image size.** 89.5 MB, a Node image with the built page and the server's sources. A smaller base
  could save some tens of megabytes; it would not change start time or memory noticeably.
- **Reading a large form.** Reading a 1,000-question contract and its page takes a few milliseconds;
  the browser drawing a very long form is the practical limit, and pages of ten questions keep it
  readable.
