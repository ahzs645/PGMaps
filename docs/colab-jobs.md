# Heavy work on Google Colab

The rules for it are in [agent-rules/colab-jobs.md](agent-rules/colab-jobs.md).

`npm run colab` does a job on a rented Google Colab machine, from beginning to end. It rents the machine, sends the files, runs the job,
fetches what it made, and gives the machine back. A small program on the cluster does this, so the computer that asked may be turned off.

```sh
npm run colab -- run <folder> --title "My job" --gpu T4 --minutes 60
npm run colab -- status         # what it is doing, and the compute units left
npm run colab -- stop           # stops the job and gives the machine back
```

## A new job

A job is a folder with a `job.py`. Whatever else is in the folder goes along. Nothing has to be put on the cluster for a new kind of job.

```python
from machine import IN, OUT, left, options, pip, say

pip("trimesh")
say(step="Measuring", progress=0)
for n, name in enumerate(names := open(f"{IN}/names.txt").read().split()):
    if left() < 60:
        break
    measure(name, options["steps"], f"{OUT}/{name}.json")
    say(progress=(n + 1) / len(names))
```

| In `job.py`               | What it is                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `IN`                      | The folder that was sent                                                                                |
| `OUT`                     | What the job leaves here is fetched, to `~/.pgmaps-colab/<job>/out`                                     |
| `KIT`                     | Large files kept on the cluster for this sort of job (`--kit <name>`)                                   |
| `KEPT`, `keep(file)`      | Something that took long to build. The next job of the same `--kind` on the same GPU finds it in `KEPT` |
| `options`                 | What was given with `--options '{"steps": 100}'`                                                        |
| `say(step=…, progress=…)` | What `status` shows. Anything else said is kept with the result                                         |
| `left()`                  | Seconds until the job is ended                                                                          |
| `run(…)`, `pip(…)`        | Runs a command, or installs packages, and fails the job when it fails                                   |

A T4 machine has a good graphics card and only two processor cores. When a job is slow, first look at what the processor does: matching photos spent half its time
drawing a model there. Work that can go to the card should, and `os.cpu_count()` programs can run side by side. To draw without a screen, install `moderngl` and
tell the drawing library about the card, as `scripts/photo-library-server/matching/job.py` does.

A job has failed when `job.py` ends with an error. The last line of the log is then shown, and the whole log is in the job's folder.

A command of its own for a job, such as `npm run photo-matching`, prepares the folder and calls `runJob` or `start` of `scripts/colab/reach.mjs`.

## Setting it up

It runs beside the photo server and uses the machine and address that `npm run photo-server` remembered in `.env.local`.

```sh
npm run colab -- set-up         # puts it there, or brings it up to date
npm run colab -- sign-in        # the first time: a link to open, and the code Google shows
npm run colab -- kit <name> <folder>
```

It is called `splat-maker` on the cluster, after the first thing it did. Its disk has the Google sign-in, so it keeps that name.
A machine is given back when the job is done, fails, is stopped, or runs past its minutes, and when the runner itself was restarted.
`status` warns when it could not be sure.
