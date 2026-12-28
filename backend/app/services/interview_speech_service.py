import math
import os
import re
from io import BytesIO

import av


from app.services.usage import meter
from app.models.interview_execution import InterviewExecutionStatus, InterviewSessionAnswerCreate
from app.services.interview_execution_service import InterviewExecutionService, InterviewExecutionAnswerError
from app.services.interview_provider import ProviderUnavailable, post_json

MAX_AUDIO = 12 * 1024 * 1024


def recording_seconds(data, mime):
    """Measure decoded browser audio, including timestamp gaps, before provider admission."""
    demuxer = {"audio/webm": "matroska", "audio/ogg": "ogg", "audio/mp4": "mov"}[mime]
    try:
        with av.open(BytesIO(data), format=demuxer, options={"protocol_whitelist": "pipe"}) as media:
            if len(media.streams) != 1 or not media.streams.audio:
                raise ValueError
            stream = media.streams.audio[0]
            if stream.codec_context.name not in {"opus", "libopus", "aac", "vorbis"}:
                raise ValueError
            elapsed = end = 0.0
            for frame in media.decode(stream):
                length = frame.samples / frame.sample_rate
                elapsed += length
                end = max(end, (frame.time or 0) + length)
                if max(elapsed, end) > 10800:
                    raise ValueError
            if not elapsed:
                raise ValueError
            return math.ceil(max(elapsed, end) - 1e-8)
    except (ValueError, av.error.FFmpegError, ZeroDivisionError, OverflowError) as exc:
        raise InterviewExecutionAnswerError("Use a valid browser audio recording of up to three hours.") from exc


def transcribe(audio):
    key = os.getenv("DEEPGRAM_API_KEY")
    if not key:
        raise ProviderUnavailable("Speech transcription is disabled.")
    mime = (audio.content_type or "").split(";")[0]
    if mime not in {"audio/webm", "audio/ogg", "audio/mp4"}:
        raise InterviewExecutionAnswerError("Unsupported audio format.")
    data = audio.file.read(MAX_AUDIO + 1)
    if not 0 < len(data) <= MAX_AUDIO:
        raise InterviewExecutionAnswerError("Audio must be nonempty and at most 12 MiB.")
    seconds = recording_seconds(data, mime)
    with meter("speech_seconds", seconds, provider="deepgram", model="nova-2") as usage:
        result = post_json(
            "https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true&diarize_model=latest",
            data, {"Authorization": f"Token {key}", "Content-Type": mime}, 45,
        )
        try:
            alt = result["results"]["channels"][0]["alternatives"][0]
            words = [{"word": w["word"], "start_ms": round(w["start"] * 1000),
                      "end_ms": round(w["end"] * 1000), "speaker": int(w["speaker"])}
                     for w in alt["words"]]
            duration = result.get("metadata", {}).get("duration")
            if duration is None:
                duration = seconds
            if not isinstance(duration, (float, int)) or not 0 < duration <= 86400:
                raise ValueError
            usage["units"] = math.ceil(duration)
            return alt["transcript"].strip(), words
        except (KeyError, IndexError, TypeError, AttributeError, ValueError) as exc:
            raise ProviderUnavailable("Invalid transcription result.") from exc


def clean_dictation(text):
    cleaned = re.sub(r"(?<!\S)(?:u+h+|u+m+|e+rm+|h+m+)(?=[\s,.!?]|$)[,.!?]*", "", text, flags=re.I)
    return re.sub(r"[ \t]+", " ", cleaned).strip()


def submit_audio(db, session_id, question_id, audio, notes):
    service = InterviewExecutionService(db)
    session = service.get_session(session_id)
    if (session.status != InterviewExecutionStatus.IN_PROGRESS or
            not session.next_question or session.next_question.id != question_id):
        raise InterviewExecutionAnswerError("The active question has changed.")
    db.rollback()
    transcript, words = transcribe(audio)
    transcript = clean_dictation(transcript)
    if not transcript or not words:
        raise InterviewExecutionAnswerError("No speech detected. Please try again.")
    text = transcript + ("\n\n[Candidate Scratchpad / Code]:\n" + notes if notes else "")
    if len(text) > 32000 or "\x00" in text:
        raise InterviewExecutionAnswerError("Please shorten the answer or notes and retry.")
    return service.submit_answer(
        session_id, InterviewSessionAnswerCreate(answer=text),
        speech_words=words, expected_question_id=question_id,
    )
