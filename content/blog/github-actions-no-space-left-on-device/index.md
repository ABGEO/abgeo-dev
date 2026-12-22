+++
title = "Fixing \"No Space Left on Device\" in GitHub Actions"
seoDescription = "GitHub-hosted runners have 14 GB of documented disk space and preinstalled tools use much of it. Find what fills the rest and fix No Space Left on Device."
date = "2026-12-14T12:00:00+04:00"
cover = "/blog/github-actions-no-space-left-on-device/images/cover.png"
images = ["/blog/github-actions-no-space-left-on-device/images/cover.png"]
tags = ["GitHub Actions", "CI-CD", "Docker", "DevOps"]
keywords = [
    "github actions no space left on device",
    "github actions disk space",
    "free disk space github runner",
    "ubuntu-latest disk space",
    "docker no space left on device ci",
    "github hosted runner storage",
    "buildx cache github actions",
    "free-disk-space action",
    "maximize-build-space",
    "github actions /mnt disk",
    "docker data-root github actions",
    "github actions inode exhausted",
    "ci disk cleanup"
]
description = "A GitHub-hosted runner has 14 GB of documented disk space, and preinstalled tools already use a lot of it. Here's how to find what fills the rest and free it up."
showFullContent = false
readingTime = true
+++

A workflow can run fine for months, and then someone updates a base image or adds `linux/arm64` to the Docker build
and CI starts failing with something like this:

```text
ERROR: failed to solve: ... write /var/lib/docker/...: no space left on device
```

Sometimes the runner itself fails with `System.IO.IOException: No space left on device` and the log stops in the
middle of a step, so you can't even see what filled the disk.

GitHub documents [14 GB of SSD](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) for
standard Linux runners. The actual root filesystem is bigger than that, but most of it is used by the preinstalled
software, like the Android SDK and a dozen .NET SDK versions. Your job gets what's left.

The most common fix you'll find is a step that runs `rm -rf` on a long list of preinstalled tools. It works, but I
wouldn't start there. Below is the order I'd try things in.

## Measure before you delete

Drop this step right before the one that fails, and a copy after it with `if: always()` so it runs even when the build
dies:

```yaml
- name: Disk usage
  if: always()
  run: |
    df -h / /mnt 2>/dev/null || true
    df -i /
    sudo du -xh -d1 / 2>/dev/null | sort -h | tail -15 || true
    docker system df || true
```

`df -h` shows free space per filesystem and `du` lists the largest top-level directories. `docker system df` breaks
Docker's usage down into images, containers and build cache, and each of those needs a different fix.

Don't skip `df -i`. A job that unpacks millions of tiny files (a fat `node_modules`, a Go module cache) can run out of
inodes while `df -h` still shows gigabytes free, and you get the same error message.

Compare the output of a passing run with a failing one. In workflows that build images, the difference is usually in
`/var/lib/docker`.

## Fix what your job writes

Before deleting anything from the runner, look at what the job itself writes to disk. Reducing that usually makes the
build faster too.

### Docker builds

Docker builds are the most common cause, and with buildx it's easy to end up storing the same data twice.

One case is `load: true` followed by a separate `docker push`. With the `docker-container` driver, `load` exports the
finished image from the BuildKit container into the Docker daemon, so the image now lives in both places. If all you
do next is push, let buildx push directly.

Another is the `type=local` cache, where BuildKit exports its cache to a directory that `actions/cache` saves and
restores. The same layers then exist in BuildKit's own state and in that directory, and Docker's docs warn that
exporting into a directory that already holds a cache leaves the old blobs behind, so it grows with every run. The
`gha` backend sends the cache straight to the GitHub Actions cache instead:

```yaml
- uses: docker/setup-buildx-action@v4

- uses: docker/build-push-action@v7
  with:
    context: .
    push: true
    tags: ghcr.io/${{ github.repository }}:${{ github.sha }}
    cache-from: type=gha
    cache-to: type=gha,mode=min
```

`mode=min` is the default and only caches layers that end up in the final image. `mode=max` also caches every
intermediate stage, which gives more cache hits on multi-stage builds but uses a lot more of the repository's cache
quota. I'd start with `min` and switch only if the hit rate is low.

