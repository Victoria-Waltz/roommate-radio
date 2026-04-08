import argparse
import json
import os
import random
import string
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


DEFAULT_HOST = "0.0.0.0"
DEFAULT_PORT = 8000
CATALOG_LIMIT = 200
MAX_ROOM_AGE_SECONDS = 60 * 60 * 8
STATIC_ROOT = Path(__file__).resolve().parent

GENRES = [
    {"label": "Pop", "term": "pop", "query": "pop"},
    {"label": "Hip-Hop", "term": "hip-hop", "query": "hip hop"},
    {"label": "Rock", "term": "rock", "query": "rock"},
    {"label": "Country", "term": "country", "query": "country"},
    {"label": "Dance", "term": "dance", "query": "dance"},
    {"label": "R&B / Soul", "term": "rnb", "query": "rnb soul"},
    {"label": "Latin", "term": "latin", "query": "latin"},
    {"label": "Alternative", "term": "alternative", "query": "alternative"},
    {"label": "Indie Pop", "term": "indie-pop", "query": "indie pop"},
    {"label": "Electronic", "term": "electronic", "query": "electronic"},
    {"label": "Singer-Songwriter", "term": "singer-songwriter", "query": "singer songwriter"},
    {"label": "Disco", "term": "disco", "query": "disco"},
    {"label": "Jazz", "term": "jazz", "query": "jazz"},
    {"label": "Lana Del Rey", "term": "lana-del-rey", "query": "lana del rey"},
]

DECADES = [
    {"label": "All Decades", "term": "all", "startYear": None, "endYear": None},
    {"label": "1970s", "term": "1970s", "startYear": 1970, "endYear": 1979},
    {"label": "1980s", "term": "1980s", "startYear": 1980, "endYear": 1989},
    {"label": "1990s", "term": "1990s", "startYear": 1990, "endYear": 1999},
    {"label": "2000s", "term": "2000s", "startYear": 2000, "endYear": 2009},
    {"label": "2010s", "term": "2010s", "startYear": 2010, "endYear": 2019},
    {"label": "2020s", "term": "2020s", "startYear": 2020, "endYear": 2029},
]

ROOMS = {}
ROOM_LOCK = threading.Lock()


def now_seconds():
    return time.time()


def random_code(length=6):
    alphabet = string.ascii_uppercase + string.digits
    return "".join(random.choice(alphabet) for _ in range(length))


def shuffle(items):
    items = list(items)
    random.shuffle(items)
    return items


def json_response(handler, payload, status=HTTPStatus.OK):
    body = json.dumps(payload).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.end_headers()
    handler.wfile.write(body)


def read_json(handler):
    length = int(handler.headers.get("Content-Length", 0))
    if length == 0:
        return {}
    body = handler.rfile.read(length)
    return json.loads(body.decode("utf-8"))


def clean_name(value, fallback):
    value = (value or "").strip()
    if not value:
        return fallback
    return value[:20]


def genre_by_term(term):
    return next((genre for genre in GENRES if genre["term"] == term), None)


def decade_by_term(term):
    return next((decade for decade in DECADES if decade["term"] == term), DECADES[0])


def release_year(value):
    if not value:
        return None
    year_fragment = str(value)[:4]
    if year_fragment.isdigit():
        return int(year_fragment)
    return None


def filter_tracks_by_decade(tracks, decade):
    if decade["term"] == "all":
        return tracks

    return [
        track
        for track in tracks
        if track.get("releaseYear")
        and decade["startYear"] <= track["releaseYear"] <= decade["endYear"]
    ]


def fetch_tracks(genre):
    query = urllib.parse.urlencode(
        {
            "term": genre["query"],
            "media": "music",
            "entity": "song",
            "limit": CATALOG_LIMIT,
        }
    )
    url = f"https://itunes.apple.com/search?{query}"

    with urllib.request.urlopen(url, timeout=10) as response:
        data = json.loads(response.read().decode("utf-8"))

    tracks = []
    seen_ids = set()

    for track in data.get("results", []):
        track_id = track.get("trackId")
        preview_url = track.get("previewUrl")
        title = track.get("trackName")
        artist = track.get("artistName")

        if not track_id or not preview_url or not title or not artist or track_id in seen_ids:
            continue

        tracks.append(
            {
                "id": track_id,
                "title": title,
                "artist": artist,
                "previewUrl": preview_url,
                "releaseYear": release_year(track.get("releaseDate")),
            }
        )
        seen_ids.add(track_id)

    return tracks


