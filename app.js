const fallbackGenres = [
  { label: "Pop", term: "pop" },
  { label: "Hip-Hop", term: "hip-hop" },
  { label: "Rock", term: "rock" },
  { label: "Country", term: "country" },
  { label: "Dance", term: "dance" },
  { label: "R&B / Soul", term: "rnb" },
  { label: "Latin", term: "latin" },
  { label: "Alternative", term: "alternative" },
];

const state = {
  session: loadSession(),
  bootstrap: null,
  roomState: null,
  pollId: null,
  selectedAnswerId: null,
  feedbackMessage: "Welcome to Roommate Radio.",
};

const app = document.querySelector("#app");
const landingTemplate = document.querySelector("#landing-template");
const dashboardTemplate = document.querySelector("#dashboard-template");

init();

async function init() {
  await loadBootstrap();
  renderApp();

  if (state.session) {
    startPolling();
  }
}

async function loadBootstrap() {
  try {
    state.bootstrap = await apiRequest("/api/bootstrap");
  } catch (error) {
    state.feedbackMessage = `${error.message} Run \`python server.py\` and open http://127.0.0.1:8000.`;
    state.bootstrap = { genres: fallbackGenres, offline: true };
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
  const roundCountInput = createForm.querySelector('input[name="roundCount"]');
  const roundTimeInput = createForm.querySelector('input[name="roundTime"]');
  const roundCountValue = createForm.querySelector('[data-field="roundCountValue"]');
  const roundTimeValue = createForm.querySelector('[data-field="roundTimeValue"]');

  genreSelect.innerHTML = state.bootstrap.genres
    .map((genre) => `<option value="${genre.term}">${genre.label}</option>`)
    .join("");

  if (!genreSelect.value && state.bootstrap.genres.length > 0) {
    genreSelect.value = state.bootstrap.genres[0].term;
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
  const startButton = document.querySelector("#start-game-button");
  const nextButton = document.querySelector("#next-round-button");

  roleLabel.textContent = state.session.role === "host" ? "Host Console" : "Player Screen";
  roomCodePill.textContent = state.session.roomCode;

  if (!roomState) {
    sidebarGenre.textContent = "-";
    sidebarPlayerCount.textContent = "0";
    roundLabel.textContent = "0 / 0";
    timerLabel.textContent = "--";
    scoreLabel.textContent = "0";
    statusLabel.textContent = "Connecting";
    feedback.textContent = state.feedbackMessage;
    return;
  }

  sidebarGenre.textContent = roomState.genreLabel;
  sidebarPlayerCount.textContent = String(roomState.players.length);
  phasePill.textContent = capitalize(roomState.phase);
  roundLabel.textContent = `${roomState.currentRoundNumber} / ${roomState.totalRounds}`;
  timerLabel.textContent = formatCountdown(roomState.secondsRemaining, roomState.phase);
  statusLabel.textContent = getStatusLabel(roomState.phase);
  feedback.textContent = getFeedbackMessage(roomState);

  const me = roomState.players.find((player) => player.id === state.session.playerId);
  scoreLabel.textContent = me ? String(me.score) : state.session.role === "host" ? "-" : "0";

  leaderboard.innerHTML = roomState.players.length
    ? roomState.players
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
        .join("")
    : `<div class="leaderboard-item"><span>No players yet</span><strong>0</strong></div>`;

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

  question.answers.forEach((answer, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "answer-card";
    button.innerHTML = `
      <span>Option ${index + 1}</span>
      <strong>${answer.title}</strong>
      <span>${answer.artist}</span>
    `;

    if (selected === answer.id) {
      button.classList.add("selected");
    }

    if (showReveal) {
      if (answer.id === roomState.correctAnswerId) {
        button.classList.add("correct");
      } else if (selected === answer.id) {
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

async function handleCreateRoom(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const genre = form.get("genre");
  const roundCount = Number(form.get("roundCount"));
  const roundTime = Number(form.get("roundTime"));

  try {
    const tracks = await fetchTracksForGenre(genre);
    const questions = buildQuestions(tracks, roundCount);
    const room = await apiRequest("/api/rooms", {
      method: "POST",
      body: JSON.stringify({
        hostName: form.get("hostName").trim(),
        genre,
        roundCount,
        roundTime,
        questions,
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
    state.roomState = await authedRequest(`/api/rooms/${state.session.roomCode}/state`);
    if (state.roomState.myAnswerId) {
      state.selectedAnswerId = state.roomState.myAnswerId;
    }
    if (document.querySelector("#role-label")) {
      paintDashboard();
    }
  } catch (error) {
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
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }

  return data;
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
    return "Game complete.";
  }
  return "Guess the song title";
}

function getPromptCopy(roomState) {
  if (roomState.phase === "lobby") {
    return state.session.role === "host"
      ? "Start when everyone is in the room."
      : "You are in. The host will begin shortly.";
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
  return "Share the leaderboard and start a fresh room for another playlist.";
}

function getFeedbackMessage(roomState) {
  if (roomState.phase === "lobby") {
    return state.session.role === "host"
      ? "Share the room code and wait for at least one player."
      : "Joined successfully. Waiting for the host.";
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
  return "Final standings are in.";
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

async function fetchTracksForGenre(genre) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    genre
  )}&media=music&entity=song&limit=50`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("The host browser could not load songs for that genre.");
  }

  const data = await response.json();
  const tracks = data.results.filter(
    (track) =>
      track.previewUrl &&
      track.trackName &&
      track.artistName &&
      track.trackId
  );

  if (tracks.length < 12) {
    throw new Error("That genre did not return enough preview tracks. Try another one.");
  }

  return tracks;
}

function buildQuestions(tracks, roundCount) {
  const shuffledTracks = shuffle([...tracks]);
  const questions = [];

  for (let round = 0; round < roundCount; round += 1) {
    const correctTrack = shuffledTracks[round];
    const decoys = shuffledTracks
      .filter((track) => track.trackId !== correctTrack.trackId)
      .slice(roundCount + round * 3, roundCount + round * 3 + 3);

    if (decoys.length < 3) {
      break;
    }

    questions.push({
      previewUrl: correctTrack.previewUrl,
      correctAnswerId: correctTrack.trackId,
      correctAnswerTitle: correctTrack.trackName,
      correctAnswerArtist: correctTrack.artistName,
      answers: shuffle([
        {
          id: correctTrack.trackId,
          title: correctTrack.trackName,
          artist: correctTrack.artistName,
        },
        ...decoys.map((track) => ({
          id: track.trackId,
          title: track.trackName,
          artist: track.artistName,
        })),
      ]),
    });
  }

  if (questions.length < roundCount) {
    throw new Error("The host browser could not build enough rounds from that genre.");
  }

  return questions;
}

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }

  return items;
}
