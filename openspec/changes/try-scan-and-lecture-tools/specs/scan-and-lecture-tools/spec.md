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

#### Scenario: Switching tools
- **WHEN** the user switches between text, generation and speech in the same themed dialog
- **THEN** drafts and local transcription remain available until closed and only an explicit action can send the selected text for post-processing

### Requirement: Independent scan effects
The studio SHALL keep paper texture separate from optional text ink variation and apply both only to raster scans.

#### Scenario: Existing document
- **WHEN** the user opens an older document
- **THEN** text ink variation is off and zero paper strength leaves the paper clean

#### Scenario: Text variation
- **WHEN** the user enables experimental ink
- **THEN** only scan text changes and diagrams, vector geometry, words and pen paths stay intact

### Requirement: Explicit external summary
The studio SHALL send only the selected visible text or topic on explicit request to the application server. Only the server SHALL hold the provider credential, choose the model and instructions, and enforce request, output and price limits.

#### Scenario: No server credential
- **WHEN** the studio runs on static hosting or the server is not configured
- **THEN** local import, prompt copying and local transcription remain available without requesting a personal API key

#### Scenario: Review
- **WHEN** the provider returns a complete response
- **THEN** the user can inspect it, view reported cost when available and choose whether to insert it

#### Scenario: Failure
- **WHEN** the provider fails or truncates output
- **THEN** the source remains intact and the studio makes no automatic retry

### Requirement: Editable selection transforms
The studio SHALL turn a selected nested list into an editable diagram locally, preserve order and hierarchy, preview the result before changing the document and support one-step undo.

#### Scenario: Selection
- **WHEN** a user selects a list and previews its tree
- **THEN** the original remains intact until explicit application

### Requirement: Optional local generation
The studio SHALL show model storage and progress, support cancellation, and keep local generation separate from explicit server requests.

#### Scenario: Shared components
- **WHEN** a user removes a model
- **THEN** any other installed model retains its required components

#### Scenario: Failure
- **WHEN** processing fails or is cancelled
- **THEN** the selection remains intact and there is no automatic external fallback

### Requirement: Discoverable tools
The editor SHALL group material sources and insertions by purpose and explain selection tools during onboarding.

#### Scenario: Choose an input
- **WHEN** the author opens the add menu
- **THEN** they can start document import, audio, text, generation or object creation without first opening another unrelated tool

### Requirement: Конспект по объёму и оформление
Студия SHALL локально отбирать фрагменты лекции по заданному объёму и показывать итоговую раскладку до создания отдельного документа.

#### Scenario: Ограничение объёма
- **WHEN** выбранные термины или правки пользователя приводят к превышению цели
- **THEN** студия показывает фактическое число страниц и запрашивает подтверждение сохранения с превышением

#### Scenario: Вёрстка
- **WHEN** пользователь добавляет таблицу, выделяет часть строки цветом или располагает рисунок рядом с текстом
- **THEN** изменения видны в общей раскладке листа, сохраняются для повторного редактирования и поддерживают отмену

### Requirement: Проверка лекции и выбор объёма
Студия SHALL позволять проверить поступающий ответ и вставить поддерживаемые фрагменты при ошибке схемы.

#### Scenario: Проверка результата
- **WHEN** поступает лекция с неподдерживаемой схемой
- **THEN** виден результат восстановления и пользователь может свериться с оригиналом или вернуться к теме

### Requirement: Выбор места для результата
Студия SHALL позволять вставить проверенный конспект в текущий документ или сохранить отдельный.

#### Scenario: Вставка в открытую работу
- **WHEN** пользователь выбирает вставку после выделения
- **THEN** исходный текст сохраняется, добавленные абзацы, рисунки и источники можно отменить одной правкой