def prepare_room_questions(genre, requested_decade_term, round_count):
    requested_decade = decade_by_term(requested_decade_term)
    tracks = fetch_tracks(genre)
    minimum_tracks = round_count * 4

    filtered_tracks = filter_tracks_by_decade(tracks, requested_decade)
    applied_decade = requested_decade
    filter_notice = None

    if requested_decade["term"] != "all" and len(filtered_tracks) < minimum_tracks:
        filtered_tracks = tracks
        applied_decade = decade_by_term("all")
        filter_notice = (
            f"Not enough {requested_decade['label']} {genre['label']} previews were available, "
            "so this room is using all decades instead."
        )

    if len(filtered_tracks) < minimum_tracks:
        raise ValueError(
            f"Not enough preview-ready tracks were returned for {genre['label']}. "
            "Try another genre or broaden the decade filter."
        )

    return build_questions(filtered_tracks, round_count), requested_decade, applied_decade, filter_notice


def build_questions(tracks, round_count):
    pool = shuffle(tracks)
    questions = []

    for index in range(round_count):
        correct_track = pool[index]
        decoys = pool[round_count + index * 3 : round_count + index * 3 + 3]

        if len(decoys) < 3:
            break

        answers = shuffle(
            [
                {
                    "id": correct_track["id"],
                    "title": correct_track["title"],
                    "artist": correct_track["artist"],
                },
                *[
                    {
                        "id": decoy["id"],
                        "title": decoy["title"],
                        "artist": decoy["artist"],
                    }
                    for decoy in decoys
                ],
            ]
        )

        questions.append(
            {
                "previewUrl": correct_track["previewUrl"],
                "correctAnswerId": correct_track["id"],
                "correctAnswerTitle": correct_track["title"],
                "correctAnswerArtist": correct_track["artist"],
                "answers": answers,
            }
        )

    if len(questions) < round_count:
        raise ValueError("Not enough preview-ready tracks were returned for that genre.")

    return questions


def normalize_questions(raw_questions, round_count):
    if not isinstance(raw_questions, list) or len(raw_questions) < round_count:
        raise ValueError("The host did not provide enough questions.")

    questions = []
    for question in raw_questions[:round_count]:
        answers = question.get("answers", [])
        if len(answers) != 4:
            raise ValueError("Each question needs exactly four answer choices.")

        normalized_answers = []
        for answer in answers:
            if not answer.get("id") or not answer.get("title") or not answer.get("artist"):
                raise ValueError("Each answer choice needs an id, title, and artist.")
            normalized_answers.append(
                {
                    "id": answer["id"],
                    "title": answer["title"],
                    "artist": answer["artist"],
                }
            )

        if (
            not question.get("previewUrl")
            or not question.get("correctAnswerId")
            or not question.get("correctAnswerTitle")
            or not question.get("correctAnswerArtist")
        ):
            raise ValueError("Each question needs preview and correct-answer metadata.")

        questions.append(
            {
                "previewUrl": question["previewUrl"],
                "correctAnswerId": question["correctAnswerId"],
                "correctAnswerTitle": question["correctAnswerTitle"],
                "correctAnswerArtist": question["correctAnswerArtist"],
                "answers": normalized_answers,
            }
        )

    return questions


