# KS2 SATs Revision Tool

A browser-based revision app for a Year 6 child preparing for Key Stage 2 SATs.

## Goals

- Short daily sessions (10 to 15 minutes)
- Low friction, no logins, runs offline
- Adapts difficulty to the child
- Feels like a game, not homework

## Target User

- Age 10 to 11, Year 6
- Sits SATs in May
- May use a tablet, laptop, or phone
- May have reading or attention difficulties

## Curriculum Coverage

```mermaid
mindmap
  root((KS2 SATs))
    Maths
      Arithmetic
      Reasoning
      Times tables
      Fractions
    English GPS
      Grammar
      Punctuation
      Spelling
    English Reading
      Retrieval
      Inference
      Vocabulary
    Science
      Biology
      Chemistry
      Physics
```

## Core Features

- Daily quiz of 10 questions
- Mixed topics per session
- Instant feedback with short explanations
- Streak counter and XP bar
- Weak topic tracker
- Printable progress report for parents

## User Flow

```mermaid
flowchart LR
  A[Open app] --> B{Returning user?}
  B -- Yes --> C[Resume streak]
  B -- No --> D[Pick avatar]
  C --> E[Daily quiz]
  D --> E
  E --> F[Answer question]
  F --> G{Correct?}
  G -- Yes --> H[XP + confetti]
  G -- No --> I[Show worked example]
  H --> J{More questions?}
  I --> J
  J -- Yes --> F
  J -- No --> K[Progress screen]
```

## Architecture

```mermaid
flowchart TB
  UI[UI Layer, vanilla JS + HTML] --> Engine[Quiz Engine]
  Engine --> Bank[Question Bank, JSON]
  Engine --> Adapter[Adaptive Difficulty]
  Engine --> Store[LocalStorage]
  Store --> Report[Progress Report]
  Adapter --> Store
```

- Single HTML file, no build step
- Vanilla JS, no framework required
- Question bank loaded as JSON
- All state in LocalStorage

## Data Model

Question object:

- `id`: string
- `subject`: maths, gps, reading, science
- `topic`: e.g. fractions, apostrophes
- `difficulty`: 1 to 5
- `prompt`: string
- `type`: mcq, text, numeric, drag
- `choices`: array (optional)
- `answer`: string or number
- `explanation`: short string

Progress object:

- `xp`: number
- `streak`: number
- `topicStats`: map of topic to correct and attempted counts
- `lastPlayed`: ISO date

## Adaptive Difficulty

- Start at difficulty 2
- Three correct in a row moves up one level
- Two wrong in a row moves down one level
- Weak topics appear twice as often

## Gamification

- Avatars that unlock at XP milestones
- Daily streak with a gentle grace day
- Weekly boss quiz on Sundays
- Badges per topic mastered

## Accessibility

- Dyslexia-friendly font toggle
- Read-aloud via Web Speech API
- High contrast mode
- Keyboard navigable
- No time pressure by default

## Parent View

- PIN-protected tab
- Heatmap of topic performance
- Suggested focus areas
- Printable weekly summary

## File Structure

```
/ks2-sats/
  index.html
  app.js
  styles.css
  data/
    maths.json
    gps.json
    reading.json
    science.json
```

## Roadmap

- v0.1: Maths arithmetic only, 50 questions
- v0.2: Add GPS and spelling
- v0.3: Reading comprehension passages
- v0.4: Parent dashboard
- v0.5: Audio read-aloud
- v1.0: Full curriculum, 500+ questions

## Out of Scope

- Accounts or cloud sync
- Leaderboards with other users
- Video content
- Ads or in-app purchases
