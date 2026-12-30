# BadBot Imager

**A small HTTP service that draws welcome images and color lists for the bot.**

[Ecosystem overview](../README.md) · [BadBot Bot](../badbot-bot/README.md)

## Overview

Drawing images is slow and uses a lot of memory, so BadBot does it outside the bot process. The bot sends the settings
as JSON and gets the finished image back. The service stores nothing.

## Endpoints

| Method and path | What it does |
|---|---|
| `GET /` | Answers when the service is up |
| `POST /welcomer` | Draws a welcome image from the `welcome` settings, with background, avatar and text |
| `POST /colors` | Draws the numbered color list from `colorsSettings` and `colorList` |

## Technology

Node.js, Express, canvas, konva-node, sharp, node-schedule and Sentry.

## Project structure

```text
badbot-imager/
├── index.js      Server, error handlers and the scheduled restart
├── routes.js     The shared Express router
├── routes/       One file per endpoint
└── fonts/        Fonts used in the images
```

## Getting started

You need Node.js.

```bash
npm ci
node index.js
```

The service listens on port 9988. The port is fixed in `index.js`.

## Configuration

There is nothing to set. The service reads one variable, `NODE_APP_INSTANCE`, which pm2 fills in by itself.

**Run it under a supervisor.** To release memory, each instance exits on a schedule that depends on
`NODE_APP_INSTANCE`, and something has to start it again:

```bash
pm2 start --name imager index.js -i 8
```

Without pm2 the variable is not set and the scheduled restart does not happen.

## Integration with other services

Only [badbot-bot](../badbot-bot/README.md) calls this service, at the address in its `IMAGER_API` variable.

A background image that is not hosted on Discord or on the project's own media domains is fetched through an image proxy.
Its address is written in `routes/welcomer.js`.

## Security

The service has no authentication and fetches the image addresses it receives. Keep it on a private network.

## Testing

There are no automated tests. To check a running copy, open `http://localhost:9988/`.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `EADDRINUSE` at startup | Another process is using port 9988 |
| `canvas` or `sharp` fails to install | No prebuilt binary for your system. Use the Docker image |
| The process stops by itself | This is the scheduled restart. Run it under pm2 |
| Text shows as empty boxes | The font in `fonts/` does not cover that script |

## Deployment

Nothing deploys automatically from this repository. In its original repository, a push to `master` built the Docker image and updated the staging and production Kubernetes deployments
(`.github/workflows/docker.yaml`).

## License

See [License and attribution](../README.md#license-and-attribution).