def create_room(host_name, genre_term, decade_term, round_count, round_time, prepared_questions=None):
    genre = genre_by_term(genre_term)
    if not genre:
        raise ValueError("Unsupported genre.")

    if prepared_questions:
        questions = normalize_questions(prepared_questions, round_count)
        requested_decade = decade_by_term(decade_term)
        applied_decade = requested_decade
        filter_notice = None
    else:
        questions, requested_decade, applied_decade, filter_notice = prepare_room_questions(
            genre,
            decade_term,
            round_count,
        )

    room_code = random_code()
    while room_code in ROOMS:
        room_code = random_code()

    host_id = uuid.uuid4().hex
    host_token = uuid.uuid4().hex
    host_player = {
        "id": host_id,
        "name": clean_name(host_name, "Host"),
        "score": 0,
        "correctAnswers": 0,
        "currentStreak": 0,
        "bestStreak": 0,
        "isHost": True,
        "authToken": host_token,
    }

    room = {
        "roomCode": room_code,
        "genreLabel": genre["label"],
        "genreTerm": genre["term"],
        "requestedDecadeLabel": requested_decade["label"],
        "requestedDecadeTerm": requested_decade["term"],
        "decadeLabel": applied_decade["label"],
        "decadeTerm": applied_decade["term"],
        "filterNotice": filter_notice,
        "roundCount": round_count,
        "roundTime": round_time,
        "gameInstanceId": uuid.uuid4().hex,
        "questions": questions,
        "currentRoundIndex": -1,
        "phase": "lobby",
        "roundEndsAt": None,
        "revealedAt": None,
        "players": [host_player],
        "answersByRound": {},
        "createdAt": now_seconds(),
        "updatedAt": now_seconds(),
    }

    ROOMS[room_code] = room
    return room, host_player


def find_room(room_code):
    room = ROOMS.get(room_code.upper())
    if not room:
        raise KeyError("Room not found.")
    return room


def public_players(room, current_player_id=None):
    if room["phase"] == "lobby":
        rankings = list(room["players"])
    else:
        rankings = sorted(room["players"], key=lambda player: player["score"], reverse=True)
    current_answers = room["answersByRound"].get(room["currentRoundIndex"], {})

    players = []
    for player in rankings:
        if player["isHost"]:
            continue

        players.append(
            {
                "id": player["id"],
                "name": player["name"],
                "score": player["score"],
                "correctAnswers": player["correctAnswers"],
                "currentStreak": player["currentStreak"],
                "bestStreak": player["bestStreak"],
                "hasAnswered": player["id"] in current_answers,
                "isCurrentPlayer": player["id"] == current_player_id,
            }
        )

    return players


def current_question(room):
    if room["currentRoundIndex"] < 0 or room["currentRoundIndex"] >= len(room["questions"]):
        return None
    return room["questions"][room["currentRoundIndex"]]


def current_answer_map(room):
    return room["answersByRound"].setdefault(room["currentRoundIndex"], {})


def answered_count(room):
    answers = room["answersByRound"].get(room["currentRoundIndex"], {})
    player_count = len([player for player in room["players"] if not player["isHost"]])
    return min(len(answers), player_count)


def advance_room_if_needed(room):
    if room["phase"] != "round":
        return

    if room["roundEndsAt"] and now_seconds() >= room["roundEndsAt"]:
        room["phase"] = "reveal"
        room["revealedAt"] = now_seconds()
        room["updatedAt"] = now_seconds()
        return

    player_count = len([player for player in room["players"] if not player["isHost"]])
    if player_count > 0 and answered_count(room) >= player_count:
        room["phase"] = "reveal"
        room["revealedAt"] = now_seconds()
        room["updatedAt"] = now_seconds()


