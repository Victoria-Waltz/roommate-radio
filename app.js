const fallbackGenres = [
  { label: "Pop", term: "pop" },
  { label: "Hip-Hop", term: "hip-hop" },
  { label: "Rock", term: "rock" },
  { label: "Country", term: "country" },
  { label: "Dance", term: "dance" },
  { label: "R&B / Soul", term: "rnb" },
  { label: "Latin", term: "latin" },
  { label: "Alternative", term: "alternative" },
  { label: "Indie Pop", term: "indie-pop" },
  { label: "Electronic", term: "electronic" },
  { label: "Singer-Songwriter", term: "singer-songwriter" },
  { label: "Disco", term: "disco" },
  { label: "Jazz", term: "jazz" },
  { label: "Lana Del Rey", term: "lana-del-rey" },
];

const fallbackDecades = [
  { label: "All Decades", term: "all" },
  { label: "1970s", term: "1970s" },
  { label: "1980s", term: "1980s" },
  { label: "1990s", term: "1990s" },
  { label: "2000s", term: "2000s" },
  { label: "2010s", term: "2010s" },
  { label: "2020s", term: "2020s" },
];

const API_BASE_URL_CANDIDATES = getApiBaseUrls();

const state = {
  session: loadSession(),
  bootstrap: null,
  roomState: null,
  gameInstanceId: null,
  pollId: null,
  selectedAnswerId: null,
  feedbackMessage: "Welcome to Roommate Radio.",
};

const app = document.querySelector("#app");
const landingTemplate = document.querySelector("#landing-template");
const dashboardTemplate = document.querySelector("#dashboard-template");
const DEBUG_PREFIX = "[RoommateRadio]";

init();

async function init() {
  redirectToServedApp();
  await loadBootstrap();
  renderApp();

  if (state.session) {
    startPolling();
  }
}

function redirectToServedApp() {
  if (window.location.protocol !== "file:") {
    return;
  }

  window.location.replace("http://127.0.0.1:8000/");
}

async function loadBootstrap() {
  try {
    state.bootstrap = await apiRequest("/api/bootstrap");
  } catch (error) {
    state.feedbackMessage = `${error.message} Run \`python server.py\` and open http://127.0.0.1:8000.`;
    state.bootstrap = { genres: fallbackGenres, decades: fallbackDecades, offline: true };
  }
}

function renderApp() {
  if (state.session) {
    renderDashboard();
    return;
  }

  renderLanding();
}

function renderLanding() {
  app.innerHTML = "";
  app.appendChild(landingTemplate.content.cloneNode(true));

  const createForm = document.querySelector("#create-room-form");
  const joinForm = document.querySelector("#join-room-form");
  const genreSelect = createForm.querySelector('select[name="genre"]');
  const decadeSelect = createForm.querySelector('select[name="decade"]');
  const roundCountInput = createForm.querySelector('input[name="roundCount"]');
  const roundTimeInput = createForm.querySelector('input[name="roundTime"]');
  const roundCountValue = createForm.querySelector('[data-field="roundCountValue"]');
  const roundTimeValue = createForm.querySelector('[data-field="roundTimeValue"]');

  genreSelect.innerHTML = state.bootstrap.genres
    .map((genre) => `<option value="${genre.term}">${genre.label}</option>`)
    .join("");
  decadeSelect.innerHTML = state.bootstrap.decades
    .map((decade) => `<option value="${decade.term}">${decade.label}</option>`)
    .join("");

  if (!genreSelect.value && state.bootstrap.genres.length > 0) {
    genreSelect.value = state.bootstrap.genres[0].term;
  }
  if (!decadeSelect.value && state.bootstrap.decades.length > 0) {
    decadeSelect.value = state.bootstrap.decades[0].term;
  }

  const syncSliders = () => {
    roundCountValue.textContent = `${roundCountInput.value} rounds`;
    roundTimeValue.textContent = `${roundTimeInput.value} seconds`;
  };

  roundCountInput.addEventListener("input", syncSliders);
  roundTimeInput.addEventListener("input", syncSliders);
  syncSliders();

  createForm.addEventListener("submit", handleCreateRoom);
  joinForm.addEventListener("submit", handleJoinRoom);

  if (state.bootstrap.offline) {
    const notice = document.createElement("div");
    notice.className = "feedback-card";
    notice.textContent = state.feedbackMessage;
    createForm.appendChild(notice);
  }
}

