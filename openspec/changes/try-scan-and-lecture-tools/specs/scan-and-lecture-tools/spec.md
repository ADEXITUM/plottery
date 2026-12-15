## ADDED Requirements

### Requirement: Local long-form speech trial
The speech demo SHALL accept one recording without application duration or size caps, decode sequentially on the device, and retain completed segments on cancellation.

#### Scenario: Local audio
- **WHEN** a user selects an Ogg Opus message or a long MP3
- **THEN** the demo shows progress, editable text and playable timestamps without sending audio to a server

#### Scenario: Record
- **WHEN** a user asks to record, grants microphone access and finishes
- **THEN** the microphone is released and the recording is available for playback, download and transcription

### Requirement: Optional speech models
The studio SHALL offer Whisper Small by default and Base as a lighter alternative, download model assets only after consent, and let users remove the local copy.

#### Scenario: Fresh browser
- **WHEN** the user opens the editor or starts recording
- **THEN** no model files are requested and the model size is visible before download

#### Scenario: Local playback and decoding
- **WHEN** the installed model runs offline
- **THEN** the user sees decoding activity, completed audio duration and editable output, and can cancel without losing completed segments

#### Scenario: Transfer
- **WHEN** the user transfers the checked transcript to the lecture dialog
- **THEN** it stays local until a separate explicit cloud request

### Requirement: Independent scan effects
The studio SHALL keep paper texture separate from optional text ink variation and apply both only to raster scans.

#### Scenario: Existing document
- **WHEN** the user opens an older document
- **THEN** text ink variation is off and zero paper strength leaves the paper clean

#### Scenario: Text variation
- **WHEN** the user enables experimental ink
- **THEN** only scan text changes and diagrams, vector geometry, words and pen paths stay intact

### Requirement: Explicit external summary
The studio SHALL send only the visible lecture input and format instructions on explicit request, with a temporary key and capped model rates.

#### Scenario: Review
- **WHEN** the provider returns a complete response
- **THEN** the user can inspect it, view reported cost when available and choose whether to insert it

#### Scenario: Failure
- **WHEN** the provider fails or truncates output
- **THEN** the source remains intact and the studio makes no automatic retry
