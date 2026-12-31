# Heavy work on Google Colab

> Read this before running anything that needs a GPU, or more memory or time than this computer and the cluster have.
> How a job is written and run is in [Heavy work on Google Colab](../colab-jobs.md). The runner is in `scripts/colab/`.

## Rules

- **New GPU work goes through this runner.** Do not call the `colab` command from a script or write a notebook: the runner is what makes sure a machine is given back. The LiDAR area scripts in `scripts/lidar/` are older and write to Google Drive, so they still start their own machines ([area run](../lidar-area-run.md)). Move one over when it needs work anyway.
- **Try it small first.** Do ten of whatever it is, look at the answers, and work out the time and the units for all of them before starting all.
- **A job writes as it goes.** A job that runs out of time is ended, and what is in `OUT` is fetched all the same. Write each answer when it is there, do the most useful ones first, and ask `left()` before a long step.
- **A machine costs compute units while it is on.** `--minutes` is the most it may take, 180 at the most. T4 is the usual GPU. Ask before a job that would use more than about 20 units.
- **What is sent goes to Google while the job runs.** Say so before sending photos that are not public, and use `--forget` for them: nothing then stays on the cluster.
- **Never send a key or a password with a job.** Fetch what needs one beforehand, on this computer.
- One job at a time. The runner has no address on the network, because whoever reaches it can spend units: only someone who may run commands on the cluster can start a job. Do not give it one, or a button on the public page.
- Hold what a job installs to licences that allow this project's use, and say them in `job.py`.
- After a change to `scripts/colab/worker.mjs`, `start.py` or `machine.py` run `npm run colab -- set-up`. It refuses while a job is on.
- The Colab command is held at 0.7.5: later ones keep the sign-in in the system's keyring, which a container has none of.