def serialize_room(room, current_player_id):
    advance_room_if_needed(room)
    question = current_question(room)
    answers = room["answersByRound"].get(room["currentRoundIndex"], {})
    selected_answer = answers.get(current_player_id)
    players = public_players(room, current_player_id=current_player_id)
    my_player = next((player for player in players if player["id"] == current_player_id), None)
    my_rank = None
    winner = None

    if room["phase"] != "lobby":
        my_rank = next(
            (index + 1 for index, player in enumerate(players) if player["id"] == current_player_id),
            None,
        )
        winner = players[0] if players and room["phase"] == "finished" else None

    payload = {
        "roomCode": room["roomCode"],
        "genreLabel": room["genreLabel"],
        "decadeLabel": room["decadeLabel"],
        "requestedDecadeLabel": room["requestedDecadeLabel"],
        "filterNotice": room.get("filterNotice"),
        "gameInstanceId": room["gameInstanceId"],
        "phase": room["phase"],
        "totalRounds": room["roundCount"],
        "currentRoundNumber": max(room["currentRoundIndex"] + 1, 0),
        "players": players,
        "answeredCount": answered_count(room),
        "secondsRemaining": 0,
        "myAnswerId": selected_answer,
        "myRank": my_rank,
        "myStats": {
            "score": my_player["score"] if my_player else None,
            "correctAnswers": my_player["correctAnswers"] if my_player else None,
            "bestStreak": my_player["bestStreak"] if my_player else None,
        },
        "winner": winner,
        "question": None,
        "correctAnswerId": None,
        "correctAnswerTitle": None,
        "correctAnswerArtist": None,
    }

    if room["phase"] == "round" and room["roundEndsAt"]:
        payload["secondsRemaining"] = max(0, int(room["roundEndsAt"] - now_seconds()))

    if question:
        payload["question"] = {
            "previewUrl": question["previewUrl"],
            "answers": question["answers"],
        }

        if room["phase"] in {"reveal", "finished"}:
            payload["correctAnswerId"] = question["correctAnswerId"]
            payload["correctAnswerTitle"] = question["correctAnswerTitle"]
            payload["correctAnswerArtist"] = question["correctAnswerArtist"]

    return payload


def require_player(room, headers):
    player_id = headers.get("X-Player-Id")
    auth_token = headers.get("X-Auth-Token")
    role = headers.get("X-Role")

    if not player_id or not auth_token:
        raise PermissionError("Missing authentication headers.")

    player = next((entry for entry in room["players"] if entry["id"] == player_id), None)
    if not player or player["authToken"] != auth_token:
        raise PermissionError("You are not authorized for this room.")

    if role == "host" and not player["isHost"]:
        raise PermissionError("Host privileges are required.")

    return player


def start_game(room):
    if room["phase"] != "lobby":
        raise ValueError("This game has already started.")

    if len([player for player in room["players"] if not player["isHost"]]) < 1:
        raise ValueError("At least one player needs to join before you start.")

    room["currentRoundIndex"] = 0
    room["phase"] = "round"
    room["roundEndsAt"] = now_seconds() + room["roundTime"]
    room["revealedAt"] = None
    room["updatedAt"] = now_seconds()


def submit_answer(room, player_id, answer_id):
    advance_room_if_needed(room)

    if room["phase"] != "round":
        raise ValueError("This round is not accepting answers right now.")

    question = current_question(room)
    if not question:
        raise ValueError("No active question.")

    if answer_id not in [answer["id"] for answer in question["answers"]]:
        raise ValueError("That answer is not valid for this round.")

    answer_map = current_answer_map(room)
    if player_id in answer_map:
        raise ValueError("You already locked in an answer.")

    answer_map[player_id] = answer_id
    player = next(entry for entry in room["players"] if entry["id"] == player_id)

    if answer_id == question["correctAnswerId"]:
        remaining = max(0, room["roundEndsAt"] - now_seconds())
        earned = 200 + int(remaining * 25)
        player["score"] += earned
        player["correctAnswers"] += 1
        player["currentStreak"] += 1
        player["bestStreak"] = max(player["bestStreak"], player["currentStreak"])
    else:
        player["currentStreak"] = 0

    room["updatedAt"] = now_seconds()
    advance_room_if_needed(room)


def next_round(room):
    advance_room_if_needed(room)

    if room["phase"] != "reveal":
        raise ValueError("Reveal the current answer before moving on.")

    if room["currentRoundIndex"] + 1 >= room["roundCount"]:
        room["phase"] = "finished"
        room["roundEndsAt"] = None
        room["updatedAt"] = now_seconds()
        return

    room["currentRoundIndex"] += 1
    room["phase"] = "round"
    room["roundEndsAt"] = now_seconds() + room["roundTime"]
    room["revealedAt"] = None
    room["updatedAt"] = now_seconds()