Multi-arch builds under QEMU also take a lot of space. Building `linux/amd64` and `linux/arm64` on one runner means
two full sets of layers on one disk, and emulated arm64 builds are slow anyway. You can split the build into a matrix
and build each platform on a native runner. GitHub's arm64 runners are available for both public and private
repositories:

```yaml
strategy:
  matrix:
    include:
      - platform: linux/amd64
        runner: ubuntu-26.04
      - platform: linux/arm64
        runner: ubuntu-26.04-arm
runs-on: ${{ matrix.runner }}
```

Then merge the per-platform digests into one manifest in a final job. Docker's docs have a full
[multi-platform example](https://docs.docker.com/build/ci/github-actions/multi-platform/) for this.

If the job builds several images in a row, prune between them:

```yaml
- name: Free Docker space between builds
  run: |
    docker image prune -af
    docker builder prune -af
```

Also check that you have a `.dockerignore`. Without it, a `COPY . .` in the Dockerfile copies `.git` and
`node_modules` into the image as well.

### Checkout and caches

`actions/checkout` fetches a single commit by default. `fetch-depth: 0` pulls the full history, which can be
gigabytes on an old repository, so only set it in jobs that need history (for example, `git describe` for
versioning). Same with `lfs: true`: turn it on in the jobs that need the files, not in every job.

Caches can also take more space than you expect. With a broad `restore-keys` fallback, each run restores the
previous cache, adds new downloads on top and saves the result under a new key, so `~/.npm` or `~/.m2` only grows.
Key caches on the hash of the lock file, keep `restore-keys` narrow and don't cache build output directories.

### Delete as you go

When a step no longer needs something, remove it. For example, intermediate build output after packaging, or test
fixtures after the tests have run.

## Clean up the runner

If the job still runs out of space, remove the preinstalled software you don't use. Put this step at the start of
the job:

```yaml
- name: Free disk space
  run: |
    df -h /
    sudo rm -rf /usr/local/lib/android        # Android SDK
    sudo rm -rf /usr/share/dotnet             # .NET (skip if you build .NET)
    sudo rm -rf /usr/local/.ghcup             # Haskell
    sudo rm -rf /opt/hostedtoolcache/CodeQL   # skip if you run CodeQL
    df -h /
```

`rm -rf` on a path that doesn't exist doesn't fail, so if the image layout changes, the step can run fine and free
nothing. The `df -h /` lines are there to catch that. Paths do move between images, and since `ubuntu-latest`
[now points to Ubuntu 26.04](https://github.com/actions/runner-images/issues/14748), it's worth checking them against
the image's software list. You can find a link to it under "Set up job" in any run log. The paths above are from the
26.04 image.

If you'd rather not maintain the list yourself,
[free-disk-space](https://github.com/lumbroso-commons/free-disk-space) does the same thing with toggles. Pin it to a
commit SHA, the same way you should [pin any third-party action](/blog/trivy-github-actions-compromised-full-payload-analysis/)
that runs with `sudo` on your runner:

```yaml
- uses: lumbroso-commons/free-disk-space@ceedf095f4ec1a097402bc6bd80831f2e1a6fde6 # v2.0.0
  with:
    large-packages: false # apt removal is the slow part
```

Android, .NET, Haskell, Docker images and `large-packages` are on by default. I'd turn `large-packages` off unless you
need the extra space. It uninstalls packages through `apt`, which takes most of the action's runtime. Removing
preinstalled runtimes (Node, Python, Go, Ruby) is off by default, and I'd keep it that way, because `setup-node` and
the others would have to download them again.

## Advanced tricks

### Delete in the background

Deleting large directories like the Android SDK takes time, while steps like checkout and dependency install usually
don't need the extra space. You can run the cleanup in the background and wait for it right before the step that
needs it:

```yaml
- name: Start cleanup in background
  run: |
    nohup bash -c '
      sudo rm -rf /usr/local/lib/android /usr/share/dotnet /usr/local/.ghcup
      touch /tmp/cleanup-done
    ' >/tmp/cleanup.log 2>&1 &

- uses: actions/checkout@v7
- run: npm ci

- name: Wait for cleanup
  run: |
    timeout 600 bash -c 'until [ -f /tmp/cleanup-done ]; do sleep 2; done'
    df -h /

- name: Build image
  run: docker build .
```

This works because the runner only cleans up leftover processes at the end of the job (the "Cleaning up orphan
processes" line in the log), so the background process keeps running across steps. Don't delete anything a later
step needs, since that step can start while the deletion is still running. The cleanup runs in parallel with
checkout and install, so it adds little or no time to the job.

### Fail early with a useful error

If a build needs a lot of space, it's better to check before it starts than to fail 25 minutes in. This step fails
right away and prints the reason:

```yaml
- name: Check free space
  run: |
    avail=$(df --output=avail -BG / | tail -1 | tr -dc '0-9')
    echo "Free on /: ${avail}G"
    if [ "$avail" -lt 20 ]; then
      echo "::error::Only ${avail}G free on /, this build needs ~20G"
      sudo du -xh -d1 / 2>/dev/null | sort -h | tail -10
      exit 1
    fi
```

The `::error::` annotation is shown on the run summary page, so the reason is visible without opening the logs.

### Use the second disk, if there is one

Many hosted runners have a separate temporary disk mounted at `/mnt`. GitHub doesn't document it, so it's not
guaranteed, and there have been [reports](https://github.com/actions/runner-images/issues/13587) of runners without it.
The step below checks that it exists and moves Docker's data there:

```yaml
- name: Move Docker data to /mnt
  run: |
    if ! mountpoint -q /mnt; then
      echo "No /mnt disk on this runner, skipping"
      exit 0
    fi
    cfg=/etc/docker/daemon.json
    [ -s "$cfg" ] || echo '{}' | sudo tee "$cfg" >/dev/null
    sudo systemctl stop docker.socket docker
    sudo jq '. + {"data-root": "/mnt/docker"}' "$cfg" | sudo tee "$cfg.new" >/dev/null
    sudo mv "$cfg.new" "$cfg"
    sudo mkdir -p /mnt/docker
    sudo systemctl start docker
    docker info --format '{{.DockerRootDir}}'
```

It merges `data-root` into the existing `daemon.json` instead of overwriting it, so other daemon settings on the
image stay in place. It also stops `docker.socket`, otherwise socket activation can start the daemon again before
the config changes. Run it before `docker/setup-buildx-action`, because the BuildKit container lives in Docker's data
directory. Images that were already pulled stay behind in `/var/lib/docker`, and Docker won't see them anymore.

For other workloads, you can move temporary files off the root disk by pointing `TMPDIR` at `/mnt`:

```yaml
- name: Use /mnt for temp files
  run: |
    sudo mkdir -p /mnt/tmp
    sudo chown "$USER" /mnt/tmp
    echo "TMPDIR=/mnt/tmp" >> "$GITHUB_ENV"
```

If you need one big volume instead of two halves,
[maximize-build-space](https://github.com/easimon/maximize-build-space) glues the free space of `/` and `/mnt`
together with LVM and mounts it over your workspace. It has to run before checkout, because anything already in the
workspace becomes inaccessible once the volume is mounted over it. Its README calls it "a hack, really" and warns
about a space/speed trade-off, so I'd only use it when nothing else is enough.

### Split the job

Every job runs on a fresh runner with its own disk. If a single job does the build and the tests, files from both
stages add up. Moving tests to a separate job and passing the build output as an artifact can fix the problem without
deleting anything.

### Use a bigger runner

Some jobs simply need more space than a standard runner has.
[Larger runners](https://docs.github.com/en/actions/concepts/runners/larger-runners) come with much bigger disks
(150 GB on the 4-core Ubuntu runner, for example) at a higher per-minute price. They're only available on the GitHub
Team and Enterprise Cloud plans. Self-hosted runners are another option. If they're persistent, data from previous jobs
accumulates, so schedule something like `docker system prune -af --filter "until=168h"` and clean old `_work`
directories, or use ephemeral runners.

## The order I'd follow

1. Check disk usage, including inodes.
2. Reduce what the job writes, starting with Docker.
3. Remove preinstalled tools you don't use.
4. Use `/mnt` or split the job.
5. Move to a bigger runner.

For most workflows, the first two steps are enough. I'd also keep the disk usage step in the workflow for a while
after the fix, so if the problem comes back, the log already shows where the space went.
