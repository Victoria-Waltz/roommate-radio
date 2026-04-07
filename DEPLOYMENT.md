# Deploying Roommate Radio

## What is ready

This project is prepared to run as a single web service:

- static frontend served by `server.py`
- API served by the same process
- port chosen from the platform `PORT` environment variable
- health check available at `/healthz`

## Recommended deployment shape

Deploy the whole app as one Python web service.

That means:

- one URL for the website
- one URL for the API
- no separate frontend hosting required

## Render

This repo includes [render.yaml](/C:/Users/vwalt/OneDrive/Documents/New%20project/render.yaml), so Render can use these settings automatically.

Expected startup behavior:

```bash
python server.py --host 0.0.0.0 --port $PORT
```

Health check:

```text
/healthz
```

## Platforms that can use the same startup command

- Render
- Railway
- Fly.io
- most VPS or container hosts

## Manual start command

If a platform asks for a start command, use:

```bash
python server.py --host 0.0.0.0 --port $PORT
```

## Important limitation

Room state is stored in memory.

That means:

- restarting the service clears active rooms
- multiple instances would not share room state
- this is fine for an initial deployment, but not for a bigger production setup

If you later want a more durable version, the next upgrade would be moving room state into a shared database or cache.
