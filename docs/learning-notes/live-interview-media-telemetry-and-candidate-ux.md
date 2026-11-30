# Learning Note: Live Media Lifecycle, Realtime Audio Visualizers, and Candidate UX in AI Interviews

## 1. The Video Stream Handover Problem in React SPAs

When building multi-step video flows in single-page applications (e.g. `HardwareCheckScreen` -> `LiveInterviewRoom`):
- A common trap is unmount cleanups:
  ```javascript
  useEffect(() => {
    // ...
    return () => {
      stream.getTracks().forEach(t => t.stop())
    }
  }, [])
  ```
- When the user transitions from the check screen to the live room, React unmounts the check screen. Its cleanup executes, abruptly putting all media tracks into `readyState === 'ended'`.
- Even though the parent state passed the `MediaStream` object, an ended track displays as pitch black in `<video srcObject={stream}>`.
- **Solution:**
  1. Use a proceeding ref (`proceedingRef.current = true`) so cleanup checks if the user is advancing or truly aborting before stopping tracks.
  2. Implement defensive stream re-acquisition in the receiving room: check `stream.getVideoTracks().some(t => t.readyState === 'live')`. If not live, automatically call `navigator.mediaDevices.getUserMedia(...)`.

## 2. Web Speech API Silence Timeouts in Chromium

- In Google Chrome and Microsoft Edge, `SpeechRecognition` continuous mode (`recognition.continuous = true`) stops automatically after 1–2 seconds of silence, firing `onend`.
- If your application handler only does `onend = () => setIsListening(false)`, the candidate speaks, pauses for a breath, and the microphone permanently pauses.
- **Solution:** Persistent listening intent tracking:
  ```javascript
  const isListeningIntendedRef = useRef(false)

  recognition.onend = () => {
    if (isListeningIntendedRef.current) {
      try {
        recognition.start()
      } catch (e) {}
    } else {
      setIsListening(false)
    }
  }
  ```
- Only set `isListeningIntendedRef.current = false` when the candidate explicitly pauses the mic, submits their answer, or exits the room.

## 3. Realtime Voice Activity Detection (VAD) & VU Meters

- To give candidates complete confidence that their voice is being heard:
  - Connect the media stream's audio track to a Web Audio `AnalyserNode` (`fftSize = 256`, `smoothingTimeConstant = 0.4`).
  - Calculate frequency data RMS and normalize to 0–100%.
  - Render an animated 5-bar equalizer whose heights react to the normalized audio level in real-time.
  - Pair the equalizer with unambiguous status badges:
    - 🟢 `Hearing Your Voice (Speaking)` when audioLevel > 10%
    - 🟡 `Mic Active • Dictate or Type` when quiet
    - ⚪ `Mic Paused` when muted.

## 4. Dual-Modal Candidate Response Architecture (Speech + Textarea)

- Never force candidates into voice-only or text-only modes in technical interviews. Technical jargon (e.g., `FastAPI`, `pgvector`, `Kubernetes`, `Playwright`) often gets misheard by speech recognition engines.
- By continuously streaming voice transcription into a high-performance `<textarea>`, the candidate can speak naturally, glance at the transcript, click anywhere to correct a typo, add bullet points, or paste code snippets before submitting.

## 5. Explicit Answer Acceptance Affirmation

- Candidates experience anxiety if clicking "Submit Answer" immediately shifts to a new question without explicit feedback.
- By displaying a prominent confirmation banner ("✅ Question 1 Accepted! Response recorded & evaluated successfully"), providing live timers, and having the AI interviewer automatically vocalize the next question, the interview experience feels natural, respectful, and production-grade.