function renderDashboard() {
  app.innerHTML = "";
  app.appendChild(dashboardTemplate.content.cloneNode(true));

  document.querySelector("#leave-room-button").addEventListener("click", leaveRoom);

  if (state.session.role === "host") {
    document.querySelector("#host-controls").classList.remove("hidden");
    document.querySelector("#start-game-button").addEventListener("click", handleStartGame);
    document.querySelector("#next-round-button").addEventListener("click", handleNextRound);
  }

  paintDashboard();
}

function paintDashboard() {
  const roomState = state.roomState;
  const roleLabel = document.querySelector("#role-label");
  const roomCodePill = document.querySelector("#room-code-pill");
  const sidebarGenre = document.querySelector("#sidebar-genre");
  const sidebarDecade = document.querySelector("#sidebar-decade");
  const sidebarPlayerCount = document.querySelector("#sidebar-player-count");
  const leaderboard = document.querySelector("#leaderboard");
  const phasePill = document.querySelector("#phase-pill");
  const roundLabel = document.querySelector("#round-label");
  const timerLabel = document.querySelector("#timer-label");
  const scoreLabel = document.querySelector("#score-label");
  const statusLabel = document.querySelector("#status-label");
  const promptTitle = document.querySelector("#prompt-title");
  const promptCopy = document.querySelector("#prompt-copy");
  const previewPlayer = document.querySelector("#preview-player");
  const answers = document.querySelector("#answers");
  const feedback = document.querySelector("#feedback");
  const endgameStage = document.querySelector("#endgame-stage");
  const startButton = document.querySelector("#start-game-button");
  const nextButton = document.querySelector("#next-round-button");

  roleLabel.textContent = state.session.role === "host" ? "Host Console" : "Player Screen";
  roomCodePill.textContent = state.session.roomCode;

  if (!roomState) {
    sidebarGenre.textContent = "-";
    sidebarDecade.textContent = "-";
    sidebarPlayerCount.textContent = "0";
    roundLabel.textContent = "0 / 0";
    timerLabel.textContent = "--";
    scoreLabel.textContent = "0";
    statusLabel.textContent = "Connecting";
    feedback.textContent = state.feedbackMessage;
    return;
  }

  sidebarGenre.textContent = roomState.genreLabel;
  sidebarDecade.textContent = roomState.decadeLabel;
  sidebarPlayerCount.textContent = String(roomState.players.length);
  phasePill.textContent = capitalize(roomState.phase);
  roundLabel.textContent = `${roomState.currentRoundNumber} / ${roomState.totalRounds}`;
  timerLabel.textContent = formatCountdown(roomState.secondsRemaining, roomState.phase);
  statusLabel.textContent = getStatusLabel(roomState.phase);
  feedback.textContent = getFeedbackMessage(roomState);

  const me = roomState.players.find((player) => player.id === state.session.playerId);
  scoreLabel.textContent = me ? String(me.score) : state.session.role === "host" ? "-" : "0";

  leaderboard.innerHTML = renderSidebarLeaderboard(roomState);

  if (roomState.question?.previewUrl) {
    if (previewPlayer.src !== roomState.question.previewUrl) {
      previewPlayer.src = roomState.question.previewUrl;
    }
  } else {
    previewPlayer.pause();
    previewPlayer.removeAttribute("src");
    previewPlayer.load();
  }

  promptTitle.textContent = getPromptTitle(roomState);
  promptCopy.textContent = getPromptCopy(roomState);

  renderAnswers(answers, roomState);
  renderEndgame(endgameStage, roomState);

  if (startButton) {
    startButton.disabled = roomState.phase !== "lobby" || roomState.players.length < 1;
  }

  if (nextButton) {
    nextButton.disabled = roomState.phase !== "reveal";
  }
}