def join_room(room, player_name):
    if room["phase"] != "lobby":
        raise ValueError("This room is already in progress.")

    clean_player_name = clean_name(player_name, "Player")
    if any(player["name"].lower() == clean_player_name.lower() for player in room["players"]):
        raise ValueError("That player name is already taken in this room.")

    player_id = uuid.uuid4().hex
    auth_token = uuid.uuid4().hex
    player = {
        "id": player_id,
        "name": clean_player_name,
        "score": 0,
        "correctAnswers": 0,
        "currentStreak": 0,
        "bestStreak": 0,
        "isHost": False,
        "authToken": auth_token,
    }

    room["players"].append(player)
    room["updatedAt"] = now_seconds()
    return player


def restart_room(room):
    existing_questions = json.loads(json.dumps(room["questions"]))

    try:
        genre = genre_by_term(room["genreTerm"])
        if not genre:
            raise ValueError("Unsupported genre.")
        (
            room["questions"],
            requested_decade,
            applied_decade,
            filter_notice,
        ) = prepare_room_questions(
            genre,
            room["requestedDecadeTerm"],
            room["roundCount"],
        )
        room["requestedDecadeLabel"] = requested_decade["label"]
        room["requestedDecadeTerm"] = requested_decade["term"]
        room["decadeLabel"] = applied_decade["label"]
        room["decadeTerm"] = applied_decade["term"]
        room["filterNotice"] = filter_notice
    except (ValueError, urllib.error.URLError):
        room["questions"] = shuffle(existing_questions)
        room["filterNotice"] = (
            "The music catalog was unavailable for a fresh pull, so this rematch is using a reshuffled mix."
        )

    room["gameInstanceId"] = uuid.uuid4().hex
    room["currentRoundIndex"] = -1
    room["phase"] = "lobby"
    room["roundEndsAt"] = None
    room["revealedAt"] = None
    room["answersByRound"] = {}
    room["updatedAt"] = now_seconds()

    for player in room["players"]:
        player["score"] = 0
        player["correctAnswers"] = 0
        player["currentStreak"] = 0
        player["bestStreak"] = 0


def cleanup_rooms():
    cutoff = now_seconds() - MAX_ROOM_AGE_SECONDS
    stale_codes = [code for code, room in ROOMS.items() if room["updatedAt"] < cutoff]

    for code in stale_codes:
        ROOMS.pop(code, None)


class BeatBlitzHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC_ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Player-Id, X-Auth-Token, X-Role")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self):
        cleanup_rooms()

        if self.path == "/healthz":
            json_response(self, {"ok": True})
            return

        if self.path == "/api/bootstrap":
            json_response(self, {"genres": GENRES, "decades": DECADES})
            return

        if self.path.startswith("/api/rooms/") and self.path.endswith("/state"):
            room_code = self.path.split("/")[3]
            try:
                with ROOM_LOCK:
                    room = find_room(room_code)
                    player = require_player(room, self.headers)
                    json_response(self, serialize_room(room, player["id"]))
            except KeyError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.NOT_FOUND)
            except PermissionError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.FORBIDDEN)
            return

        if self.path == "/" or self.path == "/index.html":
            self.path = "/index.html"

        return super().do_GET()

    def do_POST(self):
        cleanup_rooms()

        if self.path == "/api/rooms":
            try:
                payload = read_json(self)
                host_name = clean_name(payload.get("hostName"), "Host")
                genre_term = payload.get("genre")
                decade_term = payload.get("decade", "all")
                round_count = max(3, min(10, int(payload.get("roundCount", 5))))
                round_time = max(8, min(25, int(payload.get("roundTime", 15))))
                prepared_questions = payload.get("questions")

                with ROOM_LOCK:
                    room, host_player = create_room(
                        host_name,
                        genre_term,
                        decade_term,
                        round_count,
                        round_time,
                        prepared_questions=prepared_questions,
                    )
                    state = serialize_room(room, host_player["id"])

                json_response(
                    self,
                    {
                        "roomCode": room["roomCode"],
                        "hostId": host_player["id"],
                        "hostToken": host_player["authToken"],
                        "state": state,
                    },
                    status=HTTPStatus.CREATED,
                )
            except (ValueError, urllib.error.URLError) as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.BAD_REQUEST)
            return

        if self.path.startswith("/api/rooms/") and self.path.endswith("/join"):
            room_code = self.path.split("/")[3]
            try:
                payload = read_json(self)
                with ROOM_LOCK:
                    room = find_room(room_code)
                    player = join_room(room, payload.get("name"))
                    state = serialize_room(room, player["id"])

                json_response(
                    self,
                    {
                        "playerId": player["id"],
                        "authToken": player["authToken"],
                        "state": state,
                    },
                    status=HTTPStatus.CREATED,
                )
            except KeyError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.NOT_FOUND)
            except ValueError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.BAD_REQUEST)
            return

        if self.path.startswith("/api/rooms/") and self.path.endswith("/start"):
            room_code = self.path.split("/")[3]
            try:
                with ROOM_LOCK:
                    room = find_room(room_code)
                    player = require_player(room, self.headers)
                    if not player["isHost"]:
                        raise PermissionError("Only the host can start the game.")
                    start_game(room)
                    json_response(self, {"ok": True, "state": serialize_room(room, player["id"])})
            except KeyError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.NOT_FOUND)
            except (PermissionError, ValueError) as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.BAD_REQUEST)
            return

        if self.path.startswith("/api/rooms/") and self.path.endswith("/submit"):
            room_code = self.path.split("/")[3]
            try:
                payload = read_json(self)
                with ROOM_LOCK:
                    room = find_room(room_code)
                    player = require_player(room, self.headers)
                    if player["isHost"]:
                        raise ValueError("Hosts do not submit answers.")
                    submit_answer(room, player["id"], payload.get("answerId"))
                    json_response(self, {"ok": True, "state": serialize_room(room, player["id"])})
            except KeyError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.NOT_FOUND)
            except (PermissionError, ValueError) as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.BAD_REQUEST)
            return

        if self.path.startswith("/api/rooms/") and self.path.endswith("/next"):
            room_code = self.path.split("/")[3]
            try:
                with ROOM_LOCK:
                    room = find_room(room_code)
                    player = require_player(room, self.headers)
                    if not player["isHost"]:
                        raise PermissionError("Only the host can move to the next round.")
                    next_round(room)
                    json_response(self, {"ok": True, "state": serialize_room(room, player["id"])})
            except KeyError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.NOT_FOUND)
            except (PermissionError, ValueError) as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.BAD_REQUEST)
            return

        if self.path.startswith("/api/rooms/") and self.path.endswith("/restart"):
            room_code = self.path.split("/")[3]
            try:
                with ROOM_LOCK:
                    room = find_room(room_code)
                    player = require_player(room, self.headers)
                    if not player["isHost"]:
                        raise PermissionError("Only the host can restart the game.")
                    restart_room(room)
                    print(
                        f"Restarted room {room_code} with new game instance {room['gameInstanceId']}",
                        flush=True,
                    )
                    json_response(self, {"ok": True, "state": serialize_room(room, player["id"])})
            except KeyError as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.NOT_FOUND)
            except (PermissionError, ValueError, urllib.error.URLError) as error:
                json_response(self, {"error": str(error)}, status=HTTPStatus.BAD_REQUEST)
            return

        json_response(self, {"error": "Unknown route."}, status=HTTPStatus.NOT_FOUND)


def parse_args():
    parser = argparse.ArgumentParser(description="Run the Roommate Radio server.")
    parser.add_argument(
        "--host",
        default=os.environ.get("ROOMMATE_RADIO_HOST", os.environ.get("HOST", DEFAULT_HOST)),
        help=f"Host interface to bind to. Default: {DEFAULT_HOST}",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("ROOMMATE_RADIO_PORT", os.environ.get("PORT", DEFAULT_PORT))),
        help=f"Port to listen on. Default: {DEFAULT_PORT}",
    )
    return parser.parse_args()


def main():
    args = parse_args()
    server = ThreadingHTTPServer((args.host, args.port), BeatBlitzHandler)
    print(f"Roommate Radio running on http://127.0.0.1:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
