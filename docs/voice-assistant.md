# Voice-Powered Ask the Match

## Features

Integrated directly into `frontend/src/components/match/AskMatchPanel.jsx`:

- **Speech-to-Text Input (Web Speech API):** Supports `en-IN` (English – India), `ta-IN` (Tamil), and `hi-IN` (Hindi).
- **Review Before Send:** Captured transcripts populate the editable text input box so fans can inspect or edit the recognized question before submitting to `POST /api/matches/:id/ask`.
- **Listening & Error UX:** Pulsing stop button, live status indicator, clear messages for denied permissions (`not-allowed`), no speech detected (`no-speech`), and network errors.
- **Graceful Fallback:** Hides the microphone button and displays a plain message when `SpeechRecognition` / `webkitSpeechRecognition` is unavailable (e.g., some desktop/mobile browsers).
- **Cleanup:** Aborts active recognition and cancels speech synthesis cleanly on component unmount.
- **Optional Text-to-Speech (`window.speechSynthesis`):** Users can explicitly click **Listen / Stop** on any grounded answer. Answers **never auto-play**.

## Privacy Disclosure

The UI explicitly informs users:
> *"Browser speech recognition may send audio to your browser's external speech service."*

Krikbuzz Live never uploads raw audio to the backend or stores voice recordings.

## Verification Status

- Verified at build time (React/Vite production bundle compiles cleanly with no unsupported API crashes).
- Live microphone capture and speech-to-text accuracy in Chrome/Edge/Safari must be tested manually in a real browser with microphone access.