function renderAnswers(container, roomState) {
  const question = roomState.question;
  const isPlayer = state.session.role === "player";
  const selected = roomState.myAnswerId ?? state.selectedAnswerId;
  const showReveal = roomState.phase === "reveal" || roomState.phase === "finished";

  if (!question?.answers?.length) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = "";
  container.classList.toggle("hidden", roomState.phase === "finished");

  question.answers.forEach((answer, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "answer-card";
    const isCorrect = answer.id === roomState.correctAnswerId;
    const isSelected = selected === answer.id;
    const answerLabel = showReveal
      ? isCorrect
        ? "Correct answer"
        : isSelected
          ? "Your pick"
          : `Option ${index + 1}`
      : `Option ${index + 1}`;

    button.innerHTML = `
      <span>${answerLabel}</span>
      <strong>${answer.title}</strong>
      <span>${answer.artist}</span>
    `;

    if (isSelected) {
      button.classList.add("selected");
    }

    if (showReveal) {
      if (isCorrect) {
        button.classList.add("correct");
      } else if (isSelected) {
        button.classList.add("incorrect");
      }
      button.classList.add("locked");
      button.disabled = true;
    } else if (!isPlayer || roomState.phase !== "round" || roomState.myAnswerId) {
      button.classList.add("locked");
      button.disabled = true;
    } else {
      button.addEventListener("click", () => submitAnswer(answer.id));
    }

    container.appendChild(button);
  });
}

