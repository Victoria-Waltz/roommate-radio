# Roommate Radio Troubleshooting and API Walkthrough

## What I checked

- Confirmed the local Python server responds on `http://127.0.0.1:8000/`
- Confirmed these routes return successfully:
  - `GET /`
  - `GET /app.js`
  - `GET /api/bootstrap`
- Confirmed `POST /api/rooms` works when valid question data is provided

## What I changed

### 1. The client no longer depends on the browser fetching song data directly

Before:

- The host browser called the iTunes API itself
- If that browser request failed, room creation failed in the client

Now:

- The client sends only `hostName`, `genre`, `roundCount`, and `roundTime` to `POST /api/rooms`
- The Python server is responsible for fetching tracks and building questions

### 2. The client now tries multiple API base URLs

The frontend now tries these API origins when it makes requests:

- The current page origin, if the page is served over `http://` or `https://`
- `http://127.0.0.1:8000`
- `http://localhost:8000`

This helps when:

- The page was opened from `file://`
- `localhost` and `127.0.0.1` behave differently on the machine
- The browser is loading a cached page from a different origin than expected

### 3. The app now redirects `file://` opens to the served app

If `index.html` is opened directly from the filesystem, the client now redirects to:

- `http://127.0.0.1:8000/`

This avoids cross-origin POST issues and makes sure the browser is using the Python server as the page origin.

### 4. Network errors are more specific

If a fetch still fails, the message now includes the exact URLs the client tried.

## Most likely cause of the original issue

The generic `Failed to fetch` error was coming from the client during bootstrap in `loadBootstrap()`.

The server itself is serving `GET /api/bootstrap` correctly, so the failure was most likely on the browser side:

- the page was opened from the wrong origin
- the browser was using a stale cached script
- the client was trying an API base URL the browser could not reach

## How to run it

Use:

```powershell
python server.py
```

Or run the API on a custom port:

```powershell
python server.py --port 5500
```

Then open:

- `http://127.0.0.1:8000/`

Do not open `index.html` directly from the filesystem.

If the page still shows an error, do a hard refresh in the browser so the updated `app.js` is loaded.

## Client and server ports

Yes, the client page and the API can run on different ports.

Examples:

- Client page on `http://127.0.0.1:5500`
- API on `http://127.0.0.1:8000`

That is valid as long as:

- the client knows the API base URL
- the API allows cross-origin requests

This project already allows cross-origin requests with `Access-Control-Allow-Origin: *`.

If you want the simplest setup, serve both the page and the API from the same Python server and open that same port in the browser.

## API endpoints

### `GET /api/bootstrap`

Purpose:

- Returns bootstrap data needed for the landing page

Response shape:

```json
{
  "genres": [
    { "label": "Pop", "term": "pop" }
  ]
}
```

Used by the client:

- `init() -> loadBootstrap() -> apiRequest("/api/bootstrap")`

### `POST /api/rooms`

Purpose:

- Creates a new room and host session

Client request body:

```json
{
  "hostName": "DJ Nova",
  "genre": "pop",
  "roundCount": 5,
  "roundTime": 15
}
```

Server behavior:

- validates genre and round settings
- fetches tracks from the iTunes Search API
- builds the question set
- creates the room in memory
- creates host credentials

Response shape:

```json
{
  "roomCode": "ABC123",
  "hostId": "player-id",
  "hostToken": "auth-token",
  "state": {}
}
```

Used by the client:

- `handleCreateRoom()`

### `POST /api/rooms/{roomCode}/join`

Purpose:

- Adds a player to an existing lobby

Client request body:

```json
{
  "name": "Alex"
}
```

Response shape:

```json
{
  "playerId": "player-id",
  "authToken": "auth-token",
  "state": {}
}
```

Used by the client:

- `handleJoinRoom()`

### `GET /api/rooms/{roomCode}/state`

Purpose:

- Returns the current room state for the current authenticated player

Required headers:

- `X-Player-Id`
- `X-Auth-Token`
- `X-Role`

Response includes:

- room metadata
- player leaderboard data
- current phase
- current question
- selected answer for the current player
- reveal data when applicable

Used by the client:

- `pollRoom()`
- called once per second via `startPolling()`

### `POST /api/rooms/{roomCode}/start`

Purpose:

- Starts the game

Required headers:

- `X-Player-Id`
- `X-Auth-Token`
- `X-Role: host`

Used by the client:

- `handleStartGame()`

### `POST /api/rooms/{roomCode}/submit`

Purpose:

- Submits a player's selected answer for the current round

Request body:

```json
{
  "answerId": "track-id"
}
```

Required headers:

- `X-Player-Id`
- `X-Auth-Token`
- `X-Role: player`

Used by the client:

- `submitAnswer(answerId)`

### `POST /api/rooms/{roomCode}/next`

Purpose:

- Advances from reveal to the next round, or to the finished state

Required headers:

- `X-Player-Id`
- `X-Auth-Token`
- `X-Role: host`

Used by the client:

- `handleNextRound()`

## How the client communicates with the server

### Bootstrap

1. `init()` runs when `app.js` loads
2. `loadBootstrap()` calls `apiRequest("/api/bootstrap")`
3. The genre list is used to render the host form

### Host creates a room

1. The host submits the form
2. `handleCreateRoom()` sends `POST /api/rooms`
3. The response returns:
   - `roomCode`
   - `hostId`
   - `hostToken`
   - initial `state`
4. The client stores that session in `localStorage`
5. The client renders the dashboard and starts polling

### Player joins a room

1. The player submits room code and name
2. `handleJoinRoom()` sends `POST /api/rooms/{roomCode}/join`
3. The response returns:
   - `playerId`
   - `authToken`
   - initial `state`
4. The client stores the session and starts polling

### Ongoing sync

The app uses polling, not WebSockets.

1. `startPolling()` calls `pollRoom()` immediately
2. It then repeats every second with `setInterval`
3. `pollRoom()` sends `GET /api/rooms/{roomCode}/state`
4. The UI redraws from the returned room state

### Authenticated requests

The helper `authedRequest()` attaches these headers on protected requests:

- `Content-Type: application/json`
- `X-Player-Id`
- `X-Auth-Token`
- `X-Role`

These are used for:

- state polling
- starting the game
- submitting an answer
- advancing to the next round

## Current limitation to be aware of

Room creation still depends on the Python server being able to reach the iTunes API when the host creates a room.

If room creation fails with an error about loading songs, that is a separate issue from the original bootstrap fetch problem. In that case the frontend is working, but the backend cannot fetch external catalog data.
