# Roommate Radio

Roommate Radio is a lightweight multiplayer browser game inspired by Kahoot, but built around guessing song titles from short music previews. One person hosts, everyone else joins with a room code, and the game keeps the room in sync through a small Python server.

## Features

- Host flow with room creation, genre selection, round count, and timer length
- Player join flow with room code and per-room name validation
- Shared lobby, live round, reveal, and final leaderboard states
- Real song previews pulled from the iTunes Search API
- Speed-based scoring for correct answers
- Responsive single-page UI that works well on desktop and phones

## Run it

Start the built-in server:

```powershell
python server.py
```

Or choose a custom port:

```powershell
python server.py --port 5500
```

Then open [http://127.0.0.1:8000](http://127.0.0.1:8000) in the host browser and on any player devices connected to the same machine or network routing you choose to expose.

## Deploy it

This project is ready to deploy as a single Python web service.

- It now supports the standard platform `PORT` environment variable
- It exposes a health endpoint at `/healthz`
- It includes [render.yaml](/C:/Users/vwalt/OneDrive/Documents/New%20project/render.yaml), [Procfile](/C:/Users/vwalt/OneDrive/Documents/New%20project/Procfile), and [runtime.txt](/C:/Users/vwalt/OneDrive/Documents/New%20project/runtime.txt)

Deployment notes are in [DEPLOYMENT.md](/C:/Users/vwalt/OneDrive/Documents/New%20project/DEPLOYMENT.md).

## How to play

1. The host creates a room and picks a genre.
2. Players join using the room code.
3. The host starts the game once players are ready.
4. Each player listens to the preview and taps a song title before time expires.
5. The host advances after each reveal until the final leaderboard appears.

## Notes

- Room state is stored in memory, so restarting `server.py` resets active games.
- Audio previews depend on iTunes preview availability for the selected genre.
- This version uses HTTP polling for synchronization to keep setup dependency-free. A future upgrade path would be WebSockets, host presentation mode, and team play.