function renderEndgame(container, roomState) {
  if (!container) {
    return;
  }

  const isFinished = roomState.phase === "finished";
  container.classList.toggle("hidden", !isFinished);

  if (!isFinished) {
    clearEndgameView();
    return;
  }

  const podium = document.querySelector("#podium");
  const myResults = document.querySelector("#my-results");
  const fullLeaderboard = document.querySelector("#full-leaderboard");
  const postGameActions = document.querySelector("#post-game-actions");
  const celebrationBanner = document.querySelector("#celebration-banner");
  const topThree = roomState.players.slice(0, 3);
  const myPlayer = roomState.players.find((player) => player.id === state.session.playerId);
  const winner = roomState.winner;
  const didWin = winner && winner.id === state.session.playerId;

  celebrationBanner.innerHTML = `
    <div class="celebration-copy ${didWin ? "winner-glow" : ""}">
      <p class="eyebrow">Final Results</p>
      <h2>${didWin ? "You Won!" : "Game Over"}</h2>
      <p>${winner ? `${winner.name} takes the crown with ${winner.score} points.` : "Final standings are locked in."}</p>
      <div class="confetti-strip" aria-hidden="true">
        ${Array.from({ length: 18 }, (_, index) => `<span style="--piece:${index};"></span>`).join("")}
      </div>
    </div>
  `;

  podium.innerHTML = topThree.length
    ? topThree
        .map((player, index) => {
          const rank = index + 1;
          return `
            <article class="podium-card rank-${rank} ${player.id === winner?.id ? "winner-glow" : ""}">
              <span class="podium-rank">${getOrdinal(rank)}</span>
              <strong>${player.name}</strong>
              <span>${player.score} pts</span>
              <small>${player.correctAnswers} correct • Best streak ${player.bestStreak}</small>
            </article>
          `;
        })
        .join("")
    : `<article class="feedback-card">No player scores yet.</article>`;

  myResults.innerHTML = `
    <div class="my-results-head">
      <div>
        <p class="eyebrow">Your Result</p>
        <h3>${state.session.role === "host" ? "Host view" : `Rank #${roomState.myRank ?? "-"}`}</h3>
      </div>
      <span class="pill alt">${state.session.role === "host" ? "Spectator" : `${roomState.myStats.score ?? 0} pts`}</span>
    </div>
    <div class="result-stats">
      <div class="status-card">
        <span>Total score</span>
        <strong>${roomState.myStats.score ?? "-"}</strong>
      </div>
      <div class="status-card">
        <span>Correct answers</span>
        <strong>${roomState.myStats.correctAnswers ?? "-"}</strong>
      </div>
      <div class="status-card">
        <span>Best streak</span>
        <strong>${roomState.myStats.bestStreak ?? "-"}</strong>
      </div>
    </div>
    ${
      myPlayer
        ? `<p class="result-summary">${didWin ? "You finished on top. Queue up another round and defend the title." : `You finished ${getOrdinal(roomState.myRank)} with ${myPlayer.correctAnswers} correct answers.`}</p>`
        : `<p class="result-summary">The host can launch another showdown or start over with a fresh room.</p>`
    }
  `;

  fullLeaderboard.innerHTML = `
    <div class="player-list-header">
      <h3>Full Leaderboard</h3>
      <span class="pill">${roomState.players.length} players</span>
    </div>
    <div class="leaderboard leaderboard-finished">
      ${roomState.players
        .map(
          (player, index) => `
            <div class="leaderboard-item ${player.id === state.session.playerId ? "current-player" : ""}">
              <div>
                <strong>${index + 1}. ${player.name}</strong>
                <span>${player.correctAnswers} correct • Best streak ${player.bestStreak}</span>
              </div>
              <strong>${player.score}</strong>
            </div>
          `
        )
        .join("")}
    </div>
  `;

  const actionButtons = [];

  if (state.session.role === "host") {
    actionButtons.push(`<button type="button" id="play-again-button" class="primary-button">Play Again</button>`);
    actionButtons.push(`<button type="button" id="start-new-game-button" class="secondary-button">Start New Game</button>`);
  }

  actionButtons.push(`<button type="button" id="leave-room-finished-button" class="ghost-button">Leave Room</button>`);

  postGameActions.innerHTML = actionButtons.join("");

  document.querySelector("#leave-room-finished-button").addEventListener("click", leaveRoom);

  if (state.session.role === "host") {
    console.info(`${DEBUG_PREFIX} attaching Play Again handler`, {
      roomCode: state.session.roomCode,
      gameInstanceId: roomState.gameInstanceId,
    });
    document.querySelector("#play-again-button").addEventListener("click", handleRestartGame);
    document.querySelector("#start-new-game-button").addEventListener("click", leaveRoom);
  }
}

function renderSidebarLeaderboard(roomState) {
  if (!roomState.players.length) {
    return `<div class="leaderboard-item"><span>No players yet</span><strong>0</strong></div>`;
  }

  if (roomState.phase === "lobby") {
    return roomState.players
      .map(
        (player) => `
          <div class="leaderboard-item">
            <div>
              <strong>${player.name}</strong>
              <span>Ready for the next game</span>
            </div>
            <strong>0</strong>
          </div>
        `
      )
      .join("");
  }

  return roomState.players
    .map(
      (player, index) => `
        <div class="leaderboard-item">
          <div>
            <strong>${index + 1}. ${player.name}</strong>
            <span>${player.hasAnswered ? "Locked in" : "Waiting"}</span>
          </div>
          <strong>${player.score}</strong>
        </div>
      `
    )
    .join("");
}

function clearEndgameView() {
  const celebrationBanner = document.querySelector("#celebration-banner");
  const podium = document.querySelector("#podium");
  const myResults = document.querySelector("#my-results");
  const fullLeaderboard = document.querySelector("#full-leaderboard");
  const postGameActions = document.querySelector("#post-game-actions");

  if (celebrationBanner) {
    celebrationBanner.innerHTML = "";
  }
  if (podium) {
    podium.innerHTML = "";
  }
  if (myResults) {
    myResults.innerHTML = "";
  }
  if (fullLeaderboard) {
    fullLeaderboard.innerHTML = "";
  }
  if (postGameActions) {
    postGameActions.innerHTML = "";
  }
}

async function handleCreateRoom(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);

  try {
    const room = await apiRequest("/api/rooms", {
      method: "POST",
      body: JSON.stringify({
        hostName: form.get("hostName").trim(),
        genre: form.get("genre"),
        decade: form.get("decade"),
        roundCount: Number(form.get("roundCount")),
        roundTime: Number(form.get("roundTime")),
      }),
    });

    state.session = {
      roomCode: room.roomCode,
      playerId: room.hostId,
      role: "host",
      authToken: room.hostToken,
    };
    saveSession();
    state.roomState = room.state;
    state.gameInstanceId = room.state.gameInstanceId;
    state.feedbackMessage = `Room ${room.roomCode} is ready. Share the code and start when players join.`;
    renderApp();
    startPolling();
  } catch (error) {
    window.alert(error.message);
  }
}

async function handleJoinRoom(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const roomCode = form.get("roomCode").trim().toUpperCase();

  try {
    const player = await apiRequest(`/api/rooms/${roomCode}/join`, {
      method: "POST",
      body: JSON.stringify({
        name: form.get("playerName").trim(),
      }),
    });

    state.session = {
      roomCode,
      playerId: player.playerId,
      role: "player",
      authToken: player.authToken,
    };
    saveSession();
    state.roomState = player.state;
    state.gameInstanceId = player.state.gameInstanceId;
    state.feedbackMessage = `Joined room ${roomCode}. Waiting for the host to kick things off.`;
    renderApp();
    startPolling();
  } catch (error) {
    window.alert(error.message);
  }
}

async function handleStartGame() {
  await authedRequest(`/api/rooms/${state.session.roomCode}/start`, { method: "POST" });
  await pollRoom();
}

async function handleNextRound() {
  await authedRequest(`/api/rooms/${state.session.roomCode}/next`, { method: "POST" });
  await pollRoom();
}

async function handleRestartGame() {
  const playAgainButton = document.querySelector("#play-again-button");
  console.info(`${DEBUG_PREFIX} Play Again clicked`, {
    roomCode: state.session.roomCode,
    gameInstanceId: state.roomState?.gameInstanceId,
  });

  if (playAgainButton) {
    playAgainButton.disabled = true;
    playAgainButton.textContent = "Restarting...";
  }

  try {
    const response = await authedRequest(`/api/rooms/${state.session.roomCode}/restart`, {
      method: "POST",
    });
    console.info(`${DEBUG_PREFIX} restart response received`, response);
    applyRoomState(response.state, { source: "restart-response" });
    startPolling();
  } catch (error) {
    console.error(`${DEBUG_PREFIX} Play Again failed`, error);
    window.alert(error.message);
  } finally {
    const refreshedPlayAgainButton = document.querySelector("#play-again-button");
    if (refreshedPlayAgainButton) {
      refreshedPlayAgainButton.disabled = false;
      refreshedPlayAgainButton.textContent = "Play Again";
    }
  }
}

async function submitAnswer(answerId) {
  state.selectedAnswerId = answerId;
  paintDashboard();

  try {
    await authedRequest(`/api/rooms/${state.session.roomCode}/submit`, {
      method: "POST",
      body: JSON.stringify({ answerId }),
    });
    await pollRoom();
  } catch (error) {
    window.alert(error.message);
  }
}

function leaveRoom() {
  stopPolling();
  state.session = null;
  state.roomState = null;
  state.gameInstanceId = null;
  state.selectedAnswerId = null;
  saveSession();
  renderApp();
}

function startPolling() {
  stopPolling();
  pollRoom();
  state.pollId = window.setInterval(pollRoom, 1000);
}

function stopPolling() {
  if (state.pollId) {
    window.clearInterval(state.pollId);
    state.pollId = null;
  }
}

async function pollRoom() {
  if (!state.session) {
    return;
  }

  try {
    const nextRoomState = await authedRequest(`/api/rooms/${state.session.roomCode}/state`);
    applyRoomState(nextRoomState, { source: "poll" });
  } catch (error) {
    if (shouldResetSession(error)) {
      const previousRoomCode = state.session.roomCode;
      stopPolling();
      state.session = null;
      state.roomState = null;
      state.gameInstanceId = null;
      state.selectedAnswerId = null;
      saveSession();
      state.feedbackMessage = `Your previous room ${previousRoomCode} is no longer active. Create a new game or join with a fresh code.`;
      renderApp();
      return;
    }

    state.feedbackMessage = error.message;
    if (document.querySelector("#feedback")) {
      document.querySelector("#feedback").textContent = error.message;
    }
  }
}

async function authedRequest(path, options = {}) {
  return apiRequest(path, {
    ...options,
    headers: {
      ...(options.headers || {}),
      "Content-Type": "application/json",
      "X-Player-Id": state.session.playerId,
      "X-Auth-Token": state.session.authToken,
      "X-Role": state.session.role,
    },
  });
}

async function apiRequest(path, options = {}) {
  const requestUrls = path.startsWith("http")
    ? [path]
    : API_BASE_URL_CANDIDATES.map((baseUrl) => new URL(path, baseUrl).toString());

  let lastNetworkError = null;

  for (const requestUrl of requestUrls) {
    try {
      console.info(`${DEBUG_PREFIX} request`, {
        method: options.method || "GET",
        url: requestUrl,
      });
      const response = await fetch(requestUrl, options);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const shouldTryNext =
          requestUrls.length > 1 &&
          (response.status === 404 ||
            response.status === 405 ||
            response.status === 501 ||
            !String(requestUrl).startsWith("http://127.0.0.1:8000") &&
              !String(requestUrl).startsWith("http://localhost:8000"));

        if (shouldTryNext) {
          continue;
        }

        throw new Error(data.error || `Request failed with status ${response.status}.`);
      }

      console.info(`${DEBUG_PREFIX} response`, {
        method: options.method || "GET",
        url: requestUrl,
        status: response.status,
        data,
      });
      return data;
    } catch (error) {
      if (error instanceof TypeError) {
        console.warn(`${DEBUG_PREFIX} network error`, {
          method: options.method || "GET",
          url: requestUrl,
          error: error.message,
        });
        lastNetworkError = error;
        continue;
      }

      throw error;
    }
  }

  throw new Error(
    `${lastNetworkError?.message || "Failed to fetch"} Tried ${requestUrls.join(", ")}.`
  );
}

function getApiBaseUrls() {
  const urls = [];

  if (window.location.protocol !== "file:") {
    urls.push(window.location.origin);
  }

  urls.push("http://127.0.0.1:8000");
  urls.push("http://localhost:8000");

  return [...new Set(urls)];
}

function loadSession() {
  try {
    const raw = window.localStorage.getItem("beat-blitz-session");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession() {
  if (!state.session) {
    window.localStorage.removeItem("beat-blitz-session");
    return;
  }

  window.localStorage.setItem("beat-blitz-session", JSON.stringify(state.session));
}

function formatCountdown(secondsRemaining, phase) {
  if (phase !== "round") {
    return phase === "finished" ? "Done" : "--";
  }

  return `${Math.max(0, secondsRemaining)}s`;
}

function getStatusLabel(phase) {
  if (phase === "lobby") {
    return "Lobby";
  }
  if (phase === "round") {
    return "Live";
  }
  if (phase === "reveal") {
    return "Reveal";
  }
  return "Finished";
}

function getPromptTitle(roomState) {
  if (roomState.phase === "lobby") {
    return "Waiting for the room to start.";
  }
  if (roomState.phase === "finished") {
    return roomState.winner ? `${roomState.winner.name} wins the room.` : "Game complete.";
  }
  return "Guess the song title";
}

function getPromptCopy(roomState) {
  if (roomState.phase === "lobby") {
    const filterNotice = roomState.filterNotice ? ` ${roomState.filterNotice}` : "";
    return state.session.role === "host"
      ? `Start when everyone is in the room.${filterNotice}`
      : `You are in. The host will begin shortly.${filterNotice}`;
  }
  if (roomState.phase === "round") {
    return state.session.role === "player"
      ? roomState.myAnswerId
        ? "Answer locked in. Sit tight for the reveal."
        : "Play the preview and tap the song you think is right."
      : "The round is live. Watch the room and advance when the reveal is ready.";
  }
  if (roomState.phase === "reveal") {
    return `Correct answer: ${roomState.correctAnswerTitle} by ${roomState.correctAnswerArtist}.`;
  }
  if (roomState.winner?.id === state.session.playerId) {
    return "Victory secured. Enjoy the confetti and run it back.";
  }
  if (roomState.winner) {
    return `${roomState.winner.name} takes the win. Ready for a rematch?`;
  }
  return "Share the leaderboard and start a fresh room for another playlist.";
}

function getFeedbackMessage(roomState) {
  if (roomState.phase === "lobby") {
    const baseMessage = state.session.role === "host"
      ? "Share the room code and wait for at least one player."
      : "Joined successfully. Waiting for the host.";
    return roomState.filterNotice ? `${baseMessage} ${roomState.filterNotice}` : baseMessage;
  }
  if (roomState.phase === "round") {
    if (state.session.role === "host") {
      return `${roomState.answeredCount} of ${roomState.players.length} players have answered.`;
    }
    return roomState.myAnswerId ? "Your guess is locked." : "Choose your answer before time runs out.";
  }
  if (roomState.phase === "reveal") {
    return `${roomState.correctAnswerTitle} by ${roomState.correctAnswerArtist}. Host can move to the next round.`;
  }
  if (roomState.winner?.id === state.session.playerId) {
    return "Champion status unlocked.";
  }
  if (roomState.winner) {
    return `${roomState.winner.name} finishes first with ${roomState.winner.score} points.`;
  }
  return "Final standings are in.";
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function didEnterNewGameCycle(previousRoomState, nextRoomState) {
  return (
    Boolean(previousRoomState?.gameInstanceId) &&
    Boolean(nextRoomState?.gameInstanceId) &&
    previousRoomState.gameInstanceId !== nextRoomState.gameInstanceId
  );
}

function applyRoomState(nextRoomState, { source } = {}) {
  const enteredNewCycle = didEnterNewGameCycle(state.roomState, nextRoomState);

  if (enteredNewCycle) {
    console.info(`${DEBUG_PREFIX} detected new game cycle`, {
      source,
      previousGameInstanceId: state.roomState?.gameInstanceId,
      nextGameInstanceId: nextRoomState.gameInstanceId,
    });
    resetTransientGameState(nextRoomState);
  }

  state.roomState = nextRoomState;
  state.gameInstanceId = nextRoomState.gameInstanceId;

  if (state.roomState.myAnswerId) {
    state.selectedAnswerId = state.roomState.myAnswerId;
  } else if (state.roomState.phase === "lobby" || state.roomState.phase === "round") {
    state.selectedAnswerId = null;
  }

  if (document.querySelector("#role-label")) {
    paintDashboard();
  }
}

function resetTransientGameState(roomState) {
  console.info(`${DEBUG_PREFIX} resetting transient UI state`, {
    roomCode: state.session?.roomCode,
    gameInstanceId: roomState.gameInstanceId,
    phase: roomState.phase,
  });
  state.selectedAnswerId = null;

  if (roomState.phase === "lobby") {
    state.feedbackMessage =
      state.session.role === "host"
        ? `Room ${state.session.roomCode} is reset. Start when everyone is ready for the rematch.`
        : `The host restarted the game. You're back in the lobby for a fresh round.`;
  }
}

function shouldResetSession(error) {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("room not found") ||
    message.includes("not authorized") ||
    message.includes("not authorised") ||
    message.includes("missing authentication headers")
  );
}

function getOrdinal(value) {
  if (value == null) {
    return "-";
  }

  const remainder = value % 100;
  if (remainder >= 11 && remainder <= 13) {
    return `${value}th`;
  }

  const lastDigit = value % 10;
  if (lastDigit === 1) {
    return `${value}st`;
  }
  if (lastDigit === 2) {
    return `${value}nd`;
  }
  if (lastDigit === 3) {
    return `${value}rd`;
  }

  return `${value}th`;
}
